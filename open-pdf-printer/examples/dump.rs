//! Diagnosis: the paper in every place Windows keeps it for a printer.
#[cfg(windows)]
fn main() {
    use std::ptr::{null, null_mut};
    use windows_sys::Win32::Graphics::{Gdi::DEVMODEW, Printing::*};
    let naam: Vec<u16> = "Open PDF Printer\0".encode_utf16().collect();
    let toon = |wat: &str, d: *const DEVMODEW| unsafe {
        if d.is_null() { println!("  {wat}: none"); return; }
        let f: Vec<u16> = (*d).dmFormName.iter().copied().take_while(|c| *c != 0).collect();
        println!("  {wat}: paper {} form '{}' fields {:08x} size {}+{}", (*d).Anonymous1.Anonymous1.dmPaperSize, String::from_utf16_lossy(&f), (*d).dmFields, (*d).dmSize, (*d).dmDriverExtra);
    };
    unsafe {
        let mut h = null_mut();
        if OpenPrinterW(naam.as_ptr(), &mut h, null()) == 0 { println!("  no printer"); return; }
        for (niveau, plek) in [(2u32, 7usize), (8, 0), (9, 0)] {
            let mut n = 0u32;
            GetPrinterW(h, niveau, null_mut(), 0, &mut n);
            if n == 0 { println!("  level {niveau}: nothing"); continue; }
            let mut b = vec![0u64; (n as usize).div_ceil(8)];
            if GetPrinterW(h, niveau, b.as_mut_ptr() as *mut u8, n, &mut n) == 0 { println!("  level {niveau}: error"); continue; }
            toon(&format!("level {niveau}"), b[plek] as *const DEVMODEW);
        }
        let n = DocumentPropertiesW(null_mut(), h, naam.as_ptr(), null_mut(), null(), 0);
        let mut b = vec![0u64; (n.max(8) as usize).div_ceil(8)];
        DocumentPropertiesW(null_mut(), h, naam.as_ptr(), b.as_mut_ptr() as *mut DEVMODEW, null(), 2);
        toon("DocumentProperties", b.as_ptr() as *const DEVMODEW);
        ClosePrinter(h);
    }
}
#[cfg(not(windows))]
fn main() {}
