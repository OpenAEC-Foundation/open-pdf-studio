//! De virtuele printer "Open PDF Printer" en zijn extra papierformaten:
//! installeren, bijwerken en weghalen via de printspooler van Windows.
//!
//! EÉN tabel (`FORMULIEREN`) is de bron voor alles:
//! - het printpad van de app haalt er de maten van A1, A0 en de verlengde
//!   vellen (A3L, A2L, A1L, A0L) uit;
//! - `installeer` zet dezelfde maten als formulier op de printserver, zodat
//!   ándere programma's ze in hun printdialoog kunnen kiezen bij elke printer
//!   waarvan de driver formulieren van de printserver aanneemt.
//!
//! Een verlengd vel is het basisvel plus één A4-breedte (210 mm) in de
//! lengte; het vouwt terug naar A4.
//!
//! Opbouw:
//! - de beslissingen (`installeer`, `verwijder`) werken op de trait
//!   `Printserver` en zijn op elk platform te testen met een nagebootste
//!   printserver (zie de tests onderaan);
//! - `winspool` is de echte printserver (alleen Windows);
//! - `opdracht` is de opdrachtregel `--printer install|upgrade|remove` van het
//!   hoofdprogramma: het installatieprogramma en de app (met
//!   beheerdersrechten, `verhoogd`) starten daarmee hetzelfde ondertekende
//!   programma in plaats van een script.
//!
//! Regels die overal gelden:
//! - alleen printers met de ingebouwde pdf-driver zijn van ons: een eigen
//!   printer van de gebruiker met toevallig dezelfde naam blijft staan;
//! - een bestaand formulier wordt nooit gewijzigd of vervangen;
//! - alleen formulieren die wij zelf toevoegden (bijgehouden in het register)
//!   gaan later weer weg, en alleen zolang ze nog zijn wat we toevoegden.

#![cfg_attr(not(target_os = "windows"), allow(dead_code))]

#[cfg(target_os = "windows")]
pub mod verhoogd;
#[cfg(target_os = "windows")]
pub mod winspool;

/// Naam van de virtuele printer.
pub const PRINTERNAAM: &str = "Open PDF Printer";
/// Naam die oudere versies gebruikten; wordt bij installatie opgeruimd.
pub const OUDE_PRINTERNAAM: &str = "Open PDF Studio";
/// De ingebouwde pdf-driver van Windows.
pub const DRIVERNAAM: &str = "Microsoft Print to PDF";
/// Poort die bij elke afdruk het venster Opslaan als toont.
pub const POORT_DIALOOG: &str = "PORTPROMPT:";
/// Registersleutel (HKLM, 64-bits weergave) waarin staat welke formulieren
/// wíj hebben toegevoegd. Alleen die halen we later weer weg.
pub const REGISTERSLEUTEL: &str = "SOFTWARE\\OpenPDFPrinter\\Forms";

/// Een papierformaat dat de app kent maar waarvoor Windows geen vaste
/// `DMPAPER_*`-code heeft.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Formulier {
    /// Sleutel in de Pagina-instelling en de Printdialoog ("a3l").
    pub sleutel: &'static str,
    /// Naam van het formulier op de printserver ("A3L").
    pub naam: &'static str,
    /// Vel staand: korte zijde in mm.
    pub breedte_mm: u32,
    /// Vel staand: lange zijde in mm.
    pub hoogte_mm: u32,
    /// Standaardvel (A1, A0) dat Windows of de driver vaak zelf al levert,
    /// soms onder een andere naam ("ISOA1"). Alleen toevoegen als er geen
    /// formulier met deze naam is én de driver deze maat nog niet aanbiedt.
    pub standaardvel: bool,
}

impl Formulier {
    /// Maat in duizendsten van een millimeter, de eenheid van `FORM_INFO_1`.
    pub fn maat_duizendste_mm(&self) -> (u32, u32) {
        (self.breedte_mm * 1000, self.hoogte_mm * 1000)
    }

    /// Maat in tienden van een millimeter, de eenheid van `dmPaperWidth` /
    /// `dmPaperLength` en van `DC_MAXEXTENT`.
    pub fn maat_tiende_mm(&self) -> (i32, i32) {
        (self.breedte_mm as i32 * 10, self.hoogte_mm as i32 * 10)
    }

