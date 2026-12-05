// Canvas memory while zooming a large multi-page PDF (#1247), in the real app
// (Chromium, PDF.js path of the web version). WebKit (Safari, and the macOS
// app's WKWebView) stops giving canvases a backing store once the canvases
// that are alive together pass a memory budget; pages then stay white.
// Chromium has no such budget, so scripts/canvas-meter.browser.js counts what
// WebKit would count. The scenario zooms in and out many times in continuous
// and single-page view and asserts that
//  - the canvas pixels that stay alive after a garbage collection stay under
//    the budget the app keeps for WebKit,
//  - every page in view has drawn content.
//   node scripts/test-canvas-budget-browser.mjs
//   OPDS_CANVAS_PDF=<copy of a pdf> OPDS_CANVAS_MEASURE=1 node scripts/test-canvas-budget-browser.mjs
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { createServer } from 'vite';
import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';

const root = fileURLToPath(new URL('../', import.meta.url));
process.chdir(root);
const meten = process.env.OPDS_CANVAS_MEASURE === '1';
const extern = process.env.OPDS_CANVAS_PDF || '';
const cache = await mkdtemp(path.join(tmpdir(), 'opds-canvas-budget-'));
const server = await createServer({ root, cacheDir: cache, logLevel: 'error', server: { host: '127.0.0.1', port: 18611, strictPort: false, hmr: false } });

// Sixteen A1 sheets with ink over the whole sheet, so every part of a page in
// view has something to draw.
async function maakPdf() {
  const pdf = await PDFDocument.create();
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  for (let p = 1; p <= 16; p++) {
    const page = pdf.addPage([2384, 1684]);
    for (let x = 0; x <= 2384; x += 48) page.drawLine({ start: { x, y: 0 }, end: { x, y: 1684 }, thickness: 1.2, color: rgb(0.2, 0.3, 0.6) });
    for (let y = 0; y <= 1684; y += 48) page.drawLine({ start: { x: 0, y }, end: { x: 2384, y }, thickness: 1.2, color: rgb(0.6, 0.2, 0.2) });
    for (let y = 30; y < 1684; y += 96) page.drawText(`Sheet ${p} row ${y}`, { x: 40, y, size: 14, font });
  }
  return pdf.save();
}

