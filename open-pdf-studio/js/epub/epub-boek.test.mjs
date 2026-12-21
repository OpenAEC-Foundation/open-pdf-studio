import assert from 'node:assert/strict';
import test from 'node:test';
import { leesEpub, vlakInhoud, inhoudsItemVoorSpine, decodeTekst, aantalVoorInhoud, voorInhoudSoort } from './epub-boek.js';
import { losOp, fragmentVan, isExterneLink } from './epub-pad.js';
import { bouwEpub, bouwZip } from './epub-testhulp.mjs';

test('EPUB 3: metadata, ruggengraat, nav en omslag', async () => {
  const boek = await leesEpub(bouwEpub());
  assert.deepEqual(boek.metadata, { titel: 'Testboek', auteur: 'A. Schrijver', taal: 'nl', identifier: 'urn:test:1' });
  assert.equal(boek.spine.length, 2);
  assert.equal(boek.spine[0].pad, 'OEBPS/tekst/hfd1.xhtml');
  assert.equal(boek.omslagPad, 'OEBPS/afb/cover.png');
  assert.equal(boek.toc.length, 2);
  assert.equal(boek.toc[1].label, 'Tweede hoofdstuk');
  assert.equal(boek.toc[1].spine, 1);
  assert.match(await boek.leesTekst('OEBPS/tekst/hfd1.xhtml'), /Eerste hoofdstuk/);
});

test('EPUB 2: inhoudsopgave uit toc.ncx', async () => {
  const boek = await leesEpub(bouwEpub({ versie: 2 }));
  assert.equal(boek.toc.length, 2);
  assert.equal(boek.toc[0].label, 'Eerste hoofdstuk');
  assert.equal(boek.toc[0].pad, 'OEBPS/tekst/hfd1.xhtml');
  assert.equal(boek.toc[0].spine, 0);
});

test('zonder omslag is omslagPad null', async () => {
  assert.equal((await leesEpub(bouwEpub({ zonderCover: true }))).omslagPad, null);
});

test('geneste nav met fragmenten en procent-codering', async () => {
  const nav = `<html xmlns:epub="x"><body><nav epub:type="toc"><ol>
    <li><a href="tekst/hfd1.xhtml#begin">Deel&nbsp;1</a><ol><li><a href="tekst/hfd2.xhtml#a%20b">Sub</a></li></ol></li>
    <li><span>Alleen kop</span></li></ol></nav></body></html>`;
  const eigen = bouwZip([
    { naam: 'META-INF/container.xml', data: '<container><rootfiles><rootfile full-path="o.opf"/></rootfiles></container>' },
    { naam: 'o.opf', data: '<package><metadata><title>T</title></metadata><manifest><item id="a" href="a.xhtml" media-type="application/xhtml+xml"/><item id="b" href="b.xhtml" media-type="application/xhtml+xml"/><item id="n" href="n.xhtml" media-type="application/xhtml+xml" properties="nav"/></manifest><spine><itemref idref="a"/><itemref idref="b"/></spine></package>' },
    { naam: 'n.xhtml', data: nav.replaceAll('tekst/hfd1', 'a').replaceAll('tekst/hfd2', 'b') },
    { naam: 'a.xhtml', data: '<p>a</p>' }, { naam: 'b.xhtml', data: '<p>b</p>' },
  ]);
  const b2 = await leesEpub(eigen);
  assert.equal(b2.toc[0].label, 'Deel 1');
  assert.equal(b2.toc[0].fragment, 'begin');
  assert.equal(b2.toc[0].kinderen[0].fragment, 'a b');
  assert.equal(b2.toc[0].kinderen[0].spine, 1);
  assert.equal(b2.toc[1].spine, -1);
  const vlak = vlakInhoud(b2.toc);
  assert.deepEqual(vlak.map((v) => v.niveau), [0, 1, 0]);
  assert.equal(inhoudsItemVoorSpine(vlak, 1), 1);
  assert.equal(inhoudsItemVoorSpine(vlak, 0), 0);
});

test('geen boek: duidelijke fouten', async () => {
  await assert.rejects(() => leesEpub(bouwZip([{ naam: 'x.txt', data: 'hoi' }])), (e) => e.sleutel === 'notAnEpub');
  await assert.rejects(() => leesEpub(new Uint8Array(50)), (e) => e.sleutel === 'notAZip');
  const leeg = bouwZip([
    { naam: 'META-INF/container.xml', data: '<container><rootfiles><rootfile full-path="o.opf"/></rootfiles></container>' },
    { naam: 'o.opf', data: '<package><metadata/><manifest/><spine/></package>' },
  ]);
  await assert.rejects(() => leesEpub(leeg), (e) => e.sleutel === 'empty');
});

