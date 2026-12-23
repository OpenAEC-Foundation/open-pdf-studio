// The shared OpenAEC IFCX schema (#1606): the names the writer uses are the
// ones in parts/open-pdf-studio.ifcx, and a file with every kind of markup in
// it matches those definitions. Set IFCX_PROEF to a path to keep that file.

import assert from 'node:assert/strict';
import test from 'node:test';
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { PDFDocument, StandardFonts } from 'pdf-lib';

import { bouwIfcx, valideerIfcx } from './ifcx-document.js';
import { maakPng } from './ifcx-afbeelding.js';
import {
  SCHEMAS, SHARED_SCHEMAS, NOT_IN_RELEASE, SCHEMA_VERSION, SCHEMA_URI,
} from './ifcx-schema.js';
import { buildEstimate } from '../posten/begroting.js';
import { normalizeList } from '../posten/model.js';

const lees = (rel) => readFileSync(new URL(rel, import.meta.url), 'utf8');
const deel = (rel) => JSON.parse(lees(rel)).schemas;

test('the definitions are those of the copies of the schema repository', () => {
  assert.deepEqual(SCHEMAS, deel('./ifcx-schema/open-pdf-studio.ifcx'));
  assert.deepEqual(SHARED_SCHEMAS, deel('./ifcx-schema/shared.ifcx'));
  for (const naam of Object.keys(SCHEMAS)) assert.match(naam, /^openaec::pdf::[a-z][A-Za-z]*$/);
  for (const naam of NOT_IN_RELEASE) assert.ok(SHARED_SCHEMAS[naam], naam);
  assert.match(SCHEMA_VERSION, /^v\d{4}\.\d{1,2}\.\d+$/, 'a fixed release');
  assert.equal(SCHEMA_URI, 'https://github.com/OpenAEC-Foundation/ifcx-schema/releases/download/' + SCHEMA_VERSION + '/openaec.ifcx');
});

test('SI: a number with a quantityKind is in SI, a number in another unit names it', () => {
  const loop = (d, naam, pad) => {
    if (d.quantityKind) assert.doesNotMatch(naam, /(Pt|Mm|Deg|Px)$/, pad);
    if (d.arrayRestrictions) loop(d.arrayRestrictions.value, naam, pad);
    for (const [k, v] of Object.entries(d.objectRestrictions?.values || {})) loop(v, k, `${pad}.${k}`);
  };
  for (const [naam, { value }] of Object.entries(SCHEMAS)) loop(value, naam, naam);
});

test('every concept and field is described in docs/ifcx-export.md', () => {
  const doc = lees('../../../docs/ifcx-export.md');
  const velden = (d) => [
    ...Object.entries(d.objectRestrictions?.values || {}).flatMap(([k, v]) => [k, ...velden(v)]),
    ...(d.arrayRestrictions ? velden(d.arrayRestrictions.value) : []),
  ];
  for (const [naam, { value }] of Object.entries(SCHEMAS)) {
    assert.ok(doc.includes(naam), naam);
    // counts, truncated and skipped are described as a whole in the table.
    if (naam !== 'openaec::pdf::sheet') for (const veld of velden(value)) assert.ok(doc.includes(veld), `${naam}.${veld}`);
  }
});

const SOORTEN = [
  'draw', 'highlight', 'line', 'arrow', 'arc', 'spline', 'polyline', 'splineArrow', 'circle', 'mask', 'box',
  'polygon', 'cloud', 'cloudPolyline', 'comment', 'fileAttachment', 'count', 'text', 'textbox', 'callout',
  'vectorSnippet', 'image', 'textHighlight', 'textStrikethrough', 'caret', 'textUnderline', 'textSquiggly',
  'stamp', 'signature', 'wall', 'parametricSymbol', 'stavenreeks', 'betonbalk', 'systeemraster',
  'measureDistance', 'measureArea', 'filledArea', 'link', 'redaction', 'measurePerimeter', 'scaleRegion',
  'viewport', 'scaleBar', 'scheduleTable', 'measureAngle',
];
const vierkant = [{ x: 10, y: 10 }, { x: 110, y: 10 }, { x: 110, y: 110 }];

