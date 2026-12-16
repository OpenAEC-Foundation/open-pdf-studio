//! Elke begintoestand van installeren, bijwerken en weghalen, op een
//! nagebootste printserver: geen echte printer, poort of papiermaat wordt
//! aangeraakt.

use std::collections::BTreeMap;

use super::*;

const ANDERE_DRIVER: &str = "Plotter 9000";
const OPVANG: &str = "C:\\Users\\x\\AppData\\Local\\OpenPDFPrinter\\spool\\latest.pdf";

#[derive(Default)]
struct Nep {
    printers: BTreeMap<String, Printer>,
    poorten: Vec<String>,
    formulieren: BTreeMap<String, GevondenFormulier>,
    merken: Option<BTreeMap<String, String>>,
    max: Option<(i32, i32)>,
    maten: Vec<(i32, i32)>,
    /// Wat er gewijzigd is, in volgorde.
    gedaan: Vec<String>,
    /// Aanroepen die mislukken: "a4", "form:<naam>", "form-server:<naam>",
    /// "delform:<naam>", "zoek", "delprinter:<naam>".
    stuk: Vec<&'static str>,
}

impl Nep {
    fn nieuw() -> Self {
        Nep { poorten: vec![POORT_DIALOOG.to_string()], ..Default::default() }
    }
    fn met_printer(mut self, naam: &str, driver: &str, poort: &str) -> Self {
        self.printers.insert(naam.to_string(), Printer { driver: driver.to_string(), poort: poort.to_string() });
        if !self.poorten.iter().any(|p| p == poort) {
            self.poorten.push(poort.to_string());
        }
        self
    }
    fn met_formulier(mut self, naam: &str, vlaggen: u32, breedte: i32, hoogte: i32) -> Self {
        self.formulieren.insert(naam.to_string(), GevondenFormulier { vlaggen, breedte, hoogte });
        self
    }
    fn met_merk(mut self, naam: &str, waarde: &str) -> Self {
        self.merken.get_or_insert_with(BTreeMap::new).insert(naam.to_string(), waarde.to_string());
        self
    }
    fn is_stuk(&self, wat: &str) -> bool {
        self.stuk.iter().any(|s| *s == wat)
    }
}

impl Printserver for Nep {
    fn printer(&self, naam: &str) -> Option<Printer> {
        self.printers.get(naam).cloned()
    }
    fn voeg_printer_toe(&mut self, naam: &str, driver: &str, poort: &str) -> Result<(), String> {
        assert!(self.poorten.iter().any(|p| p == poort), "poort {poort} bestaat nog niet");
        assert!(!self.printers.contains_key(naam), "printer {naam} bestaat al");
        self.printers.insert(naam.to_string(), Printer { driver: driver.to_string(), poort: poort.to_string() });
        self.gedaan.push(format!("+printer {naam} op {poort}"));
        Ok(())
    }
    fn verwijder_printer(&mut self, naam: &str) -> Result<(), String> {
        if self.is_stuk("delprinter:Open PDF Studio") && naam == OUDE_PRINTERNAAM {
            return Err("access denied".to_string());
        }
        assert!(self.printers.remove(naam).is_some(), "printer {naam} bestaat niet");
        self.gedaan.push(format!("-printer {naam}"));
        Ok(())
    }
    fn zet_papier_a4(&mut self, naam: &str) -> Result<(), String> {
        if self.is_stuk("a4") {
            return Err("no".to_string());
        }
        self.gedaan.push(format!("a4 {naam}"));
        Ok(())
    }
    fn poorten(&self) -> Vec<String> {
        self.poorten.clone()
    }
    fn voeg_poort_toe(&mut self, naam: &str) -> Result<(), String> {
        assert!(!self.poorten.iter().any(|p| p == naam), "poort {naam} bestaat al");
        self.poorten.push(naam.to_string());
        self.gedaan.push(format!("+poort {naam}"));
        Ok(())
    }
    fn verwijder_poort(&mut self, naam: &str) -> Result<(), String> {
        if self.printers.values().any(|p| p.poort == naam) {
            return Err("in use".to_string());
        }
        self.poorten.retain(|p| p != naam);
        self.gedaan.push(format!("-poort {naam}"));
        Ok(())
    }
    fn grootste_maat(&self, _printer: &str) -> Option<(i32, i32)> {
        self.max
    }
    fn papiermaten(&self, _printer: &str) -> Vec<(i32, i32)> {
        self.maten.clone()
    }
    fn zoek_formulier(&self, _doel: Option<&str>, naam: &str) -> Result<Option<GevondenFormulier>, String> {
        if self.is_stuk("zoek") {
            return Err("spooler stopped".to_string());
        }
        Ok(self.formulieren.get(naam).copied())
    }
    fn voeg_formulier_toe(&mut self, doel: Option<&str>, naam: &str, breedte: i32, hoogte: i32) -> u32 {
        let sleutel = if doel.is_some() { format!("form:{naam}") } else { format!("form-server:{naam}") };
        if self.stuk.iter().any(|s| *s == sleutel) {
            return 5;
        }
        self.formulieren.insert(naam.to_string(), GevondenFormulier { vlaggen: 0, breedte, hoogte });
        self.gedaan.push(format!("+form {naam} via {}", doel.unwrap_or("server")));
        0
    }
    fn verwijder_formulier(&mut self, doel: Option<&str>, naam: &str) -> u32 {
        if self.stuk.iter().any(|s| *s == format!("delform:{naam}")) {
            return 5;
        }
        self.formulieren.remove(naam);
        self.gedaan.push(format!("-form {naam} via {}", doel.unwrap_or("server")));
        0
    }
    fn merken_bestaan(&self) -> bool {
        self.merken.is_some()
    }
    fn merk(&self, naam: &str) -> Option<String> {
        self.merken.as_ref()?.get(naam).cloned()
    }
    fn zet_merk(&mut self, naam: &str, waarde: &str) -> Result<(), String> {
        self.merken.get_or_insert_with(BTreeMap::new).insert(naam.to_string(), waarde.to_string());
        Ok(())
    }
    fn wis_merk(&mut self, naam: &str) {
        if let Some(m) = self.merken.as_mut() {
            m.remove(naam);
        }
    }
    fn ruim_merken_op(&mut self) {
        if self.merken.as_ref().is_some_and(BTreeMap::is_empty) {
            self.merken = None;
        }
    }
}

