//! Printkeuzes uit de Pagina-instelling vertaald naar wat de printer begrijpt.
//!
//! Puur en platformonafhankelijk, zodat de regels zonder printer te testen
//! zijn. `print_pdf` gebruikt ze voor de DEVMODE op Windows en voor de
//! `lp`-opties op Linux en macOS. `PapierInfo` beschrijft het vel dat een
//! printer gaat gebruiken (voor de Printdialoog); `PrinterDevmodes` onthoudt
//! per printer de keuzes uit het eigenschappenvenster van de driver.

use std::collections::HashMap;
use std::sync::Mutex;

use crate::print_formulieren::{formulier, Formulier};
use crate::print_plaatsing::Plaatsing;

/// Gevraagde oriëntatie. `Auto` = per pagina afleiden (breder dan hoog → liggend).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Orientatie {
    Auto,
    Staand,
    Liggend,
}

impl Orientatie {
    /// Onbekende of ontbrekende keuze → `Auto` (het gedrag van vóór deze wijziging).
    pub fn uit_keuze(keuze: Option<&str>) -> Orientatie {
        match keuze {
            Some("portrait") => Orientatie::Staand,
            Some("landscape") => Orientatie::Liggend,
            _ => Orientatie::Auto,
        }
    }
}

/// Gevraagd papierformaat. `Printer` = niets instellen, standaard van de printer.
///
/// A0, A1 en de verlengde vellen (A3L = A3 plus één A4-breedte in de lengte,
/// enzovoort) hebben geen vaste `DMPAPER_*`-code: hun maat staat in
/// `print_formulieren::FORMULIEREN` en ze gaan als eigen maat naar de driver
/// (`eigen_maat_tiende_mm`).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Papier {
    Printer,
    A0,
    A1,
    A2,
    A3,
    A4,
    A5,
    A0L,
    A1L,
    A2L,
    A3L,
    Letter,
    Legal,
    Tabloid,
    // US-tekenvellen (ARCH A–E1, ANSI C–E; ANSI A en B zijn Letter en
    // Tabloid). Zonder vaste code: ze gaan als eigen maat of als de code
    // waaronder de driver die maat aanbiedt, net als A0 en A1.
    ArchA,
    ArchB,
    ArchC,
    ArchD,
    ArchE,
    ArchE1,
    AnsiC,
    AnsiD,
    AnsiE,
}

/// De US-tekenvellen, in de volgorde van de keuzelijst
/// (js/core/us-papierformaten.js): sleutel en staande maat in inches.
static US_VELLEN: [(Papier, &str, u32, u32); 9] = [
    (Papier::ArchA, "arch-a", 9, 12),
    (Papier::ArchB, "arch-b", 12, 18),
    (Papier::ArchC, "arch-c", 18, 24),
    (Papier::ArchD, "arch-d", 24, 36),
    (Papier::ArchE, "arch-e", 36, 48),
    (Papier::ArchE1, "arch-e1", 30, 42),
    (Papier::AnsiC, "ansi-c", 17, 22),
    (Papier::AnsiD, "ansi-d", 22, 34),
    (Papier::AnsiE, "ansi-e", 34, 44),
];

fn us_vel(papier: Papier) -> Option<&'static (Papier, &'static str, u32, u32)> {
    US_VELLEN.iter().find(|v| v.0 == papier)
}

impl Papier {
    /// Onbekende of ontbrekende keuze → `Printer`.
    pub fn uit_keuze(keuze: Option<&str>) -> Papier {
        match keuze {
            Some("a0") => Papier::A0,
            Some("a1") => Papier::A1,
            Some("a0l") => Papier::A0L,
            Some("a1l") => Papier::A1L,
            Some("a2l") => Papier::A2L,
            Some("a3l") => Papier::A3L,
            Some("a2") => Papier::A2,
            Some("a3") => Papier::A3,
            Some("a4") => Papier::A4,
            Some("a5") => Papier::A5,
            Some("letter") => Papier::Letter,
            Some("legal") => Papier::Legal,
            Some("tabloid") => Papier::Tabloid,
            Some(k) => US_VELLEN.iter().find(|v| v.1 == k).map_or(Papier::Printer, |v| v.0),
            _ => Papier::Printer,
        }
    }
}

/// Moet deze pagina liggend? Bij `Auto`: breder dan hoog. Werkt op pixels
/// (u32) en op PDF-punten (f32).
pub fn liggend_voor_pagina<T: PartialOrd>(keuze: Orientatie, breedte: T, hoogte: T) -> bool {
    match keuze {
        Orientatie::Auto => breedte > hoogte,
        Orientatie::Staand => false,
        Orientatie::Liggend => true,
    }
}

/// DEVMODE `dmPaperSize`. Waarden gelijk aan de `DMPAPER_*`-constanten uit
/// windows-sys 0.59; `None` bij `Printer` (dan wordt `DM_PAPERSIZE` niet gezet)
/// en bij de vellen zonder vaste code (die gaan via `eigen_maat_tiende_mm`).
pub fn dmpaper(papier: Papier) -> Option<i16> {
    match papier {
        Papier::Printer => None,
        Papier::A0 | Papier::A1 | Papier::A0L | Papier::A1L | Papier::A2L | Papier::A3L => None,
        Papier::A2 => Some(66),
        Papier::A3 => Some(8),
        Papier::A4 => Some(9),
        Papier::A5 => Some(11),
        Papier::Letter => Some(1),
        Papier::Legal => Some(5),
        Papier::Tabloid => Some(3),
        Papier::ArchA
        | Papier::ArchB
        | Papier::ArchC
        | Papier::ArchD
        | Papier::ArchE
        | Papier::ArchE1
        | Papier::AnsiC
        | Papier::AnsiD
        | Papier::AnsiE => None,
    }
}

impl Papier {
    /// Sleutel zoals de Pagina-instelling en de Printdialoog hem kennen.
    pub fn sleutel(self) -> &'static str {
        match self {
            Papier::Printer => "printer",
            Papier::A0 => "a0",
            Papier::A1 => "a1",
            Papier::A0L => "a0l",
            Papier::A1L => "a1l",
            Papier::A2L => "a2l",
            Papier::A3L => "a3l",
            Papier::A2 => "a2",
            Papier::A3 => "a3",
            Papier::A4 => "a4",
            Papier::A5 => "a5",
            Papier::Letter => "letter",
            Papier::Legal => "legal",
            Papier::Tabloid => "tabloid",
            p => us_vel(p).map_or("printer", |v| v.1),
        }
    }

    /// De regel in `print_formulieren::FORMULIEREN` voor een vel zonder vaste
    /// `DMPAPER_*`-code; `None` voor de andere vellen en voor `Printer`.
    pub fn formulier(self) -> Option<&'static Formulier> {
        match self {
            Papier::A0 | Papier::A1 | Papier::A0L | Papier::A1L | Papier::A2L | Papier::A3L => {
                formulier(self.sleutel())
            }
            _ => None,
        }
    }

    /// De maat die als eigen maat in de DEVMODE gaat (`dmPaperWidth`,
    /// `dmPaperLength`, in 0,1 mm, staand) voor een vel zonder vaste code.
    pub fn eigen_maat_tiende_mm(self) -> Option<(i16, i16)> {
        if let Some(f) = self.formulier() {
            let (b, l) = f.maat_tiende_mm();
            return Some((b as i16, l as i16));
        }
        // US-tekenvellen: inches maal 254 is tienden van een millimeter.
        us_vel(self).map(|v| ((v.2 * 254) as i16, (v.3 * 254) as i16))
    }

    /// Het vel staand in mm: (korte zijde, lange zijde). `None` bij `Printer`.
    pub fn staande_maat_mm(self) -> Option<(f64, f64)> {
        match self {
            Papier::Printer => None,
            // De formulierentabel is de enige bron van deze maten.
            Papier::A0 | Papier::A1 | Papier::A0L | Papier::A1L | Papier::A2L | Papier::A3L => {
                self.formulier().map(|f| (f.breedte_mm as f64, f.hoogte_mm as f64))
            }
            Papier::A2 => Some((420.0, 594.0)),
            Papier::A3 => Some((297.0, 420.0)),
            Papier::A4 => Some((210.0, 297.0)),
            Papier::A5 => Some((148.0, 210.0)),
            Papier::Letter => Some((215.9, 279.4)),
            Papier::Legal => Some((215.9, 355.6)),
            Papier::Tabloid => Some((279.4, 431.8)),
            // Gebruik precies dezelfde tienden van een millimeter als de driver.
            p => p.eigen_maat_tiende_mm().map(|(b, h)| (f64::from(b) / 10.0, f64::from(h) / 10.0)),
        }
    }
}

