import test from 'node:test';
import assert from 'node:assert/strict';
import { buildEstimate, roundMoney } from './begroting.js';
import { measurements, quantityFor, kindForUnit, unitSystem } from './hoeveelheid.js';
import { list, area, distance, marker } from './posten-test-hulp.mjs';

const near = (a, b, msg) => assert.ok(Math.abs(a - b) < 1e-9, `${msg ?? ''} ${a} != ${b}`);
const line = (est, code) => est.lines.filter((l) => l.code === code);

test('a ft² measurement under an m² item is converted', () => {
  // 100 ft² = 100 x 0.09290304 = 9.290304 m²; x 10.00 = 92.90
  const l = list([{ id: 'f', code: 'F1', unit: 'm²', quantity: 'area', price: 10 }]);
  const est = buildEstimate(l, [area('f', 100, 'ft²')], { documentUnit: 'mm' });
  near(est.lines[0].quantity, 9.290304);
  assert.equal(est.lines[0].amount, 92.9);
  assert.equal(est.total, 92.9);
});

test('an imperial document measures in ft and ft²', () => {
  assert.equal(unitSystem('ft'), 'imperial');
  assert.equal(unitSystem('mm'), 'metric');
  // 9.290304 m² = 100 ft²; sf is how a bill writes ft²
  const l = list([{ id: 'f', code: 'F1', unit: 'sf', quantity: 'area', price: 2 }]);
  const est = buildEstimate(l, [area('f', 9.290304, 'm²')], { documentUnit: 'ft' });
  near(est.lines[0].quantity, 100);
  assert.equal(est.total, 200);
});

test('volume from the depth; without a depth the cell is empty with a reason', () => {
  const l = list([{ id: 'c', code: 'C25', unit: 'm³', quantity: 'volume', price: 120 }]);
  // 12 m² x 0.25 m = 3 m³; 12 000 000 mm² x 250 mm = 3 m³; 6 x 120 = 720
  const ok = buildEstimate(l, [area('c', 12, 'm²', { measureDepth: 0.25 }), area('c', 12e6, 'mm²', { measureDepth: 250 })]);
  near(ok.lines[0].quantity, 6);
  assert.equal(ok.total, 720);
  const bad = buildEstimate(l, [area('c', 12, 'm²', { measureDepth: 0.25 }), area('c', 8, 'm²')]);
  assert.equal(bad.lines[0].quantity, null, 'no half total');
  assert.equal(bad.lines[0].amount, null);
  assert.equal(bad.lines[0].errors[0].code, 'no-volume');
  assert.equal(bad.incomplete, true);
  assert.equal(bad.total, 0);
});

test('a unit of another kind never gets a number', () => {
  const l = list([{ id: 'x', code: 'X', unit: 'm³', quantity: 'area', price: 1 }]);
  const est = buildEstimate(l, [area('x', 5)]);
  assert.equal(est.lines[0].quantity, null);
  assert.equal(est.lines[0].errors[0].code, 'unit-mismatch');
  assert.equal(kindForUnit('ml'), 'length');
  assert.equal(kindForUnit('m2'), 'area');
  assert.equal(kindForUnit('pza'), 'count');
});

test('a price of one markup gives its own line within the item', () => {
  // 3 doors at 100.00 and 1 at 150.00: 300.00 + 150.00 = 450.00
  const l = list([{ id: 'd', code: 'D1', unit: 'pcs', price: 100 }]);
  const est = buildEstimate(l, [marker('d'), marker('d'), marker('d', { itemOverrides: { price: 150 } }), marker('d')]);
  assert.deepEqual(line(est, 'D1').map((x) => [x.quantity, x.price, x.amount, x.override]),
    [[3, 100, 300, false], [1, 150, 150, true]]);
  assert.equal(est.total, 450);
});

test('amounts are rounded per line and the total adds what is shown', () => {
  assert.equal(roundMoney(1.005), 1.01);
  const l = list([{ id: 'a', code: 'A', price: 0.1 }, { id: 'b', code: 'B', price: 0.2 }]);
  assert.equal(buildEstimate(l, [marker('a'), marker('b')]).total, 0.3);
  // 1000 items of one marker at 1.005 each: 1000 x 1.01 = 1010.00 (not 1005.00)
  const many = list(Array.from({ length: 1000 }, (_, i) => ({ id: `i${i}`, code: `P${i}`, price: 1.005 })));
  const est = buildEstimate(many, many.items.map((i) => marker(i.id)));
  assert.equal(est.total, 1010);
  assert.equal(est.lines.reduce((s, x) => s + Math.round(x.amount * 100), 0), 101000);
});

test('the amounts of the markups add up to the amount of their line', () => {
  // 3 x 1.333 m x 1.00 = 3.999 -> 4.00
  const l = list([{ id: 'p', code: 'P', unit: 'm', quantity: 'length', price: 1 }]);
  const est = buildEstimate(l, [distance('p', 1.333), distance('p', 1.333), distance('p', 1.333)]);
  assert.equal(est.total, 4);
  assert.equal([...est.perElement.values()].reduce((s, e) => s + Math.round(e.amount * 100), 0), 400);
});