    /// Past dit vel binnen de grootste eigen maat van een driver
    /// (`DC_MAXEXTENT`, in 0,1 mm)? Onbekende grens (`None`) telt als passend:
    /// dan beslist de driver zelf.
    pub fn past_binnen(&self, max_tiende_mm: Option<(i32, i32)>) -> bool {
        match max_tiende_mm {
            Some((max_breedte, max_lengte)) => {
                let (b, l) = self.maat_tiende_mm();
                b <= max_breedte && l <= max_lengte
            }
            None => true,
        }
    }

    /// "A3L (297 x 630 mm)", voor het verslag.
    fn tekst(&self) -> String {
        format!("{} ({} x {} mm)", self.naam, self.breedte_mm, self.hoogte_mm)
    }

    /// Wat er in het register staat bij een formulier dat wij toevoegden.
    fn merk(&self) -> String {
        let (b, h) = self.maat_duizendste_mm();
        format!("{b}x{h}")
    }
}

/// Breedte van een A4 in mm: zoveel langer is een verlengd vel.
pub const VERLENGING_MM: u32 = 210;

/// De extra formaten. Volgorde = volgorde van toevoegen.
pub const FORMULIEREN: [Formulier; 6] = [
    Formulier { sleutel: "a1", naam: "A1", breedte_mm: 594, hoogte_mm: 841, standaardvel: true },
    Formulier { sleutel: "a0", naam: "A0", breedte_mm: 841, hoogte_mm: 1189, standaardvel: true },
    Formulier { sleutel: "a3l", naam: "A3L", breedte_mm: 297, hoogte_mm: 630, standaardvel: false },
    Formulier { sleutel: "a2l", naam: "A2L", breedte_mm: 420, hoogte_mm: 804, standaardvel: false },
    Formulier { sleutel: "a1l", naam: "A1L", breedte_mm: 594, hoogte_mm: 1051, standaardvel: false },
    // Langer dan het grootste vel (1219,2 mm) dat de ingebouwde pdf-driver
    // opgeeft: voor zo'n driver wordt hij overgeslagen, het printpad valt
    // terug op het papier van de printer. Een driver die het vel wel aankan
    // krijgt hem wel.
    Formulier { sleutel: "a0l", naam: "A0L", breedte_mm: 841, hoogte_mm: 1399, standaardvel: false },
];

/// Het formulier bij een sleutel uit de Pagina-instelling.
pub fn formulier(sleutel: &str) -> Option<&'static Formulier> {
    FORMULIEREN.iter().find(|f| f.sleutel == sleutel)
}

/// Een printer zoals de spooler hem kent.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Printer {
    pub driver: String,
    pub poort: String,
}

impl Printer {
    /// Van ons: op de ingebouwde pdf-driver.
    fn van_ons(&self) -> bool {
        self.driver.eq_ignore_ascii_case(DRIVERNAAM)
    }
}

/// Een formulier op de printserver. Maten in duizendsten van een millimeter;
/// `vlaggen` 0 = toegevoegd door een gebruiker of een programma.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct GevondenFormulier {
    pub vlaggen: u32,
    pub breedte: i32,
    pub hoogte: i32,
}

/// Win32-fouten "bestaat al" bij het toevoegen van een formulier
/// (ERROR_FILE_EXISTS, ERROR_ALREADY_EXISTS).
pub fn bestaat_al(fout: u32) -> bool {
    fout == 80 || fout == 183
}

/// Wat de beslissingen van de printserver nodig hebben. `doel` bij de
/// formulieren: de printer waardoorheen met de printserver gepraat wordt, of
/// `None` voor de printserver zelf. Foutcodes zijn Win32-fouten, 0 = gelukt.
pub trait Printserver {
    fn printer(&self, naam: &str) -> Option<Printer>;
    fn voeg_printer_toe(&mut self, naam: &str, driver: &str, poort: &str) -> Result<(), String>;
    fn verwijder_printer(&mut self, naam: &str) -> Result<(), String>;
    /// Standaardpapier A4, zodat de driver of de landinstelling geen ander
    /// formaat kiest.
    fn zet_papier_a4(&mut self, naam: &str) -> Result<(), String>;

    fn poorten(&self) -> Vec<String>;
    fn voeg_poort_toe(&mut self, naam: &str) -> Result<(), String>;
    /// Een poort die nog in gebruik is blijft staan (fout).
    fn verwijder_poort(&mut self, naam: &str) -> Result<(), String>;

