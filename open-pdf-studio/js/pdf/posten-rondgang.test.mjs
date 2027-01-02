// The item list through the real saver and loader (issues 1401/1589): the
// catalog stream and the private keys, unchanged markups, incremental save,
// and "save copy without prices" checked on the bytes of the result.

import assert from 'node:assert/strict';
import test from 'node:test';
import zlib from 'node:zlib';
import fs from 'node:fs';
import { PDFDocument, PDFName, PDFString, PDFHexString, PDFStream, PDFRawStream, decodePDFRawStream } from 'pdf-lib';
import { leegBlad, opslaan, laad, woordenboeken } from './rondgang.testhulp.mjs';

const { readItemList } = await import('./saver/posten-catalog.js');
const { copyWithoutPrices } = await import('../posten/zonder-prijzen.js');
const { normalizeList } = await import('../posten/model.js');
const { DEFAULT_PREFERENCES } = await import('../core/constants.js');
const { state } = await import('../core/state.js');

const basis = {
  page: 1, rotation: 0, color: '#ff0000', strokeColor: '#ff0000', fillColor: null,
  lineWidth: 2, borderStyle: 'solid', opacity: 1, author: 'User',
};
const oppervlak = (extra = {}) => ({
  ...basis, id: 'v', type: 'measureArea', measureValue: 12, measureUnit: 'm²', measureText: '12.00 m²',
  points: [{ x: 50, y: 50 }, { x: 150, y: 50 }, { x: 150, y: 150 }, { x: 50, y: 150 }], x: 50, y: 50, width: 100, height: 100,
  ...extra,
});
const stip = (extra = {}) => ({ ...basis, id: 'c', type: 'count', x: 200, y: 200, number: 1, markerStyle: 'dot', ...extra });

const lijst = () => normalizeList({
  version: 1, currency: 'EUR',
  columns: [
    { key: 'pkg', name: 'Package', type: 'text' },
    { key: 'cost', name: 'Cost', type: 'number', confidential: true },
    { key: 'margin', name: 'Margin', type: 'formula', formula: 'price - cost' },
    { key: 'gross', name: 'Gross', type: 'formula', formula: 'quantity * 2' },
  ],
  items: [
    { id: 'i1', code: 'WALL-1', description: 'Wall (gipsplaat) ✓', unit: 'm²', quantity: 'area', price: 7777.77,
      fields: { pkg: 'Base', cost: 4444.44 }, later: 'keep' },
    { id: 'i2', code: 'DOOR', unit: 'pcs', price: 55.55, quantity: 'formula', formula: 'count + price - price' },
  ],
});

const naam = (s) => PDFName.of(s);
const tekst = (dict, sleutel) => {
  const v = dict.lookup(naam(sleutel));
  return v instanceof PDFString || v instanceof PDFHexString ? v.decodeText() : undefined;
};
const soort = (w, subtype) => w.find(({ dict }) => dict.get(naam('Subtype'))?.toString() === subtype).dict;

test('a document without items saves as before: no key of the item list', async () => {
  const bron = await leegBlad();
  const uit = await opslaan(bron, [oppervlak(), stip()], { document: {} });
  const leeg = await opslaan(bron, [oppervlak(), stip()], { document: { postenlijst: normalizeList({ items: [] }) } });
  for (const bytes of [uit, leeg]) {
    const lib = await PDFDocument.load(bytes);
    assert.equal(lib.catalog.has(naam('OPS_Items')), false);
    for (const { dict } of await woordenboeken(bytes)) {
      for (const k of ['OPS_Item', 'OPS_ItemOverrides', 'OPS_ScheduleTable']) assert.equal(dict.has(naam(k)), false, k);
    }
  }
});

test('the list and the item of a markup come back; standard keys do not change', async () => {
  const bron = await leegBlad();
  const zonder = await opslaan(bron, [oppervlak(), stip()], {});
  const met = await opslaan(bron, [
    oppervlak({ itemId: 'i1', itemOverrides: { price: 8888.88, fields: { pkg: 'Alt (1)' } } }), stip({ itemId: 'i2' }),
  ], { document: { postenlijst: lijst() } });

  const gelezen = readItemList(await PDFDocument.load(met));
  assert.deepEqual(gelezen.items.map((i) => [i.code, i.price]), [['WALL-1', 7777.77], ['DOOR', 55.55]]);
  assert.equal(gelezen.items[0].description, 'Wall (gipsplaat) ✓');
  assert.equal(gelezen.items[0].later, 'keep');

  const a = await woordenboeken(zonder), b = await woordenboeken(met);
  for (let i = 0; i < a.length; i++) {
    for (const k of ['Subtype', 'Rect', 'Vertices', 'Contents', 'C', 'IC']) {
      assert.equal(b[i].dict.get(naam(k))?.toString(), a[i].dict.get(naam(k))?.toString(), k);
    }
  }
  const modellen = await laad(met);
  const v = modellen.find((m) => m.type === 'measureArea');
  assert.equal(v.itemId, 'i1');
  assert.deepEqual(v.itemOverrides, { price: 8888.88, fields: { pkg: 'Alt (1)' } });
  assert.equal(modellen.find((m) => m.type === 'count').itemId, 'i2');
  const oud = (await laad(zonder)).find((m) => m.type === 'measureArea');
  assert.equal('itemId' in oud, false);
});

