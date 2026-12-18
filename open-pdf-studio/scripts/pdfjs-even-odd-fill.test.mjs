import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { patchEvenOddFill } from './pdfjs-even-odd-fill.mjs';
import { patchPdfjsDisplay, pdfjsPostscriptProgress } from './pdfjs-postscript-progress.mjs';
const require = createRequire(import.meta.url);
for (const build of ['legacy/', '']) {
  const id = require.resolve(`pdfjs-dist/${build}build/pdf.mjs`);
  const source = readFileSync(id, 'utf8');
  test(`${build || 'modern'}: exact patch, complete-chain idempotence and dependency drift rejection`, () => {
    const fixed = patchEvenOddFill(source);
    assert.notEqual(fixed, source);
    assert.equal(patchEvenOddFill(fixed), fixed);
    assert.equal(patchPdfjsDisplay(patchPdfjsDisplay(source)), patchPdfjsDisplay(source));
    assert.equal(pdfjsPostscriptProgress().transform(source, id).code, patchPdfjsDisplay(source));
    assert.throws(() => patchEvenOddFill(source + source), /no longer matches/);
    assert.throws(() => patchEvenOddFill(source.replace('if (this.pendingEOFill)', 'if (other)')), /no longer matches/);
    assert.throws(() => patchEvenOddFill(fixed.replace('const evenOdd', 'const drifted')), /no longer matches/);
    assert.throws(() => patchEvenOddFill(fixed + source), /no longer matches/);
  });
  test(`${build || 'modern'}: real fill method consumes hidden/clipped rules and retains pattern/stroke paths`, () => {
    // Execute the actual patched method with observed canvas calls. Private
    // knockout helpers are replaced by no-ops; browser tests qualify rendering.
    const fixed = patchPdfjsDisplay(source);
    const start = fixed.indexOf('  fill(opIdx, path, consumePath = true) {');
    const end = fixed.indexOf('\n  eoFill(', start);
    const method = fixed.slice(start, end).replaceAll('this.#beginKnockoutElement', 'this.begin').replaceAll('this.#endKnockoutElement', 'this.end');
    const fill = Function('Dependencies', 'return ({' + method + '}).fill')({ fill: 1 });
    for (const visible of [false, true]) for (const clipped of [false, true]) for (const consume of [false, true]) {
      const calls = [];
      const obj = { ctx: { fill: (...args) => calls.push(args) }, current: { fillAlpha: 1, fillColor: 'black', patternFill: false, getClippedPathBoundingBox: () => clipped ? null : [0,0,10,10] }, contentVisible: visible, pendingEOFill: true, begin() {}, end() {}, consumePath() {} };
      fill.call(obj, 1, 'first', consume);
      assert.equal(obj.pendingEOFill, false);
      obj.contentVisible = true; obj.current.getClippedPathBoundingBox = () => [0,0,10,10];
      fill.call(obj, 2, 'next');
      assert.deepEqual(calls, visible && !clipped ? [['first', 'evenodd'], ['next']] : [['next']]);
    }
    const rules = [];
    const obj = { ctx: {}, current: { fillAlpha: 1, patternFill: true, tilingPatternDims: [10,10,0,0], getClippedPathBoundingBox: () => [0,0,10,10], fillColor: { canSkipPatternCanvas: () => [0,0], drawPattern: (_owner,_path,rule) => rules.push(rule) } }, contentVisible: true, pendingEOFill: true, begin() {}, end() {}, consumePath() {} };
    fill.call(obj, 1, 'pattern');
    assert.deepEqual(rules,[true]); assert.equal(obj.pendingEOFill,false); assert.equal(obj.current.tilingPatternDims,null);
  });
}
