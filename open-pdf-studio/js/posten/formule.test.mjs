import test from 'node:test';
import assert from 'node:assert/strict';
import { calculate, compile, namesOf, roundHalfUp, naarOpslag, naarInvoer, MAX_FORMULA_LENGTH } from './formule.js';

const value = (f, vars) => {
  const r = calculate(f, vars);
  assert.equal(r.ok, true, `${f}: ${r.error?.code}`);
  return r.value;
};
const code = (f, vars) => calculate(f, vars).error?.code;

test('arithmetic, precedence and functions', () => {
  assert.equal(value('1 + 2 * 3'), 7);
  assert.equal(value('(1 + 2) * 3'), 9);
  assert.equal(value('-2 * -3'), 6);
  assert.equal(value('10 / 4'), 2.5);
  assert.equal(value('min(3, 1, 2) + max(3, 1) + abs(-4)'), 8);
  assert.equal(value('if(area > 10, area * 2, 0)', { area: 12 }), 24);
  assert.equal(value('if(area >= 13, 1, 2)', { area: 12 }), 2);
  assert.equal(value('2 <> 3'), 1);
  assert.equal(value('AREA * 2', { area: 3 }), 6);
});

test('rounding looks at the decimal value a person means', () => {
  // 4.2 / 0.6 = 7.000000000000001 in binary floating point: still 7 studs + 1.
  assert.equal(value('ceil(length / 0.6) + 1', { length: 4.2 }), 8);
  assert.equal(value('floor(0.7 * 10)'), 7);
  assert.equal(value('round(1.005, 2)'), 1.01);
  assert.equal(value('round(-2.5)'), -3);
  assert.equal(roundHalfUp(2.675, 2), 2.68);
});

test('every failure has its own code', () => {
  assert.equal(code('1 / 0'), 'division-by-zero');
  assert.equal(code('area / (count - 1)', { area: 3, count: 1 }), 'division-by-zero');
  assert.equal(code('volume * 2', { volume: null }), 'missing-value');
  assert.equal(code('nope + 1', {}), 'unknown-name');
  assert.equal(code('sqrt(4)'), 'unknown-function');
  assert.equal(code('round()'), 'bad-arguments');
  assert.equal(code('1 +'), 'syntax');
  assert.equal(code('1 2'), 'syntax');
  assert.equal(code(''), 'empty');
  assert.equal(code('1e400'), 'syntax');
});

test('a hostile formula string does nothing but fail', () => {
  for (const f of ['constructor', '__proto__', 'toString', 'alert(1)', 'this.x', 'globalThis', '`x`', 'a=>a', '"x"',
    'constructor("return 1")()', 'process.exit(1)', '[1]', '{}', '1;2']) {
    const r = calculate(f, {});
    assert.equal(r.ok, false, f);
  }
  assert.equal(code('1+'.repeat(MAX_FORMULA_LENGTH) + '1'), 'too-long');
  assert.equal(code('('.repeat(200) + '1' + ')'.repeat(200)), 'too-deep');
  assert.equal(code('-'.repeat(200) + '1'), 'too-deep');
  assert.equal(code('1' + '+1'.repeat(150)), 'too-many-terms');
});

test('names of a formula', () => {
  assert.deepEqual([...namesOf(compile('if(area > 1, price, waste) * round(count)').ast)].sort(),
    ['area', 'count', 'price', 'waste']);
});

test('decimal comma in the input, a point in storage', () => {
  assert.equal(naarOpslag('area * 1,1', ','), 'area * 1.1');
  assert.equal(naarOpslag('round(area * 1,05; 2)', ','), 'round(area * 1.05, 2)');
  assert.equal(naarOpslag('max(area, 2)', ','), 'max(area, 2)');
  assert.equal(naarOpslag('max(1,2)', '.'), 'max(1,2)');
  assert.equal(naarInvoer('round(area * 1.05, 2)', ','), 'round(area * 1,05; 2)');
  assert.equal(naarInvoer('round(area * 1.05, 2)', '.'), 'round(area * 1.05, 2)');
});
