// Round 31 in the real app:
//  - the status bar has 100%, fit page and fit width (#1311);
//  - with "the wheel zooms" on, Ctrl+wheel scrolls; a pinch (Ctrl without the
//    key held) still zooms; "automatic" zooms on a drawing (#1313, #1337, #1338).
//   node scripts/test-round31-browser.mjs
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { createServer } from 'vite';
import { PDFDocument } from 'pdf-lib';

const root = fileURLToPath(new URL('../', import.meta.url));
process.chdir(root);
const cache = await mkdtemp(path.join(tmpdir(), 'opds-round31-'));
const server = await createServer({ root, cacheDir: cache, logLevel: 'error', server: { host: '127.0.0.1', port: 18441, strictPort: false, hmr: false } });
let browser;
try {
  await server.listen();
  browser = await chromium.launch({ headless: true });
  const page = await browser.newPage({ viewport: { width: 1300, height: 800 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/`, { timeout: 120000 });
  await page.waitForSelector('[data-tab="view"]', { timeout: 120000 });

  // A text document (A4 portrait, three pages) and a drawing (A1 landscape).
  const maak = async (w, h, n) => {
    const pdf = await PDFDocument.create();
    for (let i = 0; i < n; i++) pdf.addPage([w, h]).drawText(`Page ${i + 1}`, { x: 40, y: h - 60, size: 24 });
    return Array.from(await pdf.save());
  };
  await page.evaluate(async ([tekst, tekening]) => {
    const { createTab } = await import('/js/ui/chrome/tabs.js');
    const { loadPDF } = await import('/js/pdf/loader.js');
    const a = createTab('/tekst.pdf');
    await loadPDF('/tekst.pdf', a.index, new Uint8Array(tekst));
    const b = createTab('/tekening.pdf');
    await loadPDF('/tekening.pdf', b.index, new Uint8Array(tekening));
  }, [await maak(595, 842, 3), await maak(2384, 1684, 1)]);
  await page.waitForTimeout(800);

  const doc = () => page.evaluate(async () => {
    const { getActiveDocument } = await import('/js/core/state.ts');
    const d = getActiveDocument();
    const c = document.getElementById('pdf-container');
    return { name: d.fileName, scale: d.scale, top: c.scrollTop, page: d.currentPage, vpZoom: window.__pdfViewport?.zoom ?? null, oy: window.__pdfViewport?.offsetY ?? null };
  });
  const naarTab = (naam) => page.evaluate(async (naam) => {
    const { state } = await import('/js/core/state.ts');
    const { switchToTab } = await import('/js/ui/chrome/tabs.js');
    switchToTab(state.documents.findIndex((d) => d.fileName === naam));
  }, naam);
  const voorkeur = (v) => page.evaluate(async (v) => Object.assign((await import('/js/core/state.ts')).state.preferences, v), v);

  // ── Status bar: 100%, fit page, fit width ──
  await naarTab('tekst.pdf');
  await page.waitForTimeout(500);
  for (const id of ['#status-zoom-actual', '#status-zoom-fit-page', '#status-zoom-fit-width']) {
    assert.equal(await page.locator(id).count(), 1, `${id} is in the status bar`);
  }
  await page.click('#status-zoom-fit-page');
  await page.waitForTimeout(500);
  const passend = (await doc()).scale;
  await page.click('#status-zoom-fit-width');
  await page.waitForTimeout(500);
  const breedte = (await doc()).scale;
  assert.ok(breedte > passend * 1.1, `fit width zooms further than fit page on a portrait page (${passend} -> ${breedte})`);
  await page.click('#status-zoom-actual');
  await page.waitForTimeout(500);
  const werkelijk = (await doc()).scale;
  assert.ok(Math.abs(werkelijk - breedte) > 0.01, `100% sets its own scale (${werkelijk})`);

  // ── The wheel ──
  const wiel = async ({ ctrl = false, toets = false, deltaY = -120 } = {}) => {
    await page.evaluate(async ({ ctrl, toets, deltaY }) => {
      const target = document.getElementById('pdf-container');
      const r = target.getBoundingClientRect();
      if (toets) window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Control', ctrlKey: true }));
      target.dispatchEvent(new WheelEvent('wheel', {
        clientX: r.left + r.width / 2, clientY: r.top + r.height / 2, deltaY, deltaMode: 0,
        ctrlKey: ctrl, bubbles: true, cancelable: true,
      }));
      if (toets) window.dispatchEvent(new KeyboardEvent('keyup', { key: 'Control', ctrlKey: false }));
    }, { ctrl, toets, deltaY });
    await page.waitForTimeout(450);
  };
  const zoomde = (a, b) => Math.abs(a.scale - b.scale) > 1e-6 || (a.vpZoom != null && Math.abs(a.vpZoom - b.vpZoom) > 1e-6);

  await page.click('#status-zoom-fit-width');
  await page.waitForTimeout(400);
  // "Zoom" on: the plain wheel zooms, Ctrl+wheel (key held) does not zoom.
  await voorkeur({ wheelZoomWithoutCtrl: true, wheelAutoZoom: false });
  let voor = await doc();
  await wiel({ ctrl: true, toets: true, deltaY: 120 });
  let na = await doc();
  assert.equal(zoomde(voor, na), false, `with the wheel zooming, Ctrl+wheel does not zoom (#1338): ${JSON.stringify([voor, na])}`);
  voor = na;
  await wiel({ ctrl: false, deltaY: -120 });
  na = await doc();
  assert.equal(zoomde(voor, na), true, 'the plain wheel zooms');
  // A pinch: Ctrl in the event, the key not held.
  voor = na;
  await wiel({ ctrl: true, toets: false, deltaY: 120 });
  na = await doc();
  assert.equal(zoomde(voor, na), true, 'a touchpad pinch still zooms');

  // "Scroll" (the default): the plain wheel does not zoom, Ctrl+wheel does.
  await voorkeur({ wheelZoomWithoutCtrl: false, wheelAutoZoom: false });
  voor = await doc();
  await wiel({ ctrl: false, deltaY: 120 });
  na = await doc();
  assert.equal(zoomde(voor, na), false, 'by default the plain wheel does not zoom');
  voor = na;
  await wiel({ ctrl: true, toets: true, deltaY: -120 });
  na = await doc();
  assert.equal(zoomde(voor, na), true, 'by default Ctrl+wheel zooms');

  // "Automatic": the text document does not zoom on the plain wheel, the drawing does.
  await voorkeur({ wheelZoomWithoutCtrl: false, wheelAutoZoom: true });
  voor = await doc();
  await wiel({ ctrl: false, deltaY: 120 });
  na = await doc();
  assert.equal(zoomde(voor, na), false, 'automatic: a text document scrolls');
  await naarTab('tekening.pdf');
  await page.waitForTimeout(600);
  voor = await doc();
  assert.equal(voor.name, 'tekening.pdf');
  await wiel({ ctrl: false, deltaY: -120 });
  na = await doc();
  assert.equal(zoomde(voor, na), true, 'automatic: a drawing zooms');

  // The preference is a choice of three.
  const keuzes = await page.evaluate(async () => {
    const { openDialog } = await import('/js/solid/stores/dialogStore.js');
    openDialog('preferences');
    for (let i = 0; i < 50 && !document.querySelector('.preferences-dialog'); i++) await new Promise((r) => setTimeout(r, 100));
    const tab = [...document.querySelectorAll('.preferences-dialog [role="tab"], .preferences-dialog .pref-tab, .preferences-dialog button')]
      .find((b) => /gedrag|behaviou?r/i.test(b.textContent || ''));
    tab?.click();
    for (let i = 0; i < 30 && !document.getElementById('pref-wheel-mode'); i++) await new Promise((r) => setTimeout(r, 100));
    const sel = document.getElementById('pref-wheel-mode');
    return sel ? [...sel.options].map((o) => o.value) : null;
  });
  assert.deepEqual(keuzes, ['scroll', 'zoom', 'auto'], 'the wheel preference offers scroll, zoom and automatic');

  assert.deepEqual(errors, [], 'no uncaught browser errors');
  console.log('PASS: status bar 100%/fit page/fit width; Ctrl turns the wheel round, a pinch zooms, automatic zooms on a drawing and scrolls a text document');
} finally {
  await browser?.close();
  await server.close();
  await rm(cache, { recursive: true, force: true });
}
