//! Een statische pagina als Form XObject. Bouw de tekenopdrachten en hun
//! resources opnieuw op. Geen catalogus, objectnummers of ongebruikte resources
//! uit de afbeelding in het te ondertekenen document overnemen.

use std::collections::BTreeMap;

use flate2::{Decompress, FlushDecompress, Status};
use lopdf::{content::Content, dictionary, Dictionary, Document, Error, Object, ObjectId, Result, Stream};

use super::{stroom, Afbeelding, OndertekenFout};

pub(super) const MAX_BYTES: usize = 2 << 20;
const MAX_OBJECTEN: usize = 512;
const FOUT: Error = Error::ContentDecode;

pub(super) fn fout() -> OndertekenFout {
    OndertekenFout::AfbeeldingOnleesbaar { detail: "ongeldige of niet ondersteunde PDF-weergave".into() }
}

pub(super) fn importeer(
    bytes: &[u8], b: f64, h: f64, nieuw_id: &mut impl FnMut() -> ObjectId,
) -> std::result::Result<Afbeelding, OndertekenFout> {
    let (dict, inhoud, matrix) = std::panic::catch_unwind(|| pagina(bytes, b, h))
        .ok().and_then(Result::ok).ok_or_else(fout)?;
    let id = nieuw_id();
    Ok(Afbeelding { id, plaatsing: Some(matrix), objecten: vec![stroom(id, dict, &inhoud, true)] })
}

fn eis(geldig: bool) -> Result<()> {
    if geldig { Ok(()) } else { Err(FOUT) }
}

// Document::load_mem pakt xref- en objectstromen zelf uit, vóór controle
// op omvang. Lees hier alleen één revisie, met één gedeeld uitpakbudget en
// aparte, niet-overlappende stukken invoer voor de objectparser van lopdf.
fn uitpakken(s: &Stream, over: &mut usize) -> Result<Vec<u8>> {
    eis(!s.dict.has(b"DecodeParms") && s.dict.get(b"Length")?.as_i64()? == s.content.len() as i64)?;
    let bytes = if s.dict.has(b"Filter") {
        let filter = match s.dict.get(b"Filter")? {
            Object::Array(v) if v.len() == 1 => &v[0],
            f => f,
        };
        eis(filter.as_name()? == b"FlateDecode")?;
        let mut z = Decompress::new(true);
        let mut uit = Vec::with_capacity(*over + 1);
        let status = z.decompress_vec(&s.content, &mut uit, FlushDecompress::Finish).map_err(|_| FOUT)?;
        eis(status == Status::StreamEnd && z.total_in() == s.content.len() as u64)?;
        uit
    } else {
        s.content.clone()
    };
    *over = over.checked_sub(bytes.len()).ok_or(FOUT)?;
    Ok(bytes)
}

// lopdf accepteert een geldige prefix. Een eigen laatste operator dwingt
// volledige verwerking af. Begrens de recursieve parser vóór het decoderen.
fn lees(mut bytes: Vec<u8>) -> Result<Content> {
    const EINDE: &[u8] = b"OPSEinde";
    eis(!bytes.windows(EINDE.len()).any(|w| w == EINDE))?;
    let (mut diepte, mut haakjes, mut escape, mut commentaar) = (0u32, 0u32, false, false);
    for &c in &bytes {
        if commentaar {
            commentaar = !matches!(c, b'\n' | b'\r');
        } else if escape {
            escape = false;
        } else if haakjes > 0 {
            match c {
                b'\\' => escape = true,
                b'(' => haakjes += 1,
                b')' => haakjes -= 1,
                _ => (),
            }
        } else {
            match c {
                b'%' => commentaar = true,
                b'(' => haakjes = 1,
                b'[' | b'<' => diepte += 1,
                b']' | b'>' => diepte = diepte.checked_sub(1).ok_or(FOUT)?,
                _ => (),
            }
        }
        eis(diepte + haakjes <= 20)?;
    }
    eis(diepte + haakjes == 0)?;
    bytes.push(b'\n');
    bytes.extend_from_slice(EINDE);
    let mut inhoud = Content::decode(&bytes)?;
    let laatste = inhoud.operations.pop().ok_or(FOUT)?;
    eis(laatste.operator.as_bytes() == EINDE && laatste.operands.is_empty())?;
    Ok(inhoud)
}

