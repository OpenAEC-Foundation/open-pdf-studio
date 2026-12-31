// Prices do not leave the document unnoticed: without asking, neither the IFCX
// text nor the PDF it embeds holds a price, an amount or a confidential column.
// Proven on the bytes: every stream of the embedded PDF decompressed, every
// string decoded. The PDF is written by the app's own saver.

import assert from 'node:assert/strict';
import test from 'node:test';
import { PDFDocument, PDFArray, PDFDict, PDFString, PDFHexString, PDFRawStream, PDFStream, decodePDFRawStream } from 'pdf-lib';
import { leegBlad, opslaan } from './rondgang.testhulp.mjs';

const { bouwIfcx, valideerIfcx } = await import('./ifcx-document.js');
const { documentHeeftPrijzen, lijstHeeftPrijzen, pdfHeeftPrijzen } = await import('./ifcx-prijzen.js');
const { leesIfcxOpdracht } = await import('./ifcx-opdracht.js');
const { copyWithoutPrices } = await import('../posten/zonder-prijzen.js');
const { normalizeList } = await import('../posten/model.js');
const { buildEstimate } = await import('../posten/begroting.js');

const lijst = () => normalizeList({
  version: 1, currency: 'EUR',
  columns: [
    { key: 'pakket', name: 'Package', type: 'text' },
    { key: 'kostprijs', name: 'SecretCost', type: 'number', confidential: true },
    { key: 'marge', name: 'SecretMargin', type: 'formula', formula: 'price - kostprijs' },
  ],
  items: [
    { id: 'i1', code: 'WALL', description: 'Wall', unit: 'm', quantity: 'length', price: 7771.13, fields: { pakket: 'Base', kostprijs: 4441.17 } },
    { id: 'i2', code: 'DOOR', description: 'Door', unit: 'st', quantity: 'formula', formula: 'count + price * 0', price: 5551.19,
      components: [{ itemId: 'i1', formula: 'price * 1' }] },
  ],
});

const basis = { page: 1, rotation: 0, color: '#ff0000', strokeColor: '#ff0000', lineWidth: 1, borderStyle: 'solid', opacity: 1, author: 'User' };
const markeringen = () => [
  {
    ...basis, id: 'm', type: 'measureDistance', startX: 50, startY: 50, endX: 250, endY: 50, x: 50, y: 50, width: 200, height: 1,
    measureValue: 2, measureUnit: 'm', measureText: '2 m', itemId: 'i1',
    itemOverrides: { price: 8881.23, fields: { pakket: 'Alt', kostprijs: 3331.29 } },
  },
  {
    ...basis, id: 's', type: 'scheduleTable', x: 40, y: 300, width: 400, height: 80, color: '#000000',
    title: 'Estimate', columns: ['Code', 'Price', 'Amount', 'SecretCost'],
    columnKeys: ['itemCode', 'itemPrice', 'itemAmount', 'col_kostprijs'],
    rows: [{ cells: ['WALL', '7771.13', '15542.26', '4441.17'] }, { total: true, cells: ['Total', '', '15542.26', ''] }],
  },
];

// Every price, amount and confidential value of this document.
const GEHEIM = ['7771', '8881', '5551', '4441', '3331', '15542', 'SecretCost', 'SecretMargin', 'kostprijs', 'marge'];

/** All text a PDF holds: decompressed streams and decoded strings. */
async function pdfTekst(bytes) {
  const doc = await PDFDocument.load(bytes, { updateMetadata: false });
  const uit = [Buffer.from(bytes).toString('latin1')];
  const gezien = new Set();
  const stapel = doc.context.enumerateIndirectObjects().map(([, o]) => o);
  while (stapel.length) {
    const o = stapel.pop();
    if (gezien.has(o)) continue;
    gezien.add(o);
    if (o instanceof PDFString || o instanceof PDFHexString) uit.push(o.decodeText());
    else if (o instanceof PDFArray) stapel.push(...o.asArray());
    else if (o instanceof PDFDict) stapel.push(...o.values());
    else if (o instanceof PDFStream) {
      stapel.push(o.dict);
      const ruw = o instanceof PDFRawStream ? decodePDFRawStream(o).decode() : o.getUnencodedContents?.() ?? o.getContents();
      const tekst = Buffer.from(ruw).toString('utf8');
      // Text drawn as hex strings (table appearances).
      uit.push(tekst, ...[...tekst.matchAll(/<([0-9A-Fa-f]{4,})>/g)].map((m) => Buffer.from(m[1], 'hex').toString('latin1')));
    }
  }
  return uit.join('\n');
}

const gevonden = (tekst) => GEHEIM.filter((g) => tekst.includes(g));

