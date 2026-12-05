// The right mouse button in the real app (#1241): by default a drag does not
// move the sheet; with the preference on, a drag pans (single-page and
// continuous view) and a click still opens the context menu. The compare
// view follows the same preference in its own panes (#1361).
//   node scripts/test-right-button-pan-browser.mjs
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
const cache = await mkdtemp(path.join(tmpdir(), 'opds-right-pan-'));
const server = await createServer({ root, cacheDir: cache, logLevel: 'error', server: { host: '127.0.0.1', port: 18401, strictPort: false, hmr: false } });
let browser;
try {
  await server.listen();
  browser = await chromium.launch({ headless: true });
  const page = await browser.newPage({ viewport: { width: 1300, height: 800 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/`, { timeout: 120000 });
  await page.waitForSelector('[data-tab="view"]', { timeout: 120000 });
  const pdf = await PDFDocument.create();
  for (let i = 0; i < 3; i++) pdf.addPage([1200, 1600]).drawText(`Page ${i + 1}`, { x: 60, y: 1500, size: 40 });
  await page.evaluate(async (bytes) => {
    const { createTab } = await import('/js/ui/chrome/tabs.js');
    const { loadPDF } = await import('/js/pdf/loader.js');
    const tab = createTab('/right-pan.pdf');
    await loadPDF('/right-pan.pdf', tab.index, new Uint8Array(bytes));
  }, Array.from(await pdf.save()));

  const zet = (waarde) => page.evaluate(async (w) => { (await import('/js/core/state.ts')).state.preferences.rightButtonDrag = w; }, waarde);
  const modus = (m) => page.evaluate(async (m) => {
    const r = await import('/js/pdf/renderer.js');
    await r.setViewMode(m);
    await r.setZoom(2);
  }, m);
  // Where the sheet is: the scroll position, and the viewport offset when the viewport pans.
  const plek = () => page.evaluate(() => {
    const c = document.getElementById('pdf-container');
    const vp = window.__pdfViewport;
    return { x: c.scrollLeft, y: c.scrollTop, ox: vp?.active ? Math.round(vp.offsetX) : 0, oy: vp?.active ? Math.round(vp.offsetY) : 0 };
  });
  const verschoven = (a, b) => Math.abs(a.x - b.x) + Math.abs(a.y - b.y) + Math.abs(a.ox - b.ox) + Math.abs(a.oy - b.oy);
  const menuOpen = () => page.evaluate(() => [...document.querySelectorAll('.context-menu')].some((e) => getComputedStyle(e).display !== 'none' && e.getBoundingClientRect().width > 0));
  const sluitMenu = async () => { await page.keyboard.press('Escape'); await page.waitForTimeout(150); };
  const midden = async () => {
    const r = await page.evaluate(() => { const b = document.getElementById('pdf-container').getBoundingClientRect(); return { x: b.x + b.width / 2, y: b.y + b.height / 2 }; });
    return r;
  };
  async function sleepRechts(dx, dy) {
    const m = await midden();
    await page.mouse.move(m.x, m.y);
    await page.mouse.down({ button: 'right' });
    // Linux opens the context menu on the press, Windows on the release:
    // send it at the press too, so both orders are covered everywhere.
    await page.evaluate(([x, y]) => document.elementFromPoint(x, y)?.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: x, clientY: y, button: 2 })), [m.x, m.y]);
    await page.mouse.move(m.x + dx / 2, m.y + dy / 2, { steps: 4 });
    await page.mouse.move(m.x + dx, m.y + dy, { steps: 4 });
    await page.mouse.up({ button: 'right' });
    await page.waitForTimeout(300);
  }

  for (const weergave of ['continuous', 'single']) {
    await modus(weergave);
    await page.waitForTimeout(800);
    // Start somewhere in the middle, so there is room to pan both ways.
    await page.evaluate(() => { const c = document.getElementById('pdf-container'); c.scrollTop = 300; c.scrollLeft = 200; });
    await page.waitForTimeout(200);

    await zet('menu');
    const a = await plek();
    await sleepRechts(-120, -90);
    const b = await plek();
    assert.equal(verschoven(a, b), 0, `${weergave}: by default a right drag does not move the sheet`);
    await sluitMenu();

    await zet('pan');
    const c = await plek();
    await sleepRechts(-120, -90);
    const d = await plek();
    assert.ok(verschoven(c, d) > 100, `${weergave}: with the preference on a right drag pans (${JSON.stringify(c)} -> ${JSON.stringify(d)})`);
    assert.equal(await menuOpen(), false, `${weergave}: no context menu after the drag`);
    assert.equal(await page.evaluate(async () => (await import('/js/core/state.ts')).state.isPanning), false, `${weergave}: the pan ends on release`);

    // A click without a drag still opens the context menu.
    const m = await midden();
    await page.mouse.click(m.x, m.y, { button: 'right' });
    await page.waitForTimeout(300);
    assert.equal(await menuOpen(), true, `${weergave}: a right click opens the context menu`);
    await sluitMenu();
  }

  // The compare view (#1361) scrolls its own panes: a right drag pans those
  // in every mode, both panes together side by side, and the document that
  // lies underneath stays where it is.
  await page.evaluate(async (bytes) => {
    const { getActiveDocument } = await import('/js/core/state.ts');
    const { createTab } = await import('/js/ui/chrome/tabs.js');
    const { loadPDF } = await import('/js/pdf/loader.js');
    const tab = createTab('/right-pan-new.pdf');
    await loadPDF('/right-pan-new.pdf', tab.index, new Uint8Array(bytes));
    await getActiveDocument()._annotationCompletion;
    const compare = await import('/js/compare/compare-store.js');
    compare.setCompareAutoAlign(false);
    compare.startCompare({ oldFilePath: '/right-pan.pdf', newFilePath: '/right-pan-new.pdf', mode: 'side', oldPageCount: 3, newPageCount: 3 });
    window.__vergelijk = { compare, pan: await import('/js/compare/compare-pan.js') };
  }, Array.from(await pdf.save()));
  await page.waitForSelector('.compare-pane-old canvas');
  await page.waitForFunction(() => [...document.querySelectorAll('.compare-view canvas')].some((c) => c.width > 500));
  const rol = (sel) => page.evaluate((s) => [...document.querySelectorAll(s)].map((p) => ({ x: Math.round(p.scrollLeft), y: Math.round(p.scrollTop) })), sel);
  const rolVerschil = (a, b) => a.reduce((som, p, i) => som + Math.abs(p.x - b[i].x) + Math.abs(p.y - b[i].y), 0);
  // A right drag from the middle of `sel`; `halverwege` runs while the button is still down.
  async function sleepRechtsIn(sel, dx, dy, halverwege = null) {
    const m = await page.evaluate((s) => { const b = document.querySelector(s).getBoundingClientRect(); return { x: b.x + b.width / 2, y: b.y + b.height / 2 }; }, sel);
    await page.mouse.move(m.x, m.y);
    await page.mouse.down({ button: 'right' });
    await page.evaluate(([x, y]) => document.elementFromPoint(x, y)?.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: x, clientY: y, button: 2 })), [m.x, m.y]);
    await page.mouse.move(m.x + dx / 2, m.y + dy / 2, { steps: 4 });
    const tussen = halverwege ? await halverwege() : null;
    await page.mouse.move(m.x + dx, m.y + dy, { steps: 4 });
    await page.mouse.up({ button: 'right' });
    await page.waitForTimeout(300);
    return tussen;
  }
  for (const m of ['side', 'overlay', 'split']) {
    await page.evaluate((m) => { const c = window.__vergelijk.compare; c.setCompareMode(m); c.setCompareZoom(1); }, m);
    await page.waitForTimeout(700);
    const panelen = m === 'side' ? '.compare-pane' : '.compare-body';
    const paneel = m === 'side' ? '.compare-pane-new' : '.compare-body';
    await page.evaluate((s) => { const p = document.querySelector(s); p.scrollLeft = 200; p.scrollTop = 300; }, paneel);
    await page.waitForTimeout(250);
    const onder = await plek();

    await zet('menu');
    const a = await rol(panelen);
    assert.ok(a.every((p) => p.x > 100 && p.y > 200), `compare ${m}: there is room to pan (${JSON.stringify(a)})`);
    await sleepRechtsIn(paneel, -120, -90);
    assert.equal(rolVerschil(a, await rol(panelen)), 0, `compare ${m}: by default a right drag does not move the panes`);

    await zet('pan');
    const tussen = await sleepRechtsIn(paneel, -120, -90, () => page.evaluate((s) => ({
      actief: window.__vergelijk.pan.comparePanActive(),
      cursor: document.querySelector(s).style.cursor,
    }), paneel));
    assert.deepEqual(tussen, { actief: true, cursor: 'grabbing' }, `compare ${m}: the pane is being dragged`);
    const b = await rol(panelen);
    for (const [i, p] of b.entries()) {
      assert.ok(Math.abs(p.x - a[i].x - 120) <= 3 && Math.abs(p.y - a[i].y - 90) <= 3,
        `compare ${m}: pane ${i} follows the right drag (${JSON.stringify(a[i])} -> ${JSON.stringify(p)})`);
    }
    assert.deepEqual(await page.evaluate((s) => ({
      actief: window.__vergelijk.pan.comparePanActive(),
      cursor: document.querySelector(s).style.cursor,
    }), paneel), { actief: false, cursor: '' }, `compare ${m}: the pan ends on release`);
    assert.equal(await menuOpen(), false, `compare ${m}: no context menu after the drag`);

    // A click without a drag, and a drag that starts on the toolbar, move nothing.
    const box = await page.locator(paneel).boundingBox();
    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2, { button: 'right' });
    await page.waitForTimeout(200);
    await sleepRechtsIn('.compare-toolbar', -120, 60);
    assert.equal(rolVerschil(b, await rol(panelen)), 0, `compare ${m}: a right click and a drag on the toolbar move nothing`);
    assert.equal(verschoven(onder, await plek()), 0, `compare ${m}: the document underneath stays where it is`);
    // (No Escape here to close a menu: Escape closes the compare view.)
    assert.equal(await menuOpen(), false, `compare ${m}: a right click opens no menu of the document underneath`);
  }
  await page.evaluate(() => window.__vergelijk.compare.exitCompare());
  await page.waitForTimeout(300);

  // The preference is saved with the others.
  await zet('pan');
  const bewaard = await page.evaluate(async () => {
    await (await import('/js/core/preferences.js')).savePreferences();
    return Object.values(localStorage).some((v) => typeof v === 'string' && v.includes('"rightButtonDrag":"pan"'));
  });
  assert.equal(bewaard, true, 'the preference is stored');
  assert.deepEqual(errors, [], 'no uncaught browser errors');
  console.log('PASS: right button default unchanged; with the preference a drag pans in both views and in the compare view (side by side, overlay, split line), a click keeps the menu, and the choice is saved');
} finally {
  await browser?.close();
  await server.close();
  await rm(cache, { recursive: true, force: true });
}
