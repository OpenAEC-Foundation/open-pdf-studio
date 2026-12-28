// The page scale in the status bar (#1325): what the field shows, which
// presets it offers, which pages a choice applies to, and the texts in every
// language.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  schaalVanPagina, schaalWeergave, statusSchaalOpties, doelPaginas, eenheidVoorPreset,
  besluitStatusSchaal, KEUZE_HUIDIG, KEUZE_WIS, KEUZE_KALIBREER,
} from './pagina-schaal-statusbalk.js';

const HIER = dirname(fileURLToPath(import.meta.url));
const schaal = (r, unit = 'mm', method = 'manual') => ({ scaleRatio: `1:${r}`, unit, method });

test('the page scale goes before the document scale; no scale gives bron null', () => {
  const doc = { pageScales: { 2: schaal(50, 'mm', 'auto-detect') }, measureScale: { scaleRatio: '1:100', unit: 'm', pixelsPerUnit: 2 } };
  assert.deepEqual(schaalVanPagina(doc, 2), { bron: 'page', ratio: '1:50', unit: 'mm', method: 'auto-detect' });
  assert.deepEqual(schaalVanPagina(doc, 1), { bron: 'document', ratio: '1:100', unit: 'm', method: null });
  assert.deepEqual(schaalVanPagina({}, 1), { bron: null, ratio: null, unit: null, method: null });
  assert.deepEqual(schaalVanPagina(null, 1), { bron: null, ratio: null, unit: null, method: null });
  // Calibrated with a reference line: a document scale without a ratio.
  const lijn = schaalVanPagina({ measureScale: { pixelsPerUnit: 3.2, unit: 'cm', method: 'reference' } }, 1);
  assert.equal(lijn.bron, 'document');
  assert.equal(lijn.ratio, null);
  // A broken page entry does not count as a page scale.
  assert.equal(schaalVanPagina({ pageScales: { 1: { scaleRatio: 'x' } } }, 1).bron, null);
});

test('the field shows a metric ratio as is and an imperial one in inch notation', () => {
  assert.equal(schaalWeergave({ ratio: '1:50', unit: 'mm' }), '1:50');
  assert.equal(schaalWeergave({ ratio: '1:48', unit: 'ft' }), `1/4" = 1'-0"`);
  assert.equal(schaalWeergave({ ratio: null }), '');
});

test('the list follows the unit system and always holds the page scale', () => {
  const metrisch = statusSchaalOpties({ bron: null }, { system: 'metric' }).map((o) => o.value);
  assert.ok(metrisch.includes('1:50') && metrisch.includes('1:100'));
  assert.ok(!metrisch.includes('1:48'), 'no imperial presets with metric');
  const imperiaal = statusSchaalOpties({ bron: null }, { system: 'imperial' });
  assert.ok(!imperiaal.some((o) => o.value === '1:100'), 'no metric presets with imperial');
  assert.equal(imperiaal.find((o) => o.value === '1:48').label, `1/4" = 1'-0" (1:48)`);
  const beide = statusSchaalOpties({ bron: null }, { system: 'both' }).map((o) => o.value);
  assert.ok(beide.includes('1:100') && beide.includes('1:96'));
  // A page scale from the other system or no preset at all stays in the list.
  assert.ok(statusSchaalOpties({ bron: 'page', ratio: '1:50', unit: 'mm' }, { system: 'imperial' }).some((o) => o.value === '1:50'));
  const eigen = statusSchaalOpties({ bron: 'page', ratio: '1:75', unit: 'mm' }, { system: 'metric' });
  assert.deepEqual(eigen[0], { value: '1:75', label: '1:75' });
  // The document scale is not added: it shows as the current entry instead.
  assert.ok(!statusSchaalOpties({ bron: 'document', ratio: '1:75' }, { system: 'metric' }).some((o) => o.value === '1:75'));
});