// Een array als operand gebruikt lopdf's gewone PDF-objectparser, ook
// voor verwijzingen. Eis precies één object en geen achterblijvende bytes.
fn direct(bytes: &[u8]) -> Result<Object> {
    let mut inhoud = lees([b"[".as_slice(), bytes, b"\n] OBJ"].concat())?;
    let op = inhoud.operations.pop().ok_or(FOUT)?;
    eis(inhoud.operations.is_empty() && op.operator == "OBJ")?;
    match op.operands.as_slice() {
        [Object::Array(a)] if a.len() == 1 => Ok(a[0].clone()),
        _ => Err(FOUT),
    }
}

fn splits<'a>(bytes: &'a [u8], teken: &[u8]) -> Result<(&'a [u8], &'a [u8])> {
    let i = bytes.windows(teken.len()).position(|w| w == teken).ok_or(FOUT)?;
    Ok((&bytes[..i], &bytes[i + teken.len()..]))
}

fn getal(s: Option<&str>) -> Result<usize> {
    s.ok_or(FOUT)?.parse().map_err(|_| FOUT)
}

fn indirect(bytes: &[u8]) -> Result<(usize, Object)> {
    let (kop, rest) = splits(bytes.trim_ascii_end().strip_suffix(b"endobj").ok_or(FOUT)?, b"obj")?;
    let mut delen = std::str::from_utf8(kop).map_err(|_| FOUT)?.split_ascii_whitespace();
    let id = getal(delen.next())?;
    eis(id > 0 && id < MAX_OBJECTEN && getal(delen.next())? == 0 && delen.next().is_none())?;
    let rest = rest.trim_ascii();
    let Some(stuk) = rest.strip_suffix(b"endstream") else {
        return Ok((id, direct(rest)?));
    };
    let (kop, inhoud) = splits(stuk, b"stream")?;
    let inhoud = inhoud.strip_prefix(b"\r\n").or_else(|| inhoud.strip_prefix(b"\n")).ok_or(FOUT)?;
    let Object::Dictionary(dict) = direct(kop)? else { return Err(FOUT) };
    let lengte = usize::try_from(dict.get(b"Length")?.as_i64()?).map_err(|_| FOUT)?;
    eis(matches!(inhoud.get(lengte..), Some(b"" | b"\r" | b"\n" | b"\r\n")))?;
    Ok((id, Object::Stream(Stream::new(dict, inhoud[..lengte].to_vec()))))
}

fn aantal(d: &Dictionary, sleutel: &[u8]) -> Result<usize> {
    let n = d.get(sleutel)?.as_i64()?;
    eis((1..=MAX_OBJECTEN as i64).contains(&n))?;
    Ok(n as usize)
}

#[derive(Clone, Copy, PartialEq)]
enum Positie {
    Vrij,
    Offset(usize),
    InStroom(usize, usize),
}

