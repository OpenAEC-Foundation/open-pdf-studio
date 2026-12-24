// #1639: dunne lijnen binnen een functieverloop. Plaats, breedte en kleur
// volgen uit de functie zelf; beide bundels van PDF.js, met echte pixels.
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync, writeFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { spawnSync } from 'node:child_process';
import { patchFunctionSamples } from './pdfjs-function-samples.mjs';
import { patchFunctionShading } from './pdfjs-function-shading.mjs';
import { patchPdfjsWorker } from './pdfjs-postscript-progress.mjs';
const require = createRequire(import.meta.url);
const temp = mkdtempSync(join(tmpdir(), 'opds-thin-unit-'));
test.after(() => rmSync(temp, { recursive: true, force: true }));
const near = (a, b, delta, message) => assert.ok(Math.abs(a - b) <= delta, `${message}: ${a} != ${b} (± ${delta})`);
for (const build of ['legacy', 'modern']) {
  const prefix = build === 'legacy' ? 'legacy/' : '';
  const source = file => readFileSync(require.resolve(`pdfjs-dist/${prefix}build/${file}`), 'utf8');
  test(`${build}: the sample patches are idempotent and reject drift`, () => {
    for (const [patch, original, marks] of [
      [patchFunctionSamples, source('pdf.mjs'), ['class FunctionSamplesPattern', '#forFunctionScale(intentArgs', 'case "FunctionSamples"', 'lengthY > lengthX', '_functionRefinable = true']],
      [patchFunctionShading, source('pdf.worker.mjs'), ['getFineSamples({', '_functionSampling.scale', '_functionSampling = {']],
    ]) {
      const fixed = patch(original);
      assert.notEqual(fixed, original); assert.equal(patch(fixed), fixed);
      assert.throws(() => patch(''), /no longer matches/);
      assert.throws(() => patch(original + original), /no longer matches/);
      for (const mark of marks) {
        assert.ok(fixed.includes(mark), mark);
        assert.throws(() => patch(fixed.replace(mark, 'DRIFT')), /no longer matches/, mark);
      }
    }
  });
  test(`${build}: grid, work and time stay bounded for any transform`, async () => {
    const file = join(temp, `${build}.mjs`);
    writeFileSync(file, patchPdfjsWorker(source('pdf.worker.mjs')) + '\nexport { FunctionBasedShading };\n');
    const { FunctionBasedShading } = await import(pathToFileURL(file).href);
    const shading = Object.create(FunctionBasedShading.prototype);
    Object.assign(shading, { domain: [0, 1, 0, 1], matrix: [1, 0, 0, 1, 0, 0], cs: { numComps: 1, getRgbItems() {} } });
    assert.deepEqual(shading.getFineGrid([100, 0, 0, 50, 0, 0], 2), { nx: 400, ny: 200, capped: false });
    assert.deepEqual(shading.getFineGrid([0, 100, 50, 0, 0, 0], 2), { nx: 400, ny: 200, capped: false }, 'quarter turn');
    for (const [a, d] of [[1e20, 1e20], [1e300, 1], [1, 1e300], [534, 775], [9000, 700], [1e-9, 1e9], [Number.MAX_VALUE, Number.MAX_VALUE]]) {
      const { nx, ny, capped } = shading.getFineGrid([a, 0, 0, d, 0, 0], 16);
      assert.ok(nx >= 1 && ny >= 1 && nx <= 8192 && ny <= 8192 && nx * ny <= 2 ** 23, `${a} x ${d}: ${nx} x ${ny}`);
      assert.equal(capped, true);
    }
    assert.equal(shading.getFineGrid([0, 0, 0, 0, 0, 0], 2), null, 'degenerate');
    assert.equal(shading.getFineGrid([NaN, 0, 0, 1, 0, 0], 2), null, 'not a number');
    assert.equal(shading.getFineGrid([Infinity, 0, 0, 1, 0, 0], 2), null, 'infinite');
    let calls = 0;
    shading.fn = () => { calls++; };
    const mesh = new Uint8ClampedArray(16), grid = { nx: 100, ny: 100 };
    const budget = { samples: 15000, time: 1000 };
    assert.equal(shading.getFineSamples(grid, 1, 1, mesh, budget), null, 'the mesh already matches');
    assert.equal(calls, 10000); assert.equal(budget.samples, 5000);
    assert.equal(shading.getFineSamples(grid, 1, 1, mesh, budget), null);
    assert.equal(calls, 10000, 'no work beyond the page budget');
    shading.fn = () => { const end = performance.now() + 1; while (performance.now() < end); };
    const slow = { samples: 2 ** 24, time: 50 }, started = Date.now();
    assert.equal(shading.getFineSamples({ nx: 10, ny: 10000 }, 1, 1, mesh, slow), null, 'slow function falls back to the mesh');
    assert.ok(Date.now() - started < 5000); assert.equal(slow.time, 0);
  });
  test(`${build}: every rule keeps its place, width and color; gradients keep every pixel`, () => {
    const run = mode => {
      const p = spawnSync(process.execPath, [fileURLToPath(new URL('./pdfjs-thin-rule-probe.mjs', import.meta.url)), mode, build], { encoding: 'utf8', timeout: 120000, maxBuffer: 8 * 1024 * 1024 });
      assert.equal(p.status, 0, p.stdout + p.stderr);
      return JSON.parse(p.stdout.trim().split('\n').filter(l => l.startsWith('{')).at(-1));
    };
    const before = run('mesh'), after = run('fixed');
    for (const scale of [1.5, 2]) for (const cut of before.rules[`mask@${scale}`].cuts) assert.equal(cut.bands, 18, 'reported loss');
    for (const [name, { cuts, kinds, darkest }] of Object.entries(after.rules)) {
      assert.match(kinds.join(), /^\d+x\d+$/, `${name}: one shared raster of samples`);
      for (const cut of name === 'stroke' ? [cuts[1]] : cuts) {
        assert.equal(cut.count, name.startsWith('tile') ? 28 : 33);
        assert.equal(cut.bands, cut.count, name);
        assert.ok(cut.shift < 0.25, `${name}: shift ${cut.shift}`);
        // Eén monster is bij schaal 4 ruim een halve pixel hoog (begrensd raster).
        const margin = name === 'mask@4' ? 0.7 : cut.expectedWidth * 0.12;
        near(cut.minWidth, cut.expectedWidth, margin, `${name}: narrowest`);
        near(cut.maxWidth, cut.expectedWidth, margin, `${name}: widest`);
      }
      if (name === 'mask@4') [89.25, 127.5, 183.6].forEach((v, i) => near(darkest[i], v, 2, 'rule color'));
    }
    near(after.slanted.bands, after.slanted.expectedBands, 1, 'slanted rules');
    near(after.slanted.coverage, after.slanted.expectedCoverage, 0.003, 'slanted coverage');
    assert.ok(after.huge.ms < 20000 && after.huge.bytes.every(n => n <= 2 ** 25), JSON.stringify(after.huge));
    const { steps, again, cancelled, cleaned, left } = after.zoom;
    assert.deepEqual(steps.map(s => s.kinds.join()), ['Mesh', '960x960', '960x960', '1920x1920'], 'finer only when needed, older samples released');
    assert.deepEqual(steps.map(s => s.states), [1, 1, 1, 1]);
    for (const step of [steps[1], steps[3], again]) { assert.equal(step.bands, 12); near(step.meanWidth, step.expectedWidth, 0.1, 'zoomed width'); }
    assert.equal(cancelled, 'RenderingCancelledException'); assert.equal(cleaned, true); assert.equal(left, 0);
    assert.equal(Object.keys(after.gradients).length, 28);
    assert.deepEqual(after.gradients, before.gradients);
    for (const value of Object.values(after.gradients)) assert.ok(value.endsWith(' Mesh'), value);
  });
}