/// Alle bekende vellen, voor het terugzoeken op maat.
const BEKENDE_VELLEN: [Papier; 22] = [
    Papier::A0,
    Papier::A1,
    Papier::A0L,
    Papier::A1L,
    Papier::A2L,
    Papier::A3L,
    Papier::A2,
    Papier::A3,
    Papier::A4,
    Papier::A5,
    Papier::Letter,
    Papier::Legal,
    Papier::Tabloid,
    Papier::ArchA,
    Papier::ArchB,
    Papier::ArchC,
    Papier::ArchD,
    Papier::ArchE,
    Papier::ArchE1,
    Papier::AnsiC,
    Papier::AnsiD,
    Papier::AnsiE,
];

/// Welk bekend vel hoort bij een DEVMODE-papiercode (`dmPaperSize`)?
///
/// Gedraaide (`*_ROTATED`), dwars ingevoerde (`*_TRANSVERSE`) en "small"-
/// varianten zijn hetzelfde vel dat alleen anders door de printer gaat; ze
/// krijgen dezelfde sleutel. Ledger (17 x 11 in) is het gedraaide Tabloid-vel.
/// Vellen met een andere maat (A3 Extra, A4 Plus, ...) en onbekende of
/// driver-eigen codes (>= 256) geven `None`; dan beslist de maat
/// (`papier_uit_maat_mm`) of het "overig" wordt.
pub fn papier_uit_dmpaper(code: i16) -> Option<Papier> {
    match code {
        66 => Some(Papier::A2),
        8 | 67 | 76 => Some(Papier::A3),         // A3, A3_TRANSVERSE, A3_ROTATED
        9 | 10 | 55 | 77 => Some(Papier::A4),    // A4, A4SMALL, A4_TRANSVERSE, A4_ROTATED
        11 | 61 | 78 => Some(Papier::A5),        // A5, A5_TRANSVERSE, A5_ROTATED
        1 | 2 | 54 | 75 => Some(Papier::Letter), // LETTER, LETTERSMALL, _TRANSVERSE, _ROTATED
        5 => Some(Papier::Legal),
        3 | 4 => Some(Papier::Tabloid),          // TABLOID, LEDGER
        24 => Some(Papier::AnsiC),               // CSHEET (17 x 22 in)
        25 => Some(Papier::AnsiD),               // DSHEET (22 x 34 in)
        26 => Some(Papier::AnsiE),               // ESHEET (34 x 44 in)
        _ => None,
    }
}

/// Speling bij het herkennen van een vel op maat: drivers ronden soms af.
const MAAT_SPELING_MM: f64 = 1.5;

/// Welk bekend vel heeft deze maat (in mm, in willekeurige volgorde)?
pub fn papier_uit_maat_mm(a: f64, b: f64) -> Option<Papier> {
    let (kort, lang) = if a <= b { (a, b) } else { (b, a) };
    BEKENDE_VELLEN.iter().copied().find(|p| match p.staande_maat_mm() {
        Some((k, l)) => (k - kort).abs() <= MAAT_SPELING_MM && (l - lang).abs() <= MAAT_SPELING_MM,
        None => false,
    })
}

/// Dezelfde maat op `speling` mm na, ongeacht welke zijde eerst staat
/// (een liggende DC meet breedte en hoogte omgekeerd).
pub fn zelfde_maat_mm(a: (f64, f64), b: (f64, f64), speling: f64) -> bool {
    let sorteer = |(x, y): (f64, f64)| if x <= y { (x, y) } else { (y, x) };
    let ((a_kort, a_lang), (b_kort, b_lang)) = (sorteer(a), sorteer(b));
    (a_kort - b_kort).abs() <= speling && (a_lang - b_lang).abs() <= speling
}

/// Schrijft deze printer een document (PDF, PostScript, XPS) in plaats van
/// papier? Uit de naam van het stuurprogramma en de poort (`PRINTER_INFO_2`).
///
/// - "pdf" waar dan ook in de naam van het stuurprogramma: veel PDF-printers
///   hebben een eigen poort die niets verraadt;
/// - de poort vraagt om een bestandsnaam (`PORTPROMPT:`) of is een pad naar
///   een `.pdf`, `.ps`, `.eps`, `.xps` of `.oxps`.
///
/// Niet: `FILE:` en `.prn` (ruwe printerdata, vaak voor een papieren
/// printer), een stuurprogramma met "XPS" in de naam (ook papieren printers
/// hebben er een) en de naam van de wachtrij. Alleen zo'n printer krijgt een
/// liggend vel als eigen maat (`liggende_eigen_maat_tiende_mm`): een papieren
/// printer heeft geen liggend medium van bijvoorbeeld A3, daar zou een eigen
/// maat om ander papier vragen.
pub fn schrijft_document(stuurprogramma: &str, poort: &str) -> bool {
    if stuurprogramma.to_ascii_lowercase().contains("pdf") {
        return true;
    }
    let poort = poort.trim().to_ascii_lowercase();
    if poort == "portprompt:" {
        return true;
    }
    let is_pad = poort.starts_with("\\\\") || {
        let b = poort.as_bytes();
        b.len() > 2 && b[0].is_ascii_alphabetic() && b[1] == b':' && (b[2] == b'\\' || b[2] == b'/')
    };
    let bestand = poort.rsplit(&['\\', '/'][..]).next().unwrap_or("");
    is_pad && [".pdf", ".ps", ".eps", ".xps", ".oxps"].iter().any(|ext| bestand.ends_with(ext))
}

/// Een regel van de printkern die zichtbaar moet zijn.
///
/// De regel gaat naar het logboek van de app: `logboek::registreer` zet bij
/// het starten een logger op, met `info` als standaardniveau, dus deze regels
/// komen ook vanuit een geïnstalleerde app in het logbestand.
///
/// Daarnaast gaan ze nog naar de standaarduitvoer — die vangt `tauri dev` op —
/// en naar `opds-print.log` in de tijdelijke map. Dat eigen bestand staat er
/// alleen nog voor het lopende printonderzoek; zodra dat klaar is mag het weg
/// (beide `writeln!`-regels hieronder), want het logboek heeft dezelfde
/// regels. Mislukt het schrijven (een venster zonder console, een volle
/// schijf), dan gebeurt er niets.
pub fn meld(regel: &str) {
    use std::io::Write;
    log::info!("{regel}");
    let _ = writeln!(std::io::stdout(), "{regel}");
    let _ = std::io::stdout().flush();
    let seconden =
        std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_secs()).unwrap_or(0);
    if let Ok(mut bestand) =
        std::fs::OpenOptions::new().create(true).append(true).open(std::env::temp_dir().join("opds-print.log"))
    {
        let _ = writeln!(bestand, "{seconden} {regel}");
    }
}

/// Welke weg de liggende pagina's van een opdracht nemen.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum LiggendeWeg {
    /// Een papiersoort van het stuurprogramma die zelf al liggend is.
    Soort,
    /// Het liggende vel als eigen maat, met een staande DEVMODE.
    EigenMaat,
    /// `DM_ORIENTATION` liggend, zoals bij elke papieren printer.
    Stand,
}

/// Wat de printkern over de velkeuze van één opdracht meldt.
#[derive(Debug, Clone)]
pub struct VelKeuze<'a> {
    pub printer: &'a str,
    pub stuurprogramma: Option<&'a str>,
    pub poort: Option<&'a str>,
    pub schrijft_document: bool,
    /// Het vel uit de Pagina-instelling.
    pub papier: Papier,
    /// Het vel van de staande DEVMODE, nagemeten (breedte x hoogte in mm).
    pub staand_vel_mm: Option<(f64, f64)>,
    /// De gevraagde eigen maat in 0,1 mm (breedte > lengte).
    pub gevraagde_maat_tiende_mm: Option<(i16, i16)>,
    /// Uit de gecontroleerde DEVMODE.
    pub papiercode: Option<i16>,
    pub eigen_maat_tiende_mm: Option<(i32, i32)>,
    pub devmode_liggend: Option<bool>,
    /// Het vel dat een informatiecontext met die DEVMODE meldt.
    pub gemeten_mm: Option<(f64, f64)>,
    pub weg: LiggendeWeg,
    /// Waarom het de liggende stand werd; leeg bij `EigenMaat`.
    pub reden: &'a str,
}