fn tabel(bytes: &[u8], xref: usize, over: &mut usize) -> Result<(Dictionary, Vec<Positie>)> {
    if let Some(klassiek) = bytes.strip_prefix(b"xref") {
        let (regels, trailer) = splits(klassiek, b"trailer")?;
        let Object::Dictionary(d) = direct(trailer)? else { return Err(FOUT) };
        let n = aantal(&d, b"Size")?;
        let mut t = std::str::from_utf8(regels).map_err(|_| FOUT)?.split_ascii_whitespace();
        eis(getal(t.next())? == 0 && getal(t.next())? == n)?;
        let mut pos = Vec::new();
        for _ in 0..n {
            let offset = getal(t.next())?;
            let generatie = getal(t.next())?;
            pos.push(match t.next() {
                Some("f") => Positie::Vrij,
                Some("n") if generatie == 0 => Positie::Offset(offset),
                _ => return Err(FOUT),
            });
        }
        eis(t.next().is_none())?;
        return Ok((d, pos));
    }

    let (id, o) = indirect(bytes)?;
    passief(&o)?;
    let Object::Stream(s) = o else { return Err(FOUT) };
    let d = &s.dict;
    eis(d.type_is(b"XRef"))?;
    let n = aantal(d, b"Size")?;
    if let Ok(index) = d.get(b"Index") {
        eis(index.as_array()? == &[Object::Integer(0), Object::Integer(n as i64)])?;
    }
    let w = d.get(b"W")?.as_array()?;
    eis(w.len() == 3 && w.iter().all(|v| matches!(v, Object::Integer(1..=4))))?;
    let data = uitpakken(&s, over)?;
    let mut iter = data.into_iter();
    let mut veld = |i: usize| -> Result<usize> {
        (0..w[i].as_i64()?).try_fold(0usize, |a, _| Ok((a << 8) | usize::from(iter.next().ok_or(FOUT)?)))
    };
    let mut pos = Vec::new();
    for _ in 0..n {
        pos.push(match (veld(0)?, veld(1)?, veld(2)?) {
            (0, _, _) => Positie::Vrij,
            (1, p, 0) => Positie::Offset(p),
            (2, stroom, index) => Positie::InStroom(stroom, index),
            _ => return Err(FOUT),
        });
    }
    eis(iter.next().is_none() && pos.get(id) == Some(&Positie::Offset(xref)))?;
    pos[id] = Positie::Vrij;
    Ok((s.dict, pos))
}

fn passief(o: &Object) -> Result<()> {
    let d = match o {
        Object::Dictionary(d) => d,
        Object::Stream(s) => {
            eis(!s.dict.has(b"F") && !s.dict.has(b"FFilter") && !s.dict.has(b"FDecodeParms"))?;
            &s.dict
        }
        Object::Array(a) => return a.iter().try_for_each(passief),
        Object::Name(n) => return eis(!matches!(n.as_slice(), b"JavaScript" | b"Launch" | b"EmbeddedFile" | b"Action" | b"Annot")),
        _ => return Ok(()),
    };
    for (k, v) in d.iter() {
        eis(!matches!(k.as_slice(), b"AA" | b"OpenAction" | b"JS" | b"JavaScript" | b"AcroForm" | b"XFA"
            | b"EmbeddedFiles" | b"EF" | b"RichMediaContent" | b"OCProperties" | b"OC" | b"URI"))?;
        passief(v)?;
    }
    Ok(())
}

