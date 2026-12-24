use super::*;
use crate::onderteken::{onderteken, Ondertekenopties, ZichtbaarVeld};
use crate::pdf_schrijven::tests::minimale_pdf;
use crate::status::Integriteit;
use crate::verifieer::verifieer_document;
use crate::vertrouwen::Vertrouwensarchief;
use base64::{engine::general_purpose::STANDARD, Engine};
use std::io::Write;

const TEKEN: &str = "q /Half gs 1 0 0 rg 20 30 10 20 re f BT /F1 12 Tf (TEST) Tj ET Q";

fn proef(inhoud: &str, extra: &str, gs: &str, filter: &str, trailer: &str) -> Vec<u8> {
    let mut uit = b"%PDF-1.7\n".to_vec();
    let mut offsets = Vec::new();
    for (i, obj) in [
        "<< /Type /Catalog /Pages 2 0 R >>",
        "<< /Type /Pages /Count 1 /Kids [3 0 R] /Rotate 90 /MediaBox [10 20 200 120] /Resources 5 0 R >>",
        &format!("<< /Type /Page /Parent 2 0 R /Contents [4 0 R] /Group << /S /Transparency /CS /DeviceRGB >> {extra} >>"),
        &format!("<< /Length {} {filter} >>\nstream\n{inhoud}\nendstream", inhoud.len()),
        "<< /ExtGState << /Half 6 0 R >> /Font << /F1 7 0 R /Ongebruikt 8 0 R >> >>",
        gs,
        "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
        "<< /Privaat (NIET MEENEMEN) >>",
    ].iter().enumerate() {
        offsets.push(uit.len());
        writeln!(uit, "{} 0 obj\n{obj}\nendobj", i+1).unwrap();
    }
    let xref = uit.len();
    writeln!(uit, "xref\n0 9\n0000000000 65535 f\r").unwrap();
    for offset in offsets {
        writeln!(uit, "{offset:010} 00000 n\r").unwrap();
    }
    writeln!(uit, "trailer\n<< /Size 9 /Root 1 0 R {trailer} >>\nstartxref\n{xref}\n%%EOF").unwrap();
    uit
}

#[test]
fn ondertekende_pdf_met_vectoren_en_transparantie() {
    let bytes = proef(TEKEN, "/Annots []", "<< /ca .5 >>", "", "");
    let bron = minimale_pdf();
    let opties = Ondertekenopties {
        zichtbaar: Some(ZichtbaarVeld { pagina: 1, rechthoek: [10., 40., 310., 420.], weergave_base64: Some(STANDARD.encode(bytes)) }),
        ..Default::default()
    };
    let uit = onderteken(&bron, include_bytes!("../../../tests/fixtures/pkcs12/openssl3-aes256.p12"), "proef123", &opties, None).unwrap();
    assert!(uit.starts_with(&bron));
    let lijst = verifieer_document(&uit, &Vertrouwensarchief::leeg(), 1_800_000_000).unwrap();
    assert_eq!(lijst.len(), 1);
    assert_eq!(lijst[0].integriteit, Some(Integriteit::Intact));
    assert!(lijst[0].dekt_hele_document);
    let doc = Document::load_mem(&uit).unwrap();
    let p = doc.get_dictionary(doc.get_pages()[&1]).unwrap();
    let veld = doc.get_dictionary(p.get(b"Annots").unwrap().as_array().unwrap()[0].as_reference().unwrap()).unwrap();
    assert_eq!(veld.get(b"FT").unwrap().as_name().unwrap(), b"Sig");
    let ap = veld.get(b"AP").unwrap().as_dict().unwrap().get_deref(b"N", &doc).unwrap().as_stream().unwrap();
    let ops = ap.decode_content().unwrap().operations;
    assert_eq!(ops[1].operator, "cm");
    let matrix: Vec<_> = ops[1].operands.iter().map(|v| v.as_float().unwrap()).collect();
    assert_eq!(matrix, [0., -2., 2., 0., 10., 400.]);
    let xo = ap.dict.get(b"Resources").unwrap().as_dict().unwrap().get(b"XObject").unwrap().as_dict().unwrap();
    let form = xo.get_deref(b"Img", &doc).unwrap().as_stream().unwrap();
    assert_eq!(form.dict.get(b"Subtype").unwrap().as_name().unwrap(), b"Form");
    assert_eq!(vak(form.dict.get(b"BBox").unwrap()).unwrap(), [10., 20., 200., 120.]);
    assert!(form.dict.has(b"Group"));
    let res = form.dict.get(b"Resources").unwrap().as_dict().unwrap();
    assert_eq!(res.get(b"Font").unwrap().as_dict().unwrap().len(), 1);
    let half = res.get(b"ExtGState").unwrap().as_dict().unwrap().get(b"Half").unwrap().as_dict().unwrap();
    assert_eq!(half.get(b"ca").unwrap().as_float().unwrap(), 0.5);
    let inhoud = String::from_utf8(form.decompressed_content().unwrap()).unwrap();
    assert!(inhoud.contains("20 30 10 20 re") && inhoud.contains("/F1 12 Tf"));
}

#[test]
fn alle_draaiingen_centreren_zonder_vervorming() {
    for (hoek, verwacht) in [
        (0, [2., 0., 0., 2., -20., 10.]),
        (90, [0., -2., 2., 0., 10., 220.]),
        (180, [-2., 0., 0., -2., 220., 190.]),
        (-90, [0., 2., -2., 0., 190., -20.]),
    ] {
        assert_eq!(plaatsing([10., 20., 110., 70.], hoek, 200., 200.).unwrap(), verwacht);
    }
}

fn weiger(bytes: &[u8]) {
    assert!(matches!(importeer(bytes, 200., 100., &mut || panic!("geen object toekennen")), Err(OndertekenFout::AfbeeldingOnleesbaar { .. })));
}