/** One markup of every kind, with everything a user can add to one. */
function markeringen() {
  const uit = SOORTEN.map((type) => ({
    id: `m-${type}`, type, page: 1, author: 'Ann', x: 20, y: 30, width: 40, height: 20,
    createdAt: '2026-12-01T10:00:00.000Z',
  }));
  const zet = (type, velden) => Object.assign(uit.find((a) => a.type === type), velden);
  for (const t of ['draw', 'polyline', 'polygon', 'cloud']) zet(t, { points: vierkant });
  for (const t of ['line', 'arrow', 'wall', 'betonbalk']) zet(t, { startX: 10, startY: 10, endX: 90, endY: 10 });
  zet('wall', { dikteMm: 150, hatchPattern: 'brick', systeemTypeId: 'wand-150' });
  zet('box', { rotation: 30, fillColor: '#ff0000', opacity: 0.5, lineWidth: 2, borderStyle: 'dashed', itemId: 'wandpost', itemOverrides: { price: 12.5, fields: { pakket: 'ruw' } } });
  zet('textbox', { text: 'Note', fontFamily: 'Arial', fontSize: 12, leaders: [{ kneeX: 5, kneeY: 5, tipX: 1, tipY: 1, endStyle: 'arrow' }] });
  zet('callout', { arrowX: 200, arrowY: 200, kneeX: 150, kneeY: 180, text: 'Look here' });
  zet('textHighlight', { rects: [{ x: 10, y: 10, width: 50, height: 10 }, { x: 10, y: 22, width: 30, height: 10 }] });
  zet('comment', {
    text: 'Check this', status: 'accepted', statusBy: 'Bob', statusAt: '2026-12-02T08:00:00.000Z',
    statusHistory: [{ status: 'accepted', by: 'Bob', at: '2026-12-02T08:00:00.000Z', model: 'Review', label: 'Accepted' }],
    replies: [{ id: 'r1', author: 'Bob', text: 'OK', createdAt: '2026-12-02T08:00:00.000Z' }],
  });
  zet('count', { categoryId: 'deur', categoryName: 'Doors', number: 1, markerStyle: 'dot', color: '#e11d48', itemId: 'deurpost' });
  uit.push({ id: 'count-2', type: 'count', page: 1, x: 50, y: 50, categoryId: 'deur', categoryName: 'Doors', number: 2, itemId: 'deurpost' });
  zet('measureDistance', { startX: 10, startY: 10, endX: 110, endY: 10, measureValue: 2540, measureUnit: 'mm', measureText: '2540 mm', measurePrecision: 0, measureScale: 100 / 2540, measureDepth: 3000, itemId: 'wandpost' });
  zet('measurePerimeter', { points: vierkant, measureValue: 8, measureUnit: 'm', measureText: '8 m' });
  zet('measureArea', { points: vierkant, holes: [vierkant], measureValue: 4, measureUnit: 'm²', measureText: '4 m²', measureDepth: 0.2 });
  zet('measureAngle', { point1: { x: 10, y: 0 }, vertex: { x: 0, y: 0 }, point2: { x: 0, y: 10 }, measureValue: 90, measureText: '90.0°' });
  zet('scaleRegion', { scaleString: '1:50', units: 'mm' });
  zet('scaleBar', { pixelsPerUnit: 0.0567, unit: 'mm' });
  zet('stamp', { symbolId: 'nen-1', stampName: 'Extinguisher' });
  zet('parametricSymbol', { symbolId: 'staal-koker', params: { maat: 'K100/5' } });
  return uit;
}

const LIJST = normalizeList({
  format: 'open-pdf-studio/item-list', version: 1, currency: 'EUR',
  columns: [
    { key: 'pakket', name: 'Package', type: 'text' },
    { key: 'markup', name: 'Markup', type: 'formula', formula: 'quantity * price * 1.1', total: true, confidential: true },
  ],
  items: [
    { id: 'wandpost', code: 'W1', description: 'Wall', unit: 'm', quantity: 'length', price: 10, fields: { pakket: 'ruw' }, components: [{ itemId: 'plaat', formula: 'length * 2' }] },
    { id: 'plaat', code: 'P1', description: 'Board', unit: 'm', quantity: 'length', price: null },
    { id: 'deurpost', code: 'D1', description: 'Door', unit: 'st', quantity: 'count', price: 250 },
  ],
});

async function proefPdf() {
  const pdf = await PDFDocument.create();
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const p = pdf.addPage([595, 842]);
  p.drawLine({ start: { x: 10, y: 20 }, end: { x: 110, y: 20 } });
  p.drawRectangle({ x: 50, y: 50, width: 100, height: 40 });
  p.drawText('Plan', { x: 20, y: 800, size: 12, font });
  const png = await maakPng({ breedte: 1, hoogte: 1, bpc: 8, kleurType: 2, rijen: new Uint8Array([1, 2, 3]) });
  p.drawImage(await pdf.embedPng(png), { x: 300, y: 100, width: 40, height: 20 });
  return pdf.save();
}

/** Attributes of a document by name. */
const van = (doc, naam) => doc.data.filter((n) => n.attributes?.[naam]).map((n) => n.attributes[naam]);

async function exporteer(extra = {}) {
  const bytes = await proefPdf();
  const annotaties = markeringen();
  const posten = { lijst: LIJST, regelsVoor: (lijst, anns) => buildEstimate(lijst, anns, { documentUnit: 'mm' }).lines };
  const { tekst } = await bouwIfcx(await PDFDocument.load(bytes), {
    annotaties, posten, bron: 'proef.pdf', tijd: '2026-12-22T12:00:00.000Z', zaad: 'abc', ...extra,
    opties: { prijzen: true, ...extra.opties },
  });
  return { tekst, doc: JSON.parse(tekst), bytes, annotaties };
}