test('a changed item or override is a change; everything else of the markup stays', async () => {
  const eerste = await opslaan(await leegBlad(), [oppervlak({ itemId: 'i1' }), stip()], { document: { postenlijst: lijst() } });
  const voor = soort(await woordenboeken(eerste), '/Polygon');
  const modellen = await laad(eerste);

  const ongewijzigd = soort(await woordenboeken(await opslaan(eerste, modellen, { document: { postenlijst: lijst() } })), '/Polygon');
  assert.equal(ongewijzigd.toString(), voor.toString(), 'byte for byte');

  const v = modellen.find((m) => m.type === 'measureArea');
  v.itemId = 'i2';
  v.itemOverrides = { price: 1 };
  const anders = soort(await woordenboeken(await opslaan(eerste, modellen, { document: { postenlijst: lijst() } })), '/Polygon');
  assert.equal(tekst(anders, 'OPS_Item'), 'i2');
  assert.deepEqual(JSON.parse(tekst(anders, 'OPS_ItemOverrides')), { price: 1 });
  const verschil = new Set([...anders.keys(), ...voor.keys()].map((k) => k.decodeText())
    .filter((k) => anders.get(naam(k))?.toString() !== voor.get(naam(k))?.toString()));
  verschil.delete('M');
  verschil.delete('AP');
  assert.deepEqual([...verschil].sort(), ['OPS_Item', 'OPS_ItemOverrides']);

  delete v.itemId;
  delete v.itemOverrides;
  const weg = soort(await woordenboeken(await opslaan(eerste, modellen, { document: { postenlijst: lijst() } })), '/Polygon');
  assert.equal(weg.has(naam('OPS_Item')), false);
  assert.equal(weg.has(naam('OPS_ItemOverrides')), false);
});

test('a list that was not read stays in the file; an emptied list leaves it', async () => {
  const eerste = await opslaan(await leegBlad(), [stip({ itemId: 'i1' })], { document: { postenlijst: lijst() } });
  const ongelezen = await opslaan(eerste, await laad(eerste), {});
  assert.equal(readItemList(await PDFDocument.load(ongelezen)).items.length, 2);
  const leeg = await opslaan(eerste, await laad(eerste), { document: { postenlijst: normalizeList({ items: [] }) } });
  assert.equal((await PDFDocument.load(leeg)).catalog.has(naam('OPS_Items')), false);
});

test('a list of a newer version goes back exactly as it was read', async () => {
  const nieuw = normalizeList({ version: 9, items: [{ id: 'x', code: 'A', price: 1 }], extra: [1] });
  const uit = await opslaan(await leegBlad(), [stip()], { document: { postenlijst: nieuw } });
  const terug = readItemList(await PDFDocument.load(uit));
  assert.equal(terug.newerText, nieuw.newerText);
});

test('incremental save: a changed price is appended behind the old bytes', async () => {
  const eerste = await opslaan(await leegBlad(), [stip({ itemId: 'i1' })], { document: { postenlijst: lijst() } });
  const voorkeuren = state.preferences;
  state.preferences = { ...DEFAULT_PREFERENCES, incrementalSave: true };
  try {
    const l = lijst();
    l.items[0].price = 12;
    const tweede = await opslaan(eerste, await laad(eerste), { document: { postenlijst: l } });
    assert.equal(state.documents[0].laatsteOpslagWijze.wijze, 'incrementeel', JSON.stringify(state.documents[0].laatsteOpslagWijze));
    assert.deepEqual(tweede.subarray(0, eerste.length), eerste);
    assert.equal(readItemList(await PDFDocument.load(tweede)).items[0].price, 12);
    // Unchanged list: the stream is not appended again.
    const derde = await opslaan(tweede, await laad(tweede), { document: { postenlijst: l } });
    const erbij = new TextDecoder('latin1').decode(derde.subarray(tweede.length));
    assert.equal(erbij.includes('/FlateDecode'), false);
  } finally {
    state.preferences = voorkeuren;
  }
});

