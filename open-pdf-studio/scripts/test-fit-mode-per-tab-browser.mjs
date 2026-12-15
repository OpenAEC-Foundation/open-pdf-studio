// Fit mode per tab (#1467): the Fit width / Fit page choice, and a custom zoom
// with a pan, belong to the document they were set on. Opening a second PDF
// (which starts on Fit page) must not change the first one.
//   node scripts/test-fit-mode-per-tab-browser.mjs
//
// The single-page viewport (pdf-viewport.js) is only driven by the desktop
// renderer, so this scenario starts it on its own canvas and makes the same
// calls the renderer makes: setPage() when a document is shown (renderer.js)
// and fitToViewport() for the fit buttons (renderer.fitWidth / fitPage). The
// tabs, the container that is hidden while a new tab loads, the resize
// observer and the continuous view are the real ones; the fit buttons are
// clicked for real in the continuous part.
import assert from 'node:assert/strict';
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { createServer } from 'vite';
import { PDFDocument, rgb } from 'pdf-lib';

const root = fileURLToPath(new URL('../', import.meta.url));
process.chdir(root);
const cache = await mkdtemp(path.join(tmpdir(), 'opds-fit-per-tab-'));
const server = await createServer({ root, cacheDir: cache, logLevel: 'error', server: { host: '127.0.0.1', port: 18491, strictPort: false, hmr: false } });
let browser;
try {
  await server.listen();
  browser = await chromium.launch({ headless: true });
  const page = await browser.newPage({ viewport: { width: 1300, height: 800 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const start = async (modus) => {
    await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/`, { timeout: 120000 });
    await page.waitForSelector('[data-tab="view"]', { timeout: 120000 });
    await page.evaluate(async (m) => {
      (await import('/js/core/state.ts')).state.preferences.defaultViewMode = m;
      if (m === 'single') {
        const vp = await import('/js/pdf/pdf-viewport.js');
        vp.initViewport(document.createElement('canvas'), () => {}, null);
      }
    }, modus);
  };

  const maakBytes = async (n) => {
    const pdf = await PDFDocument.create();
    for (let i = 0; i < 3; i++) {
      const p = pdf.addPage([595, 842]);
      p.drawRectangle({ x: 20 * n, y: 20, width: 200, height: 300, color: rgb(0.2, 0.4, 0.8) });
    }
    return Array.from(await pdf.save());
  };

  // What the renderer does when a document is put in the single-page viewport.
  const toonInViewport = (initialZoom) => page.evaluate(async (initialZoom) => {
    const { getActiveDocument } = await import('/js/core/state.ts');
    const vp = await import('/js/pdf/pdf-viewport.js');
    const doc = getActiveDocument();
    vp.setPage(doc.filePath, doc.currentPage, 595, 842, 0, 0, 0, 0, initialZoom);
  }, initialZoom);

  const open = async (naam, modus) => {
    const bytes = await maakBytes(naam.length);
    // The tab is created first: the page area is hidden while it loads, and
    // the cold-open preview (loader.js) puts the new file in the viewport then.
    await page.evaluate(async (naam) => {
      const { createTab } = await import('/js/ui/chrome/tabs.js');
      createTab(`/${naam}.pdf`);
    }, naam);
    if (modus === 'single') {
      await page.waitForTimeout(150);
      await page.evaluate(async (naam) => {
        const vp = await import('/js/pdf/pdf-viewport.js');
        vp.setPage(`/${naam}.pdf`, 1, 595, 842, 0, 0, 0);
      }, naam);
    }
    await page.evaluate(async ([naam, bytes]) => {
      const { state } = await import('/js/core/state.ts');
      const { loadPDF } = await import('/js/pdf/loader.js');
      const index = state.documents.findIndex((d) => d.filePath === `/${naam}.pdf`);
      await loadPDF(`/${naam}.pdf`, index, new Uint8Array(bytes));
    }, [naam, bytes]);
    await page.waitForTimeout(700);
    if (modus === 'single') await toonInViewport('page');
    await page.waitForTimeout(300);
  };

  const stand = () => page.evaluate(async () => {
    const { getActiveDocument } = await import('/js/core/state.ts');
    const { viewport } = await import('/js/pdf/pdf-viewport.js');
    const doc = getActiveDocument();
    return { naam: doc.fileName, modus: doc.viewMode, fitMode: viewport.fitMode, zoom: viewport.zoom, ox: viewport.offsetX, oy: viewport.offsetY, scale: doc.scale };
  });
  const wissel = async (i, modus) => {
    await page.locator('.document-tab').nth(i).click();
    await page.waitForTimeout(700);
    if (modus === 'single') await toonInViewport(undefined);
    await page.waitForTimeout(300);
  };
  const fit = async (welke, modus) => {
    if (modus === 'single') {
      await page.evaluate(async (welke) => (await import('/js/pdf/pdf-viewport.js')).fitToViewport(welke === 'width' ? 'width' : 'page'), welke);
    } else {
      await page.locator(welke === 'width' ? '#status-zoom-fit-width' : '#status-zoom-fit-page').click();
    }
    await page.waitForTimeout(700);
  };
  const bijna = (a, b, wat, tol = 0.002) => assert.ok(Math.abs(a - b) <= tol * Math.max(1, Math.abs(b)), `${wat}: ${a} != ${b}`);

  for (const modus of ['single', 'continuous']) {
    await start(modus);
    const e = `[${modus}]`;
    const sleutel = modus === 'single' ? 'zoom' : 'scale';

    await open('een', modus);
    await fit('width', modus);
    const een = await stand();
    assert.equal(een.modus, modus, `${e} document 1 opens in ${modus}`);
    await open('twee', modus);
    const twee = await stand();
    assert.ok(Math.abs(twee[sleutel] - een[sleutel]) > 0.01, `${e} the test says something: Fit page and Fit width differ (${twee[sleutel]} vs ${een[sleutel]})`);

    // The reported case: back to document 1 after opening document 2.
    await wissel(0, modus);
    const terug = await stand();
    if (modus === 'single') assert.equal(terug.fitMode, 'width', `${e} document 1 stays on Fit width`);
    bijna(terug[sleutel], een[sleutel], `${e} document 1 keeps its Fit width zoom`);
    await wissel(1, modus);
    const twee2 = await stand();
    if (modus === 'single') assert.equal(twee2.fitMode, 'page', `${e} document 2 stays on Fit page`);
    bijna(twee2[sleutel], twee[sleutel], `${e} document 2 keeps its Fit page zoom`);
    await wissel(0, modus);
    bijna((await stand())[sleutel], een[sleutel], `${e} document 1 on a second return`);

    // Three tabs, each with its own mode.
    await open('drie', modus);
    await fit('width', modus);
    const drie = await stand();
    await wissel(1, modus);
    await fit('page', modus);
    const tweePage = await stand();
    await wissel(0, modus);
    bijna((await stand())[sleutel], een[sleutel], `${e} three tabs: 1 keeps Fit width`);
    await wissel(2, modus);
    bijna((await stand())[sleutel], drie[sleutel], `${e} three tabs: 3 keeps Fit width`);
    await wissel(1, modus);
    const tweeNa = await stand();
    bijna(tweeNa[sleutel], tweePage[sleutel], `${e} three tabs: 2 keeps Fit page`);
    if (modus === 'single') assert.equal(tweeNa.fitMode, 'page', `${e} three tabs: 2 is on Fit page`);

    // Closing the second tab leaves the others on their own mode.
    await page.evaluate(async () => (await import('/js/ui/chrome/tabs.js')).closeTab(1, true));
    await page.waitForTimeout(800);
    if (modus === 'single') await toonInViewport(undefined);
    await wissel(0, modus);
    const een5 = await stand();
    bijna(een5[sleutel], een[sleutel], `${e} after closing tab 2: 1 keeps Fit width`);
    await wissel(1, modus);
    bijna((await stand())[sleutel], drie[sleutel], `${e} after closing tab 2: 3 keeps Fit width`);
  }

  // Single page: a zoom of 150% with a pan is kept per document as well.
  await start('single');
  await open('een', 'single');
  await page.evaluate(async () => {
    const vp = await import('/js/pdf/pdf-viewport.js');
    vp.setZoomAtPoint(300, 300, 1.5);
    vp.zetViewportStand({ zoom: 1.5, offsetX: vp.viewport.offsetX - 40, offsetY: vp.viewport.offsetY - 60, verankerd: true });
  });
  await page.waitForTimeout(400);
  const eigen = await stand();
  bijna(eigen.zoom, 1.5, 'zoom is 150%');
  await open('twee', 'single');
  await wissel(0, 'single');
  const eigenTerug = await stand();
  bijna(eigenTerug.zoom, eigen.zoom, 'the 150% zoom is kept', 0.001);
  bijna(eigenTerug.ox, eigen.ox, 'the pan (x) is kept', 0.001);
  bijna(eigenTerug.oy, eigen.oy, 'the pan (y) is kept', 0.001);

  assert.deepEqual(errors, [], 'no page errors: ' + errors.join(' | '));
  console.log('fit mode per tab: ok');
} finally {
  await browser?.close();
  await server.close();
}
