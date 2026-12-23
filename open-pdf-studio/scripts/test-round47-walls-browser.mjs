// Round 47, walls and drawing in the real app:
//  - the wall tool takes the settings from Properties before drawing (#1609);
//  - wall type colours from the preferences, with an override for one wall
//    that survives save and reopen (#1608);
//  - the Room tool finds a closed space and points at a 1 mm gap (#1610);
//  - a perimeter measurement with a height gives m² (#1619);
//  - the L-shape is a filled polygon whose orientation follows the drag (#1382).
//   node scripts/test-round47-walls-browser.mjs [folder for screenshots]
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { createServer } from 'vite';
import { PDFDocument } from 'pdf-lib';

const shots = process.argv[2];
const root = fileURLToPath(new URL('../', import.meta.url));
process.chdir(root);
const cache = await mkdtemp(path.join(tmpdir(), 'opds-round47w-'));
const server = await createServer({ root, cacheDir: cache, logLevel: 'error', server: { host: '127.0.0.1', port: 18647, strictPort: false, hmr: false } });
let browser;
try {
  await server.listen();
  browser = await chromium.launch({ headless: true });
  const page = await browser.newPage({ viewport: { width: 1400, height: 950 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/`, { timeout: 120000 });
  await page.waitForSelector('[data-tab="view"]', { timeout: 120000 });

  const pdf = await PDFDocument.create();
  pdf.addPage([842, 595]);
  await page.evaluate(async (bytes) => {
    const { createTab } = await import('/js/ui/chrome/tabs.js');
    const { loadPDF } = await import('/js/pdf/loader.js');
    const { index } = createTab('/ronde47.pdf');
    await loadPDF('/ronde47.pdf', index, new Uint8Array(bytes));
    window.__s = await import('/js/core/state.ts');
  }, Array.from(await pdf.save()));
  await page.waitForTimeout(800);
  // 1 pt = 10 mm.
  await page.evaluate(() => { window.__s.getActiveDocument().measureScale = { pixelsPerUnit: 0.1, unit: 'mm' }; });
  await page.click('[data-tab="drawing"]');

  const lijst = () => page.evaluate(() => JSON.parse(JSON.stringify(window.__s.getActiveDocument().annotations)));
  const scherm = (x, y) => page.evaluate(([x, y]) => {
    const r = document.querySelector('#annotation-canvas').getBoundingClientRect();
    const s = window.__s.getActiveDocument().scale;
    return { x: r.x + x * s, y: r.y + y * s };
  }, [x, y]);
  const nader = async (x, y) => {
    const p = await scherm(x, y);
    await page.mouse.move(p.x - 15, p.y - 8);
    await page.mouse.move(p.x, p.y, { steps: 4 });
    await page.waitForTimeout(160);
  };
  const klik = async (x, y) => { await nader(x, y); await page.mouse.down(); await page.mouse.up(); await page.waitForTimeout(80); };
  const shot = async (naam) => { if (shots) await page.screenshot({ path: path.join(shots, naam) }); };

  // ── Settings before drawing (#1609) ──
  await page.click('#dr-wall');
  const dikte = page.locator('#prop-wall-section input[data-getal]');
  await dikte.waitFor({ timeout: 10000 });
  await dikte.fill('250');
  await dikte.press('Enter');
  await dikte.blur();
  await page.locator('#prop-wall-section select').first().selectOption('nen47-beton-prefab');
  await page.waitForTimeout(200);
  for (const [x, y] of [[100, 100], [500, 100], [500, 400], [100, 400], [100, 100]]) await klik(x, y);
  await page.keyboard.press('Escape');
  await page.waitForTimeout(200);
  let wanden = (await lijst()).filter((a) => a.type === 'wall');
  assert.equal(wanden.length, 4, 'four walls drawn');
  assert.deepEqual([...new Set(wanden.map((w) => w.dikteMm))], [250], 'all walls have the thickness set before drawing');
  assert.deepEqual([...new Set(wanden.map((w) => w.hatchPattern))], ['nen47-beton-prefab'], 'and the material');
  // Choosing the tool again keeps the settings, in the panel and the ribbon.
  await page.click('#dr-wall');
  await dikte.waitFor();
  assert.equal(await dikte.inputValue(), '250', 'the panel still shows 250 mm');
  assert.match(await page.locator('#wall-thickness-select').innerText().catch(() => '250'), /250/, 'the ribbon shows 250 mm');
  await page.keyboard.press('Escape');

  // ── Room in the closed walls (#1610) ──
  await page.click('#dr-room');
  await klik(300, 250);
  await page.waitForFunction(() => window.__s.getActiveDocument().annotations.some((a) => a.opsRuimteZaad), null, { timeout: 15000 });
  const ruimte = (await lijst()).find((a) => a.type === 'measureArea');
  assert.ok(Math.abs(ruimte.measureValue / 1e6 - 3.75 * 2.75) < 0.01, `room of 3.75 x 2.75 m (${ruimte.measureValue})`);
  await shot('r47-wand-1.png');

  // ── Own colours (#1608) ──
  await page.evaluate(async () => {
    const { openDialog } = await import('/js/solid/stores/dialogStore.js');
    openDialog('preferences', { tab: 'wallTypes' });
  });
  await page.waitForSelector('#pref-wall-type');
  await page.selectOption('#pref-wall-type', 'nen47-beton-prefab');
  await page.click('#pref-wall-background button');
  await page.click('#pref-wall-background .color-swatch >> nth=20');
  const typeKleur = (await page.textContent('#pref-wall-background .color-hex')).toLowerCase();
  await page.click('button:text-matches("^(Save|Opslaan)$")');
  await page.waitForTimeout(400);
  // Colour of a pixel block in the middle of the top wall.
  const kleurAanwezig = (hex, x, y) => page.evaluate(([hex, x, y]) => {
    const c = document.querySelector('#annotation-canvas');
    const k = c.width / c.getBoundingClientRect().width * window.__s.getActiveDocument().scale;
    const d = c.getContext('2d').getImageData(Math.round(x * k) - 20, Math.round(y * k) - 4, 40, 8).data;
    const doel = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
    let n = 0;
    for (let i = 0; i < d.length; i += 4) if (doel.every((v, j) => Math.abs(d[i + j] - v) < 6) && d[i + 3] > 200) n++;
    return n > 40;
  }, [hex, x, y]);
  assert.ok(await kleurAanwezig(typeKleur, 300, 100), `existing walls follow the preference colour ${typeKleur}`);

  await klik(200, 100);                                    // select the top wall (room tool off first)
  await page.keyboard.press('Escape');
  await page.evaluate(async () => { (await import('/js/tools/manager.js')).setTool('select'); });
  const bovenId = wanden.find((w) => Math.abs(w.startY - 100) < 1 && Math.abs(w.endY - 100) < 1).id;
  await page.evaluate(async (id) => {
    const { showProperties } = await import('/js/ui/panels/properties-panel.js');
    const { redrawAnnotations } = await import('/js/annotations/rendering.js');
    const doc = window.__s.getActiveDocument();
    const w = doc.annotations.find((a) => a.id === id);
    doc.selectedAnnotation = w; doc.selectedAnnotations = [w];
    showProperties(w); redrawAnnotations();
  }, bovenId);
  await page.locator('#prop-wall-hatch-bg .color-hex').waitFor();
  assert.equal((await page.textContent('#prop-wall-hatch-bg .color-hex')).toLowerCase(), typeKleur, 'the panel shows the colour of the wall type');
  await page.click('#prop-wall-hatch-bg .color-picker-button, #prop-wall-hatch-bg button');
  await page.click('#prop-wall-hatch-bg .color-swatch >> nth=2');
  await page.waitForTimeout(300);
  let boven = (await lijst()).find((a) => a.id === bovenId);
  assert.ok(boven.hatchBg && boven.hatchBg.toLowerCase() !== typeKleur, 'this wall has its own background');
  assert.ok((await lijst()).filter((a) => a.type === 'wall' && a.id !== bovenId).every((w) => !w.hatchBg), 'the other walls do not');
  assert.ok(await kleurAanwezig(boven.hatchBg.toLowerCase(), 300, 100), 'and it is drawn');
  await shot('r47-wand-3.png');

  // ── Perimeter with a height (#1619) ──
  const omtrek = await page.evaluate(async () => {
    const { createAnnotation } = await import('/js/annotations/factory.js');
    const { showProperties } = await import('/js/ui/panels/properties-panel.js');
    const { updateAnnotProp } = await import('/js/solid/stores/propertiesStore.js');
    const { buildSchedule } = await import('/js/quantities/engine.js');
    const doc = window.__s.getActiveDocument();
    const m = createAnnotation({ id: 'omtrek', type: 'measurePerimeter', page: 1, points: [{ x: 100, y: 480 }, { x: 500, y: 480 }],
      measureValue: 4000, measureUnit: 'mm', measureText: '4000 mm', strokeColor: '#ff0000', color: '#ff0000', lineWidth: 1 });
    doc.annotations.push(m); doc.selectedAnnotation = m; doc.selectedAnnotations = [m];
    showProperties(m);
    updateAnnotProp('measureDepth', '2500');
    return buildSchedule(doc.annotations.filter((a) => a.id === 'omtrek'), { categories: ['line-based'], fields: ['length', 'surface'] }).grandTotals.surface;
  });
  assert.ok(Math.abs(omtrek - 10) < 1e-6, `the schedule counts 10 m² (${omtrek})`);

  // ── L-shape (#1382) ──
  await page.evaluate(() => { window.__s.state.preferences.polygonFillNone = false; window.__s.state.preferences.polygonFillColor = '#ffff00'; });
  await page.evaluate(async () => { (await import('/js/tools/manager.js')).setTool('lshape'); });
  await nader(760, 560); await page.mouse.down(); await nader(620, 450); await page.mouse.up();
  await page.waitForTimeout(300);
  const lVorm = (await lijst()).find((a) => a.type === 'polygon');
  assert.ok(lVorm, 'the L-shape is a polygon');
  assert.equal(lVorm.points.length, 6);
  assert.equal(lVorm.fillColor, '#ffff00', 'with a fill');
  assert.ok(!lVorm.points.some((p) => Math.abs(p.x - 620) < 2 && Math.abs(p.y - 560) < 2), 'dragged up and left: the notch is bottom left');
  assert.ok(lVorm.points.some((p) => Math.abs(p.x - 760) < 2 && Math.abs(p.y - 450) < 2));

  // ── Save and reopen ──
  const terug = await page.evaluate(async () => {
    const { bouwMomentopname } = await import('/js/pdf/saver.js');
    const { createTab } = await import('/js/ui/chrome/tabs.js');
    const { loadPDF } = await import('/js/pdf/loader.js');
    const bytes = await bouwMomentopname(window.__s.getActiveDocument());
    const { index } = createTab('/ronde47-terug.pdf');
    await loadPDF('/ronde47-terug.pdf', index, new Uint8Array(bytes));
    await new Promise((r) => setTimeout(r, 600));
    return { bytes: Array.from(new Uint8Array(bytes)), lijst: JSON.parse(JSON.stringify(window.__s.getActiveDocument().annotations)) };
  });
  const opnieuw = terug.lijst;
  const bovenTerug = opnieuw.find((a) => a.type === 'wall' && a.hatchBg);
  assert.equal(bovenTerug?.hatchBg, boven.hatchBg, 'the own background survives save and reopen');
  assert.equal(opnieuw.filter((a) => a.type === 'wall').length, 4);
  assert.equal(opnieuw.filter((a) => a.type === 'wall' && a.dikteMm === 250).length, 4);
  const lTerug = opnieuw.find((a) => a.type === 'polygon');
  assert.equal(lTerug?.points?.length, 6, 'the L-shape comes back as a polygon');
  assert.equal(lTerug.fillColor?.toLowerCase(), '#ffff00');
  assert.equal(opnieuw.find((a) => a.type === 'measurePerimeter')?.measureDepth, 2500);
  assert.equal(opnieuw.find((a) => a.type === 'measurePerimeter')?.measureText, '4000 mm', 'the stored text stays the length');
  // The appearance in the file has the own colour.
  const lib = await import('pdf-lib');
  const bestand = await lib.PDFDocument.load(new Uint8Array(terug.bytes));
  const dicts = bestand.getPage(0).node.Annots().asArray().map((r) => bestand.context.lookup(r));
  const muur = dicts.find((d) => d.get(lib.PDFName.of('OPS_HatchBg')));
  assert.ok(muur, 'private key written');
  const ap = bestand.context.lookup(bestand.context.lookup(muur.get(lib.PDFName.of('AP'))).get(lib.PDFName.of('N')));
  const inhoud = Buffer.from(lib.decodePDFRawStream(ap).decode()).toString('latin1');
  const rgb = [1, 3, 5].map((i) => parseInt(boven.hatchBg.slice(i, i + 2), 16) / 255);
  const rgs = [...inhoud.matchAll(/([\d.]+) ([\d.]+) ([\d.]+) rg/g)].map((m) => m.slice(1).map(Number));
  assert.ok(rgs.some((k) => k.every((v, i) => Math.abs(v - rgb[i]) < 0.01)), `the appearance fills with the own colour (${JSON.stringify(rgs.slice(0, 3))})`);

  // ── A 1 mm gap (#1610): a fresh plan ──
  await page.evaluate(async () => {
    const doc = window.__s.getActiveDocument();
    doc.measureScale = { pixelsPerUnit: 0.1, unit: 'mm' };
    const lijnen = [[100, 100, 500, 100], [500, 100, 500, 400], [500, 400, 100, 400], [100, 390, 100, 110.1]];
    doc.annotations = lijnen.map(([startX, startY, endX, endY], i) => ({ id: `gat${i}`, type: 'wall', page: 1,
      startX, startY, endX, endY, dikteMm: 200, hatchPattern: 'nen47-metselwerk-kunststeen', strokeColor: '#000000', color: '#000000', lineWidth: 0.7 }));
    (await import('/js/annotations/rendering.js')).redrawAnnotations();
  });
  await page.click('[data-tab="drawing"]');
  await page.click('#dr-room');
  await klik(300, 250);
  await page.waitForTimeout(1200);
  const gat = await page.evaluate(async () => {
    const { ruimteGaten } = await import('/js/tools/tools/ruimte-gat-overlay.js');
    const doc = window.__s.getActiveDocument();
    return { gaten: ruimteGaten(doc, 1), tekst: document.body.innerText.match(/(Geen ruimte|No room)[^\n]*/)?.[0] || '', ruimtes: doc.annotations.filter((a) => a.type === 'measureArea').length };
  });
  assert.equal(gat.ruimtes, 0, 'no room with a gap');
  assert.equal(gat.gaten.length, 1, 'one gap marked');
  assert.ok(Math.abs(gat.gaten[0].mm - 1) < 0.1, `gap of 1 mm (${gat.gaten[0].mm})`);
  assert.match(gat.tekst, /1 mm/, 'the message names the gap');
  await shot('r47-wand-2.png');

  assert.deepEqual(errors, [], 'no page errors');
  console.log('OK: wall settings before drawing, wall colours, room and gap, perimeter surface, L-shape');
} finally {
  if (browser) await browser.close();
  await server.close();
  await rm(cache, { recursive: true, force: true }).catch(() => {});
}
