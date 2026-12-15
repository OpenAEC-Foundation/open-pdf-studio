//! De echte printserver: winspool en het register. Alleen Windows.
//!
//! Dit zijn de aanroepen zelf; wat er wanneer gebeurt staat in `lib.rs` en is
//! daar getest tegen een nagebootste printserver. Elke functie hier doet één
//! ding en geeft de Win32-fout terug.

use std::ffi::c_void;
use std::mem::{size_of, zeroed};
use std::ptr::{null, null_mut};

use windows_sys::Win32::Foundation::{GetLastError, HANDLE, RECTL, SIZE};
use windows_sys::Win32::Graphics::Gdi::{
    DEVMODEW, DMPAPER_A4, DM_FORMNAME, DM_IN_BUFFER, DM_OUT_BUFFER, DM_PAPERLENGTH, DM_PAPERSIZE, DM_PAPERWIDTH,
};
use windows_sys::Win32::Graphics::Printing::{
    AddFormW, AddPrinterW, ClosePrinter, DeleteFormW, DeletePrinter, DocumentPropertiesW, EnumPortsW, GetFormW, GetPrinterW,
    OpenPrinterW, SetPrinterW, XcvDataW, FORM_INFO_1W, PORT_INFO_1W, PRINTER_ALL_ACCESS, PRINTER_CONTROL_PURGE,
    PRINTER_DEFAULTSW, PRINTER_INFO_2W, SERVER_ACCESS_ADMINISTER,
};
use windows_sys::Win32::Storage::Xps::{DeviceCapabilitiesW, DC_MAXEXTENT, DC_PAPERSIZE};
use winreg::enums::{HKEY_LOCAL_MACHINE, KEY_READ, KEY_SET_VALUE, KEY_WOW64_64KEY, KEY_WRITE};
use winreg::RegKey;

use crate::{GevondenFormulier, Printer, Printserver, REGISTERSLEUTEL};

/// De lokale printserver van deze computer.
pub struct Spooler;

fn breed(s: &str) -> Vec<u16> {
    s.encode_utf16().chain(std::iter::once(0)).collect()
}

/// Leest een tekst met afsluitende nul; een lege pointer is een lege tekst.
unsafe fn tekst(p: *const u16) -> String {
    if p.is_null() {
        return String::new();
    }
    let mut lengte = 0;
    while *p.add(lengte) != 0 {
        lengte += 1;
    }
    String::from_utf16_lossy(std::slice::from_raw_parts(p, lengte))
}

fn laatste_fout() -> u32 {
    // Een mislukte aanroep zonder foutcode telt toch als mislukt.
    match unsafe { GetLastError() } {
        0 => u32::MAX,
        fout => fout,
    }
}

fn foutmelding(wat: &str, fout: u32) -> String {
    format!("{wat} failed (Windows error {fout}).")
}

/// Een open printer of printserver; sluit zichzelf.
struct Greep(HANDLE);

impl Drop for Greep {
    fn drop(&mut self) {
        unsafe { ClosePrinter(self.0) };
    }
}

/// Opent een printer, of met `None` de printserver zelf. `toegang` 0 = de
/// rechten die de aanroeper standaard krijgt.
fn open(naam: Option<&str>, toegang: u32) -> Result<Greep, u32> {
    let naam_breed = naam.map(breed);
    let naam_ptr = naam_breed.as_ref().map_or(null(), |n| n.as_ptr());
    let standaard = PRINTER_DEFAULTSW { pDatatype: null_mut(), pDevMode: null_mut(), DesiredAccess: toegang };
    let mut greep: HANDLE = null_mut();
    let gelukt = unsafe {
        OpenPrinterW(naam_ptr, &mut greep, if toegang == 0 { null() } else { &standaard })
    };
    if gelukt == 0 || greep.is_null() {
        return Err(laatste_fout());
    }
    Ok(Greep(greep))
}

/// Opent om formulieren te wijzigen: met beheerrechten, en als die geweigerd
/// worden met de standaardrechten (de aanroep zelf zegt dan of het mag).
fn open_voor_beheer(doel: Option<&str>) -> Result<Greep, u32> {
    let toegang = if doel.is_some() { PRINTER_ALL_ACCESS } else { SERVER_ACCESS_ADMINISTER };
    open(doel, toegang).or_else(|_| open(doel, 0))
}