fn document(bytes: &[u8], over: &mut usize) -> Result<Document> {
    eis(bytes.len() <= MAX_BYTES && bytes.starts_with(b"%PDF-")
        && matches!(bytes.get(5..9), Some([b'1', b'.', b'0'..=b'7', b'\r' | b'\n'] | [b'2', b'.', b'0', b'\r' | b'\n'])))?;
    let bytes = bytes.trim_ascii_end().strip_suffix(b"%%EOF").ok_or(FOUT)?;
    let einde = bytes.windows(9).rposition(|w| w == b"startxref").ok_or(FOUT)?;
    let xref = getal(Some(std::str::from_utf8(bytes[einde + 9..].trim_ascii()).map_err(|_| FOUT)?))?;
    let (trailer, pos) = tabel(bytes.get(xref..einde).ok_or(FOUT)?, xref, over)?;
    eis(!trailer.has(b"Encrypt") && !trailer.has(b"Prev") && !trailer.has(b"XRefStm") && pos[0] == Positie::Vrij)?;
    let mut doc = Document::new();
    doc.trailer = trailer;
    let mut offsets = BTreeMap::new();
    for (id, p) in pos.iter().enumerate() {
        if let Positie::Offset(offset) = p {
            eis(*offset < xref && offsets.insert(*offset, id).is_none())?;
        }
    }
    let mut grens = xref;
    for (offset, id) in offsets.into_iter().rev() {
        let (nummer, o) = indirect(&bytes[offset..grens])?;
        grens = offset;
        eis(nummer == id)?;
        passief(&o)?;
        if let Object::Stream(s) = &o {
            if s.dict.type_is(b"ObjStm") {
                let data = uitpakken(s, over)?;
                let begin = s.dict.get(b"First")?.as_i64()? as usize;
                let mut kop = std::str::from_utf8(data.get(..begin).ok_or(FOUT)?).map_err(|_| FOUT)?.split_ascii_whitespace();
                let mut leden = Vec::new();
                for i in 0..aantal(&s.dict, b"N")? {
                    let lid = getal(kop.next())?;
                    eis(pos.get(lid) == Some(&Positie::InStroom(id, i)))?;
                    leden.push((lid, begin.checked_add(getal(kop.next())?).ok_or(FOUT)?));
                }
                eis(kop.next().is_none())?;
                let mut eind = data.len();
                for (lid, p) in leden.into_iter().rev() {
                    let obj = direct(data.get(p..eind).ok_or(FOUT)?)?;
                    passief(&obj)?;
                    doc.objects.insert((lid as u32, 0), obj);
                    eind = p;
                }
                continue;
            }
        }
        doc.objects.insert((id as u32, 0), o);
    }
    for (id, p) in pos.iter().enumerate() {
        if matches!(p, Positie::InStroom(..)) {
            eis(doc.objects.contains_key(&(id as u32, 0)))?;
        }
    }
    Ok(doc)
}

fn vak(o: &Object) -> Result<[f64; 4]> {
    let a = o.as_array()?;
    eis(a.len() == 4)?;
    let mut vak = [0.; 4];
    for (v, getal) in vak.iter_mut().zip(a) {
        *v = f64::from(getal.as_float()?);
        eis(v.abs() <= 1_000_000.)?;
    }
    Ok(vak)
}

fn plaatsing([x, y, r, t]: [f64; 4], rotatie: i64, b: f64, h: f64) -> Result<[f64; 6]> {
    let (w, l) = (r - x, t - y);
    eis(w >= 0.01 && l >= 0.01 && b.is_finite() && h.is_finite())?;
    let (breed, hoog) = if rotatie % 180 == 0 { (w, l) } else { (l, w) };
    let s = (b / breed).min(h / hoog);
    let (dx, dy) = ((b - s * breed) / 2., (h - s * hoog) / 2.);
    Ok(match rotatie.rem_euclid(360) {
        0 => [s, 0., 0., s, dx - s * x, dy - s * y],
        90 => [0., -s, s, 0., dx - s * y, dy + s * r],
        180 => [-s, 0., 0., -s, dx + s * r, dy + s * t],
        270 => [0., s, -s, 0., dx + s * t, dy - s * x],
        _ => return Err(FOUT),
    })
}

