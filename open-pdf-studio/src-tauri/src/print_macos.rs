//! The printer list on macOS (#1356), read with the CUPS client tool `lpstat`.
//!
//! `lpstat -p` prints one sentence per print queue, and that sentence is
//! translated. On macOS the language follows the system language, not `LANG`:
//! on a German system a line reads "Drucker NAME ist inaktiv. ..." instead of
//! "printer NAME is idle. ...". Looking for lines that start with "printer "
//! then finds nothing, and the print dialog offered "Save as PDF" only while
//! the system had printers.
//!
//! The list no longer depends on the language, in three steps:
//! 1. `lpstat -p` is asked for English. CUPS on macOS looks at `LANG` only
//!    when `SOFTWARE` is set as well; elsewhere `LC_MESSAGES`, `LC_ALL` and
//!    `LANG` decide. The locale keeps UTF-8, so a queue name with an accent
//!    is not turned into question marks.
//! 2. If the answer is not English after all: `lpstat -e` prints the bare
//!    destination names, without any sentence. It also lists printers that
//!    are only found on the network, so a name counts when the `-p` answer
//!    mentions it.
//! 3. If that gives nothing (an older `lpstat` has no `-e`): the second word
//!    of every line of the `-p` answer, which is where the sentence has the
//!    name in the translations we know of. This last step is a best guess.
//!
//! The decisions are pure functions over the text `lpstat` printed, so they
//! are tested without a printer; `lijst_printers` at the bottom runs the tool.
//! Nothing is installed, changed or started: the queues are only read.

use std::path::{Path, PathBuf};
use std::process::{Command, Output};

/// A print queue as the print dialog needs it.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Wachtrij {
    pub naam: String,
    /// False for a queue that is stopped ("disabled"). Only the English
    /// answer tells; otherwise a queue counts as started.
    pub actief: bool,
}

/// The queues in an English `lpstat -p` answer:
///   printer NAME is idle.  enabled since ...
///   printer NAME now printing NAME-12.  enabled since ...
///   printer NAME disabled since ...
pub fn engelse_wachtrijen(uitvoer: &str) -> Vec<Wachtrij> {
    let mut lijst: Vec<Wachtrij> = Vec::new();
    for regel in uitvoer.lines() {
        let rest = match regel.trim().strip_prefix("printer ") {
            Some(rest) => rest,
            None => continue,
        };
        let naam = match rest.split_whitespace().next() {
            Some(naam) => naam,
            None => continue,
        };
        if lijst.iter().any(|w| w.naam == naam) {
            continue;
        }
        lijst.push(Wachtrij { naam: naam.to_string(), actief: !rest.contains("disabled") });
    }
    lijst
}

/// The destination names in a `lpstat -e` answer: one per line. A long
/// listing (`-l`) puts more words after the name; an instance of a queue
/// ("NAME/instance") is the same queue again and is left out.
pub fn bestemmingen(uitvoer: &str) -> Vec<String> {
    let mut lijst: Vec<String> = Vec::new();
    for regel in uitvoer.lines() {
        let naam = match regel.split_whitespace().next() {
            Some(naam) => naam,
            None => continue,
        };
        if naam.contains('/') || lijst.iter().any(|n| n == naam) {
            continue;
        }
        lijst.push(naam.to_string());
    }
    lijst
}

/// Part of a longer word? Queue names are made of these characters, so
/// "Office" is not found inside "Office_2".
fn naamteken(c: char) -> bool {
    c.is_alphanumeric() || c == '_' || c == '-' || c == '.'
}

/// Does `tekst` mention `naam` as a word of its own?
pub fn noemt(tekst: &str, naam: &str) -> bool {
    if naam.is_empty() {
        return false;
    }
    let mut vanaf = 0;
    while let Some(plek) = tekst[vanaf..].find(naam) {
        let begin = vanaf + plek;
        let eind = begin + naam.len();
        let ervoor = tekst[..begin].chars().next_back();
        let erna = tekst[eind..].chars().next();
        let los_ervoor = match ervoor {
            Some(c) => !naamteken(c),
            None => true,
        };
        let los_erna = match erna {
            Some(c) => !naamteken(c),
            None => true,
        };
        if los_ervoor && los_erna {
            return true;
        }
        // Continue after the first character of this match, on a character
        // boundary.
        vanaf = begin + naam.chars().next().map_or(1, char::len_utf8);
    }
    false
}

