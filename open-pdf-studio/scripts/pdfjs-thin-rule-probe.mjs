// #1639: rendert de lijnproeven met de echte (gepatchte) PDF.js in een eigen proces.
import { readFileSync, writeFileSync, mkdtempSync, rmSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { patchPdfjsDisplay, patchPdfjsWorker } from './pdfjs-postscript-progress.mjs';
import { functionShadingFixture } from './pdfjs-monitor-fixtures.mjs';
import { PAGE_RULES, TILE_RULES, thinRuleFixture, measureThinRules } from './pdfjs-thin-rule-fixture.mjs';
// Browser APIs absent in the Node 22 CI runtime; shims stay in this test process.
Promise.try ??= function (fn, ...args) { return new Promise(resolve => resolve(fn(...args))); };
Uint8Array.prototype.toHex ??= function () { return Buffer.from(this).toString('hex'); };
Map.prototype.getOrInsertComputed ??= function (key, fn) { if (!this.has(key)) this.set(key, fn(key)); return this.get(key); };
const require = createRequire(import.meta.url);
// 'mesh' schakelt alleen de fijne monsters uit: de stand van vóór #1639.
const [mode = 'fixed', build = 'legacy'] = process.argv.slice(2);
const prefix = build === 'legacy' ? 'legacy/' : '';
const temp = mkdtempSync(join(tmpdir(), 'opds-thin-rule-'));
try {
  symlinkSync(dirname(require.resolve('pdfjs-dist/package.json')) + '/..', join(temp, 'node_modules'), 'junction');
  const canvas = require('@napi-rs/canvas');
  for (const k of ['DOMMatrix', 'Path2D', 'ImageData']) globalThis[k] = canvas[k];
  const load = file => readFileSync(require.resolve(`pdfjs-dist/${prefix}build/${file}`), 'utf8');
  let worker = patchPdfjsWorker(load('pdf.worker.mjs'));
  if (mode === 'mesh') {
    const off = worker.replace('const fineGrid = this.parsingType3Font', 'const fineGrid = true');
    if (off === worker) throw new Error('fine samples could not be disabled');
    worker = off;
  }
  writeFileSync(join(temp, 'pdf.mjs'), patchPdfjsDisplay(load('pdf.mjs')));
  writeFileSync(join(temp, 'pdf.worker.mjs'), worker);
  const pdfjs = await import(pathToFileURL(join(temp, 'pdf.mjs')).href);
  pdfjs.GlobalWorkerOptions.workerSrc = pathToFileURL(join(temp, 'pdf.worker.mjs')).href;
  async function open(bytes, work) {
    const task = pdfjs.getDocument({ data: bytes.slice(), isEvalSupported: false, verbosity: 0 });
    try { return await work(await (await task.promise).getPage(1)); } finally { await task.destroy(); }
  }
  async function draw(page, scale, transform = null) {
    const viewport = page.getViewport({ scale });
    const target = canvas.createCanvas(Math.ceil(viewport.width * (transform?.[0] ?? 1)), Math.ceil(viewport.height * (transform?.[3] ?? 1)));
    const ctx = target.getContext('2d');
    await page.render({ canvasContext: ctx, viewport, transform }).promise;
    return ctx.getImageData(0, 0, target.width, target.height);
  }
  const slice = ({ data, width, height }, at = 0.5, alongX = false) => Array.from({ length: alongX ? width : height }, (_, i) => {
    const o = 4 * (alongX ? Math.floor(height * at) * width + i : i * width + Math.floor(width * at));
    return [...data.subarray(o, o + 4)];
  });
  const patterns = page => [...page.objs].map(([, v]) => v).filter(v => v?.[0] === 'Mesh' || v?.[0] === 'FunctionSamples');
  const kinds = page => patterns(page).map(v => v[0] === 'Mesh' ? 'Mesh' : `${v[2]}x${v[3]}`);
  const result = { rules: {}, gradients: {} };
  const measure = async (name, route, scale, options = {}, view = {}) => {
    const shape = { ...PAGE_RULES, ...options };
    result.rules[name] = await open(thinRuleFixture(route, options), async page => {
      const image = await draw(page, scale / (view.dpr ?? 1), view.dpr ? [view.dpr, 0, 0, view.dpr, 0, 0] : null);
      const cuts = (view.cuts ?? [0.1, 0.5, 0.9]).map(at => measureThinRules(slice(image, at, view.alongX), { ...shape, scale, ...view }));
      const line = slice(image, 0.5, view.alongX);
      return { cuts, kinds: kinds(page), darkest: line.reduce((a, b) => b[0] < a[0] ? b : a) };
    });
  };
  for (const scale of [1.5, 2]) await measure(`mask@${scale}`, 'mask', scale);
  if (mode === 'fixed') {
    await measure('mask@4', 'mask', 4);
    await measure('mask dpr 2', 'mask', 2, {}, { dpr: 2 });
    for (const scale of [1.5, 2, 3]) await measure(`tile@${scale}`, 'mask', scale, TILE_RULES);
    for (const route of ['direct', 'matrix', 'form', 'pattern', 'stroke', 'tiling', 'repeat']) await measure(route, route, 2);
    await measure('isolated', 'isolated', 2, {}, { strength: 0.5 });
    await measure('background', 'pattern', 2, { background: [1, 1, 1] });
    await measure('rotate 90', 'direct', 2, { rotate: 90 }, { alongX: true, reverse: false });
    await measure('rotate 180', 'direct', 2, { rotate: 180 }, { reverse: false });
    // Schuin: over de middelste kolom liggen de lijnen 1/cos verder uit elkaar.
    const cos = Math.cos(Math.PI / 6);
    result.slanted = await open(thinRuleFixture('direct', { angle: 30 }), async page => {
      const image = await draw(page, 2), line = slice(image);
      const from = Math.round(image.height * 0.3), to = Math.round(image.height * 0.7);
      let ink = 0, bands = 0;
      for (let y = from; y < to; y++) {
        ink += (255 - line[y][0]) / (255 * (1 - PAGE_RULES.color[0]));
        if (line[y][0] < 192 && !(line[y - 1][0] < 192)) bands++;
      }
      return { bands, expectedBands: (to - from) / (PAGE_RULES.spacing * 2 / cos), coverage: ink / (to - from), expectedCoverage: PAGE_RULES.rule / PAGE_RULES.spacing, kinds: kinds(page) };
    });
    // Een enorm domein: de rekentijd en het geheugen blijven begrensd.
    const started = Date.now();
    result.huge = await open(thinRuleFixture('direct', { far: 1e6 }), async page => {
      await draw(page, 2);
      return { ms: Date.now() - started, bytes: patterns(page).map(v => v[0] === 'Mesh' ? v[2].byteLength + v[3].byteLength : v[1].byteLength) };
    });
    // Dezelfde pagina klein, groot en weer klein; daarna geannuleerd en opnieuw.
    const fine = { width: 60, height: 60, spacing: 5, rule: 0.125 };
    result.zoom = await open(thinRuleFixture('direct', fine), async page => {
      const steps = [];
      for (const scale of [0.5, 8, 1, 16]) {
        const image = await draw(page, scale);
        steps.push({ scale, kinds: kinds(page), states: page._intentStates.size, ...measureThinRules(slice(image), { ...PAGE_RULES, ...fine, scale }) });
      }
      const viewport = page.getViewport({ scale: 8 }), target = canvas.createCanvas(480, 480);
      const task = page.render({ canvasContext: target.getContext('2d'), viewport });
      task.cancel();
      const cancelled = await task.promise.then(() => false, error => error.name);
      const again = measureThinRules(slice(await draw(page, 8)), { ...PAGE_RULES, ...fine, scale: 8 });
      return { steps, cancelled, again, cleaned: page.cleanup(), left: [...page.objs].length };
    });
  }
  // Gewone verlopen: elke pixel moet gelijk blijven aan de stand zonder monsters.
  for (const route of ['direct', 'matrix', 'form', 'pattern', 'tiling', 'annotation', 'reuse']) for (const scale of [0.75, 1, 2, 5]) {
    result.gradients[`${route}@${scale}`] = await open(functionShadingFixture(route), async page => {
      const image = await draw(page, scale);
      return createHash('sha256').update(image.data).digest('hex') + ' ' + [...new Set(kinds(page))];
    });
  }
  console.log(JSON.stringify(result));
} finally { rmSync(temp, { recursive: true, force: true }); }