/// PRINTER_INFO_2 van een open printer, als ruwe buffer (de teksten in de
/// structuur wijzen in dezelfde buffer).
fn printer_info(greep: &Greep) -> Result<Vec<u64>, u32> {
    let mut nodig = 0u32;
    unsafe { GetPrinterW(greep.0, 2, null_mut(), 0, &mut nodig) };
    if nodig == 0 {
        return Err(laatste_fout());
    }
    // u64 voor de uitlijning van de structuur.
    let mut buffer = vec![0u64; (nodig as usize).div_ceil(8)];
    let gelukt = unsafe { GetPrinterW(greep.0, 2, buffer.as_mut_ptr() as *mut u8, nodig, &mut nodig) };
    if gelukt == 0 {
        return Err(laatste_fout());
    }
    Ok(buffer)
}

/// De standaardinstellingen van de driver met A4 als papier, door de driver
/// zelf samengevoegd: die heeft ook eigen gegevens achter de DEVMODE staan, en
/// alleen het papierveld wijzigen laat hij anders liggen.
fn instellingen_met_a4(greep: &Greep, printer: &str) -> Result<Vec<u64>, String> {
    let naam = breed(printer);
    let grootte = unsafe { DocumentPropertiesW(null_mut(), greep.0, naam.as_ptr(), null_mut(), null(), 0) };
    if grootte <= 0 {
        return Err(foutmelding("Reading the driver settings", laatste_fout()));
    }
    let woorden = (grootte as usize).div_ceil(8);
    let mut invoer = vec![0u64; woorden];
    let mut uitvoer = vec![0u64; woorden];
    let invoer_ptr = invoer.as_mut_ptr() as *mut DEVMODEW;
    unsafe {
        if DocumentPropertiesW(null_mut(), greep.0, naam.as_ptr(), invoer_ptr, null(), DM_OUT_BUFFER) < 0 {
            return Err(foutmelding("Reading the driver settings", laatste_fout()));
        }
        // Een formuliernaam of eigen maat ("Letter") gaat bij de driver vóór
        // de papiercode: die velden gelden niet meer.
        (*invoer_ptr).dmFields &= !(DM_FORMNAME | DM_PAPERLENGTH | DM_PAPERWIDTH);
        (*invoer_ptr).dmFields |= DM_PAPERSIZE;
        (*invoer_ptr).Anonymous1.Anonymous1.dmPaperSize = DMPAPER_A4 as i16;
        let uitvoer_ptr = uitvoer.as_mut_ptr() as *mut DEVMODEW;
        if DocumentPropertiesW(null_mut(), greep.0, naam.as_ptr(), uitvoer_ptr, invoer_ptr, DM_IN_BUFFER | DM_OUT_BUFFER) < 0 {
            return Err(foutmelding("Merging the driver settings", laatste_fout()));
        }
        let gekozen = (*uitvoer_ptr).Anonymous1.Anonymous1.dmPaperSize;
        if gekozen != DMPAPER_A4 as i16 {
            return Err(format!("The driver kept paper size {gekozen}."));
        }
    }
    Ok(uitvoer)
}

/// Voegt een lokale poort toe of haalt hem weg, via de poortmonitor.
fn poortopdracht(opdracht: &str, naam: &str) -> Result<(), String> {
    let greep = open(Some(",XcvMonitor Local Port"), SERVER_ACCESS_ADMINISTER)
        .map_err(|fout| foutmelding("Opening the local port monitor", fout))?;
    let invoer = breed(naam);
    let mut nodig = 0u32;
    let mut status = 0u32;
    let gelukt = unsafe {
        XcvDataW(
            greep.0,
            breed(opdracht).as_ptr(),
            invoer.as_ptr() as *const u8,
            (invoer.len() * size_of::<u16>()) as u32,
            null_mut(),
            0,
            &mut nodig,
            &mut status,
        )
    };
    if gelukt == 0 {
        return Err(foutmelding(&format!("{opdracht} '{naam}'"), laatste_fout()));
    }
    if status != 0 {
        return Err(foutmelding(&format!("{opdracht} '{naam}'"), status));
    }
    Ok(())
}

fn merksleutel(rechten: u32) -> Option<RegKey> {
    RegKey::predef(HKEY_LOCAL_MACHINE)
        .open_subkey_with_flags(REGISTERSLEUTEL, rechten | KEY_WOW64_64KEY)
        .ok()
}

impl Printserver for Spooler {
    fn printer(&self, naam: &str) -> Option<Printer> {
        let greep = open(Some(naam), 0).ok()?;
        let buffer = printer_info(&greep).ok()?;
        let info = buffer.as_ptr() as *const PRINTER_INFO_2W;
        unsafe { Some(Printer { driver: tekst((*info).pDriverName), poort: tekst((*info).pPortName) }) }
    }