    /// Grootste eigen papiermaat van de driver in 0,1 mm, als hij die opgeeft.
    fn grootste_maat(&self, printer: &str) -> Option<(i32, i32)>;
    /// Papiermaten die de driver aanbiedt, in 0,1 mm.
    fn papiermaten(&self, printer: &str) -> Vec<(i32, i32)>;
    fn zoek_formulier(&self, doel: Option<&str>, naam: &str) -> Result<Option<GevondenFormulier>, String>;
    fn voeg_formulier_toe(&mut self, doel: Option<&str>, naam: &str, breedte: i32, hoogte: i32) -> u32;
    fn verwijder_formulier(&mut self, doel: Option<&str>, naam: &str) -> u32;

    /// Is er een lijst van formulieren die wij toevoegden?
    fn merken_bestaan(&self) -> bool;
    fn merk(&self, naam: &str) -> Option<String>;
    fn zet_merk(&mut self, naam: &str, waarde: &str) -> Result<(), String>;
    fn wis_merk(&mut self, naam: &str);
    /// Haalt de lijst weg als hij leeg is.
    fn ruim_merken_op(&mut self);
}

/// Hoe de printer geïnstalleerd wordt.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Installatie {
    /// Poortnaam: `POORT_DIALOOG`, of het pad van het opvangbestand.
    pub poort: String,
    /// Een bestaande "Open PDF Printer" (met onze driver) opnieuw aanmaken op
    /// `poort`. De app doet dat als de gebruiker daar zelf om vraagt; het
    /// installatieprogramma nooit: een upgrade laat de printer precies zoals
    /// hij is, ook als hij op de stille opvangpoort staat.
    pub bestaande_vervangen: bool,
    /// Stille update: alleen iets doen als een van onze printers er al is,
    /// zodat een update nooit een printer installeert die de gebruiker niet
    /// wilde.
    pub alleen_bijwerken: bool,
}

/// Het verslag: regels voor het installatielog.
pub type Verslag = Vec<String>;

/// Plekken in de papierlijst van de driver met deze maat (onder welke naam
/// ook), binnen 1 mm.
fn driver_biedt_maat(maten: &[(i32, i32)], f: &Formulier) -> bool {
    let (b, h) = f.maat_tiende_mm();
    maten.iter().any(|&(x, y)| {
        let (kort, lang) = (x.min(y), x.max(y));
        (kort - b).abs() <= 10 && (lang - h).abs() <= 10
    })
}

/// Dezelfde maat binnen 1 mm? Formulieren uit een driver zijn vaak afgerond.
fn zelfde_maat(gevonden: &GevondenFormulier, f: &Formulier) -> bool {
    let (b, h) = f.maat_duizendste_mm();
    (gevonden.breedte - b as i32).abs() <= 1000 && (gevonden.hoogte - h as i32).abs() <= 1000
}

/// Voegt de ontbrekende formulieren toe. Wijzigt of vervangt nooit een
/// bestaand formulier. Geeft het aantal dat niet toegevoegd kon worden.
fn voeg_formulieren_toe(ps: &mut dyn Printserver, printer: &str, log: &mut Verslag) -> Result<u32, String> {
    let mut mislukt = 0;
    let max = ps.grootste_maat(printer);
    let maten = ps.papiermaten(printer);
    for f in FORMULIEREN.iter() {
        let tekst = f.tekst();
        if !f.past_binnen(max) {
            let (mb, ml) = max.unwrap_or((0, 0));
            log.push(format!(
                "Paper size {tekst}: skipped, larger than the maximum of '{printer}' ({} x {} mm).",
                mb as f64 / 10.0,
                ml as f64 / 10.0
            ));
            continue;
        }
        if let Some(gevonden) = ps.zoek_formulier(Some(printer), f.naam)? {
            if zelfde_maat(&gevonden, f) {
                log.push(format!("Paper size {tekst}: already present."));
            } else {
                log.push(format!(
                    "Paper size {tekst}: a form named '{}' with another size ({} x {} mm) exists; left unchanged.",
                    f.naam,
                    gevonden.breedte as f64 / 1000.0,
                    gevonden.hoogte as f64 / 1000.0
                ));
            }
            continue;
        }
        if f.standaardvel && driver_biedt_maat(&maten, f) {
            log.push(format!("Paper size {tekst}: the driver already offers this size."));
            continue;
        }
        let (b, h) = f.maat_duizendste_mm();
        // Eerst op de printer en, als dat geweigerd wordt, op de printserver.
        let mut fout = ps.voeg_formulier_toe(Some(printer), f.naam, b as i32, h as i32);
        if fout != 0 && !bestaat_al(fout) {
            let op_server = ps.voeg_formulier_toe(None, f.naam, b as i32, h as i32);
            if op_server == 0 || bestaat_al(op_server) {
                fout = op_server;
            }
        }
        if fout == 0 {
            ps.zet_merk(f.naam, &f.merk())?;
            log.push(format!("Paper size {tekst}: added."));
        } else if bestaat_al(fout) {
            log.push(format!("Paper size {tekst}: already exists."));
        } else {
            mislukt += 1;
            log.push(format!("Paper size {tekst}: could not be added (Windows error {fout})."));
        }
    }
    Ok(mislukt)
}