fn installatieprogramma() -> Installatie {
    Installatie { poort: POORT_DIALOOG.to_string(), bestaande_vervangen: false, alleen_bijwerken: false }
}
fn stille_update() -> Installatie {
    Installatie { poort: POORT_DIALOOG.to_string(), bestaande_vervangen: false, alleen_bijwerken: true }
}
fn app_op_opvang() -> Installatie {
    Installatie { poort: OPVANG.to_string(), bestaande_vervangen: true, alleen_bijwerken: false }
}

/// De pdf-driver zoals gemeten: grootste eigen vel 1219,2 mm lang, en A1 en
/// A0 zelf in de lijst.
fn pdf_driver(mut ps: Nep) -> Nep {
    ps.max = Some((9144, 12192));
    ps.maten = vec![(2100, 2970), (5940, 8410), (8410, 11890)];
    ps
}

fn bevat(log: &[String], stuk: &str) -> bool {
    log.iter().any(|r| r.contains(stuk))
}

// ── De tabel ────────────────────────────────────────────────────────────

#[test]
fn verlengd_vel_is_het_basisvel_plus_een_a4_breedte() {
    let basis = [("a3l", 297, 420), ("a2l", 420, 594), ("a1l", 594, 841), ("a0l", 841, 1189)];
    for (sleutel, breedte, hoogte) in basis {
        let f = formulier(sleutel).expect(sleutel);
        assert_eq!((f.breedte_mm, f.hoogte_mm), (breedte, hoogte + VERLENGING_MM), "{sleutel}");
        assert!(!f.standaardvel);
    }
}

#[test]
fn tabel_is_staand_uniek_en_past_in_een_devmode() {
    for (i, f) in FORMULIEREN.iter().enumerate() {
        assert!(f.breedte_mm < f.hoogte_mm, "{} staand", f.naam);
        // dmPaperWidth / dmPaperLength zijn 16-bits, in 0,1 mm.
        assert!(f.maat_tiende_mm().1 <= i16::MAX as i32, "{}", f.naam);
        assert_eq!(f.sleutel, f.naam.to_ascii_lowercase());
        assert!(FORMULIEREN[..i].iter().all(|g| g.naam != f.naam && g.sleutel != f.sleutel));
    }
    let standaard: Vec<&str> = FORMULIEREN.iter().filter(|f| f.standaardvel).map(|f| f.naam).collect();
    assert_eq!(standaard, ["A1", "A0"]);
}

