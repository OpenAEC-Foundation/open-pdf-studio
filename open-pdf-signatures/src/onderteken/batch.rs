//! Eén handtekeningveld met dezelfde weergave als stempel op andere pagina's.

use super::*;
use lopdf::dictionary;
use std::collections::{HashMap, HashSet};

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Batch {
    pub certificaat_hash: [u8; 32],
    pub bron_hash: [u8; 32],
    pub stempels: Vec<Stempel>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Stempel {
    /// Vanaf 1, exclusief de pagina van het handtekeningveld.
    pub pagina: u32,
    /// In dezelfde PDF-gebruikersruimte als `ZichtbaarVeld::rechthoek`.
    pub rechthoek: [f64; 4],
}

// Ook directe woordenboeken (bv. /V in /Fields) en losse handtekeningen
// bekijken. Verwijzingen niet volgen: elk indirect object komt zelf aan bod.
fn ondertekend(doc: &Document, o: &Object) -> bool {
    let d = match o {
        Object::Dictionary(d) => d,
        Object::Array(a) => return a.iter().any(|o| ondertekend(doc, o)),
        _ => return false,
    };
    let naam = |k| d.get_deref(k, doc).and_then(Object::as_name).ok();
    d.has(b"DocMDP")
        || matches!(naam(b"Type"), Some(b"Sig" | b"DocTimeStamp"))
        || (d.has(b"ByteRange") && d.has(b"Contents"))
        || (naam(b"FT") == Some(b"Sig") && d.has(b"V") && !matches!(d.get_deref(b"V", doc), Ok(Object::Null)))
        || d.iter().any(|(_, o)| ondertekend(doc, o))
}

fn rotatie(doc: &Document, pagina: &Dictionary) -> Result<i64, OndertekenFout> {
    let hoek = match geerfd(doc, pagina, b"Rotate") {
        Some(o) => o.as_i64().map_err(pdf_fout)?.rem_euclid(360),
        None => 0,
    };
    if hoek % 90 != 0 {
        return Err(pdf_fout("ongeldige paginarotatie"));
    }
    Ok(hoek)
}

fn rechthoek(doc: &Document, pagina: &Dictionary, r: [f64; 4]) -> Result<[f64; 4], OndertekenFout> {
    let [x, y, u, v] = r;
    // Dezelfde ondergrens als de widget. Ook na omzetting naar lopdf
    // moeten beide afmetingen eindig en positief blijven.
    let geldig = |a: f64, b: f64| {
        let maat = (b - a).abs();
        maat > 0.5 && (maat as f32).is_finite() && a as f32 != b as f32
    };
    if !geldig(x, u) || !geldig(y, v) || !r.iter().all(|&n| (n as f32).is_finite()) {
        return Err(pdf_fout("ongeldige stempelrechthoek"));
    }
    let [l, b, rechts, t] = [x.min(u), y.min(v), x.max(u), y.max(v)];
    // Een verschoven of negatieve paginaoorsprong is toegestaan.
    for sleutel in [b"MediaBox".as_slice(), b"CropBox"] {
        let Some(vak) = geerfd(doc, pagina, sleutel) else { continue };
        let [x, y, u, v] = vak.as_array().map_err(pdf_fout)?.as_slice() else {
            return Err(pdf_fout("ongeldig paginavak"));
        };
        let getal = |o| doc.dereference(o).and_then(|(_, o)| o.as_float()).map_err(pdf_fout);
        let (x, y, u, v) = (getal(x)?, getal(y)?, getal(u)?, getal(v)?);
        if !(l as f32 >= x.min(u) && b as f32 >= y.min(v) && rechts as f32 <= x.max(u) && t as f32 <= y.max(v)) {
            return Err(pdf_fout("stempel valt buiten de pagina"));
        }
    }
    Ok([l, b, rechts, t])
}

/// Hef de /Matrix van de widget op vóór het tekenen. De buitenste Form
/// draait naar de doelpagina. De lezer schaalt de gedraaide /BBox naar
/// /Rect (ISO 32000-1 §12.5.5), ook bij afwijkende stempelmaten.
fn gedraaid(id: ObjectId, ap: ObjectId, bron: i64, doel: i64, breedte: f64, hoogte: f64) -> NieuwObject {
    let draai = |hoek: i64| match hoek {
        90 => [0, 1, -1, 0],
        180 => [-1, 0, 0, -1],
        270 => [0, -1, 1, 0],
        _ => [1, 0, 0, 1],
    };
    let [a, b, c, d] = draai(doel);
    let vorm = dictionary! {
        "Type" => "XObject", "Subtype" => "Form",
        "BBox" => vec![0.into(), 0.into(), breedte.into(), hoogte.into()],
        "Matrix" => vec![a.into(), b.into(), c.into(), d.into(), 0.into(), 0.into()],
        "Resources" => dictionary! { "XObject" => dictionary! { "Origineel" => ap } },
    };
    let [a, b, c, d] = draai(360 - bron);
    let inhoud = format!("q {a} {b} {c} {d} 0 0 cm /Origineel Do Q\n");
    stroom(id, vorm, inhoud.as_bytes(), false)
}

pub(super) fn voeg_stempels_toe(
    doc: &Document,
    batch: &Batch,
    eerste: &ZichtbaarVeld,
    ap_id: ObjectId,
    nieuw_id: &mut impl FnMut() -> ObjectId,
    objecten: &mut Vec<NieuwObject>,
) -> Result<(), OndertekenFout> {
    if doc.objects.values().any(|o| ondertekend(doc, o)) {
        return Err(pdf_fout("de PDF is al ondertekend of gecertificeerd"));
    }
    let paginas = doc.get_pages();
    let mut bladen = HashSet::new();
    if paginas.values().any(|id| !bladen.insert(id.0)) {
        return Err(pdf_fout("dubbele pagina in de paginaboom"));
    }
    let pagina_id = |n| paginas.get(&n).copied().ok_or(OndertekenFout::PaginaBestaatNiet);
    let eerste_id = pagina_id(eerste.pagina)?;
    let pagina = doc.get_dictionary(eerste_id).map_err(pdf_fout)?;
    if !matches!(pagina.get(b"Annots"), Err(_) | Ok(Object::Null | Object::Array(_) | Object::Reference(_))) {
        return Err(pdf_fout("ongeldige /Annots op de handtekeningpagina"));
    }
    let bron = rotatie(doc, pagina)?;
    let [l, b, r, t] = rechthoek(doc, pagina, eerste.rechthoek)?;
    let (breedte, hoogte) = if bron % 180 == 0 { (r - l, t - b) } else { (t - b, r - l) };
    let mut vormen = HashMap::from([(bron, ap_id)]);
    let mut gekozen = HashSet::from([eerste.pagina]);
    let mut extra = Vec::new();
    for stempel in &batch.stempels {
        let id = pagina_id(stempel.pagina)?;
        if !gekozen.insert(stempel.pagina) {
            return Err(pdf_fout("dubbele stempelpagina"));
        }
        let mut blad = doc.get_dictionary(id).map_err(pdf_fout)?.clone();
        let rect = rechthoek(doc, &blad, stempel.rechthoek)?;
        let doel = rotatie(doc, &blad)?;
        let vorm = *vormen.entry(doel).or_insert_with(|| {
            let nieuw = nieuw_id();
            extra.push(gedraaid(nieuw, ap_id, bron, doel, breedte, hoogte));
            nieuw
        });
        let stempel_id = nieuw_id();
        let annotatie = dictionary! {
            "Type" => "Annot", "Subtype" => "Stamp", "P" => id,
            "F" => 132, // Print + Locked
            "Rect" => rect.map(Object::from).to_vec(),
            "AP" => dictionary! { "N" => vorm },
        };
        extra.push(NieuwObject::van(stempel_id, &annotatie.into()));

        // Een indirecte /Annots kan gedeeld zijn. Maak een eigen lijst op
        // deze pagina zodat elke stempel alleen op zijn doelpagina staat.
        let mut annots = match blad.get(b"Annots") {
            Err(_) | Ok(Object::Null) => Vec::new(),
            Ok(o) => doc.dereference(o).and_then(|(_, a)| a.as_array()).map_err(pdf_fout)?.clone(),
        };
        annots.push(stempel_id.into());
        blad.set("Annots", annots);
        extra.push(NieuwObject::van(id, &blad.into()));
    }
    // De ondertekenaar werkt de indirecte lijst van de eerste pagina
    // ter plekke bij. Laat de widget niet op een onbehandeld blad belanden.
    if let Some(lijst) = verwijzing(pagina, b"Annots") {
        for (_, id) in paginas.iter().filter(|(n, _)| !gekozen.contains(*n)) {
            if verwijzing(doc.get_dictionary(*id).map_err(pdf_fout)?, b"Annots") == Some(lijst) {
                return Err(pdf_fout("de handtekeningpagina deelt /Annots met een andere pagina"));
            }
        }
    }
    let mut nummers = HashSet::new();
    if objecten.iter().chain(&extra).any(|o| !nummers.insert(o.id.0)) {
        return Err(pdf_fout("dubbel objectnummer in de toevoeging"));
    }
    objecten.extend(extra);
    Ok(())
}

#[cfg(test)]
mod tests;