/// De velkeuze van een opdracht als één regel voor `meld`: alles wat nodig is
/// om achteraf te zien welke weg een afdruk nam en wat het stuurprogramma
/// ervan maakte.
pub fn velkeuze_regel(k: &VelKeuze) -> String {
    let mm = |v: Option<(f64, f64)>| v.map_or("-".to_string(), |(b, h)| format!("{b:.1} x {h:.1} mm"));
    let stand = |liggend: Option<bool>| match liggend {
        Some(true) => "liggend",
        Some(false) => "staand",
        None => "-",
    };
    let nagemeten = match k.gemeten_mm {
        Some((b, h)) => format!("{b:.1} x {h:.1} mm ({})", if b > h { "liggend" } else { "staand" }),
        None => "-".to_string(),
    };
    let weg = match k.weg {
        LiggendeWeg::Soort => "liggende papiersoort".to_string(),
        LiggendeWeg::EigenMaat => "eigen maat".to_string(),
        LiggendeWeg::Stand => format!("liggende stand ({})", if k.reden.is_empty() { "-" } else { k.reden }),
    };
    format!(
        "[print] liggend vel: printer '{}' stuurprogramma '{}' poort '{}' document={} papier={} \
         staand-vel={} gevraagd={} papiercode={} eigen-maat={} stand={} nagemeten={} weg={}",
        k.printer,
        k.stuurprogramma.unwrap_or("-"),
        k.poort.unwrap_or("-"),
        if k.schrijft_document { "ja" } else { "nee" },
        k.papier.sleutel(),
        mm(k.staand_vel_mm),
        mm(k.gevraagde_maat_tiende_mm.map(|(b, l)| (b as f64 / 10.0, l as f64 / 10.0))),
        k.papiercode.map_or("-".to_string(), |c| c.to_string()),
        k.eigen_maat_tiende_mm.map_or("-".to_string(), |(b, l)| format!("{b} x {l}")),
        stand(k.devmode_liggend),
        nagemeten,
        weg,
    )
}

/// De omgevingsvariabele die het liggende vel bij een printer die een
/// document schrijft regelt: 0/uit = altijd de liggende stand, 1/aan/altijd =
/// ook bij standaardvellen een liggend vel (het gedrag van vóór issue 699),
/// niet gezet = alleen bij vellen zonder standaardmaat
/// (`print_plan::liggend_vel_modus`).
pub const LIGGEND_VEL_OMGEVING: &str = "OPDS_LIGGEND_VEL";

/// Het liggende vel als eigen maat voor een staande DEVMODE:
/// `(dmPaperWidth, dmPaperLength)` in 0,1 mm, de lange zijde als breedte. Uit
/// het vel `vel_mm` van de staande DEVMODE (zijden in willekeurige volgorde).
/// Een stuurprogramma dat "liggend" als staand medium met gedraaide inhoud
/// wegschrijft, krijgt zo een liggend medium en hoeft niets te draaien.
/// `None` bij een vierkant of onbruikbaar vel, of een vel dat niet in een
/// DEVMODE past (een `i16` in 0,1 mm: tot 3276,7 mm).
pub fn liggende_eigen_maat_tiende_mm(vel_mm: (f64, f64)) -> Option<(i16, i16)> {
    let tiende = |mm: f64| (mm * 10.0).round();
    let (a, b) = (tiende(vel_mm.0), tiende(vel_mm.1));
    let bruikbaar = |v: f64| v.is_finite() && v > 0.0 && v <= i16::MAX as f64;
    if !bruikbaar(a) || !bruikbaar(b) || a == b {
        return None;
    }
    let (kort, lang) = if a < b { (a, b) } else { (b, a) };
    Some((lang as i16, kort as i16))
}

/// De code van een papiersoort van het stuurprogramma die zelf al liggend is:
/// breedte > hoogte en op `speling_tiende_mm` na de gevraagde maat (beide in
/// 0,1 mm, zoals `DC_PAPERSIZE` ze geeft).
///
/// Zo'n soort is bij een PostScript-stuurprogramma een echt liggend medium in
/// de PPD (bijvoorbeeld "Ledger", 17 x 11 inch), dus zekerder dan een eigen
/// maat: daarbij bepaalt de invoerrichting van het stuurprogramma nog of het
/// medium liggend wordt. Code 0 telt niet (die kan niet in een DEVMODE).
pub fn liggende_soort(soorten: &[(i16, (i32, i32))], gevraagd: (i16, i16), speling_tiende_mm: i32) -> Option<i16> {
    let (b, h) = (gevraagd.0 as i32, gevraagd.1 as i32);
    soorten
        .iter()
        .find(|(code, (sb, sh))| {
            *code != 0 && sb > sh && (sb - b).abs() <= speling_tiende_mm && (sh - h).abs() <= speling_tiende_mm
        })
        .map(|(code, _)| *code)
}

/// Nam het stuurprogramma het liggende vel als eigen maat over? `gevraagd`
/// is de maat uit `liggende_eigen_maat_tiende_mm`, `gemeten_mm` het vel dat
/// een DC met de gecontroleerde DEVMODE meldt (breedte x hoogte zoals de DC
/// staat, `None` = niet te meten), `devmode_liggend` of die DEVMODE liggend
/// werd. Alleen ja als de DC op `speling` mm na precies dat vel meldt, breder
/// dan hoog, en de DEVMODE staand bleef: een stuurprogramma dat de maat
/// terugdraait en de stand omzet, draait bij het wegschrijven weer.
pub fn liggend_vel_aangenomen(
    gevraagd: (i16, i16),
    gemeten_mm: Option<(f64, f64)>,
    devmode_liggend: bool,
    speling: f64,
) -> bool {
    let Some((breedte, hoogte)) = gemeten_mm else {
        return false;
    };
    let (b, h) = (gevraagd.0 as f64 / 10.0, gevraagd.1 as f64 / 10.0);
    !devmode_liggend && breedte > hoogte && (breedte - b).abs() <= speling && (hoogte - h).abs() <= speling
}

fn op_tiende(mm: f64) -> f64 {
    (mm * 10.0).round() / 10.0
}

/// Het vel dat een printer gaat gebruiken, zoals de Printdialoog het toont.
/// Gaat als camelCase naar de JS-kant.
#[derive(Debug, Clone, PartialEq, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PapierInfo {
    /// Een sleutel van `Papier` ("a4", "a3l", ...) of "overig".
    pub papier: &'static str,
    /// Formuliernaam van de driver (bijv. "A3"), anders leeg.
    pub naam: String,
    /// Vel staand: korte zijde in mm, op 0,1 mm.
    pub breedte_mm: f64,
    /// Vel staand: lange zijde in mm, op 0,1 mm.
    pub hoogte_mm: f64,
    /// "portrait" | "landscape".
    pub orientatie: &'static str,
}

impl PapierInfo {
    /// Uit de velden van een DEVMODE.
    ///
    /// - `dm_paper_size`: `dmPaperSize` (0 als `DM_PAPERSIZE` niet gezet is);
    /// - `maat_tiende_mm`: de maat in 0,1 mm als die bekend is, uit
    ///   `dmPaperWidth`/`dmPaperLength` of uit de papierlijst van de driver;
    ///   volgorde maakt niet uit, waarden <= 0 tellen als onbekend;
    /// - `formuliernaam`: `dmFormName` of de papiernaam van de driver;
    /// - `dm_orientation`: `DMORIENT_LANDSCAPE` (2) = liggend, al het andere staand.
    ///
    /// Een opgegeven maat wint van de code (zoals in de DEVMODE zelf). `None`
    /// als er geen maat en geen bekende code is.
    pub fn uit_devmode(
        dm_paper_size: i16,
        maat_tiende_mm: Option<(i32, i32)>,
        formuliernaam: Option<&str>,
        dm_orientation: i16,
    ) -> Option<PapierInfo> {
        let uit_code = papier_uit_dmpaper(dm_paper_size);
        let maat = maat_tiende_mm
            .filter(|&(a, b)| a > 0 && b > 0)
            .map(|(a, b)| {
                let (a, b) = (a as f64 / 10.0, b as f64 / 10.0);
                if a <= b { (a, b) } else { (b, a) }
            });
        let (papier, (breedte, hoogte)) = match (uit_code, maat) {
            (Some(p), None) => (Some(p), p.staande_maat_mm()?),
            (code, Some(m)) => {
                // De code geldt alleen als hij bij de maat past; anders beslist de maat.
                let op_maat = papier_uit_maat_mm(m.0, m.1);
                (code.filter(|p| op_maat == Some(*p)).or(op_maat), m)
            }
            (None, None) => return None,
        };
        Some(PapierInfo {
            papier: papier.map(Papier::sleutel).unwrap_or("overig"),
            naam: formuliernaam
                .map(|n| n.trim_end_matches('\0').trim().to_string())
                .unwrap_or_default(),
            breedte_mm: op_tiende(breedte),
            hoogte_mm: op_tiende(hoogte),
            orientatie: if dm_orientation == 2 { "landscape" } else { "portrait" },
        })
    }

