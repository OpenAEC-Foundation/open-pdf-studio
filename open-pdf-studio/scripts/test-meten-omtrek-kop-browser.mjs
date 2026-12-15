// Measurement round in the real app:
//  - an area label shows "<area> · P <perimeter>" (#1464): new areas follow the
//    preference, it survives save and reopen, /Contents stays the area alone,
//    the appearance and /Rect hold the longer label, an old file stays area-only;
//  - Start/End line ending in the ribbon change a selected dimension in one
//    undo step and set the default for the next one (#1443).
//   node scripts/test-meten-omtrek-kop-browser.mjs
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
const cache = await mkdtemp(path.join(tmpdir(), 'opds-meten-'));
const server = await createServer({ root, cacheDir: cache, logLevel: 'error', server: { host: '127.0.0.1', port: 18501, strictPort: false, hmr: false } });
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
    const { index } = createTab('/meten.pdf');
    await loadPDF('/meten.pdf', index, new Uint8Array(bytes));
  }, bytes);
  await page.waitForTimeout(800);

  // ── Perimeter next to the area (#1464) ──
  const r = await page.evaluate(async () => {
    const { getActiveDocument, state } = await import('/js/core/state.ts');
    const { createMeasureAreaAnnotation } = await import('/js/tools/annotation-creators.js');
    const { createAnnotation } = await import('/js/annotations/factory.js');
    const { vlakLabelTekst } = await import('/js/annotations/vlak-label.js');
    const { bouwMomentopname } = await import('/js/pdf/saver.js');
    const { createTab } = await import('/js/ui/chrome/tabs.js');
    const { loadPDF } = await import('/js/pdf/loader.js');
    const doc = getActiveDocument();
    const PPU = 72 / (25.4 * 100); // 1:100 in mm
    doc.measureScale = { pixelsPerUnit: PPU, unit: 'mm' };
    const m = (meter) => meter * 1000 * PPU;
    const rechthoek = (x, y, b, h) => [{ x, y }, { x: x + b, y }, { x: x + b, y: y + h }, { x, y: y + h }];

    const nieuw = createMeasureAreaAnnotation(rechthoek(50, 50, m(4), m(3)), []);
    const smal = createMeasureAreaAnnotation(rechthoek(300, 50, 12, m(6)), []);
    smal.id = 'smal';
    // An area from before this setting: no switch at all.
    const oud = createAnnotation({ ...createMeasureAreaAnnotation(rechthoek(400, 300, m(2), m(2)), []), id: 'oud' });
    delete oud.measureShowPerimeter;
    doc.annotations.push(nieuw, smal, oud);
    const uit = createAnnotation({ ...createMeasureAreaAnnotation(rechthoek(600, 300, m(2), m(1)), []), id: 'uit' });
    uit.measureShowPerimeter = false;
    doc.annotations.push(uit);
    // The decimal separator follows the app language: compare with a dot.
    const punt = (t) => String(t).replace(/,/g, '.');
    const labels = { nieuw: punt(vlakLabelTekst(nieuw)), oud: punt(vlakLabelTekst(oud)), uit: punt(vlakLabelTekst(uit)) };
    const voorkeur = state.preferences.measureAreaShowPerimeter;

    const opgeslagen = await bouwMomentopname(doc);
    const { index } = createTab('/meten-terug.pdf');
    await loadPDF('/meten-terug.pdf', index, new Uint8Array(opgeslagen));
    await new Promise((res) => setTimeout(res, 600));
    const terug = getActiveDocument().annotations.filter((a) => a.type === 'measureArea')
      .map((a) => ({ x: a.points[0].x, switch: a.measureShowPerimeter ?? null, text: punt(a.measureText), label: punt(vlakLabelTekst(a)) }));
    return { labels, voorkeur, terug, bytes: Array.from(opgeslagen) };
  });
  // The saved file read raw: /Contents, /Rect and the appearance of each area.
  const raw = await PDFDocument.load(new Uint8Array(r.bytes));
  r.onderdelen = raw.getPage(0).node.Annots().asArray().map((ref) => raw.context.lookup(ref)).map((d) => {
    const get = (k) => d.get(PDFName.of(k));
    const ap = d.lookup(PDFName.of('AP'))?.lookup(PDFName.of('N'));
    const stroom = ap && ap.contents ? Buffer.from(ap.contents).toString('latin1') : '';
    return { contents: String(get('Contents')?.decodeText?.() ?? ''), rect: get('Rect').asArray().map((n) => n.asNumber()), stroom, perim: !!get('OPS_ShowPerimeter') };
  });
  assert.equal(r.voorkeur, true, 'the preference defaults to on');
  assert.equal(r.labels.nieuw, '12.00 m² · P 14.00 m', 'a new 4 x 3 m area shows the perimeter');
  assert.equal(r.labels.oud, '4.00 m²', 'an area without the setting stays area-only');
  assert.equal(r.labels.uit, '2.00 m²', 'an area with the switch off stays area-only');
  assert.ok(r.onderdelen.some((o) => /\\267 P 14[.,]00 m|\xb7 P 14[.,]00 m/.test(o.stroom)), `the appearance holds the perimeter (${r.onderdelen.map((o) => o.stroom.slice(-120)).join(' | ')})`);
  assert.ok(r.onderdelen.some((o) => o.perim), 'the switch is saved in a private key');
  assert.equal(r.onderdelen.filter((o) => o.perim).length, 2, 'only the two areas with the switch on carry the key');
  for (const o of r.onderdelen) assert.doesNotMatch(o.contents, /P \d/, '/Contents stays the area alone');
  const smalVoor = r.onderdelen.find((o) => o.rect[2] - o.rect[0] > 12 + 40);
  assert.ok(smalVoor, `the /Rect of the narrow area holds the longer label (${JSON.stringify(r.onderdelen.map((o) => o.rect))})`);
  const terug = Object.fromEntries(r.terug.map((a) => [Math.round(a.x), a]));
  assert.equal(terug[50].label, '12.00 m² · P 14.00 m', 'the perimeter survives save and reopen');
  assert.equal(terug[50].text, '12.00 m²', 'the area text is the area alone after reopening');
  assert.equal(terug[400].switch, null, 'an area without the setting is still without after reopening');
  assert.equal(terug[600].label, '2.00 m²', 'switching it off survives save and reopen');

  // A renamed copy has no stored document scale: the perimeter is the same.
  const kopie = await page.evaluate(async () => {
    const { getActiveDocument } = await import('/js/core/state.ts');
    const { vlakLabelTekst } = await import('/js/annotations/vlak-label.js');
    const doc = getActiveDocument();
    doc.measureScale = null;
    return doc.annotations.filter((a) => a.type === 'measureArea').map((a) => vlakLabelTekst(a).replace(/,/g, '.'));
  });
  assert.ok(kopie.includes('12.00 m² · P 14.00 m'), `the perimeter does not need the document scale (${JSON.stringify(kopie)})`);

  // ── Ribbon Start/End on a selected dimension (#1443) ──
  await page.evaluate(async () => {
    const { getActiveDocument } = await import('/js/core/state.ts');
    const { createAnnotation } = await import('/js/annotations/factory.js');
    const { showProperties } = await import('/js/ui/panels/properties-panel.js');
    const doc = getActiveDocument();
    const a = createAnnotation({
      id: 'maat1', type: 'measureDistance', page: 1, startX: 100, startY: 300, endX: 400, endY: 300,
      leaderStartX: 100, leaderStartY: 300, leaderEndX: 400, leaderEndY: 300,
      startHead: 'openCircle', endHead: 'openCircle', headSize: 12, color: '#ff0000', strokeColor: '#ff0000', lineWidth: 1,
      measureText: '160 in', measureValue: 160,
    });
    doc.annotations.push(a);
    doc.selectedAnnotation = a; doc.selectedAnnotations = [a];
    showProperties(a);
  });
  await page.click('[data-tab="format"]');
  await page.waitForSelector('#fmt-arrow-start', { timeout: 10000 });
  await page.waitForTimeout(300);
  await page.selectOption('#fmt-arrow-start', 'diamond');
  await page.waitForTimeout(200);
  await page.selectOption('#fmt-arrow-end', 'none');
  await page.waitForTimeout(200);
  const na = await page.evaluate(async () => {
    const { getActiveDocument, state } = await import('/js/core/state.ts');
    const a = getActiveDocument().annotations.find((x) => x.id === 'maat1');
    return { start: a.startHead, end: a.endHead, prefStart: state.preferences.measureDistStartHead, prefEnd: state.preferences.measureDistEndHead, undoLen: getActiveDocument().undoStack.length };
  });
  assert.equal(na.start, 'diamond', 'the ribbon changes the Start of the selected dimension');
  assert.equal(na.end, 'none', 'the ribbon changes the End of the selected dimension');
  assert.equal(na.prefStart, 'diamond', 'and sets the default Start for new dimensions');
  assert.equal(na.prefEnd, 'none', 'and sets the default End for new dimensions');
  // Each ribbon change is an undo step of its own (changes in quick succession on
  // one annotation may merge, undo-samenvoegen.js): at most two undos restore both.
  const gelezen = () => page.evaluate(async () => {
    const { getActiveDocument } = await import('/js/core/state.ts');
    const a = getActiveDocument().annotations.find((x) => x.id === 'maat1');
    return { start: a.startHead, end: a.endHead };
  });
  await page.evaluate(async () => { const { undo } = await import('/js/core/undo-manager.js'); undo(); });
  const eerste = await gelezen();
  assert.equal(eerste.end, 'openCircle', 'one undo restores the last change');
  if (eerste.start !== 'openCircle') {
    await page.evaluate(async () => { const { undo } = await import('/js/core/undo-manager.js'); undo(); });
  }
  assert.deepEqual(await gelezen(), { start: 'openCircle', end: 'openCircle' }, 'undo brings the old line endings back');

  assert.deepEqual(errors, [], 'no page errors');
  console.log('OK: area label with perimeter (save/reopen, narrow rect, old files); ribbon line endings on a dimension');
} finally {
  if (browser) await browser.close();
  await server.close();
  await rm(cache, { recursive: true, force: true }).catch(() => {});
}
