use super::*;

fn proef(hoek: i64) -> Document {
    let mut doc = Document::with_version("1.7");
    let boom = doc.new_object_id();
    let noot = doc.add_object(dictionary! {
        "Type" => "Annot", "Subtype" => "Text", "Rect" => vec![1.into(), 1.into(), 8.into(), 8.into()],
    });
    let lijst = doc.add_object(vec![noot.into()]);
    let mut kids = Vec::new();
    for (i, draai) in [hoek, 0, 90, 180, -90, 90].into_iter().enumerate() {
        let mut blad = dictionary! { "Type" => "Page", "Parent" => boom };
        if i != 0 {
            blad.set("Rotate", draai);
        }
        match i {
            1 => blad.set("Annots", vec![noot.into()]),
            2 | 3 => blad.set("Annots", lijst),
            _ => (),
        }
        kids.push(doc.add_object(blad).into());
    }
    doc.set_object(
        boom,
        dictionary! {
            "Type" => "Pages", "Count" => 6, "Kids" => kids, "Rotate" => hoek,
            "MediaBox" => vec![(-20).into(), 0.into(), 400.into(), 400.into()],
            "CropBox" => vec![(-10).into(), 0.into(), 350.into(), 350.into()],
            "Resources" => dictionary! {},
        },
    );
    let root = doc.add_object(dictionary! { "Type" => "Catalog", "Pages" => boom });
    doc.trailer.set("Root", root);
    doc
}

fn matrix(d: &Dictionary) -> Vec<f32> {
    match d.get(b"Matrix") {
        Ok(m) => m.as_array().unwrap().iter().map(|o| o.as_float().unwrap()).collect(),
        Err(_) => vec![1., 0., 0., 1., 0., 0.],
    }
}

#[test]
fn een_handtekening_met_stempels_in_alle_leesrichtingen() {
    let mut png = std::io::Cursor::new(Vec::new());
    let beeld = image::RgbImage::from_fn(2, 2, |x, y| image::Rgb([255 * x as u8, 255 * y as u8, 0]));
    beeld.write_to(&mut png, image::ImageFormat::Png).unwrap();
    for hoek in [0, 90, 180, 270] {
        let mut bron = Vec::new();
        proef(hoek).save_to(&mut bron).unwrap();
        let opties = Ondertekenopties {
            zichtbaar: Some(ZichtbaarVeld {
                pagina: 1,
                rechthoek: if hoek % 180 == 0 { [20., 30., 120., 70.] } else { [20., 30., 60., 130.] },
                weergave_base64: Some(base64::engine::general_purpose::STANDARD.encode(png.get_ref())),
            }),
            batch: Some(Batch {
                certificaat_hash: test_hash(),
                bron_hash: Sha256::digest(&bron).into(),
                stempels: (2..=6)
                    .map(|pagina| Stempel {
                        pagina,
                        rechthoek: if matches!(pagina, 2 | 4) { [220., 110., 20., 30.] } else { [20., 30., 100., 230.] },
                    })
                    .collect(),
            }),
            ..Default::default()
        };
        let uit =
            onderteken(&bron, include_bytes!("../../../tests/fixtures/pkcs12/openssl3-aes256.p12"), "proef123", &opties, None).unwrap();
        assert!(uit.starts_with(&bron));
        let lijst = verifieer_document(&uit, &Vertrouwensarchief::leeg(), 1_800_000_000).unwrap();
        assert_eq!(lijst.len(), 1);
        assert_eq!(lijst[0].integriteit, Some(Integriteit::Intact));
        assert!(lijst[0].dekt_hele_document);
        let doc = Document::load_mem(&uit).unwrap();
        let paginas = doc.get_pages();
        let annots = |n| doc.get_dictionary(paginas[&n]).unwrap().get_deref(b"Annots", &doc).unwrap().as_array().unwrap();
        let laatste = |n| doc.get_dictionary(annots(n).last().unwrap().as_reference().unwrap()).unwrap();
        let vorm = |n| verwijzing(laatste(n).get(b"AP").unwrap().as_dict().unwrap(), b"N").unwrap();
        let widget = vorm(1);
        let origineel = doc.get_object(widget).unwrap().as_stream().unwrap();
        let m = matrix(&origineel.dict);
        assert_eq!(vorm(3), vorm(6));
        for (n, doel) in [(2, 0), (3, 90), (4, 180), (5, 270), (6, 90)] {
            let stempel = laatste(n);
            assert_eq!(annots(n).len(), if n <= 4 { 2 } else { 1 });
            if n <= 4 {
                assert_eq!(annots(n)[0], annots(2)[0]);
            }
            assert_eq!(stempel.get(b"Subtype").unwrap().as_name().unwrap(), b"Stamp");
            assert_eq!(stempel.get(b"F").unwrap().as_i64().unwrap(), 132);
            assert_eq!(verwijzing(stempel, b"P"), Some(paginas[&n]));
            assert!(!stempel.has(b"FT") && !stempel.has(b"V"));
            let rect: Vec<_> = stempel.get(b"Rect").unwrap().as_array().unwrap().iter().map(|v| v.as_float().unwrap()).collect();
            assert_eq!(rect, if doel % 180 == 0 { [20., 30., 220., 110.] } else { [20., 30., 100., 230.] });
            if doel == hoek {
                assert_eq!(vorm(n), widget);
                continue;
            }
            let ap = doc.get_object(vorm(n)).unwrap().as_stream().unwrap();
            assert_eq!(ap.dict.get(b"BBox").unwrap(), origineel.dict.get(b"BBox").unwrap());
            let res = ap.dict.get(b"Resources").unwrap().as_dict().unwrap();
            let xo = res.get(b"XObject").unwrap().as_dict().unwrap();
            let ops = ap.decode_content().unwrap().operations;
            assert_eq!(ops[2].operator, "Do");
            assert_eq!(verwijzing(xo, ops[2].operands[0].as_name().unwrap()), Some(widget));
            // De binnenste cm moet de oorspronkelijke rotatie exact opheffen.
            assert_eq!(ops[1].operator, "cm");
            let cm: Vec<_> = ops[1].operands.iter().map(|o| o.as_float().unwrap()).collect();
            assert_eq!(cm, [m[0], m[2], m[1], m[3], 0., 0.]);
            let rad = (doel as f32).to_radians();
            let (c, s) = (rad.cos().round(), rad.sin().round());
            assert_eq!(matrix(&ap.dict), [c, s, -s, c, 0., 0.]);
        }
    }
}