    /// Een vel dat de driver niet laat beschrijven (geen bekende code en geen
    /// maat): "overig", maten 0. Alleen voor het antwoord van het
    /// eigenschappenvenster, dat bij OK altijd iets teruggeeft.
    pub fn onbekend(formuliernaam: Option<&str>, dm_orientation: i16) -> PapierInfo {
        PapierInfo {
            papier: "overig",
            naam: formuliernaam
                .map(|n| n.trim_end_matches('\0').trim().to_string())
                .unwrap_or_default(),
            breedte_mm: 0.0,
            hoogte_mm: 0.0,
            orientatie: if dm_orientation == 2 { "landscape" } else { "portrait" },
        }
    }

    /// Hetzelfde vel: dezelfde sleutel en (op 1 mm) dezelfde maat. Naam en
    /// oriëntatie tellen niet: "A4" uit lade 1 of lade 2 is hetzelfde vel.
    pub fn zelfde_vel(&self, ander: &PapierInfo) -> bool {
        self.papier == ander.papier
            && (self.breedte_mm - ander.breedte_mm).abs() <= 1.0
            && (self.hoogte_mm - ander.hoogte_mm).abs() <= 1.0
    }
}

/// Beschrijft `info` al het gevraagde vel? Dan hoeft het papier niet
/// overschreven te worden: een gedraaide variant (A4_ROTATED) of een
/// driver-eigen formulier van dezelfde maat blijft dan staan. `Printer`
/// vraagt nooit een vel.
pub fn beschrijft_vel(info: Option<&PapierInfo>, papier: Papier) -> bool {
    papier != Papier::Printer && info.is_some_and(|i| i.papier == papier.sleutel())
}

/// Antwoord van `open_printer_properties` bij OK: het gekozen vel plus wat de
/// gebruiker in het venster veranderde ten opzichte van de voorinvulling.
/// Serialiseert als PapierInfo met twee extra velden (camelCase).
#[derive(Debug, Clone, PartialEq, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct EigenschappenKeuze {
    #[serde(flatten)]
    pub info: PapierInfo,
    pub papier_gewijzigd: bool,
    pub orientatie_gewijzigd: bool,
}

/// Sessiegeheugen: per printernaam de volledige DEVMODE (publiek deel plus
/// driverdeel, als bytes) die de gebruiker in het eigenschappenvenster van de
/// driver met OK bevestigde. Alleen in het geheugen: nooit bewaard, nooit
/// naar de printer- of systeemstandaard geschreven. Tauri-state.
#[derive(Default)]
pub struct PrinterDevmodes(pub Mutex<HashMap<String, Vec<u8>>>);

impl PrinterDevmodes {
    pub fn ophalen(&self, printer: &str) -> Option<Vec<u8>> {
        self.0.lock().unwrap_or_else(|p| p.into_inner()).get(printer).cloned()
    }

    pub fn bewaren(&self, printer: &str, devmode: Vec<u8>) {
        self.0
            .lock()
            .unwrap_or_else(|p| p.into_inner())
            .insert(printer.to_string(), devmode);
    }
}

/// Extra `lp`-argumenten (CUPS). Bij `Auto` geen oriëntatie-optie, bij `Printer` geen media.
///
/// Bij plaatsing `Vel` heeft de printdialoog elke pagina al op papiergrootte
/// opgemaakt, met de gekozen schaal en plek. Dan `print-scaling=none` (het
/// IPP-jobattribuut uit PWG 5100.13, dat CUPS en de pdftopdf-filter van
/// cups-filters kennen): de standaard (`auto`) past een pagina die groter is
/// dan het bedrukbare gebied nog eens in dat gebied, en een pagina op
/// papiergrootte is dat altijd. Een printer die het attribuut niet kent,
/// negeert het.
pub fn lp_opties(orientatie: Orientatie, papier: Papier, plaatsing: Plaatsing) -> Vec<String> {
    let mut opties = Vec::new();
    match orientatie {
        Orientatie::Auto => {}
        Orientatie::Staand => {
            opties.push("-o".to_string());
            opties.push("orientation-requested=3".to_string());
        }
        Orientatie::Liggend => {
            opties.push("-o".to_string());
            opties.push("orientation-requested=4".to_string());
        }
    }
    if let Some(m) = lp_media(papier) {
        opties.push("-o".to_string());
        opties.push(format!("media={m}"));
    }
    if plaatsing == Plaatsing::Vel {
        opties.push("-o".to_string());
        opties.push("print-scaling=none".to_string());
    }
    opties
}

