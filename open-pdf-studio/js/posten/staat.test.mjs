// The item list in the schedule: the estimate totals through the schedule
// engine, grouping, filtering and CSV.
import test from 'node:test';
import assert from 'node:assert/strict';
import { buildSchedule } from '../quantities/engine.js';
import { scheduleResultToCsv } from '../quantities/schedule-csv.js';
import { scheduleResultToTable } from '../quantities/schedule-templates.js';
import { readTagUpdates } from '../quantities/takeoff-tags.js';
import { registerScheduleFields, scheduleElements, usesItems, ESTIMATE_CONFIG } from './staat.js';
import { list, area, distance, marker } from './posten-test-hulp.mjs';

const t = (key) => key;
const l = list([
  { id: 'd', code: 'D', description: 'Door', unit: 'pcs', price: 125.5, fields: { pkg: 'Joinery', w: 2 } },
  { id: 'f', code: 'F', description: 'Floor', unit: 'm²', quantity: 'area', price: 40, fields: { pkg: 'Finishes' } },
  { id: 's', code: 'S', description: 'Skirt', unit: 'm', quantity: 'length', price: 7.5, fields: { pkg: 'Joinery' } },
], [{ key: 'pkg', name: 'Package' }, { key: 'w', name: 'Weight', type: 'number', total: true }]);
registerScheduleFields({ t, list: () => l });

const els = () => [marker('d'), marker('d'), area('f', 12), distance('s', 8.4), marker(null)];
const run = (config) => buildSchedule(scheduleElements(els(), config, l, {}, t), config);

test('the estimate has one row per item, a row without item and the total', () => {
  const r = run(ESTIMATE_CONFIG);
  assert.equal(r.count, 4);
  // 2 x 125.50 + 12 x 40 + 8.4 x 7.50 = 251 + 480 + 63 = 794
  assert.equal(Math.round(r.grandTotals.itemAmount * 100), 79400);
  assert.equal(r.columns.find((c) => c.key === 'itemAmount').unit, 'EUR');
  const rows = r.groups[0].rows.map((x) => [x.vals.itemCode, x.vals.itemQuantity, x.vals.itemAmount]);
  assert.deepEqual(rows, [['D', 2, 251], ['F', 12, 480], ['S', 8.4, 63], ['', 1, null]]);
});

test('group by an own column, filter on a price, and the column keys of a placed table', () => {
  const grouped = run({ ...ESTIMATE_CONFIG, fields: ['itemCode', 'itemAmount'], sort: [{ field: 'col_pkg', dir: 'asc', group: true }] });
  assert.deepEqual(grouped.groups.map((g) => [g.key, Math.round((g.subtotals.itemAmount || 0) * 100) / 100]),
    [['(none)', 0], ['Finishes', 480], ['Joinery', 314]]);
  const table = scheduleResultToTable(grouped, 'x');
  assert.deepEqual(table.columnKeys, ['itemCode', 'itemAmount']);
  assert.equal(table.groupField, 'col_pkg');
  const filtered = run({ ...ESTIMATE_CONFIG, filters: [{ field: 'itemPrice', op: '>', value: '30' }] });
  assert.deepEqual(filtered.groups[0].rows.map((x) => x.vals.itemCode), ['D', 'F']);
});

test('item fields on markup rows: amounts add up to the estimate, and the CSV carries the code', () => {
  const config = { categories: ['count', 'area', 'line-based'], fields: ['itemCode', 'itemPrice', 'itemAmount', 'col_w'], itemize: true };
  assert.equal(usesItems(config), true);
  const r = run(config);
  assert.equal(Math.round(r.grandTotals.itemAmount * 100), 79400);
  assert.equal(r.grandTotals.col_w, 4);
  const csv = scheduleResultToCsv(r, { ids: true });
  const read = readTagUpdates(csv, r.columns);
  assert.equal(read.ok, true);
  assert.deepEqual(read.fields.sort(), ['col_w', 'itemCode', 'itemPrice']);
  assert.equal(read.updates.find((u) => u.fields.itemCode === 'F').fields.itemPrice, '40.00');
});

test('a schedule without item fields does not use the list', () => {
  assert.equal(usesItems({ categories: ['area'], fields: ['area'] }), false);
});