fn probeer(doc: &Document, paginas: &[u32], rechthoek: [f64; 4]) -> Result<(), OndertekenFout> {
    let eerste = ZichtbaarVeld { pagina: 1, rechthoek: [10., 10., 110., 50.], ..Default::default() };
    let batch = Batch { certificaat_hash: test_hash(), bron_hash: [0; 32], stempels: paginas.iter().map(|&pagina| Stempel { pagina, rechthoek }).collect() };
    let ap = (doc.max_id + 1, 0);
    let mut nr = ap.0;
    let mut objecten = Vec::new();
    let resultaat = voeg_stempels_toe(
        doc,
        &batch,
        &eerste,
        ap,
        &mut || {
            nr += 1;
            (nr, 0)
        },
        &mut objecten,
    );
    if resultaat.is_err() {
        assert!(objecten.is_empty());
    } else {
        let ids: HashSet<_> = objecten.iter().map(|o| o.id.0).collect();
        assert_eq!(ids.len(), objecten.len());
    }
    resultaat
}

#[test]
fn ongeldige_plaatsingen_en_kapotte_annotaties_weigeren() {
    let mut doc = proef(90);
    let rect = [-5., 20., 80., 100.];
    probeer(&doc, &[2, 3, 4, 5, 6], rect).unwrap();
    for paginas in [&[0][..], &[7], &[1], &[2, 2], &[2, 1]] {
        assert!(probeer(&doc, paginas, rect).is_err());
    }
    for x in [f64::NAN, f64::INFINITY, f64::MAX, 80., 79.75, -15., 351.] {
        assert!(probeer(&doc, &[2], [x, 20., 80., 100.]).is_err());
    }
    let id = doc.get_pages()[&3];
    doc.get_dictionary_mut(id).unwrap().set("Rotate", 45);
    assert!(probeer(&doc, &[2, 3], rect).is_err());
    doc.get_dictionary_mut(id).unwrap().set("Rotate", 90);
    doc.get_dictionary_mut(id).unwrap().set("Annots", (999, 0));
    assert!(probeer(&doc, &[2, 3], rect).is_err());
}

#[test]
fn geen_widget_op_overgeslagen_pagina_en_geen_dubbele_objectnummers() {
    let mut doc = proef(0);
    let paginas = doc.get_pages();
    let lijst = verwijzing(doc.get_dictionary(paginas[&3]).unwrap(), b"Annots").unwrap();
    doc.get_dictionary_mut(paginas[&1]).unwrap().set("Annots", lijst);
    let rect = [10., 10., 80., 40.];
    assert!(probeer(&doc, &[3], rect).is_err());
    probeer(&doc, &[3, 4], rect).unwrap();

    let eerste = ZichtbaarVeld { pagina: 1, rechthoek: rect, ..Default::default() };
    let batch =
        Batch { certificaat_hash: test_hash(), bron_hash: [0; 32], stempels: vec![Stempel { pagina: 3, rechthoek: rect }, Stempel { pagina: 4, rechthoek: rect }] };
    let mut objecten = Vec::new();
    assert!(voeg_stempels_toe(&doc, &batch, &eerste, (30, 0), &mut || (31, 0), &mut objecten).is_err());
    assert!(objecten.is_empty());
}