#[test]
fn a0l_past_niet_in_de_pdf_driver_de_rest_wel() {
    let max = Some((9144, 12192));
    for f in FORMULIEREN.iter() {
        assert_eq!(f.past_binnen(max), f.naam != "A0L", "{}", f.naam);
        assert!(f.past_binnen(None));
    }
}

// ── Installeren ─────────────────────────────────────────────────────────

#[test]
fn schone_computer_krijgt_de_printer_op_de_dialoogpoort_en_de_formaten() {
    let mut ps = pdf_driver(Nep::nieuw());
    let mut log = Verslag::new();
    installeer(&mut ps, &installatieprogramma(), &mut log).unwrap();
    assert_eq!(
        ps.gedaan,
        [
            "+printer Open PDF Printer op PORTPROMPT:",
            "a4 Open PDF Printer",
            "+form A3L via Open PDF Printer",
            "+form A2L via Open PDF Printer",
            "+form A1L via Open PDF Printer",
        ]
    );
    // A1 en A0 biedt de driver zelf al aan; A0L is te lang voor hem.
    assert!(bevat(&log, "A1 (594 x 841 mm): the driver already offers this size."));
    assert!(bevat(&log, "A0L (841 x 1399 mm): skipped, larger than the maximum"));
    assert!(bevat(&log, "(914.4 x 1219.2 mm)"));
    // Alleen wat wij toevoegden staat in het register, met zijn maat.
    let merken = ps.merken.unwrap();
    assert_eq!(merken.keys().collect::<Vec<_>>(), ["A1L", "A2L", "A3L"]);
    assert_eq!(merken["A3L"], "297000x630000");
}

#[test]
fn bestaande_printer_blijft_precies_zoals_hij_is() {
    // Ook op de stille opvangpoort: het installatieprogramma zet hem nooit terug.
    let mut ps = pdf_driver(Nep::nieuw().met_printer(PRINTERNAAM, DRIVERNAAM, OPVANG));
    let mut log = Verslag::new();
    installeer(&mut ps, &installatieprogramma(), &mut log).unwrap();
    assert_eq!(ps.printers[PRINTERNAAM].poort, OPVANG);
    assert!(ps.gedaan.iter().all(|g| g.starts_with("+form")), "{:?}", ps.gedaan);
    assert!(bevat(&log, "is already installed on port"));
}

#[test]
fn stille_update_installeert_nooit_een_nieuwe_printer() {
    let mut ps = pdf_driver(Nep::nieuw());
    let mut log = Verslag::new();
    installeer(&mut ps, &stille_update(), &mut log).unwrap();
    assert!(ps.gedaan.is_empty());
    assert!(ps.merken.is_none());
    assert!(bevat(&log, "nothing to update"));

    // Een printer met dezelfde naam maar een andere driver is niet van ons.
    let mut ps = Nep::nieuw().met_printer(PRINTERNAAM, ANDERE_DRIVER, "LPT1:");
    installeer(&mut ps, &stille_update(), &mut Verslag::new()).unwrap();
    assert!(ps.gedaan.is_empty());
}

#[test]
fn stille_update_werkt_een_bestaande_printer_bij() {
    let mut ps = pdf_driver(Nep::nieuw().met_printer(PRINTERNAAM, DRIVERNAAM, OPVANG));
    installeer(&mut ps, &stille_update(), &mut Verslag::new()).unwrap();
    assert_eq!(ps.printers[PRINTERNAAM].poort, OPVANG);
    assert_eq!(ps.gedaan.len(), 3, "{:?}", ps.gedaan);
}

#[test]
fn oude_printer_gaat_weg_als_de_nieuwe_er_staat() {
    let mut ps = pdf_driver(Nep::nieuw().met_printer(OUDE_PRINTERNAAM, DRIVERNAAM, POORT_DIALOOG));
    let mut log = Verslag::new();
    installeer(&mut ps, &stille_update(), &mut log).unwrap();
    assert_eq!(ps.gedaan[..3], ["+printer Open PDF Printer op PORTPROMPT:", "a4 Open PDF Printer", "-printer Open PDF Studio"]);
    assert!(bevat(&log, "Removed the printer of older versions"));
}