fn pagina(bytes: &[u8], b: f64, h: f64) -> Result<(Dictionary, Vec<u8>, [f64; 6])> {
    let mut over = 4 << 20;
    let doc = document(bytes, &mut over)?;
    let catalogus = doc.catalog()?;
    eis(catalogus.type_is(b"Catalog") && !catalogus.has(b"A"))?;
    let mut id = catalogus.get(b"Pages")?.as_reference()?;
    let mut pad = Vec::new();
    loop {
        let d = doc.get_dictionary(id)?;
        pad.push(d);
        if d.type_is(b"Page") {
            break;
        }
        eis(pad.len() <= 16 && d.type_is(b"Pages") && aantal(d, b"Count")? == 1)?;
        let kinderen = d.get_deref(b"Kids", &doc)?.as_array()?;
        eis(kinderen.len() == 1)?;
        let kind = kinderen[0].as_reference()?;
        eis(doc.get_dictionary(kind)?.get(b"Parent")?.as_reference()? == id)?;
        id = kind;
    }
    let p = pad.last().ok_or(FOUT)?;
    eis(pad.len() >= 2 && !p.has(b"A") && (!p.has(b"Annots") || p.get_deref(b"Annots", &doc)?.as_array()?.is_empty()))?;
    let erf = |k: &[u8]| pad.iter().rev().find(|d| d.has(k)).map(|d| d.get_deref(k, &doc)).transpose();
    // Clipping is not redaction. Use the rendered image instead of
    // transferring potentially hidden drawing commands from a crop.
    let kader = vak(erf(b"MediaBox")?.ok_or(FOUT)?)?;
    if let Some(o) = erf(b"CropBox")? {
        eis(vak(o)? == kader)?;
    }
    let matrix = plaatsing(kader, erf(b"Rotate")?.map(Object::as_i64).transpose()?.unwrap_or(0), b, h)?;
    let mut dict = dictionary! {
        "Type" => "XObject", "Subtype" => "Form",
        "BBox" => Object::Array(kader.map(|v| Object::Real(v as f32)).to_vec()),
    };
    if p.has(b"Group") {
        let groep = p.get_deref(b"Group", &doc)?.as_dict()?;
        eis(groep.get(b"S")?.as_name()? == b"Transparency")?;
        for (k, v) in groep.iter() {
            eis(match k.as_slice() {
                b"I" | b"K" => v.as_bool().is_ok(),
                b"CS" => matches!(v.as_name()?, b"DeviceRGB" | b"DeviceGray" | b"DeviceCMYK"),
                b"Type" => v.as_name()? == b"Group",
                b"S" => true,
                _ => false,
            })?;
        }
        dict.set("Group", groep.clone());
    }
    let inhoud = p.get_deref(b"Contents", &doc)?;
    let stromen = match inhoud {
        Object::Array(a) => a.as_slice(),
        _ => std::slice::from_ref(inhoud),
    };
    eis(stromen.len() <= 64)?;
    let mut data = Vec::new();
    for item in stromen {
        let s = doc.dereference(item)?.1.as_stream()?;
        data.extend(uitpakken(s, &mut over)?);
        eis(data.len() <= 1 << 20)?;
    }
    let leeg = Dictionary::new();
    let bron = erf(b"Resources")?.map(Object::as_dict).transpose()?.unwrap_or(&leeg);
    let (resources, inhoud) = tekenopdrachten(lees(data)?, &doc, bron)?;
    dict.set("Resources", resources);
    Ok((dict, inhoud, matrix))
}

fn lettertype(d: &Dictionary) -> Result<()> {
    eis(d.type_is(b"Font") && d.get(b"Subtype")?.as_name()? == b"Type1")?;
    eis(matches!(d.get(b"BaseFont")?.as_name()?,
        b"Helvetica" | b"Helvetica-Bold" | b"Helvetica-Oblique" | b"Helvetica-BoldOblique" |
        b"Courier" | b"Courier-Bold" | b"Courier-Oblique" | b"Courier-BoldOblique" |
        b"Times-Roman" | b"Times-Bold" | b"Times-Italic" | b"Times-BoldItalic" | b"Symbol" | b"ZapfDingbats"))?;
    for (k, v) in d.iter() {
        eis(match k.as_slice() {
            b"Type" | b"Subtype" | b"BaseFont" => true,
            b"Name" => v.as_name()?.len() <= 127,
            b"Encoding" => matches!(v.as_name()?, b"WinAnsiEncoding" | b"MacRomanEncoding" | b"StandardEncoding"),
            _ => false,
        })?;
    }
    Ok(())
}

fn grafische_toestand(d: &Dictionary) -> Result<()> {
    for (k, v) in d.iter() {
        eis(match k.as_slice() {
            b"Type" => v.as_name()? == b"ExtGState",
            b"ca" | b"CA" => v.as_float()? > 0. && v.as_float()? <= 1.,
            b"BM" => matches!(v.as_name()?, b"Normal" | b"Multiply" | b"Screen" | b"Darken" | b"Lighten"),
            b"SMask" => v.as_name()? == b"None",
            b"AIS" | b"TK" => v.as_bool().is_ok(),
            _ => false,
        })?;
    }
    Ok(())
}