/// Haalt alleen de formulieren weg die wij zelf toevoegden (het register) en
/// alleen zolang ze nog zijn wat we toevoegden. Geeft het aantal dat niet
/// weggehaald kon worden.
fn verwijder_formulieren(ps: &mut dyn Printserver, doel: Option<&str>, log: &mut Verslag) -> Result<u32, String> {
    if !ps.merken_bestaan() {
        log.push("No paper sizes were added by Open PDF Studio.".to_string());
        return Ok(0);
    }
    let mut mislukt = 0;
    for f in FORMULIEREN.iter() {
        let tekst = f.tekst();
        let Some(merk) = ps.merk(f.naam) else { continue };
        let Some(gevonden) = ps.zoek_formulier(doel, f.naam)? else {
            ps.wis_merk(f.naam);
            continue;
        };
        let (b, h) = f.maat_duizendste_mm();
        if gevonden.vlaggen != 0 || gevonden.breedte != b as i32 || gevonden.hoogte != h as i32 || merk != f.merk() {
            ps.wis_merk(f.naam);
            log.push(format!("Paper size {tekst}: changed since it was added; left in place."));
            continue;
        }
        let mut fout = ps.verwijder_formulier(doel, f.naam);
        if fout != 0 && doel.is_some() && ps.verwijder_formulier(None, f.naam) == 0 {
            fout = 0;
        }
        if fout == 0 {
            ps.wis_merk(f.naam);
            log.push(format!("Paper size {tekst}: removed."));
        } else {
            mislukt += 1;
            log.push(format!("Paper size {tekst}: could not be removed (Windows error {fout})."));
        }
    }
    ps.ruim_merken_op();
    Ok(mislukt)
}

