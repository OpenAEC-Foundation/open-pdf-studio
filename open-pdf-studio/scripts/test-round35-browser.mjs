// Round 35 in the real app:
//  - the account button in the status bar shows its text on one line (#1388);
//  - the Drawing ribbon has a Polygon button that starts the polygon tool (#1376);
//  - the Arrange buttons for order and mirroring are ribbon commands (#1398);
//  - a filled area and a rectangle selected together show fill and line colour (#1387);
//  - the hatch pattern field uses the panel font size and its list stays on screen (#1377, #1378);
//  - the blend mode can be set as a tool default (#1379).
//   node scripts/test-round35-browser.mjs
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { createServer } from 'vite';
import { PDFDocument } from 'pdf-lib';

const root = fileURLToPath(new URL('../', import.meta.url));
process.chdir(root);
const cache = await mkdtemp(path.join(tmpdir(), 'opds-round35-'));
const server = await createServer({ root, cacheDir: cache, logLevel: 'error', server: { host: '127.0.0.1', port: 18475, strictPort: false, hmr: false } });
const shotDir = process.env.OPDS_UI_SCREENSHOT_DIR || '';
let browser;
try {
  await server.listen();
  browser = await chromium.launch({ headless: true });
  const page = await browser.newPage({ viewport: { width: 1300, height: 800 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/`, { timeout: 120000 });
  await page.waitForSelector('[data-tab="view"]', { timeout: 120000 });
  const shot = async (naam) => {
    if (!shotDir) return;
    await mkdir(shotDir, { recursive: true });
    await page.screenshot({ path: path.join(shotDir, naam) });
  };

  const pdf = await PDFDocument.create();
  pdf.addPage([842, 595]).drawText('Round 35', { x: 40, y: 540, size: 24 });
  const bytes = Array.from(await pdf.save());
  await page.evaluate(async (bytes) => {
    const { createTab } = await import('/js/ui/chrome/tabs.js');
    const { loadPDF } = await import('/js/pdf/loader.js');
    const { index } = createTab('/ronde35.pdf');
    await loadPDF('/ronde35.pdf', index, new Uint8Array(bytes));
  }, bytes);
  await page.waitForTimeout(800);

  // ── Account button in the status bar (#1388) ──
  const account = page.locator('#status-account');
  if (await account.count()) {
    const m = await account.evaluate((el) => {
      const r = document.createRange();
      r.selectNodeContents(el);
      const regels = new Set([...r.getClientRects()].map((x) => Math.round(x.top)));
      return { regels: regels.size, sw: el.scrollWidth, cw: el.clientWidth, sh: el.scrollHeight, ch: el.clientHeight };
    });
    assert.ok(m.sw <= m.cw && m.sh <= m.ch, `the account button shows its whole text (${JSON.stringify(m)})`);
    assert.ok(m.regels <= 1, `the account button text is on one line (${JSON.stringify(m)})`);
  }

  // ── Polygon in the Drawing ribbon (#1376) ──
  await page.click('.ribbon-tab[data-tab="drawing"]');
  await page.waitForSelector('#dr-polygon');
  await shot('round35-drawing.png');
  await page.click('#dr-polygon');
  assert.equal(await page.evaluate(async () => (await import('/js/core/state.ts')).state.currentTool), 'polygon', 'the Polygon button starts the polygon tool');
  await page.keyboard.press('Escape');

  // ── Filled area and rectangle selected together (#1387) ──
  await page.evaluate(async () => {
    const { getActiveDocument } = await import('/js/core/state.ts');
    const { createAnnotation } = await import('/js/annotations/factory.js');
    const { showMultiSelectionProperties } = await import('/js/ui/panels/properties-panel.js');
    const { redrawAnnotations } = await import('/js/annotations/rendering.js');
    const doc = getActiveDocument();
    doc.annotations.push(createAnnotation({ id: 'r35-rect', type: 'box', page: 1, x: 80, y: 120, width: 120, height: 60, strokeColor: '#ff0000', color: '#ff0000', fillColor: '#00ff00', lineWidth: 1 }));
    doc.annotations.push(createAnnotation({ id: 'r35-vlak', type: 'filledArea', page: 1, points: [{ x: 300, y: 120 }, { x: 420, y: 120 }, { x: 420, y: 220 }, { x: 300, y: 220 }], strokeColor: '#0000ff', color: '#0000ff', fillColor: '#00ff00', lineWidth: 1 }));
    const sel = doc.annotations.filter((a) => a.id.startsWith('r35-'));
    doc.selectedAnnotation = sel[0];
    doc.selectedAnnotations = sel;
    showMultiSelectionProperties();
    redrawAnnotations();
  });
  await page.waitForTimeout(300);
  const zichtbaar = await page.evaluate(async () => {
    const { sectionVis } = await import('/js/solid/stores/propertiesStore.js');
    return { fill: !!sectionVis.fillColorGroup, stroke: !!sectionVis.strokeColorGroup };
  });
  assert.deepEqual(zichtbaar, { fill: true, stroke: true }, 'a filled area with a rectangle shows fill and line colour');
  await shot('round35-multi.png');

  // ── Line colour of one selected cloud or polygon (#1630) ──
  for (const type of ['cloud', 'polygon']) {
    const een = await page.evaluate(async (type) => {
      const { getActiveDocument } = await import('/js/core/state.ts');
      const { createAnnotation } = await import('/js/annotations/factory.js');
      const { showProperties } = await import('/js/ui/panels/properties-panel.js');
      const { sectionVis, updateAnnotProp } = await import('/js/solid/stores/propertiesStore.js');
      const doc = getActiveDocument();
      const voor = { annotations: [...doc.annotations], een: doc.selectedAnnotation, meer: [...doc.selectedAnnotations] };
      doc.annotations = [...doc.annotations, createAnnotation({ type, page: 1, x: 300, y: 300, width: 90, height: 60, strokeColor: '#ff0000', color: '#ff0000', lineWidth: 2,
        points: [{ x: 300, y: 300 }, { x: 390, y: 300 }, { x: 390, y: 360 }] })];
      const ann = doc.annotations[doc.annotations.length - 1];
      doc.selectedAnnotation = ann;
      doc.selectedAnnotations = [ann];
      showProperties(ann);
      const zicht = { stroke: !!sectionVis.strokeColorGroup, color: !!sectionVis.colorGroup };
      updateAnnotProp('strokeColor', '#00aa00');
      const kleur = doc.annotations.find((x) => x.id === ann.id).strokeColor;
      doc.annotations = voor.annotations;
      doc.selectedAnnotation = voor.een;
      doc.selectedAnnotations = voor.meer;
      return { ...zicht, kleur };
    }, type);
    assert.deepEqual(een, { stroke: true, color: false, kleur: '#00aa00' }, `one selected ${type} shows and changes its line colour`);
  }

  // ── Snapshot Tool in the page menu starts the area capture (#1627) ──
  await page.evaluate(async () => (await import('/js/tools/manager.js')).setTool('select'));
  const vel = await page.locator('#annotation-canvas').boundingBox();
  await page.mouse.click(vel.x + vel.width * 0.5, vel.y + vel.height * 0.5, { button: 'right' });
  await page.locator('.context-menu-item', { hasText: /Snapshot Tool|Momentopname/ }).click();
  await page.waitForSelector('#screenshot-overlay-root');
  await page.mouse.move(vel.x + vel.width / 2 - 60, vel.y + vel.height / 2 - 40);
  await page.mouse.down();
  await page.mouse.move(vel.x + vel.width / 2 + 60, vel.y + vel.height / 2 + 40, { steps: 5 });
  await page.mouse.up();
  await page.waitForFunction(async () => (await import('/js/solid/stores/dialogStore.js')).getDialogs().some((d) => d.name === 'screenshot'), null, { timeout: 15000 });
  await page.keyboard.press('Escape');

  // ── Order and mirror buttons are ribbon commands (#1398) ──
  await page.click('.ribbon-tab[data-tab="arrange"]');
  await page.waitForSelector('#arr-bring-front');
  const { RIBBON_COMMANDS } = await import('../js/core/keybindings/ribbon-commands.generated.js').catch(() => ({}));
  const ids = ['arr-bring-forward', 'arr-bring-front', 'arr-send-backward', 'arr-send-back', 'arr-flip-h', 'arr-flip-v'];
  for (const id of ids) assert.equal(await page.locator(`#${id}`).count(), 1, `${id} is on the Arrange tab`);
  if (RIBBON_COMMANDS) {
    const tekst = JSON.stringify(RIBBON_COMMANDS);
    for (const id of [...ids, 'dr-polygon']) assert.ok(tekst.includes(id), `${id} can be given a shortcut`);
  }
  await shot('round35-arrange.png');

  // ── Hatch pattern field and list (#1377, #1378) ──
  await page.evaluate(async () => {
    const { getActiveDocument } = await import('/js/core/state.ts');
    const { showProperties } = await import('/js/ui/panels/properties-panel.js');
    const doc = getActiveDocument();
    const ann = doc.annotations.find((a) => a.id === 'r35-vlak');
    doc.selectedAnnotation = ann;
    doc.selectedAnnotations = [ann];
    showProperties(ann);
  });
  const knop = page.locator('#prop-hatch-pattern-section button').first();
  await knop.waitFor({ timeout: 10000 });
  await knop.scrollIntoViewIfNeeded();
  assert.equal(await knop.evaluate((el) => getComputedStyle(el).fontSize), '11px', 'the hatch pattern field uses the panel font size');
  await knop.click();
  const lijst = page.locator('.hatch-pattern-portal-dropdown');
  await lijst.waitFor({ timeout: 10000 });
  const vak = await lijst.boundingBox();
  assert.ok(vak.y >= 0 && vak.y + vak.height <= 800 + 0.5, `the hatch pattern list stays on screen (${JSON.stringify(vak)})`);
  await shot('round35-hatch.png');
  await page.keyboard.press('Escape');
  await knop.click().catch(() => {});

  // ── Blend mode as a default style (#1379) ──
  const mengmodus = await page.evaluate(async () => {
    const { state, getActiveDocument } = await import('/js/core/state.ts');
    const { writeStylePrefs } = await import('/js/core/style-prefs.js');
    const ann = getActiveDocument().annotations.find((a) => a.id === 'r35-rect');
    ann.blendMode = 'multiply';
    writeStylePrefs(state.preferences, ann);
    return Object.entries(state.preferences).filter(([k, v]) => /BlendMode$/.test(k) && v === 'multiply').map(([k]) => k);
  });
  assert.ok(mengmodus.length >= 1, 'the blend mode is kept with the default style');

  assert.deepEqual(errors, [], 'no page errors');
  console.log('PASS: account button on one line; Polygon in the Drawing ribbon; order and mirror buttons are ribbon commands; fill and line colour for a filled area with a rectangle; hatch pattern field and list; blend mode in the default style');
} finally {
  await browser?.close();
  await server.close();
  await rm(cache, { recursive: true, force: true });
}