test('DRM wordt geweigerd: encryption.xml met iets anders dan lettertype-verhulling, en rights.xml', async () => {
  const drm = '<encryption xmlns:enc="http://www.w3.org/2001/04/xmlenc#"><enc:EncryptedData><enc:EncryptionMethod Algorithm="http://www.w3.org/2001/04/xmlenc#aes128-cbc"/><enc:CipherData><enc:CipherReference URI="OEBPS/tekst/hfd1.xhtml"/></enc:CipherData></enc:EncryptedData></encryption>';
  await assert.rejects(() => leesEpub(bouwEpub({ encryption: drm })), (e) => e.sleutel === 'drm');
  await assert.rejects(() => leesEpub(bouwEpub({ rights: true })), (e) => e.sleutel === 'drm');
});

test('verhulde lettertypen zijn geen DRM: het boek opent, het lettertype wordt overgeslagen', async () => {
  const font = '<encryption xmlns:enc="http://www.w3.org/2001/04/xmlenc#"><enc:EncryptedData><enc:EncryptionMethod Algorithm="http://www.idpf.org/2008/embedding"/><enc:CipherData><enc:CipherReference URI="OEBPS/fonts/a%20b.otf"/></enc:CipherData></enc:EncryptedData></encryption>';
  const boek = await leesEpub(bouwEpub({ encryption: font }));
  assert.ok(boek.verborgen.has('OEBPS/fonts/a b.otf'));
});

test('losOp: normaliseert, decodeert en laat nooit het archief uit', () => {
  assert.equal(losOp('OEBPS/tekst/h.xhtml', '../afb/a.png'), 'OEBPS/afb/a.png');
  assert.equal(losOp('OEBPS/tekst/h.xhtml', 'x%20y.png#f'), 'OEBPS/tekst/x y.png');
  assert.equal(losOp('OEBPS/tekst/', './a.png?v=1'), 'OEBPS/tekst/a.png');
  assert.equal(losOp('a/b.xhtml', '/root.png'), 'root.png');
  assert.equal(losOp('a/b.xhtml', '../../etc/passwd'), null);
  assert.equal(losOp('a/b.xhtml', '..'), null);
  assert.equal(losOp('a.xhtml', '../a'), null);
  assert.equal(losOp('a/b.xhtml', 'a/%2e%2e/%2e%2e/x'), 'x'); // blijft binnen het archief
  assert.equal(losOp('a/b.xhtml', '%2e%2e/%2e%2e/x'), null);
  assert.equal(losOp('a/b.xhtml', 'c:\\windows\\x'), null);
  assert.equal(losOp('a/b.xhtml', 'a\\..\\x'), null);
  assert.equal(losOp('a/b.xhtml', 'http://x/y.png'), null);
  assert.equal(losOp('a/b.xhtml', '//x/y.png'), null);
  assert.equal(losOp('a/b.xhtml', 'javascript:alert(1)'), null);
  assert.equal(losOp('a/b.xhtml', '%E0%A4%A'), null);
  assert.equal(losOp('a/b.xhtml', ''), null);
  assert.equal(losOp('a/b.xhtml', '#alleen'), null);
});

test('fragmentVan en isExterneLink', () => {
  assert.equal(fragmentVan('a.xhtml#een%20twee'), 'een twee');
  assert.equal(fragmentVan('a.xhtml'), '');
  assert.equal(isExterneLink('https://x.nl'), true);
  assert.equal(isExterneLink('mailto:a@b.nl'), true);
  assert.equal(isExterneLink('javascript:x'), false);
  assert.equal(isExterneLink('hoofdstuk.xhtml'), false);
});

test('decodeTekst: BOM en gedeclareerde codering', () => {
  const latin = new Uint8Array([...new TextEncoder().encode('<?xml version="1.0" encoding="iso-8859-1"?><p>'), 0xe9]);
  assert.match(decodeTekst(latin), /é$/);
  assert.equal(decodeTekst(new TextEncoder().encode('héé')), 'héé');
});

test('een opf-href die uit het archief ontsnapt, levert geen onderdeel op', async () => {
  const z = bouwZip([
    { naam: 'META-INF/container.xml', data: '<container><rootfiles><rootfile full-path="o.opf"/></rootfiles></container>' },
    { naam: 'o.opf', data: '<package><metadata/><manifest><item id="a" href="../../a.xhtml" media-type="application/xhtml+xml"/></manifest><spine><itemref idref="a"/></spine></package>' },
  ]);
  await assert.rejects(() => leesEpub(z), (e) => e.sleutel === 'empty');
});

test('hoofdstukken vóór de inhoudsopgave: omslag en titelpagina', () => {
  const vlak = [{ spine: 2, niveau: 0 }, { spine: 3, niveau: 0 }, { spine: -1, niveau: 1 }];
  assert.equal(aantalVoorInhoud(vlak), 2);
  assert.equal(voorInhoudSoort(vlak, 0, { heeftOmslag: true }), 'cover');
  assert.equal(voorInhoudSoort(vlak, 0, { heeftOmslag: false }), 'title');
  assert.equal(voorInhoudSoort(vlak, 1, { heeftOmslag: true }), 'title');
  assert.equal(voorInhoudSoort(vlak, 2, { heeftOmslag: true }), null);
  assert.equal(aantalVoorInhoud([]), 0);
  assert.equal(aantalVoorInhoud([{ spine: 0, niveau: 0 }]), 0);
});
