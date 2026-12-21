import assert from 'node:assert/strict';
import test from 'node:test';
import { PDFDocument } from 'pdf-lib';
import { bouwPdf } from './epub-pdf-bouw.js';

const PNG = Uint8Array.from(Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFBQIAX8jx0gAAAABJRU5ErkJggg==', 'base64'));
const tekst = (x, y, t, extra = {}) => ({ t: 'tekst', x, y, tekst: t, fs: 12, ...extra });

async function lees(bytes) {
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const doc = await pdfjs.getDocument({ data: bytes.slice(), isEvalSupported: false, verbosity: 0 }).promise;
  return { pdfjs, doc };
}

const paginas = [
  { breedte: 595, hoogte: 842, ops: [tekst(57, 100, 'Eerste pagina over de zee.'), tekst(57, 120, 'Vette tekst', { vet: true }), tekst(57, 140, 'code', { familie: 'courier' }), { t: 'lijn', x1: 57, y1: 150, x2: 300, y2: 150 }],
    links: [{ x: 57, y: 88, b: 100, h: 14, url: 'https://example.org/x' }, { x: 57, y: 150, b: 50, h: 14, doel: { pagina: 1, y: 40 } }],
    markeringen: [{ soort: 'highlight', rects: [{ x: 57, y: 88, b: 120, h: 14 }], kleur: [1, 0.8, 0.2], notitie: 'Mijn notitie', auteur: 'Kim' }] },
  { breedte: 595, hoogte: 842, ops: [tekst(57, 100, 'Tweede pagina met een afbeelding.'), { t: 'beeld', x: 57, y: 200, b: 100, h: 50, id: 'a' }] },
  { breedte: 595, hoogte: 842, ops: [tekst(57, 100, 'Derde pagina.')] },
];

test('een PDF met tekst, afbeelding, links, markering en outline; geldig en leesbaar', async () => {
  const { bytes, ontbrekendeTekens } = await bouwPdf({
    metadata: { titel: 'Mijn boek', auteur: 'Kim', taal: 'nl' }, paginas,
    beelden: new Map([['a', { bytes: PNG, type: 'png' }]]),
    uitlijn: [{ titel: 'Hoofdstuk 1', pagina: 0, kinderen: [{ titel: 'Deel', pagina: 1, y: 180 }] }, { titel: 'Hoofdstuk 2', pagina: 2 }],
  });
  assert.equal(ontbrekendeTekens, 0);
  const pdf = await PDFDocument.load(bytes);
  assert.equal(pdf.getPageCount(), 3);
  assert.equal(pdf.getTitle(), 'Mijn boek');
  assert.equal(pdf.getAuthor(), 'Kim');
  assert.equal(pdf.getLanguage?.() ?? 'nl', 'nl');

  const { doc } = await lees(bytes);
  const inhoud = await (await doc.getPage(1)).getTextContent();
  assert.equal(inhoud.items.map((i) => i.str).join(''), 'Eerste pagina over de zee.Vette tekstcode');
  const p2 = await (await doc.getPage(2)).getTextContent();
  assert.equal(p2.items.map((i) => i.str).join(''), 'Tweede pagina met een afbeelding.');

  const uitlijn = await doc.getOutline();
  assert.deepEqual(uitlijn.map((o) => o.title), ['Hoofdstuk 1', 'Hoofdstuk 2']);
  assert.deepEqual(uitlijn[0].items.map((o) => o.title), ['Deel']);
  assert.equal(await doc.getPageIndex(uitlijn[1].dest[0]), 2, 'hoofdstuk 2 wijst naar pagina 3');
  assert.equal(await doc.getPageIndex(uitlijn[0].items[0].dest[0]), 1);

  const annots = await (await doc.getPage(1)).getAnnotations();
  const link = annots.find((a) => a.subtype === 'Link' && a.url);
  assert.equal(link.url, 'https://example.org/x');
  const intern = annots.find((a) => a.subtype === 'Link' && a.dest);
  assert.equal(await doc.getPageIndex(intern.dest[0]), 1, 'de interne link wijst naar pagina 2');
  const markering = annots.find((a) => a.subtype === 'Highlight');
  assert.ok(markering);
  assert.equal(markering.contentsObj?.str ?? markering.contents, 'Mijn notitie');
  assert.equal(markering.titleObj?.str ?? markering.title, 'Kim');
});

test('tekens buiten het lettertype: vervangen waar het kan, anders een vraagteken en geteld; reservefont wordt gebruikt', async () => {
  const eerste = await bouwPdf({ paginas: [{ breedte: 300, hoogte: 300, ops: [tekst(10, 50, 'naïef – “ok” € … \u00a0x'), tekst(10, 80, 'Привет')] }] });
  assert.equal(eerste.ontbrekendeTekens, 6);
  const { doc } = await lees(eerste.bytes);
  const t = (await (await doc.getPage(1)).getTextContent()).items.map((i) => i.str).join('|');
  assert.match(t, /naïef/);
  assert.match(t, /\?{6}/);
  // Met een reservelettertype dat de tekens kent.
  let gevraagd = 0;
  const tweede = await bouwPdf({
    paginas: [{ breedte: 300, hoogte: 300, ops: [tekst(10, 80, 'Привет')] }],
    maakReserveFont: async (pdf) => { gevraagd++; return pdf.embedFont((await import('pdf-lib')).StandardFonts.Helvetica); },
  });
  assert.equal(gevraagd, 1);
  assert.equal(tweede.ontbrekendeTekens, 6, 'Helvetica kent Cyrillisch niet: nog steeds vraagtekens, geen fout');
});

test('een volle-pagina-afbeelding (terugval) en lege invoer', async () => {
  const { bytes } = await bouwPdf({ paginas: [{ breedte: 200, hoogte: 300, ops: [], volPaginaBeeld: 'x' }], beelden: new Map([['x', { bytes: PNG, type: 'png' }]]) });
  const { doc } = await lees(bytes);
  assert.equal(doc.numPages, 1);
  assert.equal((await (await doc.getPage(1)).getTextContent()).items.length, 0);
  const leeg = await bouwPdf({ paginas: [{ breedte: 200, hoogte: 300, ops: [] }] });
  assert.equal((await PDFDocument.load(leeg.bytes)).getPageCount(), 1);
});

test('uitlijn met een pagina buiten het bereik valt terug op de laatste pagina', async () => {
  const { bytes } = await bouwPdf({ paginas, uitlijn: [{ titel: 'ver weg', pagina: 99 }] });
  const { doc } = await lees(bytes);
  const o = await doc.getOutline();
  assert.equal(await doc.getPageIndex(o[0].dest[0]), 2);
});

test('de breedte van het lettertype van de pagina wordt over de tekens verdeeld (tekenafstand)', async () => {
  const { bytes } = await bouwPdf({ paginas: [{ breedte: 400, hoogte: 200, ops: [tekst(10, 50, 'Hallo wereld', { breedte: 66 })] }] });
  const { pdfjs, doc } = await lees(bytes);
  const lijst = await (await doc.getPage(1)).getOperatorList();
  const i = lijst.fnArray.indexOf(pdfjs.OPS.setCharSpacing);
  assert.ok(i >= 0, 'Tc staat in de pagina');
  assert.ok(Math.abs(lijst.argsArray[i][0]) > 0);
  // Is de afwijking te groot (een heel ander lettertype), dan blijft de tekenafstand 0: geen vervormde regel.
  const ver = await bouwPdf({ paginas: [{ breedte: 400, hoogte: 200, ops: [tekst(10, 50, 'Hallo wereld', { breedte: 300 })] }] });
  const l2 = await (await (await lees(ver.bytes)).doc.getPage(1)).getOperatorList();
  assert.equal(l2.fnArray.includes(pdfjs.OPS.setCharSpacing), false);
});

test('onzichtbare tekst onder een paginabeeld: het Latijnse deel blijft doorzoekbaar, wat geen lettertype heeft valt weg', async () => {
  const { bytes, ontbrekendeTekens } = await bouwPdf({
    paginas: [{ breedte: 400, hoogte: 200, ops: [
      { t: 'tekst', onzichtbaar: true, x: 10, y: 50, tekst: 'Привет мир, hello world', fs: 12, breedte: 150 },
      { t: 'tekst', onzichtbaar: true, x: 10, y: 80, tekst: 'Привет', fs: 12, breedte: 40 },
    ] }],
  });
  assert.equal(ontbrekendeTekens, 0, 'onzichtbare tekst telt geen ontbrekende tekens');
  const { pdfjs, doc } = await lees(bytes);
  const t = (await (await doc.getPage(1)).getTextContent()).items.map((i) => i.str).join('|');
  assert.match(t, /hello world/);
  assert.ok(!/Привет/.test(t));
  const lijst = await (await doc.getPage(1)).getOperatorList();
  assert.ok(lijst.fnArray.includes(pdfjs.OPS.setTextRenderingMode), 'de tekst is onzichtbaar geschreven (render mode 3)');
});