#[test]
fn lege_velden_toestaan_ondertekend_of_gecertificeerd_weigeren() {
    let mut doc = proef(0);
    let test = |d: &Document| probeer(d, &[2], [10., 10., 80., 40.]);
    doc.add_object(dictionary! { "FT" => "Sig", "V" => Object::Null });
    test(&doc).unwrap();
    for bewijs in [
        dictionary! { "Type" => "Sig" },
        dictionary! { "Type" => "DocTimeStamp" },
        dictionary! { "ByteRange" => vec![], "Contents" => Object::string_literal("cms") },
        dictionary! { "Fields" => vec![dictionary! { "FT" => "Sig", "V" => dictionary! {} }.into()] },
    ] {
        let mut kopie = doc.clone();
        kopie.add_object(bewijs);
        assert!(test(&kopie).is_err());
    }
    let rechten = doc.add_object(dictionary! { "DocMDP" => (999, 0) });
    doc.catalog_mut().unwrap().set("Perms", rechten);
    assert!(test(&doc).is_err());
}

#[test]
fn publicatie_vervangt_geen_nieuw_bestand() {
    let doel = std::env::temp_dir().join(format!("signed-{}.pdf", rand::random::<u64>()));
    let publiceer = |inhoud: &[u8], vervangen| {
        schrijf_atomair(&doel, &Ondertekend { bytes: inhoud.to_vec(), vervangen })
    };
    publiceer(b"one", false).unwrap();
    assert!(publiceer(b"two", false).is_err());
    assert_eq!(std::fs::read(&doel).unwrap(), b"one");
    publiceer(b"three", true).unwrap();
    assert_eq!(std::fs::read(&doel).unwrap(), b"three");
    std::fs::remove_file(doel).unwrap();
}

#[test]
fn publicatie_zonder_harde_koppelingen() {
    use std::io::{Error, ErrorKind, Read};
    let doel = std::env::temp_dir().join(format!("signed-{}.pdf", rand::random::<u64>()));
    let geweigerd = || Err(Error::from(ErrorKind::PermissionDenied));

    // Een bezet doel blijft een fout, zonder tweede poging.
    let bezet = rond_publicatie_af(Err(ErrorKind::AlreadyExists.into()), &doel, b"one");
    assert_eq!(bezet.unwrap_err().kind(), ErrorKind::AlreadyExists);
    assert!(!doel.exists());

    // Halverwege een leesfout: geen half bestand op de doelplek.
    struct Kapot;
    impl Read for Kapot {
        fn read(&mut self, _: &mut [u8]) -> std::io::Result<usize> {
            Err(Error::from(ErrorKind::BrokenPipe))
        }
    }
    let fout = kopieer_exclusief(&mut b"half".as_slice().chain(Kapot), &doel);
    assert_eq!(fout.unwrap_err().kind(), ErrorKind::BrokenPipe);
    assert!(!doel.exists());

    rond_publicatie_af(geweigerd(), &doel, b"one").unwrap();
    assert_eq!(std::fs::read(&doel).unwrap(), b"one");
    // Een bestaand bestand wordt niet vervangen en ook niet opgeruimd.
    let fout = rond_publicatie_af(geweigerd(), &doel, b"two");
    assert_eq!(fout.unwrap_err().kind(), ErrorKind::AlreadyExists);
    assert_eq!(std::fs::read(&doel).unwrap(), b"one");
    std::fs::remove_file(doel).unwrap();
}

#[test]
fn andere_bron_dan_voorbeeld_wordt_geweigerd() {
    let mut bron = Vec::new();
    proef(0).save_to(&mut bron).unwrap();
    let opties = Ondertekenopties {
        zichtbaar: Some(ZichtbaarVeld { pagina: 1, rechthoek: [20., 30., 120., 70.], weergave_base64: None }),
        batch: Some(Batch { certificaat_hash: test_hash(), bron_hash: [0; 32], stempels: vec![] }),
        ..Default::default()
    };
    let p12 = include_bytes!("../../../tests/fixtures/pkcs12/openssl3-aes256.p12");
    assert!(matches!(onderteken(&bron, p12, "proef123", &opties, None), Err(OndertekenFout::PdfOnleesbaar { .. })));
}

fn test_hash() -> [u8; 32] {
    let p12 = include_bytes!("../../../tests/fixtures/pkcs12/openssl3-aes256.p12");
    crate::certificaat::info_uit_p12(p12, "proef123").unwrap().certificaat_hash
}

#[test]
fn ander_certificaat_met_hetzelfde_wachtwoord() {
    let batch = Batch { certificaat_hash: test_hash(), bron_hash: [0; 32], stempels: vec![] };
    let ander = include_bytes!("../../../tests/fixtures/pkcs12/met-keten.p12");
    assert!(matches!(open_ondertekenaar(ander, "proef123", Some(&batch)), Err(OndertekenFout::GeenCertificaat)));
}