const tabel = () => ({
  ...basis, id: 't', type: 'scheduleTable', x: 50, y: 400, width: 500, height: 80, title: 'Estimate', scheduleId: 's1',
  columns: ['Code', 'Price (EUR)', 'Amount (EUR)', 'Cost', 'Margin'],
  columnKeys: ['itemCode', 'itemPrice', 'itemAmount', 'col_cost', 'col_margin'],
  rows: [
    { cells: ['WALL-1', '7777.77', '23333.31', '4444.44', '3333.33'] },
    { total: true, grand: true, cells: ['Grand total', '', '23333.31', '', ''] },
  ],
});

const apVan = (dict) => {
  const ap = dict.lookup(naam('AP'));
  const stream = ap?.lookup(naam('N'));
  return stream ? new TextDecoder('latin1').decode(decodePDFRawStream(stream).decode()) : null;
};

test('a placed table is drawn in its appearance and comes back, also without item columns', async () => {
  const plain = {
    ...tabel(), id: 'p', columns: ['Type', 'Area (m\u00b2)', 'Cost (\u20ac)'], columnKeys: ['type', 'area', 'label'],
    rows: [{ group: true, cells: ['Rooms (1)'] }, { cells: ['Area', '12.00', 'a very long text that does not fit in its column at all'] }],
  };
  const uit = await opslaan(await leegBlad(), [plain], {});
  const dict = soort(await woordenboeken(uit), '/Square');
  const ap = apVan(dict);
  assert.match(ap, /\(Type\) Tj/);
  assert.match(ap, /Area \\\(m\\262\\\)|Area \(m\\262\)|m\\262/, 'superscript two in WinAnsi');
  assert.match(ap, /\\200/, 'euro sign in WinAnsi');
  assert.match(ap, /a very long text[^)]*\\205\) Tj/, 'clipped with an ellipsis');
  const rect = dict.lookup(naam('Rect')).asArray().map((v) => v.asNumber());
  assert.deepEqual([rect[2] - rect[0], rect[3] - rect[1]], [500, 22 + 2 * 18], 'the size the screen draws');
  const back = (await laad(uit)).find((m) => m.type === 'scheduleTable');
  assert.deepEqual(back.rows, plain.rows);
  // Saved again unchanged: the same dictionary.
  const again = soort(await woordenboeken(await opslaan(uit, await laad(uit), {})), '/Square');
  assert.equal(again.toString(), dict.toString());
});

test('a table stored without an appearance gets one; one without rows stays as it was', async () => {
  const first = await opslaan(await leegBlad(), [tabel()], {});
  const lib = await PDFDocument.load(first);
  soort(await woordenboeken(first), '/Square');
  const annot = lib.context.lookup(lib.getPage(0).node.Annots().get(0));
  annot.delete(naam('AP'));
  const older = await lib.save();
  const resaved = await opslaan(older, await laad(older), {});
  assert.ok(apVan(soort(await woordenboeken(resaved), '/Square')));
  const empty = await opslaan(await leegBlad(), [{ ...basis, id: 'e', type: 'scheduleTable', x: 10, y: 10, width: 300, height: 40, scheduleData: [] }], {});
  assert.equal(soort(await woordenboeken(empty), '/Square').has(naam('AP')), false);
});

test('a placed table with item columns keeps its rows', async () => {
  const uit = await opslaan(await leegBlad(), [tabel()], { document: { postenlijst: lijst() } });
  const t = (await laad(uit)).find((m) => m.type === 'scheduleTable');
  assert.deepEqual(t.rows[0].cells, tabel().rows[0].cells);
  assert.equal(t.title, 'Estimate');
  assert.equal(t.scheduleId, 's1');
});