    fn voeg_printer_toe(&mut self, naam: &str, driver: &str, poort: &str) -> Result<(), String> {
        let mut naam_breed = breed(naam);
        let mut driver_breed = breed(driver);
        let mut poort_breed = breed(poort);
        let mut verwerker = breed("winprint");
        let mut info: PRINTER_INFO_2W = unsafe { zeroed() };
        info.pPrinterName = naam_breed.as_mut_ptr();
        info.pDriverName = driver_breed.as_mut_ptr();
        info.pPortName = poort_breed.as_mut_ptr();
        info.pPrintProcessor = verwerker.as_mut_ptr();
        let greep = unsafe { AddPrinterW(null(), 2, &info as *const PRINTER_INFO_2W as *const u8) };
        if greep.is_null() {
            return Err(foutmelding(&format!("Adding the printer '{naam}'"), laatste_fout()));
        }
        drop(Greep(greep));
        Ok(())
    }

    fn verwijder_printer(&mut self, naam: &str) -> Result<(), String> {
        let greep = open(Some(naam), PRINTER_ALL_ACCESS)
            .map_err(|fout| foutmelding(&format!("Opening the printer '{naam}'"), fout))?;
        // Wachtende afdrukken eerst weg, anders blijft de printer hangen tot
        // ze klaar zijn.
        unsafe { SetPrinterW(greep.0, 0, null(), PRINTER_CONTROL_PURGE) };
        if unsafe { DeletePrinter(greep.0) } == 0 {
            return Err(foutmelding(&format!("Removing the printer '{naam}'"), laatste_fout()));
        }
        Ok(())
    }

    fn zet_papier_a4(&mut self, naam: &str) -> Result<(), String> {
        let greep = open(Some(naam), PRINTER_ALL_ACCESS)
            .map_err(|fout| foutmelding(&format!("Opening the printer '{naam}'"), fout))?;
        let mut instellingen = instellingen_met_a4(&greep, naam)?;
        let mut buffer = printer_info(&greep).map_err(|fout| foutmelding("Reading the printer settings", fout))?;
        let info = buffer.as_mut_ptr() as *mut PRINTER_INFO_2W;
        unsafe {
            (*info).pDevMode = instellingen.as_mut_ptr() as *mut DEVMODEW;
            // De beveiliging blijft zoals hij is.
            (*info).pSecurityDescriptor = null_mut::<c_void>();
            if SetPrinterW(greep.0, 2, info as *const u8, 0) == 0 {
                return Err(foutmelding("Writing the printer settings", laatste_fout()));
            }
        }
        Ok(())
    }

    fn poorten(&self) -> Vec<String> {
        let mut nodig = 0u32;
        let mut aantal = 0u32;
        unsafe { EnumPortsW(null(), 1, null_mut(), 0, &mut nodig, &mut aantal) };
        if nodig == 0 {
            return Vec::new();
        }
        let mut buffer = vec![0u64; (nodig as usize).div_ceil(8)];
        let gelukt =
            unsafe { EnumPortsW(null(), 1, buffer.as_mut_ptr() as *mut u8, nodig, &mut nodig, &mut aantal) };
        if gelukt == 0 {
            return Vec::new();
        }
        let eerste = buffer.as_ptr() as *const PORT_INFO_1W;
        (0..aantal as usize).map(|i| unsafe { tekst((*eerste.add(i)).pName) }).collect()
    }

    fn voeg_poort_toe(&mut self, naam: &str) -> Result<(), String> {
        poortopdracht("AddPort", naam)
    }

    fn verwijder_poort(&mut self, naam: &str) -> Result<(), String> {
        poortopdracht("DeletePort", naam)
    }

    fn grootste_maat(&self, printer: &str) -> Option<(i32, i32)> {
        let verpakt = unsafe { DeviceCapabilitiesW(breed(printer).as_ptr(), null(), DC_MAXEXTENT, null_mut(), null()) };
        if verpakt == -1 {
            return None;
        }
        let waarde = verpakt as u32;
        let (breedte, lengte) = ((waarde & 0xFFFF) as i32, (waarde >> 16) as i32);
        (breedte != 0 && lengte != 0).then_some((breedte, lengte))
    }

    fn papiermaten(&self, printer: &str) -> Vec<(i32, i32)> {
        let naam = breed(printer);
        let aantal = unsafe { DeviceCapabilitiesW(naam.as_ptr(), null(), DC_PAPERSIZE, null_mut(), null()) };
        if aantal <= 0 {
            return Vec::new();
        }
        // Per maat een POINT: breedte en lengte in 0,1 mm.
        let mut maten = vec![[0i32; 2]; aantal as usize];
        let gevuld =
            unsafe { DeviceCapabilitiesW(naam.as_ptr(), null(), DC_PAPERSIZE, maten.as_mut_ptr() as *mut u16, null()) };
        if gevuld <= 0 {
            return Vec::new();
        }
        maten.truncate(gevuld.min(aantal) as usize);
        maten.into_iter().map(|[b, l]| (b, l)).collect()
    }