#[test]
fn oude_printer_met_een_andere_driver_blijft_staan() {
    let mut ps = pdf_driver(Nep::nieuw().met_printer(OUDE_PRINTERNAAM, ANDERE_DRIVER, "LPT1:"));
    let mut log = Verslag::new();
    installeer(&mut ps, &installatieprogramma(), &mut log).unwrap();
    assert!(ps.printers.contains_key(OUDE_PRINTERNAAM));
    assert!(ps.printers.contains_key(PRINTERNAAM));
    assert!(bevat(&log, "uses another driver ('Plotter 9000'); left unchanged."));
}

#[test]
fn oude_printer_blijft_als_de_nieuwe_naam_niet_van_ons_is() {
    let mut ps = pdf_driver(
        Nep::nieuw()
            .met_printer(PRINTERNAAM, ANDERE_DRIVER, "LPT1:")
            .met_printer(OUDE_PRINTERNAAM, DRIVERNAAM, POORT_DIALOOG),
    );
    let mut log = Verslag::new();
    installeer(&mut ps, &installatieprogramma(), &mut log).unwrap();
    assert_eq!(ps.printers[PRINTERNAAM].driver, ANDERE_DRIVER);
    assert!(ps.printers.contains_key(OUDE_PRINTERNAAM));
    assert!(bevat(&log, "kept: 'Open PDF Printer' is not a printer of Open PDF Studio."));
    // De formaten gaan dan via de oude printer.
    assert!(ps.gedaan.iter().any(|g| g == "+form A3L via Open PDF Studio"));
}

#[test]
fn oude_printer_die_niet_weg_wil_is_alleen_een_opmerking() {
    let mut ps = pdf_driver(Nep::nieuw().met_printer(OUDE_PRINTERNAAM, DRIVERNAAM, POORT_DIALOOG));
    ps.stuk.push("delprinter:Open PDF Studio");
    let mut log = Verslag::new();
    installeer(&mut ps, &installatieprogramma(), &mut log).unwrap();
    assert!(bevat(&log, "Note: 'Open PDF Studio' could not be removed."));
}

#[test]
fn de_app_zet_een_bestaande_printer_opnieuw_op_de_gevraagde_poort() {
    let mut ps = pdf_driver(Nep::nieuw().met_printer(PRINTERNAAM, DRIVERNAAM, POORT_DIALOOG));
    installeer(&mut ps, &app_op_opvang(), &mut Verslag::new()).unwrap();
    assert_eq!(
        ps.gedaan[..4],
        [
            "-printer Open PDF Printer".to_string(),
            format!("+poort {OPVANG}"),
            format!("+printer Open PDF Printer op {OPVANG}"),
            "a4 Open PDF Printer".to_string(),
        ]
    );
}

#[test]
fn de_app_vervangt_nooit_een_printer_met_een_andere_driver() {
    let mut ps = Nep::nieuw().met_printer(PRINTERNAAM, ANDERE_DRIVER, "LPT1:");
    let fout = installeer(&mut ps, &app_op_opvang(), &mut Verslag::new()).unwrap_err();
    assert!(fout.contains("with another driver ('Plotter 9000') exists. It was left unchanged."));
    assert!(ps.gedaan.is_empty());
}

#[test]
fn een_poort_die_er_al_is_wordt_niet_nog_eens_toegevoegd() {
    let mut ps = pdf_driver(Nep::nieuw());
    ps.poorten.push(OPVANG.to_uppercase());
    // De nagebootste printserver weigert een poort die er al is.
    let opties = Installatie { poort: OPVANG.to_uppercase(), ..app_op_opvang() };
    installeer(&mut ps, &opties, &mut Verslag::new()).unwrap();
    assert!(!ps.gedaan.iter().any(|g| g.starts_with("+poort")));
}

#[test]
fn a4_dat_niet_lukt_is_alleen_een_opmerking() {
    let mut ps = pdf_driver(Nep::nieuw());
    ps.stuk.push("a4");
    let mut log = Verslag::new();
    installeer(&mut ps, &installatieprogramma(), &mut log).unwrap();
    assert!(ps.printers.contains_key(PRINTERNAAM));
    assert!(bevat(&log, "Note: the default paper size could not be set to A4."));
}

// ── Formulieren toevoegen ───────────────────────────────────────────────