/// Last resort for a translated `lpstat -p` answer when the bare names of
/// `lpstat -e` give nothing: the second word of every line that starts at the
/// margin (the lines of a long listing are indented). "Drucker NAME ist
/// inaktiv. ...", "l'imprimante NAME est inactive. ...". A best guess: in a
/// language that puts the name elsewhere, the list shows a wrong word.
pub fn vertaalde_wachtrijen(uitvoer: &str) -> Vec<Wachtrij> {
    let mut lijst: Vec<Wachtrij> = Vec::new();
    for regel in uitvoer.lines() {
        if regel.starts_with(char::is_whitespace) {
            continue;
        }
        let naam = match regel.split_whitespace().nth(1) {
            Some(naam) => naam,
            None => continue,
        };
        if naam.contains('/') || naam.contains('#') || lijst.iter().any(|w| w.naam == naam) {
            continue;
        }
        lijst.push(Wachtrij { naam: naam.to_string(), actief: true });
    }
    lijst
}

/// The queues, from the `lpstat -p` answer and, when that one is not English,
/// the `lpstat -e` answer (`None`: this `lpstat` has no `-e`): the bare names
/// the `-p` answer mentions, and without any of those the second word of
/// each line.
pub fn kies_wachtrijen(p_uitvoer: &str, e_uitvoer: Option<&str>) -> Vec<Wachtrij> {
    let engels = engelse_wachtrijen(p_uitvoer);
    if !engels.is_empty() || p_uitvoer.trim().is_empty() {
        return engels;
    }
    let genoemd: Vec<Wachtrij> = bestemmingen(e_uitvoer.unwrap_or(""))
        .into_iter()
        .filter(|naam| noemt(p_uitvoer, naam))
        .map(|naam| Wachtrij { naam, actief: true })
        .collect();
    if !genoemd.is_empty() {
        return genoemd;
    }
    vertaalde_wachtrijen(p_uitvoer)
}

/// The first line of a `lpstat -p` answer, shortened, for the message that
/// no queue name could be read from it. `None` when nothing was printed.
pub fn onleesbare_regel(p_uitvoer: &str) -> Option<String> {
    let regel = p_uitvoer.lines().map(str::trim).find(|r| !r.is_empty())?;
    Some(regel.chars().take(120).collect())
}

/// The system default queue in a `lpstat -d` answer, or an empty string:
///   system default destination: NAME
///   no system default destination
/// A translation keeps the colon (some use the full-width one); the name
/// has to be one of the queues, so a sentence without a name gives nothing.
pub fn standaard_wachtrij(uitvoer: &str, wachtrijen: &[Wachtrij]) -> String {
    for regel in uitvoer.lines() {
        let na_dubbele_punt = match regel.rfind(|c: char| c == ':' || c == '\u{ff1a}') {
            Some(plek) => {
                let teken = regel[plek..].chars().next().map_or(1, char::len_utf8);
                regel[plek + teken..].trim()
            }
            None => continue,
        };
        if wachtrijen.iter().any(|w| w.naam == na_dubbele_punt) {
            return na_dubbele_punt.to_string();
        }
    }
    String::new()
}

/// `tekst` as the inside of a JSON string.
fn json_tekst(tekst: &str) -> String {
    let mut uit = String::with_capacity(tekst.len());
    for c in tekst.chars() {
        match c {
            '"' => uit.push_str("\\\""),
            '\\' => uit.push_str("\\\\"),
            c if (c as u32) < 0x20 => uit.push_str(&format!("\\u{:04x}", c as u32)),
            c => uit.push(c),
        }
    }
    uit
}

/// The JSON array `get_printers` returns, in the shape the JS side shares
/// with Windows: Name, DriverName, PortName, Default and PrinterStatus
/// (3 idle, 0 for a stopped queue). CUPS has no port: PortName stays empty.
pub fn printers_json(wachtrijen: &[Wachtrij], standaard: &str) -> String {
    let regels: Vec<String> = wachtrijen
        .iter()
        .map(|w| {
            format!(
                "{{\"Name\":\"{}\",\"DriverName\":\"CUPS\",\"PortName\":\"\",\"Default\":{},\"PrinterStatus\":{}}}",
                json_tekst(&w.naam),
                if !standaard.is_empty() && w.naam == standaard { "true" } else { "false" },
                if w.actief { 3 } else { 0 }
            )
        })
        .collect();
    format!("[{}]", regels.join(","))
}

