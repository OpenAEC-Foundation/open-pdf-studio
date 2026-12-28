// Interface changes of round 48 in the real app:
//   #1613 line samples in the border style lists, #1626 "None" in that list.
//   node scripts/test-round48-ui-browser.mjs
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
const cache = await mkdtemp(path.join(tmpdir(), 'opds-round48-ui-'));
const server = await createServer({ root, cacheDir: cache, logLevel: 'error', server: { host: '127.0.0.1', port: 18648, strictPort: false, hmr: false } });
const shot = async (page, naam) => { if (process.env.OPDS_SHOTS) await page.screenshot({ path: path.join(process.env.OPDS_SHOTS, `${naam}.png`) }); };
let browser;
try {
  await server.listen();
  browser = await chromium.launch({ headless: true });
  const page = await browser.newPage({ viewport: { width: 1500, height: 900 }, locale: 'en-US' });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/`, { timeout: 120000 });
  await page.waitForSelector('[data-tab="view"]', { timeout: 120000 });

  const pdf = await PDFDocument.create();
  pdf.addPage([842, 595]);
  await page.evaluate(async (bytes) => {
    const { createTab } = await import('/js/ui/chrome/tabs.js');
    const { loadPDF } = await import('/js/pdf/loader.js');
    const { index } = createTab('/round48.pdf');
    await loadPDF('/round48.pdf', index, new Uint8Array(bytes));
  }, Array.from(await pdf.save()));
  await page.waitForTimeout(800);

  /** Replace the annotations of the page by these and select the first `aantal`. */
  const zet = (lijst, aantal = lijst.length) => page.evaluate(async ({ lijst, aantal }) => {
    const { getActiveDocument } = await import('/js/core/state.ts');
    const { createAnnotation } = await import('/js/annotations/factory.js');
    const { showProperties, showMultiSelectionProperties } = await import('/js/ui/panels/properties-panel.js');
    const { redrawAnnotations } = await import('/js/annotations/rendering.js');
    const doc = getActiveDocument();
    doc.annotations = lijst.map((a) => createAnnotation({ page: 1, ...a }));
    doc.selectedAnnotations = doc.annotations.slice(0, aantal);
    doc.selectedAnnotation = doc.selectedAnnotations[0] || null;
    if (aantal === 1) showProperties(doc.selectedAnnotation);
    else if (aantal > 1) showMultiSelectionProperties();
    redrawAnnotations();
    await new Promise((r) => setTimeout(r, 300));
  }, { lijst, aantal });
  const model = () => page.evaluate(async () => {
    const doc = (await import('/js/core/state.ts')).getActiveDocument();
    return { undo: doc.undoStack.length, selectie: doc.selectedAnnotations.map((a) => a.id), annotaties: JSON.parse(JSON.stringify(doc.annotations)) };
  });

  // ── Border style: samples and None ───────────────────────────────────────
  const vak = { id: 'tb', type: 'textbox', x: 100, y: 100, width: 160, height: 50, text: 'Text', color: '#cc0000', strokeColor: '#cc0000', lineWidth: 2, borderStyle: 'dashed' };
  await zet([vak]);
  await page.click('#prop-border-style');
  // The click scrolls the panel first; that scroll must not close the list.
  await page.waitForTimeout(300);
  await page.waitForSelector('.line-style-list', { timeout: 5000 });
  await shot(page, 'border-style-properties');
  const opties = await page.$$eval('.line-style-option', (els) => els.map((el) => ({
    v: el.dataset.value, tekst: el.textContent.trim(), d: !!el.querySelector('path'), actief: el.classList.contains('actief'),
  })));
  assert.equal(opties[0].v, 'none');
  assert.equal(opties[0].tekst, 'None');
  assert.ok(opties.length >= 15 && opties.slice(1).every((o) => o.d && o.tekst), 'every line type has a sample and a name');
  assert.deepEqual(opties.filter((o) => o.actief).map((o) => o.v), ['dashed']);
  // Escape closes the list, not the selection.
  await page.keyboard.press('Escape');
  assert.equal(await page.locator('.line-style-list').count(), 0);
  assert.deepEqual((await model()).selectie, ['tb']);
  // A scroll that moves the field away from the list closes it.
  await page.click('#prop-border-style');
  await page.waitForSelector('.line-style-list', { timeout: 5000 });
  await page.evaluate(() => {
    let el = document.querySelector('#prop-border-style');
    while (el && el.scrollHeight <= el.clientHeight + 40) el = el.parentElement;
    el.scrollTop += el.scrollTop > 40 ? -40 : 40;
  });
  await page.waitForSelector('.line-style-list', { state: 'detached', timeout: 5000 });

  await page.click('#prop-border-style');
  await page.click('.line-style-option[data-value="none"]');
  let nu = await model();
  assert.equal(nu.annotaties[0].strokeColor, 'none');
  assert.equal(nu.annotaties[0].borderStyle, 'dashed');
  assert.equal(await page.inputValue('#prop-border-style'), 'none');
  // Keyboard: open, one down, choose.
  await page.focus('#prop-border-style');
  await page.keyboard.press('Space');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  nu = await model();
  assert.equal(nu.annotaties[0].borderStyle, 'solid');
  assert.equal(nu.annotaties[0].strokeColor, '#cc0000', 'the border comes back in its own colour');
  assert.equal(await page.inputValue('#prop-border-style'), 'solid');

  // The same list in the ribbon.
  await page.click('[data-tab="format"]');
  await page.click('#fmt-border-style');
  await page.waitForSelector('.line-style-option[data-value="dash-8-4-4-4"] path', { state: 'attached' });
  await shot(page, 'border-style-ribbon');
  await page.click('.line-style-option[data-value="none"]');
  assert.equal((await model()).annotaties[0].strokeColor, 'none');
  assert.equal(await page.inputValue('#fmt-border-style'), 'none');
  // A line has no None.
  await zet([{ id: 'ln', type: 'line', startX: 50, startY: 50, endX: 200, endY: 50, color: '#000000', strokeColor: '#000000' }]);
  assert.equal(await page.locator('#prop-border-style option[value="none"]').count(), 0);
  assert.equal(await page.locator('#fmt-border-style option[value="none"]').count(), 0);

  // ── Size box next to a rectangle (#1614) ─────────────────────────────────
  await page.evaluate(async () => {
    (await import('/js/core/state.ts')).getActiveDocument().measureScale = { pixelsPerUnit: 20, unit: 'm' };
  });
  await zet([{ id: 'rh', type: 'box', x: 200, y: 150, width: 108.0001, height: 72, color: '#000000', strokeColor: '#000000' }]);
  const badge = page.locator('[data-maat-badge]');
  const maten = () => badge.locator('input').evaluateAll((els) => els.map((el) => el.value));
  assert.deepEqual(await maten(), ['5.40', '3.60']);
  assert.equal(await badge.locator('[data-maat-eenheid]').isVisible(), false, 'the unit is out of the way until the box is pointed at');
  await badge.hover();
  await badge.locator('[data-maat-eenheid]').selectOption('mm');
  await badge.locator('[data-maat-decimalen]').selectOption('0');
  assert.deepEqual(await maten(), ['5400', '3600']);
  await shot(page, 'size-box');
  // Enter without a change keeps the exact size; a typed size is in mm.
  await badge.locator('input').first().press('Enter');
  assert.equal((await model()).annotaties[0].width, 108.0001);
  await badge.locator('input').first().fill('6000');
  await badge.locator('input').first().press('Enter');
  assert.ok(Math.abs((await model()).annotaties[0].width - 120) < 1e-6);
  // Drag it away: it stays there, also for the next rectangle.
  const voor = await badge.boundingBox();
  const strook = await badge.locator('[data-maat-sleep]').boundingBox();
  await page.mouse.move(strook.x + 20, strook.y + 8);
  await page.mouse.down();
  await page.mouse.move(strook.x + 100, strook.y + 128, { steps: 4 });
  await page.mouse.up();
  await page.waitForTimeout(600);
  const na = await badge.boundingBox();
  assert.deepEqual([Math.round(na.x - voor.x), Math.round(na.y - voor.y)], [80, 120]);
  assert.deepEqual((await model()).selectie, ['rh']);
  // The corner button puts it at the next corner, left of the shape in two steps.
  await badge.locator('[data-maat-hoek]').click();
  await badge.locator('[data-maat-hoek]').click();
  assert.ok((await badge.boundingBox()).x + na.width < voor.x - 60, 'left of the rectangle');

  // ── Multi-select (#1603) ─────────────────────────────────────────────────
  const vier = ['a', 'b', 'c', 'd'].map((id, i) => ({ id, type: 'box', x: 100 + i * 150, y: 380, width: 80, height: 60, color: '#000000', strokeColor: '#000000', fillColor: '#dddddd' }));
  vier.push({ id: 'g', type: 'box', x: 100, y: 480, width: 80, height: 60, groupId: 'grp', color: '#000000', strokeColor: '#000000', fillColor: '#dddddd' });
  vier.push({ id: 'h', type: 'box', x: 250, y: 480, width: 80, height: 60, groupId: 'grp', color: '#000000', strokeColor: '#000000', fillColor: '#dddddd' });
  await zet(vier, 0);
  const klik = async (x, y, opties) => {
    const p = await page.evaluate(async ({ x, y }) => {
      const view = await import('/js/pdf/pdf-viewport.js');
      const doc = (await import('/js/core/state.ts')).getActiveDocument();
      if (doc.viewMode === 'continuous') {
        const r = document.querySelector('#continuous-container .canvas-container-cont').getBoundingClientRect();
        return { x: r.left + x * doc.scale, y: r.top + y * doc.scale };
      }
      const r = document.getElementById('annotation-canvas').getBoundingClientRect();
      const s = view.viewport.active ? view.worldToScreen(x, y) : { x: x * doc.scale, y: y * doc.scale };
      return { x: r.left + s.x, y: r.top + s.y };
    }, { x, y });
    if (opties?.shift) await page.keyboard.down('Shift');
    await page.mouse.click(p.x, p.y);
    if (opties?.shift) await page.keyboard.up('Shift');
    await page.waitForTimeout(450);
  };
  const gekozen = async () => (await model()).selectie.sort().join('');
  await klik(140, 410);
  await klik(290, 410);
  assert.equal(await gekozen(), 'b', 'off by default: a click replaces the selection');
  await page.evaluate(async () => { (await import('/js/core/state.ts')).state.preferences.clickAddsToSelection = true; });
  await klik(440, 410);
  await klik(140, 510);
  assert.equal(await gekozen(), 'bcgh', 'clicks add, a group as a whole');
  await klik(440, 410, { shift: true });
  assert.equal(await gekozen(), 'bgh', 'Shift+click takes one out');
  await page.keyboard.press('Escape');
  assert.equal(await gekozen(), '', 'Esc clears the whole selection');
  await page.evaluate(async () => {
    (await import('/js/core/state.ts')).state.preferences.clickAddsToSelection = false;
    (await import('/js/ui/panels/left-panel.js')).switchLeftPanelTab('annotations');
    (await import('/js/ui/panels/annotations-list.js')).updateAnnotationsList();
  });
  const rijen = page.locator('.annotation-list-item');
  await rijen.nth(4).waitFor();
  await rijen.nth(1).click();
  await page.waitForTimeout(200);
  await rijen.nth(3).click({ modifiers: ['Shift'] });
  await page.waitForTimeout(300);
  assert.equal(await page.locator('.annotation-list-item.selected').count(), 3, 'Shift+click selects the rows in between');
  await rijen.nth(2).click({ modifiers: ['Control'] });
  await page.waitForTimeout(300);
  assert.equal((await model()).selectie.length, 2, 'Ctrl+click takes a row out');
  await shot(page, 'annotations-panel-range');
  await page.keyboard.press('Escape');
  assert.equal(await gekozen(), '', 'Esc clears the selection made in the panel');

  // Area: the fill has its own opacity, stroke and label keep theirs.
  await zet([{ id: 'opp', type: 'measureArea', points: [{ x: 100, y: 380 }, { x: 300, y: 380 }, { x: 300, y: 500 }, { x: 100, y: 500 }], x: 100, y: 380, width: 200, height: 120,
    measureText: '12 m2', color: '#cc0000', strokeColor: '#cc0000', fillColor: '#00aa00', hatchPattern: 'none', opacity: 1, lineWidth: 2 }]);
  await page.click('[data-tab="format"]');
  await page.locator('#fmt-fill-opacity').fill('20');
  await page.waitForTimeout(300);
  nu = await model();
  assert.deepEqual([nu.annotaties[0].opacity, nu.annotaties[0].fillOpacity], [1, 0.2]);
  await shot(page, 'area-fill-opacity');

  // ── Notice of a newer version (#1276): a bar, no window ──────────────────
  await page.evaluate(async () => (await import('/js/solid/stores/updateBarStore.js'))
    .setUpdateNotice({ versie: '2099.1.0', soort: 'eigen', update: { version: '2099.1.0' } }));
  await page.waitForSelector('#update-notice');
  assert.match(await page.textContent('#update-notice'), /2099\.1\.0/);
  await shot(page, 'update-notice');
  await page.click('#update-notice .notification-bar-close');
  assert.equal(await page.locator('#update-notice').count(), 0);

  // ── A group with a date stamp as one tool, fixed rotation (#1472) ────────
  await zet([], 0);
  const groep = await page.evaluate(async () => {
    const doc = (await import('/js/core/state.ts')).getActiveDocument();
    const { placeDynamicStamp } = await import('/js/annotations/dynamic-stamp-place.js');
    const { createAnnotation } = await import('/js/annotations/factory.js');
    const runtime = await import('/js/annotations/tool-set-collection-runtime.js');
    const { undo } = await import('/js/core/undo-manager.js');
    await placeDynamicStamp({ name: 'Date', rotation: 90, lines: [{ text: '{date:yyyy-MM-dd}', fontSize: 14 }] }, 300, 300);
    const stempel = doc.annotations[0];
    const hoek = stempel.rotation;
    stempel.dynamicStamp.values['date:yyyy-MM-dd'] = '2020-01-01';
    doc.annotations.push(createAnnotation({ type: 'box', page: 1, x: 250, y: 250, width: 100, height: 100, color: '#000000', strokeColor: '#000000' }));
    const item = runtime.captureCollection([...doc.annotations], 'Seal');
    const geplaatst = await runtime.placeCollection(item, 600, 300, 1);
    const n = doc.annotations.length;
    await undo();
    const d = new Date();
    const vandaag = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    return { hoek, hoek2: geplaatst[0].rotation, goed: geplaatst[0].stampText === vandaag, een: geplaatst[0].groupId === geplaatst[1].groupId, n, terug: doc.annotations.length };
  });
  assert.deepEqual(groep, { hoek: 90, hoek2: 90, goed: true, een: true, n: 4, terug: 2 });
  await page.evaluate(async () => (await import('/js/solid/stores/dialogStore.js')).openDialog('stamp-templates'));
  await page.waitForSelector('#stpl-rotation');
  await page.locator('.stamp-templates-side-buttons button').first().click();
  await page.fill('#stpl-rotation', '-90');
  await page.press('#stpl-rotation', 'Tab');
  assert.equal(await page.inputValue('#stpl-rotation'), '270');
  await shot(page, 'stamp-rotation');

  // ── Cover colour of one redaction mark in the panel (#1443) ─────────────
  const redactie = await page.evaluate(async () => {
    const doc = (await import('/js/core/state.ts')).getActiveDocument();
    const { createAnnotation } = await import('/js/annotations/factory.js');
    const props = await import('/js/solid/stores/propertiesStore.js');
    const { undo } = await import('/js/core/undo-manager.js');
    const mark = createAnnotation({ type: 'redaction', page: 1, x: 100, y: 100, width: 120, height: 40, overlayColor: '#000000' });
    doc.annotations.push(mark);
    doc.selectedAnnotations = [doc.annotations.at(-1)];
    doc.selectedAnnotation = doc.annotations.at(-1);
    props.storeShowProperties(doc.selectedAnnotation);
    const uit = [props.sectionVis.fillColorGroup, props.sectionVis.fillNoneAllowed, props.sectionVis.colorGroup, props.annotProps.fillColor];
    props.updateAnnotProp('fillColor', '#ffcc00');
    uit.push(doc.annotations.at(-1).overlayColor);
    await undo();
    uit.push(doc.annotations.at(-1).overlayColor);
    return uit;
  });
  assert.deepEqual(redactie, [true, false, false, '#000000', '#ffcc00', '#000000']);

  assert.deepEqual(errors, []);
  console.log('PASS: round 48 interface');
} finally {
  await browser?.close(); await server.close(); await rm(cache, { recursive: true, force: true });
}
