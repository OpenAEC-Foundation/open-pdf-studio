// Edge lengths of an area measurement in the real app (#1529):
//  - the label size and a manually moved edge label are set (properties panel
//    path and the grip-drag path), saved with bouwMomentopname and reloaded with
//    loadPDF: both survive, and the saved appearance has the label at the moved
//    place and in the chosen size;
//  - a vertex handle wins over an edge label handle;
//  - "Reset edge label positions" clears the moved labels.
//   node scripts/test-edge-labels-browser.mjs
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { createServer } from 'vite';
import { PDFDocument, PDFName } from 'pdf-lib';

const root = fileURLToPath(new URL('../', import.meta.url));
process.chdir(root);
const cache = await mkdtemp(path.join(tmpdir(), 'opds-edgelabels-'));
const server = await createServer({ root, cacheDir: cache, logLevel: 'error', server: { host: '127.0.0.1', port: 18529, strictPort: false, hmr: false } });
let browser;

// Text, size and baseline point (PDF space) of every label in an appearance.
function apTeksten(ap) {
  return [...ap.matchAll(/\/Helv (-?[\d.]+) Tf\n[^\n]*rg\n(-?[\d.]+) (-?[\d.]+) (-?[\d.]+) (-?[\d.]+) (-?[\d.]+) (-?[\d.]+) Tm\n\((.*?)\) Tj/g)]
    .map((m) => ({ size: +m[1], x: +m[6], y: +m[7], text: m[8] }));
}
async function polygonAp(bytes) {
  const doc = await PDFDocument.load(bytes);
  const ctx = doc.context;
  const [d] = doc.getPage(0).node.Annots().asArray().map((ref) => ctx.lookup(ref))
    .filter((x) => x.get(PDFName.of('Subtype'))?.toString() === '/Polygon');
  const n = ctx.lookup(ctx.lookup(d.get(PDFName.of('AP'))).get(PDFName.of('N')));
  return new TextDecoder().decode(n.getContents());
}