/// `lpstat` by its fixed place on macOS: an app started from the Finder has
/// a short PATH. By name when it is not there.
fn lpstat_pad() -> PathBuf {
    let vast = Path::new("/usr/bin/lpstat");
    if vast.exists() {
        vast.to_path_buf()
    } else {
        PathBuf::from("lpstat")
    }
}

/// The locale `lpstat` is asked to answer in: English sentences, UTF-8 names.
const ENGELS: &str = "en_US.UTF-8";

/// Runs `lpstat` with the given options, asking for English answers.
fn lpstat(opties: &[&str]) -> std::io::Result<Output> {
    Command::new(lpstat_pad())
        .args(opties)
        .env("SOFTWARE", "CUPS")
        .env("LANG", ENGELS)
        .env("LC_ALL", ENGELS)
        .env("LC_MESSAGES", ENGELS)
        .output()
}

/// The printer list as JSON for `get_printers`.
pub fn lijst_printers() -> Result<String, String> {
    let output = lpstat(&["-p"]).map_err(|e| format!("Failed to run lpstat (is CUPS installed?): {}", e))?;
    if !output.status.success() {
        let stderr = String::from_utf8_lossy(&output.stderr);
        // No printers configured isn't strictly an error; return empty list.
        if stderr.trim().is_empty() {
            return Ok("[]".to_string());
        }
        return Err(format!("lpstat error: {}", stderr));
    }
    let p_uitvoer = String::from_utf8_lossy(&output.stdout).into_owned();

    // Only when the answer is not English: the bare names.
    let e_uitvoer = if engelse_wachtrijen(&p_uitvoer).is_empty() && !p_uitvoer.trim().is_empty() {
        match lpstat(&["-e"]) {
            Ok(o) if o.status.success() => Some(String::from_utf8_lossy(&o.stdout).into_owned()),
            _ => None,
        }
    } else {
        None
    };
    let wachtrijen = kies_wachtrijen(&p_uitvoer, e_uitvoer.as_deref());
    // Printers, but no name could be read: say so (the print dialog and
    // app_list_printers show the reason) instead of an empty list that looks
    // like a system without printers.
    if wachtrijen.is_empty() {
        if let Some(regel) = onleesbare_regel(&p_uitvoer) {
            return Err(format!("lpstat listed printers, but their names could not be read: {}", regel));
        }
    }

    let d_uitvoer = lpstat(&["-d"])
        .map(|o| String::from_utf8_lossy(&o.stdout).into_owned())
        .unwrap_or_default();
    let standaard = standaard_wachtrij(&d_uitvoer, &wachtrijen);
    Ok(printers_json(&wachtrijen, &standaard))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn namen(lijst: &[Wachtrij]) -> Vec<&str> {
        lijst.iter().map(|w| w.naam.as_str()).collect()
    }

    // The English sample is the documented form of `lpstat -p`. The translated
    // samples follow the sentences of the CUPS message catalogue; they are
    // written for this test, not captured from a system in that language.
    const IN_ENGELS: &str = "printer Office_Inkjet_7740 is idle.  enabled since Thu Dec  3 12:08:39 2026\n\
printer Plotter_A0 now printing Plotter_A0-12.  enabled since Thu Dec  3 11:00:00 2026\n\
printer Old_Laser disabled since Mon Nov  2 09:15:00 2026 -\n\
\treason unknown\n";

    const DUITS: &str = "Drucker Office_Inkjet_7740 ist inaktiv.  Aktiviert seit Do  3 Dez 12:08:39 2026\n\
Drucker Plotter_A0 druckt jetzt Plotter_A0-12.  Aktiviert seit Do  3 Dez 11:00:00 2026\n\
Drucker Old_Laser deaktiviert seit Mo  2 Nov 09:15:00 2026 -\n\
\tGrund unbekannt\n";

    const FRANS: &str = "l'imprimante Office_Inkjet_7740 est inactive. Activ\u{e9}e depuis jeu.  3 d\u{e9}c. 12:08:39 2026\n\
l'imprimante Plotter_A0 est inactive. Activ\u{e9}e depuis jeu.  3 d\u{e9}c. 11:00:00 2026\n";

    const JAPANS: &str = "\u{30d7}\u{30ea}\u{30f3}\u{30bf}\u{30fc} Office_Inkjet_7740 \u{306f}\u{5f85}\u{6a5f}\u{4e2d}\u{3067}\u{3059}\u{3002}\n";

    #[test]
    fn english_answer_gives_names_and_stopped_queues() {
        let lijst = engelse_wachtrijen(IN_ENGELS);
        assert_eq!(namen(&lijst), vec!["Office_Inkjet_7740", "Plotter_A0", "Old_Laser"]);
        assert_eq!(lijst.iter().map(|w| w.actief).collect::<Vec<_>>(), vec![true, true, false]);
        assert_eq!(kies_wachtrijen(IN_ENGELS, None), lijst);
        // The bare names are not needed, and not asked for, with an English answer.
        assert_eq!(kies_wachtrijen(IN_ENGELS, Some("Something_Else\n")), lijst);
    }

    #[test]
    fn translated_answer_has_no_english_lines() {
        // This is the report: German system, many printers, empty list.
        assert!(engelse_wachtrijen(DUITS).is_empty());
        assert!(engelse_wachtrijen(FRANS).is_empty());
        assert!(engelse_wachtrijen(JAPANS).is_empty());
    }

    #[test]
    fn translated_answer_takes_the_names_from_the_bare_list() {
        let e = "Office_Inkjet_7740\nPlotter_A0\nOld_Laser\n";
        assert_eq!(namen(&kies_wachtrijen(DUITS, Some(e))), vec!["Office_Inkjet_7740", "Plotter_A0", "Old_Laser"]);
        assert_eq!(namen(&kies_wachtrijen(FRANS, Some(e))), vec!["Office_Inkjet_7740", "Plotter_A0"]);
        assert_eq!(namen(&kies_wachtrijen(JAPANS, Some(e))), vec!["Office_Inkjet_7740"]);
        assert!(kies_wachtrijen(DUITS, Some(e)).iter().all(|w| w.actief));
    }

    #[test]
    fn a_printer_that_is_only_on_the_network_is_not_listed() {
        // lpstat -e also lists what it finds on the network; -p only the queues.
        let e = "Meeting_Room_AirPrint\nOffice_Inkjet_7740\nOffice\nPlotter_A0\nOld_Laser\n";
        let lijst = kies_wachtrijen(DUITS, Some(e));
        assert_eq!(namen(&lijst), vec!["Office_Inkjet_7740", "Plotter_A0", "Old_Laser"]);
    }

    #[test]
    fn bare_list_long_form_instances_and_blank_lines() {
        let e = "Office_Inkjet_7740 permanent ipp://localhost/printers/Office_Inkjet_7740 dnssd://Office._ipp._tcp.local./\n\
Office_Inkjet_7740/draft\n\
\n\
Plotter_A0 network none ipps://plotter.local:631/ipp/print\n\
Office_Inkjet_7740\n";
        assert_eq!(bestemmingen(e), vec!["Office_Inkjet_7740", "Plotter_A0"]);
        assert!(bestemmingen("").is_empty());
    }

    #[test]
    fn without_the_bare_list_the_second_word_is_the_name() {
        assert_eq!(namen(&kies_wachtrijen(DUITS, None)), vec!["Office_Inkjet_7740", "Plotter_A0", "Old_Laser"]);
        assert_eq!(namen(&kies_wachtrijen(FRANS, None)), vec!["Office_Inkjet_7740", "Plotter_A0"]);
        assert_eq!(namen(&kies_wachtrijen(JAPANS, None)), vec!["Office_Inkjet_7740"]);
        // The indented lines of a long listing are not queues.
        assert!(vertaalde_wachtrijen("\tGrund unbekannt\n  noch etwas\n").is_empty());
    }

    #[test]
    fn nothing_printed_is_no_printers() {
        assert!(kies_wachtrijen("", None).is_empty());
        assert!(kies_wachtrijen("  \n", Some("Office_Inkjet_7740\n")).is_empty());
        assert_eq!(printers_json(&[], ""), "[]");
        assert_eq!(onleesbare_regel(""), None);
        assert_eq!(onleesbare_regel(" \n\n"), None);
    }

    #[test]
    fn lines_without_a_readable_name_are_reported() {
        // The bare list names none of the queues the sentences are about:
        // the second word of each line is the next best thing.
        let e = "Something_Else\n";
        assert_eq!(namen(&kies_wachtrijen(DUITS, Some(e))), vec!["Office_Inkjet_7740", "Plotter_A0", "Old_Laser"]);
        assert_eq!(namen(&kies_wachtrijen(DUITS, Some(""))), vec!["Office_Inkjet_7740", "Plotter_A0", "Old_Laser"]);
        // Lines of one word have no name to read; the first line is reported.
        let vreemd = "\n  Unlesbar\nNochmal\n";
        assert!(kies_wachtrijen(vreemd, Some(e)).is_empty());
        assert!(kies_wachtrijen(vreemd, None).is_empty());
        assert_eq!(onleesbare_regel(vreemd).as_deref(), Some("Unlesbar"));
        assert_eq!(
            onleesbare_regel(DUITS).as_deref(),
            Some("Drucker Office_Inkjet_7740 ist inaktiv.  Aktiviert seit Do  3 Dez 12:08:39 2026")
        );
        // Shortened by characters, not bytes.
        let lang = "\u{30d7}".repeat(200);
        assert_eq!(onleesbare_regel(&lang).map(|r| r.chars().count()), Some(120));
    }

    #[test]
    fn a_name_is_found_as_a_whole_word_only() {
        assert!(noemt("Drucker Office ist inaktiv.", "Office"));
        assert!(noemt("Office", "Office"));
        assert!(noemt("\u{201e}Office\u{201c} ist inaktiv", "Office"));
        assert!(!noemt("Drucker Office_2 ist inaktiv.", "Office"));
        assert!(!noemt("Drucker MyOffice ist inaktiv.", "Office"));
        assert!(noemt("Drucker MyOffice und Office sind inaktiv.", "Office"));
        assert!(!noemt("Drucker Office ist inaktiv.", ""));
        // A name with characters of more than one byte.
        assert!(noemt("Drucker B\u{fc}ro ist inaktiv.", "B\u{fc}ro"));
        assert!(!noemt("Drucker B\u{fc}ro2 ist inaktiv.", "B\u{fc}ro"));
    }

    #[test]
    fn default_queue_in_english_and_translated() {
        let lijst = engelse_wachtrijen(IN_ENGELS);
        assert_eq!(standaard_wachtrij("system default destination: Plotter_A0\n", &lijst), "Plotter_A0");
        assert_eq!(standaard_wachtrij("Standardziel des Systems: Plotter_A0\n", &lijst), "Plotter_A0");
        assert_eq!(standaard_wachtrij("destination par d\u{e9}faut du syst\u{e8}me : Old_Laser\n", &lijst), "Old_Laser");
        assert_eq!(standaard_wachtrij("\u{7cfb}\u{7edf}\u{9ed8}\u{8ba4}\u{76ee}\u{7684}\u{5730}\u{ff1a}Plotter_A0\n", &lijst), "Plotter_A0");
        assert_eq!(standaard_wachtrij("no system default destination\n", &lijst), "");
        assert_eq!(standaard_wachtrij("Kein systemweites Standardziel\n", &lijst), "");
        // A name that is not a queue (any more) is not the default.
        assert_eq!(standaard_wachtrij("system default destination: Removed_Printer\n", &lijst), "");
        assert_eq!(standaard_wachtrij("", &lijst), "");
    }

    #[test]
    fn json_has_the_shape_the_dialog_reads() {
        let lijst = engelse_wachtrijen(IN_ENGELS);
        let json = printers_json(&lijst, "Plotter_A0");
        assert_eq!(
            json,
            "[{\"Name\":\"Office_Inkjet_7740\",\"DriverName\":\"CUPS\",\"PortName\":\"\",\"Default\":false,\"PrinterStatus\":3},\
{\"Name\":\"Plotter_A0\",\"DriverName\":\"CUPS\",\"PortName\":\"\",\"Default\":true,\"PrinterStatus\":3},\
{\"Name\":\"Old_Laser\",\"DriverName\":\"CUPS\",\"PortName\":\"\",\"Default\":false,\"PrinterStatus\":0}]"
        );
        // No default: no queue is marked.
        assert!(!printers_json(&lijst, "").contains("true"));
        // Quotes, backslashes and control characters stay valid JSON.
        let vreemd = vec![Wachtrij { naam: "a\"b\\c\td".to_string(), actief: true }];
        assert!(printers_json(&vreemd, "").contains("\"Name\":\"a\\\"b\\\\c\\u0009d\""));
    }
}
