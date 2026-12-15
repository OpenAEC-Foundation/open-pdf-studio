// Melding als de bestanden die pagina's tekenen ontbreken (#1427): de beslissing,
// één melding per sessie, en de bedrading naar Rust, het venster en de teksten.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { beslis, maakControle, UITLEG_URL, HERVRAAG_MS } from './render-helpers-melding.js';
import { onRenderFailed, observeNativeRender } from '../pdf/render-diagnostics.js';

const bron = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');
const MAP = 'C:\\Program Files\\Open PDF Studio';
const beide = { folder: MAP, missing: ['pdfium-worker.exe', 'pdfium.dll'], cannotStart: false };

test('both missing: both files, the folder, library effect', () => {
  const m = beslis({ inTauri: true, status: beide });
  assert.equal(m.soort, 'missing');
  assert.deepEqual(m.ontbreekt, ['pdfium-worker.exe', 'pdfium.dll']);
  assert.equal(m.map, MAP);
  assert.ok(m.werkerWeg && m.bibliotheekWeg);
});

test('only the worker missing is flagged as such (pages still draw, slower)', () => {
  const m = beslis({ inTauri: true, status: { folder: MAP, missing: ['pdfium-worker.exe'] } });
  assert.ok(m.werkerWeg && !m.bibliotheekWeg);
});

test('only the library missing', () => {
  const m = beslis({ inTauri: true, status: { folder: MAP, missing: ['libpdfium.so'] } });
  assert.ok(!m.werkerWeg && m.bibliotheekWeg);
});

test('present but cannot start is a separate state', () => {
  const m = beslis({ inTauri: true, status: { folder: MAP, missing: [], cannotStart: true } });
  assert.equal(m.soort, 'cannot-start');
});

test('nothing to show: files present, browser, hosted, no answer', () => {
  assert.equal(beslis({ inTauri: true, status: { folder: MAP, missing: [], cannotStart: false } }), null);
  assert.equal(beslis({ inTauri: false, status: beide }), null);
  assert.equal(beslis({ inTauri: true, gehost: true, status: beide }), null);
  assert.equal(beslis({ inTauri: true, status: null }), null);
  assert.equal(beslis({ inTauri: true, status: undefined }), null);
});

function controle(antwoord, extra = {}) {
  const getoond = [];
  let vragen = 0;
  let tijd = 0;
  const c = maakControle({
    inTauri: () => extra.inTauri ?? true,
    gehost: () => extra.gehost ?? false,
    haalStatus: async () => { vragen++; if (antwoord instanceof Error) throw antwoord; return antwoord; },
    toon: (m) => getoond.push(m),
    nu: () => tijd,
  });
  return { c, getoond, vragen: () => vragen, zet: (t) => { tijd = t; } };
}

test('shows once per session, however often it is asked', async () => {
  const t = controle(beide);
  assert.equal(await t.c.controleer('start'), true);
  assert.equal(await t.c.controleer('render-fout'), false);
  assert.equal(await t.c.controleer('start'), false);
  assert.equal(t.getoond.length, 1);
  assert.equal(t.vragen(), 1);
});

test('nothing missing: shows nothing, and a later render failure asks again (throttled)', async () => {
  const t = controle({ folder: MAP, missing: [], cannotStart: false });
  assert.equal(await t.c.controleer('start'), false);
  assert.equal(await t.c.controleer('render-fout'), false, 'too soon');
  t.zet(HERVRAAG_MS + 1);
  await t.c.controleer('render-fout');
  assert.equal(t.vragen(), 2);
  assert.equal(t.getoond.length, 0);
});

test('a render failure after a clean start shows the notice when files went missing meanwhile', async () => {
  let antwoord = { folder: MAP, missing: [] };
  const getoond = [];
  let tijd = 0;
  const c = maakControle({ inTauri: () => true, gehost: () => false, haalStatus: async () => antwoord, toon: (m) => getoond.push(m), nu: () => tijd });
  await c.controleer('start');
  antwoord = beide; tijd = HERVRAAG_MS + 1;
  assert.equal(await c.controleer('render-fout'), true);
  assert.equal(getoond.length, 1);
});

test('browser and hosted never ask Rust; an old app without the command stays quiet', async () => {
  const a = controle(beide, { inTauri: false });
  assert.equal(await a.c.controleer('start'), false);
  assert.equal(a.vragen(), 0);
  const b = controle(beide, { gehost: true });
  assert.equal(await b.c.controleer('start'), false);
  assert.equal(b.vragen(), 0);
  const c = controle(new Error('command render_helpers_status not found'));
  assert.equal(await c.c.controleer('start'), false);
});

test('a failed native render tells the listeners', async () => {
  let n = 0;
  const weg = onRenderFailed(() => { n++; });
  await assert.rejects(observeNativeRender('render_pdf_page', { path: '/x.pdf', pageIndex: 0 }, async () => { throw new Error('PDFium is not available'); }));
  weg();
  assert.equal(n, 1);
});

test('the explanation points to issue 1418 and opens through the external-link helper', () => {
  assert.equal(UITLEG_URL, 'https://github.com/OpenAEC-Foundation/open-pdf-studio/issues/1418');
  const dlg = bron('../solid/components/dialogs/RenderHelpersDialog.jsx');
  assert.match(dlg, /core\/extern-openen\.js/);
  assert.match(dlg, /openExtern\(UITLEG_URL\)/);
  assert.doesNotMatch(dlg, /window\.open/);
  assert.match(bron('../solid/components/DialogHost.jsx'), /'render-helpers-notice': RenderHelpersDialog/);
});

test('Rust: the command exists, is registered, and the pool state is recorded', () => {
  const lib = bron('../../src-tauri/src/lib.rs');
  assert.match(lib, /fn render_helpers_status\(/);
  assert.match(lib, /^\s+render_helpers_status,\s*$/m);
  for (const s of ['POOL_ZONDER_BESTAND', 'POOL_GEREED', 'POOL_MISLUKT']) assert.match(lib, new RegExp(`zet_pool_stand\\(render_helpers::${s}\\)`));
  // same paths as the app loads them from
  assert.match(lib, /worker_pool::worker_exe_path\(\)/);
  assert.match(lib, /bibliotheek_verwacht_pad\(&resource_dir\)/);
  assert.match(bron('../../src-tauri/src/pdfium_renderer.rs'), /let bibliotheek = bibliotheek_verwacht_pad\(dll_dir\)/);
});

test('every language has the texts; Dutch is translated; no scanner brand', () => {
  const lees = (taal) => JSON.parse(bron(`../i18n/locales/${taal}/dialogs.json`).replace(/^\uFEFF/, '')).renderHelpers;
  const sleutels = ['title', 'titleCannotStart', 'introMissing', 'introCannotStart', 'effectBlank', 'effectSlow', 'cause', 'fix', 'folder', 'explain', 'close'];
  for (const taal of readdirSync(new URL('../i18n/locales/', import.meta.url))) {
    const rh = lees(taal);
    for (const k of sleutels) assert.equal(typeof rh[k], 'string', `${taal}.${k}`);
  }
  const en = lees('en'), nl = lees('nl');
  for (const k of sleutels) assert.notEqual(nl[k], en[k], `nl.${k} is translated`);
  const alles = JSON.stringify(en) + JSON.stringify(nl);
  assert.doesNotMatch(alles, /defender|norton|avast|kaspersky|mcafee|avg|bitdefender|eset|malwarebytes/i);
});
