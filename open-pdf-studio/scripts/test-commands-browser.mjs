// Shortcuts for the items of the menus (#1593), in the real app: the shortcut
// does what the item does, at the cursor, and only when the item is available.
//   node scripts/test-commands-browser.mjs
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { createServer } from 'vite';
import { PDFDocument, StandardFonts } from 'pdf-lib';

const root = fileURLToPath(new URL('../', import.meta.url));
process.chdir(root);
const cache = await mkdtemp(path.join(tmpdir(), 'opds-commands-'));
const server = await createServer({ root, cacheDir: cache, logLevel: 'error', server: { host: '127.0.0.1', port: 18563, strictPort: false, hmr: false } });
let browser;
try {
  await server.listen();
  browser = await chromium.launch({ headless: true });
  const page = await browser.newPage({ viewport: { width: 1300, height: 900 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/`, { timeout: 120000 });
  await page.waitForSelector('[data-tab="view"]', { timeout: 120000 });

  // A tool set stored by an earlier session.
  await page.evaluate(async () => {
    const { schrijfOpslag } = await import('/js/core/opslag.js');
    schrijfOpslag('toolSets', JSON.stringify({ version: 1, sets: [{ id: 's1', name: 'Walls', items: [
      { id: 'i1', name: 'Red line', type: 'line', props: { strokeColor: '#ff0000' } }] }] }));
  });
  await page.reload();
  await page.waitForSelector('[data-tab="view"]', { timeout: 120000 });

  const pdf = await PDFDocument.create();
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  for (let i = 1; i <= 6; i++) {
    const p = pdf.addPage([600, 800]);
    p.drawText(`Sheet ${i} first line of text`, { x: 60, y: 700, size: 20, font });
    p.drawText('Second line 2026', { x: 60, y: 660, size: 20, font });
  }
  await page.evaluate(async (bytes) => {
    const { createTab } = await import('/js/ui/chrome/tabs.js');
    const { loadPDF } = await import('/js/pdf/loader.js');
    const { setTool } = await import('/js/tools/manager.js');
    const i18n = (await import('/js/i18n/config.js')).default;
    const { state } = await import('/js/core/state.ts');
    state.preferences.language = 'en';
    await i18n.changeLanguage('en');
    const { index } = createTab('/commands.pdf');
    await loadPDF('/commands.pdf', index, new Uint8Array(bytes));
    setTool('select');
  }, Array.from(await pdf.save()));
  await page.locator('#annotation-canvas').waitFor({ state: 'visible' });
  await page.waitForTimeout(1500);

  const sneltoetsen = (overrides) => page.evaluate(async (o) => {
    const { state } = await import('/js/core/state.ts');
    const { pasSneltoetsVoorkeurToe } = await import('/js/core/keybindings/app-shortcuts.js');
    state.preferences.keyboardShortcuts = { ...state.preferences.keyboardShortcuts, ...o };
    pasSneltoetsVoorkeurToe(state.preferences.keyboardShortcuts);
  }, overrides);
  const annotaties = () => page.evaluate(async () => {
    const { getActiveDocument } = await import('/js/core/state.ts');
    return JSON.parse(JSON.stringify(getActiveDocument().annotations));
  });
  const kies = (ids) => page.evaluate(async (ids) => {
    const { getActiveDocument } = await import('/js/core/state.ts');
    const d = getActiveDocument();
    d.selectedAnnotations = d.annotations.filter((a) => ids.includes(a.id));
    d.selectedAnnotation = d.selectedAnnotations[0] || null;
  }, ids);
  const punt = (x, y) => page.evaluate(async ({ x, y }) => {
    const { resolvePointerCoords } = await import('/js/tools/tool-context.js');
    const target = document.querySelector('#annotation-canvas'), r = target.getBoundingClientRect();
    const at = (dx, dy) => resolvePointerCoords({ target, clientX: r.x + dx, clientY: r.y + dy });
    const o = at(0, 0), u = at(1, 0), v = at(0, 1), a = u.x - o.x, b = v.x - o.x, c = u.y - o.y, d = v.y - o.y, det = a * d - b * c;
    return { x: r.x + ((x - o.x) * d - (y - o.y) * b) / det, y: r.y + (a * (y - o.y) - c * (x - o.x)) / det };
  }, { x, y });
  const beweeg = async (x, y) => { const p = await punt(x, y); await page.mouse.move(p.x - 2, p.y); await page.mouse.move(p.x, p.y); await page.waitForTimeout(100); };
  const druk = async (toets) => { await page.keyboard.press(toets); await page.waitForTimeout(500); };
  const ongedaan = async () => { await page.evaluate(async () => (await import('/js/core/undo-manager.js')).undo()); await page.waitForTimeout(200); };
  const melding = () => page.evaluate(() => document.querySelector('.status-bar')?.textContent || '');

  // ── Items of the context menu (#1593) ──
  await sneltoetsen({
    'menu:annotation.addLeader': ['Ctrl+Alt+L'], 'menu:annotation.removeLeader': ['Ctrl+Alt+K'],
    'menu:annotation.status.accepted': ['Ctrl+Alt+A'], 'menu:annotation.alignLeft': ['Ctrl+Alt+J'],
    'menu:page.snapshotTool': ['Ctrl+Alt+Y'], 'menu:file.workflows': ['Ctrl+Alt+W'], 'menu:tab.closeOtherTabs': ['Ctrl+Alt+O'],
    'menu:thumbnail.selectAll': ['Ctrl+Alt+T'],
  });
  await page.evaluate(async () => {
    const { getActiveDocument } = await import('/js/core/state.ts');
    const { createAnnotation } = await import('/js/annotations/factory.js');
    getActiveDocument().annotations = [
      createAnnotation({ id: 't1', type: 'textbox', page: 1, x: 200, y: 300, width: 160, height: 60, text: 'One', fontSize: 14 }),
      createAnnotation({ id: 't2', type: 'textbox', page: 1, x: 240, y: 500, width: 160, height: 60, text: 'Two', fontSize: 14 }),
      createAnnotation({ id: 't3', type: 'textbox', page: 1, x: 240, y: 620, width: 160, height: 60, text: 'Three', fontSize: 14, locked: true }),
    ];
  });
  await beweeg(345, 330); // the right half of t1
  await kies(['t1']);
  await druk('Control+Alt+l');
  let a = (await annotaties()).find((x) => x.id === 't1');
  assert.equal(a.type, 'callout', 'the shortcut added the leader');
  assert.ok(a.arrowX > a.x + a.width, 'on the side of the cursor, as the menu does with the click');
  assert.equal(await page.locator('.context-menu.visible').count(), 0, 'the menu is not left open');
  await ongedaan();
  assert.equal((await annotaties()).find((x) => x.id === 't1').type, 'textbox', 'one undo step');

  await kies(['t1']);
  await druk('Control+Alt+k');
  assert.match(await melding(), /Remove Leader.*not available/, 'not in the menu of a text box: a message');
  await kies(['t3']);
  await druk('Control+Alt+l');
  assert.equal((await annotaties()).find((x) => x.id === 't3').type, 'textbox', 'a locked text box: the item is off, so is the shortcut');
  await kies(['t1']);
  await druk('Control+Alt+a');
  assert.equal((await annotaties()).find((x) => x.id === 't1').status, 'accepted');
  await druk('Control+Alt+j');
  assert.equal((await annotaties()).find((x) => x.id === 't2').x, 240, 'align needs more than one');
  await kies(['t1', 't2']);
  await druk('Control+Alt+j');
  assert.equal((await annotaties()).find((x) => x.id === 't2').x, 200, 'the menu for several markups');
  await druk('Control+Alt+o');
  assert.match(await melding(), /Close other tabs.*not available/i, 'only one tab');
  await druk('Control+Alt+w');
  assert.ok(await page.locator('.modal-dialog, .dialog, [role="dialog"]').count() > 0, 'the File menu item opens its window');
  assert.equal(await page.locator('.app-menu-overlay').count(), 0);
  await page.keyboard.press('Escape');
  await page.evaluate(async () => (await import('/js/solid/stores/dialogStore.js')).closeDialog('document-workflows'));
  await kies([]);
  await druk('Control+Alt+t');
  assert.equal(await page.evaluate(async () => (await import('/js/solid/stores/panels/thumbnailStore.js')).getSelectedPagesArray().length), 6);

  // The menu shows the shortcut.
  await kies(['t1']);
  const p1 = await punt(280, 330);
  await page.mouse.click(p1.x, p1.y, { button: 'right' });
  await page.waitForTimeout(400);
  assert.match(await page.locator('.context-menu [data-cmd="menu:annotation.addLeader"]').textContent(), /Ctrl\+Alt\+L/);
  await page.keyboard.press('Escape');

  // ── Tool set items (#1592) ──
  await sneltoetsen({ 'toolset:i1': ['Ctrl+Alt+1'] });
  await page.waitForTimeout(1500);
  await druk('Control+Alt+1');
  await page.waitForTimeout(500);
  assert.equal(await page.evaluate(async () => (await import('/js/solid/stores/toolSetsStore.js')).activeItemId()), 'i1');
  assert.equal(await page.evaluate(async () => (await import('/js/core/state.ts')).state.currentTool), 'line');
  await page.evaluate(async () => (await import('/js/tools/manager.js')).setTool('select'));

  // ── Highlight and comment in the proofreading mode (#1416) ──
  await kies([]);
  await page.evaluate(async () => { (await import('/js/core/state.ts')).getActiveDocument().annotations = []; });
  await druk('F2');
  await page.waitForTimeout(800);
  await page.keyboard.press('Control+Home');
  for (let i = 0; i < 5; i++) await page.keyboard.press('Shift+ArrowRight');
  await druk('Control+h');
  assert.equal(await page.locator('.proofread-input.note').count(), 1, 'the comment can be typed at once');
  await page.keyboard.type('Sheet 2026');
  await druk('Enter');
  let n = await annotaties();
  assert.equal(n.length, 1);
  assert.equal(n[0].type, 'textHighlight');
  assert.equal(n[0].subject || n[0].text, 'Sheet 2026');
  for (let i = 0; i < 3; i++) await page.keyboard.press('ArrowRight');
  await druk('Control+m');
  await page.keyboard.type('Note 1');
  await druk('Enter');
  n = await annotaties();
  assert.equal(n[1].type, 'comment');
  assert.equal(n[1].text, 'Note 1');
  await druk('1'); // digits are typed, not a tool
  await druk('Enter');
  n = await annotaties();
  assert.equal(n[2].type, 'caret');
  assert.equal(n[2].text, '1');
  await ongedaan(); await ongedaan(); await ongedaan();
  assert.equal((await annotaties()).length, 0, 'each one undo step');
  await druk('F2');

  // MCP: the same commands.
  const lijst = await page.evaluate(async () => {
    const { sneltoetsen } = await import('/js/core/keybindings/app-shortcuts.js');
    return sneltoetsen.commands().filter((c) => c.id.startsWith('menu:')).length;
  });
  assert.ok(lijst > 120, `${lijst} menu commands`);

  assert.deepEqual(errors, [], 'no page errors');
  console.log('OK: shortcuts for menu items and tool set items; highlight and comment in the proofreading mode');
} finally {
  if (browser) await browser.close();
  await server.close();
  await rm(cache, { recursive: true, force: true }).catch(() => {});
}
