// The item list in the real app (issues 1401/1589): items made in the Items
// window, a count group, an area and a length linked to them, the estimate on
// screen, an own price for one marker and its undo, save and reopen, the copy
// without prices, and a CSV with a changed price; then markups, pages and a
// tool set item taking their item to another document, and deleting a used item.
//   node scripts/test-item-list-browser.mjs [screenshot-folder]
import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { createServer } from 'vite';
import { PDFDocument } from 'pdf-lib';

const shots = process.argv[2] ? path.resolve(process.argv[2]) : null;
const root = fileURLToPath(new URL('../', import.meta.url));
process.chdir(root);
const cache = await mkdtemp(path.join(tmpdir(), 'opds-items-'));
const server = await createServer({ root, cacheDir: cache, logLevel: 'error', server: { host: '127.0.0.1', port: 18493, strictPort: false, hmr: false } });
let browser;
let stap = 'start';
try {
  await server.listen();
  browser = await chromium.launch({ headless: true });
  const page = await browser.newPage({ viewport: { width: 1500, height: 900 }, locale: 'en-US' });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') console.log('console:', m.text().slice(0, 300)); });
  await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/`, { timeout: 120000 });
  await page.waitForSelector('[data-tab="view"]', { timeout: 120000 });

  const pdf = await PDFDocument.create();
  pdf.addPage([842, 595]);
  const open = (bytes, name) => page.evaluate(async ({ bytes, name }) => {
    const { createTab } = await import('/js/ui/chrome/tabs.js');
    const { loadPDF } = await import('/js/pdf/loader.js');
    const { index } = createTab(`/${name}`);
    await loadPDF(`/${name}`, index, new Uint8Array(bytes));
  }, { bytes, name });
  await open(Array.from(await pdf.save()), 'items.pdf');
  await page.waitForTimeout(1000);

  // ── Items made in the window ──
  stap = 'open the Items window';
  await page.click('[data-panel="schedules"], .left-panel-tab[data-panel-id="schedules"]').catch(async () => {
    await page.evaluate(async () => (await import('/js/solid/stores/leftPanelStore.js')).switchToLeftPanelTab('schedules'));
  });
  await page.click('#schedules-items');
  await page.waitForSelector('#items-add');
  const item = async (code, description, unit, price) => {
    const rows = await page.locator('#items-table tbody tr').count();
    await page.click('#items-add');
    await page.waitForFunction((n) => document.querySelectorAll('#items-table tbody tr').length === n + 1, rows);
    const row = page.locator('#items-table tbody tr').nth(rows);
    for (const [field, value] of [['code', code], ['description', description], ['unit', unit], ['price', price]]) {
      await row.locator(`[data-field="${field}"]`).fill(value);
      await row.locator(`[data-field="${field}"]`).press('Tab');
    }
    return row;
  };
  stap = 'make the items';
  await item('DOOR', 'Inner door', 'pcs', '125.5');
  const floor = await item('FLOOR', 'Screed floor', 'm²', '40');
  const skirt = await item('SKIRT', 'Skirting board', 'm', '7.50');
  assert.equal(await floor.locator('[data-field="quantity"]').inputValue(), 'area', 'a m² item takes areas');
  assert.equal(await skirt.locator('[data-field="quantity"]').inputValue(), 'length', 'a m item takes lengths');
  await page.fill('#items-column-name', 'Work package');
  await page.click('#items-add-column');
  await page.locator('#items-table tbody tr').nth(0).locator('[data-field="col_work_package"]').fill('Joinery');
  await page.locator('#items-table tbody tr').nth(0).locator('[data-field="col_work_package"]').press('Tab');
  await page.waitForTimeout(300);
  if (shots) await page.screenshot({ path: path.join(shots, 'posten-1.png') });
  await page.click('.items-dialog .modal-close-btn');

  // ── A count group with an item, two markers placed with the mouse ──
  stap = 'link the count group';
  await page.evaluate(async () => (await import('/js/tools/manager.js')).setTool('count'));
  await page.evaluate(async () => (await import('/js/solid/stores/ribbonStore.js')).switchToTab('drawing'));
  await page.waitForSelector('#count-group-item', { state: 'attached', timeout: 30000 });
  await page.selectOption('#count-group-item', { label: 'DOOR · Inner door' }, { force: true });
  const canvas = page.locator('#annotation-canvas').first();
  const box = await canvas.boundingBox();
  for (const [fx, fy] of [[0.55, 0.2], [0.65, 0.2]]) {
    await page.mouse.move(box.x + box.width * fx - 20, box.y + box.height * fy - 20, { steps: 4 });
    await page.mouse.move(box.x + box.width * fx, box.y + box.height * fy, { steps: 4 });
    await page.waitForTimeout(150);
    await page.mouse.down();
    await page.mouse.up();
    await page.waitForTimeout(250);
  }
  await page.evaluate(async () => (await import('/js/tools/manager.js')).setTool('select'));

  // ── An area and a length, linked in the properties panel ──
  stap = 'link area and length';
  // 40 points to a metre: the area below is 12 m2, the line 8.4 m.
  await page.evaluate(async () => {
    const { getActiveDocument } = await import('/js/core/state.ts');
    getActiveDocument().measureScale = { pixelsPerUnit: 40, unit: 'm' };
  });
  const measure = (type, extra) => page.evaluate(async ({ type, extra }) => {
    const { getActiveDocument } = await import('/js/core/state.ts');
    const { createAnnotation } = await import('/js/annotations/factory.js');
    const { recordAdd } = await import('/js/core/undo-manager.js');
    const { showProperties } = await import('/js/ui/panels/properties-panel.js');
    const doc = getActiveDocument();
    const ann = createAnnotation({ type, page: 1, color: '#ff0000', strokeColor: '#ff0000', lineWidth: 1, ...extra });
    doc.annotations.push(ann);
    recordAdd(ann, { copy: true });
    (await import('/js/annotations/measurement.js')).recalculateAllMeasurements();
    const own = doc.annotations.find((a) => a.id === ann.id);
    doc.selectedAnnotation = own;
    doc.selectedAnnotations = [own];
    showProperties(own);
    return own.id;
  }, { type, extra });
  await measure('measureArea', {
    points: [{ x: 80, y: 260 }, { x: 240, y: 260 }, { x: 240, y: 380 }, { x: 80, y: 380 }],
    x: 80, y: 260, width: 160, height: 120, measureValue: 12, measureUnit: 'm²', measureText: '12.00 m²',
  });
  await page.selectOption('#prop-item', { label: 'FLOOR · Screed floor' });
  await measure('measureDistance', {
    startX: 80, startY: 440, endX: 416, endY: 440, measureValue: 8.4, measureUnit: 'm', measureText: '8.40 m',
  });
  await page.selectOption('#prop-item', { label: 'SKIRT · Skirting board' });
  await page.waitForSelector('#prop-item-result');
  assert.match(await page.textContent('#prop-item-result'), /8\.40 m = 63\.00 EUR/);

  // ── The estimate on screen ──
  stap = 'estimate schedule';
  await page.selectOption('.schedules-tpl-select', 'estimate');
  await page.click('#panel-schedules .schedules-add-btn[title="Add"], #panel-schedules .schedules-add-btn >> nth=1').catch(() => {});
  await page.waitForSelector('.schedules-expand', { timeout: 15000 });
  await page.locator('.schedules-expand').last().click();
  const total = async () => {
    await page.waitForTimeout(400);
    return (await page.locator('.schedules-preview .sp-grand td').allTextContents()).join('|');
  };
  // 2 x 125.50 + 12 x 40 + 8.4 x 7.50 = 251 + 480 + 63 = 794
  assert.match(await total(), /794\.00 EUR/, 'estimate total');

  // ── An own price for one door, and undo ──
  stap = 'override';
  await page.evaluate(async () => {
    const { getActiveDocument } = await import('/js/core/state.ts');
    const { showProperties } = await import('/js/ui/panels/properties-panel.js');
    const doc = getActiveDocument();
    const door = doc.annotations.find((a) => a.type === 'count');
    doc.selectedAnnotation = door;
    doc.selectedAnnotations = [door];
    showProperties(door);
  });
  const price = page.locator('[data-item-field="price"] input');
  await price.fill('150');
  await price.press('Tab');
  assert.match(await total(), /818\.50 EUR/, 'one door at 150');
  assert.equal(await page.locator('[data-item-field="price"].deviates').count(), 1);
  const undo = () => page.evaluate(async () => (await import('/js/core/undo-manager.js')).undo());
  const redo = () => page.evaluate(async () => (await import('/js/core/undo-manager.js')).redo());
  await undo();
  assert.match(await total(), /794\.00 EUR/, 'undo takes the own price back');
  await redo();
  assert.match(await total(), /818\.50 EUR/);

  // ── Placed on the page, saved and reopened ──
  stap = 'save and reopen';
  const saved = await page.evaluate(async () => {
    const { getActiveDocument } = await import('/js/core/state.ts');
    const { schedules } = await import('/js/solid/stores/schedulesStore.js');
    const { placeScheduleAt } = await import('/js/quantities/schedule-drop.js');
    const { bouwMomentopname } = await import('/js/pdf/saver.js');
    placeScheduleAt(schedules().at(-1).id, 180, 60, 1);
    return Array.from(await bouwMomentopname(getActiveDocument()));
  });
  if (shots) await page.screenshot({ path: path.join(shots, 'posten-2.png') });
  await open(saved, 'items-reopened.pdf');
  await page.waitForTimeout(1500);
  assert.match(await total(), /818\.50 EUR/, 'the reopened file gives the same total');
  await page.evaluate(async () => {
    const { getActiveDocument } = await import('/js/core/state.ts');
    const { showMultiSelectionProperties } = await import('/js/ui/panels/properties-panel.js');
    const doc = getActiveDocument();
    doc.selectedAnnotations = doc.annotations.filter((a) => a.itemId);
    doc.selectedAnnotation = doc.selectedAnnotations[0];
    showMultiSelectionProperties();
  });
  await page.waitForSelector('#prop-item');
  assert.equal(await page.locator('#prop-item').inputValue(), '__mixed__', 'several items selected');
  assert.equal(await page.locator('[data-item-field="code"] input').getAttribute('placeholder'), '(various)');
  const table = () => page.evaluate(async () => {
    const { getActiveDocument } = await import('/js/core/state.ts');
    return getActiveDocument().annotations.find((a) => a.type === 'scheduleTable') || null;
  });
  const placed = await table();
  assert.ok(placed?.rows.some((r) => r.cells.join('|').includes('818.50')), 'the placed table keeps its rows');

  // ── Copy without prices ──
  stap = 'copy without prices';
  const clean = await page.evaluate(async () => {
    const { getActiveDocument } = await import('/js/core/state.ts');
    const { bouwMomentopname } = await import('/js/pdf/saver.js');
    const { copyWithoutPrices } = await import('/js/posten/zonder-prijzen.js');
    const r = await copyWithoutPrices(await bouwMomentopname(getActiveDocument(), { deelKopie: true }));
    return r.ok ? Array.from(r.bytes) : null;
  });
  assert.ok(clean, 'the copy is made');
  await open(clean, 'items-no-prices.pdf');
  await page.waitForTimeout(1500);
  assert.doesNotMatch(await total(), /\d\.\d\d EUR/, 'the copy has no amounts');
  const stripped = await table();
  assert.equal(JSON.stringify(stripped.rows).includes('125.50'), false);
  assert.equal(JSON.stringify(stripped.rows).includes('818.50'), false);
  assert.ok(stripped.rows.some((r) => r.cells.includes('DOOR')), 'codes stay');

  // ── A CSV with a changed price, in the original ──
  stap = 'CSV import';
  await open(saved, 'items-again.pdf');
  await page.waitForTimeout(1500);
  assert.match(await total(), /818\.50 EUR/);
  await page.click('#schedules-items');
  await page.waitForSelector('#items-import');
  const csv = path.join(cache, 'prices.csv');
  await writeFile(csv, 'Code,Price\r\nDOOR,200\r\n');
  const chooser = page.waitForEvent('filechooser');
  await page.click('#items-import');
  await (await chooser).setFiles(csv);
  await page.waitForSelector('#items-import-preview');
  assert.match(await page.textContent('#items-import-preview'), /changed: 1/);
  await page.click('#items-import-apply');
  // 200 (second door) + 150 (own price) + 480 + 63 = 893
  await page.waitForFunction(() => /893\.00/.test(document.querySelector('#items-total')?.textContent || ''));
  await page.click('.items-dialog .modal-close-btn');
  assert.match(await total(), /893\.00 EUR/);

  // ── To another document: paste, tool set item, copied pages ──
  stap = 'paste into another document';
  const blank = Array.from(await pdf.save());
  await page.evaluate(async () => {
    const { getActiveDocument } = await import('/js/core/state.ts');
    const { copyAnnotations } = await import('/js/annotations/clipboard.js');
    const doc = getActiveDocument();
    copyAnnotations(doc.annotations.filter((a) => a.type === 'measureArea'));
    const { copyPage } = await import('/js/pdf/page-manager.js');
    await copyPage(1);
  });
  await open(blank, 'other.pdf');
  await page.waitForTimeout(800);
  const state = () => page.evaluate(async () => {
    const { getActiveDocument } = await import('/js/core/state.ts');
    const doc = getActiveDocument();
    const items = doc.postenlijst?.items || [];
    return {
      codes: items.map((i) => i.code),
      marks: doc.annotations.filter((a) => a.itemId).map((a) => `${a.type}:${items.find((i) => i.id === a.itemId)?.code}`).sort(),
      count: doc.annotations.length,
    };
  });
  await page.evaluate(async () => (await import('/js/annotations/clipboard.js')).pasteAnnotationsInPlace());
  await page.waitForTimeout(500);
  assert.deepEqual(await state(), { codes: ['FLOOR'], marks: ['measureArea:FLOOR'], count: 1 }, 'the item comes along');
  await undo();
  assert.deepEqual(await state(), { codes: [], marks: [], count: 0 }, 'one undo step');
  await redo();
  assert.deepEqual((await state()).marks, ['measureArea:FLOOR']);

  stap = 'copied page';
  await page.evaluate(async () => (await import('/js/pdf/page-manager.js')).pastePage(1));
  await page.waitForTimeout(2500);
  const pasted = await state();
  assert.deepEqual([...pasted.codes].sort(), ['DOOR', 'FLOOR', 'SKIRT'], 'the items of the page come along, merged on code');
  assert.deepEqual(pasted.marks.filter((m) => m === 'measureArea:FLOOR').length, 2);
  assert.ok(pasted.marks.includes('count:DOOR') && pasted.marks.includes('measureDistance:SKIRT'), JSON.stringify(pasted));

  stap = 'tool set item';
  await page.evaluate(async () => {
    const { getActiveDocument } = await import('/js/core/state.ts');
    const store = await import('/js/solid/stores/toolSetsStore.js');
    await store.saveAnnotationToToolSet(getActiveDocument().annotations.find((a) => a.type === 'measureDistance'));
  });
  await open(blank, 'third.pdf');
  await page.waitForTimeout(800);
  await page.evaluate(async () => {
    const store = await import('/js/solid/stores/toolSetsStore.js');
    await store.useToolSetItem(store.selectedItemId());
    const { recordAdd } = await import('/js/core/undo-manager.js');
    const { createAnnotation } = await import('/js/annotations/factory.js');
    const { getActiveDocument } = await import('/js/core/state.ts');
    const doc = getActiveDocument();
    const ann = createAnnotation({ type: 'measureDistance', page: 1, startX: 50, startY: 50, endX: 150, endY: 50, measureValue: 2, measureUnit: 'm', measureText: '2 m' });
    doc.annotations.push(ann);
    recordAdd(ann);
  });
  assert.deepEqual(await state(), { codes: ['SKIRT'], marks: ['measureDistance:SKIRT'], count: 1 }, 'drawn with the tool set item');
  await undo();
  assert.deepEqual(await state(), { codes: [], marks: [], count: 0 }, 'item and markup go in one undo');
  await redo();

  stap = 'delete a used item';
  await page.evaluate(async () => (await import('/js/solid/stores/leftPanelStore.js')).switchToLeftPanelTab('schedules'));
  await page.click('#schedules-items');
  await page.locator('#items-table tbody tr [data-action="delete"]').first().click();
  await page.waitForSelector('text=is used by 1 markup');
  await page.locator('.modal-dialog').last().locator('button', { hasText: /^(Yes|OK)$/ }).click();
  await page.waitForFunction(() => !document.querySelector('#items-table tbody tr'));
  assert.deepEqual(await state(), { codes: [], marks: [], count: 1 });
  await undo();
  assert.deepEqual(await state(), { codes: ['SKIRT'], marks: ['measureDistance:SKIRT'], count: 1 }, 'one undo brings both back');

  // A component made in the window: 2 m x 7.50 = 15, plus 3 clips per metre at
  // 2.00 = 12.
  stap = 'component';
  await page.click('#items-add');
  const clip = page.locator('#items-table tbody tr').nth(1);
  await clip.locator('[data-field="price"]').fill('2');
  await clip.locator('[data-field="price"]').press('Tab');
  await page.locator('#items-table tbody tr').nth(0).locator('[data-field="description"]').click();
  await page.click('#items-add-component');
  const formula = page.locator('#items-components [data-field="component"]');
  await formula.fill('length * 3');
  await formula.press('Tab');
  await page.waitForFunction(() => /27\.00 EUR/.test(document.querySelector('#items-total')?.textContent || ''));
  await formula.fill('length / 0');
  await formula.press('Tab');
  await page.waitForFunction(() => /not included/.test(document.querySelector('#items-total')?.textContent || ''));
  await page.click('.items-dialog .modal-close-btn');

  assert.deepEqual(errors, [], 'no page errors');
  console.log('OK: items, estimate, own price with undo, save and reopen, copy without prices, CSV import, paste, copied page, tool set item, delete');
} catch (e) {
  console.error(`failed at: ${stap}`);
  throw e;
} finally {
  if (browser) await browser.close();
  await server.close();
  await rm(cache, { recursive: true, force: true }).catch(() => {});
}