try {
  await server.listen();
  browser = await chromium.launch({ headless: true });
  const page = await browser.newPage({ viewport: { width: 1300, height: 800 } });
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
    const { index } = createTab('/randmaten.pdf');
    await loadPDF('/randmaten.pdf', index, new Uint8Array(bytes));
  }, bytes);
  await page.waitForTimeout(800);

  const res = await page.evaluate(async () => {
    const { getActiveDocument } = await import('/js/core/state.ts');
    const { createAnnotation } = await import('/js/annotations/factory.js');
    const { herberekenVlakMaat } = await import('/js/annotations/measurement.js');
    const { showProperties } = await import('/js/ui/panels/properties-panel.js');
    const { updateAnnotProp } = await import('/js/solid/stores/propertiesStore.js');
    const { applyResize } = await import('/js/annotations/transforms.js');
    const { cloneAnnotation } = await import('/js/annotations/factory.js');
    const { findHandleAt, getAnnotationHandles } = await import('/js/annotations/handles.js');
    const { bouwMomentopname } = await import('/js/pdf/saver.js');
    const { createTab } = await import('/js/ui/chrome/tabs.js');
    const { loadPDF } = await import('/js/pdf/loader.js');
    const doc = getActiveDocument();
    const ann = createAnnotation({
      id: 'rm1', type: 'measureArea', page: 1,
      points: [{ x: 100, y: 100 }, { x: 300, y: 100 }, { x: 300, y: 200 }, { x: 100, y: 200 }],
      color: '#ff0000', strokeColor: '#ff0000', fillColor: null, lineWidth: 1, borderStyle: 'solid', hatchPattern: 'none',
      measureShowEdgeLengths: true, measureScale: 0.5, measureUnit: 'cm',
    });
    doc.annotations.push(ann);
    herberekenVlakMaat(ann);
    doc.selectedAnnotation = ann; doc.selectedAnnotations = [ann];
    showProperties(ann);
    // The measurement section loads on first use.
    for (let i = 0; i < 100 && !document.getElementById('prop-measure-edge-font-size'); i++) await new Promise((r) => setTimeout(r, 100));
    await new Promise((r) => setTimeout(r, 300));

    // Panel path: the label size field next to "Show edge lengths".
    const veld = document.getElementById('prop-measure-edge-font-size');
    const veldAan = !!veld && !veld.disabled;
    updateAnnotProp('measureEdgeFontSize', 16);
    await new Promise((r) => setTimeout(r, 100));

    // Grip path: the handle of edge 0 (top) is found and dragged like the app does.
    const greep = getAnnotationHandles(ann, 1).find((h) => h.type === 'edge_label_0');
    const gevonden = findHandleAt(greep.x + 3, greep.y + 3, ann, 1);
    const vertexWint = findHandleAt(100, 100, ann, 1);
    const orig = cloneAnnotation(ann);
    applyResize(ann, 'edge_label_0', 30, -20, orig, false, false, { schaal: 1 });
    const verschoven = JSON.parse(JSON.stringify(ann.measureEdgeLabelOffsets));

    const opgeslagen = await bouwMomentopname(doc);
    const { index } = createTab('/randmaten-terug.pdf');
    await loadPDF('/randmaten-terug.pdf', index, new Uint8Array(opgeslagen));
    await new Promise((r) => setTimeout(r, 600));
    const terug = getActiveDocument().annotations.find((a) => a.type === 'measureArea');
    const uit = {
      veldAan, gevonden, vertexWint, verschoven,
      terugGrootte: terug.measureEdgeFontSize, terugVerschoven: terug.measureEdgeLabelOffsets,
      terugAan: terug.measureShowEdgeLengths,
      bytes: Array.from(new Uint8Array(opgeslagen)),
    };

    // Reset action in the panel.
    getActiveDocument().selectedAnnotation = terug; getActiveDocument().selectedAnnotations = [terug];
    showProperties(terug);
    await new Promise((r) => setTimeout(r, 300));
    document.getElementById('prop-measure-edge-reset')?.click();
    await new Promise((r) => setTimeout(r, 200));
    uit.naReset = terug.measureEdgeLabelOffsets ?? null;
    uit.resetKnop = !!document.getElementById('prop-measure-edge-reset');
    return uit;
  });

  assert.equal(res.veldAan, true, 'the size field is in the panel and enabled with edge lengths on');
  assert.equal(res.gevonden, 'edge_label_0', 'the label handle is found');
  assert.equal(res.vertexWint, 'polyline_node_0', 'a vertex handle wins over a label handle');
  assert.deepEqual(res.verschoven, { 0: { x: 30, y: -20 } });
  assert.equal(res.terugGrootte, 16, 'the label size survives save and reload');
  assert.deepEqual(res.terugVerschoven, { 0: { x: 30, y: -20 } }, 'the moved label survives save and reload');
  assert.equal(res.terugAan, true);
  assert.equal(res.resetKnop, true, 'the reset action is in the panel');
  assert.equal(res.naReset ?? null, null, 'reset clears the moved labels');

  // The saved appearance: label size and the moved place.
  const teksten = apTeksten(await polygonAp(new Uint8Array(res.bytes)));
  const maten = teksten.filter((t) => /^\d+[.,]\d cm$/.test(t.text));
  assert.equal(maten.length, 4, `four edge labels in the appearance (${JSON.stringify(teksten)})`);
  assert.ok(maten.every((t) => t.size === 16), 'every edge label is 16 pt');
  const boven = maten.filter((t) => /^100[.,]0 cm$/.test(t.text)).find((t) => t.y > 595 - 150);
  // Default place of the top label: centred on x = 200, 3 + 16 * 0.35 + 16 * 0.21 above the edge.
  const midden = boven.x + (boven.text.length * 16 * 0.55) / 2;
  assert.ok(Math.abs(midden - (200 + 30)) < 1e-3, `the top label is moved 30 to the right (centre ${midden})`);
  const standaardY = 595 - 100 + (Math.max(3, 16 * 0.35) + 16 * 0.21);
  assert.ok(Math.abs(boven.y - (standaardY + 20)) < 1e-3, `and 20 up (y ${boven.y}, default ${standaardY})`);

  assert.deepEqual(errors, [], 'no page errors');
  console.log('OK: edge label size and moved labels survive save and reload; appearance has them at the moved place');
} finally {
  if (browser) await browser.close();
  await server.close();
  await rm(cache, { recursive: true, force: true }).catch(() => {});
}