/// Installeert de printer (zie `Installatie`), ruimt de printer van oudere
/// versies op en voegt de formulieren toe. Een fout rond de printer zelf is
/// `Err`; een fout rond de formulieren maakt de printer nooit ongedaan en
/// staat alleen in het verslag.
pub fn installeer(ps: &mut dyn Printserver, opties: &Installatie, log: &mut Verslag) -> Result<(), String> {
    let mut huidige = ps.printer(PRINTERNAAM);
    let oude = ps.printer(OUDE_PRINTERNAAM);
    let van_ons = |p: &Option<Printer>| p.as_ref().is_some_and(Printer::van_ons);

    if opties.alleen_bijwerken && !(van_ons(&huidige) || van_ons(&oude)) {
        log.push("No virtual printer of Open PDF Studio is installed; nothing to update.".to_string());
        return Ok(());
    }

    if let (Some(p), true) = (&huidige, opties.bestaande_vervangen) {
        if !p.van_ons() {
            return Err(format!(
                "A printer named '{PRINTERNAAM}' with another driver ('{}') exists. It was left unchanged.",
                p.driver
            ));
        }
        ps.verwijder_printer(PRINTERNAAM)?;
        huidige = None;
    }

    match &huidige {
        // Een bestaande printer nooit terugzetten: hij kan op de stille
        // opvangpoort staan.
        Some(p) => log.push(format!(
            "'{PRINTERNAAM}' is already installed on port '{}'; left unchanged.",
            p.poort
        )),
        None => {
            if !ps.poorten().iter().any(|p| p.eq_ignore_ascii_case(&opties.poort)) {
                ps.voeg_poort_toe(&opties.poort)?;
            }
            ps.voeg_printer_toe(PRINTERNAAM, DRIVERNAAM, &opties.poort)?;
            if let Err(e) = ps.zet_papier_a4(PRINTERNAAM) {
                log.push(format!("Note: the default paper size could not be set to A4. {e}"));
            }
            log.push(format!("'{PRINTERNAAM}' installed on port '{}'.", opties.poort));
        }
    }

    // De printer van oudere versies: alleen als hij echt van ons is en pas
    // als de nieuwe er staat.
    if let Some(p) = &oude {
        if !p.van_ons() {
            log.push(format!("'{OUDE_PRINTERNAAM}' uses another driver ('{}'); left unchanged.", p.driver));
        } else if !van_ons(&ps.printer(PRINTERNAAM)) {
            log.push(format!("'{OUDE_PRINTERNAAM}' kept: '{PRINTERNAAM}' is not a printer of Open PDF Studio."));
        } else {
            match ps.verwijder_printer(OUDE_PRINTERNAAM) {
                Ok(()) => log.push(format!("Removed the printer of older versions, '{OUDE_PRINTERNAAM}'.")),
                Err(e) => log.push(format!("Note: '{OUDE_PRINTERNAAM}' could not be removed. {e}")),
            }
        }
    }

    // Extra papierformaten, gemeten aan onze eigen printer.
    let doel = [PRINTERNAAM, OUDE_PRINTERNAAM].into_iter().find(|n| van_ons(&ps.printer(n)));
    let Some(doel) = doel else {
        log.push("No printer of Open PDF Studio to add the paper sizes to.".to_string());
        return Ok(());
    };
    match voeg_formulieren_toe(ps, doel, log) {
        Ok(0) => {}
        Ok(n) => log.push(format!("Note: {n} paper size(s) could not be added.")),
        Err(e) => log.push(format!("Note: the extra paper sizes could not be added. {e}")),
    }
    Ok(())
}

/// Een poort die alleen onze printers gebruikten: het opvangbestand van deze
/// of een oudere versie.
fn is_onze_poort(naam: &str) -> bool {
    let n = naam.to_ascii_lowercase();
    // `eerst` ergens in de naam, en daarna nog `dan`.
    let na_elkaar = |eerst: &str, dan: &str| n.find(eerst).is_some_and(|i| n[i + eerst.len()..].contains(dan));
    na_elkaar("openpdfstudio", "print-capture")
        || na_elkaar("openpdfprinter", "print-capture")
        || n.ends_with("\\openpdfprinter\\spool\\latest.pdf")
}

/// Zet een argument tussen aanhalingstekens voor een Windows-opdrachtregel,
/// zo dat het programma precies deze tekst terugleest (ook met spaties,
/// aanhalingstekens en een schuine streep aan het eind).
pub fn citeer(argument: &str) -> String {
    let mut uit = String::from("\"");
    let mut strepen = 0;
    for teken in argument.chars() {
        match teken {
            '\\' => strepen += 1,
            '"' => {
                // Strepen vóór een aanhalingsteken tellen dubbel, plus één.
                uit.push_str(&"\\".repeat(strepen * 2 + 1));
                uit.push('"');
                strepen = 0;
            }
            _ => {
                uit.push_str(&"\\".repeat(strepen));
                uit.push(teken);
                strepen = 0;
            }
        }
    }
    // Strepen vóór het sluitende aanhalingsteken tellen dubbel.
    uit.push_str(&"\\".repeat(strepen * 2));
    uit.push('"');
    uit
}

/// Haalt onze formulieren, beide printernamen en onze poorten weg.
pub fn verwijder(ps: &mut dyn Printserver, log: &mut Verslag) -> Result<(), String> {
    // Eerst de formulieren: weghalen gaat via een printer of de printserver.
    let doel = [PRINTERNAAM, OUDE_PRINTERNAAM].into_iter().find(|n| ps.printer(n).is_some());
    match verwijder_formulieren(ps, doel, log) {
        Ok(0) => {}
        Ok(n) => log.push(format!("Note: {n} paper size(s) could not be removed.")),
        Err(e) => log.push(format!("Note: the extra paper sizes could not be removed. {e}")),
    }

    // Beide namen, en alleen printers met onze driver.
    for naam in [PRINTERNAAM, OUDE_PRINTERNAAM] {
        let Some(p) = ps.printer(naam) else { continue };
        if !p.van_ons() {
            log.push(format!("'{naam}' uses another driver ('{}'); left unchanged.", p.driver));
            continue;
        }
        ps.verwijder_printer(naam)?;
        log.push(format!("Removed '{naam}'."));
    }

    // Poorten die alleen onze printers gebruikten; een poort die nog in
    // gebruik is blijft staan.
    for poort in ps.poorten() {
        if is_onze_poort(&poort) {
            let _ = ps.verwijder_poort(&poort);
        }
    }
    Ok(())
}

