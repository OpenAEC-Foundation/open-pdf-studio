// Text, glyph widths and pixels of the generated fixtures through the public PDF.js API. One
// process per run: PDF.js caches its worker module, so a baseline may not share it.
import { readFileSync, writeFileSync, mkdtempSync, rmSync, symlinkSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { patchPdfjsDisplay, patchPdfjsWorker } from './pdfjs-postscript-progress.mjs';
import { textItemsToBoxes, recoverLayout } from '../js/pdf/office-layout.js';
import { buildDocx } from '../js/pdf/office-files.js';
import { unzip } from '../js/bcf/bcf-zip.js';
import { ACTUAL_TEXT_CASES, ACCENT_CASES, TYPE1_CASES, CID_CASES, GBK_CASES } from './pdfjs-text-fixtures.mjs';
// Browser APIs absent in the Node 22 CI runtime; shims stay in this process.
Promise.try ??= function (fn, ...args) { return new Promise(resolve => resolve(fn(...args))); };
Uint8Array.prototype.toHex ??= function () { return Buffer.from(this).toString('hex'); };
Map.prototype.getOrInsertComputed ??= function (key, fn) { if (!this.has(key)) this.set(key, fn(key)); return this.get(key); };
// Without this the modern worker rejects every embedded font and draws a fallback.
Math.sumPrecise ??= numbers => [...numbers].reduce((sum, n) => sum + n, 0);
const require = createRequire(import.meta.url);
const [mode = 'fixed', build = 'legacy'] = process.argv.slice(2);
const prefix = build === 'legacy' ? 'legacy/' : '';
const temp = mkdtempSync(join(tmpdir(), 'opds-text-pdf-'));
try {
  const root = dirname(require.resolve('pdfjs-dist/package.json'));
  symlinkSync(join(root, '..'), join(temp, 'node_modules'), 'junction');
  const canvas = require('@napi-rs/canvas');
  for (const k of ['DOMMatrix', 'Path2D', 'ImageData']) globalThis[k] = canvas[k];
  for (const [file, patch] of [['pdf.mjs', patchPdfjsDisplay], ['pdf.worker.mjs', patchPdfjsWorker]]) {
    const source = readFileSync(require.resolve(`pdfjs-dist/${prefix}build/${file}`), 'utf8');
    writeFileSync(join(temp, file), mode === 'fixed' ? patch(source) : source);
  }
  const pdfjs = await import(pathToFileURL(join(temp, 'pdf.mjs')).href);
  pdfjs.GlobalWorkerOptions.workerSrc = pathToFileURL(join(temp, 'pdf.worker.mjs')).href;
  const result = {};
  for (const [group, cases] of Object.entries({ actual: ACTUAL_TEXT_CASES, accent: ACCENT_CASES, type1: TYPE1_CASES, gbk: GBK_CASES, cid: CID_CASES })) {
    result[group] = {};
    for (const [name, { pdf }] of Object.entries(cases)) {
      const task = pdfjs.getDocument({ data: pdf(), verbosity: 0, isEvalSupported: false,
        ...(group === 'cid' ? { useSystemFonts: true, disableFontFace: false, stopAtErrors: true } : {}),
        standardFontDataUrl: `${root}/standard_fonts/`, cMapUrl: `${root}/cmaps/`, cMapPacked: true });
      const page = await (await task.promise).getPage(1);
      const { items } = await page.getTextContent();
      const raw = await page.getTextContent({ disableNormalization: true });
      const marked = await page.getTextContent({ includeMarkedContent: true });
      const ops = await page.getOperatorList();
      const glyphs = ops.argsArray.filter((_, i) => ops.fnArray[i] === pdfjs.OPS.showText)
        .flatMap(([list]) => list.filter(g => typeof g === 'object').map(g => [g.unicode, g.width]));
      const viewport = page.getViewport({ scale: 1 });
      const c = canvas.createCanvas(viewport.width, viewport.height);
      await page.render({ canvasContext: c.getContext('2d'), viewport }).promise;
      result[group][name] = {
        text: items.map(i => i.str).join(''), raw: raw.items.map(i => i.str).join(''),
        marked: marked.items.map(i => i.str ?? '').join(''),
        levels: marked.items.reduce((n, i) => n + (i.type?.startsWith('begin') ? 1 : i.type ? -1 : 0), 0),
        items: items.map(i => ({ str: i.str, dir: i.dir, x: i.transform[4], y: i.transform[5], width: i.width, height: i.height })),
        glyphs, pixels: createHash('sha256').update(c.getContext('2d').getImageData(0, 0, c.width, c.height).data).digest('hex'),
      };
      if (group === 'cid' && name === 'arial') {
        const blocks = recoverLayout(textItemsToBoxes(items, viewport), { joinParagraphs: true });
        const files = await unzip(buildDocx([{ number: 1, width: viewport.width, height: viewport.height, blocks }]));
        result[group][name].docx = new TextDecoder().decode(files.get('word/document.xml'));
      }
      await task.destroy();
    }
  }
  console.log(JSON.stringify(result));
} finally { rmSync(temp, { recursive: true, force: true }); }
