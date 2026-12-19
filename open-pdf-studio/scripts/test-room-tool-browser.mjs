// #1545: echte lintknop, klik, hoeveelheden en één ongedaan-stap per handeling.
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { createServer } from 'vite';
import { openPdf, zetTab } from './lint-meting-hulp.mjs';
const root = fileURLToPath(new URL('../', import.meta.url));
const cache = await mkdtemp(path.join(tmpdir(), 'opds-room-'));
const server = await createServer({ root, cacheDir: cache, logLevel: 'error', server: { host: '127.0.0.1', port: 0, hmr: false } });
let browser;
try {
  await server.listen();
  browser = await chromium.launch({ headless: true });
  const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
  const errors = []; page.on('pageerror', e => errors.push(e.message));
  await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/`, { timeout: 120000 });
  await page.waitForSelector('[data-tab="view"]', { timeout: 120000 });
  await openPdf(page); await zetTab(page, 'drawing');
  await page.evaluate(async () => {
    const { getActiveDocument } = await import('/js/core/state.ts');
    const doc = getActiveDocument();
    doc.measureScale = { pixelsPerUnit: 0.1, unit: 'mm' };
    const points = [[50,50],[460,50],[460,360],[50,360]];
    doc.annotations = points.map(([startX,startY], i) => ({ id: `wall${i}`, type: 'wall', page: 1,
      startX, startY, endX: points[(i+1)%4][0], endY: points[(i+1)%4][1], dikteMm: 100,
      strokeColor: '#000000', color: '#000000', lineWidth: 1 }));
    const { redrawAnnotations } = await import('/js/annotations/rendering.js'); redrawAnnotations();
  });
  await page.locator('#dr-room').click();
  assert.equal(await page.evaluate(async () => (await import('/js/core/state.ts')).state.currentTool), 'room');
  // Werkelijke pointer-event in het PDF-canvas, geen directe mutatie of MCP-opdracht.
  const point = await page.evaluate(async () => {
    const { getActiveDocument } = await import('/js/core/state.ts');
    const doc = getActiveDocument();
    const canvas = document.querySelector('#annotation-canvas') || document.querySelector('.annotation-canvas');
    if (!canvas) throw new Error('annotation canvas missing');
    const r = canvas.getBoundingClientRect();
    return { x: r.x + 250 * doc.scale, y: r.y + 200 * doc.scale };
  });
  await page.mouse.click(point.x, point.y);
  await page.evaluate(async () => { window.__roomState = await import('/js/core/state.ts'); });
  await page.waitForFunction(() => {
    const doc = window.__roomState.getActiveDocument();
    return doc.annotations.some(a => a.opsRuimteZaad) && doc.undoStack.length === 1;
  });
  const report = await page.evaluate(async () => {
    const { getActiveDocument, state } = await import('/js/core/state.ts');
    const { undo, redo, recordBulkModify, recordPropertyChange, flushPropertyChange } = await import('/js/core/undo-manager.js');
    const { buildSchedule } = await import('/js/quantities/engine.js');
    const { plaatsRuimte } = await import('/js/plattegrond/ruimte-app.js');
    const doc = getActiveDocument();
    const snapshot = () => ({ area: doc.annotations.find(a => a.opsRuimteZaad)?.measureValue / 1e6,
      count: doc.annotations.length, stack: doc.undoStack.length,
      total: buildSchedule(doc.annotations, { categories: ['area'], fields: ['area'] }).grandTotals.area });
    const placed = snapshot();
    await plaatsRuimte(doc, 1, {x:250,y:200}); const repeat = snapshot();
    await undo(); const undone = snapshot(); await redo(); const redone = snapshot();
    const walls = doc.annotations.filter(a => a.type === 'wall'); const originals = JSON.parse(JSON.stringify(walls));
    for (const w of walls) { if(w.startX === 460) w.startX += 100; if(w.endX === 460) w.endX += 100; }
    recordBulkModify(walls, originals); const enlarged = snapshot();
    await undo(); const undoMove = snapshot(); await redo(); const redoMove = snapshot();
    const wall = doc.annotations.find(a => a.id === 'wall1');
    recordPropertyChange(wall); wall.dikteMm = 200;
    await Promise.resolve(); flushPropertyChange(); const thickness = snapshot();
    await undo(); const undoThickness = snapshot();
    // De voorbereiding heeft awaits; wisselen van actief document mag niets plaatsen.
    const before = JSON.stringify(doc.annotations);
    const pending = plaatsRuimte(doc, 1, {x:250,y:200});
    const index = state.activeDocumentIndex; state.activeDocumentIndex = -1;
    const stale = await pending; state.activeDocumentIndex = index;
    const invalid = await plaatsRuimte(doc, 1, {x:700,y:500});
    const scale = doc.measureScale; doc.measureScale = null;
    const noScale = await plaatsRuimte(doc, 1, {x:250,y:200}); doc.measureScale = scale;
    doc.pdfaCompliance = 'PDF/A-1b';
    const readOnly = await plaatsRuimte(doc, 1, {x:250,y:200}); doc.pdfaCompliance = null;
    const reloadPending = plaatsRuimte(doc, 1, {x:250,y:200});
    doc._annotationLoadId++;
    const reloaded = await reloadPending;
    return { placed, repeat, undone, redone, enlarged, undoMove, redoMove, stale, invalid, noScale, readOnly, reloaded, thickness, undoThickness,
      untouched: before === JSON.stringify(doc.annotations), tag: doc.annotations.find(a => a.symbolId === 'room-tag').params };
  });
  console.log(JSON.stringify(report, null, 2));
  for (const key of ['placed','repeat','redone','undoMove']) assert.ok(Math.abs(report[key].area-12)<1e-8, key);
  assert.equal(report.placed.count, 6); assert.equal(report.placed.stack, 1);
  assert.equal(report.repeat.stack, 1); assert.equal(report.undone.count, 4);
  for (const key of ['enlarged','redoMove']) { assert.ok(Math.abs(report[key].area-15)<1e-8,key); assert.ok(Math.abs(report[key].total-15)<1e-8,key); }
  assert.equal(report.enlarged.stack, 2);
  assert.ok(Math.abs(report.thickness.area - 14.85) < 1e-8);
  assert.ok(Math.abs(report.undoThickness.area - 15) < 1e-8);
  assert.equal(report.stale.reason, 'stale'); assert.equal(report.untouched, true);
  assert.equal(report.tag.decimalen, 2);
  assert.equal(report.invalid.reason, 'enclosure');
  assert.equal(report.noScale.reason, 'scale');
  assert.equal(report.readOnly.reason, 'stale');
  assert.equal(report.reloaded.reason, 'stale');
  if (process.argv[2]) await page.screenshot({path:process.argv[2],fullPage:true});
  assert.deepEqual(errors, []);
} finally { await browser?.close(); await server.close(); await rm(cache,{recursive:true,force:true}); }
