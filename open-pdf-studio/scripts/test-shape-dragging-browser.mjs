// Dragging and editing shapes in the real app (Chromium), with the mouse, the
// wheel and the keyboard:
//   Shift keeps a move horizontal or vertical (#1634),
//   the wheel scrolls and zooms during a drag (#1594).
// In the single page view and in the continuous view.
//   node scripts/test-shape-dragging-browser.mjs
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
const cache = await mkdtemp(path.join(tmpdir(), 'opds-shapes-'));
const server = await createServer({ root, cacheDir: cache, logLevel: 'error', server: { host: '127.0.0.1', port: 0, strictPort: false, hmr: false } });
let browser;
try {
  await server.listen();
  browser = await chromium.launch({ headless: true });
  const page = await browser.newPage({ viewport: { width: 1700, height: 1000 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/`, { timeout: 120000 });
  await page.waitForSelector('#tool-select', { timeout: 120000 });

  const pdf = await PDFDocument.create();
  for (let i = 0; i < 2; i++) pdf.addPage([800, 900]).drawText(`Shape test ${i + 1}`, { x: 40, y: 860 });
  await page.evaluate(async (bytes) => {
    const { state, getActiveDocument } = await import('/js/core/state.ts');
    const { createTab } = await import('/js/ui/chrome/tabs.js');
    const { loadPDF } = await import('/js/pdf/loader.js');
    const renderer = await import('/js/pdf/renderer.js');
    const view = await import('/js/pdf/pdf-viewport.js');
    const ruimte = await import('/js/pdf/weergave-ruimte.js');
    const { setTool } = await import('/js/tools/manager.js');
    const { createAnnotation } = await import('/js/annotations/factory.js');
    const rendering = await import('/js/annotations/rendering.js');
    const vorm = await import('/js/annotations/curve-shape.js');
    const pad = await import('/js/annotations/curve-path.js');
    const veelhoek = await import('/js/annotations/veelhoek-punten.js');
    const i18n = (await import('/js/i18n/config.js')).default;
    const tab = createTab('/shape-test.pdf');
    await loadPDF('/shape-test.pdf', tab.index, new Uint8Array(bytes));
    await getActiveDocument()._annotationCompletion;
    window.sh = { state, getActiveDocument, renderer, view, ruimte, setTool, createAnnotation, rendering, vorm, pad, veelhoek, i18n };
  }, Array.from(await pdf.save()));

  const rust = () => page.waitForTimeout(250);
  // A page point (page units, y down) as a client position.
  let naarClient = (x, y, pagina = 1) => page.evaluate(([x, y, pagina]) => {
    const { getActiveDocument, view, ruimte } = window.sh;
    const doc = getActiveDocument();
    if (doc.viewMode === 'continuous') {
      const el = document.querySelector(`#continuous-container .canvas-container-cont[data-page="${pagina}"]`)
        || [...document.querySelectorAll('#continuous-container .page-wrapper .canvas-container-cont')][pagina - 1];
      const r = el.getBoundingClientRect();
      const w = ruimte.paginaNaarWeergave(pagina, x, y, doc);
      return { x: r.left + w.x * doc.scale, y: r.top + w.y * doc.scale };
    }
    const r = document.getElementById('annotation-canvas').getBoundingClientRect();
    if (view.viewport.active && doc.filePath) {
      const s = view.worldToScreen(x, y);
      return { x: r.left + s.x, y: r.top + s.y };
    }
    const w = ruimte.paginaNaarWeergave(doc.currentPage, x, y, doc);
    return { x: r.left + w.x * doc.scale, y: r.top + w.y * doc.scale };
  }, [x, y, pagina]);
  const maak = (props) => page.evaluate((props) => {
    const t = window.sh;
    const doc = t.getActiveDocument();
    const extra = props.type === 'polygon' ? t.veelhoek.veelhoekUitPunten(props.points) : {};
    const ann = t.createAnnotation({ color: '#cc0000', strokeColor: '#cc0000', lineWidth: 2, opacity: 1, ...props, ...extra });
    doc.annotations.push(ann);
    if (doc.viewMode === 'continuous') t.rendering.redrawContinuous(); else t.rendering.redrawAnnotations();
    return ann.id;
  }, props);
  const lees = (id) => page.evaluate((id) => {
    const a = window.sh.getActiveDocument().annotations.find((q) => q.id === id);
    return a ? JSON.parse(JSON.stringify(a)) : null;
  }, id);
  const selectie = () => page.evaluate(() => window.sh.getActiveDocument().selectedAnnotations.map((a) => a.id));
  const zoom = () => page.evaluate(() => {
    const t = window.sh; const doc = t.getActiveDocument();
    return t.view.viewport.active && doc.filePath ? t.view.viewport.zoom : doc.scale;
  });
  const naarScherm = async (p) => { const c = await naarClient(p.x, p.y); await page.mouse.move(c.x, c.y, { steps: 4 }); await rust(); };
  const pak = async (p) => { const c = await naarClient(p.x, p.y); await page.mouse.move(c.x, c.y); await page.mouse.down(); };
  const sleep = async (van, naar, toets) => {
    if (toets) await page.keyboard.down(toets);
    await pak(van);
    await naarScherm({ x: (van.x + naar.x) / 2, y: (van.y + naar.y) / 2 });
    await naarScherm(naar);
    await page.mouse.up();
    if (toets) await page.keyboard.up(toets);
    await rust();
  };
  const klik = async (p, toets) => { const c = await naarClient(p.x, p.y); if (toets) await page.keyboard.down(toets); await page.mouse.click(c.x, c.y); if (toets) await page.keyboard.up(toets); await rust(); };
  const toets = async (t) => { await page.keyboard.press(t); await rust(); };
  const schoon = () => page.evaluate(() => {
    const t = window.sh; const doc = t.getActiveDocument();
    doc.selectedAnnotations = []; doc.selectedAnnotation = null;
    doc.annotations.splice(0, doc.annotations.length);
    if (doc.viewMode === 'continuous') t.rendering.redrawContinuous(); else t.rendering.redrawAnnotations();
  });
  const bijna = (a, b, tol, wat) => assert.ok(Math.abs(a - b) <= tol, `${wat}: ${a} vs ${b}`);

  for (const mode of ['single', 'continuous']) {
    await page.evaluate(async (mode) => {
      const t = window.sh;
      await t.renderer.setViewMode(mode);
      await t.renderer.setZoom(1);
      t.setTool('select');
      t.state.preferences.enableObjectSnap = false;
      document.activeElement?.blur();
      document.getElementById('pdf-container').scrollTop = 0;
    }, mode);
    await rust();
    const tol = 2.5 / (await zoom());

    // ── Shift keeps a move straight (#1634) ──────────────────────────────
    const doos = { type: 'box', page: 1, width: 80, height: 60, fillColor: '#ffeeaa' };
    const a = await maak({ ...doos, x: 100, y: 200 });
    const b = await maak({ ...doos, x: 300, y: 200 });
    await sleep({ x: 125, y: 215 }, { x: 185, y: 232 }, 'Shift');
    let s = await lees(a);
    bijna(s.x, 160, tol, `${mode}: Shift+drag on an unselected shape moves it`);
    assert.equal(s.y, 200, `${mode}: the other axis stays exactly the same`);
    assert.deepEqual(await selectie(), [a]);
    await toets('Control+z');
    assert.equal((await lees(a)).x, 100, `${mode}: one undo step`);
    // Shift during the drag, released again: free.
    await pak({ x: 125, y: 215 });
    await naarScherm({ x: 145, y: 275 });
    bijna((await lees(a)).x, 120, tol, `${mode}: free without Shift`);
    await page.keyboard.down('Shift'); await rust();
    s = await lees(a);
    assert.equal(s.x, 100, `${mode}: Shift works without moving the mouse`);
    bijna(s.y, 260, tol, `${mode}: along the largest axis`);
    await page.keyboard.up('Shift'); await rust();
    bijna((await lees(a)).x, 120, tol, `${mode}: releasing Shift frees the move`);
    await page.mouse.up(); await rust();
    await toets('Control+z');
    // Shift+click still toggles; Shift+drag moves the whole selection.
    await klik({ x: 125, y: 215 });
    await klik({ x: 325, y: 215 }, 'Shift');
    assert.deepEqual(await selectie(), [a, b], `${mode}: Shift+click adds`);
    await sleep({ x: 325, y: 215 }, { x: 330, y: 275 }, 'Shift');
    assert.deepEqual(await selectie(), [a, b], `${mode}: Shift+drag keeps the selection`);
    for (const [id, x] of [[a, 100], [b, 300]]) {
      s = await lees(id);
      assert.equal(s.x, x); bijna(s.y, 260, tol, `${mode}: both move down`);
    }
    await toets('Control+z');
    await klik({ x: 325, y: 215 }, 'Shift');
    assert.deepEqual(await selectie(), [a], `${mode}: Shift+click removes`);
    await schoon();

    // ── The wheel during a drag (#1594) ──────────────────────────────────
    await page.evaluate(() => window.sh.renderer.setZoom(2)); await rust();
    const c = await maak({ ...doos, x: 200, y: 200 });
    await pak({ x: 215, y: 215 });
    await naarScherm({ x: 235, y: 225 });
    const muis = await naarClient(235, 225);
    const onderMuis = async (wat) => {
      // The grabbed point of the shape lies under the resting mouse.
      const q = await lees(c);
      const p = await naarClient(q.x + 15, q.y + 15);
      bijna(p.x, muis.x, 1.5, `${mode} ${wat}: x under the mouse`);
      bijna(p.y, muis.y, 1.5, `${mode} ${wat}: y under the mouse`);
      return q;
    };
    let voor = await onderMuis('before');
    await page.mouse.wheel(0, 120); await page.waitForTimeout(500);
    let na = await onderMuis('after scrolling');
    assert.ok(na.y > voor.y + 20, `${mode}: scrolling carries the shape along the page`);
    await page.keyboard.down('Control'); await page.mouse.wheel(0, -120); await page.keyboard.up('Control');
    await page.waitForTimeout(600);
    await onderMuis('after zooming');
    await page.mouse.up(); await rust();
    await toets('Control+z');
    s = await lees(c);
    assert.deepEqual([s.x, s.y], [200, 200], `${mode}: one undo step for the whole drag`);
    await schoon();
    console.log(`PASS ${mode}: Shift moves straight, wheel during a drag`);
  }
  assert.deepEqual(errors, []);
  console.log('PASS no browser errors');
} finally { await browser?.close(); await server.close(); await rm(cache, { recursive: true, force: true }); }
