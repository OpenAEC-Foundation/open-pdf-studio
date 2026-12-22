// Round 46, saving and reopening in the real app:
//  - a measurement keeps its new value after the page scale changes and the
//    file is saved again, and a file that already has a stale /Contents shows
//    the drawn value; a comment edited by another program stays (#1585);
//  - clouds of other programs are loaded and drawn (#1598);
//  - a moved label of an area measurement stays where it was put (#1600);
//  - a callout leader the user placed keeps its bend when only the arrow tip
//    is dragged; an automatic leader behaves as before (#1601).
//   node scripts/test-round46-saving-browser.mjs
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { createServer } from 'vite';
import { PDFDocument, PDFName, PDFString, PDFHexString, PDFNumber } from 'pdf-lib';

async function wolkVormen() {
  const pdf = await PDFDocument.create();
  const p = pdf.addPage([842, 595]);
  const ctx = pdf.context;
  const ocg = ctx.register(ctx.obj({ Type: 'OCG', Name: PDFString.of('Markup layer') }));
  pdf.catalog.set(PDFName.of('OCProperties'), ctx.obj({ OCGs: [ocg], D: { Order: [ocg] } }));
  const annots = ctx.obj([]);
  p.node.set(PDFName.of('Annots'), annots);
  let k = 0;
  const add = (naam, d) => {
    // Elk vak 100 x 60 in een raster.
    const col = k % 6, row = (k / 6) | 0; k++;
    const x = 30 + col * 130, y = 520 - row * 85;
    const o = typeof d === 'function' ? d(x, y) : d;
    const dict = ctx.obj({ Type: 'Annot', NM: PDFString.of(naam), T: PDFString.of(naam), ...o });
    const ref = ctx.register(dict);
    annots.push(ref);
    return ref;
  };
  const verts = (x, y) => [x, y, x + 100, y, x + 100, y + 60, x, y + 60];
  const basis = (x, y, extra = {}) => ({ Rect: [x - 10, y - 10, x + 110, y + 70], C: [1, 0, 0], BE: { S: 'C', I: 1 }, ...extra });
  const poly = (extra) => (x, y) => ({ Subtype: 'Polygon', Vertices: verts(x, y), ...basis(x, y), ...extra });
  const ap = (x, y) => {
    const s = ctx.flateStream(`1 0 0 RG 2 w ${x} ${y} 100 60 re S`, { Type: 'XObject', Subtype: 'Form', BBox: [x - 10, y - 10, x + 110, y + 70] });
    return { N: ctx.register(s) };
  };
  add('poly-be', poly({}));
  add('poly-it-cloud', poly({ IT: 'PolygonCloud' }));
  add('poly-it-cloud-zonder-be', (x, y) => ({ Subtype: 'Polygon', Vertices: verts(x, y), Rect: [x - 10, y - 10, x + 110, y + 70], C: [1, 0, 0], IT: 'PolygonCloud' }));
  add('polyline-it-cloud', (x, y) => ({ Subtype: 'PolyLine', Vertices: verts(x, y), ...basis(x, y), IT: 'PolygonCloud' }));
  add('square-be', (x, y) => ({ Subtype: 'Square', ...basis(x, y) }));
  add('circle-be', (x, y) => ({ Subtype: 'Circle', ...basis(x, y) }));
  add('square-be-rd', (x, y) => ({ Subtype: 'Square', ...basis(x, y, { RD: [10, 10, 10, 10] }) }));
  add('freetext-be', (x, y) => ({ Subtype: 'FreeText', ...basis(x, y), DA: PDFString.of('1 0 0 rg /Helv 10 Tf'), Contents: PDFString.of('hi') }));
  add('freetext-be-zonder-c', (x, y) => ({ Subtype: 'FreeText', Rect: [x, y, x + 100, y + 60], BE: { S: 'C', I: 1 }, DA: PDFString.of('1 0 0 rg /Helv 10 Tf'), Contents: PDFString.of('') }));
  add('ink-be', (x, y) => ({ Subtype: 'Ink', InkList: [[x, y, x + 50, y + 60, x + 100, y]], ...basis(x, y) }));
  add('poly-ap-w0', (x, y) => ({ Subtype: 'Polygon', Vertices: verts(x, y), ...basis(x, y), BS: { W: 0 }, AP: ap(x, y) }));
  add('poly-ap-geen-c', (x, y) => ({ Subtype: 'Polygon', Vertices: verts(x, y), Rect: [x - 10, y - 10, x + 110, y + 70], BE: { S: 'C', I: 1 }, AP: ap(x, y) }));
  add('poly-geen-c-zonder-ap', (x, y) => ({ Subtype: 'Polygon', Vertices: verts(x, y), Rect: [x - 10, y - 10, x + 110, y + 70], BE: { S: 'C', I: 1 } }));
  add('poly-w0-zonder-ap', poly({ BS: { W: 0 } }));
  add('square-ap-w0', (x, y) => ({ Subtype: 'Square', ...basis(x, y), BS: { W: 0 }, AP: ap(x, y) }));
  add('square-ap-geen-c', (x, y) => ({ Subtype: 'Square', Rect: [x - 10, y - 10, x + 110, y + 70], BE: { S: 'C', I: 1 }, AP: ap(x, y) }));
  add('poly-border0-ap', (x, y) => ({ Subtype: 'Polygon', Vertices: verts(x, y), ...basis(x, y), Border: [0, 0, 0], AP: ap(x, y) }));
  add('poly-oc', poly({ OC: ocg }));
  const ouder = add('poly-ouder', poly({}));
  add('poly-irt-group', poly({ IRT: ouder, RT: 'Group' }));
  add('poly-irt-r', poly({ IRT: ouder }));
  add('poly-f-print', poly({ F: 4 }));
  add('poly-f-locked-nozoom', poly({ F: 4 | 8 | 16 | 128 | 512 }));
  add('poly-f-invisible', poly({ F: 1 | 4 }));
  add('poly-f-hidden', poly({ F: 2 }));
  add('poly-f-noview', poly({ F: 32 }));
  add('poly-vertices-indirect', (x, y) => ({ Subtype: 'Polygon', Vertices: ctx.register(ctx.obj(verts(x, y))), ...basis(x, y) }));
  add('poly-vertices-elk-indirect', (x, y) => ({ Subtype: 'Polygon', Vertices: verts(x, y).map((v) => ctx.register(PDFNumber.of(v))), ...basis(x, y) }));
  add('poly-zonder-rect', (x, y) => ({ Subtype: 'Polygon', Vertices: verts(x, y), C: [1, 0, 0], BE: { S: 'C', I: 1 } }));
  add('poly-klein-rect', (x, y) => ({ Subtype: 'Polygon', Vertices: verts(x, y), Rect: [x, y, x, y], C: [1, 0, 0], BE: { S: 'C', I: 1 } }));
  add('poly-path', (x, y) => ({ Subtype: 'Polygon', Path: [[x, y], [x + 100, y], [x + 100, y + 60], [x, y + 60]], ...basis(x, y) }));
  add('poly-subtype-cloud', (x, y) => ({ Subtype: 'Cloud', Vertices: verts(x, y), ...basis(x, y), AP: ap(x, y) }));
  add('poly-be-indirect', (x, y) => ({ Subtype: 'Polygon', Vertices: verts(x, y), ...basis(x, y), BE: ctx.register(ctx.obj({ S: 'C', I: 2 })) }));
  add('poly-c-grijs', poly({ C: [0.5] }));
  add('poly-c-cmyk', poly({ C: [0, 1, 1, 0] }));
  add('poly-c-leeg', poly({ C: [] }));
  add('poly-ca0', poly({ CA: 0 }));
  add('square-f-hidden', (x, y) => ({ Subtype: 'Square', ...basis(x, y), F: 2 }));
  add('poly-w1-zonder-bs-ic', poly({ IC: [1, 1, 0] }));
  add('poly-zonder-bs', (x, y) => ({ Subtype: 'Polygon', Vertices: verts(x, y), Rect: [x, y, x + 100, y + 60], C: [1, 0, 0] }));
  const co = add('callout-cloudplus', (x, y) => ({ Subtype: 'FreeText', IT: 'FreeTextCallout', Rect: [x, y, x + 100, y + 60], RD: [50, 20, 0, 0], CL: [x, y, x + 25, y + 20, x + 50, y + 20], DA: PDFString.of('1 0 0 rg /Helv 10 Tf'), Contents: PDFString.of('note'), C: [1, 1, 1] }));
  add('cloudplus-poly', poly({ IRT: co, RT: 'Group', IT: 'PolygonCloud' }));
  return pdf.save({ useObjectStreams: false });
}