// Every piece of text in a file: all streams decompressed, all strings decoded.
async function alleTekst(bytes) {
  // Byte for byte: TextDecoder('latin1') is windows-1252 in most Node versions,
  // which breaks the compressed streams and makes this search blind.
  const delen = [Buffer.from(bytes).toString('latin1')];
  const raw = delen[0];
  for (const m of raw.matchAll(/stream\r?\n([\s\S]*?)endstream/g)) {
    try { delen.push(zlib.inflateSync(Buffer.from(m[1], 'latin1')).toString('latin1')); } catch { /* not deflated */ }
  }
  const lib = await PDFDocument.load(bytes);
  for (const [, obj] of lib.context.enumerateIndirectObjects()) {
    delen.push(String(obj instanceof PDFStream ? obj.dict : obj));
    if (obj instanceof PDFRawStream) {
      try { delen.push(new TextDecoder('utf-8').decode(decodePDFRawStream(obj).decode())); } catch { /* image */ }
    }
  }
  let alles = delen.join('\n');
  // Hex strings (UTF-16BE with BOM) hold text too.
  for (const m of alles.matchAll(/<FEFF([0-9A-F]+)>/gi)) {
    let s = '';
    for (let i = 0; i + 3 < m[1].length; i += 4) s += String.fromCharCode(parseInt(m[1].slice(i, i + 4), 16));
    alles += `\n${s}`;
  }
  return alles;
}
const GEHEIM = ['7777.77', '8888.88', '55.55', '23333.31', '4444.44', '3333.33', 'Margin', 'Cost', '666.66'];
// Other ways of writing the same number must not appear either.
const OOK_NIET = ['7,777.77', '7.777,77', '7777,77'];

test('copy without prices: no price, confidential value, override or old state is left', async () => {
  // Three saves in a row, incrementally, so older states are in the bytes.
  const voorkeuren = state.preferences;
  state.preferences = { ...DEFAULT_PREFERENCES, incrementalSave: true };
  let bron;
  try {
    const oud = lijst();
    oud.items[0].price = 666.66;
    bron = await opslaan(await leegBlad(), [oppervlak({ itemId: 'i1' })], { document: { postenlijst: oud } });
    const modellen = await laad(bron);
    modellen[0].itemOverrides = { price: 8888.88, fields: { cost: 4444.44, pkg: 'Alt' } };
    bron = await opslaan(bron, [...modellen, stip({ itemId: 'i2' }), tabel()], { document: { postenlijst: lijst() } });
  } finally {
    state.preferences = voorkeuren;
  }
  const voor = await alleTekst(bron);
  assert.ok(apVan(soort(await woordenboeken(bron), '/Square')).includes('(7777.77) Tj'), 'the drawn table shows the price');
  for (const s of GEHEIM) assert.ok(voor.includes(s), `the search finds ${s} in the original`);
  const origineel = bron.slice();

  const r = await copyWithoutPrices(bron);
  assert.equal(r.ok, true);
  assert.deepEqual(bron, origineel, 'the original is untouched');
  const na = await alleTekst(r.bytes);
  for (const s of [...GEHEIM, ...OOK_NIET]) assert.equal(na.includes(s), false, `${s} left behind`);
  assert.equal(new TextDecoder('latin1').decode(r.bytes).match(/startxref/g).length, 1, 'one revision');

  const list = readItemList(await PDFDocument.load(r.bytes));
  assert.deepEqual(list.items.map((i) => [i.code, i.price]), [['WALL-1', null], ['DOOR', null]]);
  assert.deepEqual(list.columns.map((c) => c.key), ['pkg', 'gross']);
  assert.equal(list.items[1].formula, '', 'a formula that reads the price goes');
  const modellen = await laad(r.bytes);
  assert.deepEqual(modellen.find((m) => m.type === 'measureArea').itemOverrides, { fields: { pkg: 'Alt' } });
  const t = modellen.find((m) => m.type === 'scheduleTable');
  assert.deepEqual(t.columns, ['Code']);
  const drawn = apVan(soort(await woordenboeken(r.bytes), '/Square'));
  assert.ok(drawn.includes('(Code) Tj') && drawn.includes('(WALL-1) Tj'), 'redrawn without the price columns');
  assert.equal(drawn.includes('Amount'), false);
  assert.deepEqual(t.rows.map((row) => row.cells), [['WALL-1'], ['Grand total']]);
});

test('copy without prices refuses a list it cannot read', async () => {
  const uit = await opslaan(await leegBlad(), [stip()], { document: { postenlijst: normalizeList({ version: 2, items: [] }) } });
  assert.equal((await copyWithoutPrices(uit)).error, 'newer-version');
});

const { flattenBytes } = await import('./flatten-bytes.js');

test('a flattened table stays on the page as text', async () => {
  const saved = await opslaan(await leegBlad(), [tabel()], {});
  const flat = await flattenBytes(saved);
  const bytes = flat.bytes || flat;
  assert.ok((await alleTekst(bytes)).includes('(WALL-1) Tj'));
  if (process.env.OPDS_TABLE_OUT) fs.writeFileSync(`${process.env.OPDS_TABLE_OUT}/table-flat.pdf`, bytes);
});