#[test]
fn geen_acties_verwijzingen_of_externe_inhoud() {
    weiger(&proef("BT /F1 12 Tf 3 Tr (hidden) Tj ET", "", "<< >>", "", ""));
    weiger(&proef(TEKEN, "", "<< /ca 0 >>", "", ""));
    for extra in ["/CropBox [20 30 40 50]", "/Annots [8 0 R]", "/AA << >>", "/Open#41ction 8 0 R", "/Resources 42 0 R", "/Rotate 45", "/CropBox [1 1 1 1]"] {
        weiger(&proef(TEKEN, extra, "<< /ca .5 >>", "", ""));
    }
    for gs in ["<< /ca 1 0 R >>", "<< /SMask 6 0 R >>", "<< /JS (x) >>", "<< /S /JavaScript >>", "<< /Type /Action >>"] {
        weiger(&proef(TEKEN, "", gs, "", ""));
    }
    for filter in ["/F (bestand)", "/FFilter /FlateDecode", "/Filter /Crypt", "/Filter /FlateDecode"] {
        weiger(&proef(TEKEN, "", "<< >>", filter, ""));
    }
    for trailer in ["/Encrypt 8 0 R", "/Prev 0", "/XRefStm 1"] {
        weiger(&proef(TEKEN, "", "<< >>", "", trailer));
    }
    let mut meerdere = proef(TEKEN, "", "<< >>", "", "");
    let i = meerdere.windows(8).position(|w| w == b"/Count 1").unwrap();
    meerdere[i+7] = b'2';
    weiger(&meerdere);
}

#[test]
fn weigert_onleesbaar_en_te_groot() {
    for inhoud in ["", "q Q", "1 2 re f", "1 2 3 4 re f @", "q 1 2 3 4 re f", "1 2 3 4 re f /X Do", "BI ID EI", "BT /F1 1 Tf [42 0 R] TJ ET"] {
        weiger(&proef(inhoud, "", "<< >>", "", ""));
    }
    weiger(&proef(&"[".repeat(10000), "", "<< >>", "", ""));
    weiger(&proef(TEKEN, &format!("/X {}", "<< /X ".repeat(10000)), "<< >>", "", ""));
    let mut lang = proef(TEKEN, "", "<< >>", "", "");
    lang.resize(MAX_BYTES + 1, b' ');
    weiger(&lang);
    weiger(b"%PDF-1.7\n%%EOF");
    let mut z = flate2::write::ZlibEncoder::new(Vec::new(), flate2::Compression::default());
    z.write_all(&[0; 4096]).unwrap();
    let s = Stream::new(dictionary!{ "Filter" => "FlateDecode" }, z.finish().unwrap());
    assert!(uitpakken(&s, &mut 4095).is_err());
    let mut budget = 4096;
    assert!(uitpakken(&s, &mut budget).is_ok());
    assert_eq!(budget, 0);
    assert!(uitpakken(&s, &mut budget).is_err());
}

#[test]
fn gecomprimeerde_objecten_en_xref_zoals_pdf_lib() {
    let mut bytes = b"%PDF-1.7\n".to_vec();
    let mut kop = String::new();
    let mut data = String::new();
    for (i, obj) in [
        "<< /Type /Catalog /Pages 2 0 R >>",
        "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
        "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 144 72] /Contents [4 0 R] /Annots [] >>",
    ].iter().enumerate() {
        kop.push_str(&format!("{} {} ", i+1, data.len()));
        data.push_str(obj);
        data.push('\n');
    }
    let mut index = vec![0, 0, 0, 255, 2, 0, 5, 0, 2, 0, 5, 1, 2, 0, 5, 2];
    let mut voeg_toe = |id, d, inhoud: &[u8], index: &mut Vec<u8>| {
        let [a, b] = (bytes.len() as u16).to_be_bytes();
        index.extend([1, a, b, 0]);
        writeln!(bytes, "{id} 0 obj").unwrap();
        bytes.extend(stroom((id, 0), d, inhoud, true).inhoud);
        bytes.extend(b"\nendobj\n");
    };
    voeg_toe(4, Dictionary::new(), b"q 1 0 0 rg 2 3 4 5 re f Q", &mut index);
    voeg_toe(5, dictionary!{"Type" => "ObjStm", "N" => 3, "First" => kop.len() as i64},
        format!("{kop}{data}").as_bytes(), &mut index);
    let xref = bytes.len();
    let [a, b] = (xref as u16).to_be_bytes();
    index.extend([1, a, b, 0]);
    let d = dictionary! {
        "Type" => "XRef", "Root" => (1, 0), "Size" => 7,
        "W" => vec![1.into(), 2.into(), 1.into()], "Index" => vec![0.into(), 7.into()],
    };
    bytes.extend(b"6 0 obj\n");
    bytes.extend(stroom((6, 0), d, &index, true).inhoud);
    writeln!(bytes, "\nendobj\nstartxref\n{xref}\n%%EOF").unwrap();
    let (_, inhoud, matrix) = pagina(&bytes, 144., 72.).unwrap();
    assert!(String::from_utf8(inhoud).unwrap().contains("2 3 4 5 re"));
    assert_eq!(matrix, [1., 0., 0., 1., 0., 0.]);
}

#[test]
fn gesloten_paden_zonder_knipmasker() {
    for (op, geldig) in [("h", true), ("W", false), ("W*", false)] {
        let lijn = format!("q 8 45 m 8 25 25 8 45 8 c 2 w {op} 0 0 .6 RG S Q");
        let bytes = proef(&lijn, "", "<< >>", "", "");
        assert_eq!(pagina(&bytes, 180., 90.).is_ok(), geldig, "{op}");
    }
}