const tekst = (v) => (v instanceof PDFString || v instanceof PDFHexString ? v.decodeText() : v?.toString());

// The annotations of page 1 by /OPS_Subtype, with the keys this test reads.
async function woordenboeken(bytes) {
  const pdf = await PDFDocument.load(new Uint8Array(bytes));
  const uit = {};
  const annots = pdf.getPage(0).node.Annots();
  for (let i = 0; i < annots.size(); i++) {
    const d = pdf.context.lookup(annots.get(i));
    const soort = tekst(d.get(PDFName.of('OPS_Subtype')));
    if (soort) uit[soort] = d;
  }
  return { pdf, uit };
}

// Change /Contents (and /M) of every measurement, as an older save or another program would.
async function metContents(bytes, waarden, m) {
  const { pdf, uit } = await woordenboeken(bytes);
  for (const [soort, waarde] of Object.entries(waarden)) {
    uit[soort].set(PDFName.of('Contents'), PDFHexString.fromText(waarde));
    if (m) uit[soort].set(PDFName.of('M'), PDFString.of(m));
  }
  return Array.from(await pdf.save());
}

const root = fileURLToPath(new URL('../', import.meta.url));
process.chdir(root);
const cache = await mkdtemp(path.join(tmpdir(), 'opds-round46s-'));
const server = await createServer({ root, cacheDir: cache, logLevel: 'error', server: { host: '127.0.0.1', port: 18492, strictPort: false, hmr: false } });
let browser;
try {
  await server.listen();
  browser = await chromium.launch({ headless: true });
  const page = await browser.newPage({ viewport: { width: 1300, height: 800 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/`, { timeout: 120000 });
  await page.waitForSelector('[data-tab="view"]', { timeout: 120000 });

  await page.evaluate(async () => {
    const tabs = await import('/js/ui/chrome/tabs.js');
    const { loadPDF } = await import('/js/pdf/loader.js');
    const { getActiveDocument, state } = await import('/js/core/state.ts');
    let n = 0;
    window.__open = async (bytes, verwacht = 0) => {
      const naam = `/r46-${++n}.pdf`;
      const { index } = tabs.createTab(naam);
      await loadPDF(naam, index, new Uint8Array(bytes));
      for (let i = 0; i < 100 && getActiveDocument().annotations.length < verwacht; i++) await new Promise((r) => setTimeout(r, 100));
      await new Promise((r) => setTimeout(r, 400));
      return getActiveDocument();
    };
    window.__bewaar = async () => Array.from(await (await import('/js/pdf/saver.js')).bouwMomentopname(getActiveDocument()));
    window.__lijst = () => JSON.parse(JSON.stringify(getActiveDocument().annotations));
    window.__schaal = async (pixelsPerUnit) => {
      state.preferences.measureScale = { pixelsPerUnit, unit: 'mm' };
      (await import('/js/annotations/measurement.js')).recalculateAllMeasurements();
    };
  });

  const leeg = async (vorm = () => {}) => {
    const pdf = await PDFDocument.create();
    vorm(pdf.addPage([842, 595]), pdf);
    return Array.from(await pdf.save());
  };
  const lijst = () => page.evaluate(() => window.__lijst());
  const bewaar = () => page.evaluate(() => window.__bewaar());
  const open = (bytes, n) => page.evaluate(([b, k]) => window.__open(b, k).then(() => window.__lijst()), [bytes, n]);
  const van = (a, type) => a.find((x) => x.type === type);
  const waarden = (a) => ['measureDistance', 'measureArea', 'measurePerimeter'].map((t) => van(a, t).measureText);

  // ── #1585 ──
  await open(await leeg(), 0);
  await page.evaluate(async () => {
    const { getActiveDocument } = await import('/js/core/state.ts');
    const { createAnnotation } = await import('/js/annotations/factory.js');
    const kleur = { color: '#ff0000', strokeColor: '#ff0000', lineWidth: 1, page: 1 };
    getActiveDocument().annotations.push(
      createAnnotation({ ...kleur, type: 'measureDistance', startX: 100, startY: 500, endX: 400, endY: 500, measureText: '' }),
      createAnnotation({ ...kleur, type: 'measureArea', points: [{ x: 100, y: 100 }, { x: 300, y: 100 }, { x: 300, y: 250 }, { x: 100, y: 250 }], measureText: '' }),
      createAnnotation({ ...kleur, type: 'measurePerimeter', points: [{ x: 450, y: 100 }, { x: 650, y: 100 }, { x: 650, y: 250 }], measureText: '' }));
    await window.__schaal(1);
  });
  const eerste = waarden(await lijst());
  const opslag1 = await bewaar();
  await open(opslag1, 3);
  assert.deepEqual(waarden(await lijst()), eerste, 'the first save reopens unchanged');
  await page.evaluate(() => window.__schaal(2));
  const nieuw = waarden(await lijst());
  assert.ok(nieuw.every((w, i) => w !== eerste[i]), `the scale change changes every value (${eerste} -> ${nieuw})`);
  const opslag2 = await bewaar();
  {
    const { uit } = await woordenboeken(opslag2);
    assert.ok(tekst(uit.measureDistance.get(PDFName.of('Contents'))).startsWith(nieuw[0]), 'dimension /Contents follows the new scale');
    assert.equal(tekst(uit.measureArea.get(PDFName.of('Contents'))), nieuw[1], 'area /Contents follows the new scale');
    assert.equal(tekst(uit.measurePerimeter.get(PDFName.of('Contents'))), nieuw[2], 'perimeter /Contents follows the new scale');
  }
  assert.deepEqual(waarden(await open(opslag2, 3)), nieuw, 'the second save reopens with the new values');

  // A file saved with the mismatch: the appearance wins, and the next save repairs /Contents.
  const oud = { measureDistance: `${eerste[0].replace(/ mm$/, '')} mm`, measureArea: eerste[1], measurePerimeter: eerste[2] };
  const stale = await metContents(opslag2, oud);
  assert.deepEqual(waarden(await open(stale, 3)), nieuw, 'a stale /Contents gives the drawn value');
  {
    const { uit } = await woordenboeken(await bewaar());
    assert.equal(tekst(uit.measureArea.get(PDFName.of('Contents'))), nieuw[1], 'the next save repairs /Contents');
  }
  // Edited by another program (its own /M): /Contents is respected.
  const extern = { measureDistance: '2600 mm', measureArea: '99 mm\u00b2', measurePerimeter: 'see detail 4' };
  assert.deepEqual(waarden(await open(await metContents(opslag2, extern, "D:20260101120000+01'00'"), 3)), Object.values(extern), 'another program its text stays');
  // A free comment stays, whoever wrote /M.
  const vrij = { measureDistance: 'check on site', measureArea: '3 rooms', measurePerimeter: 'c.t.c. 600' };
  assert.deepEqual(waarden(await open(await metContents(opslag2, vrij), 3)), Object.values(vrij), 'a free comment stays');

  // ── #1600 ──
  const paginas = {
    plain: () => {},
    'offset MediaBox and UserUnit': (p) => { p.setMediaBox(-100, 50, 842, 595); p.node.set(PDFName.of('UserUnit'), PDFNumber.of(2)); },
    'rotated page': (p) => p.node.set(PDFName.of('Rotate'), PDFNumber.of(90)),
  };
  for (const [naam, vorm] of Object.entries(paginas)) {
    await open(await leeg(vorm), 0);
    await page.evaluate(async () => {
      const { getActiveDocument } = await import('/js/core/state.ts');
      const { createAnnotation } = await import('/js/annotations/factory.js');
      const { applyResize } = await import('/js/annotations/transforms.js');
      const { HANDLE_TYPES } = await import('/js/core/constants.js');
      const punten = [{ x: 100, y: 100 }, { x: 300, y: 100 }, { x: 300, y: 250 }, { x: 100, y: 250 }];
      const basis = { color: '#ff0000', strokeColor: '#ff0000', lineWidth: 1, page: 1, measureText: '12 m\u00b2' };
      getActiveDocument().annotations.push(createAnnotation({ ...basis, type: 'measureArea', points: punten }));
      const a = getActiveDocument().annotations[0];
      applyResize(a, HANDLE_TYPES.LABEL_MOVE, 150, -40, JSON.parse(JSON.stringify(a)));
      getActiveDocument().annotations.push(createAnnotation({ ...basis, type: 'measurePerimeter', points: punten.map((p) => ({ x: p.x, y: p.y + 200 })), labelX: 120, labelY: 320 }));
    });
    const gezet = await lijst();
    const plek = (a) => [van(a, 'measureArea'), van(a, 'measurePerimeter')].flatMap((m) => [m.labelX, m.labelY]);
    const bijna = (a, b, wat) => assert.ok(a.every((v, i) => Math.abs(v - b[i]) < 0.01), `${naam}: ${wat} (${a} / ${b})`);
    assert.deepEqual(plek(gezet), [350, 135, 120, 320], `${naam}: the labels are moved`);
    const s1 = await bewaar();
    bijna(plek(await open(s1, 2)), plek(gezet), 'the label stays after save and reopen');
    bijna(plek(await open(await bewaar(), 2)), plek(gezet), 'and after a second save');
    // Move the whole area, then only its label again: both survive.
    await page.evaluate(async () => {
      const { getActiveDocument } = await import('/js/core/state.ts');
      const { applyMove } = await import('/js/annotations/transforms.js');
      applyMove(getActiveDocument().annotations.find((x) => x.type === 'measureArea'), 20, 30);
    });
    const verplaatst = await lijst();
    bijna(plek(await open(await bewaar(), 2)), plek(verplaatst), 'the label moves with the area');
    await page.evaluate(async () => {
      const { getActiveDocument } = await import('/js/core/state.ts');
      const a = getActiveDocument().annotations.find((x) => x.type === 'measureArea');
      a.labelX += 15; a.labelY += 5;
    });
    const nogmaals = await lijst();
    bijna(plek(await open(await bewaar(), 2)), plek(nogmaals), 'a later label move is saved too');
  }

  // ── #1601 ──
  await open(await leeg(), 0);
  const leider = await page.evaluate(async () => {
    const { getActiveDocument } = await import('/js/core/state.ts');
    const { createAnnotation } = await import('/js/annotations/factory.js');
    const { applyResize } = await import('/js/annotations/transforms.js');
    const { zetCalloutLeider } = await import('/js/annotations/callout-draaien.js');
    const { HANDLE_TYPES: H } = await import('/js/core/constants.js');
    const kopie = (a) => JSON.parse(JSON.stringify(a));
    const sleep = (a, greep, dx, dy) => applyResize(a, greep, dx, dy, kopie(a));
    // Automatic leaders: the drag gives exactly what it gave before.
    let zaad = 7;
    const toeval = (n) => (zaad = (zaad * 16807) % 2147483647) % n;
    let verschillen = 0;
    const gevallen = 3000;
    for (let i = 0; i < gevallen; i++) {
      const a = { id: 'x', type: 'callout', page: 1, x: 200 + toeval(100), y: 200 + toeval(100), width: 60 + toeval(200), height: 30 + toeval(100),
        rotation: i % 3 === 0 ? toeval(360) : 0, arrowX: toeval(600), arrowY: toeval(600),
        leaderSide: ['auto', 'auto', 'left', 'right', 'top', 'bottom'][toeval(6)] };
      a._leaderVertical = i % 2 === 0;
      zetCalloutLeider(a);
      if (i % 2) delete a._leaderVertical; // as after reopening
      const dx = toeval(400) - 200, dy = toeval(400) - 200;
      const vroeger = kopie(a);
      vroeger.arrowX = a.arrowX + dx; vroeger.arrowY = a.arrowY + dy;
      zetCalloutLeider(vroeger);
      sleep(a, H.CALLOUT_ARROW, dx, dy);
      const sleutels = ['arrowX', 'arrowY', 'kneeX', 'kneeY', 'armOriginX', 'armOriginY', '_leaderVertical'];
      if (sleutels.some((k) => a[k] !== vroeger[k])) verschillen++;
    }
    const basis = { type: 'callout', page: 1, x: 300, y: 200, width: 150, height: 60, text: 'x', fontSize: 12, color: '#000000', strokeColor: '#000000', fillColor: '#ffffff', lineWidth: 1 };
    const zij = createAnnotation({ ...basis, arrowX: 100, arrowY: 230 });
    const boven = createAnnotation({ ...basis, y: 400, arrowX: 380, arrowY: 300 });
    zetCalloutLeider(zij); zetCalloutLeider(boven);
    getActiveDocument().annotations.push(zij, boven);
    const [a, b] = getActiveDocument().annotations;
    sleep(a, H.CALLOUT_KNEE, -90, 0);
    sleep(b, H.CALLOUT_KNEE, 0, -40);
    return { verschillen, gevallen };
  });
  assert.equal(leider.verschillen, 0, `automatic leaders behave as before (${leider.gevallen} cases)`);
  const bocht = (a) => a.filter((x) => x.type === 'callout').sort((p, q) => p.y - q.y).map((c) => [c.kneeX, c.kneeY, c.armOriginX, c.armOriginY].map((v) => Math.round(v * 100) / 100));
  const sleepPunten = () => page.evaluate(async () => {
    const { getActiveDocument } = await import('/js/core/state.ts');
    const { applyResize } = await import('/js/annotations/transforms.js');
    const { HANDLE_TYPES: H } = await import('/js/core/constants.js');
    for (const c of getActiveDocument().annotations) applyResize(c, H.CALLOUT_ARROW, 35, -55, JSON.parse(JSON.stringify(c)));
    return window.__lijst();
  });
  const gebogen = bocht(await lijst());
  assert.deepEqual(gebogen, [[180, 230, 300, 230], [375, 330, 375, 400]], 'the knees are where the user put them');
  assert.deepEqual(bocht(await sleepPunten()), gebogen, 'dragging the arrow tip keeps the bend');
  const s3 = await bewaar();
  assert.deepEqual(bocht(await open(s3, 2)), gebogen, 'the bend survives save and reopen');
  assert.deepEqual(bocht(await sleepPunten()), gebogen, 'and is kept when the tip is dragged after reopening');

  // ── #1598 ──
  const wolken = await open(Array.from(await wolkVormen()), 20);
  const naam = (n) => wolken.find((a) => a.nm === n || a.author === n);
  for (const n of ['poly-be', 'poly-it-cloud', 'poly-ap-w0', 'poly-ap-geen-c', 'square-ap-w0', 'square-ap-geen-c', 'poly-path', 'cloudplus-poly', 'poly-oc', 'poly-irt-group']) {
    const a = naam(n);
    assert.ok(a, `${n} is loaded`);
    assert.equal(a.type, 'cloud', `${n} is a cloud`);
    assert.equal(a.strokeColor, '#ff0000', `${n} is red`);
    assert.ok(a.lineWidth >= 1, `${n} has a line width (${a.lineWidth})`);
  }
  assert.equal(naam('poly-zonder-bs').lineWidth, 1, 'without /BS and /Border the width is 1');

  assert.deepEqual(errors, [], 'no page errors');
  console.log('OK: measurement text, clouds of other programs, area label place and callout bend');
} finally {
  if (browser) await browser.close();
  await server.close();
  await rm(cache, { recursive: true, force: true }).catch(() => {});
}
