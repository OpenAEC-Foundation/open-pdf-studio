// The phone interface with touch input (#1499-#1504): one menu, a bottom bar
// that scrolls, the continuous view with its scrollbar and search, page
// bookmarks, markup with a finger, a signature that can be moved.
//   node scripts/test-mobile-interface-browser.mjs
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium, devices } from 'playwright';
import { createServer } from 'vite';
import { PDFDocument, StandardFonts } from 'pdf-lib';

const root = fileURLToPath(new URL('../', import.meta.url)); process.chdir(root);
const cache = await mkdtemp(path.join(tmpdir(), 'opds-mobile-'));
const server = await createServer({ root, cacheDir: cache, logLevel: 'error', server: { host: '127.0.0.1', port: 18377, strictPort: false, hmr: false } });
let browser;
try {
  await server.listen(); browser = await chromium.launch({ headless: true });
  const context = await browser.newContext({ ...devices['Pixel 7'], viewport: { width: 393, height: 851 } });
  const page = await context.newPage();
  const errors = []; page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/?mobile`, { timeout: 120000 });
  await page.waitForSelector('.mobile-app', { timeout: 120000 });

  const cdp = await context.newCDPSession(page);
  const touch = (type, points) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: points.map(([x, y], id) => ({ x, y, id })) });
  const swipe = async (a, b, steps = 10) => {
    await touch('touchStart', [a]);
    for (let i = 1; i <= steps; i++) {
      await touch('touchMove', [[a[0] + (b[0] - a[0]) * i / steps, a[1] + (b[1] - a[1]) * i / steps]]);
      await page.waitForTimeout(12);
    }
    await touch('touchEnd', []);
    await page.waitForTimeout(300);
  };
  const button = (id) => page.locator(`[data-knop="${id}"]`).first().click();
  const info = () => page.evaluate(async () => {
    const d = (await import('/js/core/state.ts')).getActiveDocument();
    return {
      page: d.currentPage, scale: d.scale, mode: d.viewMode, undo: d.undoStack.length,
      top: document.getElementById('pdf-container').scrollTop,
      marks: d.annotations.map((a) => ({ type: a.type, x: a.x, y: a.y, width: a.width, height: a.height })),
      bookmarks: d.bookmarks.map((b) => b.page),
    };
  });

  const pdf = await PDFDocument.create();
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  for (let i = 1; i <= 120; i++) pdf.addPage([595, 842]).drawText(i % 40 === 0 ? 'needle' : `Page ${i}`, { x: 60, y: 760, size: 30, font });
  await page.setInputFiles('input[type=file][accept*=pdf]', { name: 'test.pdf', mimeType: 'application/pdf', buffer: Buffer.from(await pdf.save()) });
  await page.waitForSelector('.mobile-bottombar'); await page.waitForTimeout(1500);

  // The bottom bar scrolls sideways under a finger.
  const bar = page.locator('.mobile-toolbar-content').first();
  const box = await bar.boundingBox();
  assert.ok(await bar.evaluate((el) => el.scrollWidth > el.clientWidth + 100), 'the bar holds more than fits');
  await swipe([330, box.y + 24], [60, box.y + 24]);
  assert.ok(await bar.evaluate((el) => el.scrollLeft) > 50, 'the bar scrolls');
  assert.equal((await info()).page, 1, 'scrolling the bar does not turn the page');

  // A swipe on the page turns it; the bookmark button marks it.
  await swipe([320, 400], [60, 405], 5); await page.waitForTimeout(600);
  assert.equal((await info()).page, 2);
  await page.click('#mobile-bookmark');
  await page.waitForFunction(async () => (await import('/js/core/state.ts')).getActiveDocument().bookmarks.length === 1);
  await page.click('#mobile-menu'); await page.click('#mobile-action-pageOverview');
  await page.waitForSelector('.mobile-overview-thumb canvas');
  await page.locator('.mobile-segment button').nth(1).click();
  assert.equal(await page.locator('.mobile-overview-cell').count(), 1, 'the filter leaves the bookmarked page');
  await page.locator('.mobile-overview-page').click();

  // Continuous view: dragging the thumb runs through the document.
  await button('viewMode'); await page.waitForTimeout(1200);
  const thumb = await page.locator('.mobile-scroll-thumb').boundingBox();
  await swipe([thumb.x + 14, thumb.y + 20], [thumb.x + 14, thumb.y + 420], 14);
  assert.ok((await info()).page > 30, 'the scrollbar reaches far into the document');
  await page.click('#mobile-find'); await page.keyboard.type('needle');
  await page.waitForFunction(() => /\/ 3$/.test(document.querySelector('.mobile-search-count')?.textContent || ''), null, { timeout: 30000 });
  const before = (await info()).page;
  await page.locator('.mobile-search .mobile-topbar-btn').last().click(); await page.waitForTimeout(900);
  assert.notEqual((await info()).page, before, 'next goes to another match');
  await page.locator('.mobile-search .mobile-topbar-btn').first().click();
  await button('viewMode'); await page.waitForTimeout(1200);

  // Drawing with a finger, and a second finger zooms without leaving ink.
  await button('markup');
  await swipe([80, 200], [250, 260]);
  assert.deepEqual((await info()).marks.map((m) => m.type), ['draw']);
  const scale = (await info()).scale;
  await touch('touchStart', [[150, 300]]); await touch('touchMove', [[160, 304]]);
  await touch('touchStart', [[160, 304], [250, 400]]);
  for (let i = 1; i <= 8; i++) { await touch('touchMove', [[160 - i * 5, 304 - i * 5], [250 + i * 5, 400 + i * 5]]); await page.waitForTimeout(16); }
  await touch('touchEnd', []); await page.waitForTimeout(900);
  assert.ok((await info()).scale > scale * 1.2, 'two fingers zoom');
  assert.equal((await info()).marks.length, 1, 'the interrupted stroke leaves nothing');
  await button('markup-done');

  // Signature: draw, place, move.
  await button('signature');
  const pad = await page.locator('.sig-draw-panel canvas').boundingBox();
  assert.ok(pad.x >= 0 && pad.x + pad.width <= 393, 'the pad fits the screen');
  await swipe([pad.x + 20, pad.y + 20], [pad.x + pad.width - 20, pad.y + pad.height - 20]);
  await page.locator('.sig-footer-right button').nth(-2).click(); await page.waitForTimeout(800);
  const placed = (await info()).marks.at(-1);
  assert.equal(placed.type, 'signature');
  const view = await page.locator('#pdf-container').boundingBox();
  const mid = [view.x + view.width / 2, view.y + view.height / 2];
  const undo = (await info()).undo;
  await swipe(mid, [mid[0] - 30, mid[1] + 60]);
  const moved = await info();
  assert.ok(moved.marks.at(-1).y > placed.y + 10, 'a finger moves the selected signature');
  assert.equal(moved.undo, undo + 1, 'moving is one undo step');

  assert.deepEqual(errors, []);
  console.log('Mobile interface works with touch');
} finally {
  await browser?.close(); await server.close();
  await rm(cache, { recursive: true, force: true });
}
