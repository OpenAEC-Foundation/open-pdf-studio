// Batch links (#1324): lines from PDF.js text items, whole-word matching,
// search areas, sheet number detection, destinations and the step into app
// space for rotated pages and /UserUnit.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { PDFDocument, PDFName, PDFHexString } from 'pdf-lib';

import {
  regelsUitItems, vakVanBereik, woordenUitRegels, kiesBladnummer, bestemmingenUitBladnummers,
  normaliseerTermen, paginasUitBereik, termenPatroon, zoekOpPagina, inGebieden, normaliseerGebied,
  vakNaarApp, overlaptVeel, isBatchLink, termSleutel, BATCH_SLEUTEL,
} from './batch-links-model.js';
import { buildLinkDict } from '../pdf/saver/link-opslaan.js';
import { leesEigenLink } from '../pdf/loader/link-laden.js';
import { nieuweLinkVelden } from '../annotations/link/link-model.js';

// A text item as PDF.js gives it: horizontal text at (x, y), size s, with
// an advance of 0.6 s per character.
const item = (str, x, y, s = 10, extra = {}) => ({
  str, transform: [s, 0, 0, s, x, y], width: str.length * 0.6 * s, height: s, ...extra,
});
// The same, running upwards (text turned 90 degrees counter-clockwise).
const omhoog = (str, x, y, s = 10) => ({
  str, transform: [0, s, -s, 0, x, y], width: str.length * 0.6 * s, height: s,
});

test('items on one baseline join into a line; a wide gap becomes a space', () => {
  const regels = regelsUitItems([
    item('SEE', 100, 500), item('A-', 124, 500), item('101', 136, 500), // "SEE" ends at 118: gap 6 -> space
    item('NEXT', 100, 400, 10, { hasEOL: true }),
    item('LINE', 100, 380),
  ]);
  assert.deepEqual(regels.map((r) => r.text), ['SEE A-101', 'NEXT', 'LINE']);
  // The joining space has no geometry; the characters do.
  assert.equal(regels[0].tekens[3], null);
  assert.equal(regels[0].tekens.length, regels[0].text.length);
});

test('one item per glyph still gives the word, with a box around exactly those glyphs', () => {
  const glyphs = [...'A-101'].map((c, i) => item(c, 200 + i * 6, 300));
  const [regel] = regelsUitItems(glyphs);
  assert.equal(regel.text, 'A-101');
  const vak = vakVanBereik(regel, 0, 5);
  assert.ok(Math.abs(vak.left - 200) < 1e-9 && Math.abs(vak.right - 230) < 1e-9, JSON.stringify(vak));
  assert.ok(vak.bottom < 300 && vak.top > 307 && vak.top < 310);
});

test('whole words only, not case-sensitive, longest term first', () => {
  const termen = [{ term: 'A-101', page: 2 }, { term: 'A-1', page: 3 }, { term: 'detail 5', page: 4 }];
  const regels = regelsUitItems([
    item('see a-101, A-1010, XA-101 and (A-1).', 50, 700),
    item('DETAIL   5 here', 50, 650),
  ]);
  const { treffers } = zoekOpPagina(regels, termen, { page: 1 });
  assert.deepEqual(treffers.map((t) => [t.term, t.target]), [['A-101', 2], ['A-1', 3], ['detail 5', 4]]);
  // The box of "a-101" starts after "see " (4 characters of 6 points).
  assert.ok(Math.abs(treffers[0].vak.left - (50 + 4 * 6)) < 1e-9);
  assert.equal(termenPatroon([]), null);
  assert.equal(termSleutel('  Detail\t5 '), 'detail 5');
});

test('a page does not link to itself unless asked', () => {
  const termen = [{ term: 'S-01', page: 1 }, { term: 'S-02', page: 2 }];
  const regels = regelsUitItems([item('S-01', 10, 10), item('S-02', 10, 30)]);
  const zonder = zoekOpPagina(regels, termen, { page: 1 });
  assert.deepEqual(zonder.treffers.map((t) => t.term), ['S-02']);
  assert.equal(zonder.zelf, 1);
  const met = zoekOpPagina(regels, termen, { page: 1, zelfOverslaan: false });
  assert.deepEqual(met.treffers.map((t) => t.term), ['S-01', 'S-02']);
});