    fn zoek_formulier(&self, doel: Option<&str>, naam: &str) -> Result<Option<GevondenFormulier>, String> {
        let greep = open(doel, 0).map_err(|fout| foutmelding("Opening the print server", fout))?;
        let naam_breed = breed(naam);
        let mut nodig = 0u32;
        unsafe { GetFormW(greep.0, naam_breed.as_ptr(), 1, null_mut(), 0, &mut nodig) };
        if nodig == 0 {
            return Ok(None);
        }
        let mut buffer = vec![0u64; (nodig as usize).div_ceil(8)];
        let gelukt =
            unsafe { GetFormW(greep.0, naam_breed.as_ptr(), 1, buffer.as_mut_ptr() as *mut u8, nodig, &mut nodig) };
        if gelukt == 0 {
            return Ok(None);
        }
        let form = buffer.as_ptr() as *const FORM_INFO_1W;
        unsafe {
            Ok(Some(GevondenFormulier {
                vlaggen: (*form).Flags,
                breedte: (*form).Size.cx,
                hoogte: (*form).Size.cy,
            }))
        }
    }

    fn voeg_formulier_toe(&mut self, doel: Option<&str>, naam: &str, breedte: i32, hoogte: i32) -> u32 {
        let greep = match open_voor_beheer(doel) {
            Ok(greep) => greep,
            Err(fout) => return fout,
        };
        let mut naam_breed = breed(naam);
        let form = FORM_INFO_1W {
            Flags: 0,
            pName: naam_breed.as_mut_ptr(),
            Size: SIZE { cx: breedte, cy: hoogte },
            ImageableArea: RECTL { left: 0, top: 0, right: breedte, bottom: hoogte },
        };
        if unsafe { AddFormW(greep.0, 1, &form as *const FORM_INFO_1W as *const u8) } != 0 {
            0
        } else {
            laatste_fout()
        }
    }

    fn verwijder_formulier(&mut self, doel: Option<&str>, naam: &str) -> u32 {
        let greep = match open_voor_beheer(doel) {
            Ok(greep) => greep,
            Err(fout) => return fout,
        };
        if unsafe { DeleteFormW(greep.0, breed(naam).as_ptr()) } != 0 {
            0
        } else {
            laatste_fout()
        }
    }

    fn merken_bestaan(&self) -> bool {
        merksleutel(KEY_READ).is_some()
    }

    fn merk(&self, naam: &str) -> Option<String> {
        merksleutel(KEY_READ)?.get_value::<String, _>(naam).ok()
    }

    fn zet_merk(&mut self, naam: &str, waarde: &str) -> Result<(), String> {
        let (sleutel, _) = RegKey::predef(HKEY_LOCAL_MACHINE)
            .create_subkey_with_flags(REGISTERSLEUTEL, KEY_WRITE | KEY_WOW64_64KEY)
            .map_err(|e| format!("The list of added paper sizes could not be written: {e}"))?;
        sleutel
            .set_value(naam, &waarde)
            .map_err(|e| format!("The list of added paper sizes could not be written: {e}"))
    }

    fn wis_merk(&mut self, naam: &str) {
        if let Some(sleutel) = merksleutel(KEY_SET_VALUE) {
            let _ = sleutel.delete_value(naam);
        }
    }

    fn ruim_merken_op(&mut self) {
        let Some(sleutel) = merksleutel(KEY_READ) else { return };
        let leeg = sleutel.query_info().is_ok_and(|info| info.values == 0 && info.sub_keys == 0);
        drop(sleutel);
        if !leeg {
            return;
        }
        let basis = RegKey::predef(HKEY_LOCAL_MACHINE);
        let _ = basis.delete_subkey_with_flags(REGISTERSLEUTEL, KEY_WOW64_64KEY);
        // De map erboven alleen als wij de enigen waren.
        let Some((ouder, _)) = REGISTERSLEUTEL.rsplit_once('\\') else { return };
        let ouder_leeg = basis
            .open_subkey_with_flags(ouder, KEY_READ | KEY_WOW64_64KEY)
            .ok()
            .and_then(|k| k.query_info().ok())
            .is_some_and(|info| info.values == 0 && info.sub_keys == 0);
        if ouder_leeg {
            let _ = basis.delete_subkey_with_flags(ouder, KEY_WOW64_64KEY);
        }
    }
}