fn tekenopdrachten(inhoud: Content, doc: &Document, bron: &Dictionary) -> Result<(Dictionary, Vec<u8>)> {
    let mut fonts = Dictionary::new();
    let mut staten = Dictionary::new();
    let mut stapel = Vec::new();
    let (mut tekst, mut font, mut getekend, mut pad) = (false, false, false, false);
    let getal = |o: &Object| o.as_float().is_ok_and(|v| v.abs() <= 1_000_000.);
    eis(inhoud.operations.len() <= 50_000)?;
    for op in &inhoud.operations {
        let args = op.operands.as_slice();
        let naam = op.operator.as_str();
        let n = match naam {
            "q" if !tekst && stapel.len() < 64 => { stapel.push(font); 0 }
            "Q" if !tekst => { font = stapel.pop().ok_or(FOUT)?; 0 }
            "BT" if !tekst => { tekst = true; 0 }
            "ET" if tekst => { tekst = false; 0 }
            "Tf" | "gs" => {
                let tf = naam == "Tf";
                eis(if tf { tekst && args.len() == 2 && getal(&args[1]) } else { args.len() == 1 })?;
                let sleutel = args[0].as_name()?;
                eis((1..=127).contains(&sleutel.len()) && !sleutel.contains(&0))?;
                let (soort, doel) = if tf { ("Font", &mut fonts) } else { ("ExtGState", &mut staten) };
                if !doel.has(sleutel) {
                    eis(doel.len() < 128)?;
                    let d = bron.get_deref(soort.as_bytes(), doc)?.as_dict()?.get_deref(sleutel, doc)?.as_dict()?;
                    if tf { lettertype(d)?; } else { grafische_toestand(d)?; }
                    doel.set(sleutel, d.clone());
                }
                font |= tf;
                continue;
            }
            "Tj" | "'" if tekst && font && args.len() == 1 => {
                getekend |= !args[0].as_str()?.is_empty();
                continue;
            }
            "TJ" if tekst && font && args.len() == 1 => {
                for v in args[0].as_array()? {
                    if !getal(v) { getekend |= !v.as_str()?.is_empty(); }
                }
                continue;
            }
            "d" if args.len() == 2 && getal(&args[1]) => {
                let dash = args[0].as_array()?;
                eis(dash.len() <= 128 && dash.iter().all(|v| getal(v) && v.as_float().unwrap_or(-1.) >= 0.))?;
                eis(dash.is_empty() || dash.iter().any(|v| v.as_float().unwrap_or(0.) > 0.))?;
                continue;
            }
            "S" | "s" | "f" | "F" | "f*" | "B" | "B*" | "b" | "b*" if !tekst => {
                getekend |= pad;
                pad = false;
                0
            }
            "n" if !tekst => { pad = false; 0 }
            "h" | "W" | "W*" if false && pad => 0,
            "m" if !tekst => { pad = true; 2 }
            "re" if !tekst => { pad = true; 4 }
            "l" if !tekst && pad => 2,
            "v" | "y" if !tekst && pad => 4,
            "c" if !tekst && pad => 6,
            "cm" if !tekst => 6,
            "Tr" if tekst && matches!(args, [Object::Integer(0..=2)]) => 1,
            "T*" if tekst => 0,
            "Tc" | "Tw" | "Tz" | "TL" | "Ts" if tekst => 1,
            "Td" | "TD" if tekst => 2,
            "Tm" if tekst => 6,
            "w" | "J" | "j" | "M" | "i" | "g" | "G" => 1,
            "rg" | "RG" => 3,
            "k" | "K" => 4,
            _ => return Err(FOUT),
        };
        eis(args.len() == n && args.iter().all(getal))?;
    }
    eis(getekend && stapel.is_empty() && !tekst)?;
    let mut resources = Dictionary::new();
    if !fonts.is_empty() { resources.set("Font", fonts); }
    if !staten.is_empty() { resources.set("ExtGState", staten); }
    Ok((resources, inhoud.encode()?))
}

#[cfg(test)]
mod tests;