// The checks scan every byte, including UUIDs and timestamps. A random path
// containing e.g. '3331' looks like a leaked price even in a clean export.
// Fix the fixture metadata, keeping the complete content checks intact.
const exportMetadata = { zaad: 'abcdef', tijd: '2026-10-31T12:00:00.000Z' };

async function opgeslagen() {
  return opslaan(await leegBlad(), markeringen(), { document: { postenlijst: lijst() } });
}

async function exporteer(pdf, { prijzen, ingesloten }) {
  const { tekst } = await bouwIfcx(await PDFDocument.load(pdf), {
    ...exportMetadata,
    annotaties: markeringen(),
    posten: { lijst: lijst(), regelsVoor: (l, a) => buildEstimate(l, a, { documentUnit: 'm' }).lines },
    pdfBytes: ingesloten,
    opties: { prijzen, inhoud: !ingesloten },
  });
  const doc = JSON.parse(tekst);
  assert.deepEqual(valideerIfcx(doc), []);
  const data = doc.data.find((n) => n.attributes?.['openaec::pdf::document']).attributes['openaec::source::embeddedFile']?.data;
  const alles = [JSON.stringify(doc, (k, v) => (k === 'data' && typeof v === 'string' ? '' : v))];
  if (data) alles.push(await pdfTekst(Buffer.from(data, 'base64')));
  const van = (naam) => doc.data.filter((n) => n.attributes?.[naam]).map((n) => n.attributes[naam]);
  return { alles: alles.join('\n'), van };
}

test('with prices asked for, they are there: in the data and in the embedded PDF', async () => {
  const pdf = await opgeslagen();
  assert.deepEqual(gevonden(await pdfTekst(pdf)), GEHEIM, 'the check sees every value in the saved PDF');
  const { alles, van } = await exporteer(pdf, { prijzen: true, ingesloten: pdf });
  assert.deepEqual(gevonden(alles), GEHEIM);
  assert.ok(van('openaec::cost::estimateItem').length);
});

test('without prices nothing of them remains, not in the data and not in the embedded PDF', async () => {
  const pdf = await opgeslagen();
  const kopie = await copyWithoutPrices(pdf);
  assert.ok(kopie.ok);
  for (const ingesloten of [kopie.bytes, null]) {
    const { alles, van } = await exporteer(pdf, { prijzen: false, ingesloten });
    assert.deepEqual(gevonden(alles), []);
    assert.deepEqual(van('openaec::cost::estimateItem'), []);
    assert.ok(van('openaec::pdf::item').every((i) => i.price === undefined));
    assert.deepEqual(van('openaec::pdf::itemList')[0].columns.map((c) => c.key), ['pakket']);
    assert.deepEqual(van('openaec::pdf::itemAssignment')[0].overrides, { fields: [{ key: 'pakket', text: 'Alt' }] });
    assert.ok(van('openaec::quantity').some((q) => q.value === 2), 'quantities stay');
  }
});

test('without prices is what you get when nothing is said', async () => {
  const pdf = await opgeslagen();
  const { tekst } = await bouwIfcx(await PDFDocument.load(pdf), {
    ...exportMetadata,
    annotaties: markeringen(), posten: { lijst: lijst(), regelsVoor: (l, a) => buildEstimate(l, a, {}).lines },
  });
  assert.deepEqual(gevonden(tekst), []);
  assert.deepEqual(leesIfcxOpdracht({ path: '/tmp/a.ifcx' }).opties.prijzen, undefined);
  assert.equal(leesIfcxOpdracht({ path: '/tmp/a.ifcx', includePrices: true }).opties.prijzen, true);
  assert.equal(leesIfcxOpdracht({ path: '/tmp/a.ifcx', includePrices: false }).opties.prijzen, undefined);
  assert.match(leesIfcxOpdracht({ path: '/tmp/a.ifcx', includePrices: 1 }).error, /includePrices/);
});

test('when does a document have prices', async () => {
  const kaal = normalizeList({ items: [{ id: 'a', code: 'A' }] });
  assert.equal(lijstHeeftPrijzen(null), false);
  assert.equal(lijstHeeftPrijzen(kaal), false);
  assert.equal(lijstHeeftPrijzen(lijst()), true);
  assert.equal(lijstHeeftPrijzen(normalizeList({ columns: [{ key: 'k', name: 'K', confidential: true }] })), true);
  assert.equal(documentHeeftPrijzen(kaal, markeringen().slice(1)), true, 'a placed schedule with a price column');
  assert.equal(documentHeeftPrijzen(kaal, []), false);
  assert.equal(pdfHeeftPrijzen(await PDFDocument.load(await opgeslagen())), true);
  assert.equal(pdfHeeftPrijzen(await PDFDocument.load(await leegBlad())), false);
});
