import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { createServer } from 'vite';
import { PDFDocument, PDFName, decodePDFRawStream } from 'pdf-lib';
const root = fileURLToPath(new URL('../', import.meta.url));
process.chdir(root);
const cache = await mkdtemp(path.join(tmpdir(), 'opds-text-script-'));
const server = await createServer({ root, cacheDir: cache, logLevel: 'error', server: { host: '127.0.0.1', port: 0, hmr: false } });
let browser;
try {
  await server.listen(); browser = await chromium.launch({ headless: true });
  const page = await browser.newPage({ viewport: { width: 1400, height: 1000 } });
  const errors = []; page.on('pageerror', e => errors.push(e.message));
  await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/`, { timeout: 120000 });
  await page.waitForSelector('#tool-select', { timeout: 120000 });
  async function begin(type) {
    await page.evaluate(async type => {
      const { state, getActiveDocument } = await import('/js/core/state.ts');
      if (!getActiveDocument()) await (await import('/js/pdf/loader.js')).createBlankPDF(595, 842, 1);
      const doc = getActiveDocument();
      const { createAnnotation } = await import('/js/annotations/factory.js');
      doc.annotations = [createAnnotation({ type: type === 'typewriter' ? 'textbox' : type, noWrap: type === 'typewriter', page: 1, x: 70, y: 120, width: 300, height: 100,
        arrowX: 35, arrowY: 220, kneeX: 50, kneeY: 180,
        text: 'H2O xn + yi', fontFamily: 'Helvetica', fontSize: 24, textColor: '#000000', lineWidth: 1 })];
      doc.selectedAnnotation = doc.annotations[0]; doc.selectedAnnotations = [...doc.annotations];
      doc.undoStack = []; doc.redoStack = []; state.currentTool = 'select';
      (await import('/js/ui/panels/properties-panel.js')).showProperties(doc.annotations[0]);
      (await import('/js/tools/text-editing.js')).startTextEditing(doc.annotations[0]);
    }, type);
    await page.waitForSelector('.inline-text-editor');
  }
  async function select(start, end) {
    await page.evaluate(({ start, end }) => {
      const editor = document.querySelector('.inline-text-editor'); editor.focus();
      const walker = document.createTreeWalker(editor, NodeFilter.SHOW_TEXT);
      const range = document.createRange(); let node, offset = 0, began = false;
      while ((node = walker.nextNode())) {
        if (!began && start < offset + node.length) { range.setStart(node, start - offset); began = true; }
        if (began && end <= offset + node.length) { range.setEnd(node, end - offset); break; }
        offset += node.length;
      }
      const sel = getSelection(); sel.removeAllRanges(); sel.addRange(range);
    }, { start, end });
  }
  const runs = () => page.evaluate(async () => (await import('/js/solid/stores/textEditOverlayStore.js')).getLineRuns());
  const model = () => page.evaluate(async () => JSON.parse(JSON.stringify((await import('/js/core/state.ts')).getActiveDocument().annotations[0])));
  function scripts(lines) { return lines.flat().flatMap(r => [...r.text].map(char => [char, r.script || null])); }
  const expected = [...'H2O xn + yi'].map((char, i) => [char, i === 1 || i === 10 ? 'sub' : i === 5 ? 'super' : null]);
  for (const type of ['textbox', 'callout', 'typewriter']) {
    await begin(type);
    await select(1, 2); await page.locator('#prop-text-subscript').click();
    assert.deepEqual(scripts(await runs()).slice(0, 3), [['H', null], ['2', 'sub'], ['O', null]]);
    await select(5, 6); await page.keyboard.press('Control+Shift+=');
    await page.keyboard.press('Control+b');
    await select(10, 11); await page.keyboard.press('Control+=');
    assert.deepEqual(scripts(await runs()), expected);
    // Switching script types is mutually exclusive; a second click removes it.
    await select(1, 2); await page.locator('#prop-text-superscript').click();
    assert.equal(scripts(await runs())[1][1], 'super');
    await page.locator('#prop-text-superscript').click();
    assert.equal(scripts(await runs())[1][1], null);
    await page.locator('#prop-text-subscript').click();
    assert.deepEqual(scripts(await runs()), expected);
    if (process.env.OPDS_SCRIPT_SCREENSHOT && type === 'textbox') await page.screenshot({ path: process.env.OPDS_SCRIPT_SCREENSHOT });
    await page.keyboard.press('Escape');
    const committed = await model(); assert.equal(committed.text, 'H2O xn + yi');
    assert.deepEqual(scripts(committed.textRuns), expected);
    assert.equal(committed.textRuns.flat().find(r => r.text === 'n').bold, true);
    await page.evaluate(async () => (await import('/js/core/undo-manager.js')).undo());
    assert.equal((await model()).textRuns, undefined);
    await page.evaluate(async () => (await import('/js/core/undo-manager.js')).redo());
    assert.deepEqual(scripts((await model()).textRuns), expected);
    // Reopening the editor must not strip the formatting, even without edits.
    await page.evaluate(async () => (await import('/js/tools/text-editing.js')).startTextEditing((await import('/js/core/state.ts')).getActiveDocument().annotations[0]));
    await page.waitForSelector('.inline-text-editor'); assert.deepEqual(scripts(await runs()), expected);
    await page.keyboard.press('Escape');
    // Canvas uses the same smaller glyphs and shifted baselines as the PDF.
    const drawn = await page.evaluate(async () => {
      const { getActiveDocument } = await import('/js/core/state.ts');
      const { drawTextboxContent } = await import('/js/annotations/rendering/shapes.js');
      const c = document.createElement('canvas').getContext('2d'), draws = [];
      c.fillText = (t, x, y) => draws.push({ t, x, y, font: c.font });
      drawTextboxContent(c, getActiveDocument().annotations[0], 1); return draws;
    });
    const base = drawn.find(d => d.t === 'H'), sub = drawn.find(d => d.t === '2'), sup = drawn.find(d => d.t === 'n');
    assert.ok(sub.y > base.y); assert.ok(sup.y < base.y); assert.match(sub.font, /16\.8px/);
    assert.ok(Math.abs(sub.y - base.y - 3.6) < 0.001); assert.ok(Math.abs(base.y - sup.y - 8.4) < 0.001);
    await page.evaluate(async () => {
      const doc = (await import('/js/core/state.ts')).getActiveDocument();
      const { createAnnotation } = await import('/js/annotations/factory.js');
      doc.annotations.push(createAnnotation({ type: 'textbox', page: 1, x: 70, y: 300, width: 100, height: 60,
        text: 'n', textRuns: [[{ text: 'n', script: 'super' }]], fontFamily: 'Helvetica', fontSize: 24 }));
    });
    for (let round = 0; round < 2; round++) {
      const saved = await page.evaluate(async ({ type, round }) => {
        const { getActiveDocument } = await import('/js/core/state.ts');
        const { savePDF } = await import('/js/pdf/saver.js');
        const { getCachedPdfBytes } = await import('/js/pdf/loader.js');
        const target = `/scripts-${type}-${round}.pdf`;
        const ok = await savePDF(target, { zonderHandtekeningVraag: true }, getActiveDocument());
        return { ok, target, bytes: Array.from(getCachedPdfBytes(target) || []) };
      }, { type, round });
      assert.equal(saved.ok, true); assert.ok(saved.bytes.length > 100);
      const pdf = await PDFDocument.load(new Uint8Array(saved.bytes));
      const ann = pdf.getPage(0).node.Annots().lookup(0);
      const rc = ann.get(PDFName.of('RC')).decodeText();
      assert.match(rc, /vertical-align:sub/); assert.match(rc, /vertical-align:super/);
      const ap = ann.lookup(PDFName.of('AP')).lookup(PDFName.of('N'));
      const stream = new TextDecoder().decode(decodePDFRawStream(ap).decode());
      assert.match(stream, /-3\.5999999999999996 Ts|-3\.6 Ts/);
      assert.match(stream, /8\.399999999999999 Ts|8\.4 Ts/);
      assert.match(stream, /16\.799999999999997 Tf|16\.8 Tf/);
      assert.match(stream, /0 Ts/);
      if (process.env.OPDS_SCRIPT_PDF && type === 'textbox') await writeFile(process.env.OPDS_SCRIPT_PDF, new Uint8Array(saved.bytes));
      await page.evaluate(async ({ target, bytes }) => {
        const { state } = await import('/js/core/state.ts');
        const { loadPDF } = await import('/js/pdf/loader.js');
        await loadPDF(target, state.activeDocumentIndex, new Uint8Array(bytes));
        await state.documents[state.activeDocumentIndex]._annotationCompletion;
      }, saved);
      const reopened = await model(); assert.equal(reopened.text, committed.text);
      assert.deepEqual(scripts(reopened.textRuns), expected);
      const uniform = await page.evaluate(async () => (await import('/js/core/state.ts')).getActiveDocument().annotations.find(a => a.text === 'n').textRuns);
      assert.deepEqual(scripts(uniform), [['n', 'super']]);
    }
  }
  assert.deepEqual(errors, []);
  console.log('PASS: textbox/callout/typewriter script buttons, shortcuts, toggle/switch, bold combination, undo/redo, editor reopen, canvas size/baselines and two real PDF save/reopen rounds including RC and AP.');
} finally { await browser?.close(); await server.close(); await rm(cache, { recursive: true, force: true }); }