#[test]
fn een_bestaand_formulier_wordt_nooit_gewijzigd() {
    let mut ps = pdf_driver(
        Nep::nieuw()
            // Zelfde maat, door een driver afgerond.
            .met_formulier("A3L", 2, 296_900, 630_100)
            // Zelfde naam, heel andere maat.
            .met_formulier("A2L", 0, 100_000, 200_000),
    );
    let voor = ps.formulieren.clone();
    let mut log = Verslag::new();
    installeer(&mut ps, &installatieprogramma(), &mut log).unwrap();
    assert_eq!(ps.formulieren["A3L"], voor["A3L"]);
    assert_eq!(ps.formulieren["A2L"], voor["A2L"]);
    assert!(bevat(&log, "A3L (297 x 630 mm): already present."));
    assert!(bevat(&log, "a form named 'A2L' with another size (100 x 200 mm) exists; left unchanged."));
    // En ze worden niet als van ons gemerkt.
    assert_eq!(ps.merken.unwrap().keys().collect::<Vec<_>>(), ["A1L"]);
}

#[test]
fn standaardvel_komt_erbij_als_de_driver_het_niet_aanbiedt() {
    // Een driver zonder A1/A0 in zijn lijst en zonder grens.
    let mut ps = Nep::nieuw();
    installeer(&mut ps, &installatieprogramma(), &mut Verslag::new()).unwrap();
    let toegevoegd: Vec<&String> = ps.formulieren.keys().collect();
    assert_eq!(toegevoegd, ["A0", "A0L", "A1", "A1L", "A2L", "A3L"]);
    // Liggend opgegeven door de driver telt ook als dezelfde maat.
    let mut ps = Nep::nieuw();
    ps.maten = vec![(8410, 5940)];
    installeer(&mut ps, &installatieprogramma(), &mut Verslag::new()).unwrap();
    assert!(!ps.formulieren.contains_key("A1"));
    assert!(ps.formulieren.contains_key("A0"));
}

#[test]
fn geweigerd_op_de_printer_gaat_via_de_printserver() {
    let mut ps = pdf_driver(Nep::nieuw());
    ps.stuk.push("form:A3L");
    installeer(&mut ps, &installatieprogramma(), &mut Verslag::new()).unwrap();
    assert!(ps.gedaan.iter().any(|g| g == "+form A3L via server"));
    assert!(ps.merken.unwrap().contains_key("A3L"));
}

#[test]
fn formulier_dat_nergens_lukt_telt_als_mislukt_zonder_de_printer_te_raken() {
    let mut ps = pdf_driver(Nep::nieuw());
    ps.stuk.extend(["form:A3L", "form-server:A3L"]);
    let mut log = Verslag::new();
    installeer(&mut ps, &installatieprogramma(), &mut log).unwrap();
    assert!(ps.printers.contains_key(PRINTERNAAM));
    assert!(bevat(&log, "A3L (297 x 630 mm): could not be added (Windows error 5)."));
    assert!(bevat(&log, "Note: 1 paper size(s) could not be added."));
    assert!(!ps.merken.unwrap().contains_key("A3L"));
}

#[test]
fn printserver_die_niet_antwoordt_maakt_de_printer_niet_ongedaan() {
    let mut ps = pdf_driver(Nep::nieuw());
    ps.stuk.push("zoek");
    let mut log = Verslag::new();
    installeer(&mut ps, &installatieprogramma(), &mut log).unwrap();
    assert!(ps.printers.contains_key(PRINTERNAAM));
    assert!(bevat(&log, "Note: the extra paper sizes could not be added. spooler stopped"));
}

// ── Weghalen ────────────────────────────────────────────────────────────

#[test]
fn weghalen_na_installeren_laat_niets_achter() {
    let mut ps = pdf_driver(Nep::nieuw());
    installeer(&mut ps, &app_op_opvang(), &mut Verslag::new()).unwrap();
    ps.gedaan.clear();
    let mut log = Verslag::new();
    verwijder(&mut ps, &mut log).unwrap();
    assert!(ps.printers.is_empty());
    assert!(ps.formulieren.is_empty());
    assert!(ps.merken.is_none());
    assert_eq!(ps.poorten, [POORT_DIALOOG]);
    // Formulieren eerst, dan de printer, dan de poort.
    assert_eq!(ps.gedaan.last().unwrap(), &format!("-poort {OPVANG}"));
    assert_eq!(ps.gedaan[ps.gedaan.len() - 2], "-printer Open PDF Printer");
    assert!(bevat(&log, "Removed 'Open PDF Printer'."));
}