test('on a page with /Rotate 90 the table comes back where it was, upright', async () => {
  const table = tabel();
  const saved = await opslaan(await leegBlad({ rotatie: 90 }), [table], {});
  const back = (await laad(saved)).find((m) => m.type === 'scheduleTable');
  assert.deepEqual([back.x, back.y, back.width, back.height].map(Math.round), [table.x, table.y, table.width, 22 + 2 * 18]);
  const dict = soort(await woordenboeken(saved), '/Square');
  const rect = dict.lookup(naam('Rect')).asArray().map((v) => v.asNumber());
  assert.deepEqual([rect[2] - rect[0], rect[3] - rect[1]], [58, 500], 'the page frame is turned');
  assert.ok(apVan(dict).startsWith('q 0 1 1 0 '), 'drawn upright in the view');
  if (process.env.OPDS_TABLE_OUT) fs.writeFileSync(`${process.env.OPDS_TABLE_OUT}/table-rot.pdf`, saved);
});

const { setTableAppearance } = await import('./saver/staat-tabel-ap.js');

test('a character outside WinAnsi takes the fallback font, or a question mark without one', async () => {
  const table = { x: 0, y: 0, width: 200, columns: ['\u03a9 m\u00b2'], rows: [] };
  const draw = async (cjk) => {
    const doc = await PDFDocument.create();
    const dict = doc.context.obj({});
    await setTableAppearance(doc, dict, table, { rect: [0, 0, 200, 22], cjk });
    const form = dict.lookup(naam('AP')).lookup(naam('N'));
    return {
      content: new TextDecoder('latin1').decode(decodePDFRawStream(form).decode()),
      fonts: form.dict.lookup(naam('Resources')).lookup(naam('Font')).keys().map((k) => k.decodeText()).sort(),
    };
  };
  const doc = await PDFDocument.create();
  const font = { ref: doc.context.register(doc.context.obj({})), widthOfTextAtSize: () => 6, encodeText: () => PDFHexString.of('0001') };
  const withFont = await draw({ runs: async () => [{ naam: 'OPSCjk', font }] });
  assert.ok(withFont.content.includes('/OPSCjk 10 Tf <0001> Tj'));
  assert.deepEqual(withFont.fonts, ['HeBo', 'Helv', 'OPSCjk']);
  const without = await draw(null);
  assert.ok(without.content.includes('(? m\\262) Tj'), without.content);
});

test('an image cell is embedded; a format that cannot be embedded gets a placeholder', async () => {
  const png = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhWpkIwAAAABJRU5ErkJggg==';
  const table = {
    ...basis, id: 'img', type: 'scheduleTable', x: 20, y: 20, width: 200, height: 62,
    columns: ['Preview', 'Other'], columnKeys: ['thumbnail', 'type'],
    rows: [{ cells: [png, 'data:image/svg+xml;base64,PHN2Zy8+'] }],
  };
  const dict = soort(await woordenboeken(await opslaan(await leegBlad(), [table], {})), '/Square');
  const form = dict.lookup(naam('AP')).lookup(naam('N'));
  assert.equal(form.dict.lookup(naam('Resources')).lookup(naam('XObject')).keys().length, 1);
  assert.match(apVan(dict), /\/Im1 Do/);
  assert.equal(apVan(dict).includes('svg'), false);
});

test('linked quantities persist, but price-free copies and invalid definitions keep only the snapshot (#1746)', async () => {
  const linkedQuantities = {
    categories: ['area'], fields: ['type', 'area'], filters: [{ field: 'itemPrice', op: '>', value: '7913' }],
    sort: [], itemize: true, grandTotals: true, format: {},
    appearance: { gridlines: true, outline: false, stripe: false, showTitle: true, showHeaders: true },
  };
  const table = { ...tabel(), columns: ['Type', 'Area'], columnKeys: ['type', 'area'],
    rows: [{ cells: ['Area', '12'] }], linkedQuantities };
  const bytes = await opslaan(await leegBlad(), [table], {});
  const readTable = async data => (await laad(data)).find(a => a.type === 'scheduleTable');
  assert.deepEqual((await readTable(bytes)).linkedQuantities, linkedQuantities);
  const copy = await copyWithoutPrices(bytes);
  assert.ok(copy.ok);
  const frozen = await readTable(copy.bytes);
  assert.deepEqual(frozen.rows, table.rows);
  assert.equal(frozen.linkedQuantities, undefined);
  assert.doesNotMatch(tekst(soort(await woordenboeken(copy.bytes), '/Square'), 'OPS_ScheduleTable'), /7913/);
  const bad = await opslaan(await leegBlad(), [{ ...table, linkedQuantities: { fields: 'bad' } }], {});
  const snapshot = await readTable(bad);
  assert.equal(snapshot.linkedQuantities, undefined);
  assert.deepEqual(snapshot.rows, table.rows);
});