test('a file with every kind of markup matches the definitions', async () => {
  const { tekst, doc, annotaties } = await exporteer();
  if (process.env.IFCX_PROEF) writeFileSync(process.env.IFCX_PROEF, tekst);
  assert.deepEqual(valideerIfcx(doc), []);
  assert.ok(tekst.indexOf('"imports"') < tekst.indexOf('"data"'), 'imports before data');
  assert.deepEqual(doc.imports, [{ uri: SCHEMA_URI }]);
  assert.equal(doc.header.openaecSchema, undefined);
  assert.doesNotMatch(tekst, /opds::/);

  // Every name is defined: ours, shared, or upstream; declared ones are those
  // of the parts file and the names the release does not have yet.
  const gebruikt = new Set(doc.data.flatMap((n) => Object.keys(n.attributes || {})));
  for (const naam of gebruikt) assert.ok(SCHEMAS[naam] || SHARED_SCHEMAS[naam] || /^(bsi::ifc::|usd::)/.test(naam), naam);
  assert.deepEqual(Object.keys(doc.schemas).sort(), [...Object.keys(SCHEMAS), ...NOT_IN_RELEASE].sort());
  for (const naam of [...Object.keys(SCHEMAS), 'openaec::quantity', 'openaec::cost::estimateItem', 'openaec::issue', 'openaec::document', 'openaec::links', 'openaec::label']) {
    assert.ok(gebruikt.has(naam), `${naam} is in the file`);
  }
  assert.equal(van(doc, 'openaec::pdf::annotation').length, annotaties.length);

  const hoeveelheid = (naam) => van(doc, 'openaec::quantity').find((q) => q.name === naam);
  assert.deepEqual([hoeveelheid('length').value, hoeveelheid('length').unit], [2.54, 'm']);
  assert.deepEqual([hoeveelheid('length × depth').value, hoeveelheid('length × depth').unit], [7.62, 'm2']);
  assert.ok(Math.abs(hoeveelheid('angle').value - Math.PI / 2) < 1e-5);
  assert.equal(hoeveelheid('Doors').value, 2);
  const [opmerking] = van(doc, 'openaec::issue').filter((i) => i.type === 'comment');
  assert.equal(opmerking.status, 'accepted');
  assert.equal(opmerking.comments[0].comment, 'OK');
  assert.equal(van(doc, 'openaec::pdf::itemList')[0].columns.length, 2);
  const deur = van(doc, 'openaec::cost::estimateItem').find((e) => e.rate === 250);
  assert.equal(deur.total, 500);
  assert.equal(van(doc, 'openaec::pdf::itemAssignment').find((a) => a.overrides)?.overrides.price, 12.5);
  assert.equal(van(doc, 'openaec::pdf::leaders').length, 2);
});

test('the IFC report: the PDF embedded, the markups as data, no page content', async () => {
  const bytes = await proefPdf();
  const { doc } = await exporteer({ pdfBytes: bytes, opties: { inhoud: false, raster: false, tekst: false, annotaties: true } });
  assert.deepEqual(valideerIfcx(doc), []);
  const wortel = doc.data.find((n) => n.attributes?.['openaec::pdf::document']);
  const bestand = wortel.attributes['openaec::source::embeddedFile'];
  assert.deepEqual(new Uint8Array(Buffer.from(bestand.data, 'base64')), bytes);
  assert.equal(bestand.byteLength, bytes.length);
  assert.equal(bestand.sha256, createHash('sha256').update(bytes).digest('hex'));
  assert.equal(bestand.mediaType, 'application/pdf');
  assert.deepEqual(van(doc, 'openaec::pdf::text'), []);
  assert.deepEqual(van(doc, 'openaec::pdf::style'), []);
  assert.equal(van(doc, 'openaec::pdf::annotation').length, SOORTEN.length + 1);
  assert.equal(van(doc, 'openaec::pdf::sheet')[0].widthPt, 595);
  assert.ok(wortel.attributes['openaec::pdf::document'].classCounts.some((c) => c.class === 'IfcWall'));
});

test('without markups there is no item list and no count group', async () => {
  const { doc } = await exporteer({ opties: { annotaties: false } });
  assert.deepEqual(valideerIfcx(doc), []);
  assert.deepEqual(van(doc, 'openaec::pdf::itemList'), []);
  assert.deepEqual(van(doc, 'openaec::pdf::countGroup'), []);
});

test('the schema version is shown in the export dialog and in About', () => {
  for (const f of ['IfcxExportDialog', 'AboutDialog']) {
    assert.match(lees(`../solid/components/dialogs/${f}.jsx`), /ifcxExport\.schemaVersion', \{ version: SCHEMA_VERSION \}/, f);
  }
});