test('search areas: only hits whose middle lies in one of the areas count', () => {
  const termen = [{ term: 'S-02', page: 2 }];
  const regels = regelsUitItems([item('S-02', 50, 700), item('S-02', 500, 40)]);
  const tabel = { left: 30, bottom: 680, right: 200, top: 720 };
  const hoek = { left: 480, top: 20, right: 600, bottom: 80 }; // corners in any order
  assert.equal(zoekOpPagina(regels, termen, { page: 1 }).treffers.length, 2);
  assert.deepEqual(zoekOpPagina(regels, termen, { page: 1, gebieden: [tabel] }).treffers.map((t) => t.vak.left), [50]);
  assert.deepEqual(zoekOpPagina(regels, termen, { page: 1, gebieden: [tabel, hoek] }).treffers.length, 2);
  assert.equal(normaliseerGebied({ left: 5, bottom: 5, right: 5.5, top: 50 }), null, 'too thin');
  assert.equal(inGebieden({ left: 0, bottom: 0, right: 2, top: 2 }, []), true, 'no areas: whole page');
});

test('the sheet number of an area: the largest text with a digit, without punctuation', () => {
  const regels = regelsUitItems([
    item('SHEET NO.', 700, 80, 6),
    item('A-102.', 700, 50, 18),
    item('SCALE 1:100', 700, 30, 6),
    item('PLAN', 100, 500, 30), // outside the area
  ]);
  const gebied = { left: 690, bottom: 20, right: 900, top: 100 };
  const woorden = woordenUitRegels(regels, [gebied]);
  assert.ok(!woorden.some((w) => w.text === 'PLAN'));
  assert.equal(kiesBladnummer(woorden), 'A-102');
  assert.equal(kiesBladnummer([{ text: 'GROUND', grootte: 8 }, { text: 'FLOOR', grootte: 12 }]), 'FLOOR');
  assert.equal(kiesBladnummer([]), null);
});

test('destinations from detected numbers: one row per page, a repeated number is reported', () => {
  const uit = bestemmingenUitBladnummers([
    { page: 1, term: 'A-100' }, { page: 2, term: 'A-101' }, { page: 3, term: null }, { page: 4, term: 'a-101' },
  ]);
  assert.deepEqual(uit.rijen, [{ term: 'A-100', page: 1 }, { term: 'A-101', page: 2 }]);
  assert.deepEqual(uit.dubbel, ['a-101']);
});

test('the manual table: empty rows vanish, bad rows are counted, the first page of a term wins', () => {
  const uit = normaliseerTermen([
    { term: ' A-1 ', page: 2 }, { term: '', page: '' }, { term: 'A-2', page: 9 }, { term: 'X', page: 'x' },
    { term: 'a-1', page: 3 }, { term: 'A-1', page: 2 },
  ], 5);
  assert.deepEqual(uit.termen, [{ term: 'A-1', page: 2 }]);
  assert.equal(uit.ongeldig, 2);
  assert.deepEqual(uit.dubbel, ['a-1']);
});

test('page ranges', () => {
  assert.deepEqual(paginasUitBereik('', 3), [1, 2, 3]);
  assert.deepEqual(paginasUitBereik('all', 2), [1, 2]);
  assert.deepEqual(paginasUitBereik('3, 1-2; 2', 5), [1, 2, 3]);
  assert.deepEqual(paginasUitBereik('4-9', 5), [4, 5]);
  assert.equal(paginasUitBereik('7', 5), null);
  assert.equal(paginasUitBereik('a-b', 5), null);
});

// A PDF.js-like viewport at scale 1 for a page of w x h points with /Rotate r
// and /UserUnit u, as paginaViewport makes it: app space counts page units.
function viewport(w, h, r) {
  return (x, y) => {
    switch (r) {
      case 90: return [y, x];
      case 180: return [w - x, y];
      case 270: return [h - y, w - x];
      default: return [x, h - y];
    }
  };
}

test('into app space: rotated pages keep the box around the word', () => {
  const vak = { left: 100, bottom: 50, right: 130, top: 60 };
  assert.deepEqual(vakNaarApp(vak, viewport(600, 400, 0), 0), { x: 100, y: 340, width: 30, height: 10 });
  assert.deepEqual(vakNaarApp(vak, viewport(600, 400, 90), 0), { x: 50, y: 100, width: 10, height: 30 });
  assert.deepEqual(vakNaarApp(vak, viewport(600, 400, 270), 0), { x: 340, y: 470, width: 10, height: 30 });
  assert.equal(vakNaarApp(vak, () => [NaN, 0]), null);
});

