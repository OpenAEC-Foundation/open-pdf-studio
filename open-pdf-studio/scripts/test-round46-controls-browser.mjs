// Round 46, controls, in the real app:
//  - Ctrl+Z / Ctrl+Y / Backspace on the points of a drawing in progress (#1599);
//  - a DWG/DXF path opens the CAD import window (#1602);
//  - Ctrl+A and typing in the font size field while editing page text changes
//    the size, not the text (#1587).
//   node scripts/test-round46-controls-browser.mjs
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
const cache = await mkdtemp(path.join(tmpdir(), 'opds-round46c-'));
const server = await createServer({ root, cacheDir: cache, logLevel: 'error', server: { host: '127.0.0.1', port: 18546, strictPort: false, hmr: false } });
let browser;
try {
  await server.listen();
  browser = await chromium.launch({ headless: true });
  const page = await browser.newPage({ viewport: { width: 1400, height: 900 } });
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
    const { index } = createTab('/ronde46.pdf');
    await loadPDF('/ronde46.pdf', index, new Uint8Array(bytes));
  }, bytes);
  await page.waitForTimeout(1000);

  // ── Points of a drawing in progress (#1599) ──
  const vak = await page.evaluate(() => {
    const r = document.getElementById('annotation-canvas').getBoundingClientRect();
    return { x: r.left, y: r.top, w: r.width, h: r.height };
  });
  const plek = (fx, fy) => [vak.x + vak.w * fx, vak.y + vak.h * fy];
  const klik = async (fx, fy) => {
    const [x, y] = plek(fx, fy);
    await page.mouse.move(x, y, { steps: 3 });
    await page.waitForTimeout(150);
    await page.mouse.down();
    await page.mouse.up();
    await page.waitForTimeout(150);
  };
  const toets = async (t) => { await page.keyboard.press(t); await page.waitForTimeout(200); };
  const kies = async (tool) => {
    await page.evaluate(async (tool) => {
      const { setTool } = await import('/js/tools/manager.js');
      setTool('select');
      setTool(tool);
    }, tool);
    await page.waitForTimeout(150);
  };
  const stand = () => page.evaluate(async () => {
    const { state, getActiveDocument } = await import('/js/core/state.ts');
    const { getTool } = await import('/js/tools/tool-registry.js');
    const s = getTool(state.currentTool)?.puntStand?.({ state });
    return {
      tool: state.currentTool,
      punten: s ? s.points.length : null,
      fase: s?.phase ?? null,
      annotaties: getActiveDocument().annotations.map((a) => a.type),
    };
  });
  const leeg = () => page.evaluate(async () => {
    const { getActiveDocument } = await import('/js/core/state.ts');
    const doc = getActiveDocument();
    doc.annotations.length = 0;
    doc.undoStack.length = 0;
    doc.redoStack.length = 0;
  });
  const hoeken = [[0.2, 0.2], [0.5, 0.2], [0.5, 0.5], [0.2, 0.5]];
  const tekenPunten = async (n) => { for (let i = 0; i < n; i++) await klik(...hoeken[i]); };

  // Every tool that places its points one by one: two back, one forward,
  // Backspace, then down to nothing.
  for (const [tool, max] of [
    ['measureArea', 3], ['measurePerimeter', 3], ['filledArea', 3], ['polyline', 3], ['cloudPolyline', 3],
    ['spline', 3], ['splineArrow', 3], ['polygon', 3], ['systeemraster', 3], ['measureDistance', 2],
    ['measureAngle', 2], ['arc', 2], ['line', 1], ['wall', 1],
  ]) {
    await leeg();
    await kies(tool);
    await tekenPunten(max);
    assert.equal((await stand()).punten, max, `${tool}: ${max} points placed`);
    for (let n = max - 1; n >= 0; n--) {
      await toets('Control+z');
      assert.equal((await stand()).punten, n, `${tool}: Ctrl+Z leaves ${n} points`);
    }
    await toets('Control+y');
    assert.equal((await stand()).punten, 1, `${tool}: Ctrl+Y puts a point back`);
    await toets('Backspace');
    assert.equal((await stand()).punten, 0, `${tool}: Backspace removes the point too`);
    assert.equal((await stand()).tool, tool, `${tool}: the tool stays active`);
    assert.deepEqual((await stand()).annotaties, [], `${tool}: nothing was added`);
  }

  // Draw on after Ctrl+Z; the finished measurement is one undo step.
  await leeg();
  await kies('measureArea');
  await tekenPunten(3);
  await klik(0.7, 0.7); // misclick
  await toets('Control+z');
  await klik(...hoeken[3]);
  await toets('Enter');
  const vlak = await page.evaluate(async () => {
    const { getActiveDocument } = await import('/js/core/state.ts');
    const a = getActiveDocument().annotations;
    return { n: a.length, punten: a[0]?.points?.length, maxY: Math.max(...(a[0]?.points || []).map((p) => p.y)) };
  });
  assert.equal(vlak.n, 1, 'one area measurement');
  assert.equal(vlak.punten, 4, 'with the four corners, without the misclick');
  await toets('Control+z');
  assert.deepEqual((await stand()).annotaties, [], 'the finished area undoes as one step');
  await toets('Control+y');
  assert.deepEqual((await stand()).annotaties, ['measureArea'], 'and comes back as one step');

  // A closed outer contour opens again.
  await leeg();
  await kies('filledArea');
  await tekenPunten(3);
  await klik(...hoeken[0]);
  assert.equal((await stand()).fase, 'holes', 'the outer contour is closed');
  await toets('Control+z');
  assert.deepEqual([(await stand()).fase, (await stand()).punten], ['outer', 3], 'Ctrl+Z opens it again');
  await kies('select');

  // Wall chain: Ctrl+Z removes the last wall and draws on from before it.
  await leeg();
  await kies('wall');
  await tekenPunten(3);
  assert.equal((await stand()).annotaties.length, 2, 'two walls');
  const begin = () => page.evaluate(async () => {
    const { getTool } = await import('/js/tools/tool-registry.js');
    return getTool('wall').puntStand().points[0] || null;
  });
  const na2 = await begin();
  await toets('Control+z');
  assert.equal((await stand()).annotaties.length, 1, 'the last wall is gone');
  const na1 = await begin();
  assert.notDeepEqual(na1, na2, 'the chain goes on from the previous point');
  await toets('Control+z');
  assert.equal((await stand()).annotaties.length, 0, 'the first wall is gone');
  await toets('Control+z');
  assert.equal(await begin(), null, 'no points left: drawing cancelled');
  await toets('Control+y');
  assert.ok(await begin(), 'the start point is back');
  await toets('Control+y');
  await toets('Control+y');
  assert.equal((await stand()).annotaties.length, 2, 'both walls are back');
  assert.deepEqual(await begin(), na2, 'and the chain goes on from the last point');
  await kies('select');

  // Nothing being drawn: Ctrl+Z works on the document as before.
  await toets('Control+z');
  assert.equal((await stand()).annotaties.length, 1, 'plain undo with the select tool');

  // ── A drawing handed over by path (#1602) ──
  // The desktop start-up and second-start routes end in this queue; main.js
  // gives it openOmzetten for DWG/DXF and DWF/DWFx.
  const cad = await page.evaluate(async () => {
    const { createFileOpenQueue } = await import('/js/pdf/queued-load.js');
    const { openOmzetten } = await import('/js/pdf/open-omzetten.js');
    const { getDialogs, closeDialog } = await import('/js/solid/stores/dialogStore.js');
    const { aantalInWachtrij } = await import('/js/pdf/cad-import.js');
    const { state } = await import('/js/core/state.ts');
    const tabs = state.documents.length;
    const openFiles = createFileOpenQueue({
      documents: () => state.documents,
      createTab: () => { throw new Error('a drawing must not get a tab'); },
      switchToTab: () => {}, loadPDF: async () => {}, openConverted: openOmzetten,
    });
    await openFiles(['C:\\werk\\plan.DWG', 'C:\\werk\\detail.dxf']);
    const venster = getDialogs().find((d) => d.name === 'cad-import');
    const uit = { pad: venster?.data?.path ?? venster?.props?.path ?? null, wachtend: aantalInWachtrij(), tabs: state.documents.length - tabs };
    closeDialog('cad-import');
    return uit;
  });
  assert.equal(cad.pad, 'C:\\werk\\plan.DWG', 'the CAD import window opens for the first drawing');
  assert.equal(cad.wachtend, 1, 'the second drawing waits for its turn');
  assert.equal(cad.tabs, 0, 'no empty tab is left behind');

  // ── Font size of existing page text, Edit Text tool (#1587) ──
  const metTekst = await PDFDocument.create();
  const helv = await metTekst.embedFont(StandardFonts.Helvetica);
  metTekst.addPage([842, 595]).drawText('Existing page text', { x: 60, y: 420, size: 16, font: helv });
  await page.evaluate(async (bytes) => {
    const { createTab } = await import('/js/ui/chrome/tabs.js');
    const { loadPDF } = await import('/js/pdf/loader.js');
    const { index } = createTab('/ronde46-tekst.pdf');
    await loadPDF('/ronde46-tekst.pdf', index, new Uint8Array(bytes));
    const { setTool } = await import('/js/tools/manager.js');
    setTool('editText');
  }, Array.from(await metTekst.save()));
  const regel = page.locator('.textLayer span', { hasText: 'Existing page text' }).first();
  await regel.waitFor({ state: 'visible' });
  await page.waitForTimeout(500);
  const dicht = page.locator('.properties-panel-collapsed-content');
  if (await dicht.isVisible()) await dicht.click();
  const plek2 = await regel.boundingBox();
  await page.mouse.click(plek2.x + plek2.width / 2, plek2.y + plek2.height / 2);
  const grootte = page.locator('.property-group', { hasText: /Font Size|Tekengrootte/ }).locator('input.pref-combo-input').first();
  await grootte.waitFor({ state: 'visible' });
  assert.equal(await grootte.inputValue(), '16', 'the panel shows the size of the page text');
  await grootte.click();
  await page.keyboard.press('Control+a'); // select the value, then type over it
  await page.keyboard.type('28', { delay: 60 });
  await page.waitForTimeout(300);
  await page.mouse.click(1000, 700); // click away from the editor: commit
  await page.waitForTimeout(600);
  const bewerkt = await page.evaluate(async () => {
    const { getActiveDocument } = await import('/js/core/state.ts');
    return (getActiveDocument().textEdits || []).map((e) => ({ tekst: e.newText, grootte: e.fontSize }));
  });
  assert.deepEqual(bewerkt, [{ tekst: 'Existing page text', grootte: 28 }], 'the size changes, the text stays');

  assert.deepEqual(errors, [], 'no page errors');
  console.log('OK: round 46 controls');
} finally {
  if (browser) await browser.close();
  await server.close();
  await rm(cache, { recursive: true, force: true }).catch(() => {});
}