test('a choice applies to the selection only when the current page is one of several selected pages', () => {
  assert.deepEqual(doelPaginas({ pageNum: 3, selectie: new Set([5, 3, 4]), numPages: 9 }), [3, 4, 5]);
  assert.deepEqual(doelPaginas({ pageNum: 2, selectie: new Set([5, 3, 4]), numPages: 9 }), [2]);
  assert.deepEqual(doelPaginas({ pageNum: 3, selectie: [3], numPages: 9 }), [3]);
  assert.deepEqual(doelPaginas({ pageNum: 3, selectie: [], numPages: 9 }), [3]);
  // Pages that no longer exist drop out; a page outside the document gives nothing.
  assert.deepEqual(doelPaginas({ pageNum: 2, selectie: [2, 12], numPages: 9 }), [2]);
  assert.deepEqual(doelPaginas({ pageNum: 12, selectie: [], numPages: 9 }), []);
});

test('an imperial preset measures in feet, a metric one in millimetres; a chosen unit of the same system stays', () => {
  assert.equal(eenheidVoorPreset('1:48', 'mm'), 'ft');
  assert.equal(eenheidVoorPreset('1:48', undefined), 'ft');
  assert.equal(eenheidVoorPreset('1:48', 'in'), 'in');
  assert.equal(eenheidVoorPreset('1:50', 'ft'), 'mm');
  assert.equal(eenheidVoorPreset('1:50', undefined), 'mm');
  assert.equal(eenheidVoorPreset('1:50', 'm'), 'm');
});

test('choosing in the list: set, clear, calibrate, or nothing', () => {
  const schalen = { 2: schaal(100), 4: schaal(50) };
  assert.deepEqual(besluitStatusSchaal({ keuze: KEUZE_KALIBREER, pageNum: 1 }), { actie: 'kalibreer' });
  assert.deepEqual(besluitStatusSchaal({ keuze: KEUZE_HUIDIG, pageNum: 1 }), { actie: 'niets' });
  assert.deepEqual(besluitStatusSchaal({ keuze: '__selection', pageNum: 1 }), { actie: 'niets' });
  assert.deepEqual(besluitStatusSchaal({ keuze: '1:50', pageNum: 1, schalen, numPages: 5 }),
    { actie: 'zet', paginas: [1], ratio: '1:50', unit: 'mm' });
  // The selection, as Enter on a thumbnail.
  assert.deepEqual(besluitStatusSchaal({ keuze: '1:50', pageNum: 2, selectie: [2, 3, 4], schalen, numPages: 5 }),
    { actie: 'zet', paginas: [2, 3, 4], ratio: '1:50', unit: 'mm' });
  // Already set on every page: nothing (no empty undo step).
  assert.deepEqual(besluitStatusSchaal({ keuze: '1:50', pageNum: 4, schalen, numPages: 5 }), { actie: 'niets' });
  // Imperial preset: feet.
  assert.deepEqual(besluitStatusSchaal({ keuze: '1:96', pageNum: 1, schalen, numPages: 5 }),
    { actie: 'zet', paginas: [1], ratio: '1:96', unit: 'ft' });
  // Clear: only the pages that have a scale; none gives nothing.
  assert.deepEqual(besluitStatusSchaal({ keuze: KEUZE_WIS, pageNum: 2, selectie: [1, 2, 3, 4], schalen, numPages: 5 }),
    { actie: 'zet', paginas: [2, 4], ratio: null });
  assert.deepEqual(besluitStatusSchaal({ keuze: KEUZE_WIS, pageNum: 1, schalen, numPages: 5 }), { actie: 'niets' });
  // No document: nothing.
  assert.deepEqual(besluitStatusSchaal({ keuze: '1:50', pageNum: 1, numPages: 0 }), { actie: 'niets' });
});

