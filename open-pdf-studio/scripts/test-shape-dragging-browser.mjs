// Dragging and editing shapes in the real app (Chromium), with the mouse, the
// wheel and the keyboard:
//   Shift keeps a move horizontal or vertical (#1634),
//   the wheel scrolls and zooms during a drag (#1594),
//   a straight edge moves parallel to itself (#1380),
//   several vertices move together (#1381),
//   an area scales with the box around it (#1383),
//   several shapes scale and rotate as one figure (#1384, #1632),
//   the label of an area goes where it is dragged (#1443).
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

    // ── The label of an area measurement (#1443) ─────────────────────────
    {
      const vlak = await maak({ type: 'measureArea', page: 1, measureText: '12.00 m\u00b2', fillColor: null,
        points: [{ x: 150, y: 200 }, { x: 350, y: 200 }, { x: 350, y: 320 }, { x: 150, y: 320 }] });
      const labelBij = async (x, y, wat) => {
        const v = await lees(vlak);
        bijna(v.labelX, x, tol, `${mode}: ${wat} (x)`); bijna(v.labelY, y, tol, `${mode}: ${wat} (y)`);
        return v;
      };
      await klik({ x: 250, y: 200 });
      // The first selection loads the Format tab; the page shifts until it is there.
      await page.waitForTimeout(1000);
      await sleep({ x: 250, y: 260 }, { x: 420, y: 150 });
      let v = await labelBij(420, 150, 'the label goes where it is dragged');
      assert.deepEqual([v.points[0].x, v.points[0].y, v.measureText], [150, 200, '12.00 m\u00b2'], `${mode}: the area stays`);
      await toets('Control+z');
      assert.equal((await lees(vlak)).labelX, undefined, `${mode}: one undo puts the label back`);
      await toets('Control+y');
      await labelBij(420, 150, 'redo');
      await sleep({ x: 200, y: 300 }, { x: 220, y: 330 });
      v = await labelBij(440, 180, 'the label moves with the area');
      bijna(v.points[0].x, 170, tol, `${mode}: the area moved`);
      await toets('Control+c'); await toets('Control+v');
      const kopie = await page.evaluate((id) => {
        const k = window.sh.getActiveDocument().annotations.find((q) => q.type === 'measureArea' && q.id !== id);
        return [k.labelX - k.points[0].x, k.labelY - k.points[0].y];
      }, vlak);
      bijna(kopie[0], v.labelX - v.points[0].x, 0.01, `${mode}: a pasted copy keeps the label place`);
      bijna(kopie[1], v.labelY - v.points[0].y, 0.01, `${mode}: a pasted copy keeps the label place`);
      await page.evaluate((id) => {
        const doc = window.sh.getActiveDocument();
        doc.annotations.splice(0, doc.annotations.length, ...doc.annotations.filter((q) => q.id === id));
        doc.selectedAnnotations = []; doc.selectedAnnotation = null;
      }, vlak);
      await klik({ x: v.labelX, y: v.labelY - 4 });
      assert.deepEqual(await selectie(), [vlak], `${mode}: a click on the loose label selects its area`);
      await schoon();
    }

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
    // ── Edges, vertices and the scale box ────────────────────────────────
    await page.evaluate(() => window.sh.renderer.setZoom(1)); await rust();
    const px = 1 / (await zoom());
    const hoeken = async (id) => page.evaluate((id) => {
      const a = window.sh.getActiveDocument().annotations.find((q) => q.id === id);
      return JSON.parse(JSON.stringify(window.sh.veelhoek.veelhoekPuntenOpScherm(a) || a.points));
    }, id);
    const vlak = await maak({ type: 'measureArea', page: 1, x: 200, y: 200, width: 160, height: 120,
      points: [{ x: 200, y: 200 }, { x: 360, y: 200 }, { x: 360, y: 320 }, { x: 200, y: 320 }], measureText: '' });
    await klik({ x: 230, y: 230 });
    assert.deepEqual(await selectie(), [vlak]);
    // The right edge, 40 to the right (#1380).
    await sleep({ x: 360, y: 235 }, { x: 400, y: 255 });
    s = await lees(vlak);
    bijna(s.points[1].x, 400, tol, `${mode}: the edge follows the mouse`);
    assert.equal(s.points[1].x, s.points[2].x, `${mode}: the edge stays vertical`);
    assert.deepEqual([s.points[1].y, s.points[2].y, s.points[0].x], [200, 320, 200], `${mode}: the corners stay square`);
    const maat = s.measureValue;
    assert.ok(maat > 0, `${mode}: the measured area is updated`);
    await toets('Control+z');
    assert.equal((await lees(vlak)).points[1].x, 360, `${mode}: one undo step for the edge`);
    // A typed offset (no scale: points).
    await pak({ x: 360, y: 235 });
    await naarScherm({ x: 370, y: 236 });
    for (const c of '25') await page.keyboard.press(c);
    await page.keyboard.press('Enter'); await rust();
    await page.mouse.up(); await rust();
    s = await lees(vlak);
    const factor = await page.evaluate(async () => (await import('/js/annotations/measurement.js')).getMeasureScale(1, 360, 260).pixelsPerUnit);
    bijna(s.points[1].x, 360 + 25 * factor, 1e-6, `${mode}: the typed offset is exact`);
    await toets('Control+z');

    // Shift+click two vertices, drag one of them (#1381).
    await klik({ x: 360, y: 200 }, 'Shift');
    await klik({ x: 360, y: 320 }, 'Shift');
    assert.deepEqual(await selectie(), [vlak], `${mode}: the shape stays selected`);
    await sleep({ x: 360, y: 200 }, { x: 390, y: 230 });
    s = await lees(vlak);
    bijna(s.points[1].x, 390, tol, `${mode}: the dragged vertex`);
    bijna(s.points[2].x, 390, tol, `${mode}: the other vertex moves along`);
    bijna(s.points[2].y, 350, tol, `${mode}: over the same offset`);
    assert.deepEqual([s.points[0], s.points[3]], [{ x: 200, y: 200 }, { x: 200, y: 320 }], `${mode}: the rest stays`);
    await toets('Control+z');
    await toets('ArrowRight');
    s = await lees(vlak);
    assert.ok(s.points[1].x > 360 && s.points[2].x > 360 && s.points[0].x === 200, `${mode}: the arrow keys move the vertices`);
    await toets('Control+z');
    await toets('Escape');
    assert.deepEqual(await selectie(), [vlak], `${mode}: Escape first lets go of the vertices`);
    // A marquee over the two lower vertices, then Shift keeps them straight.
    await sleep({ x: 180, y: 345 }, { x: 385, y: 300 });
    assert.deepEqual(await selectie(), [vlak], `${mode}: the marquee picks vertices`);
    await sleep({ x: 200, y: 320 }, { x: 210, y: 360 }, 'Shift');
    s = await lees(vlak);
    assert.deepEqual([s.points[2].x, s.points[3].x, s.points[0].y], [360, 200, 200]);
    bijna(s.points[3].y, 360, tol, `${mode}: both lower vertices moved down`);
    await toets('Control+z');
    await toets('Escape');

    // The scale box, outside the vertices (#1383).
    const uit = 12 * px;
    await sleep({ x: 360 + uit, y: 320 + uit }, { x: 440 + uit, y: 350 + uit });
    s = await lees(vlak);
    bijna(s.width, 240, tol, `${mode}: corner handle x`); bijna(s.height, 150, tol, `${mode}: corner handle y`);
    await toets('Control+z');
    await page.evaluate(() => { window.sh.state.preferences.cornerHandlesKeepRatio = true; });
    await sleep({ x: 360 + uit, y: 320 + uit }, { x: 440 + uit, y: 325 + uit });
    s = await lees(vlak);
    bijna(s.width / s.height, 160 / 120, 1e-6, `${mode}: the preference keeps the ratio`);
    await page.evaluate(() => { window.sh.state.preferences.cornerHandlesKeepRatio = false; });
    await toets('Control+z');
    await sleep({ x: 200 - uit, y: 260 }, { x: 160 - uit, y: 290 });
    s = await lees(vlak);
    bijna(s.x, 160, tol, `${mode}: side handle`); assert.equal(s.height, 120, `${mode}: one direction`);
    await schoon();

    // A rotated polygon: edge, bend with Alt and a new vertex by double-click.
    const ph = await maak({ type: 'polygon', page: 1, fillColor: '#ffeeaa', points: [{ x: 200, y: 200 }, { x: 360, y: 200 }, { x: 360, y: 320 }, { x: 200, y: 320 }] });
    await page.evaluate((id) => { window.sh.getActiveDocument().annotations.find((q) => q.id === id).rotation = 30; }, ph);
    await klik({ x: 250, y: 260 });
    const h0 = await hoeken(ph);
    const deel = (a, b, t) => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
    const r = Math.PI / 6;
    const greep = deel(h0[1], h0[2], 0.3);
    await sleep(greep, { x: greep.x + 40 * Math.cos(r), y: greep.y + 40 * Math.sin(r) });
    const h1 = await hoeken(ph);
    bijna(Math.hypot(h1[1].x - h1[0].x, h1[1].y - h1[0].y), 200, tol, `${mode}: rotated polygon edge`);
    bijna(h1[3].x, h0[3].x, 1e-6, `${mode}: the opposite edge stays`);
    const op = deel(h1[0], h1[1], 0.3);
    await sleep(op, { x: op.x, y: op.y - 20 }, 'Alt');
    assert.ok((await lees(ph)).curves?.[0], `${mode}: Alt+drag still bends`);
    const zij = await naarClient(deel(h1[2], h1[3], 0.3).x, deel(h1[2], h1[3], 0.3).y);
    await page.mouse.dblclick(zij.x, zij.y); await rust();
    assert.equal((await hoeken(ph)).length, 5, `${mode}: a double-click still adds a vertex`);
    await schoon();

    // ── One box around several shapes (#1384, #1632) ─────────────────────
    const g1 = await maak({ ...doos, x: 200, y: 250, width: 80, height: 60 });
    const g2 = await maak({ type: 'polyline', page: 1, points: [{ x: 320, y: 330 }, { x: 400, y: 330 }, { x: 400, y: 410 }] });
    const g3 = await maak({ type: 'textbox', page: 1, x: 220, y: 340, width: 80, height: 40, text: 'Text', fontSize: 12, fillColor: '#ffffff' });
    const kader = () => page.evaluate(async () => {
      const m = await import('/js/annotations/groepsvak.js');
      const doc = window.sh.getActiveDocument();
      const vak = m.groepsvak(doc.selectedAnnotations);
      const { viewport } = window.sh.view;
      const s = viewport.active && doc.filePath ? viewport.zoom : doc.scale;
      return vak && { vak, midden: m.groepMidden(vak), greep: Object.fromEntries(m.groepGrepen(vak, s).map((q) => [q.type.slice(6), { x: q.x, y: q.y }])) };
    });
    await klik({ x: 210, y: 260 });
    assert.equal(await kader(), null, `${mode}: no common box around one shape`);
    await klik({ x: 360, y: 330 }, 'Shift');
    await klik({ x: 225, y: 345 }, 'Shift');
    assert.deepEqual(await selectie(), [g1, g2, g3]);
    let k = await kader();
    const drie = async () => [await lees(g1), await lees(g2), await lees(g3)];
    const eerst = await drie();
    // A corner: one factor, from the opposite corner.
    const naarHoek = { x: k.greep.br.x + k.vak.width / 2, y: k.greep.br.y + k.vak.height / 2 };
    await sleep(k.greep.br, naarHoek);
    let nu = await drie();
    const f = nu[0].width / eerst[0].width;
    bijna(f, 1.5, 0.03, `${mode}: the factor follows the mouse`);
    bijna(nu[0].height / eerst[0].height, f, 1e-6, `${mode}: the box`);
    bijna(nu[1].points[2].x - nu[1].points[0].x, 80 * f, 1e-6, `${mode}: the polyline`);
    bijna(nu[2].fontSize, 12 * f, 1e-6, `${mode}: the text`);
    bijna(nu[1].points[0].x - nu[0].x, 120 * f, 1e-6, `${mode}: the space between the shapes`);
    assert.equal(nu[0].lineWidth, eerst[0].lineWidth, `${mode}: the line width stays`);
    assert.deepEqual(await selectie(), [g1, g2, g3], `${mode}: the selection stays`);
    await toets('Control+z');
    const zelfde = async (wat) => (await drie()).forEach((q, i) => {
      for (const v of ['x', 'y', 'width', 'height', 'rotation', 'fontSize', 'points']) assert.deepEqual(q[v] ?? 0, eerst[i][v] ?? 0, `${mode} ${wat}: ${q.type} ${v}`);
    });
    await zelfde('one undo step');
    // Escape during the drag puts everything back.
    k = await kader();
    await pak(k.greep.br); await naarScherm(naarHoek); await toets('Escape'); await page.mouse.up(); await rust();
    await zelfde('Escape');
    if ((await selectie()).length !== 3) {
      await klik({ x: 210, y: 260 }); await klik({ x: 360, y: 330 }, 'Shift'); await klik({ x: 225, y: 345 }, 'Shift');
    }
    // The rotate handle: a quarter turn about the common centre.
    k = await kader();
    const straal = k.midden.cy - k.greep.rotate.y;
    await sleep(k.greep.rotate, { x: k.midden.cx + straal, y: k.midden.cy });
    nu = await drie();
    assert.deepEqual([nu[0].rotation, nu[2].rotation], [90, 90], `${mode}: both turned`);
    bijna(nu[0].x + nu[0].width / 2, k.midden.cx - (eerst[0].y + 30 - k.midden.cy), 1e-6, `${mode}: around the common centre`);
    bijna(nu[1].points[0].y, k.midden.cy + (eerst[1].points[0].x - k.midden.cx), 1e-6, `${mode}: the polyline too`);
    await toets('Control+z');
    await zelfde('one undo step for the turn');
    await schoon();
    console.log(`PASS ${mode}: one box around several shapes`);
    console.log(`PASS ${mode}: edges, vertices and the scale box`);
    console.log(`PASS ${mode}: Shift moves straight, wheel during a drag`);
  }
  for (const mode of ['single', 'continuous']) {
    await page.evaluate(async (mode) => {
      const t = window.sh;
      await t.renderer.setViewMode(mode);
      await t.renderer.setZoom(1.5);
      t.setTool('select');
      t.state.preferences.enableObjectSnap = false;
      document.activeElement?.blur();
      document.getElementById('pdf-container').scrollTop = 0;
    }, mode);
    await rust();
    const tol = 2.5 / (await zoom());

    // Paste Snippet follows the pointer without adding anything until a click (#1707).
    await page.evaluate(async () => {
      const { knipselVanVak } = await import('/js/tools/tools/vector-snippet-tool.js');
      const { zetKnipselOpKlembord } = await import('/js/annotations/vector-snippet-clipboard.js');
      const k = await knipselVanVak({ x: 25, y: 12, width: 140, height: 60 }, 1);
      if (k.fout) throw Error(k.fout);
      zetKnipselOpKlembord(k);
    });
    const plakken = async () => {
      await page.locator('[data-tab="drawing"]').click();
      await page.locator('#btn-vector-snippet-paste').click({ timeout: 5000 });
      await rust();
    };
    const aantal = () => page.evaluate(() => window.sh.getActiveDocument().annotations.length);
    await plakken();
    assert.equal(await aantal(), 0, mode + ': wait for a click');
    await naarScherm({ x: 240, y: 180 });
    await toets('Escape');
    assert.equal(await aantal(), 0, mode + ': cancel without inserting');
    await plakken();
    await naarScherm({ x: 350, y: 270 });
    await page.mouse.down(); await page.mouse.up(); await rust();
    assert.equal(await aantal(), 1);
    const [id] = await selectie();
    const a = await lees(id);
    assert.equal(a.type, 'vectorSnippet');
    bijna(a.x, 280, tol, mode + ': centred x');
    bijna(a.y, 240, tol, mode + ': centred y');
    assert.equal(a.page, 1);
    assert.equal(await page.evaluate(() => window.sh.state.currentTool), 'select');
    // Keep the pointer still near the lower edge. The document must keep
    // scrolling and the centre of the snippet must stay under the pointer.
    const r = await page.locator('#pdf-container').boundingBox();
    const p = await naarClient(350, 270);
    const y = r.y + r.height - 18;
    const scroll = () => page.evaluate(() => {
      const { view, getActiveDocument } = window.sh;
      return view.viewport.active && getActiveDocument().viewMode !== 'continuous'
        ? -view.viewport.offsetY : document.getElementById('pdf-container').scrollTop;
    });
    const voor = await scroll();
    await pak({ x: 350, y: 270 });
    await page.mouse.move(p.x, y);
    await rust();
    const na = await scroll();
    assert.ok(na > voor + 10, mode + ': keep scrolling at the edge (' + voor + ' -> ' + na + ')');
    await page.mouse.move(p.x, y - 100);
    await rust();
    await page.mouse.up();
    const eind = await scroll();
    await rust();
    assert.equal(await scroll(), eind, mode + ': stopped');
    const verplaatst = await lees(id);
    const midden = await naarClient(verplaatst.x + 70, verplaatst.y + 30);
    bijna(midden.y, y - 100, 3, mode + ': drag follows pan');
    await toets('Control+z'); // drag
    bijna((await lees(id)).y, 240, tol, mode + ': undo drag');
    await toets('Control+z');
    assert.equal(await aantal(), 0, mode + ': one undo');
    await toets('Control+y');
    assert.equal(await aantal(), 1);
    await schoon();
    if (mode === 'continuous') {
      // The configurable drawing toolbar must follow the same placement tool.
      await page.evaluate(async () => {
        const { initToolPalette, setPaletteItems } = await import('/js/solid/components/ToolPalette.jsx');
        Object.assign(window.sh.state.preferences, { toolPaletteVisible: true, toolPaletteMode: 'docked-left' });
        initToolPalette();
        setPaletteItems(['rib:btn-vector-snippet-paste']);
      });
      const paste = page.locator('.tp-docked-left:not(.tp-ext) [data-item="rib:btn-vector-snippet-paste"]');
      await paste.click({ timeout: 10000 });
      await page.waitForFunction(() => window.sh.state.currentTool === 'pasteVectorSnippet', null, { timeout: 5000 });
      assert.match(await paste.getAttribute('class'), /\bactive\b/);
      assert.equal(await aantal(), 0, 'toolbar waits for placement');
      await page.evaluate(() => {
        document.querySelector('#continuous-container .page-wrapper[data-page="2"]').scrollIntoView();
      });
      await rust();
      const doel = await naarClient(250, 190, 2);
      await page.mouse.move(doel.x, doel.y);
      await page.mouse.click(doel.x, doel.y);
      await rust();
      const tweede = await lees((await selectie())[0]);
      assert.equal(tweede.page, 2);
      assert.doesNotMatch(await paste.getAttribute('class'), /\bactive\b/);
      bijna(tweede.x, 180, tol, 'second page x');
      bijna(tweede.y, 160, tol, 'second page y');
      await schoon();
    }
    console.log('PASS ' + mode + ': vector snippet placement, edge pan and undo');
  }
  assert.deepEqual(errors, []);
  console.log('PASS no browser errors');
} finally { await browser?.close(); await server.close(); await rm(cache, { recursive: true, force: true }); }
