// Rotating a polyline and a freehand drawing in the real app (#1445):
//  - the selection shows the rotate handle,
//  - the Rotation field in the Properties panel turns the points (relative,
//    the field is back at 0 afterwards),
//  - Arrange > Rotate turns the strokes of a freehand drawing, not only its box.
//   node scripts/test-rotate-polyline-freehand-browser.mjs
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
const cache = await mkdtemp(path.join(tmpdir(), 'opds-rotate-pts-'));
const server = await createServer({ root, cacheDir: cache, logLevel: 'error', server: { host: '127.0.0.1', port: 18481, strictPort: false, hmr: false } });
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
  pdf.addPage([842, 595]);
  const bytes = Array.from(await pdf.save());
  await page.evaluate(async (bytes) => {
    const { createTab } = await import('/js/ui/chrome/tabs.js');
    const { loadPDF } = await import('/js/pdf/loader.js');
    const { index } = createTab('/draai.pdf');
    await loadPDF('/draai.pdf', index, new Uint8Array(bytes));
  }, bytes);
  await page.waitForTimeout(800);

  await page.evaluate(async () => {
    const { getActiveDocument } = await import('/js/core/state.ts');
    const { createAnnotation } = await import('/js/annotations/factory.js');
    const { redrawAnnotations } = await import('/js/annotations/rendering.js');
    const doc = getActiveDocument();
    doc.annotations.push(createAnnotation({
      id: 'pl-1', type: 'polyline', page: 1, color: '#ff0000', strokeColor: '#ff0000', lineWidth: 2,
      points: [{ x: 100, y: 100 }, { x: 200, y: 100 }, { x: 200, y: 200 }],
      curves: [{ c1x: 20, c1y: 0, c2x: -20, c2y: 0 }, null],
      startHead: 'none', endHead: 'openArrow',
    }));
    doc.annotations.push(createAnnotation({
      id: 'dr-1', type: 'draw', page: 1, color: '#0000ff', strokeColor: '#0000ff', lineWidth: 3,
      path: [{ x: 300, y: 100 }, { x: 380, y: 100 }, { x: 380, y: 130 }, { x: 460, y: 180 }, { x: 420, y: 260 }],
      strokeStarts: [2],
      pressures: [0.2, 0.4, 0.6, 0.8, 1],
    }));
    doc.annotations.push(createAnnotation({
      id: 'bx-1', type: 'box', page: 1, x: 500, y: 100, width: 80, height: 40, color: '#00aa00', strokeColor: '#00aa00', lineWidth: 2,
    }));
    redrawAnnotations();
  });

  const kies = (id) => page.evaluate(async (id) => {
    const { getActiveDocument } = await import('/js/core/state.ts');
    const { showProperties } = await import('/js/ui/panels/properties-panel.js');
    const doc = getActiveDocument();
    const ann = doc.annotations.find((a) => a.id === id);
    doc.selectedAnnotation = ann;
    doc.selectedAnnotations = [ann];
    showProperties(ann);
  }, id);
  const lees = (id) => page.evaluate(async (id) => {
    const { getActiveDocument } = await import('/js/core/state.ts');
    const a = getActiveDocument().annotations.find((x) => x.id === id);
    return JSON.parse(JSON.stringify(a));
  }, id);
  const heeftGreep = (id) => page.evaluate(async (id) => {
    const { getActiveDocument } = await import('/js/core/state.ts');
    const { getAnnotationHandles } = await import('/js/annotations/handles.js');
    const a = getActiveDocument().annotations.find((x) => x.id === id);
    return getAnnotationHandles(a, 1).some((h) => h.type === 'rotate');
  }, id);
  const bijna = (a, b, wat) => assert.ok(Math.abs(a - b) < 1e-6, `${wat}: ${a} != ${b}`);
  const draai = (p, c, graden) => {
    const r = graden * Math.PI / 180;
    const dx = p.x - c.x, dy = p.y - c.y;
    return { x: c.x + dx * Math.cos(r) - dy * Math.sin(r), y: c.y + dx * Math.sin(r) + dy * Math.cos(r) };
  };
  const midden = (pts) => {
    const xs = pts.map((p) => p.x), ys = pts.map((p) => p.y);
    return { x: (Math.min(...xs) + Math.max(...xs)) / 2, y: (Math.min(...ys) + Math.max(...ys)) / 2 };
  };

  // 1. The rotate handle exists for both (and still for a box).
  assert.equal(await heeftGreep('pl-1'), true, 'a polyline has the rotate handle');
  assert.equal(await heeftGreep('dr-1'), true, 'a freehand drawing has the rotate handle');
  assert.equal(await heeftGreep('bx-1'), true, 'a box still has the rotate handle');

  // The label is "Rotation" or "Rotatie" depending on the app language.
  const veld = () => page.locator('.property-group:has(> label:text-matches("^(Rotation|Rotatie)$")) .pref-combo-input');

  // 2. The Rotation field: visible for both, typing 30 + Enter turns the points once.
  for (const [id, sleutel] of [['pl-1', 'points'], ['dr-1', 'path']]) {
    await kies(id);
    await page.waitForTimeout(200);
    assert.equal(await veld().count(), 1, `${id}: the Rotation field is visible`);
    const voor = await lees(id);
    const c = midden(voor[sleutel]);
    await veld().click();
    await veld().fill('');
    await veld().pressSequentially('30');
    await veld().press('Enter');
    await page.waitForTimeout(250);
    const na = await lees(id);
    voor[sleutel].forEach((p, i) => {
      const w = draai(p, c, 30);
      bijna(na[sleutel][i].x, w.x, `${id} x${i} after typing 30`);
      bijna(na[sleutel][i].y, w.y, `${id} y${i} after typing 30`);
    });
    assert.ok(!na.rotation, `${id}: no stored rotation appears`);
    assert.equal(await veld().inputValue(), '0', `${id}: the field is back at 0`);
    if (id === 'pl-1') {
      // The curve turned with the points, the arrow head stayed.
      const k = draai({ x: voor.curves[0].c1x, y: voor.curves[0].c1y }, { x: 0, y: 0 }, 30);
      bijna(na.curves[0].c1x, k.x, 'curve control point x');
      bijna(na.curves[0].c1y, k.y, 'curve control point y');
      assert.equal(na.endHead, 'openArrow', 'the arrow head stays');
    } else {
      assert.deepEqual(na.strokeStarts, [2], 'stroke starts unchanged');
      assert.deepEqual(na.pressures, voor.pressures, 'pressure data unchanged');
    }
  }

  // 3. Arrange > Rotate turns the strokes of a freehand drawing.
  await kies('dr-1');
  await page.click('.ribbon-tab[data-tab="arrange"]');
  await page.waitForSelector('#arr-rotate-cw', { state: 'attached' });
  const voorDraw = await lees('dr-1');
  const cDraw = midden(voorDraw.path);
  await page.$eval('#arr-rotate-cw', (b) => b.click());
  await page.waitForTimeout(250);
  const naCw = await lees('dr-1');
  voorDraw.path.forEach((p, i) => {
    const w = draai(p, cDraw, 90);
    bijna(naCw.path[i].x, w.x, `drawing x${i} after rotate 90`);
    bijna(naCw.path[i].y, w.y, `drawing y${i} after rotate 90`);
  });
  await page.$eval('#arr-rotate-180', (b) => b.click());
  await page.waitForTimeout(250);
  const na180 = await lees('dr-1');
  naCw.path.forEach((p, i) => {
    const w = draai(p, midden(naCw.path), 180);
    bijna(na180.path[i].x, w.x, `drawing x${i} after rotate 180`);
    bijna(na180.path[i].y, w.y, `drawing y${i} after rotate 180`);
  });

  // 4. A locked polyline does not turn from Arrange.
  await page.evaluate(async () => {
    const { getActiveDocument } = await import('/js/core/state.ts');
    getActiveDocument().annotations.find((a) => a.id === 'pl-1').locked = true;
  });
  const slot = await lees('pl-1');
  await kies('pl-1');
  await page.click('.ribbon-tab[data-tab="arrange"]');
  await page.waitForSelector('#arr-rotate-cw', { state: 'attached' });
  await page.$eval('#arr-rotate-cw', (b) => b.click());
  await page.waitForTimeout(200);
  assert.deepEqual((await lees('pl-1')).points, slot.points, 'a locked polyline does not rotate');

  assert.deepEqual(errors, [], 'no page errors');
  console.log('OK: a polyline and a freehand drawing rotate: handle present, Rotation field and Arrange');
} finally {
  if (browser) await browser.close();
  await server.close();
  await rm(cache, { recursive: true, force: true }).catch(() => {});
}
