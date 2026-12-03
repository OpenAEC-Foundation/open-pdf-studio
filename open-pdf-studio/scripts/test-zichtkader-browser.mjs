// The view frame on the page thumbnails (ui/panels/zichtkader-live.js), in a
// real browser: while scrolling through a continuous document the frame sits
// on both pages the view straddles, matches the view exactly, and follows it
// on the next animation frame; in single-page view there is one frame.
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
const cache = await mkdtemp(path.join(tmpdir(), 'opds-zichtkader-'));
const server = await createServer({ root, cacheDir: cache, logLevel: 'error',
  server: { host: '127.0.0.1', port: 18431, strictPort: false, hmr: false } });
let browser;
try {
  await server.listen();
  browser = await chromium.launch({ headless: true });
  const page = await browser.newPage({ viewport: { width: 1600, height: 1000 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/`, { timeout: 120000 });
  await page.waitForSelector('#tool-select', { timeout: 120000 });

  const pdf = await PDFDocument.create();
  for (let i = 1; i <= 5; i++) pdf.addPage([600, 800]).drawText(`Page ${i}`, { x: 250, y: 400, size: 30 });
  await page.evaluate(async (bytes) => {
    const { state, getActiveDocument } = await import('/js/core/state.ts');
    const { createTab } = await import('/js/ui/chrome/tabs.js');
    const { loadPDF } = await import('/js/pdf/loader.js');
    const renderer = await import('/js/pdf/renderer.js');
    const tab = createTab('/zichtkader.pdf');
    await loadPDF('/zichtkader.pdf', tab.index, new Uint8Array(bytes));
    await getActiveDocument()._annotationCompletion;
    await (await import('/js/solid/stores/leftPanelStore.js')).herstelLeftPanel({ collapsed: false, tab: 'thumbnails', breedte: 260 });
    window.zk = { state, getActiveDocument, renderer };
  }, Array.from(await pdf.save()));
  await page.waitForSelector('#thumbnails-container .thumbnail-item[data-page="5"] .thumbnail-zichtkader', { state: 'attached' });

  const volgendFrame = () => page.evaluate(() => new Promise((ok) => requestAnimationFrame(() => requestAnimationFrame(ok))));

  // What the frames should be, measured from the screen, and what they are.
  const meet = () => page.evaluate(() => {
    const c = document.getElementById('pdf-container');
    const cr = c.getBoundingClientRect();
    const venster = { l: cr.left + c.clientLeft, t: cr.top + c.clientTop, r: cr.left + c.clientLeft + c.clientWidth, b: cr.top + c.clientTop + c.clientHeight };
    const verwacht = {};
    for (const cc of document.querySelectorAll('#continuous-container .page-wrapper .canvas-container-cont')) {
      const p = Number(cc.closest('.page-wrapper').dataset.page);
      const r = cc.getBoundingClientRect();
      const l = Math.max(r.left, venster.l), t = Math.max(r.top, venster.t);
      const rr = Math.min(r.right, venster.r), b = Math.min(r.bottom, venster.b);
      if (rr > l && b > t) verwacht[p] = { x: (l - r.left) / r.width, y: (t - r.top) / r.height, w: (rr - l) / r.width, h: (b - t) / r.height };
    }
    const getoond = {};
    for (const el of document.querySelectorAll('#thumbnails-container .thumbnail-zichtkader')) {
      if (getComputedStyle(el).display === 'none') continue;
      const p = Number(el.closest('.thumbnail-item').dataset.page);
      const vak = el.parentElement.getBoundingClientRect();
      const r = el.getBoundingClientRect();
      getoond[p] = { x: (r.left - vak.left) / vak.width, y: (r.top - vak.top) / vak.height, w: r.width / vak.width, h: r.height / vak.height, vakW: vak.width, vakH: vak.height };
    }
    return { verwacht, getoond };
  });
  const gelijk = ({ verwacht, getoond }, wat) => {
    assert.deepEqual(Object.keys(getoond).sort(), Object.keys(verwacht).sort(), `${wat}: pages with a frame`);
    for (const p of Object.keys(verwacht)) {
      for (const k of ['x', 'y', 'w', 'h']) {
        // A sliver of a page still shows as a frame of its two borders (4 px).
        const px = k === 'x' || k === 'w' ? getoond[p].vakW : getoond[p].vakH;
        const smal = (k === 'w' || k === 'h') && verwacht[p][k] * px < 4 && getoond[p][k] * px <= 4.5;
        assert.ok(smal || Math.abs(getoond[p][k] - verwacht[p][k]) < 0.01, `${wat}: page ${p} ${k} ${getoond[p][k]} vs ${verwacht[p][k]}`);
      }
    }
  };

  // Continuous, zoomed in, the view across the boundary of pages 1 and 2.
  await page.evaluate(async () => {
    await window.zk.renderer.setViewMode('continuous');
    await window.zk.renderer.setZoom(1.5);
  });
  await page.waitForFunction(() => document.querySelectorAll('#continuous-container .page-wrapper').length === 5);
  await page.evaluate(() => {
    const c = document.getElementById('pdf-container');
    const p2 = document.querySelector('#continuous-container .page-wrapper[data-page="2"]');
    c.scrollTop = p2.offsetTop - c.clientHeight / 2;
  });
  await volgendFrame();
  const over = await meet();
  assert.deepEqual(Object.keys(over.verwacht).sort(), ['1', '2'], 'the view straddles pages 1 and 2');
  gelijk(over, 'straddling pages 1 and 2');

  // Scroll a step every frame: the frame is right on the very next frame.
  for (let i = 0; i < 20; i++) {
    await page.evaluate(() => { document.getElementById('pdf-container').scrollTop += 37; });
    await volgendFrame();
    gelijk(await meet(), `scroll step ${i + 1}`);
  }

  // Further down: pages 2 and 3, and page 1 loses its frame.
  await page.evaluate(() => {
    const c = document.getElementById('pdf-container');
    const p3 = document.querySelector('#continuous-container .page-wrapper[data-page="3"]');
    c.scrollTop = p3.offsetTop - c.clientHeight / 3;
  });
  await volgendFrame();
  const verder = await meet();
  assert.deepEqual(Object.keys(verder.verwacht).sort(), ['2', '3']);
  gelijk(verder, 'straddling pages 2 and 3');

  // Single page, zoomed in: one frame, on the current page.
  await page.evaluate(async () => {
    await window.zk.renderer.setViewMode('single');
    await window.zk.renderer.goToPage?.(4);
    await window.zk.renderer.setZoom(3);
  });
  await page.evaluate(() => new Promise((ok) => setTimeout(ok, 400)));
  await page.mouse.wheel(0, 200);
  await page.evaluate(() => new Promise((ok) => setTimeout(ok, 300)));
  const enkel = await page.evaluate(() => {
    const huidig = window.zk.getActiveDocument().currentPage;
    const zichtbaar = [...document.querySelectorAll('#thumbnails-container .thumbnail-zichtkader')]
      .filter((el) => getComputedStyle(el).display !== 'none')
      .map((el) => {
        const vak = el.parentElement.getBoundingClientRect();
        const r = el.getBoundingClientRect();
        return { page: Number(el.closest('.thumbnail-item').dataset.page), w: r.width / vak.width, h: r.height / vak.height };
      });
    return { huidig, zichtbaar, viewport: !!(window.__pdfViewport && window.__pdfViewport.active) };
  });
  assert.equal(enkel.zichtbaar.length, 1, 'one frame in single-page view');
  assert.equal(enkel.zichtbaar[0].page, enkel.huidig);
  assert.ok(enkel.zichtbaar[0].w < 0.9 || enkel.zichtbaar[0].h < 0.9, `zoomed in, the frame is part of the page: ${JSON.stringify(enkel.zichtbaar[0])}`);

  if (process.env.OPDS_ZICHTKADER_SCREENSHOT) await page.screenshot({ path: process.env.OPDS_ZICHTKADER_SCREENSHOT });
  assert.deepEqual(errors, []);
  console.log(JSON.stringify({ straddle: Object.keys(over.getoond), further: Object.keys(verder.getoond), single: enkel.zichtbaar[0], viewport: enkel.viewport }));
} finally {
  await browser?.close();
  await server?.close();
  await rm(cache, { recursive: true, force: true });
}