#[test]
fn weghalen_raakt_geen_printer_met_een_andere_driver() {
    let mut ps = Nep::nieuw()
        .met_printer(PRINTERNAAM, ANDERE_DRIVER, "LPT1:")
        .met_printer(OUDE_PRINTERNAAM, DRIVERNAAM, POORT_DIALOOG);
    let mut log = Verslag::new();
    verwijder(&mut ps, &mut log).unwrap();
    assert!(ps.printers.contains_key(PRINTERNAAM));
    assert!(!ps.printers.contains_key(OUDE_PRINTERNAAM));
    assert!(bevat(&log, "'Open PDF Printer' uses another driver ('Plotter 9000'); left unchanged."));
    assert!(bevat(&log, "No paper sizes were added by Open PDF Studio."));
}

#[test]
fn alleen_eigen_ongewijzigde_formulieren_gaan_weg() {
    let mut ps = Nep::nieuw()
        .met_printer(PRINTERNAAM, DRIVERNAAM, POORT_DIALOOG)
        // Van ons en ongewijzigd.
        .met_formulier("A3L", 0, 297_000, 630_000)
        .met_merk("A3L", "297000x630000")
        // Van ons, maar sindsdien gewijzigd.
        .met_formulier("A2L", 0, 420_000, 800_000)
        .met_merk("A2L", "420000x804000")
        // Zelfde maat, maar nu van een driver.
        .met_formulier("A1L", 2, 594_000, 1_051_000)
        .met_merk("A1L", "594000x1051000")
        // Van iemand anders: niet gemerkt.
        .met_formulier("A0L", 0, 841_000, 1_399_000)
        // Gemerkt, maar al weg.
        .met_merk("A1", "594000x841000");
    let mut log = Verslag::new();
    verwijder(&mut ps, &mut log).unwrap();
    assert_eq!(ps.formulieren.keys().collect::<Vec<_>>(), ["A0L", "A1L", "A2L"]);
    assert!(bevat(&log, "A3L (297 x 630 mm): removed."));
    assert!(bevat(&log, "A2L (420 x 804 mm): changed since it was added; left in place."));
    assert!(bevat(&log, "A1L (594 x 1051 mm): changed since it was added; left in place."));
    // Niets meer van ons: de lijst is weg.
    assert!(ps.merken.is_none());
}

#[test]
fn formulier_dat_niet_weg_wil_blijft_gemerkt() {
    let mut ps = Nep::nieuw().met_formulier("A3L", 0, 297_000, 630_000).met_merk("A3L", "297000x630000");
    ps.stuk.push("delform:A3L");
    let mut log = Verslag::new();
    verwijder(&mut ps, &mut log).unwrap();
    assert!(bevat(&log, "A3L (297 x 630 mm): could not be removed (Windows error 5)."));
    assert!(bevat(&log, "Note: 1 paper size(s) could not be removed."));
    assert_eq!(ps.merken.unwrap()["A3L"], "297000x630000");
}

#[test]
fn een_poort_die_nog_in_gebruik_is_blijft_staan() {
    let oud = "C:\\ProgramData\\OpenPDFStudio\\print-capture\\out.pdf";
    let mut ps = Nep::nieuw().met_printer("Mijn printer", ANDERE_DRIVER, OPVANG);
    ps.poorten.extend([oud.to_string(), "LPT1:".to_string()]);
    verwijder(&mut ps, &mut Verslag::new()).unwrap();
    assert_eq!(ps.poorten, [POORT_DIALOOG, OPVANG, "LPT1:"]);
}

#[test]
fn alleen_onze_poorten_tellen() {
    for (poort, van_ons) in [
        (OPVANG, true),
        ("c:\\users\\X\\appdata\\local\\openpdfprinter\\SPOOL\\LATEST.PDF", true),
        ("C:\\Temp\\OpenPDFStudio-print-capture-1.pdf", true),
        ("C:\\Temp\\OpenPDFPrinter\\print-capture.pdf", true),
        ("C:\\print-capture\\OpenPDFPrinter.pdf", false),
        ("C:\\OpenPDFPrinter\\spool\\latest.pdf.bak", false),
        ("PORTPROMPT:", false),
        ("LPT1:", false),
    ] {
        assert_eq!(is_onze_poort(poort), van_ons, "{poort}");
    }
}

// ── De opdrachtregel ────────────────────────────────────────────────────

fn args(tekst: &[&str]) -> Vec<String> {
    tekst.iter().map(|s| s.to_string()).collect()
}

