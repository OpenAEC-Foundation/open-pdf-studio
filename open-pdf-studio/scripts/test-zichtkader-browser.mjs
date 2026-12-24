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

  // ── Moving the view with the frame (#1591) ──
  const kader = (p) => page.evaluate((p) => {
    const el = document.querySelector(`#thumbnails-container .thumbnail-item[data-page="${p}"] .thumbnail-zichtkader`);
    const vak = el.parentElement.getBoundingClientRect(), r = el.getBoundingClientRect();
    return { x: r.left, y: r.top, w: r.width, h: r.height, vak: { x: vak.left, y: vak.top, w: vak.width, h: vak.height } };
  }, p);
  const stand = () => page.evaluate(() => { const d = window.zk.getActiveDocument(); return { page: d.currentPage, scale: d.scale, zoom: window.__pdfViewport?.active ? window.__pdfViewport.zoom : null, pages: d.pdfDoc.numPages }; });
  const wacht = () => page.waitForTimeout(400);
  const sleepKader = async (p, wat) => {
    await page.evaluate((p) => document.querySelector(`#thumbnails-container .thumbnail-item[data-page="${p}"]`).scrollIntoView({ block: 'nearest' }), p);
    await wacht();
    const voor = await stand();
    for (const [naarX, naarY] of [[0, 0], [1, 1]]) {
      const k = await kader(p);
      await page.mouse.move(k.x + k.w / 2, k.y + k.h / 2);
      await page.mouse.down();
      await page.mouse.move(k.vak.x + k.vak.w / 2, k.vak.y + k.vak.h / 2, { steps: 5 });
      await page.mouse.move(k.vak.x + naarX * k.vak.w * 1.2, k.vak.y + naarY * k.vak.h * 1.2, { steps: 8 });
      await page.mouse.up();
      await wacht();
      const na = await kader(p);
      const randX = naarX ? na.vak.x + na.vak.w - (na.x + na.w) : na.x - na.vak.x;
      const randY = naarY ? na.vak.y + na.vak.h - (na.y + na.h) : na.y - na.vak.y;
      assert.ok(Math.abs(randX) < 2 && Math.abs(randY) < 2, `${wat}: the corner ${naarX},${naarY} is in view (${randX}, ${randY})`);
    }
    assert.deepEqual(await stand(), voor, `${wat}: the same page and zoom`);
  };
  await sleepKader(enkel.huidig, 'single page');
  // A click in the thumbnail: that point in the middle.
  let k = await kader(enkel.huidig);
  await page.mouse.click(k.vak.x + k.vak.w * 0.4, k.vak.y + k.vak.h * 0.45);
  await wacht();
  k = await kader(enkel.huidig);
  assert.ok(Math.abs((k.x + k.w / 2 - k.vak.x) / k.vak.w - 0.4) < 0.03, 'the point is in the middle');
  assert.ok(Math.abs((k.y + k.h / 2 - k.vak.y) / k.vak.h - 0.45) < 0.03);

  await page.evaluate(async () => { await window.zk.renderer.setViewMode('continuous'); await window.zk.renderer.setZoom(3); });
  await wacht();
  const huidig = (await stand()).page;
  await page.evaluate((p) => { const c = document.getElementById('pdf-container'); c.scrollTop = document.querySelector(`#continuous-container .page-wrapper[data-page="${p}"]`).offsetTop + 300; }, huidig);
  await wacht();
  await sleepKader(huidig, 'continuous');

  // Dragging a thumbnail outside the frame still moves the page.
  await page.evaluate(async () => { await window.zk.renderer.setViewMode('single'); });
  await wacht();
  const vakVan = (p) => page.evaluate((p) => { const r = document.querySelector(`#thumbnails-container .thumbnail-item[data-page="${p}"]`).getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height }; }, p);
  await page.evaluate(() => { document.getElementById('thumbnails-container').scrollTop = 0; });
  const v1 = await vakVan(1), v2 = await vakVan(2);
  await page.mouse.move(v1.x + v1.w / 2, v1.y + v1.h - 8);
  await page.mouse.down();
  await page.mouse.move(v2.x + v2.w - 4, v2.y + v2.h - 6, { steps: 8 });
  await page.mouse.up();
  await page.waitForTimeout(1500);
  assert.match(await page.evaluate(async () => {
    const p = await window.zk.getActiveDocument().pdfDoc.getPage(1);
    return (await p.getTextContent()).items.map((i) => i.str).join('');
  }), /Page 2/, 'page 1 moved behind page 2');

  // ── Ctrl + wheel over the thumbnails: their size (#1590) ──
  const tegel = () => page.evaluate(() => {
    const el = document.querySelector('#thumbnails-container .thumbnail-item[data-page="3"]');
    const r = el.getBoundingClientRect();
    return { x: r.left, y: r.top, w: r.width, h: r.height, kolommen: Number(document.getElementById('thumbnail-columns')?.value || 1) };
  });
  const zoomVoor = await stand();
  const t0 = await tegel();
  await page.mouse.move(t0.x + t0.w / 2, t0.y + t0.h / 2);
  await page.keyboard.down('Control');
  for (let i = 0; i < 3; i++) await page.mouse.wheel(0, -100);
  await page.keyboard.up('Control');
  await wacht();
  const t1 = await tegel();
  assert.ok(t1.w > t0.w * 1.25, `larger: ${t0.w} -> ${t1.w}`);
  assert.ok(t1.kolommen < t0.kolommen, `fewer columns: ${t0.kolommen} -> ${t1.kolommen}, and the slider shows it`);
  assert.deepEqual(await stand(), zoomVoor, 'the page did not zoom');
  await page.mouse.wheel(0, 60);
  await wacht();
  assert.equal((await tegel()).w, t1.w, 'the plain wheel scrolls');

  if (process.env.OPDS_ZICHTKADER_SCREENSHOT) await page.screenshot({ path: process.env.OPDS_ZICHTKADER_SCREENSHOT });
  assert.deepEqual(errors, []);
  console.log(JSON.stringify({ straddle: Object.keys(over.getoond), further: Object.keys(verder.getoond), single: enkel.zichtbaar[0], viewport: enkel.viewport }));
} finally {
  await browser?.close();
  await server?.close();
  await rm(cache, { recursive: true, force: true });
}