test('vertical text on a page: its box runs upwards in PDF space', () => {
  const [regel] = regelsUitItems([omhoog('B-201', 300, 100)]);
  assert.equal(regel.text, 'B-201');
  const vak = vakVanBereik(regel, 0, 5);
  assert.ok(vak.bottom >= 99.99 && Math.abs(vak.top - 130) < 1e-9, JSON.stringify(vak));
  assert.ok(vak.right <= 302.01 && vak.left < 300, JSON.stringify(vak));
});

test('overlap with an existing link, and the batch marker', () => {
  assert.equal(overlaptVeel({ x: 0, y: 0, width: 10, height: 10 }, { x: 2, y: 1, width: 10, height: 10 }), true);
  assert.equal(overlaptVeel({ x: 0, y: 0, width: 10, height: 10 }, { x: 8, y: 0, width: 10, height: 10 }), false);
  assert.equal(isBatchLink({ type: 'link', [BATCH_SLEUTEL]: 'run-1' }), true);
  assert.equal(isBatchLink({ type: 'link' }), false);
  assert.equal(isBatchLink({ type: 'box', [BATCH_SLEUTEL]: 'run-1' }), false);
});

test('the batch run survives saving and loading as /OPS_BatchLink', async () => {
  const doc = await PDFDocument.create();
  doc.addPage([400, 500]);
  doc.addPage([400, 500]);
  const ann = {
    ...nieuweLinkVelden({ page: 1, vak: { x: 10, y: 20, width: 40, height: 12 }, doel: { kind: 'page', page: 2, fit: 'fit' } }),
    [BATCH_SLEUTEL]: 'run-abc',
  };
  const dict = buildLinkDict(doc.context, ann, { map: (x, y) => ({ x, y: 500 - y }), paginas: doc.getPages(), flags: 4 });
  assert.ok(dict.get(PDFName.of('OPS_BatchLink')) instanceof PDFHexString);
  const terug = leesEigenLink(doc.context, dict, doc);
  assert.equal(terug.batch, 'run-abc');
  assert.deepEqual(terug.doel, { kind: 'page', page: 2, fit: 'fit' });
  const gewoon = buildLinkDict(doc.context, { ...ann, [BATCH_SLEUTEL]: undefined }, {
    map: (x, y) => ({ x, y: 500 - y }), paginas: doc.getPages(), flags: 4,
  });
  assert.equal(gewoon.get(PDFName.of('OPS_BatchLink')), undefined);
  assert.equal(leesEigenLink(doc.context, gewoon, doc).batch, null);
});

test('the loaded link keeps its run (annotation-converter.js)', () => {
  const bron = readFileSync(new URL('../pdf/loader/annotation-converter.js', import.meta.url), 'utf8');
  assert.match(bron, /link\.batch \? \{ batchLink: link\.batch \}/);
});

test('every locale has the batch link strings with the English placeholders', () => {
  const map = fileURLToPath(new URL('../i18n/locales/', import.meta.url));
  const json = (taal, ns) => JSON.parse(readFileSync(`${map}${taal}/${ns}.json`, 'utf8'));
  const plaats = (s) => [...String(s).matchAll(/\{\{(\w+)\}\}/g)].map((m) => m[1]).sort();
  const en = json('en', 'dialogs').batchLinks;
  const enRibbon = json('en', 'ribbon').comment;
  for (const taal of readdirSync(map)) {
    const d = json(taal, 'dialogs').batchLinks;
    for (const k of Object.keys(en)) {
      assert.ok(typeof d?.[k] === 'string' && d[k].trim(), `${taal}: batchLinks.${k}`);
      assert.deepEqual(plaats(d[k]), plaats(en[k]), `${taal}: batchLinks.${k} placeholders`);
    }
    const r = json(taal, 'ribbon').comment;
    for (const k of ['linkMore', 'batchLinks', 'batchLinksTitle']) assert.ok(r[k]?.trim(), `${taal}: comment.${k}`);
  }
  // Every key the dialog uses exists in English.
  const dialoog = readFileSync(new URL('../solid/components/dialogs/BatchLinksDialog.jsx', import.meta.url), 'utf8');
  for (const m of dialoog.matchAll(/\btx\('(\w+)'/g)) assert.ok(en[m[1]], `missing batchLinks.${m[1]}`);
  assert.ok(enRibbon.batchLinks);
});