let browser;
try {
  await server.listen();
  browser = await chromium.launch({ headless: true });
  const context = await browser.newContext({ viewport: { width: 1400, height: 950 }, deviceScaleFactor: 2 });
  await context.addInitScript({ path: fileURLToPath(new URL('./canvas-meter.browser.js', import.meta.url)) });
  // The app keeps its WebKit budget (and probes every new backing store) here
  // too, so Chromium runs the code path of Safari and the macOS app.
  await context.addInitScript(() => { window.__opdsCanvasEngine = 'webkit'; });
  const page = await context.newPage();
  const cdp = await context.newCDPSession(page);
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const budgetMeldingen = [];
  page.on('console', (m) => {
    if (/canvas-budget|Canvas exceeds|out of memory/i.test(m.text())) { budgetMeldingen.push(m.text()); console.log('  console:', m.text()); }
  });
  await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/`, { timeout: 120000 });
  await page.waitForSelector('#tool-select', { timeout: 120000 });

  const bytes = extern ? await readFile(extern) : await maakPdf();
  const naam = extern ? `/${path.basename(extern)}` : '/canvas-budget.pdf';
  await page.evaluate(async ({ bytes, naam }) => {
    const { state, getActiveDocument } = await import('/js/core/state.ts');
    const { createTab } = await import('/js/ui/chrome/tabs.js');
    const { loadPDF } = await import('/js/pdf/loader.js');
    const renderer = await import('/js/pdf/renderer.js');
    const tab = createTab(naam);
    await loadPDF(naam, tab.index, new Uint8Array(bytes));
    await getActiveDocument()._annotationCompletion;
    let budget = null;
    try { budget = (await import('/js/pdf/canvas-budget.js')).canvasBudget(); } catch { /* before the fix */ }
    window.cb = { state, getActiveDocument, renderer, budget };
  }, { bytes: Array.from(bytes), naam });

  const budget = await page.evaluate(() => window.cb.budget);
  // WebKit on macOS allows max(RAM / 4, ~2.1 GB) of canvas memory; on 4 bytes
  // a pixel that is about 537 M pixels. The app keeps its own, lower budget.
  const grens = budget?.livePixels ?? 537e6 / 2;
  console.log(`budget: ${budget ? JSON.stringify(budget) : '(none in the app yet)'}; asserting live pixels <= ${Math.round(grens / 1e6)} MP`);

  const gc = async () => {
    for (let i = 0; i < 3; i++) {
      await cdp.send('HeapProfiler.collectGarbage');
      await page.waitForTimeout(150);
    }
  };
  const meet = async (wat) => {
    await gc();
    // peak: the highest total since the previous measurement, garbage that
    // was not collected yet included (WebKit counts that too).
    const s = await page.evaluate(() => { const m = window.__canvasMeter; const r = m.snapshot(); m.resetPeak(); return r; });
    const mp = (v) => `${(v / 1e6).toFixed(1)} MP`;
    if (process.env.OPDS_CANVAS_DEBUG === '1') {
      console.log(await page.evaluate(() => {
        const cr = document.getElementById('pdf-container').getBoundingClientRect();
        return [...document.querySelectorAll('canvas')].filter((c) => c.width * c.height > 1e6).map((c) => {
          const r = c.getBoundingClientRect();
          return `${c.id || c.className}#${c.dataset.page || ''} ${c.width}x${c.height} top ${Math.round(r.top - cr.top)} h ${Math.round(r.height)}`;
        }).join(' | ');
      }));
    }
    console.log(`${wat.padEnd(34)} live ${mp(s.live)} (dom ${mp(s.attached)}, detached ${mp(s.detached)}, ${s.canvases} canvases, biggest ${mp(s.biggest)}), bitmaps ${mp(s.bitmaps)}, peak ${mp(s.peak)}, null ctx ${s.nullContexts}`);
    return s;
  };
  const rust = (ms) => page.waitForTimeout(ms);

  // Does every page in view show drawn content? Samples the part of each
  // visible page canvas that is on screen.
  const inktInBeeld = () => page.evaluate(() => {
    const doc = window.cb.getActiveDocument();
    const container = document.getElementById('pdf-container').getBoundingClientRect();
    const canvassen = doc.viewMode === 'continuous'
      ? [...document.querySelectorAll('#continuous-container .page-wrapper .pdf-canvas')]
      : [document.getElementById('pdf-canvas')];
    const uit = [];
    for (const c of canvassen) {
      const r = c.getBoundingClientRect();
      const x0 = Math.max(r.left, container.left); const x1 = Math.min(r.right, container.right);
      const y0 = Math.max(r.top, container.top); const y1 = Math.min(r.bottom, container.bottom);
      if (x1 - x0 < 8 || y1 - y0 < 8) continue;
      const sx = c.width / r.width; const sy = c.height / r.height;
      const bx = Math.floor((x0 - r.left) * sx); const by = Math.floor((y0 - r.top) * sy);
      const bw = Math.max(1, Math.min(c.width - bx, Math.floor((x1 - x0) * sx)));
      const bh = Math.max(1, Math.min(c.height - by, Math.floor((y1 - y0) * sy)));
      let inkt = 0; let monsters = 0;
      try {
        const ctx = c.getContext('2d', { willReadFrequently: true });
        const stap = Math.max(1, Math.floor(Math.sqrt((bw * bh) / 4096)));
        for (let y = by; y < by + bh; y += stap * 8) {
          const rij = ctx.getImageData(bx, y, bw, 1).data;
          for (let i = 0; i < rij.length; i += 4 * stap) { monsters++; if (rij[i + 3] > 0 && (rij[i] < 200 || rij[i + 1] < 200 || rij[i + 2] < 200)) inkt++; }
        }
      } catch { /* leeg */ }
      uit.push({ pagina: Number(c.dataset.page || doc.currentPage), inkt, monsters, w: c.width, h: c.height });
    }
    return uit;
  });
  const wachtOpInkt = async (wat) => {
    let laatste = [];
    for (let t = 0; t < 60; t++) {
      laatste = await inktInBeeld();
      if (laatste.length && laatste.every((p) => p.inkt > 0)) return laatste;
      await rust(500);
    }
    if (!meten) assert.fail(`${wat}: a page in view stays blank ${JSON.stringify(laatste)}`);
    console.log(`  ${wat}: BLANK pages in view ${JSON.stringify(laatste.filter((p) => !p.inkt))}`);
    return laatste;
  };

  const resultaten = {};
  const controleer = (wat, s) => {
    resultaten[wat] = s;
    if (meten) return;
    assert.ok(s.live <= grens, `${wat}: ${Math.round(s.live / 1e6)} MP of canvas stays alive (budget ${Math.round(grens / 1e6)} MP)`);
    assert.ok(s.peak <= grens, `${wat}: canvas memory peaked at ${Math.round(s.peak / 1e6)} MP (budget ${Math.round(grens / 1e6)} MP)`);
    assert.equal(s.nullContexts, 0, `${wat}: getContext returned null`);
  };

  // ── Continuous view: zoom in and out many times while scrolling ──────────
  await page.evaluate(async () => { await window.cb.renderer.setViewMode('continuous'); await window.cb.renderer.fitWidth(); });
  await rust(1500);
  await wachtOpInkt('continuous, fit width');
  controleer('continuous start', await meet('continuous, fit width'));
  const aantal = await page.evaluate(() => window.cb.getActiveDocument().pdfDoc.numPages);
  for (let ronde = 0; ronde < 4; ronde++) {
    for (let stap = 0; stap < 6; stap++) {
      await page.evaluate(() => window.cb.renderer.continuousZoomBy(1.5));
      await rust(stap % 2 ? 450 : 120);
    }
    // Scroll through the document at high zoom so many pages render big.
    for (let p = 1; p <= aantal; p += 2) {
      await page.evaluate((p) => {
        const w = document.querySelector(`#continuous-container .page-wrapper[data-page="${p}"]`);
        const c = document.getElementById('pdf-container');
        if (w) c.scrollTop = w.offsetTop + w.offsetHeight / 3;
      }, p);
      await rust(400);
    }
    await rust(1200);
    await wachtOpInkt(`continuous, zoomed in (round ${ronde + 1})`);
    controleer(`continuous in ${ronde + 1}`, await meet(`continuous, zoomed in (round ${ronde + 1})`));
    for (let stap = 0; stap < 9; stap++) {
      await page.evaluate(() => window.cb.renderer.continuousZoomBy(1 / 1.5));
      await rust(stap % 2 ? 450 : 120);
    }
    await rust(1500);
    await wachtOpInkt(`continuous, zoomed out (round ${ronde + 1})`);
    controleer(`continuous out ${ronde + 1}`, await meet(`continuous, zoomed out (round ${ronde + 1})`));
    await page.evaluate(() => window.cb.renderer.fitWidth());
    await rust(800);
  }

  // ── WebKit refuses a backing store: retry at a lower resolution ─────────
  // Chromium always gives the canvas its memory, so the refusal is simulated:
  // the backing-store probe (a 1x1 read at 0,0) of a big page canvas reads
  // back nothing, three times. The app must release what it can, try again
  // smaller and still draw the page.
  if (!meten) {
    for (let stap = 0; stap < 5; stap++) {
      await page.evaluate(() => window.cb.renderer.continuousZoomBy(1.5));
      await rust(150);
    }
    await rust(1500);
    await wachtOpInkt('continuous, before the refusal');
    const voor = await meet('continuous, before the refusal');
    budgetMeldingen.length = 0;
    await page.evaluate(() => {
      const lees = CanvasRenderingContext2D.prototype.getImageData;
      window.__weigeringen = 3;
      CanvasRenderingContext2D.prototype.getImageData = function (x, y, w, h, ...rest) {
        const c = this.canvas;
        if (window.__weigeringen > 0 && x === 0 && y === 0 && w === 1 && h === 1
          && c.classList?.contains('pdf-canvas') && c.width * c.height > 4e6) {
          window.__weigeringen--;
          return new ImageData(1, 1);
        }
        return lees.call(this, x, y, w, h, ...rest);
      };
    });
    await page.evaluate(() => window.cb.renderer.continuousZoomBy(1.2));
    await rust(2500);
    const inkt = await wachtOpInkt('continuous, after the refusal');
    const na = await meet('continuous, after the refusal');
    assert.equal(await page.evaluate(() => window.__weigeringen), 0, 'the probe was asked');
    assert.ok(budgetMeldingen.some((t) => /got no backing store; drawn at/.test(t)), `retried smaller: ${JSON.stringify(budgetMeldingen)}`);
    assert.ok(inkt.some((p) => p.w * p.h < 16e6), `a page drawn at the lower resolution: ${JSON.stringify(inkt)}`);
    assert.ok(na.live < voor.live, `relief released canvases (${Math.round(voor.live / 1e6)} -> ${Math.round(na.live / 1e6)} MP)`);
    console.log('PASS a refused backing store is retried at a lower resolution and the page is drawn');
    await page.evaluate(() => window.cb.renderer.fitWidth());
    await rust(800);
  }

  // ── Single page: zoom far in and out, page by page ───────────────────────
  await page.evaluate(async () => { await window.cb.renderer.setViewMode('single'); await window.cb.renderer.fitPage(); });
  await rust(1200);
  for (let ronde = 0; ronde < 3; ronde++) {
    await page.evaluate((p) => window.cb.renderer.goToPage(p), 1 + ronde * 2);
    await rust(600);
    for (const z of [1, 2, 4, 6, 8, 12, 16, 24]) {
      await page.evaluate((z) => window.cb.renderer.setZoom(z), z);
      await rust(250);
    }
    await rust(1500);
    await wachtOpInkt(`single page, zoomed in (round ${ronde + 1})`);
    controleer(`single in ${ronde + 1}`, await meet(`single page, 2400% (round ${ronde + 1})`));
    for (const z of [12, 6, 3, 1.5, 0.75, 0.3]) {
      await page.evaluate((z) => window.cb.renderer.setZoom(z), z);
      await rust(250);
    }
    await rust(1200);
    await wachtOpInkt(`single page, zoomed out (round ${ronde + 1})`);
    controleer(`single out ${ronde + 1}`, await meet(`single page, 30% (round ${ronde + 1})`));
  }

  // ── Back to continuous: the view is rebuilt; old canvases must go ────────
  await page.evaluate(async () => { await window.cb.renderer.setViewMode('continuous'); await window.cb.renderer.fitWidth(); });
  await rust(2000);
  await wachtOpInkt('continuous again');
  controleer('continuous again', await meet('continuous again'));

  const piek = Math.max(...Object.values(resultaten).map((s) => s.live));
  const piekTotaal = Math.max(...Object.values(resultaten).map((s) => s.peak));
  console.log(`highest live canvas memory after GC: ${(piek / 1e6).toFixed(1)} MP (${Math.round(piek * 4 / 1048576)} MB); highest peak: ${(piekTotaal / 1e6).toFixed(1)} MP (${Math.round(piekTotaal * 4 / 1048576)} MB)`);
  assert.deepEqual(errors, []);
  if (!meten) console.log('PASS canvas memory stays under the budget and every page in view is drawn');
} finally {
  await browser?.close();
  await server.close();
  await rm(cache, { recursive: true, force: true });
}
