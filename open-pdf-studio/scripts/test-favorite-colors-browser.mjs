// Favourite colours in every colour dropdown (#1433), in the real app:
//  - the Properties panel, ribbon and Preferences dropdowns show the same favourites;
//  - picking one applies exactly that colour; deleting one changes no annotation;
//  - adding from a dropdown, no duplicates, hex/RGB/HSV fields in sync in Preferences,
//    invalid input rejected with a message and nothing saved;
//  - the favourites come back after a restart, and a corrupt stored value breaks nothing.
//   node scripts/test-favorite-colors-browser.mjs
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
const cache = await mkdtemp(path.join(tmpdir(), 'opds-favcolors-'));
const server = await createServer({ root, cacheDir: cache, logLevel: 'error', server: { host: '127.0.0.1', port: 18506, strictPort: false, hmr: false } });
let browser;
const pause = (page, ms = 150) => page.waitForTimeout(ms);
try {
  await server.listen();
  const url = `http://127.0.0.1:${server.httpServer.address().port}/`;
  browser = await chromium.launch({ headless: true });
  const context = await browser.newContext({ viewport: { width: 1400, height: 900 } });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(url, { timeout: 120000 });
  await page.waitForSelector('[data-tab="view"]', { timeout: 120000 });

  const pdf = await PDFDocument.create();
  pdf.addPage([842, 595]);
  const bytes = Array.from(await pdf.save());
  await page.evaluate(async (bytes) => {
    const { createTab } = await import('/js/ui/chrome/tabs.js');
    const { loadPDF } = await import('/js/pdf/loader.js');
    const { index } = createTab('/favkleuren.pdf');
    await loadPDF('/favkleuren.pdf', index, new Uint8Array(bytes));
  }, bytes);
  await page.waitForTimeout(800);

  // ── A corrupt stored value breaks nothing ──
  const corrupt = await page.evaluate(async () => {
    const { state } = await import('/js/core/state.ts');
    const store = await import('/js/solid/stores/favorieteKleurenStore.js');
    state.preferences.favoriteColors = 'kapot';
    store.herlaadFavorieten();
    const a = store.favorites().length;
    state.preferences.favoriteColors = [null, 7, { color: '#GG0000' }, { color: '#ABCDEF', name: 'Ok' }, { color: '#abcdef' }];
    store.herlaadFavorieten();
    const b = store.favorites().map((f) => f.color);
    state.preferences.favoriteColors = [];
    store.herlaadFavorieten();
    return { a, b };
  });
  assert.equal(corrupt.a, 0, 'a stored value that is no list gives no favourites');
  assert.deepEqual(corrupt.b, ['#abcdef'], 'only valid, unique items remain');

  // ── An annotation to colour ──
  await page.evaluate(async () => {
    const { getActiveDocument } = await import('/js/core/state.ts');
    const { createAnnotation } = await import('/js/annotations/factory.js');
    const { showProperties } = await import('/js/ui/panels/properties-panel.js');
    const doc = getActiveDocument();
    const ann = createAnnotation({ id: 'fav-box', type: 'box', page: 1, x: 80, y: 100, width: 150, height: 80, strokeColor: '#ff0000', color: '#ff0000', fillColor: '#00ff00', lineWidth: 2 });
    doc.annotations.push(ann);
    doc.selectedAnnotation = ann; doc.selectedAnnotations = [ann];
    showProperties(ann);
  });
  await pause(page, 400);

  // ── Empty: only the add button, no swatches ──
  const panelBtn = page.locator('.property-group .color-picker-button').first();
  await panelBtn.click();
  await pause(page);
  const dd = page.locator('.property-group .color-palette-dropdown.show').first();
  assert.equal(await dd.locator('.favorite-colors .favorite-swatch').count(), 0, 'no favourites: no swatches');
  const addBtn = dd.locator('.favorite-colors-add');
  assert.equal(await addBtn.count(), 1, 'the add button is there');
  assert.equal(await addBtn.isDisabled(), false, 'the selected object has a colour to add');

  // ── Add the colour of the selected object, no duplicate ──
  await addBtn.click();
  await pause(page);
  assert.equal(await dd.locator('.favorite-swatch').count(), 1, 'the colour of the selection is now a favourite');
  await addBtn.click();
  await pause(page);
  assert.equal(await dd.locator('.favorite-swatch').count(), 1, 'adding it again makes no duplicate');
  assert.ok(await dd.locator('.favorite-colors-message').count(), 'the duplicate is explained');

  // ── Add a colour through the store (as Preferences does) and look at all three dropdowns ──
  await page.evaluate(async () => {
    const store = await import('/js/solid/stores/favorieteKleurenStore.js');
    store.addFavorite('#1A2B3C', 'Company blue');
  });
  await pause(page);
  const swatches = (loc) => loc.locator('.favorite-swatch').evaluateAll((els) => els.map((e) => ({ bg: getComputedStyle(e).backgroundColor, title: e.title })));
  const rgb = (hex) => { const n = parseInt(hex.slice(1), 16); return `rgb(${n >> 16}, ${(n >> 8) & 255}, ${n & 255})`; };
  const inPanel = await swatches(dd);
  assert.deepEqual(inPanel.map((s) => s.bg), [rgb('#00ff00'), rgb('#1a2b3c')], 'panel: both favourites in order');
  assert.match(inPanel[1].title, /Company blue \(#1A2B3C\)/, 'the tooltip shows name and hex');

  // ── Picking a favourite applies exactly that colour (Properties panel) ──
  await dd.locator('.favorite-swatch').nth(1).click();
  await pause(page, 300);
  const naPick = await page.evaluate(async () => {
    const { getActiveDocument } = await import('/js/core/state.ts');
    const a = getActiveDocument().annotations.find((x) => x.id === 'fav-box');
    return { stroke: a.strokeColor, fill: a.fillColor };
  });
  const gekozen = [naPick.stroke, naPick.fill].map((c) => String(c).toLowerCase());
  assert.ok(gekozen.includes('#1a2b3c'), `a panel favourite is applied exactly (${JSON.stringify(naPick)})`);

  // ── Ribbon ──
  await page.click('[data-tab="format"]').catch(() => {});
  await pause(page, 300);
  const ribbonBtn = page.locator('#fmt-stroke-color');
  // A measurement badge floats over the ribbon in this layout: click through the DOM.
  await ribbonBtn.dispatchEvent('click');
  await pause(page, 300);
  const ribbonDd = page.locator('#fmt-stroke-dropdown');
  assert.deepEqual((await swatches(ribbonDd)).map((s) => s.bg), [rgb('#00ff00'), rgb('#1a2b3c')], 'ribbon: the same favourites');
  await ribbonDd.locator('.favorite-swatch').nth(0).dispatchEvent('click');
  await pause(page, 300);
  const naRibbon = await page.evaluate(async () => {
    const { getActiveDocument } = await import('/js/core/state.ts');
    return getActiveDocument().annotations.find((x) => x.id === 'fav-box').strokeColor;
  });
  assert.equal(String(naRibbon).toLowerCase(), '#00ff00', 'a ribbon favourite is applied exactly');

  // ── Preferences: fields in sync, invalid input rejected ──
  await page.evaluate(async () => {
    const { openDialog } = await import('/js/bridge.js');
    openDialog('preferences', { tab: 'annotations' });
  });
  await page.waitForSelector('#pref-favorite-colors', { timeout: 20000 });
  await pause(page, 300);
  const lijstTel = () => page.locator('#pref-favorite-colors-list .fav-pref-item').count();
  assert.equal(await lijstTel(), 2, 'the preferences list shows both favourites');

  await page.fill('#pref-fav-hex', '#GG0000');
  await pause(page);
  assert.ok(await page.locator('#pref-fav-error').isVisible(), 'invalid hex shows a message');
  await page.click('#pref-fav-add');
  await pause(page);
  assert.equal(await lijstTel(), 2, 'invalid hex saves nothing');

  await page.fill('#pref-fav-rgb', '300, 0, 0');
  await pause(page);
  await page.click('#pref-fav-add');
  await pause(page);
  assert.equal(await lijstTel(), 2, 'invalid RGB saves nothing');
  assert.ok(await page.locator('#pref-fav-error').isVisible(), 'invalid RGB shows a message');

  await page.fill('#pref-fav-hsv', '400, 50, 50');
  await pause(page);
  await page.click('#pref-fav-add');
  await pause(page);
  assert.equal(await lijstTel(), 2, 'invalid HSV saves nothing');
  assert.ok(await page.locator('#pref-fav-error').isVisible(), 'invalid HSV shows a message');

  await page.fill('#pref-fav-rgb', '26, 43, 61');
  await pause(page);
  assert.equal((await page.inputValue('#pref-fav-hex')).toLowerCase(), '#1a2b3d', 'RGB updates hex');
  assert.match(await page.inputValue('#pref-fav-hsv'), /^\d+, \d+, \d+$/, 'RGB updates HSV');
  await page.fill('#pref-fav-hsv', '240, 100, 100');
  await pause(page);
  assert.equal((await page.inputValue('#pref-fav-hex')).toLowerCase(), '#0000ff', 'HSV updates hex');
  assert.equal(await page.inputValue('#pref-fav-rgb'), '0, 0, 255', 'HSV updates RGB');
  await page.fill('#pref-fav-name', 'Blue');
  await page.click('#pref-fav-add');
  await pause(page);
  assert.equal(await lijstTel(), 3, 'a valid HSV colour is added');
  await page.fill('#pref-fav-hex', '#0000FF');
  await page.click('#pref-fav-add');
  await pause(page);
  assert.equal(await lijstTel(), 3, 'the same colour typed as hex is no duplicate');

  // Reorder: move the new one up
  await page.locator('#pref-favorite-colors-list .fav-pref-item').nth(2).locator('button').nth(0).click();
  await pause(page);
  const volgorde = await page.evaluate(async () => (await import('/js/solid/stores/favorieteKleurenStore.js')).favorites().map((f) => f.color));
  assert.deepEqual(volgorde, ['#00ff00', '#0000ff', '#1a2b3c'], 'reordering works');

  // The dropdown inside Preferences shows them too, and applies exactly
  const prefBtn = page.locator('.preferences-dialog .pref-color-wrapper .color-picker-button').first();
  await prefBtn.click();
  await pause(page);
  const prefDd = page.locator('.preferences-dialog .pref-color-wrapper .color-palette-dropdown.show').first();
  assert.deepEqual((await swatches(prefDd)).map((s) => s.bg), [rgb('#00ff00'), rgb('#0000ff'), rgb('#1a2b3c')], 'preferences dropdown: the same favourites');
  await prefDd.locator('.favorite-swatch').nth(2).click();
  await pause(page);
  assert.equal((await prefBtn.locator('.color-hex').innerText()).toLowerCase(), '#1a2b3c', 'a preferences favourite is applied exactly');

  // ── Delete by right-click: the annotation keeps its colour ──
  const voorVerwijderen = await page.evaluate(async () => {
    const { getActiveDocument } = await import('/js/core/state.ts');
    const a = getActiveDocument().annotations.find((x) => x.id === 'fav-box');
    return JSON.stringify({ s: a.strokeColor, f: a.fillColor, c: a.color });
  });
  await prefBtn.click();
  await pause(page);
  await prefDd.locator('.favorite-swatch').nth(2).click({ button: 'right' });
  await pause(page);
  assert.equal(await prefDd.locator('.favorite-swatch').count(), 2, 'right-click deletes a favourite');
  const naVerwijderen = await page.evaluate(async () => {
    const { getActiveDocument } = await import('/js/core/state.ts');
    const a = getActiveDocument().annotations.find((x) => x.id === 'fav-box');
    return JSON.stringify({ s: a.strokeColor, f: a.fillColor, c: a.color });
  });
  assert.equal(naVerwijderen, voorVerwijderen, 'deleting a favourite changes no annotation');
  // Cancel the dialog: favourites are saved at once, not with Save.
  await page.keyboard.press('Escape');
  await page.evaluate(async () => { (await import('/js/solid/stores/dialogStore.js')).closeDialog('preferences'); });
  await pause(page);

  // ── Survives a restart ──
  const bewaard = await page.evaluate(() => localStorage.length);
  assert.ok(bewaard > 0, 'preferences are in storage');
  await page.reload({ timeout: 120000 });
  await page.waitForSelector('[data-tab="view"]', { timeout: 120000 });
  await page.waitForTimeout(1200);
  const naHerstart = await page.evaluate(async () => {
    const { state } = await import('/js/core/state.ts');
    const store = await import('/js/solid/stores/favorieteKleurenStore.js');
    return { opgeslagen: state.preferences.favoriteColors, lijst: store.favorites() };
  });
  assert.deepEqual(naHerstart.lijst, [{ color: '#00ff00' }, { color: '#0000ff', name: 'Blue' }], 'favourites are back after a restart');
  assert.deepEqual(naHerstart.opgeslagen, naHerstart.lijst, 'and they are in the preferences');

  assert.deepEqual(errors, [], 'no page errors');
  console.log('OK: favourite colours in the panel, ribbon and Preferences dropdowns; add, edit, reorder, delete, persist');
} finally {
  if (browser) await browser.close();
  await server.close();
  await rm(cache, { recursive: true, force: true }).catch(() => {});
}
