// #1667. Synthetic FreeText with a subset font unavailable by its PDF name.
import fontkit from '@pdf-lib/fontkit';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { createServer } from 'vite';
import { PDFDocument, PDFName, PDFString } from 'pdf-lib';

const root = fileURLToPath(new URL('../', import.meta.url));
process.chdir(root);
const cache = await mkdtemp(path.join(tmpdir(), 'opds-freetext-font-'));
const server = await createServer({ root, cacheDir: cache, logLevel: 'error',
  server: { host: '127.0.0.1', port: 18378, strictPort: false, hmr: false } });
let browser;
try {
  const pdf = await PDFDocument.create();
  const sheet = pdf.addPage([600, 800]);
  pdf.registerFontkit(fontkit);
  const font = await pdf.embedFont(await readFile('public/pdfjs/web/standard_fonts/LiberationSans-Bold.ttf'),
    { subset: true, customName: 'UninstalledProbeFace' });
  const label = 'Wide 302';
  const ctx = pdf.context;
  const normal = ctx.register(ctx.flateStream(
    `BT /F1 23 Tf 1 0 0 1 4 9 Tm ${font.encodeText(label)} Tj ET`,
    { Type: 'XObject', Subtype: 'Form', BBox: [0, 0, 295, 40], Resources: { Font: { F1: font.ref } } }));
  sheet.node.set(PDFName.of('Annots'), ctx.obj([ctx.register(ctx.obj({
    Type: 'Annot', Subtype: 'FreeText', Rect: [30, 630, 325, 670], Contents: PDFString.of(label),
    DA: PDFString.of('/F1 23 Tf 0 g'), AP: { N: normal }, F: 4,
  }))]));
  await server.listen();
  browser = await chromium.launch({ headless: true });
  const page = await browser.newPage({ viewport: { width: 1400, height: 900 } });
  await page.goto('http://127.0.0.1:' + server.httpServer.address().port + '/', { timeout: 120000 });
  await page.waitForSelector('#tool-select', { timeout: 120000 });
  await page.evaluate(async bytes => {
    const { createTab } = await import('/js/ui/chrome/tabs.js');
    const { loadPDF } = await import('/js/pdf/loader.js');
    const { getActiveDocument } = await import('/js/core/state.ts');
    const { opgeslagenStand } = await import('/js/annotations/rendering/opgeslagen-uiterlijk.js');
    window.draws = [];
    const canvas = CanvasRenderingContext2D.prototype;
    const draw = canvas.fillText;
    canvas.fillText = function (text, ...rest) {
      if (this.font.includes('100px')) window.draws.push([this.font, text]);
      return draw.call(this, text, ...rest);
    };
    await loadPDF('Test.pdf', createTab('Test.pdf').index, new Uint8Array(bytes));
    window.doc = getActiveDocument();
    window.readAppearance = () => opgeslagenStand(doc.annotations[0])?.items?.find(i => i.s === 'x');
  }, [...await pdf.save()]);
  await page.waitForFunction(() => window.draws.some(([family]) => family.includes('g_d')));
  const result = await page.evaluate(async () => {
    const item = readAppearance();
    const p = await doc.pdfDoc.getPage(1);
    const ops = await p.getOperatorList();
    const glyphs = ops.argsArray.find(args => args?.[0]?.[0]?.fontChar)?.[0];
    const expected = glyphs.map(g => g.unicode === ' ' ? ' ' : g.fontChar).join('');
    const family = item.pdfFont.familie;
    return {
      expected, original: item.t, model: doc.annotations[0].text,
      loaded: [...document.fonts].some(f => f.family === family && f.status === 'loaded'),
      drawn: draws.some(([font, text]) => font.includes(family) && text === expected),
    };
  });
  assert.equal(result.original, label);
  assert.equal(result.model, label);
  assert.notEqual(result.expected, label);
  assert.ok(result.loaded && result.drawn);
  console.log('PASS imported FreeText draws the embedded subset glyphs and retains editable Unicode');
} finally {
  await browser?.close();
  await server.close();
  await rm(cache, { recursive: true, force: true });
}