test('every language has the status bar scale texts with the same placeholders', () => {
  const LOCALES = join(HIER, '../i18n/locales');
  const blok = (taal) => JSON.parse(readFileSync(join(LOCALES, taal, 'statusbar.json'), 'utf8')).pageScale || {};
  const plaatshouders = (tekst) => [...String(tekst).matchAll(/\{\{(\w+)\}\}/g)].map((m) => m[1]).sort();
  const en = blok('en');
  assert.ok(Object.keys(en).length >= 10);
  for (const taal of readdirSync(LOCALES)) {
    const b = blok(taal);
    assert.deepEqual(Object.keys(b).sort(), Object.keys(en).sort(), taal);
    for (const [sleutel, tekst] of Object.entries(b)) {
      assert.ok(typeof tekst === 'string' && tekst.trim(), `${taal} ${sleutel} is empty`);
      assert.deepEqual(plaatshouders(tekst), plaatshouders(en[sleutel]), `${taal} ${sleutel}`);
    }
  }
  assert.equal(blok('nl').notSet, 'Niet ingesteld');
  // Every key the status bar uses exists.
  const bron = readFileSync(join(HIER, '../solid/components/StatusBar.jsx'), 'utf8');
  for (const [, sleutel] of bron.matchAll(/t\('pageScale\.(\w+)'/g)) assert.ok(en[sleutel], `pageScale.${sleutel}`);
});

// #1647: a scale region goes before the page and the document scale.
test('schaalgebiedVanPagina: a region over the whole page gives its scale', async () => {
  const { schaalgebiedVanPagina } = await import('./pagina-schaal-statusbalk.js');
  const maat = { breedte: 1000, hoogte: 800 };
  const heel = { x: 0, y: 0, width: 1000, height: 800, scaleString: '1:20', units: 'mm' };
  assert.equal(schaalgebiedVanPagina([], maat), null);
  assert.deepEqual(schaalgebiedVanPagina([heel], maat), { heel: true, ratio: '1:20', unit: 'mm', schalen: ['1:20'] });
  // A detail region on part of the page does not set the scale of the page.
  const detail = { x: 100, y: 100, width: 200, height: 150, scaleString: '1:5', units: 'mm' };
  assert.deepEqual(schaalgebiedVanPagina([detail], maat), { heel: false, ratio: null, unit: null, schalen: ['1:5'] });
  // Nor does a detail in the middle of a page-wide region: the innermost wins there.
  const midden = { x: 400, y: 300, width: 200, height: 200, scaleString: '1:5', units: 'mm' };
  const gemengd = schaalgebiedVanPagina([heel, midden], maat);
  assert.equal(gemengd.heel, false);
  assert.deepEqual(gemengd.schalen, ['1:20', '1:5']);
  // Without a page size nothing is claimed for the whole page.
  assert.equal(schaalgebiedVanPagina([heel], null).heel, false);
  // Imperial regions keep their unit.
  assert.equal(schaalgebiedVanPagina([{ ...heel, scaleString: '1:48', units: 'ft' }], maat).unit, 'ft');
});

test('a chosen scale goes to the regions that scale the whole page (#1660)', async () => {
  const { gebiedenVoorHelePagina, schaalgebiedVanPagina, besluitStatusSchaal } = await import('./pagina-schaal-statusbalk.js');
  const maat = { breedte: 1000, hoogte: 800 };
  const heel = { x: 0, y: 0, width: 1000, height: 800, scaleString: '1:100', units: 'mm' };
  const detail = { x: 400, y: 300, width: 100, height: 100, scaleString: '1:5', units: 'mm' };
  assert.deepEqual(gebiedenVoorHelePagina([heel], maat), [heel]);
  // A small detail region away from the probe points keeps its own scale.
  assert.deepEqual(gebiedenVoorHelePagina([heel, { ...detail, x: 200, y: 150 }], maat), [heel]);
  // A region over the middle only: the page has no single region scale.
  assert.deepEqual(gebiedenVoorHelePagina([detail], maat), []);
  assert.deepEqual(gebiedenVoorHelePagina([], maat), []);

  const gebied = schaalgebiedVanPagina([heel], maat);
  // The page scale already is 1:50, the region still says 1:100: the choice is carried out.
  const schalen = { 1: { scaleRatio: '1:50', unit: 'mm' } };
  assert.deepEqual(besluitStatusSchaal({ keuze: '1:50', pageNum: 1, schalen, gebied }),
    { actie: 'zet', paginas: [1], ratio: '1:50', unit: 'mm' });
  assert.deepEqual(besluitStatusSchaal({ keuze: '1:50', pageNum: 1, schalen }), { actie: 'niets' });
  // Region and page scale both have it: nothing to do.
  assert.deepEqual(besluitStatusSchaal({ keuze: '1:100', pageNum: 1, schalen: { 1: { scaleRatio: '1:100', unit: 'mm' } }, gebied }), { actie: 'niets' });
  // The unit of the region is kept within its system.
  const inCm = schaalgebiedVanPagina([{ ...heel, units: 'cm' }], maat);
  assert.equal(besluitStatusSchaal({ keuze: '1:20', pageNum: 1, gebied: inCm }).unit, 'cm');
});