#[test]
fn zonder_printer_argument_start_het_programma_gewoon() {
    assert!(lees_opdracht(&args(&["app.exe"])).is_none());
    assert!(lees_opdracht(&args(&["app.exe", "C:\\map\\printer.pdf"])).is_none());
    assert!(lees_opdracht(&args(&["app.exe", "--combine", "install"])).is_none());
}

#[test]
fn opdrachten_van_het_installatieprogramma() {
    let (opdracht, log) = lees_opdracht(&args(&["app.exe", "--printer", "install"])).unwrap().unwrap();
    assert_eq!(opdracht, Opdracht::Installeer(installatieprogramma()));
    assert_eq!(log, None);
    // Een stille update vervangt nooit, wat er verder ook staat.
    let (opdracht, _) = lees_opdracht(&args(&["app.exe", "--printer", "upgrade", "--replace"])).unwrap().unwrap();
    assert_eq!(opdracht, Opdracht::Installeer(stille_update()));
    let (opdracht, _) = lees_opdracht(&args(&["app.exe", "--printer", "remove"])).unwrap().unwrap();
    assert_eq!(opdracht, Opdracht::Verwijder);
}

#[test]
fn opdracht_van_de_app_met_poort_en_logbestand() {
    let regel = args(&["app.exe", "--printer", "install", "--port", OPVANG, "--replace", "--log", "C:\\t\\log.txt"]);
    let (opdracht, log) = lees_opdracht(&regel).unwrap().unwrap();
    assert_eq!(opdracht, Opdracht::Installeer(app_op_opvang()));
    assert_eq!(log.as_deref(), Some("C:\\t\\log.txt"));
}

#[test]
fn onbekende_opdracht_doet_niets() {
    assert!(lees_opdracht(&args(&["app.exe", "--printer", "wipe"])).unwrap().is_err());
    assert!(lees_opdracht(&args(&["app.exe", "--printer"])).unwrap().is_err());
}

#[test]
fn afsluitcode_volgt_de_uitkomst() {
    let mut ps = pdf_driver(Nep::nieuw());
    let (log, code) = voer_uit(&mut ps, &Opdracht::Installeer(installatieprogramma()));
    assert_eq!(code, 0);
    assert!(bevat(&log, "installed on port 'PORTPROMPT:'."));
    let mut ps = Nep::nieuw().met_printer(PRINTERNAAM, ANDERE_DRIVER, "LPT1:");
    let (log, code) = voer_uit(&mut ps, &Opdracht::Installeer(app_op_opvang()));
    assert_eq!(code, 1);
    assert!(log.last().unwrap().starts_with("Error: A printer named"));
}

/// Leest een opdrachtregel terug zoals een Windows-programma dat doet.
fn ontleed(regel: &str) -> Vec<String> {
    let mut uit = Vec::new();
    let mut huidig = String::new();
    let mut binnen = false;
    let mut bezig = false;
    let tekens: Vec<char> = regel.chars().collect();
    let mut i = 0;
    while i < tekens.len() {
        let mut strepen = 0;
        while i < tekens.len() && tekens[i] == '\\' {
            strepen += 1;
            i += 1;
        }
        if i < tekens.len() && tekens[i] == '"' {
            huidig.push_str(&"\\".repeat(strepen / 2));
            if strepen % 2 == 1 {
                huidig.push('"');
            } else {
                binnen = !binnen;
            }
            bezig = true;
            i += 1;
            continue;
        }
        huidig.push_str(&"\\".repeat(strepen));
        if strepen > 0 {
            bezig = true;
        }
        if i >= tekens.len() {
            break;
        }
        if tekens[i] == ' ' && !binnen {
            if bezig {
                uit.push(std::mem::take(&mut huidig));
                bezig = false;
            }
        } else {
            huidig.push(tekens[i]);
            bezig = true;
        }
        i += 1;
    }
    if bezig {
        uit.push(huidig);
    }
    uit
}

#[test]
fn geciteerd_argument_komt_ongewijzigd_terug() {
    for argument in [
        OPVANG,
        "C:\\Users\\Jan de Vries\\AppData\\Local\\OpenPDFPrinter\\spool\\latest.pdf",
        "C:\\map met spatie\\",
        "naam \"tussen\" haken",
        "eindigt op \\\"",
        "",
    ] {
        let regel = format!("--port {} --replace", citeer(argument));
        assert_eq!(ontleed(&regel), ["--port", argument, "--replace"], "{argument}");
    }
}
