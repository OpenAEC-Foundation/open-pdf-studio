// A named style keeps the text settings (#1469), "Set as Default Style" reaches
// the next annotation (#1469), and text boxes, callouts and more markup types
// can go into a Tool Set (#1435), in the real app (Chromium).
//   node scripts/test-stijl-werkkist-browser.mjs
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
const cache = await mkdtemp(path.join(tmpdir(), 'opds-stijlwerkkist-'));
const server = await createServer({ root, cacheDir: cache, logLevel: 'error', server: { host: '127.0.0.1', port: 18505, strictPort: false, hmr: false } });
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
  pdf.addPage([800, 900]).drawText('Style and tool set test', { x: 40, y: 860 });
  await page.evaluate(async (bytes) => {
    const { state, getActiveDocument } = await import('/js/core/state.ts');
    const { createTab } = await import('/js/ui/chrome/tabs.js');
    const { loadPDF } = await import('/js/pdf/loader.js');
    const view = await import('/js/pdf/pdf-viewport.js');
    const ruimte = await import('/js/pdf/weergave-ruimte.js');
    const { setTool } = await import('/js/tools/manager.js');
    const { createAnnotation } = await import('/js/annotations/factory.js');
    const rendering = await import('/js/annotations/rendering.js');
    const presets = await import('/js/solid/stores/stylePresetsStore.js');
    const prefs = await import('/js/core/preferences.js');
    const tsStore = await import('/js/solid/stores/toolSetsStore.js');
    const tsLib = await import('/js/annotations/tool-sets.js');
    const saver = await import('/js/pdf/saver.js');
    const tab = createTab('/stijl-werkkist.pdf');
    await loadPDF('/stijl-werkkist.pdf', tab.index, new Uint8Array(bytes));
    await getActiveDocument()._annotationCompletion;
    window.sw = { state, getActiveDocument, createTab, loadPDF, view, ruimte, setTool, createAnnotation, rendering, presets, prefs, tsStore, tsLib, saver };
  }, Array.from(await pdf.save()));

  const rust = () => page.waitForTimeout(250);
  const naarClient = (x, y) => page.evaluate(([x, y]) => {
    const { getActiveDocument, view, ruimte } = window.sw;
    const doc = getActiveDocument();
    const r = document.getElementById('annotation-canvas').getBoundingClientRect();
    if (view.viewport.active && doc.filePath) {
      const s = view.worldToScreen(x, y);
      return { x: r.left + s.x, y: r.top + s.y };
    }
    const w = ruimte.paginaNaarWeergave(doc.currentPage, x, y, doc);
    return { x: r.left + w.x * doc.scale, y: r.top + w.y * doc.scale };
  }, [x, y]);
  const sleep = async (van, naar) => {
    const a = await naarClient(van.x, van.y), b = await naarClient(naar.x, naar.y);
    const raak = await page.evaluate(([cx, cy]) => {
      const el = document.elementFromPoint(cx, cy);
      return el && el.closest('#pdf-container') ? 'ok' : (el?.id || el?.className || 'nothing');
    }, [a.x, a.y]);
    assert.equal(raak, 'ok', `the start point is on the page, not under ${raak}`);
    await page.mouse.move(a.x, a.y);
    await page.mouse.down();
    await page.mouse.move((a.x + b.x) / 2, (a.y + b.y) / 2, { steps: 4 });
    await page.mouse.move(b.x, b.y, { steps: 4 });
    await page.waitForTimeout(150);
    await page.mouse.up();
    await rust();
  };
  const laatste = (type) => page.evaluate((type) => {
    const doc = window.sw.getActiveDocument();
    const lijst = doc.annotations.filter((a) => a.type === type);
    return lijst.length ? JSON.parse(JSON.stringify(lijst[lijst.length - 1])) : null;
  }, type);
  const aantal = (type) => page.evaluate((type) => window.sw.getActiveDocument().annotations.filter((a) => a.type === type).length, type);
  const kies = (id) => page.evaluate(async (id) => {
    const { showProperties } = await import('/js/ui/panels/properties-panel.js');
    const doc = window.sw.getActiveDocument();
    const ann = doc.annotations.find((a) => a.id === id);
    doc.selectedAnnotation = ann; doc.selectedAnnotations = [ann];
    showProperties(ann);
  }, id);
  const leeg = () => page.evaluate(async () => {
    const t = window.sw;
    t.setTool('select');
    const doc = t.getActiveDocument();
    doc.annotations.length = 0; doc.selectedAnnotation = null; doc.selectedAnnotations = [];
    t.rendering.redrawAnnotations();
  });
  const voorkeuren = () => page.evaluate(() => JSON.parse(JSON.stringify(window.sw.state.preferences)));

  const STIJL = {
    strokeColor: '#cc0000', color: '#cc0000', fillColor: '#ffffcc', lineWidth: 3, borderStyle: 'dashed', opacity: 0.8,
    startHead: 'diamond', endHead: 'none', headSize: 9,
    fontFamily: 'Georgia', fontSize: 17, textColor: '#0044aa', fontBold: true, fontItalic: true,
    fontUnderline: true, fontStrikethrough: false, textAlign: 'center', textVAlign: 'middle', lineSpacing: 1.5,
  };
  const maakVak = (id, type, extra) => page.evaluate(([id, type, extra]) => {
    const t = window.sw;
    const doc = t.getActiveDocument();
    const callout = type === 'callout' ? { arrowX: 40, arrowY: 60, kneeX: 90, kneeY: 80, armOriginX: 120, armOriginY: 90 } : {};
    doc.annotations.push(t.createAnnotation({ id, type, page: 1, x: 100, y: 100, width: 160, height: 60, text: 'inhoud', ...callout, ...extra }));
    t.rendering.redrawAnnotations();
  }, [id, type, extra]);

  // ── 1. A named style keeps the text settings; apply it to another text box ──
  await leeg();
  await maakVak('bron', 'textbox', STIJL);
  await maakVak('doel', 'textbox', { x: 400, y: 300, strokeColor: '#000000', color: '#000000', fillColor: '#ffffff', lineWidth: 1, fontFamily: 'Arial', fontSize: 8, textColor: '#000000' });
  await kies('bron');
  await rust();
  const preset = await page.evaluate(() => JSON.parse(JSON.stringify(window.sw.presets.createStylePreset('Opmerking'))));
  for (const k of ['fontFamily', 'fontSize', 'textColor', 'fontBold', 'fontItalic', 'fontUnderline', 'textAlign', 'textVAlign', 'lineSpacing', 'lineWidth', 'borderStyle']) {
    assert.ok(k in preset.props, `the named style holds ${k}`);
  }
  assert.equal('text' in preset.props, false, 'no text content in the style');
  await kies('doel');
  await rust();
  await page.evaluate((id) => window.sw.presets.applyStylePresetById(id), preset.id);
  await rust();
  const doel = await laatste('textbox').then(() => page.evaluate(() => JSON.parse(JSON.stringify(window.sw.getActiveDocument().annotations.find((a) => a.id === 'doel')))));
  for (const k of ['fontFamily', 'fontSize', 'textColor', 'fontBold', 'fontItalic', 'fontUnderline', 'textAlign', 'textVAlign', 'lineSpacing', 'lineWidth', 'borderStyle']) {
    assert.deepEqual(doel[k], STIJL[k], `the target text box got ${k}`);
  }
  assert.equal(doel.text, 'inhoud', 'the text of the target stays');
  assert.equal(doel.x, 400, 'the position of the target stays');

  // The style travels in the document and survives a save and reload.
  const opgeslagen = await page.evaluate(async () => {
    const t = window.sw;
    const bytes = await t.saver.bouwMomentopname(t.getActiveDocument());
    const { index } = t.createTab('/stijl-terug.pdf');
    await t.loadPDF('/stijl-terug.pdf', index, new Uint8Array(bytes));
    await new Promise((r) => setTimeout(r, 600));
    return JSON.parse(JSON.stringify(t.getActiveDocument().stylePresets));
  });
  assert.equal(opgeslagen.length, 1);
  assert.equal(opgeslagen[0].props.fontFamily, 'Georgia', 'the font is still in the style after reload');
  assert.equal(opgeslagen[0].props.fontSize, 17);

  // ── 2. Set as Default Style: the next text box gets it ──
  await leeg();
  await maakVak('bron2', 'textbox', STIJL);
  await page.evaluate(() => {
    const t = window.sw;
    t.prefs.setAsDefaultStyle(t.getActiveDocument().annotations.find((a) => a.id === 'bron2'));
    t.getActiveDocument().annotations.length = 0;
    t.setTool('textbox');
  });
  await rust();
  await sleep({ x: 120, y: 200 }, { x: 330, y: 290 });
  const volgende = await laatste('textbox');
  assert.ok(volgende, 'a text box was drawn with the mouse');
  for (const k of ['startHead', 'endHead', 'headSize', 'strokeColor', 'fillColor', 'lineWidth', 'borderStyle', 'opacity', 'fontFamily', 'fontSize', 'textColor', 'fontBold', 'fontItalic', 'fontUnderline', 'textAlign', 'textVAlign', 'lineSpacing']) {
    assert.deepEqual(volgende[k], STIJL[k] ?? undefined, `the next text box has ${k}`);
  }
  await page.keyboard.press('Escape');
  await leeg();

  // #1556: Properties End=None → Set as Default Style → draw another callout.
  await maakVak('kop-bron', 'callout', { ...STIJL, endHead: 'closed' });
  await kies('kop-bron');
  await page.evaluate(async () => {
    const p = await import('/js/solid/stores/propertiesStore.js');
    if (p.collapsedSections().lineEndings) p.toggleSection('lineEndings');
  });
  await page.locator('#prop-line-endings-section select').nth(1).selectOption('none');
  await page.evaluate(() => {
    const t = window.sw;
    t.prefs.setAsDefaultStyle(t.getActiveDocument().annotations.find(a => a.id === 'kop-bron'));
    t.setTool('callout');
  });
  await sleep({ x: 120, y: 200 }, { x: 330, y: 290 });
  const calloutDefault = await laatste('callout');
  for (const k of ['startHead', 'endHead', 'headSize']) assert.equal(calloutDefault[k], STIJL[k], `callout default: ${k}`);
  await page.keyboard.press('Escape');
  await leeg();

  // ── 3. A text box and a callout in a Tool Set, drawn, exported, imported ──
  await page.evaluate(async () => {
    const t = window.sw;
    await t.tsStore.replaceToolSetsCatalog({ version: 1, sets: [] });
    // The user's own default style is something else than the item.
    const p = t.state.preferences;
    for (const type of ['textbox', 'callout']) { p[type + 'StartHead'] = 'circle'; p[type + 'EndHead'] = 'closed'; p[type + 'HeadSize'] = 7; }
    p.textboxFontFamily = 'Courier New'; p.textboxFontSize = 9; p.calloutFontFamily = 'Courier New';
  });
  const eigenVoor = await voorkeuren();
  await maakVak('tv', 'textbox', STIJL);
  await maakVak('co', 'callout', { ...STIJL, strokeColor: '#00aa00', color: '#00aa00', fontFamily: 'Verdana', fontSize: 15 });
  const ids = await page.evaluate(async () => {
    const t = window.sw;
    const doc = t.getActiveDocument();
    const a = await t.tsStore.saveAnnotationToToolSet(doc.annotations.find((x) => x.id === 'tv'));
    const b = await t.tsStore.saveAnnotationToToolSet(doc.annotations.find((x) => x.id === 'co'));
    return { a, b, items: JSON.parse(JSON.stringify(t.tsStore.catalog().sets[0].items)) };
  });
  assert.ok(ids.a && ids.b, 'both items saved');
  assert.deepEqual(ids.items.map((i) => i.type), ['textbox', 'callout']);
  for (const item of ids.items) {
    assert.equal('text' in item.props, false, `${item.type}: the text is not part of the item`);
    assert.equal(item.props.fontFamily === 'Georgia' || item.props.fontFamily === 'Verdana', true, `${item.type}: the font is`);
  }
  // Context menu: enabled for a text box, disabled with a reason for a type that cannot be saved.
  await page.evaluate(() => {
    const t = window.sw;
    t.getActiveDocument().annotations.push(t.createAnnotation({ id: 'tel', type: 'count', page: 1, x: 600, y: 600, number: 1, color: '#e11d48' }));
    t.rendering.redrawAnnotations();
  });
  const menuStatus = async (id, x, y) => {
    await kies(id);
    const c = await naarClient(x, y);
    await page.mouse.click(c.x, c.y, { button: 'right' });
    await page.waitForSelector('.context-menu-item', { timeout: 10000 });
    const r = await page.evaluate(() => {
      const el = [...document.querySelectorAll('.context-menu-item')].find((e) => /Save to Tool Set|Opslaan in werkkist/.test(e.textContent));
      return el ? { disabled: el.classList.contains('disabled'), title: el.title } : null;
    });
    await page.keyboard.press('Escape');
    await page.mouse.click(5, 5);
    await rust();
    return r;
  };
  const menuTekst = await menuStatus('tv', 150, 130);
  assert.ok(menuTekst, 'the Save to Tool Set item is in the menu of a text box');
  assert.equal(menuTekst.disabled, false, 'and it is enabled');
  const menuTel = await menuStatus('tel', 612, 612);
  assert.ok(menuTel, 'the item is also in the menu of a type that cannot be saved');
  assert.equal(menuTel.disabled, true, 'and it is disabled');
  assert.match(menuTel.title, /can't be saved|kan nog niet/, 'with a reason');
  await page.evaluate(() => { const d = window.sw.getActiveDocument(); d.annotations.splice(d.annotations.findIndex((a) => a.id === 'tel'), 1); d.selectedAnnotation = null; d.selectedAnnotations = []; });

  // Export to a file text and import it again (the dialogs are not driven).
  const terug = await page.evaluate(async () => {
    const t = window.sw;
    const tekst = t.tsLib.serializeToolSets(t.tsStore.catalog().sets);
    await t.tsStore.replaceToolSetsCatalog({ version: 1, sets: [] });
    const id = (await t.tsStore.importToolSetFiles([{ name: 'x.opdstools', parsed: t.tsStore.parseToolSetsText(tekst, 'x.opdstools') }]))[0];
    return JSON.parse(JSON.stringify(t.tsStore.catalog().sets.find((s) => s.id === id)));
  });
  assert.deepEqual(terug.items.map((i) => i.type), ['textbox', 'callout'], 'both types are in the imported set');
  assert.equal(terug.items[1].props.fontFamily, 'Verdana');

  // Draw with each item: click the item, drag on the page.
  await leeg();
  const tekenMet = async (item, van, naar) => {
    await page.evaluate((id) => window.sw.tsStore.useToolSetItem(id), item.id);
    await rust();
    const actief = await page.evaluate(() => window.sw.state.currentTool);
    assert.equal(actief, item.type, `the ${item.type} tool is started`);
    const preview = await page.evaluate(async type => {
      const { buildAnnotationProps } = await import('/js/tools/annotation-creators.js');
      const p = buildAnnotationProps(type, 20, 20, 220, 120, {});
      return { startHead: p.startHead, endHead: p.endHead, headSize: p.headSize };
    }, item.type);
    assert.deepEqual(preview, { startHead: 'diamond', endHead: 'none', headSize: 9 }, 'preview uses the item before recordAdd');
    await sleep(van, naar);
    const ann = await laatste(item.type);
    for (const k of ['startHead', 'endHead', 'headSize']) assert.equal(ann[k], STIJL[k], `${item.type} item: ${k}`);
    await page.keyboard.press('Escape');
    await rust();
    return ann;
  };
  const tv = await tekenMet(terug.items[0], { x: 120, y: 400 }, { x: 330, y: 480 });
  assert.ok(tv, 'a text box was drawn with the item');
  for (const k of ['strokeColor', 'fillColor', 'lineWidth', 'borderStyle', 'fontFamily', 'fontSize', 'textColor', 'fontBold', 'fontUnderline', 'textAlign']) {
    assert.deepEqual(tv[k], STIJL[k], `item text box: ${k}`);
  }
  assert.equal(tv.text, '', 'the text of the item is not copied');
  const co = await tekenMet(terug.items[1], { x: 120, y: 600 }, { x: 330, y: 680 });
  assert.ok(co, 'a callout was drawn with the item');
  assert.equal(co.fontFamily, 'Verdana');
  assert.equal(co.fontSize, 15);
  assert.equal(co.strokeColor, '#00aa00');
  assert.equal(co.textColor, '#0044aa');

  // The user's own defaults are back and a plain text box is plain.
  await page.evaluate(async () => { await window.sw.tsStore.stopActiveItem(); });
  const na = await voorkeuren();
  const verschil = Object.keys({ ...eigenVoor, ...na }).filter((k) => k !== 'leftPanelTab' && JSON.stringify(eigenVoor[k]) !== JSON.stringify(na[k])); // the panel tab opens on purpose
  assert.deepEqual(verschil, [], 'the normal defaults did not change');
  await page.evaluate(() => window.sw.setTool('textbox'));
  await rust();
  await sleep({ x: 120, y: 750 }, { x: 330, y: 820 });
  const gewoon = await laatste('textbox');
  assert.equal(gewoon.endHead, 'closed', 'the own line ending is restored after the item');
  assert.equal(gewoon.fontFamily, 'Courier New', 'a text box after the item uses the own default again');
  await page.keyboard.press('Escape');

  assert.deepEqual(errors, [], 'no page errors');
  console.log('OK: named style keeps text settings; default style reaches the next text box; text box and callout in a Tool Set draw, export and import; None line ending survives defaults, preview and item use');
} finally {
  if (browser) await browser.close();
  await server.close();
  await rm(cache, { recursive: true, force: true }).catch(() => {});
}