/// De opdrachtregel `--printer <install|upgrade|remove>` met de opties
/// `--port <naam>`, `--replace` en `--log <bestand>`.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Opdracht {
    Installeer(Installatie),
    Verwijder,
}

/// Leest de opdracht uit de argumenten van het programma. `None`: geen
/// printeropdracht, het programma start gewoon. `Some(Err)`: wel `--printer`,
/// maar niet te begrijpen. Het tweede deel is het logbestand, als dat gevraagd
/// is.
pub fn lees_opdracht(args: &[String]) -> Option<Result<(Opdracht, Option<String>), String>> {
    let plek = args.iter().position(|a| a == "--printer")?;
    let waarde_na = |vlag: &str| -> Option<String> {
        args.iter().position(|a| a == vlag).and_then(|i| args.get(i + 1)).cloned()
    };
    let poort = waarde_na("--port").unwrap_or_else(|| POORT_DIALOOG.to_string());
    let vervangen = args.iter().any(|a| a == "--replace");
    let log = waarde_na("--log");
    let opdracht = match args.get(plek + 1).map(String::as_str) {
        Some("install") => Opdracht::Installeer(Installatie { poort, bestaande_vervangen: vervangen, alleen_bijwerken: false }),
        // Het installatieprogramma bij een stille update: nooit vervangen.
        Some("upgrade") => Opdracht::Installeer(Installatie { poort, bestaande_vervangen: false, alleen_bijwerken: true }),
        Some("remove") => Opdracht::Verwijder,
        anders => return Some(Err(format!("--printer: unknown action {anders:?} (install, upgrade or remove)"))),
    };
    Some(Ok((opdracht, log)))
}

/// Voert een opdracht uit op een printserver. Geeft het verslag en de
/// afsluitcode: 0 = gelukt, 1 = mislukt (de laatste regel zegt waarom).
pub fn voer_uit(ps: &mut dyn Printserver, opdracht: &Opdracht) -> (Verslag, i32) {
    let mut log = Verslag::new();
    let uitkomst = match opdracht {
        Opdracht::Installeer(opties) => installeer(ps, opties, &mut log),
        Opdracht::Verwijder => verwijder(ps, &mut log),
    };
    match uitkomst {
        Ok(()) => (log, 0),
        Err(e) => {
            log.push(format!("Error: {e}"));
            (log, 1)
        }
    }
}

/// Voor `main`: voert een printeropdracht van de opdrachtregel uit op de echte
/// printserver en geeft de afsluitcode, of `None` als er geen printeropdracht
/// is. Het verslag gaat naar de standaarduitvoer (het installatieprogramma
/// neemt dat over in zijn log) en, met `--log`, naar een bestand (zo leest de
/// app het verslag van het programma dat met beheerdersrechten draaide).
pub fn opdracht_van_opdrachtregel(args: &[String]) -> Option<i32> {
    let (verslag, code, logbestand) = match lees_opdracht(args)? {
        Err(e) => (vec![format!("Error: {e}")], 2, None),
        Ok((opdracht, logbestand)) => {
            #[cfg(target_os = "windows")]
            let (verslag, code) = voer_uit(&mut winspool::Spooler, &opdracht);
            #[cfg(not(target_os = "windows"))]
            let (verslag, code) = {
                let _ = &opdracht;
                (vec!["Error: the virtual printer is only supported on Windows".to_string()], 1)
            };
            (verslag, code, logbestand)
        }
    };
    use std::io::Write;
    let mut uit = std::io::stdout();
    for regel in &verslag {
        let _ = writeln!(uit, "{regel}");
    }
    if let Some(pad) = logbestand {
        let _ = std::fs::write(pad, verslag.join("\n"));
    }
    Some(code)
}

#[cfg(test)]
mod tests;
