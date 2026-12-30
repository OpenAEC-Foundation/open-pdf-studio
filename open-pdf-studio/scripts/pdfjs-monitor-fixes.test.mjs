// #1319/#1347/#1354/#1372/#1702: echte parsers, compilers en pixels; beide bundelroutes.
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync, writeFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { spawnSync } from 'node:child_process';
import { patchPostscriptShared } from './pdfjs-postscript-shared.mjs';
import { patchSpaceWidth } from './pdfjs-space-width.mjs';
import { patchMeshWorker, patchMeshDisplay } from './pdfjs-mesh-colors.mjs';
import { patchFunctionShading } from './pdfjs-function-shading.mjs';
import { patchAxialTransform } from './pdfjs-axial-transform.mjs';
import { patchPdfjsWorker, patchPdfjsDisplay } from './pdfjs-postscript-progress.mjs';
const require = createRequire(import.meta.url);
const temp = mkdtempSync(join(tmpdir(), 'opds-monitor-unit-'));
test.after(() => rmSync(temp, { recursive: true, force: true }));
function close(a, b, delta = 1e-9) { assert.ok(Math.abs(a - b) <= delta, `${a} != ${b}`); }
function pixelsMatch(r, message, delta = 4) {
  for (let i = 0; i < r.pixels.length; i++) {
    assert.equal(r.pixels[i][3], 255, message);
    for (let c = 0; c < 3; c++) close(r.pixels[i][c], r.reference[i][c], delta);
  }
}
for (const build of ['legacy', 'modern']) {
  const prefix = build === 'legacy' ? 'legacy/' : '';
  const worker = readFileSync(require.resolve(`pdfjs-dist/${prefix}build/pdf.worker.mjs`), 'utf8');
  const display = readFileSync(require.resolve(`pdfjs-dist/${prefix}build/pdf.mjs`), 'utf8');
  test(`${build}: complete patches are idempotent and reject partial/dependency drift`, () => {
    for (const [patch, source] of [[patchPostscriptShared, worker], [patchSpaceWidth, worker], [patchFunctionShading, worker], [patchAxialTransform, display], [patchMeshWorker, worker], [patchMeshDisplay, display]]) {
      const fixed = patch(source);
      assert.notEqual(fixed, source); assert.equal(patch(fixed), fixed);
      assert.throws(() => patch(source + source), /no longer matches/);
      assert.throws(() => patch(''), /no longer matches/);
      // A deliberately incomplete application must not be accepted as idempotent.
      assert.throws(() => patch(fixed.replace(/_hoistSharedNodes|_opdsMappedSpaceWidth|getSamplingGrid|const hx|meshRamp/, 'DRIFT')), /no longer matches/);
    }
    for (const [patch, source] of [[patchPdfjsWorker, worker], [patchPdfjsDisplay, display]]) assert.equal(patch(patch(source)), patch(source));
  });
  test(`${build}: real JS and instantiated Wasm compilers agree with interpreter across branch/input order`, async () => {
    const file = join(temp, `${build}.mjs`);
    writeFileSync(file, patchPdfjsWorker(worker) + '\nexport { buildPostScriptJsFunction, buildPostScriptWasmFunction, FunctionBasedShading, Font, ToUnicodeMap, IdentityToUnicodeMap };\n');
    const m = await import(pathToFileURL(file).href);
    const cases = [
      ['{ dup 0.5 mul exch 0.5 gt { 0.2 add } if }', [0, 1], [0, 1], [[0.25], [0.5], [0.75], [1], [0.25]]],
      ['{ dup sin exch 0 gt { 1 add } if }', [-360, 360], [-2, 2], [[90], [-90], [-30], [90]]],
      ['{ exch 2 mul dup dup dup dup 1 gt { pop pop 7 8 } if 5 -1 roll cvi 3 and 5 -1 roll }', [0, 10, 0, 10], Array(5).fill([-100, 100]).flat(), [[3.25, 6.5], [0.25, 6.5]]],
      ['{ exch 2 mul dup dup dup dup 1 gt 1 index 9 lt and not { pop pop 7 8 } if 5 -1 roll cvi 3 and 5 -1 roll }', [0, 10, 0, 10], Array(5).fill([-100, 100]).flat(), [[3.25, 6.5], [0.25, 6.5], [3.25, 6.5]]],
    ];
    for (const [src, domain, range, inputs] of cases) {
      const js = m.buildPostScriptJsFunction(src, domain, range);
      const wasm = m.buildPostScriptWasmFunction(src, domain, range);
      const interpreter = m.buildPostScriptJsFunction(src, domain, range, true);
      assert.equal(typeof wasm, 'function', 'must instantiate Wasm, not silently use JS');
      for (const input of inputs.concat([...inputs].reverse())) {
        const expected = new Float64Array(range.length / 2); interpreter(input, 0, expected, 0);
        for (const fn of [js, wasm]) {
          const actual = new Float64Array(expected.length); fn(input, 0, actual, 0);
          actual.forEach((v, i) => close(v, expected[i]));
        }
      }
    }
    const grid = Object.create(m.FunctionBasedShading.prototype); grid.domain = [0, 1, 0, 1]; grid.matrix = [1, 0, 0, 1, 0, 0];
    assert.deepEqual(grid.getSamplingGrid([1e20, 0, 0, 1e20, 0, 0]), [512, 512], 'existing allocation bound');
    assert.deepEqual(grid.getSamplingGrid([0, 80, -40, 0, 0, 0]), [80, 40], 'rotated axis norms');
    assert.deepEqual(grid.getSamplingGrid([0, 0, 0, 0, 0, 0]), [1, 1], 'degenerate transform bounded');
    for (const code of [0, 6, 32]) {
      const f = Object.create(m.Font.prototype); const map = new Map([[code, ' ']]); f.toUnicode = new m.ToUnicodeMap(map); f.widths = { [code]: 278 }; f.composite = false;
      assert.equal(f._opdsMappedSpaceWidth, code === 32 ? 0 : 278, 'accept mapped code zero; conventional space unchanged');
      assert.equal(f._spaceWidth, 278, 'reverse lookup recovers the actual space width');
    }
    const cid = Object.create(m.Font.prototype);
    cid.toUnicode = new m.ToUnicodeMap(new Map([[6, ' ']]));
    cid.composite = true; cid.cMap = { contains: c => c === 6, lookup: () => 17 }; cid.widths = { 17: 278 };
    assert.equal(cid._opdsMappedSpaceWidth, 278, 'composite font uses the mapped CID width');
    const f = Object.create(m.Font.prototype); f.toUnicode = new m.IdentityToUnicodeMap(0, 255); f.widths = {}; f.composite = false;
    assert.equal(f._opdsMappedSpaceWidth, 0, 'numeric identity map keeps legacy thresholds');
  });
  test(`${build}: baseline reproduces monitor issues; production render/extraction fixes agree with independent reference`, () => {
    const run = mode => {
      const p = spawnSync(process.execPath, [fileURLToPath(new URL('./pdfjs-monitor-probe.mjs', import.meta.url)), mode, build], { encoding: 'utf8', timeout: 120000, maxBuffer: 8 * 1024 * 1024 });
      assert.equal(p.status, 0, p.stdout + p.stderr);
      return JSON.parse(p.stdout.trim().split('\n').filter(l => l.startsWith('{')).at(-1));
    };
    const before = run('original'), after = run('fixed');
    assert.ok(before.shading.direct.pixels[1][0] < before.shading.direct.reference[1][0] * 0.7, '#1319 baseline');
    assert.equal(before.text.tracked[0], 'T R A C K T A C K', '#1347 baseline');
    assert.equal(before.branch.pixels[0][0], 0, '#1354 baseline');
    assert.ok(Math.abs(before.axial.nonuniform.pixels[1][0] - before.axial.nonuniform.reference[1][0]) > 25, '#1372 baseline');
    assert.deepEqual(before.mesh['4nonlinear'].pixels[1], [127, 0, 127, 255], '#1702 RGB interpolation baseline');
    for (const [name, r] of Object.entries(after.mesh)) {
      pixelsMatch(r, name, 3);
      if (name.endsWith('rgb')) assert.deepEqual(r.pixels, before.mesh[name].pixels, name + ' ordinary RGB');
      if (name.endsWith('clip')) {
        for (const i of [0, 4]) assert.deepEqual(r.pixels[i], [255, 255, 255, 255], name + ' clipped');
      }
    }
    for (const [name, r] of Object.entries(after.shading)) pixelsMatch(r, name);
    for (const [name, r] of Object.entries(after.axial)) {
      if (name === 'bbox') [0, 2, 3, 5].forEach(i => assert.deepEqual(r.pixels[i], [255, 255, 255, 255], 'BBox clips outside shading bounds'));
      else pixelsMatch(r, name, 5);
    }
    pixelsMatch(after.branch, 'conditional tint', 2);
    const ids = after.shading.reuse.shadingIds;
    assert.equal(ids.length, 3); assert.notEqual(ids[0], ids[1], 'distinct grid scales'); assert.equal(ids[1], ids[2], 'same grid reuses emitted mesh');
    for (const n of ['tracked', 'plain', 'negativeTc', 'noUnicode']) assert.deepEqual(after.text[n], ['TRACK TACK', 'TRACK TACK'], n);
    assert.deepEqual(after.text.initials, ['T R A C K', 'T R A C K'], 'real spaces retained');
    assert.deepEqual(after.text.largeGap, ['T R A C K', 'T R A C K'], 'intentional large TJ gaps retained');
    for (const n of ['zeroWidth']) assert.deepEqual(after.text[n], before.text[n], `${n}: unqualified width keeps legacy behavior`);
    assert.deepEqual(after.axial.radial.pixels, before.axial.radial.pixels, 'radial similarity control unchanged');
  });
}
