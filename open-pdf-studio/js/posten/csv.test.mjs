import test from 'node:test';
import assert from 'node:assert/strict';
import { listToCsv, planImport } from './csv.js';
import { itemByCode } from './model.js';
import { list } from './posten-test-hulp.mjs';

const base = () => list([
  { id: 'w', code: 'W', description: 'Wall, inner', unit: 'm', quantity: 'length', price: 12.5, components: [{ itemId: 's', formula: 'ceil(length / 0.6) + 1' }] },
  { id: 's', code: 'S', description: '=cmd', unit: 'pcs', price: 2 },
], [{ key: 'pkg', name: 'Package', type: 'text' }]);

test('export and import of the same file changes nothing', () => {
  const l = base();
  const csv = listToCsv(l);
  assert.ok(csv.includes("'=cmd"), 'a spreadsheet must not evaluate a cell');
  const p = planImport(l, csv);
  assert.deepEqual([p.added.length, p.changed.length, p.unchanged, p.skipped.length], [0, 0, 2, 0]);
  assert.equal(itemByCode(p.list, 'S').description, '=cmd');
});

test('a changed price with a decimal comma, a new item and a new column', () => {
  const csv = 'Code;Description;Price;Package;Area factor\r\nS;Stud;2,75;A;1,1\r\nN;New;;;\r\n;no code;1;;\r\nS;again;3;;\r\n';
  const p = planImport(base(), csv, { decimal: ',' });
  assert.equal(p.ok, true);
  assert.deepEqual(p.changed.map((c) => [c.code, c.oldPrice, c.newPrice]), [['S', 2, 2.75]]);
  assert.equal(p.added[0].code, 'N');
  assert.equal(p.added[0].price, null);
  assert.deepEqual(p.newColumns, ['Area factor']);
  assert.deepEqual(p.skipped.map((s) => s.reason), ['no-code', 'duplicate-code']);
  assert.equal(itemByCode(p.list, 'S').fields.area_factor, 1.1);
  // Only the price column in the file changes: the unit stays.
  assert.equal(itemByCode(p.list, 'S').unit, 'pcs');
});

test('a bad price is skipped, not set to zero', () => {
  const p = planImport(base(), 'Code,Price\nS,abc\n');
  assert.equal(itemByCode(p.list, 'S').price, 2);
  assert.equal(p.skipped[0].reason, 'bad-price');
});

test('components in the file: a cycle and an unknown code are refused', () => {
  const p = planImport(base(), 'Code,Components\nS,W: count\n');
  assert.deepEqual(p.skipped.map((s) => s.reason), ['cycle']);
  const q = planImport(base(), 'Code,Components\nS,ZZ: count\n');
  assert.deepEqual(q.skipped.map((s) => s.reason), ['unknown-component']);
});

test('not an item list', () => {
  assert.equal(planImport(base(), 'a,b\n1,2\n').error, 'no-code-column');
  assert.equal(planImport(base(), '').error, 'empty');
});