/// De `media`-waarde voor `lp`. Standaardvellen bij hun CUPS-naam; de
/// verlengde vellen kent CUPS niet bij naam, die gaan als eigen maat
/// (`Custom.BREEDTExLENGTEmm`, staand). `None` bij `Printer`.
pub fn lp_media(papier: Papier) -> Option<String> {
    let naam = match papier {
        Papier::Printer => return None,
        Papier::A0 => "A0",
        Papier::A1 => "A1",
        Papier::A2 => "A2",
        Papier::A3 => "A3",
        Papier::A4 => "A4",
        Papier::A5 => "A5",
        Papier::Letter => "Letter",
        Papier::Legal => "Legal",
        Papier::Tabloid => "Tabloid",
        Papier::A0L | Papier::A1L | Papier::A2L | Papier::A3L => {
            let f = papier.formulier()?;
            return Some(format!("Custom.{}x{}mm", f.breedte_mm, f.hoogte_mm));
        }
        // US-tekenvellen als eigen maat in inches (#996).
        p => {
            let v = us_vel(p)?;
            return Some(format!("Custom.{}x{}in", v.2, v.3));
        }
    };
    Some(naam.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn keuzes_parsen_met_veilige_terugval() {
        assert_eq!(Orientatie::uit_keuze(Some("landscape")), Orientatie::Liggend);
        assert_eq!(Orientatie::uit_keuze(Some("portrait")), Orientatie::Staand);
        assert_eq!(Orientatie::uit_keuze(Some("auto")), Orientatie::Auto);
        assert_eq!(Orientatie::uit_keuze(Some("onzin")), Orientatie::Auto);
        assert_eq!(Orientatie::uit_keuze(None), Orientatie::Auto);
        assert_eq!(Papier::uit_keuze(Some("a3")), Papier::A3);
        assert_eq!(Papier::uit_keuze(Some("printer")), Papier::Printer);
        assert_eq!(Papier::uit_keuze(Some("a6")), Papier::Printer);
        assert_eq!(Papier::uit_keuze(Some("A3L")), Papier::Printer);
        assert_eq!(Papier::uit_keuze(None), Papier::Printer);
    }

    #[test]
    fn grote_en_verlengde_vellen_parsen() {
        assert_eq!(Papier::uit_keuze(Some("a1")), Papier::A1);
        assert_eq!(Papier::uit_keuze(Some("a0")), Papier::A0);
        assert_eq!(Papier::uit_keuze(Some("a3l")), Papier::A3L);
        assert_eq!(Papier::uit_keuze(Some("a2l")), Papier::A2L);
        assert_eq!(Papier::uit_keuze(Some("a1l")), Papier::A1L);
        assert_eq!(Papier::uit_keuze(Some("a0l")), Papier::A0L);
        // Elke sleutel komt via uit_keuze terug op hetzelfde vel.
        for p in BEKENDE_VELLEN {
            assert_eq!(Papier::uit_keuze(Some(p.sleutel())), p);
        }
        assert_eq!(Papier::uit_keuze(Some(Papier::Printer.sleutel())), Papier::Printer);
    }

    #[test]
    fn vellen_zonder_vaste_code_gaan_als_eigen_maat() {
        // Geen DMPAPER-code, wel een maat in 0,1 mm (staand) uit de formulierentabel.
        let verwacht = [
            (Papier::A1, (5940, 8410)),
            (Papier::A0, (8410, 11890)),
            (Papier::A3L, (2970, 6300)),
            (Papier::A2L, (4200, 8040)),
            (Papier::A1L, (5940, 10510)),
            (Papier::A0L, (8410, 13990)),
        ];
        for (p, maat) in verwacht {
            assert_eq!(dmpaper(p), None, "{p:?}");
            assert_eq!(p.eigen_maat_tiende_mm(), Some(maat), "{p:?}");
        }
        // Elk bekend vel gaat langs precies één van beide wegen.
        for p in BEKENDE_VELLEN {
            assert!(dmpaper(p).is_some() != p.eigen_maat_tiende_mm().is_some(), "{p:?}");
        }
        assert_eq!(Papier::A4.eigen_maat_tiende_mm(), None);
        assert_eq!(Papier::Printer.eigen_maat_tiende_mm(), None);
        assert_eq!(Papier::A2.formulier(), None);
    }

    #[test]
    fn us_tekenvellen_parsen_en_gaan_als_eigen_maat() {
        assert_eq!(Papier::uit_keuze(Some("arch-d")), Papier::ArchD);
        assert_eq!(Papier::uit_keuze(Some("arch-e1")), Papier::ArchE1);
        assert_eq!(Papier::uit_keuze(Some("ansi-e")), Papier::AnsiE);
        assert_eq!(Papier::ArchD.sleutel(), "arch-d");
        assert_eq!(dmpaper(Papier::ArchD), None);
        assert_eq!(Papier::ArchD.eigen_maat_tiende_mm(), Some((6096, 9144)));
        assert_eq!(Papier::ArchE.eigen_maat_tiende_mm(), Some((9144, 12192)));
        assert_eq!(Papier::AnsiC.staande_maat_mm(), Some((431.8, 558.8)));
        assert_eq!(papier_uit_maat_mm(914.4, 609.6), Some(Papier::ArchD));
        assert_eq!(papier_uit_dmpaper(25), Some(Papier::AnsiD));
        assert_eq!(lp_media(Papier::ArchD).as_deref(), Some("Custom.24x36in"));
        assert_eq!(US_VELLEN.len() + 13, BEKENDE_VELLEN.len());
    }

    #[test]
    fn formulierentabel_en_papier_dekken_elkaar() {
        use crate::print_formulieren::FORMULIEREN;
        for f in FORMULIEREN {
            let p = Papier::uit_keuze(Some(f.sleutel));
            assert_ne!(p, Papier::Printer, "{} ontbreekt in Papier", f.sleutel);
            assert_eq!(p.formulier(), Some(&f));
            assert_eq!(p.staande_maat_mm(), Some((f.breedte_mm as f64, f.hoogte_mm as f64)));
        }
        let met_formulier = BEKENDE_VELLEN.iter().filter(|p| p.formulier().is_some()).count();
        assert_eq!(met_formulier, FORMULIEREN.len());
    }

    #[test]
    fn auto_volgt_de_pagina_zoals_voorheen() {
        assert!(liggend_voor_pagina(Orientatie::Auto, 1684, 1191));
        assert!(!liggend_voor_pagina(Orientatie::Auto, 1191, 1684));
        assert!(!liggend_voor_pagina(Orientatie::Auto, 1000, 1000));
    }

    #[test]
    fn expliciete_keuze_wint_van_de_pagina() {
        assert!(liggend_voor_pagina(Orientatie::Liggend, 1191, 1684));
        assert!(!liggend_voor_pagina(Orientatie::Staand, 1684, 1191));
    }

    #[test]
    fn printerstandaard_zet_geen_papiercode() {
        assert_eq!(dmpaper(Papier::Printer), None);
        assert_eq!(dmpaper(Papier::A4), Some(9));
    }

    #[cfg(windows)]
    #[test]
    fn papiercodes_gelijk_aan_windows_constanten() {
        use windows_sys::Win32::Graphics::Gdi::{
            DMPAPER_A2, DMPAPER_A3, DMPAPER_A4, DMPAPER_A5, DMPAPER_LEGAL, DMPAPER_LETTER, DMPAPER_TABLOID,
        };
        assert_eq!(dmpaper(Papier::A2), Some(DMPAPER_A2 as i16));
        assert_eq!(dmpaper(Papier::A3), Some(DMPAPER_A3 as i16));
        assert_eq!(dmpaper(Papier::A4), Some(DMPAPER_A4 as i16));
        assert_eq!(dmpaper(Papier::A5), Some(DMPAPER_A5 as i16));
        assert_eq!(dmpaper(Papier::Letter), Some(DMPAPER_LETTER as i16));
        assert_eq!(dmpaper(Papier::Legal), Some(DMPAPER_LEGAL as i16));
        assert_eq!(dmpaper(Papier::Tabloid), Some(DMPAPER_TABLOID as i16));
    }

    #[test]
    fn orientatie_ook_op_pdf_punten() {
        assert!(liggend_voor_pagina(Orientatie::Auto, 841.89_f32, 595.28_f32));
        assert!(!liggend_voor_pagina(Orientatie::Auto, 595.28_f32, 841.89_f32));
        assert!(!liggend_voor_pagina(Orientatie::Auto, 600.0_f32, 600.0_f32));
    }

    #[test]
    fn bekende_papiercodes_naar_sleutel() {
        let sleutel = |c: i16| papier_uit_dmpaper(c).map(Papier::sleutel);
        assert_eq!(sleutel(66), Some("a2"));
        assert_eq!(sleutel(8), Some("a3"));
        assert_eq!(sleutel(9), Some("a4"));
        assert_eq!(sleutel(11), Some("a5"));
        assert_eq!(sleutel(1), Some("letter"));
        assert_eq!(sleutel(5), Some("legal"));
        assert_eq!(sleutel(3), Some("tabloid"));
        // Elke Papier-keuze met een vaste code komt via die code terug op zichzelf.
        for p in BEKENDE_VELLEN {
            if let Some(code) = dmpaper(p) {
                assert_eq!(papier_uit_dmpaper(code), Some(p));
            }
        }
    }

    #[test]
    fn gedraaide_en_dwarse_varianten_zijn_hetzelfde_vel() {
        let sleutel = |c: i16| papier_uit_dmpaper(c).map(Papier::sleutel);
        assert_eq!(sleutel(76), Some("a3")); // A3_ROTATED
        assert_eq!(sleutel(67), Some("a3")); // A3_TRANSVERSE
        assert_eq!(sleutel(77), Some("a4")); // A4_ROTATED
        assert_eq!(sleutel(55), Some("a4")); // A4_TRANSVERSE
        assert_eq!(sleutel(10), Some("a4")); // A4SMALL
        assert_eq!(sleutel(78), Some("a5")); // A5_ROTATED
        assert_eq!(sleutel(61), Some("a5")); // A5_TRANSVERSE
        assert_eq!(sleutel(75), Some("letter")); // LETTER_ROTATED
        assert_eq!(sleutel(54), Some("letter")); // LETTER_TRANSVERSE
        assert_eq!(sleutel(2), Some("letter")); // LETTERSMALL
        assert_eq!(sleutel(4), Some("tabloid")); // LEDGER = gedraaid Tabloid
    }

    #[test]
    fn andere_maten_en_onbekende_codes_zijn_geen_bekend_vel() {
        assert_eq!(papier_uit_dmpaper(0), None);
        assert_eq!(papier_uit_dmpaper(63), None); // A3_EXTRA
        assert_eq!(papier_uit_dmpaper(60), None); // A4_PLUS
        assert_eq!(papier_uit_dmpaper(64), None); // A5_EXTRA
        assert_eq!(papier_uit_dmpaper(256), None); // DMPAPER_USER
        assert_eq!(papier_uit_dmpaper(-1), None);
    }

    #[test]
    fn staande_maten() {
        assert_eq!(Papier::A3.staande_maat_mm(), Some((297.0, 420.0)));
        assert_eq!(Papier::A2.staande_maat_mm(), Some((420.0, 594.0)));
        assert_eq!(Papier::Letter.staande_maat_mm(), Some((215.9, 279.4)));
        assert_eq!(Papier::Tabloid.staande_maat_mm(), Some((279.4, 431.8)));
        assert_eq!(Papier::Printer.staande_maat_mm(), None);
        for p in BEKENDE_VELLEN {
            let (b, h) = p.staande_maat_mm().unwrap();
            assert!(b < h, "{p:?} staat niet staand");
        }
    }

    #[test]
    fn vel_herkennen_op_maat() {
        assert_eq!(papier_uit_maat_mm(297.0, 420.0), Some(Papier::A3));
        assert_eq!(papier_uit_maat_mm(420.0, 297.0), Some(Papier::A3));
        assert_eq!(papier_uit_maat_mm(296.3, 419.1), Some(Papier::A3));
        assert_eq!(papier_uit_maat_mm(215.9, 279.4), Some(Papier::Letter));
        assert_eq!(papier_uit_maat_mm(322.0, 445.0), None); // A3 Extra
        assert_eq!(papier_uit_maat_mm(210.0, 330.0), None); // A4 Plus
    }

    #[test]
    fn grote_en_verlengde_vellen_herkennen_op_maat() {
        assert_eq!(papier_uit_maat_mm(594.0, 841.0), Some(Papier::A1));
        assert_eq!(papier_uit_maat_mm(1189.0, 841.0), Some(Papier::A0));
        assert_eq!(papier_uit_maat_mm(297.0, 630.0), Some(Papier::A3L));
        assert_eq!(papier_uit_maat_mm(630.0, 297.0), Some(Papier::A3L));
        assert_eq!(papier_uit_maat_mm(420.0, 804.0), Some(Papier::A2L));
        assert_eq!(papier_uit_maat_mm(1051.0, 594.0), Some(Papier::A1L));
        assert_eq!(papier_uit_maat_mm(841.0, 1399.0), Some(Papier::A0L));
        // Elk bekend vel komt via zijn eigen maat terug op zichzelf: geen twee
        // vellen liggen binnen elkaars speling.
        for p in BEKENDE_VELLEN {
            let (b, h) = p.staande_maat_mm().unwrap();
            assert_eq!(papier_uit_maat_mm(b, h), Some(p));
            assert_eq!(papier_uit_maat_mm(h, b), Some(p));
        }
        // Een door de driver afgekapte A0L (1219,2 mm lang) is geen A0L en geen A0.
        assert_eq!(papier_uit_maat_mm(841.0, 1219.2), None);
    }

    #[test]
    fn zelfde_maat_in_beide_richtingen_met_speling() {
        assert!(zelfde_maat_mm((297.0, 630.0), (297.0, 630.0), 3.0));
        assert!(zelfde_maat_mm((630.1, 296.9), (297.0, 630.0), 3.0));
        assert!(zelfde_maat_mm((1051.0, 594.0), (594.0, 1051.0), 3.0));
        // A0L afgekapt op de grootste lengte van de pdf-driver: niet hetzelfde vel.
        assert!(!zelfde_maat_mm((841.0, 1219.2), (841.0, 1399.0), 3.0));
        // Teruggevallen op A4.
        assert!(!zelfde_maat_mm((210.0, 297.0), (841.0, 1399.0), 3.0));
        assert!(!zelfde_maat_mm((297.0, 634.0), (297.0, 630.0), 3.0));
    }

    #[test]
    fn papierinfo_uit_een_eigen_maat() {
        // DMPAPER_USER (256) met dmPaperWidth/-Length: de maat beslist.
        let info = PapierInfo::uit_devmode(256, Some((2970, 6300)), None, 1).unwrap();
        assert_eq!((info.papier, info.breedte_mm, info.hoogte_mm, info.orientatie), ("a3l", 297.0, 630.0, "portrait"));
        let info = PapierInfo::uit_devmode(256, Some((5940, 10510)), Some("A1L"), 2).unwrap();
        assert_eq!((info.papier, info.naam.as_str(), info.orientatie), ("a1l", "A1L", "landscape"));
        // De driver-eigen code van de pdf-driver voor A1 ("ISOA1", 140).
        let info = PapierInfo::uit_devmode(140, Some((5940, 8410)), Some("ISOA1"), 1).unwrap();
        assert_eq!((info.papier, info.naam.as_str()), ("a1", "ISOA1"));
        assert!(beschrijft_vel(Some(&info), Papier::A1));
        assert!(!beschrijft_vel(Some(&info), Papier::A1L));
    }

    #[test]
    fn papierinfo_uit_code_zonder_maat() {
        let info = PapierInfo::uit_devmode(8, None, Some("A3"), 1).unwrap();
        assert_eq!(
            info,
            PapierInfo {
                papier: "a3",
                naam: "A3".to_string(),
                breedte_mm: 297.0,
                hoogte_mm: 420.0,
                orientatie: "portrait",
            }
        );
        let info = PapierInfo::uit_devmode(76, None, None, 2).unwrap();
        assert_eq!((info.papier, info.breedte_mm, info.hoogte_mm), ("a3", 297.0, 420.0));
        assert_eq!(info.orientatie, "landscape");
        assert_eq!(info.naam, "");
    }

    #[test]
    fn papierinfo_maat_staand_en_op_tiende_mm() {
        // Liggend opgegeven maat wordt staand; 0,1 mm-eenheden exact.
        let info = PapierInfo::uit_devmode(1, Some((2794, 2159)), None, 1).unwrap();
        assert_eq!((info.papier, info.breedte_mm, info.hoogte_mm), ("letter", 215.9, 279.4));
        let info = PapierInfo::uit_devmode(9, Some((2100, 2970)), Some("A4\0\0"), 0).unwrap();
        assert_eq!((info.papier, info.naam.as_str(), info.orientatie), ("a4", "A4", "portrait"));
    }

    #[test]
    fn papierinfo_onbekende_code_beslist_op_maat() {
        // Driver-eigen code met een A3-maat: gewoon A3.
        let info = PapierInfo::uit_devmode(260, Some((2970, 4200)), Some("A3 (297 x 420 mm)"), 1).unwrap();
        assert_eq!((info.papier, info.breedte_mm, info.hoogte_mm), ("a3", 297.0, 420.0));
        assert_eq!(info.naam, "A3 (297 x 420 mm)");
        // Andere maat: overig, met de echte maat.
        let info = PapierInfo::uit_devmode(63, Some((3220, 4450)), None, 1).unwrap();
        assert_eq!((info.papier, info.breedte_mm, info.hoogte_mm), ("overig", 322.0, 445.0));
        // Zonder code en zonder maat valt er niets te zeggen.
        assert_eq!(PapierInfo::uit_devmode(0, None, Some("Iets"), 1), None);
        assert_eq!(PapierInfo::uit_devmode(263, Some((0, 4200)), None, 1), None);
    }

    #[test]
    fn papierinfo_maat_wint_van_code() {
        // dmPaperWidth/-Length gaan in een DEVMODE voor dmPaperSize.
        let info = PapierInfo::uit_devmode(9, Some((2970, 4200)), None, 1).unwrap();
        assert_eq!(info.papier, "a3");
        let info = PapierInfo::uit_devmode(9, Some((1000, 1500)), None, 1).unwrap();
        assert_eq!((info.papier, info.breedte_mm, info.hoogte_mm), ("overig", 100.0, 150.0));
    }

    #[test]
    fn papierinfo_serialiseert_camelcase() {
        let info = PapierInfo::uit_devmode(8, None, Some("A3"), 2).unwrap();
        let json = serde_json::to_value(&info).unwrap();
        assert_eq!(
            json,
            serde_json::json!({
                "papier": "a3",
                "naam": "A3",
                "breedteMm": 297.0,
                "hoogteMm": 420.0,
                "orientatie": "landscape"
            })
        );
    }

    #[test]
    fn eigenschappenkeuze_is_papierinfo_met_vlaggen() {
        let keuze = EigenschappenKeuze {
            info: PapierInfo::uit_devmode(8, None, Some("A3"), 2).unwrap(),
            papier_gewijzigd: false,
            orientatie_gewijzigd: true,
        };
        assert_eq!(
            serde_json::to_value(&keuze).unwrap(),
            serde_json::json!({
                "papier": "a3",
                "naam": "A3",
                "breedteMm": 297.0,
                "hoogteMm": 420.0,
                "orientatie": "landscape",
                "papierGewijzigd": false,
                "orientatieGewijzigd": true
            })
        );
    }

    #[test]
    fn onbekend_vel_is_overig_zonder_maat() {
        let info = PapierInfo::onbekend(Some("Eigen formulier\0"), 2);
        assert_eq!(
            info,
            PapierInfo {
                papier: "overig",
                naam: "Eigen formulier".to_string(),
                breedte_mm: 0.0,
                hoogte_mm: 0.0,
                orientatie: "landscape",
            }
        );
        assert_eq!(PapierInfo::onbekend(None, 1).naam, "");
    }

    #[test]
    fn zelfde_vel_negeert_naam_en_orientatie() {
        let a3 = PapierInfo::uit_devmode(8, None, Some("A3"), 1).unwrap();
        // Driver-eigen A3-formulier uit een andere lade, liggend.
        let a3_lade2 = PapierInfo::uit_devmode(260, Some((2970, 4200)), Some("A3 (lade 2)"), 2).unwrap();
        let a3_gedraaid = PapierInfo::uit_devmode(76, None, None, 2).unwrap();
        let a4 = PapierInfo::uit_devmode(9, None, Some("A4"), 1).unwrap();
        assert!(a3.zelfde_vel(&a3_lade2));
        assert!(a3.zelfde_vel(&a3_gedraaid));
        assert!(!a3.zelfde_vel(&a4));
        // Overig: de maat beslist.
        let poster = PapierInfo::uit_devmode(300, Some((5000, 7000)), None, 1).unwrap();
        let groter = PapierInfo::uit_devmode(300, Some((5000, 7100)), None, 1).unwrap();
        assert!(poster.zelfde_vel(&poster.clone()));
        assert!(!poster.zelfde_vel(&groter));
    }

    #[test]
    fn beschrijft_vel_ook_voor_varianten() {
        // A4_ROTATED uit de eigenschappen: bij papier "a4" niet overschrijven.
        let a4_gedraaid = PapierInfo::uit_devmode(77, None, None, 2);
        assert!(beschrijft_vel(a4_gedraaid.as_ref(), Papier::A4));
        assert!(!beschrijft_vel(a4_gedraaid.as_ref(), Papier::A3));
        // Driver-eigen formulier (>= 256) met een A3-maat.
        let eigen_a3 = PapierInfo::uit_devmode(270, Some((2970, 4200)), Some("A3 Lade 2"), 1);
        assert!(beschrijft_vel(eigen_a3.as_ref(), Papier::A3));
        // Onbekend vel of papier "printer": nooit.
        assert!(!beschrijft_vel(None, Papier::A3));
        assert!(!beschrijft_vel(a4_gedraaid.as_ref(), Papier::Printer));
        assert!(!beschrijft_vel(Some(&PapierInfo::onbekend(None, 1)), Papier::A4));
    }

    #[test]
    fn sessiegeheugen_per_printer() {
        let s = PrinterDevmodes::default();
        assert_eq!(s.ophalen("P"), None);
        s.bewaren("P", vec![1, 2, 3]);
        s.bewaren("Q", vec![4]);
        s.bewaren("P", vec![5]);
        assert_eq!(s.ophalen("P"), Some(vec![5]));
        assert_eq!(s.ophalen("Q"), Some(vec![4]));
    }

    #[cfg(windows)]
    #[test]
    fn variantcodes_gelijk_aan_windows_constanten() {
        use windows_sys::Win32::Graphics::Gdi::{
            DMPAPER_A3_EXTRA, DMPAPER_A3_ROTATED, DMPAPER_A3_TRANSVERSE, DMPAPER_A4SMALL, DMPAPER_A4_PLUS,
            DMPAPER_A4_ROTATED, DMPAPER_A4_TRANSVERSE, DMPAPER_A5_ROTATED, DMPAPER_A5_TRANSVERSE, DMPAPER_LEDGER,
            DMPAPER_LETTERSMALL, DMPAPER_LETTER_ROTATED, DMPAPER_LETTER_TRANSVERSE,
        };
        let s = |c: u32| papier_uit_dmpaper(c as i16);
        assert_eq!(s(DMPAPER_A3_ROTATED), Some(Papier::A3));
        assert_eq!(s(DMPAPER_A3_TRANSVERSE), Some(Papier::A3));
        assert_eq!(s(DMPAPER_A4_ROTATED), Some(Papier::A4));
        assert_eq!(s(DMPAPER_A4_TRANSVERSE), Some(Papier::A4));
        assert_eq!(s(DMPAPER_A4SMALL), Some(Papier::A4));
        assert_eq!(s(DMPAPER_A5_ROTATED), Some(Papier::A5));
        assert_eq!(s(DMPAPER_A5_TRANSVERSE), Some(Papier::A5));
        assert_eq!(s(DMPAPER_LETTER_ROTATED), Some(Papier::Letter));
        assert_eq!(s(DMPAPER_LETTER_TRANSVERSE), Some(Papier::Letter));
        assert_eq!(s(DMPAPER_LETTERSMALL), Some(Papier::Letter));
        assert_eq!(s(DMPAPER_LEDGER), Some(Papier::Tabloid));
        assert_eq!(s(DMPAPER_A3_EXTRA), None);
        assert_eq!(s(DMPAPER_A4_PLUS), None);
    }

    #[test]
    fn lp_opties_per_keuze() {
        assert!(lp_opties(Orientatie::Auto, Papier::Printer, Plaatsing::Passend).is_empty());
        assert_eq!(
            lp_opties(Orientatie::Liggend, Papier::A3, Plaatsing::Passend),
            vec!["-o", "orientation-requested=4", "-o", "media=A3"]
        );
        assert_eq!(
            lp_opties(Orientatie::Staand, Papier::Printer, Plaatsing::Passend),
            vec!["-o", "orientation-requested=3"]
        );
    }

    #[test]
    fn lp_opties_pagina_op_papiergrootte_niet_opnieuw_schalen() {
        // Plaatsing Vel: de pagina is het vel, CUPS mag niet nog eens passend maken.
        assert_eq!(
            lp_opties(Orientatie::Auto, Papier::A3, Plaatsing::Vel),
            vec!["-o", "media=A3", "-o", "print-scaling=none"]
        );
        assert_eq!(
            lp_opties(Orientatie::Liggend, Papier::A1L, Plaatsing::Vel),
            vec!["-o", "orientation-requested=4", "-o", "media=Custom.594x1051mm", "-o", "print-scaling=none"]
        );
        // Het papier van de printer, maar wel een opgemaakte pagina: alleen de schaaloptie.
        assert_eq!(lp_opties(Orientatie::Auto, Papier::Printer, Plaatsing::Vel), vec!["-o", "print-scaling=none"]);
        // Het oude gedrag noemt geen schaaloptie: CUPS beslist zoals altijd.
        for p in BEKENDE_VELLEN {
            assert!(!lp_opties(Orientatie::Auto, p, Plaatsing::Passend).iter().any(|o| o.contains("scaling")));
            // Elke optie staat als los argument na "-o", zonder spaties.
            let opties = lp_opties(Orientatie::Staand, p, Plaatsing::Vel);
            assert_eq!(opties.len() % 2, 0);
            for paar in opties.chunks(2) {
                assert_eq!(paar[0], "-o");
                assert!(!paar[1].contains(' ') && paar[1].contains('='), "{p:?}: {}", paar[1]);
            }
        }
    }

    #[test]
    fn document_printers_herkennen_aan_stuurprogramma_en_poort() {
        // "pdf" waar dan ook in de naam van het stuurprogramma.
        assert!(schrijft_document("Proefpdfschrijver", "OMZETMON"));
        assert!(schrijft_document("Een PDF Converter", "USB001"));
        assert!(schrijft_document("print to pdf", "PORTPROMPT:"));
        // Een poort die om een bestandsnaam vraagt, of een pad naar een document.
        assert!(schrijft_document("Algemeen PostScript", "PORTPROMPT:"));
        assert!(schrijft_document("Algemeen PostScript", " portprompt: "));
        assert!(schrijft_document("Algemeen PostScript", r"C:\Uitvoer\afdruk.PS"));
        assert!(schrijft_document("Iets", r"C:\Users\x\spool\latest.pdf"));
        assert!(schrijft_document("Iets", r"\\server\map\uit.xps"));
        assert!(schrijft_document("Iets", r"D:/uit/tekening.eps"));
    }

    #[test]
    fn papieren_printers_schrijven_geen_document() {
        assert!(!schrijft_document("Laser PCL6", "IP_192.168.1.20"));
        assert!(!schrijft_document("Inkjet 5000 series", "USB001"));
        // Papieren printers met een XPS-stuurprogramma.
        assert!(!schrijft_document("Kantoor Laser XPS", "WSD-1234"));
        // FILE: en .prn zijn ruwe printerdata voor een papieren printer.
        assert!(!schrijft_document("Laser PS", "FILE:"));
        assert!(!schrijft_document("Laser PCL6", r"C:\Uitvoer\afdruk.prn"));
        assert!(!schrijft_document("Faxstuurprogramma", "SHRFAX:"));
        assert!(!schrijft_document("Notitie-stuurprogramma", "nul:"));
        // Een pad zonder documentextensie, of een extensie in een map.
        assert!(!schrijft_document("Laser PS", r"C:\pdf\uitvoer"));
        assert!(!schrijft_document("", ""));
    }

    #[test]
    fn liggend_vel_als_eigen_maat_lange_zijde_als_breedte() {
        // Het vel van de staande DEVMODE, in willekeurige volgorde, afgerond op 0,1 mm.
        assert_eq!(liggende_eigen_maat_tiende_mm((420.16, 594.09)), Some((5941, 4202)));
        assert_eq!(liggende_eigen_maat_tiende_mm((594.1, 420.2)), Some((5941, 4202)));
        assert_eq!(liggende_eigen_maat_tiende_mm((210.0, 297.0)), Some((2970, 2100)));
        assert_eq!(liggende_eigen_maat_tiende_mm((215.9, 279.4)), Some((2794, 2159)));
        assert_eq!(liggende_eigen_maat_tiende_mm((841.0, 1399.0)), Some((13990, 8410)));
        // Elk bekend vel: breedte > lengte, en de maat is die van het vel.
        for p in BEKENDE_VELLEN {
            let (k, l) = p.staande_maat_mm().unwrap();
            let (b, h) = liggende_eigen_maat_tiende_mm((k, l)).unwrap();
            assert!(b > h, "{p:?}");
            assert!(((b as f64 / 10.0) - l).abs() <= 0.05 && ((h as f64 / 10.0) - k).abs() <= 0.05, "{p:?}");
        }
    }

    #[test]
    fn geen_liggende_eigen_maat_bij_vierkant_onbruikbaar_of_te_groot() {
        assert_eq!(liggende_eigen_maat_tiende_mm((500.0, 500.0)), None);
        assert_eq!(liggende_eigen_maat_tiende_mm((0.0, 297.0)), None);
        assert_eq!(liggende_eigen_maat_tiende_mm((-210.0, 297.0)), None);
        assert_eq!(liggende_eigen_maat_tiende_mm((f64::NAN, 297.0)), None);
        assert_eq!(liggende_eigen_maat_tiende_mm((210.0, f64::INFINITY)), None);
        // dmPaperWidth is een i16 in 0,1 mm: tot 3276,7 mm.
        assert_eq!(liggende_eigen_maat_tiende_mm((400.0, 3300.0)), None);
        assert_eq!(liggende_eigen_maat_tiende_mm((400.0, 3276.7)), Some((32767, 4000)));
    }

    fn keuze_voorbeeld() -> VelKeuze<'static> {
        VelKeuze {
            printer: "Bureau-PDF",
            stuurprogramma: Some("Proefpdfschrijver"),
            poort: Some("OMZETMON"),
            schrijft_document: true,
            papier: Papier::A2,
            staand_vel_mm: Some((420.2, 594.1)),
            gevraagde_maat_tiende_mm: Some((5941, 4202)),
            papiercode: Some(256),
            eigen_maat_tiende_mm: Some((5941, 4202)),
            devmode_liggend: Some(false),
            gemeten_mm: Some((594.1, 420.2)),
            weg: LiggendeWeg::EigenMaat,
            reden: "",
        }
    }

    #[test]
    fn velkeuze_regel_noemt_printer_stuurprogramma_poort_maat_en_weg() {
        let regel = velkeuze_regel(&keuze_voorbeeld());
        for deel in [
            "[print] liggend vel:",
            "printer 'Bureau-PDF'",
            "stuurprogramma 'Proefpdfschrijver'",
            "poort 'OMZETMON'",
            "document=ja",
            "papier=a2",
            "staand-vel=420.2 x 594.1 mm",
            "gevraagd=594.1 x 420.2 mm",
            "papiercode=256",
            "eigen-maat=5941 x 4202",
            "stand=staand",
            "nagemeten=594.1 x 420.2 mm (liggend)",
            "weg=eigen maat",
        ] {
            assert!(regel.contains(deel), "{deel} ontbreekt in: {regel}");
        }
        assert!(!regel.contains('\n'));
    }

    #[test]
    fn velkeuze_regel_zegt_waarom_het_de_liggende_stand_werd() {
        // Papieren printer: geen eigen maat geprobeerd.
        let papier = VelKeuze {
            printer: "Kantoor",
            stuurprogramma: Some("Laser PCL6"),
            poort: Some("IP_10.0.0.4"),
            schrijft_document: false,
            papier: Papier::A3,
            staand_vel_mm: None,
            gevraagde_maat_tiende_mm: None,
            papiercode: None,
            eigen_maat_tiende_mm: None,
            devmode_liggend: None,
            gemeten_mm: None,
            weg: LiggendeWeg::Stand,
            reden: "papieren printer",
        };
        let regel = velkeuze_regel(&papier);
        assert!(regel.contains("document=nee"), "{regel}");
        assert!(regel.contains("weg=liggende stand (papieren printer)"), "{regel}");
        assert!(regel.contains("staand-vel=-"), "{regel}");
        // Wel geprobeerd, maar het stuurprogramma nam het niet over.
        let geweigerd = VelKeuze {
            devmode_liggend: Some(false),
            gemeten_mm: Some((210.0, 297.0)),
            weg: LiggendeWeg::Stand,
            reden: "stuurprogramma nam het vel niet over",
            ..keuze_voorbeeld()
        };
        let regel = velkeuze_regel(&geweigerd);
        assert!(regel.contains("nagemeten=210.0 x 297.0 mm (staand)"), "{regel}");
        assert!(regel.contains("weg=liggende stand (stuurprogramma nam het vel niet over)"), "{regel}");
    }

    #[test]
    fn liggende_papiersoort_van_het_stuurprogramma_gaat_voor() {
        // Zo meldt een PDF-printer op PostScript zijn soorten (code, maat in
        // 0,1 mm): naast de staande vellen een paar die zelf al liggend zijn.
        let lijst = [
            (9i16, (2100i32, 2970i32)),
            (8, (2970, 4200)),
            (66, (4200, 5940)),
            (3, (2794, 4318)),
            (145, (4318, 2794)),
            (204, (4515, 2540)),
            (0, (5941, 4202)),
        ];
        // Tabloid liggend: de soort die zelf liggend is (Ledger).
        assert_eq!(liggende_soort(&lijst, (4318, 2794), 10), Some(145));
        // Binnen de speling.
        assert_eq!(liggende_soort(&lijst, (4320, 2790), 10), Some(145));
        // A2 liggend kent het stuurprogramma niet als soort.
        assert_eq!(liggende_soort(&lijst, (5940, 4200), 10), None);
        // Een staande soort telt niet, ook niet met de zijden verwisseld.
        assert_eq!(liggende_soort(&lijst, (2970, 4200), 10), None);
        // Code 0 telt niet, en een lege lijst geeft niets.
        assert_eq!(liggende_soort(&lijst, (5941, 4202), 10), None);
        assert_eq!(liggende_soort(&[], (4318, 2794), 10), None);
    }

    #[test]
    fn liggend_vel_alleen_aangenomen_als_de_dc_het_liggend_meldt() {
        let a2 = (5941, 4202);
        // Aangenomen: de DC meldt het liggende vel, de DEVMODE blijft staand.
        assert!(liggend_vel_aangenomen(a2, Some((594.1, 420.2)), false, 3.0));
        assert!(liggend_vel_aangenomen(a2, Some((592.0, 418.0)), false, 3.0));
        // Het stuurprogramma draaide het vel toch weer (staande DC).
        assert!(!liggend_vel_aangenomen(a2, Some((420.2, 594.1)), false, 3.0));
        // Het stuurprogramma negeerde de eigen maat (zijn standaardvel).
        assert!(!liggend_vel_aangenomen(a2, Some((210.0, 297.0)), false, 3.0));
        // Een ander liggend vel (teruggevallen of afgekapt).
        assert!(!liggend_vel_aangenomen(a2, Some((420.0, 297.0)), false, 3.0));
        assert!(!liggend_vel_aangenomen((13990, 8410), Some((1219.2, 841.0)), false, 3.0));
        // De DEVMODE werd liggend (maat gewisseld en de stand omgezet): dan
        // draait het stuurprogramma weer, dus niet aangenomen.
        assert!(!liggend_vel_aangenomen(a2, Some((594.1, 420.2)), true, 3.0));
        // Niet te meten: niet aangenomen.
        assert!(!liggend_vel_aangenomen(a2, None, false, 3.0));
    }

    #[test]
    fn lp_media_voor_grote_en_verlengde_vellen() {
        // Standaardvellen bij naam, verlengde vellen als eigen maat in mm (staand).
        assert_eq!(lp_media(Papier::A1).as_deref(), Some("A1"));
        assert_eq!(lp_media(Papier::A0).as_deref(), Some("A0"));
        assert_eq!(lp_media(Papier::A3L).as_deref(), Some("Custom.297x630mm"));
        assert_eq!(lp_media(Papier::A2L).as_deref(), Some("Custom.420x804mm"));
        assert_eq!(lp_media(Papier::A1L).as_deref(), Some("Custom.594x1051mm"));
        assert_eq!(lp_media(Papier::A0L).as_deref(), Some("Custom.841x1399mm"));
        assert_eq!(lp_media(Papier::Printer), None);
        assert_eq!(
            lp_opties(Orientatie::Liggend, Papier::A1L, Plaatsing::Passend),
            vec!["-o", "orientation-requested=4", "-o", "media=Custom.594x1051mm"]
        );
        assert_eq!(
            lp_opties(Orientatie::Auto, Papier::A3L, Plaatsing::Passend),
            vec!["-o", "media=Custom.297x630mm"]
        );
        // Elk bekend vel levert een media-optie zonder spaties.
        for p in BEKENDE_VELLEN {
            let m = lp_media(p).unwrap();
            assert!(!m.is_empty() && !m.contains(' '), "{p:?}: {m}");
        }
    }
}
