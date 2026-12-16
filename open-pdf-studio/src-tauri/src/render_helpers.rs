//! Which of the two files that draw pages are missing next to the app.
//!
//! A virus scanner can quarantine `pdfium-worker` and the PDFium library
//! from the install folder (#1427). Pages then stay blank and the only trace
//! is a render error. This module holds the decision as a pure function, so
//! the app can tell the user what is wrong. It names no scanner and does not
//! touch the file system itself: the caller passes the expected paths and an
//! "exists" check.
//!
//! No Tauri types here, so the tests also run in `scripts/render-helpers-native-tests`.

use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU8, Ordering};

/// How the start of the worker pool went (set once, from the start-up task).
pub const POOL_ONBEKEND: u8 = 0;
/// The pool is up.
pub const POOL_GEREED: u8 = 1;
/// The sidecar file was not there, so no process was tried.
pub const POOL_ZONDER_BESTAND: u8 = 2;
/// The file was there but no worker became ready (or the spawn failed).
pub const POOL_MISLUKT: u8 = 3;

static POOL_STAND: AtomicU8 = AtomicU8::new(POOL_ONBEKEND);

pub fn zet_pool_stand(stand: u8) {
    POOL_STAND.store(stand, Ordering::Release);
}

pub fn pool_stand() -> u8 {
    POOL_STAND.load(Ordering::Acquire)
}

/// The answer for the frontend.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Stand {
    /// Folder of the app (where the worker is expected).
    pub map: String,
    /// File names that are not there, in a fixed order (worker, library).
    pub ontbreekt: Vec<String>,
    /// Full expected paths of the missing files, same order as `ontbreekt`.
    pub ontbrekende_paden: Vec<String>,
    /// Nothing is missing, but the worker process could not be started.
    /// Never set together with `ontbreekt`: a missing file explains it.
    pub kan_niet_starten: bool,
}

/// `verwacht`: (file name, expected path), the paths the app itself uses to
/// load them. `bestaat`: the existence check. `pool`: one of the POOL_ values.
pub fn bepaal<F: Fn(&Path) -> bool>(
    map: &Path,
    verwacht: &[(String, PathBuf)],
    bestaat: F,
    pool: u8,
) -> Stand {
    let mut ontbreekt = Vec::new();
    let mut ontbrekende_paden = Vec::new();
    for (naam, pad) in verwacht {
        if !bestaat(pad) {
            ontbreekt.push(naam.clone());
            ontbrekende_paden.push(pad.to_string_lossy().into_owned());
        }
    }
    let kan_niet_starten = ontbreekt.is_empty() && pool == POOL_MISLUKT;
    Stand {
        map: map.to_string_lossy().into_owned(),
        ontbreekt,
        ontbrekende_paden,
        kan_niet_starten,
    }
}

/// Without a sidecar (Android, iOS) nothing is expected, so nothing is missing.
pub fn niets_verwacht(map: &Path) -> Stand {
    bepaal(map, &[], |_| true, POOL_ONBEKEND)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn verwacht() -> Vec<(String, PathBuf)> {
        vec![
            ("pdfium-worker.exe".into(), PathBuf::from("C:/app/pdfium-worker.exe")),
            ("pdfium.dll".into(), PathBuf::from("C:/app/pdfium.dll")),
        ]
    }

    #[test]
    fn beide_aanwezig_meldt_niets() {
        let s = bepaal(Path::new("C:/app"), &verwacht(), |_| true, POOL_GEREED);
        assert!(s.ontbreekt.is_empty());
        assert!(!s.kan_niet_starten);
        assert_eq!(s.map, "C:/app");
    }

    #[test]
    fn beide_weg_noemt_beide_in_vaste_volgorde() {
        let s = bepaal(Path::new("C:/app"), &verwacht(), |_| false, POOL_ZONDER_BESTAND);
        assert_eq!(s.ontbreekt, vec!["pdfium-worker.exe", "pdfium.dll"]);
        assert_eq!(s.ontbrekende_paden, vec!["C:/app/pdfium-worker.exe", "C:/app/pdfium.dll"]);
    }

    #[test]
    fn alleen_de_worker_weg() {
        let s = bepaal(Path::new("C:/app"), &verwacht(), |p| p.ends_with("pdfium.dll"), POOL_ZONDER_BESTAND);
        assert_eq!(s.ontbreekt, vec!["pdfium-worker.exe"]);
    }

    #[test]
    fn alleen_de_bibliotheek_weg() {
        let s = bepaal(Path::new("C:/app"), &verwacht(), |p| !p.ends_with("pdfium.dll"), POOL_MISLUKT);
        assert_eq!(s.ontbreekt, vec!["pdfium.dll"]);
        assert!(!s.kan_niet_starten, "a missing file explains the failed start");
    }

    #[test]
    fn aanwezig_maar_start_niet_is_een_aparte_stand() {
        let s = bepaal(Path::new("C:/app"), &verwacht(), |_| true, POOL_MISLUKT);
        assert!(s.ontbreekt.is_empty());
        assert!(s.kan_niet_starten);
    }

    #[test]
    fn nog_onbekend_is_geen_fout() {
        let s = bepaal(Path::new("C:/app"), &verwacht(), |_| true, POOL_ONBEKEND);
        assert!(!s.kan_niet_starten);
    }

    #[test]
    fn zonder_sidecar_ontbreekt_niets() {
        let s = niets_verwacht(Path::new("/data/app"));
        assert!(s.ontbreekt.is_empty() && !s.kan_niet_starten);
    }

    #[test]
    fn pool_stand_wordt_onthouden() {
        zet_pool_stand(POOL_MISLUKT);
        assert_eq!(pool_stand(), POOL_MISLUKT);
        zet_pool_stand(POOL_ONBEKEND);
    }
}
