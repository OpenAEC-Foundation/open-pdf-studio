// Echte PDF.js display/worker per proces: de fake worker cache mag de nulmeting niet besmetten.
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdtempSync, rmSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { patchPdfjsDisplay, patchPdfjsWorker } from './pdfjs-postscript-progress.mjs';
import { meshFixture } from './pdfjs-mesh-fixture.mjs';
import { functionShadingFixture, axialFixture, mappedSpaceFixture, sharedBranchFixture } from './pdfjs-monitor-fixtures.mjs';
// Browser APIs absent in the Node 22 CI runtime; shims stay in this test process.
Promise.try ??= function (fn, ...args) { return new Promise(resolve => resolve(fn(...args))); };
Uint8Array.prototype.toHex ??= function () { return Buffer.from(this).toString('hex'); };
Map.prototype.getOrInsertComputed ??= function (key, fn) { if (!this.has(key)) this.set(key, fn(key)); return this.get(key); };
const require = createRequire(import.meta.url);
const [mode = 'fixed', build = 'legacy'] = process.argv.slice(2);
const prefix = build === 'legacy' ? 'legacy/' : '';
const temp = mkdtempSync(join(tmpdir(), 'opds-monitor-pdf-'));
let task;
try {
  // Een junction werkt ook op Windows zonder de gedeelde dependency te wijzigen.
  symlinkSync(dirname(require.resolve('pdfjs-dist/package.json')) + '/..', join(temp, 'node_modules'), 'junction');
  const canvas = require('@napi-rs/canvas');
  for (const k of ['DOMMatrix', 'Path2D', 'ImageData']) globalThis[k] = canvas[k];
  for (const [file, patch] of [['pdf.mjs', patchPdfjsDisplay], ['pdf.worker.mjs', patchPdfjsWorker]]) {
    const source = readFileSync(require.resolve(`pdfjs-dist/${prefix}build/${file}`), 'utf8');
    const extra = file === 'pdf.mjs' ? 'PatternInfo' : 'compilePatternInfo';
    writeFileSync(join(temp, file), (mode === 'fixed' ? patch(source) : source) + `\nexport { ${extra} };\n`);
  }
  const pdfjs = await import(pathToFileURL(join(temp, 'pdf.mjs')).href);
  pdfjs.GlobalWorkerOptions.workerSrc = pathToFileURL(join(temp, 'pdf.worker.mjs')).href;
  const { compilePatternInfo } = await import(pdfjs.GlobalWorkerOptions.workerSrc);
  const mupdf = await import('mupdf');
  const resourceRoot = dirname(require.resolve('pdfjs-dist/package.json'));
  const options = { isEvalSupported: false, standardFontDataUrl: resourceRoot + '/standard_fonts/' };
  async function render(bytes, points, scale = 1) {
    task = pdfjs.getDocument({ data: bytes.slice(), ...options });
    const doc = await task.promise, page = await doc.getPage(1);
    const viewport = page.getViewport({ scale });
    const c = canvas.createCanvas(Math.ceil(viewport.width), Math.ceil(viewport.height));
    await page.render({ canvasContext: c.getContext('2d'), viewport }).promise;
    const pixels = points.map(([x, y]) => [...c.getContext('2d').getImageData(Math.floor(x * scale), Math.floor(y * scale), 1, 1).data]);
    const ops = await page.getOperatorList();
    const shadingIds = ops.fnArray.flatMap((op, i) => op === pdfjs.OPS.shadingFill ? [ops.argsArray[i][0]] : []);
    for (const id of shadingIds) {
      const ir = page.objs.get(id);
      if (ir[0] !== 'Mesh' || ir[1] < 4 || mode !== 'fixed') continue;
      const decoded = new pdfjs.PatternInfo(compilePatternInfo(ir)).getIR();
      assert.deepEqual(decoded[8] && [...decoded[8]], ir[8] ? [...ir[8]] : null, 'Type 3 binary mesh round trip');
      if (ir[8]) {
        assert.equal(ir[8].length, 1025 * 3);
        assert.deepEqual([...ir[8].slice(0, 3)].sort(), [0, 0, 255]);
        assert.deepEqual([...ir[8].slice(-3)], [...ir[8].slice(0, 3)].reverse());
      }
    }
    await task.destroy(); task = null;
    const independent = mupdf.Document.openDocument(bytes, 'application/pdf');
    const mp = independent.loadPage(0), pix = mp.toPixmap([scale, 0, 0, scale, 0, 0], mupdf.ColorSpace.DeviceRGB, false);
    const raw = pix.getPixels(), width = pix.getWidth();
    const reference = points.map(([x, y]) => [...raw.slice((Math.floor(y * scale) * width + Math.floor(x * scale)) * 3, (Math.floor(y * scale) * width + Math.floor(x * scale)) * 3 + 3)]);
    pix.destroy(); mp.destroy(); independent.destroy();
    return { pixels, reference, shadingIds };
  }
  const result = { shading: {}, axial: {}, mesh: {}, text: {}, branch: null };
  for (const type of [4, 5, 6, 7]) {
    const points = [[25, 90], [50, 90], [75, 90]];
    for (const [name, params] of Object.entries({ nonlinear: {}, linear: { power: 1 }, rgb: { power: 0 }, reverse: { reverse: true }, clip: { clip: true } })) {
      result.mesh[type + name] = await render(meshFixture(type, params), params.clip ? [[10, 90], ...points, [90, 90]] : points, 2);
    }
  }
  for (const route of ['direct', 'matrix', 'form', 'pattern', 'tiling', 'annotation', 'reuse']) {
    result.shading[route] = await render(functionShadingFixture(route), [[10, 50], [50, 50], [90, 50]]);
  }
  for (const scale of [0.75, 2]) result.shading['zoom' + scale] = await render(functionShadingFixture(), [[10, 50], [50, 50], [90, 50]], scale);
  const points = [[40, 20], [200, 20], [360, 20], [40, 80], [200, 80], [360, 80]];
  for (const [name, params] of Object.entries({
    nonuniform: {}, uniform: { matrix: [100, 0, 0, -100, 0, 100] },
    shear: { matrix: [300, 30, 60, -80, 10, 90] }, reflect: { matrix: [-400, 0, 0, -100, 400, 100] },
    rotate: { matrix: [0, 100, 400, 0, 0, 0] }, bbox: { bbox: [0.2, 0.2, 0.8, 0.8] },
    radial: { radial: true, matrix: [100, 0, 0, -100, 0, 100] },
  })) result.axial[name] = await render(axialFixture(params), points);
  result.branch = await render(sharedBranchFixture(), [[30, 55], [80, 55], [130, 55], [180, 55]]);
  for (const [name, params] of Object.entries({
    tracked: {}, plain: { adjustment: 0 }, initials: { initials: true, adjustment: 0 },
    negativeTc: { tc: -1.98 }, noUnicode: { toUnicode: false },
    zeroWidth: { widths: [611, 722, 667, 722, 667, 0] }, largeGap: { adjustment: -500, explicitSpaces: false },
  })) {
    task = pdfjs.getDocument({ data: mappedSpaceFixture(params), ...options });
    const d = await task.promise, p = await d.getPage(1);
    result.text[name] = [];
    for (const raw of [false, true]) {
      const tc = await p.getTextContent({ disableNormalization: raw });
      result.text[name].push(tc.items.map(i => i.str).join(''));
    }
    await task.destroy(); task = null;
  }
  console.log(JSON.stringify(result));
} finally { await task?.destroy(); rmSync(temp, { recursive: true, force: true }); }
