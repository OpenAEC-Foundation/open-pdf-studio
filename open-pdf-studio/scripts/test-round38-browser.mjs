// Round 38 in the real app:
//  - the comment text of a Count marker and of a Measure Distance dimension
//    survives save and reopen, next to the subject and the measurement (#1452);
//  - Copy Style / Paste Style also carries blend mode and hatch, and leaves out
//    what the target type does not have (#1429).
//   node scripts/test-round38-browser.mjs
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
const cache = await mkdtemp(path.join(tmpdir(), 'opds-round38-'));
const server = await createServer({ root, cacheDir: cache, logLevel: 'error', server: { host: '127.0.0.1', port: 18479, strictPort: false, hmr: false } });
let browser;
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
    const { index } = createTab('/ronde38.pdf');
    await loadPDF('/ronde38.pdf', index, new Uint8Array(bytes));
  }, bytes);
  await page.waitForTimeout(800);

  // ── Comment text of a count and of a dimension (#1452) ──
  const terug = await page.evaluate(async () => {
    const { getActiveDocument } = await import('/js/core/state.ts');
    const { createAnnotation } = await import('/js/annotations/factory.js');
    const { bouwMomentopname } = await import('/js/pdf/saver.js');
    const { createTab } = await import('/js/ui/chrome/tabs.js');
    const { loadPDF } = await import('/js/pdf/loader.js');
    const doc = getActiveDocument();
    doc.annotations.push(createAnnotation({ type: 'count', page: 1, x: 120, y: 120, number: 1, color: '#e11d48', subject: 'Units', text: 'AHU-1' }));
    doc.annotations.push(createAnnotation({ type: 'count', page: 1, x: 180, y: 120, number: 2, color: '#e11d48', subject: 'Doors' }));
    doc.annotations.push(createAnnotation({
      type: 'measureDistance', page: 1, startX: 100, startY: 300, endX: 400, endY: 300,
      leaderStartX: 100, leaderStartY: 300, leaderEndX: 400, leaderEndY: 300,
      startHead: 'openCircle', endHead: 'openCircle', headSize: 12, color: '#ff0000', strokeColor: '#ff0000', lineWidth: 1,
      measureText: '160 in', measureValue: 160, subject: 'Length', text: 'AHU-1 length',
    }));
    const opgeslagen = await bouwMomentopname(doc);
    const { index } = createTab('/ronde38-terug.pdf');
    await loadPDF('/ronde38-terug.pdf', index, new Uint8Array(opgeslagen));
    await new Promise((r) => setTimeout(r, 600));
    const lijst = getActiveDocument().annotations.map((a) => ({ type: a.type, number: a.number ?? null, text: a.text || '', subject: a.subject || '', measureText: a.measureText || '' }));
    return lijst;
  });
  const tel1 = terug.find((a) => a.type === 'count' && a.number === 1);
  const tel2 = terug.find((a) => a.type === 'count' && a.number === 2);
  const maat = terug.find((a) => a.type === 'measureDistance');
  assert.ok(tel1 && tel2 && maat, `both counts and the dimension come back (${JSON.stringify(terug)})`);
  assert.equal(tel1.text, 'AHU-1', 'the comment of a count survives');
  assert.equal(tel1.subject, 'Units', 'the subject of a count with a comment survives');
  assert.equal(tel2.text, '', 'a count without a comment has none after reopening');
  assert.equal(tel2.subject, 'Doors', 'the subject of a count without a comment survives, as before');
  assert.equal(maat.text, 'AHU-1 length', 'the comment of a dimension survives');
  assert.equal(maat.subject, 'Length', 'the subject of a dimension survives');
  assert.match(maat.measureText, /160/, 'the measurement of a dimension survives');

  // ── Copy Style / Paste Style (#1429) ──
  const stijl = await page.evaluate(async () => {
    const { getActiveDocument } = await import('/js/core/state.ts');
    const { createAnnotation } = await import('/js/annotations/factory.js');
    const { showProperties } = await import('/js/ui/panels/properties-panel.js');
    const { copyStyleFromSelection, pasteStyleToSelection } = await import('/js/solid/stores/stylePresetsStore.js');
    const doc = getActiveDocument();
    const kies = (ann) => { doc.selectedAnnotation = ann; doc.selectedAnnotations = [ann]; showProperties(ann); };
    const bron = createAnnotation({ id: 'r38-bron', type: 'box', page: 1, x: 80, y: 400, width: 120, height: 60, strokeColor: '#ff0000', color: '#ff0000', fillColor: '#00ff00', lineWidth: 2, blendMode: 'multiply', hatchPattern: 'nen47-metselwerk-baksteen', hatchColor: '#0000ff', hatchScale: 2 });
    const doel = createAnnotation({ id: 'r38-doel', type: 'box', page: 1, x: 300, y: 400, width: 200, height: 90, strokeColor: '#000000', color: '#000000', lineWidth: 1 });
    const lijn = createAnnotation({ id: 'r38-lijn', type: 'line', page: 1, startX: 80, startY: 520, endX: 300, endY: 520, strokeColor: '#000000', color: '#000000', lineWidth: 1 });
    doc.annotations.push(bron, doel, lijn);
    kies(bron);
    await new Promise((r) => setTimeout(r, 200));
    copyStyleFromSelection();
    kies(doel);
    await new Promise((r) => setTimeout(r, 200));
    pasteStyleToSelection();
    await new Promise((r) => setTimeout(r, 200));
    kies(lijn);
    await new Promise((r) => setTimeout(r, 200));
    pasteStyleToSelection();
    await new Promise((r) => setTimeout(r, 200));
    const van = (id) => { const a = getActiveDocument().annotations.find((x) => x.id === id); return { blendMode: a.blendMode ?? null, hatchPattern: a.hatchPattern ?? null, hatchColor: a.hatchColor ?? null, hatchScale: a.hatchScale ?? null, lineWidth: a.lineWidth, strokeColor: a.strokeColor, x: a.x ?? null, width: a.width ?? null, startX: a.startX ?? null }; };
    return { doel: van('r38-doel'), lijn: van('r38-lijn') };
  });
  assert.equal(stijl.doel.blendMode, 'multiply', 'the blend mode is pasted');
  assert.equal(stijl.doel.hatchPattern, 'nen47-metselwerk-baksteen', 'the hatch pattern is pasted');
  assert.equal(String(stijl.doel.hatchColor).toLowerCase(), '#0000ff', 'the hatch colour is pasted');
  assert.equal(stijl.doel.hatchScale, 2, 'the hatch scale is pasted');
  assert.equal(stijl.doel.lineWidth, 2, 'the line width is still pasted');
  assert.equal(stijl.doel.x, 300, 'the position is not pasted');
  assert.equal(stijl.doel.width, 200, 'the size is not pasted');
  assert.equal(stijl.lijn.hatchPattern, null, 'a line gets no hatch');
  assert.equal(stijl.lijn.blendMode, 'multiply', 'a line does get the blend mode');
  assert.equal(stijl.lijn.startX, 80, 'the line stays where it is');

  assert.deepEqual(errors, [], 'no page errors');
  console.log('OK: comment text of counts and dimensions survives a save; Paste Style carries blend mode and hatch');
} finally {
  if (browser) await browser.close();
  await server.close();
  await rm(cache, { recursive: true, force: true }).catch(() => {});
}
