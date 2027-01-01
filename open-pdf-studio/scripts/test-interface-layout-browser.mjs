// Own interface layout (#1395, #1612, #1615, #1616): collapse and hide ribbon
// groups, choose the drawing toolbar buttons and the left panel tabs, and find
// all of it again after a reload.
import assert from 'node:assert/strict';
import { createServer } from 'vite';
import { chromium } from 'playwright';
import { mkdtempSync, rmSync } from 'node:fs';
import { createServer as createSocket } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const cache = mkdtempSync(join(tmpdir(), 'opds-interface-'));
const shots = process.argv[2]; // optional folder for screenshots
// A free port: Vite reads port 0 as its fixed default.
const port = await new Promise((resolve) => {
  const s = createSocket().listen(0, '127.0.0.1', () => { const { port: p } = s.address(); s.close(() => resolve(p)); });
});
let server, browser;
try {
  server = await createServer({ root: fileURLToPath(new URL('..', import.meta.url)), cacheDir: cache, logLevel: 'error', server: { host: '127.0.0.1', port, hmr: false } });
  await server.listen();
  browser = await chromium.launch({ headless: true });
  const page = await browser.newPage({ viewport: { width: 1500, height: 900 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(`http://127.0.0.1:${port}`, { timeout: 120000 });
  const shot = async (name) => { if (shots) await page.screenshot({ path: join(shots, `${name}.png`) }); };
  const ready = () => page.waitForSelector('#tool-select', { timeout: 120000 });
  const tab = (id) => page.evaluate(async (t) => (await import('/js/solid/stores/ribbonStore.js')).setActiveTab(t), id);
  const layout = () => page.evaluate(async () => JSON.parse(JSON.stringify((await import('/js/core/state.ts')).state.preferences.interfaceLayout)));
  const dialogTab = (id) => page.locator(`[data-customize-tab="${id}"]`).click();
  const closeDialog = () => page.locator('.customize-dialog .pref-btn-primary').click();
  await ready();
  // A blank document: most buttons are disabled without one.
  const newDocument = () => page.evaluate(async () => {
    const m = await import('/js/pdf/loader.js');
    await m.createBlankPDF?.(595, 842, 1);
  });

  // ── Ribbon groups ──────────────────────────────────────────────────────
  await tab('drawing');
  const snap = page.locator('.ribbon-group[data-group="drawing.snap"]');
  await snap.waitFor();
  // Compact groups must fit all tools above their captions (#1735).
  async function checkGrid(id, minimum) {
    const group = page.locator(`.ribbon-group[data-group="${id}"]`);
    await group.waitFor({ state: 'visible' });
    await page.waitForFunction((key) => {
      const el = document.querySelector(`.ribbon-group[data-group="${key}"]`);
      return el?.matches('.ribbon-group-smal, .ribbon-group-compact:not(.ribbon-group-ruim)');
    }, id);
    const grid = await group.evaluate((el) => {
      const label = el.querySelector('.ribbon-group-label').getBoundingClientRect();
      const bounds = el.getBoundingClientRect();
      const tools = [...el.querySelectorAll('.ribbon-btn')].map((btn) => btn.getBoundingClientRect());
      return {
        count: tools.length,
        caption: label.height > 0 && Math.abs(label.bottom - bounds.bottom) <= 0.5,
        inside: tools.every(b => b.width && b.height && b.top >= bounds.top - 0.5 && b.bottom <= label.top + 0.5),
        columns: new Set(tools.map(b => b.left)).size,
      };
    });
    assert.ok(grid.count >= minimum && grid.caption && grid.inside, `${id} clipped: ${JSON.stringify(grid)}`);
    assert.equal(grid.columns, Math.ceil(grid.count / 3), `${id} packs three tools per column`);
  }
  // At 1500px the English Measure group may already show full text.
  await page.setViewportSize({ width: 1280, height: 900 });
  await checkGrid('drawing.draw', 23);
  await checkGrid('drawing.annotate', 14);
  await tab('comment');
  await checkGrid('comment.measure', 6);
  await page.setViewportSize({ width: 1500, height: 900 });
  await tab('drawing');
  await snap.waitFor();
  const wide = (await snap.boundingBox()).width;
  await snap.locator('.ribbon-group-label').click({ button: 'right' });
  await page.locator('[data-group-state="collapsed"]').click();
  await snap.locator('.ribbon-group-toggle').waitFor();
  assert.ok((await snap.boundingBox()).width < wide, 'the collapsed group takes less room');
  assert.equal(await page.locator('#dr-snap-master').isVisible(), false);
  await snap.locator('.ribbon-group-toggle').click();
  await page.locator('#dr-snap-master').waitFor({ state: 'visible' });
  await page.waitForTimeout(100);
  await shot('snap-open');
  const options = await snap.locator('.ribbon-group-content button:not([disabled])').count();
  assert.ok(options > 3, `all snap options are in the menu (${options})`);
  for (const box of await Promise.all((await snap.locator('.ribbon-group-content button').all()).map((b) => b.boundingBox()))) {
    assert.ok(box && box.x >= 0 && box.x + box.width <= 1500 && box.y + box.height <= 900, 'inside the window');
  }
  await page.keyboard.press('Escape');
  assert.equal(await page.locator('#dr-snap-master').isVisible(), false);

  const clip = page.locator('.ribbon-group[data-group="drawing.clipboard"]');
  await page.evaluate(async () => {
    const m = await import('/js/solid/stores/interfaceLayoutStore.js');
    m.zetGroepStand('drawing.clipboard', 'hidden');
  });
  assert.equal(await clip.isVisible(), false);

  // ── Drawing toolbar ────────────────────────────────────────────────────
  const strip = page.locator('.tp-docked-left:not(.tp-ext)');
  const before = await strip.locator('.tp-btn').count();
  assert.equal(before, 22, 'the default toolbar is unchanged');
  await strip.locator('.tp-docked-tools').click({ button: 'right', position: { x: 2, y: 2 } });
  await page.locator('[data-customize="palette"]').click();
  await page.locator('[data-available="rib:dr-room"]').click();
  await page.locator('#customize-add').click();
  for (const id of ['cloud', 'stamp']) {
    await page.locator(`[data-shown="${id}"]`).click();
    await page.locator('#customize-remove').click();
  }
  await page.locator('[data-shown="rib:dr-room"]').click();
  await page.locator('#customize-up').click();
  await shot('dialog-palette');
  const chosen = (await layout()).palette;
  assert.ok(chosen.includes('rib:dr-room') && !chosen.includes('cloud') && !chosen.includes('stamp'));

  // ── Left panel ─────────────────────────────────────────────────────────
  await dialogTab('panels');
  await page.locator('[data-panel-row="stamps"] input').uncheck();
  await page.locator('[data-panel-row="properties"] input').check();
  await page.locator('[data-panel-row="drawing-tools"] input').check();
  await page.locator('[data-panel-row="annotation-layers"]').click();
  for (let i = 0; i < 3; i++) await page.locator('#customize-up').click();
  await shot('dialog-panels');
  await dialogTab('ribbon');
  assert.equal(await page.locator('[data-group-select="drawing.clipboard"]').inputValue(), 'hidden');
  await shot('dialog-ribbon');
  await closeDialog();

  // ── After a restart ────────────────────────────────────────────────────
  const saved = await layout();
  await page.reload();
  await ready();
  assert.deepEqual(await layout(), saved);
  await tab('drawing');
  await snap.locator('.ribbon-group-toggle').waitFor();
  assert.equal(await clip.isVisible(), false);
  await strip.locator('[data-item="rib:dr-room"]').waitFor();
  assert.equal(await strip.locator('.tp-btn').count(), 21);
  await newDocument();
  await page.waitForFunction(() => !document.querySelector('.tp-btn[data-item="rib:dr-room"]')?.disabled, null, { timeout: 30000 });
  await strip.locator('[data-item="rib:dr-room"]').click();
  await page.waitForFunction(async () => (await import('/js/core/state.ts')).state.currentTool === 'room');
  assert.match(await strip.locator('[data-item="rib:dr-room"]').getAttribute('class'), /active/);
  // A button in a hidden group still answers (the toolbar and shortcuts use it).
  const reached = await page.evaluate(async () => (await import('/js/core/keybindings/app-shortcuts.js')).voerSneltoetsUit('ribbon:#dr-select'));
  assert.equal(reached, true);

  const tabs = () => page.locator('.left-panel-tabs button').evaluateAll((els) => els.map((e) => e.dataset.panel));
  const names = await tabs();
  assert.equal(names[3], 'annotation-layers', names.join(', '));
  assert.ok(!names.includes('stamps') && names.includes('properties'));
  await tab('view');
  await page.locator('#ribbon-annotation-layers').click();
  await page.locator('.left-panel .annotation-layers-panel').waitFor();
  assert.equal(await page.locator('.annotation-layers-panel').count(), 1);
  await shot('layers-tab');
  await page.locator('#ribbon-properties-panel').click();
  await page.locator('.left-panel #properties-panel').waitFor();
  assert.equal(await page.locator('#properties-panel').count(), 1, 'one properties panel');
  await shot('properties-tab');
  await page.locator('.left-panel-tabs').click({ button: 'right', position: { x: 10, y: 10 } });
  await page.locator('[data-panel-toggle="properties"]').click();
  await page.keyboard.press('Escape');
  await page.waitForFunction(() => !document.querySelector('.left-panel #properties-panel'));
  assert.equal(await page.locator('#properties-panel').count(), 1, 'back on the right side');

  // ── Extensions that come and go ────────────────────────────────────────
  const icon = '<svg viewBox="0 0 24 24"><path d="M4 4h16v16H4z"/></svg>';
  await page.evaluate(async (svg) => {
    const { lintRegister } = await import('/js/plugins/ribbon-tab-registry.js');
    const { maakBijdrageScope } = await import('/js/plugins/extension-contributions.js');
    const { registerToolPalette } = await import('/js/plugins/palette-registry.js');
    window.extRuns = 0;
    window.addExtension = () => {
      window.extScope = maakBijdrageScope('nl.example.frames');
      lintRegister.registreer(window.extScope, { id: 'nl.example.frames.main', label: 'Frames', groups: [
        { id: 'make', label: 'Make', items: [{ type: 'action', id: 'run', label: 'Run', icon: svg, size: 'large', onRun: () => { window.extRuns++; } }] }] });
      registerToolPalette({ id: 'nl.example.palette', label: 'Frames', tools: [{ id: 'frame', tool: 'box', label: 'Frame', icon: svg, group: 0, overrides: { lineWidth: 5 } }] });
    };
    window.removeExtension = async () => {
      window.extScope.ruimOp?.();
      lintRegister.afmelden(window.extScope, 'nl.example.frames.main');
      (await import('/js/plugins/palette-registry.js')).unregisterToolPalette('nl.example.palette');
    };
    window.addExtension();
    (await import('/js/solid/stores/dialogStore.js')).openDialog('customize-interface', { tab: 'palette' });
  }, icon);
  for (const id of ['ext:nl.example.frames:run', 'pal:nl.example.palette/frame']) {
    await page.locator(`[data-available="${id}"]`).dblclick();
    await strip.locator(`[data-item="${id}"]`).waitFor();
  }
  await dialogTab('ribbon');
  await page.locator('[data-group-select="nl.example.frames.main/make"]').selectOption('collapsed');
  await closeDialog();
  await strip.locator('[data-item^="ext:"]').click();
  await page.waitForFunction(() => window.extRuns === 1);
  await strip.locator('[data-item^="pal:"]').click();
  assert.deepEqual(await page.evaluate(async () => {
    const { state } = await import('/js/core/state.ts');
    return [state.currentTool, state.toolOverrides?.lineWidth];
  }), ['box', 5]);
  await tab('nl.example.frames.main');
  await page.locator('.ribbon-group[data-group="nl.example.frames.main/make"] .ribbon-group-toggle').waitFor();
  await tab('view');
  await page.evaluate(() => window.removeExtension());
  await strip.locator('[data-item^="ext:"]').waitFor({ state: 'detached' });
  assert.equal(await strip.locator('[data-item^="pal:"]').count(), 0);
  assert.ok((await layout()).palette.includes('ext:nl.example.frames:run'), 'kept for when the extension returns');
  await page.evaluate(() => window.addExtension());
  await strip.locator('[data-item^="ext:"]').waitFor();
  await page.evaluate(() => window.removeExtension());

  // ── Back to the default ────────────────────────────────────────────────
  await page.locator('#ribbon-workspace-btn').click();
  await page.locator('#ribbon-workspace-customize').click();
  for (const part of ['ribbon', 'palette', 'panels']) {
    await dialogTab(part);
    await page.locator('#customize-reset').click();
    assert.equal(await page.locator('#customize-reset').isDisabled(), true);
  }
  await closeDialog();
  assert.deepEqual(await layout(), { ribbon: {}, palette: null, panels: { order: [], visible: {} } });
  assert.equal(await strip.locator('.tp-btn').count(), 22);
  await tab('drawing');
  await clip.waitFor({ state: 'visible' });
  assert.deepEqual(errors, []);
  console.log('PASS: ribbon groups, drawing toolbar and left panel tabs can be arranged, survive a reload and go back to the default.');
} finally { await browser?.close(); await server?.close(); rmSync(cache, { recursive: true, force: true }); }
