// Measure Area as a rectangle in two clicks (#1374) and the line style of
// dimensions after save and reopen, in the real app (Chromium).
//   node scripts/test-rechthoek-browser.mjs
import assert from 'node:assert/strict';
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { createServer } from 'vite';
import { PDFDocument, PDFName, decodePDFRawStream, degrees } from 'pdf-lib';

const root = fileURLToPath(new URL('../', import.meta.url));
process.chdir(root);
const cache = await mkdtemp(path.join(tmpdir(), 'opds-rechthoek-'));
const server = await createServer({ root, cacheDir: cache, logLevel: 'error', server: { host: '127.0.0.1', port: 18511, strictPort: false, hmr: false } });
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
  pdf.addPage([800, 900]);
  const draaid = await PDFDocument.create();
  draaid.addPage([800, 900]).setRotation(degrees(90));
  const pdfBytes = Array.from(await pdf.save());
  const draaidBytes = Array.from(await draaid.save());
  const openPdf = (naam, bytes) => page.evaluate(async ([naam, bytes]) => {
    const { state, getActiveDocument } = await import('/js/core/state.ts');
    const { createTab } = await import('/js/ui/chrome/tabs.js');
    const { loadPDF } = await import('/js/pdf/loader.js');
    const view = await import('/js/pdf/pdf-viewport.js');
    const ruimte = await import('/js/pdf/weergave-ruimte.js');
    const { setTool } = await import('/js/tools/manager.js');
    const tool = await import('/js/tools/tools/measurement-tool.js');
    const { createMeasureAreaAnnotation } = await import('/js/tools/annotation-creators.js');
    const { index } = createTab(naam);
    await loadPDF(naam, index, new Uint8Array(bytes));
    await getActiveDocument()._annotationCompletion;
    window.rt = { state, getActiveDocument, view, ruimte, setTool, tool, createMeasureAreaAnnotation };
  }, [naam, bytes]);
  await openPdf('/rechthoek.pdf', pdfBytes);
  await page.waitForTimeout(800);

  const rust = () => page.waitForTimeout(150);
  const naarClient = (x, y) => page.evaluate(([x, y]) => {
    const { getActiveDocument, view, ruimte } = window.rt;
    const doc = getActiveDocument();
    const r = document.getElementById('annotation-canvas').getBoundingClientRect();
    if (view.viewport.active && doc.filePath) { const s = view.worldToScreen(x, y); return { x: r.left + s.x, y: r.top + s.y }; }
    const w = ruimte.paginaNaarWeergave(doc.currentPage, x, y, doc);
    return { x: r.left + w.x * doc.scale, y: r.top + w.y * doc.scale };
  }, [x, y]);
  const beweeg = async (x, y) => { const c = await naarClient(x, y); await page.mouse.move(c.x - 8, c.y - 8); await page.mouse.move(c.x, c.y, { steps: 3 }); await rust(); };
  const klik = async (x, y, opties) => { await beweeg(x, y); await page.mouse.down(opties); await rust(); await page.mouse.up(opties); await rust(); };
  const sleep = async (van, naar) => {
    await beweeg(van.x, van.y);
    await page.mouse.down(); await rust();
    const b = await naarClient(naar.x, naar.y);
    await page.mouse.move(b.x - 20, b.y - 20, { steps: 4 }); await page.mouse.move(b.x, b.y, { steps: 4 }); await rust();
    await page.mouse.up(); await rust();
  };
  const metingen = () => page.evaluate(() => window.rt.getActiveDocument().annotations.filter((a) => a.type === 'measureArea')
    .map((a) => JSON.parse(JSON.stringify({ punten: a.points, tekst: a.measureText, sleutels: Object.keys(a).sort() }))));
  const kiesTool = (rechthoek) => page.evaluate((rechthoek) => {
    const t = window.rt;
    t.state.preferences.measureAreaRectangle = rechthoek;
    t.state.preferences.measureAreaDisplayUnit = 'm²';
    t.getActiveDocument().measureScale = { pixelsPerUnit: 72 / 2540, unit: 'mm' }; // 1:100
    t.setTool('measureArea');
  }, rechthoek);
  const bijna = (a, b, tol, wat) => assert.ok(Math.abs(a - b) <= tol, `${wat}: ${a} vs ${b}`);
  const B = 5400 * 72 / 2540, D = 3600 * 72 / 2540; // width and depth in page points at 1:100

  // ── Part 1: Measure Area as a rectangle ──
  assert.equal(await page.evaluate(() => window.rt.state.preferences.measureAreaRectangle), false, 'default: off (polygon workflow)');
  // The ribbon toggle flips the preference.
  const zoekKnop = async (tab, id) => {
    await page.locator(`.ribbon-tab[data-tab="${tab}"]`).click();
    // Ribbon-tabbladen worden lazy geladen; 150 ms is op een koude CI-run
    // niet genoeg. Wacht op de werkelijke knop, met een begrensde timeout.
    await page.locator(`#${id}`).waitFor({ state: 'attached', timeout: 15000 });
    return page.evaluate((id) => { const k = document.getElementById(id); return k ? { id, tekst: k.textContent.trim() } : null; }, id);
  };
  const commentKnop = await zoekKnop('comment', 'tool-measure-area-rect');
  assert.ok(commentKnop, 'the Comment tab has the rectangle toggle');
  const ribbonKnop = await zoekKnop('drawing', 'dr-area-rect');
  console.log('ribbon toggle in DOM:', JSON.stringify(ribbonKnop));
  assert.ok(ribbonKnop, 'a rectangle toggle exists in the ribbon');
  await page.evaluate((id) => document.getElementById(id).click(), ribbonKnop.id);
  assert.equal(await page.evaluate(() => window.rt.state.preferences.measureAreaRectangle), true, 'toggle turns the mode on');
  assert.equal(await page.evaluate(() => window.rt.state.currentTool), 'measureArea', 'toggle activates the tool');
  await page.evaluate((id) => document.getElementById(id).click(), ribbonKnop.id);
  assert.equal(await page.evaluate(() => window.rt.state.preferences.measureAreaRectangle), false, 'toggle turns the mode off again');

  // Two clicks: 5.40 x 3.60 m at 1:100 = 153 x 102 pt.
  await kiesTool(true);
  await klik(100, 100);
  assert.equal(await page.evaluate(() => window.rt.tool.rechthoekInAanbouw()), true, 'first corner starts a rectangle');
  await beweeg(253, 202);
  await klik(253, 202);
  let m = await metingen();
  assert.equal(m.length, 1, 'two clicks create one measureArea');
  assert.equal(m[0].punten.length, 4, 'with four points');
  // Mouse positions are whole screen pixels, so the clicked room is 19,44 m² within a pixel.
  assert.match(m[0].tekst, /19[.,][3-5]\d m²/, `label shows about 19,44 m² (${m[0].tekst})`);
  bijna(m[0].punten[0].x, 100, 1.5, 'corner 1 x'); bijna(m[0].punten[2].x, 253, 1.5, 'corner 3 x');
  bijna(m[0].punten[2].y, 202, 1.5, 'corner 3 y');
  assert.equal(await page.evaluate(() => window.rt.tool.rechthoekInAanbouw()), false, 'nothing left in progress');

  // Same creation function as the polygon mode: same keys, same label recipe.
  const poly = await page.evaluate(() => {
    const a = window.rt.createMeasureAreaAnnotation([{ x: 1, y: 1 }, { x: 154, y: 1 }, { x: 154, y: 103 }, { x: 1, y: 103 }]);
    return JSON.parse(JSON.stringify({ sleutels: Object.keys(a).sort(), tekst: a.measureText }));
  });
  assert.deepEqual(m[0].sleutels, poly.sleutels, 'same annotation properties as a polygon area');
  assert.equal(m[0].tekst.replace(/[\d.,]+/g, '#'), poly.tekst.replace(/[\d.,]+/g, '#'), 'same label shape as a polygon area');

  // Drag from corner to corner.
  await kiesTool(true);
  await sleep({ x: 300, y: 100 }, { x: 453, y: 202 });
  m = await metingen();
  assert.equal(m.length, 2, 'a drag creates a rectangle as well');
  assert.match(m[1].tekst, /19[.,][3-5]\d m²/, 'drag: about 19,44 m²');
  assert.equal(await page.evaluate(() => window.rt.tool.rechthoekInAanbouw()), false);

  // Live preview: the rectangle and its area are drawn while the pointer moves.
  await kiesTool(true);
  await klik(100, 400);
  const labels = await page.evaluate(() => { window.__lab = []; const f = CanvasRenderingContext2D.prototype.fillText; CanvasRenderingContext2D.prototype.fillText = function (t, ...r) { window.__lab.push(String(t)); return f.call(this, t, ...r); }; });
  await beweeg(253, 502);
  const live = await page.evaluate(() => window.__lab);
  assert.ok(live.some((t) => /19[.,][3-5]\d m²/.test(t)), `the preview shows the area (${JSON.stringify(live.slice(-3))})`);

  // Typed width and depth: 5400, Tab, 3600, Enter.
  await page.keyboard.type('5400'); await rust();
  await page.keyboard.press('Tab'); await rust();
  assert.equal(await page.evaluate(async () => (await import('/js/tools/type-length-input.js')).typeLengthBuffer()), '5400,', 'Tab starts the depth');
  await page.keyboard.type('3600'); await rust();
  await page.keyboard.press('Enter'); await rust();
  m = await metingen();
  assert.equal(m.length, 3, 'typed width and depth create a rectangle');
  assert.match(m[2].tekst, /19[.,]44 m²/, 'typed: 19,44 m²');
  bijna(m[2].punten[2].x - m[2].punten[0].x, B, 0.01, 'typed width');
  bijna(m[2].punten[2].y - m[2].punten[0].y, D, 0.01, 'typed depth');

  // Typed with a comma as well, towards the upper left (cursor quadrant).
  await kiesTool(true);
  await klik(500, 600);
  await beweeg(400, 500);
  await page.keyboard.type('5400,3600'); await rust();
  await page.keyboard.press('Enter'); await rust();
  m = await metingen();
  assert.equal(m.length, 4);
  bijna(m[3].punten[2].x, 500 - B, 0.01, 'typed towards the left');
  bijna(m[3].punten[2].y, 600 - D, 0.01, 'typed towards the top');

  // Escape cancels; a zero-size rectangle creates nothing.
  await kiesTool(true);
  await klik(100, 700);
  await beweeg(200, 780);
  await page.keyboard.press('Escape'); await rust();
  assert.equal((await metingen()).length, 4, 'Escape creates nothing');
  assert.equal(await page.evaluate(() => window.rt.tool.rechthoekInAanbouw()), false, 'Escape ends the rectangle');
  await kiesTool(true);
  await klik(100, 700);
  await klik(100, 700);
  await klik(100, 700);
  assert.equal((await metingen()).length, 4, 'a zero-size rectangle creates nothing');
  await page.keyboard.press('Escape'); await rust();

  // Switched off: the polygon workflow is unchanged (three clicks + Enter).
  await kiesTool(false);
  await klik(500, 100); await klik(650, 100); await klik(650, 200);
  await page.keyboard.press('Enter'); await rust();
  m = await metingen();
  assert.equal(m.length, 5, 'polygon mode still works with the toggle off');
  assert.equal(m[4].punten.length, 3);

  // Save and reopen: four editable vertices, the label and the type.
  const opgeslagen = await page.evaluate(async () => {
    const { bouwMomentopname } = await import('/js/pdf/saver.js');
    return Array.from(await bouwMomentopname(window.rt.getActiveDocument()));
  });
  await openPdf('/rechthoek-terug.pdf', opgeslagen);
  await page.waitForTimeout(600);
  m = await metingen();
  assert.equal(m.length, 5, 'all five measure areas come back');
  assert.equal(m[0].punten.length, 4, 'four vertices after reopening');
  assert.match(m[0].tekst, /19[.,][3-5]\d m²/, 'label after reopening');
  assert.match(m[2].tekst, /19[.,]44 m²/, 'typed rectangle: exactly 19,44 m² after reopening');

  // A page with /Rotate 90 in the file, also turned further by the user (view
  // rotation): the rectangle follows what the user sees, and a typed width is
  // horizontal on the SCREEN.
  await openPdf('/rechthoek-gedraaid.pdf', draaidBytes);
  await page.waitForTimeout(800);
  for (const weergave of [0, 90]) {
    if (weergave) {
      await page.evaluate(async (w) => { await (await import('/js/pdf/weergave-draaien.js')).zetWeergaveRotatie(w); }, weergave);
      await page.waitForTimeout(800);
    }
    const rot = await page.evaluate(() => window.rt.ruimte.weergaveRotatie());
    assert.equal(rot, weergave, `view rotation ${weergave}`);
    const voor = (await metingen()).length;
    await kiesTool(true);
    await klik(150, 150);
    await beweeg(300, 300);
    await klik(300, 300);
    m = await metingen();
    assert.equal(m.length, voor + 1, `/Rotate 90 + view ${weergave}: one rectangle`);
    const scherm = await page.evaluate((punten) => punten.map((p) => window.rt.ruimte.paginaNaarWeergave(1, p.x, p.y)), m[voor].punten);
    // Every side runs along a screen axis (horizontal or vertical on screen).
    for (let i = 0; i < 4; i++) {
      const p = scherm[i], q = scherm[(i + 1) % 4];
      assert.ok(Math.abs(p.x - q.x) < 0.01 || Math.abs(p.y - q.y) < 0.01, `side ${i} is axis-aligned on screen`);
    }
    await kiesTool(true);
    await klik(100, 100);
    await beweeg(250, 200);
    await page.keyboard.type('5400,3600'); await rust();
    await page.keyboard.press('Enter'); await rust();
    m = await metingen();
    assert.equal(m.length, voor + 2);
    const s2 = await page.evaluate((punten) => punten.map((p) => window.rt.ruimte.paginaNaarWeergave(1, p.x, p.y)), m[voor + 1].punten);
    bijna(Math.abs(s2[2].x - s2[0].x), B, 0.05, `view ${weergave}: typed width is horizontal on screen`);
    bijna(Math.abs(s2[2].y - s2[0].y), D, 0.05, `view ${weergave}: typed depth is vertical on screen`);
    assert.match(m[voor + 1].tekst, /19[.,]44 m²/, `view ${weergave}: typed rectangle is 19,44 m²`);
  }

  // Back to the first page for part 2.
  await openPdf('/rechthoek-deel2.pdf', pdfBytes);
  await page.waitForTimeout(600);
  console.log('Part 1 (rectangle) passed');

  // ── Part 2: line style of dimensions, two save/reopen rounds ──
  const stijlen = await page.evaluate(async () => {
    const { getActiveDocument } = await import('/js/core/state.ts');
    const { createAnnotation } = await import('/js/annotations/factory.js');
    const { bouwMomentopname } = await import('/js/pdf/saver.js');
    const { LIJNTYPEN } = await import('/js/annotations/line-types.js');
    const { createTab } = await import('/js/ui/chrome/tabs.js');
    const { loadPDF } = await import('/js/pdf/loader.js');
    const ids = LIJNTYPEN.map((t) => t.id);
    const doc = getActiveDocument();
    let n = 0;
    for (const id of ids) {
      const y = 40 + (n++) * 14;
      const basis = { page: 1, color: '#ff0000', strokeColor: '#ff0000', lineWidth: 1, borderStyle: id, subject: 'S-' + id };
      doc.annotations.push(createAnnotation({ ...basis, type: 'measureDistance', startX: 100, startY: y, endX: 300, endY: y,
        leaderStartX: 100, leaderStartY: y, leaderEndX: 300, leaderEndY: y, startHead: 'openCircle', endHead: 'openCircle', headSize: 12,
        measureText: '200', measureValue: 200 }));
      doc.annotations.push(createAnnotation({ ...basis, type: 'measurePerimeter', points: [{ x: 400, y }, { x: 500, y }, { x: 500, y: y + 6 }], measureText: '120' }));
      doc.annotations.push(createAnnotation({ ...basis, type: 'measureAngle', point1: { x: 600, y }, vertex: { x: 650, y }, point2: { x: 650, y: y + 8 }, arcRadius: 20, measureValue: 90, measureText: '90.0°' }));
      doc.annotations.push(createAnnotation({ ...basis, type: 'measureArea', points: [{ x: 700, y }, { x: 740, y }, { x: 740, y: y + 8 }, { x: 700, y: y + 8 }], measureText: '1 m²' }));
    }
    const rondes = [];
    let bytes1 = null;
    for (let r = 0; r < 2; r++) {
      const opgeslagen = await bouwMomentopname(getActiveDocument());
      bytes1 = opgeslagen;
      const { index } = createTab(`/r${r}.pdf`);
      await loadPDF(`/r${r}.pdf`, index, new Uint8Array(opgeslagen));
      await new Promise((res) => setTimeout(res, 700));
      rondes.push(getActiveDocument().annotations.filter((a) => a.type.startsWith('measure')).map((a) => `${a.type}|${a.subject}|${a.borderStyle}`));
    }
    return { ids, rondes, bytes: Array.from(bytes1) };
  });
  const d = await PDFDocument.load(new Uint8Array(stijlen.bytes));
  stijlen.ap = [];
  const annots = d.getPages()[0].node.Annots();
  for (let i = 0; i < annots.size(); i++) {
    const a = d.context.lookup(annots.get(i));
    const subj = a.get(PDFName.of('Subj'));
    const apd = a.get(PDFName.of('AP'));
    let tekst = '';
    if (apd) { const nn = d.context.lookup(d.context.lookup(apd).get(PDFName.of('N'))); try { tekst = Buffer.from(decodePDFRawStream(nn).decode()).toString('latin1'); } catch {} }
    stijlen.ap.push({ subj: subj ? subj.decodeText() : '', dash: /\[\s*[\d.][^\]]*\]\s*[\d.]+\s+d\b/.test(tekst) });
  }
  const fouten = [];
  for (const ronde of stijlen.rondes) {
    for (const regel of ronde) {
      const [type, subject, stijl] = regel.split('|');
      const id = subject.replace(/^S-/, '');
      if (stijl !== id) fouten.push(`${type} ${id} -> ${stijl}`);
    }
  }
  console.log('line-style mismatches:', fouten.length, fouten.slice(0, 12));
  const zonderDash = stijlen.ap.filter((a) => !a.dash && !/S-solid/.test(a.subj)).map((a) => a.subj);
  console.log('appearance streams without dash (non-solid):', zonderDash.length, zonderDash.slice(0, 10));
  console.log("dash AP counts", stijlen.ap.filter((a) => a.dash).length, "of", stijlen.ap.length);
  assert.deepEqual(fouten, [], 'every dimension keeps its line style after two save/reopen rounds');
  assert.deepEqual(errors, [], 'no page errors');
  console.log('OK');
} finally {
  if (browser) await browser.close();
  await server.close();
}