test('a wall assembly yields boards and studs per measurement', () => {
  const l = list([
    { id: 'w', code: 'WALL', unit: 'm', quantity: 'length', components: [
      { itemId: 'b', formula: 'area * 2' }, { itemId: 's', formula: 'ceil(length / 0.6) + 1' }] },
    { id: 'b', code: 'BOARD', unit: 'm²', quantity: 'area', price: 3.25 },
    { id: 's', code: 'STUD', unit: 'pcs', price: 2.1 },
  ]);
  // Wall 4.2 m, 2.6 m high: area = 10.92 m², boards 2 x 10.92 = 21.84 m² x 3.25 = 70.98
  // studs ceil(4.2 / 0.6) + 1 = 8 x 2.10 = 16.80; a second wall 1.8 m x 2.6:
  // boards 2 x 4.68 = 9.36, studs 3 + 1 = 4.
  const est = buildEstimate(l, [distance('w', 4.2, 'm', { measureDepth: 2.6 }), distance('w', 1.8, 'm', { measureDepth: 2.6 })]);
  near(line(est, 'WALL')[0].quantity, 6);
  assert.equal(line(est, 'WALL')[0].amount, null, 'no price, no amount');
  near(line(est, 'BOARD')[0].quantity, 31.2);
  assert.equal(line(est, 'BOARD')[0].amount, 101.4); // 31.2 x 3.25
  near(line(est, 'STUD')[0].quantity, 12);
  assert.equal(line(est, 'STUD')[0].amount, 25.2);
  assert.equal(est.total, 126.6);
});

test('a component without a height, a cycle and a division by zero are reported', () => {
  const l = list([
    { id: 'w', code: 'W', unit: 'm', quantity: 'length', components: [{ itemId: 'b', formula: 'area' }] },
    { id: 'b', code: 'B', price: 1 },
    { id: 'z', code: 'Z', quantity: 'formula', formula: '1 / (count - 1)', price: 1 },
    { id: 'p', code: 'P', components: [{ itemId: 'q', formula: '1' }] },
    { id: 'q', code: 'Q', components: [{ itemId: 'p', formula: '1' }] },
  ]);
  const est = buildEstimate(l, [distance('w', 3), marker('z'), marker('p')]);
  assert.equal(line(est, 'B')[0].errors[0].code, 'no-area');
  assert.equal(line(est, 'B')[0].amount, null);
  assert.equal(line(est, 'Z')[0].errors[0].code, 'division-by-zero');
  assert.ok(est.lines.some((x) => x.errors.some((e) => e.code === 'cycle')));
});

test('markups without an item are counted, drawings are not', () => {
  const l = list([{ id: 'a', code: 'A', price: 1 }]);
  const est = buildEstimate(l, [marker('a'), marker(null), area('gone', 2), { id: 'x', type: 'box', page: 1 }]);
  assert.equal(est.noItem.count, 2);
});

test('a count group gives its item to markers without one', () => {
  const l = list([{ id: 'a', code: 'A', price: 5 }]);
  const est = buildEstimate(l, [marker(undefined, { categoryId: 'g' })], { groups: { g: 'a' } });
  assert.equal(est.total, 5);
});

test('own columns: values, formula column and overrides', () => {
  const l = list([{ id: 'a', code: 'A', price: 10, fields: { pkg: 'Base', waste: 1.1 } }], [
    { key: 'pkg', name: 'Package', type: 'text' },
    { key: 'waste', name: 'Waste', type: 'number' },
    { key: 'gross', name: 'Gross', type: 'formula', formula: 'quantity * price * waste' },
  ]);
  const est = buildEstimate(l, [marker('a'), marker('a'), marker('a', { itemOverrides: { fields: { pkg: 'Alt' } } })]);
  // 2 x 10 x 1.1 = 22 and 1 x 10 x 1.1 = 11
  assert.deepEqual(est.lines.map((x) => [x.fields.pkg, x.fields.gross]), [['Base', 22], ['Alt', 11]]);
});

test('measurements of a markup', () => {
  const m = measurements(distance('x', 4200, 'mm', { measureDepth: 2600 }), 'metric');
  near(m.length, 4.2);
  near(m.area, 10.92);
  assert.equal(m.volume, null);
  const l = list([{ id: 'x', code: 'x', unit: 'mm', quantity: 'length' }]);
  near(quantityFor(l, l.items[0], m).value, 4200);
});

test('an item without price has an empty formula cell and no complaint', () => {
  const l = list([{ id: 'w', code: 'W' }], [{ key: 'gross', name: 'Gross', type: 'formula', formula: 'quantity * price' }]);
  const est = buildEstimate(l, [marker('w')]);
  assert.equal(est.lines[0].fields.gross, null);
  assert.deepEqual(est.lines[0].errors, []);
});
