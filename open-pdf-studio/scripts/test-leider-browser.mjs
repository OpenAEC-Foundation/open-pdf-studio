// Add and remove a leader with a right click (#1394) and the side where the
// leader leaves a callout (#1422), in the real app, with save and reload.
//   node scripts/test-leider-browser.mjs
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
const cache = await mkdtemp(path.join(tmpdir(), 'opds-leider-'));
const server = await createServer({ root, cacheDir: cache, logLevel: 'error', server: { host: '127.0.0.1', port: 18504, strictPort: false, hmr: false } });
let browser;
try {
  await server.listen();
  browser = await chromium.launch({ headless: true });
  const page = await browser.newPage({ viewport: { width: 1300, height: 900 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/`, { timeout: 120000 });
  await page.waitForSelector('[data-tab="view"]', { timeout: 120000 });

  const pdf = await PDFDocument.create();
  pdf.addPage([600, 800]);
  const bytes = Array.from(await pdf.save());
  await page.evaluate(async (bytes) => {
    const { createTab } = await import('/js/ui/chrome/tabs.js');
    const { loadPDF } = await import('/js/pdf/loader.js');
    const { setTool } = await import('/js/tools/manager.js');
    const i18n = (await import('/js/i18n/config.js')).default;
    const { state } = await import('/js/core/state.ts');
    state.preferences.language = 'en';
    await i18n.changeLanguage('en');
    const { index } = createTab('/leider.pdf');
    await loadPDF('/leider.pdf', index, new Uint8Array(bytes));
    setTool('select');
  }, bytes);
  await page.locator('#annotation-canvas').waitFor({ state: 'visible' });
  await page.waitForTimeout(1500);

  const klaarmaken = () => page.evaluate(async () => {
    const { getActiveDocument } = await import('/js/core/state.ts');
    const { createAnnotation } = await import('/js/annotations/factory.js');
    const { redrawAnnotations } = await import('/js/annotations/rendering.js');
    (await import('/js/solid/stores/contextMenuStore.js')).hideMenu();
    const doc = getActiveDocument();
    doc.annotations = [
      createAnnotation({ id: 'tb1', type: 'textbox', page: 1, x: 200, y: 300, width: 160, height: 60, text: 'Hello leader',
        fontSize: 14, fillColor: '#ffffd0', strokeColor: '#cc0000', color: '#cc0000', lineWidth: 2, borderEffect: 'cloudy', cloudIntensity: 1 }),
      createAnnotation({ id: 'tb2', type: 'textbox', page: 1, x: 200, y: 500, width: 160, height: 60, text: 'Rotated',
        fontSize: 14, rotation: 30 }),
      createAnnotation({ id: 'tb3', type: 'textbox', page: 1, x: 200, y: 650, width: 160, height: 60, text: 'Locked', locked: true }),
    ];
    window.fixture = { doc, getActiveDocument };
    redrawAnnotations();
  });
  const punt = (x, y) => page.evaluate(async ({ x, y }) => {
    const { resolvePointerCoords } = await import('/js/tools/tool-context.js');
    const target = document.querySelector('#annotation-canvas'), r = target.getBoundingClientRect();
    const at = (dx, dy) => resolvePointerCoords({ target, clientX: r.x + dx, clientY: r.y + dy });
    const o = at(0, 0), u = at(1, 0), v = at(0, 1), a = u.x - o.x, b = v.x - o.x, c = u.y - o.y, d = v.y - o.y, det = a * d - b * c;
    return { x: r.x + ((x - o.x) * d - (y - o.y) * b) / det, y: r.y + (a * (y - o.y) - c * (x - o.x)) / det };
  }, { x, y });
  const rechtsklik = async (x, y) => {
    let p = await punt(x, y);
    await page.mouse.move(p.x - 3, p.y - 3, { steps: 3 });
    await page.waitForTimeout(300);
    p = await punt(x, y);
    await page.mouse.move(p.x, p.y, { steps: 3 });
    await page.waitForTimeout(150);
    await page.mouse.click(p.x, p.y, { button: 'right' });
    await page.waitForTimeout(250);
  };
  const item = (label) => page.locator('.context-menu .context-menu-item').filter({ hasText: label }).first();
  const kies = async (label) => { await item(label).click(); await page.waitForTimeout(300); };
  const ann = (id) => page.evaluate((id) => {
    const a = window.fixture.getActiveDocument().annotations.find((x) => x.id === id);
    return a ? JSON.parse(JSON.stringify(a)) : null;
  }, id);
  const ongedaan = async () => { await page.evaluate(async () => (await import('/js/core/undo-manager.js')).undo()); await page.waitForTimeout(200); };
  const opnieuw = async () => { await page.evaluate(async () => (await import('/js/core/undo-manager.js')).redo()); await page.waitForTimeout(200); };
  const vastleggenEnLaden = (naam) => page.evaluate(async (naam) => {
    const { getActiveDocument } = await import('/js/core/state.ts');
    const { bouwMomentopname } = await import('/js/pdf/saver.js');
    const { createTab } = await import('/js/ui/chrome/tabs.js');
    const { loadPDF } = await import('/js/pdf/loader.js');
    const opgeslagen = await bouwMomentopname(getActiveDocument());
    const { index } = createTab(`/${naam}.pdf`);
    await loadPDF(`/${naam}.pdf`, index, new Uint8Array(opgeslagen));
    await new Promise((r) => setTimeout(r, 800));
    window.fixture = { getActiveDocument };
    return opgeslagen.length;
  }, naam);

  // ── Part 1: Add Leader on a plain text box, left half ──
  await klaarmaken();
  const voor = await ann('tb1');
  await rechtsklik(215, 330);
  assert.equal(await item('Remove Leader').count(), 0, 'a plain text box has no Remove Leader');
  await kies('Add Leader');
  let c = await ann('tb1');
  assert.equal(c.type, 'callout', 'the text box became a callout');
  assert.ok(c.arrowX < c.x, 'left half: the leader goes out on the left');
  assert.ok(c.arrowX > 0 && c.arrowY > 0 && c.arrowX < 600 && c.arrowY < 800, 'tip inside the page');
  assert.equal(c.armOriginX, c.x, 'it leaves the left edge');
  for (const k of ['id', 'text', 'x', 'y', 'width', 'height', 'fontSize', 'fillColor', 'strokeColor', 'lineWidth', 'borderEffect', 'cloudIntensity']) {
    assert.deepEqual(c[k], voor[k], `${k} stays`);
  }
  // one undo step brings back the old object including its type
  await ongedaan();
  let t = await ann('tb1');
  assert.equal(t.type, 'textbox');
  assert.equal(t.arrowX, undefined, 'no arrow after undo');
  assert.deepEqual({ ...t, modifiedAt: 0 }, { ...voor, modifiedAt: 0 }, 'the object is as before');
  await opnieuw();
  assert.equal((await ann('tb1')).type, 'callout', 'redo makes it a callout again');
  await ongedaan();

  // right half
  await rechtsklik(350, 330);
  await kies('Add Leader');
  c = await ann('tb1');
  assert.equal(c.type, 'callout');
  assert.ok(c.arrowX > c.x + c.width, 'right half: the leader goes out on the right');
  assert.equal(c.armOriginX, c.x + c.width);

  // a second leader on the callout (left half)
  await rechtsklik(215, 340);
  await kies('Add Leader');
  c = await ann('tb1');
  assert.equal(c.type, 'callout');
  assert.equal(c.leaders.length, 1, 'the callout has one extra leader');
  assert.ok(c.leaders[0].tipX < c.x, 'the extra leader goes out on the left');

  // save and reload: both leaders come back
  const lengte = await vastleggenEnLaden('leider-terug');
  assert.ok(lengte > 0);
  let g = await ann('tb1');
  if (!g) g = await page.evaluate(() => JSON.parse(JSON.stringify(window.fixture.getActiveDocument().annotations.find((x) => x.type === 'callout'))));
  assert.equal(g.type, 'callout', 'after reload still a callout');
  assert.ok(Math.abs(g.arrowX - c.arrowX) < 1 && Math.abs(g.arrowY - c.arrowY) < 1, 'main tip survives');
  assert.equal(g.leaders?.length, 1, 'the extra leader survives');
  assert.ok(Math.abs(g.leaders[0].tipX - c.leaders[0].tipX) < 1, 'extra tip survives');
  assert.equal(g.text, 'Hello leader');
  const gid = g.id;
  await page.evaluate(() => { window.fixture.gid = null; });

  // Remove Leader: click on the extra leader's tip removes only that one
  const geladen = () => page.evaluate((gid) => JSON.parse(JSON.stringify(window.fixture.getActiveDocument().annotations.find((x) => x.id === gid))), gid);
  const trek = await page.evaluate(async () => {
    const { redrawAnnotations } = await import('/js/annotations/rendering.js');
    redrawAnnotations();
  });
  let l = await geladen();
  await rechtsklik(l.leaders[0].tipX, l.leaders[0].tipY);
  await kies('Remove Leader');
  l = await geladen();
  assert.equal(l.type, 'callout', 'one leader left: still a callout');
  assert.equal(l.leaders?.length || 0, 0, 'the clicked extra leader is gone');
  assert.ok(Math.abs(l.arrowX - c.arrowX) < 1, 'the main leader stays');
  // Remove the last one: back to a plain text box
  await rechtsklik(l.arrowX, l.arrowY);
  await kies('Remove Leader');
  l = await geladen();
  assert.equal(l.type, 'textbox', 'the last leader gone: a plain text box again');
  assert.equal(l.arrowX, undefined);
  assert.equal(l.text, 'Hello leader');
  assert.equal(l.lineWidth, 2);
  assert.equal(l.borderEffect, 'cloudy');
  await ongedaan();
  assert.equal((await geladen()).type, 'callout', 'undo gives the callout back');
  await opnieuw();

  // Textbox after remove saves and reloads as a plain text box
  await vastleggenEnLaden('leider-weg');
  const zonder = await page.evaluate((gid) => JSON.parse(JSON.stringify(window.fixture.getActiveDocument().annotations.find((x) => x.text === 'Hello leader'))), gid);
  assert.equal(zonder.type, 'textbox', 'reloaded as a plain text box');

  // Locked and rotated: disabled
  await klaarmaken();
  await rechtsklik(215, 680);
  assert.ok(await item('Add Leader').evaluate((el) => el.classList.contains('disabled')), 'locked: Add Leader is disabled');
  await page.keyboard.press('Escape');
  await klaarmaken();
  await rechtsklik(230, 530);
  assert.ok(await item('Add Leader').evaluate((el) => el.classList.contains('disabled')), 'rotated text box: Add Leader is disabled');
  await page.evaluate(async () => (await import('/js/solid/stores/contextMenuStore.js')).hideMenu());

  // ── Part 2: Leader side ──
  await page.evaluate(async () => {
    const { getActiveDocument } = await import('/js/core/state.ts');
    const { createAnnotation } = await import('/js/annotations/factory.js');
    const { redrawAnnotations } = await import('/js/annotations/rendering.js');
    const doc = getActiveDocument();
    doc.annotations = [createAnnotation({ id: 'co1', type: 'callout', page: 1, x: 250, y: 300, width: 150, height: 60,
      arrowX: 100, arrowY: 330, kneeX: 220, kneeY: 330, armOriginX: 250, armOriginY: 330, text: 'Side', fontSize: 14 })];
    window.fixture = { getActiveDocument };
    redrawAnnotations();
  });
  let co = await ann('co1');
  assert.equal(co.leaderSide, undefined, 'default: no side chosen = Automatic');
  await rechtsklik(300, 330);
  await item('Leader Side').hover();
  await page.waitForTimeout(200);
  await page.locator('.context-menu-submenu-content .context-menu-item').filter({ hasText: 'Bottom' }).click();
  await page.waitForTimeout(300);
  co = await ann('co1');
  assert.equal(co.leaderSide, 'bottom');
  assert.deepEqual([co.armOriginX, co.armOriginY], [325, 360], 'leaves the middle of the bottom edge although the tip is on the left');
  assert.ok(co.kneeY > 360);
  assert.ok(co.arrowX === 100 && co.arrowY === 330, 'the tip did not move');
  // moving the box keeps the side
  await page.evaluate(async () => {
    const { getActiveDocument } = await import('/js/core/state.ts');
    const { applyMove } = await import('/js/annotations/transforms.js');
    const { recalcCalloutLeader } = await import('/js/annotations/transforms.js');
    const a = getActiveDocument().annotations[0];
    a.x += 40; a.y -= 30; recalcCalloutLeader(a);
  });
  co = await ann('co1');
  assert.deepEqual([co.armOriginX, co.armOriginY], [365, 330], 'moved box keeps the bottom side');
  await ongedaan();
  assert.equal((await ann('co1')).leaderSide, undefined, 'undo gives Automatic back');
  await opnieuw();

  // save and reload: the side stays; the saved /CL shows the real line
  const pdfBytes = await page.evaluate(async () => {
    const { getActiveDocument } = await import('/js/core/state.ts');
    const { bouwMomentopname } = await import('/js/pdf/saver.js');
    return Array.from(await bouwMomentopname(getActiveDocument()));
  });
  await page.evaluate(async (b) => {
    const { createTab } = await import('/js/ui/chrome/tabs.js');
    const { loadPDF } = await import('/js/pdf/loader.js');
    const { getActiveDocument } = await import('/js/core/state.ts');
    const { index } = createTab('/leider-zijde.pdf');
    await loadPDF('/leider-zijde.pdf', index, new Uint8Array(b));
    await new Promise((r) => setTimeout(r, 800));
    window.fixture = { getActiveDocument };
  }, pdfBytes);
  const { PDFDocument: PD, PDFName } = await import('pdf-lib');
  const gelezen = await PD.load(Uint8Array.from(pdfBytes));
  const dict = gelezen.getPages()[0].node.Annots().asArray().map((r) => gelezen.context.lookup(r)).find((d) => d.get(PDFName.of('OPS_LeaderSide')));
  assert.ok(dict, 'the private key /OPS_LeaderSide is in the file');
  assert.equal(dict.get(PDFName.of('OPS_LeaderSide')).toString(), '/bottom');
  assert.ok(dict.get(PDFName.of('CL')), '/CL is there for other readers');
  const cl = dict.get(PDFName.of('CL')).asArray().map((n) => n.asNumber());
  const na = await page.evaluate(() => JSON.parse(JSON.stringify(window.fixture.getActiveDocument().annotations.find((x) => x.type === 'callout'))));
  assert.equal(na.leaderSide, 'bottom', 'the side is read back');
  assert.deepEqual([na.armOriginX, na.armOriginY].map(Math.round), [325, 360]);
  // /CL: x,y of tip, knee, arm in PDF space (y up on an 800 high page)
  assert.deepEqual([cl[4], cl[5]].map(Math.round), [325, 800 - 360], '/CL ends in the arm origin on the bottom edge');
  // a file without the key is Automatic
  const oud = await page.evaluate(async () => {
    const { getActiveDocument } = await import('/js/core/state.ts');
    const { bouwMomentopname } = await import('/js/pdf/saver.js');
    const { createTab } = await import('/js/ui/chrome/tabs.js');
    const { loadPDF } = await import('/js/pdf/loader.js');
    const a = getActiveDocument().annotations.find((x) => x.type === 'callout');
    delete a.leaderSide;
    const b = await bouwMomentopname(getActiveDocument());
    const { index } = createTab('/leider-auto.pdf');
    await loadPDF('/leider-auto.pdf', index, new Uint8Array(b));
    await new Promise((r) => setTimeout(r, 800));
    return JSON.parse(JSON.stringify(getActiveDocument().annotations.find((x) => x.type === 'callout')));
  });
  assert.equal(oud.leaderSide, undefined, 'without the key: Automatic');

  // the Properties panel: choose Left
  await page.evaluate(async () => {
    const { getActiveDocument } = await import('/js/core/state.ts');
    const { showProperties } = await import('/js/ui/panels/properties-panel.js');
    const d = getActiveDocument();
    const a = d.annotations.find((x) => x.type === 'callout');
    d.selectedAnnotation = a; d.selectedAnnotations = [a];
    showProperties(a);
    window.fixture = { getActiveDocument };
  });
  await page.waitForTimeout(400);
  const keuze = page.locator('#prop-line-endings-section select').last();
  await keuze.selectOption('left');
  await page.waitForTimeout(300);
  const links = await page.evaluate(() => JSON.parse(JSON.stringify(window.fixture.getActiveDocument().annotations.find((x) => x.type === 'callout'))));
  assert.equal(links.leaderSide, 'left');
  assert.equal(links.armOriginX, links.x, 'the panel puts the leader on the left edge');

  assert.deepEqual(errors, [], 'no page errors');
  console.log('OK: Add/Remove Leader by right click (both types, undo, save, reload); Leader Side (menu, panel, move, save, reload)');
} finally {
  if (browser) await browser.close();
  await server.close();
  await rm(cache, { recursive: true, force: true }).catch(() => {});
}
