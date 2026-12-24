// Three things in the real app:
//  - Shift while drawing a polyline snaps the new segment to the angle steps,
//    and Shift while dragging a vertex snaps its segment to the page axes (#1314);
//  - the "opened read-only" notice has a "Don't show this again" checkbox that
//    switches the notice off, and the preference is stored (#1317);
//  - full screen is within reach in the status bar (#1310);
//  - a release published without notes says so in the What's New window.
//   node scripts/test-round-notes-snap-browser.mjs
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
const cache = await mkdtemp(path.join(tmpdir(), 'opds-snap-notes-'));
const server = await createServer({ root, cacheDir: cache, logLevel: 'error', server: { host: '127.0.0.1', port: 18431, strictPort: false, hmr: false } });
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
  pdf.addPage([800, 600]);
  await page.evaluate(async (bytes) => {
    const { createTab } = await import('/js/ui/chrome/tabs.js');
    const { loadPDF } = await import('/js/pdf/loader.js');
    const tab = createTab('/snap.pdf');
    await loadPDF('/snap.pdf', tab.index, new Uint8Array(bytes));
    const r = await import('/js/pdf/renderer.js');
    await r.setViewMode('single');
  }, Array.from(await pdf.save()));
  await page.waitForTimeout(800);

  const tool = (naam) => page.evaluate(async (n) => (await import('/js/tools/manager.js')).setTool(n), naam);
  const lijnen = () => page.evaluate(async () => {
    const { getActiveDocument } = await import('/js/core/state.ts');
    return JSON.parse(JSON.stringify((getActiveDocument().annotations || [])
      .filter((a) => a.type === 'polyline').map((a) => ({ id: a.id, points: a.points }))));
  });
  const vak = await page.evaluate(() => {
    const b = document.getElementById('annotation-canvas').getBoundingClientRect();
    return { x: b.x, y: b.y, w: b.width, h: b.height };
  });
  const op = (fx, fy) => ({ x: vak.x + vak.w * fx, y: vak.y + vak.h * fy });

  // Draw: first point, then with Shift a point a little off the horizontal,
  // then with Shift a point a little off the vertical.
  await tool('polyline');
  const a = op(0.25, 0.4), b = op(0.55, 0.43), c = op(0.57, 0.7);
  await page.mouse.click(a.x, a.y);
  await page.keyboard.down('Shift');
  await page.mouse.move(b.x, b.y, { steps: 4 });
  await page.mouse.click(b.x, b.y);
  await page.mouse.move(c.x, c.y, { steps: 4 });
  await page.mouse.click(c.x, c.y);
  await page.keyboard.up('Shift');
  await page.keyboard.press('Enter');
  await page.waitForTimeout(300);
  let [lijn] = await lijnen();
  if (!lijn) { await page.keyboard.press('Escape'); await page.waitForTimeout(300); [lijn] = await lijnen(); }
  assert.ok(lijn, 'the polyline is there');
  const [p0, p1, p2] = lijn.points;
  assert.ok(Math.abs(p0.y - p1.y) < 0.01, `the first segment is horizontal (${p0.y} / ${p1.y})`);
  assert.ok(Math.abs(p1.x - p2.x) < 0.01, `the second segment is vertical (${p1.x} / ${p2.x})`);
  assert.ok(Math.abs(p1.x - p0.x) > 50 && Math.abs(p2.y - p1.y) > 50, 'the segments keep their length');

  // Drag the last vertex with the app's own handle code: first without
  // Shift, so it is off any axis, then with Shift to a little beside the
  // vertical through its neighbour. The segment comes back on the page axis,
  // wherever the vertex was before.
  const sleep = (dx, dy, shift) => page.evaluate(async ([dx, dy, shift]) => {
    const { getActiveDocument } = await import('/js/core/state.ts');
    const { applyResize } = await import('/js/annotations/transforms.js');
    const ann = getActiveDocument().annotations.find((a) => a.type === 'polyline');
    const origineel = JSON.parse(JSON.stringify(ann));
    applyResize(ann, 'polyline_node_2', dx, dy, origineel, shift);
    return JSON.parse(JSON.stringify(ann.points));
  }, [dx, dy, shift]);
  const scheef = await sleep(90, 40, false);
  assert.ok(Math.abs(scheef[2].x - scheef[1].x) > 20, 'without Shift the vertex moves freely');
  const recht = await sleep(-84, 100, true);
  assert.ok(Math.abs(recht[2].x - recht[1].x) < 0.01, `with Shift the dragged segment is vertical (${recht[1].x} / ${recht[2].x})`);
  assert.ok(recht[2].y > scheef[2].y + 50, 'and the vertex follows the pointer along it');

  // The pivot crosshair in the middle of a shape: a plain drag there moves
  // the shape, Alt+drag sets an own pivot.
  await tool('circle');
  const c1 = op(0.62, 0.12), c2 = op(0.74, 0.28);
  await page.mouse.move(c1.x, c1.y);
  await page.mouse.down();
  await page.mouse.move(c2.x, c2.y, { steps: 6 });
  await page.mouse.up();
  await page.waitForTimeout(300);
  await tool('select');
  const cirkel = () => page.evaluate(async () => {
    const { getActiveDocument } = await import('/js/core/state.ts');
    const d = getActiveDocument();
    const a = d.annotations.find((x) => x.type === 'circle');
    return a ? JSON.parse(JSON.stringify({ x: a.x, y: a.y, w: a.width, h: a.height, draaipunt: a.draaipunt || null, gekozen: d.selectedAnnotations?.some((s) => s.id === a.id) })) : null;
  });
  const mid = { x: (c1.x + c2.x) / 2, y: (c1.y + c2.y) / 2 };
  let voor = await cirkel();
  assert.ok(voor, 'the circle is there');
  // Select it on its outline: left, top, then the middle (a filled circle).
  const straal = (c2.x - c1.x) / 2;
  for (const p of [{ x: c1.x + 1, y: mid.y }, { x: mid.x, y: c1.y + 1 }, { x: mid.x + straal * 0.7, y: mid.y + straal * 0.7 }, mid]) {
    if ((await cirkel()).gekozen) break;
    await page.mouse.move(p.x - 30, p.y - 30);
    await page.mouse.move(p.x, p.y, { steps: 3 });
    await page.mouse.down();
    await page.mouse.up();
    await page.waitForTimeout(300);
    if (process.env.DBG) console.log('DBG klik', JSON.stringify(p), (await cirkel()).gekozen);
  }
  voor = await cirkel();
  if (process.env.DBG) console.log('DBG', JSON.stringify({ voor, c1, c2, mid, a, p0, st: await page.evaluate(async () => { const { getActiveDocument, state } = await import('/js/core/state.ts'); const d = getActiveDocument(); return { tool: state.currentTool, sel: (d.selectedAnnotations || []).map((x) => x.type), types: d.annotations.map((x) => x.type) }; }) }));
  assert.equal(voor.gekozen, true, 'the circle is selected');
  await page.mouse.move(mid.x, mid.y);
  await page.mouse.down();
  await page.mouse.move(mid.x + 60, mid.y + 30, { steps: 6 });
  await page.mouse.up();
  await page.waitForTimeout(200);
  const verplaatst = await cirkel();
  assert.ok(verplaatst.x - voor.x > 20 && verplaatst.y - voor.y > 10, `a plain drag in the middle moves the shape (${voor.x},${voor.y} -> ${verplaatst.x},${verplaatst.y})`);
  assert.equal(verplaatst.draaipunt, null, 'and leaves the pivot in the middle');
  assert.ok(Math.abs(verplaatst.w - voor.w) < 0.01, 'without resizing it');
  await page.keyboard.down('Alt');
  await page.mouse.move(mid.x + 60, mid.y + 30);
  await page.mouse.down();
  await page.mouse.move(mid.x + 80, mid.y + 40, { steps: 6 });
  await page.mouse.up();
  await page.keyboard.up('Alt');
  await page.waitForTimeout(200);
  const metPunt = await cirkel();
  assert.ok(metPunt.draaipunt, 'Alt+drag in the middle sets an own pivot');
  assert.ok(Math.abs(metPunt.x - verplaatst.x) < 0.01, 'and the shape stays where it is');

  // A polygon gets a cloud border from the properties panel, with its own arc
  // size; the vertices stay what they are (#1334).
  const veelhoek = () => page.evaluate(async () => {
    const { getActiveDocument } = await import('/js/core/state.ts');
    const a = getActiveDocument().annotations.find((x) => x.id === 'wolk-veelhoek');
    return a ? JSON.parse(JSON.stringify({ effect: a.borderEffect || null, boog: a.cloudArcSize ?? null, punten: a.points, type: a.type })) : null;
  });
  await page.evaluate(async () => {
    const { getActiveDocument } = await import('/js/core/state.ts');
    const { createAnnotation } = await import('/js/annotations/factory.js');
    const { showProperties } = await import('/js/ui/panels/properties-panel.js');
    const { redrawAnnotations } = await import('/js/annotations/rendering.js');
    const doc = getActiveDocument();
    doc.annotations.push(createAnnotation({
      id: 'wolk-veelhoek', type: 'polygon', page: 1, x: 80, y: 380, width: 240, height: 180, sides: 5,
      points: [{ x: 200, y: 380 }, { x: 320, y: 450 }, { x: 280, y: 560 }, { x: 120, y: 560 }, { x: 80, y: 450 }],
      strokeColor: '#ff0000', color: '#ff0000', lineWidth: 2,
    }));
    const ann = doc.annotations.find((x) => x.id === 'wolk-veelhoek');
    doc.selectedAnnotation = ann;
    doc.selectedAnnotations = [ann];
    showProperties(ann);
    redrawAnnotations();
  });
  await page.waitForSelector('#prop-border-effect');
  assert.equal(await page.locator('#prop-cloud-arc').count(), 0, 'no arc size while the border is straight');
  const inkt = () => page.evaluate(() => {
    const c = document.getElementById('annotation-canvas');
    const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
    let n = 0;
    for (let i = 3; i < d.length; i += 4) if (d[i] > 40) n++;
    return n;
  });
  const rechtInkt = await inkt();
  await page.selectOption('#prop-border-effect', 'cloudy');
  await page.waitForSelector('#prop-cloud-arc');
  await page.waitForTimeout(200);
  let vh = await veelhoek();
  assert.equal(vh.effect, 'cloudy');
  assert.equal(vh.type, 'polygon');
  assert.equal(vh.punten.length, 5, 'the vertices are untouched');
  assert.equal(await page.inputValue('#prop-cloud-arc'), '18', 'the standard arc size is shown');
  const wolk = await inkt();
  // The handles and the scale box of the selection count in both figures.
  assert.ok(wolk > rechtInkt + 250, `the arcs draw more outline than the straight sides (${rechtInkt} -> ${wolk})`);
  await page.fill('#prop-cloud-arc', '40');
  await page.locator('#prop-cloud-arc').blur();
  await page.waitForTimeout(200);
  vh = await veelhoek();
  assert.equal(vh.boog, 40, 'the arc size is set from the panel');
  if (process.env.OPDS_SHOT) await page.screenshot({ path: process.env.OPDS_SHOT });
  await page.selectOption('#prop-border-effect', 'none');
  await page.waitForTimeout(200);
  vh = await veelhoek();
  assert.equal(vh.effect, null, 'and the straight polygon comes back');
  assert.equal(await page.locator('#prop-cloud-arc').count(), 0);
  assert.ok(Math.abs((await inkt()) - rechtInkt) < rechtInkt * 0.05, 'drawn as it was');

  // The read-only notice: tick the checkbox and it stays away.
  const meld = () => page.evaluate(async () => {
    const { state } = await import('/js/core/state.ts');
    const { toonAlleenLezenMelding, ALLEEN_LEZEN_VOORKEUR } = await import('/js/pdf/bestand-openen.js');
    if (!toonAlleenLezenMelding(state.preferences)) return false;
    (await import('/js/solid/stores/dialogStore.js')).showMessage('report.pdf is read-only.', 'Opened read-only', { preferenceKey: ALLEEN_LEZEN_VOORKEUR });
    return true;
  });
  assert.equal(await meld(), true, 'the notice shows by default');
  await page.waitForSelector('#message-dont-show');
  await page.click('#message-dont-show');
  await page.click('.message-dialog .pref-btn-primary');
  await page.waitForTimeout(200);
  assert.equal(await page.locator('.message-dialog').count(), 0, 'the notice closes');
  assert.equal(await meld(), false, 'after ticking the checkbox the notice stays away');
  const bewaard = await page.evaluate(() => Object.values(localStorage).some((v) => typeof v === 'string' && v.includes('"showReadOnlyNotice":false')));
  assert.equal(bewaard, true, 'the choice is stored');
  // A plain message has no checkbox.
  await page.evaluate(async () => (await import('/js/solid/stores/dialogStore.js')).showMessage('Just a message'));
  await page.waitForSelector('.message-dialog');
  assert.equal(await page.locator('#message-dont-show').count(), 0, 'a plain message has no checkbox');
  await page.click('.message-dialog .pref-btn-primary');

  // A release published without notes says so instead of an empty window.
  await page.evaluate(async () => (await import('/js/solid/stores/whatsNewStore.js')).openWhatsNew({
    activeLang: 'en', loading: false, error: null,
    releases: [
      { tag: 'v9.9.2', publishedAt: '2026-11-28T00:00:00Z', bodyMarkdown: '' },
      { tag: 'v9.9.1', publishedAt: '2026-11-27T00:00:00Z', bodyMarkdown: '- A real note' },
    ],
  }));
  await page.waitForSelector('.whats-new-dialog .wn-release');
  const notes = await page.evaluate(() => [...document.querySelectorAll('.whats-new-dialog .wn-release')].map((r) => ({
    leeg: !!r.querySelector('.wn-no-notes'), tekst: r.innerText })));
  assert.equal(notes.length, 2);
  assert.equal(notes[0].leeg, true, 'the release without notes has a line saying so');
  assert.ok(notes[0].tekst.length > 'v9.9.2 28-11-2026'.length + 10, 'and that line has text');
  assert.equal(notes[1].leeg, false, 'a release with notes shows them');
  assert.ok(notes[1].tekst.includes('A real note'));
  await page.click('.whats-new-dialog .wn-close-btn');
  await page.waitForTimeout(200);

  // Full screen in the status bar.
  const knop = page.locator('#status-fullscreen');
  assert.equal(await knop.count(), 1, 'the status bar has a full-screen button');
  assert.ok((await knop.getAttribute('title')).includes('F11'), 'it names its shortcut');

  assert.deepEqual(errors, [], 'no uncaught browser errors');
  console.log('PASS: Shift snaps polyline segments while drawing and while dragging a vertex; the read-only notice can be switched off; full screen is in the status bar; a release without notes says so; a drag on the pivot crosshair moves the shape; a polygon takes a cloud border with its own arc size');
} finally {
  await browser?.close();
  await server.close();
  await rm(cache, { recursive: true, force: true });
}
