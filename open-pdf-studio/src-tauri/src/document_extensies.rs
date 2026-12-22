//! Welke bestanden de app als document opent (#1602). De lijst staat in
//! `js/pdf/document-extensies.json`, die ook de frontend leest.

use std::collections::BTreeMap;

const LIJST: &str = include_str!("../../js/pdf/document-extensies.json");

/// Is `pad` (een pad of bestandsnaam) een document dat de app opent?
/// Hoofdletters maken niet uit.
pub fn is_document_pad(pad: &str) -> bool {
    let naam = pad.rsplit(['/', '\\']).next().unwrap_or(pad);
    let Some((stam, ext)) = naam.rsplit_once('.') else {
        return false;
    };
    if stam.is_empty() {
        return false;
    }
    let per_soort: BTreeMap<String, Vec<String>> = serde_json::from_str(LIJST).unwrap_or_default();
    per_soort
        .values()
        .flatten()
        .any(|e| e.eq_ignore_ascii_case(ext))
}

#[cfg(test)]
mod tests {
    use super::is_document_pad;

    #[test]
    fn elk_type_van_bestand_openen_telt() {
        for ext in ["pdf", "epub", "dwg", "dxf", "dwf", "dwfx", "DWG"] {
            assert!(is_document_pad(&format!("C:\\map\\Blad 1.{ext}")), "{ext}");
        }
        for pad in ["notities.txt", "dwg", "map/.dxf", "tekening.dwg.bak", ""] {
            assert!(!is_document_pad(pad), "{pad}");
        }
    }
}
