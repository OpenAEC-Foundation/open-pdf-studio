import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { tableRows, checkRows, tableCsv, readTableCsv, tableResult, editBlock, pasteBlock, changed } from './page-name-table.js';

const labels = ['Étage, A', '2', 'Détail "B"', '4'];
const bookmarks = [
  { id: 'b', page: 1, title: 'Child', parentId: 'a', sortOrder: 3, italic: true, destType: 'FitH', destArgs: [45] },
  { id: 'a', page: 1, title: 'Cover', parentId: null, sortOrder: 2, expanded: false, bold: true },
  { id: 'c', page: 3, title: 'Plan', parentId: null, sortOrder: 5, top: 45 },
];
const initial = tableRows(bookmarks, labels, 4);
const result = rows => tableResult(rows, bookmarks, labels, 4);

test('one row per bookmark, including collapsed children, and a row for each remaining page', () => {
  assert.deepEqual(initial.map(r => [r.page, r.title, r.level]), [
    ['1', 'Cover', '1'], ['1', 'Child', '2'], ['2', '', ''], ['3', 'Plan', '1'], ['4', '', ''],
  ]);
  assert.equal(initial[0].label, initial[1].label);
  assert.throws(() => tableRows([{ id: 'a', parentId: 'b' }, { id: 'b', parentId: 'a' }], null, 2));
});

test('unedited CSV preserves identity, order, styles, destinations and non-contiguous sort orders', () => {
  const csv = tableCsv(initial);
  const rows = readTableCsv('\ufeff' + csv + '\r\n', initial);
  assert.deepEqual(rows, initial);
  assert.equal(result(rows).bookmarks, bookmarks);
  assert.equal(result(rows).labels, labels);
  const reversed = [{ ...bookmarks[1], page: 4 }, bookmarks[0]];
  const list = tableRows(reversed, null, 4);
  assert.equal(tableResult(list, reversed, null, 4).bookmarks, reversed);
});

test('spreadsheet quoting and formula guards round-trip even for literal leading apostrophes', () => {
  for (const title of ['A, "B"; C', 'é\n第二', '=1+2', "'=1+2", '+cmd', ' @abc', '-x', '\t42']) {
    const rows = editBlock(initial, 0, 2, [[title]]);
    const csv = tableCsv(rows);
    if (/^\s*[=+@-]/.test(title)) assert.ok(csv.includes('"\'' + title + '"'));
    assert.equal(readTableCsv(csv, initial)[0].title, title);
  }
  const euro = 'Page;Page label;Bookmark;Level;Row ID\r\n1;"A, B";"Été; A";1;r1';
  assert.equal(readTableCsv(euro, initial.slice(0, 1))[0].title, 'Été; A');
});

test('block paste shares labels, preserves empty cells and rows, and never mutates the source', () => {
  const rows = pasteBlock(initial, 1, 1, 'A, B\t"Child ""A"""\t2\r\nB-02\tNew\t2\r\n');
  assert.equal(rows[0].label, 'A, B');
  assert.equal(rows[1].title, 'Child "A"');
  assert.ok(changed(rows[0], initial[0]));
  const next = result(rows);
  assert.equal(next.bookmarks[2].parentId, 'a');
  assert.deepEqual(next.bookmarks[1].destArgs, [45]);
  assert.equal(next.bookmarks[1].italic, true);
  assert.deepEqual(next.labels, ['A, B', 'B-02', 'Détail "B"', '4']);
  assert.equal(initial[1].title, 'Child');
  const blanks = pasteBlock(initial, 2, 1, 'A\n\nC\n');
  assert.deepEqual(result(blanks).labels, ['Étage, A', 'A', '3', 'C']);
  assert.throws(() => pasteBlock(initial, 4, 1, 'a\nb'));
  assert.throws(() => pasteBlock(initial, 0, 3, '1\t2'));
});

test('clearing a title removes a bookmark, new entries can nest, and unrelated destinations survive', () => {
  const cleared = editBlock(initial, 1, 2, [['']]);
  assert.equal(cleared[1].level, '');
  const rows = pasteBlock(cleared, 2, 2, 'Addition\t2');
  const next = result(rows);
  assert.deepEqual(next.bookmarks.map(b => b.title), ['Cover', 'Addition', 'Plan']);
  assert.equal(next.bookmarks[1].parentId, 'a');
  assert.equal(next.bookmarks[2].top, 45);
  assert.equal(next.labels, labels);
  assert.equal(editBlock(initial, 2, 2, [['New']])[2].level, '1');
});

test('invalid destinations, level jumps and conflicting labels block the entire operation', () => {
  for (const [index, column, value] of [[1, 0, '5'], [0, 0, '0'], [0, 0, '1.2'], [0, 3, '2'], [2, 3, '1'], [1, 3, '3']]) {
    const rows = editBlock(initial, index, column, [[value]]);
    assert.ok(checkRows(rows, 4).errors.has(index));
    assert.throws(() => result(rows));
  }
  const mixed = pasteBlock(initial, 0, 1, 'One\nTwo');
  assert.equal(checkRows(mixed, 4).errors.get(1), 'label');
  assert.equal(checkRows(initial.slice(0, -1), 4).missing, 4);
});

test('duplicate IDs, truncation, invalid quoting and bad headers cannot erase a tree', () => {
  const csv = tableCsv(initial);
  for (const broken of [csv.replace('r2', 'r1'), csv.slice(0, -5), csv.replace('Page,', 'Sheet,'),
    csv.split('\r\n').slice(0, -1).join('\r\n'), csv.replace('"Child"', '"Child"x')]) {
    assert.throws(() => readTableCsv(broken, initial));
  }
});

test('the editor and row errors are translated in all locales', () => {
  const root = new URL('../i18n/locales/', import.meta.url);
  for (const lang of readdirSync(root)) {
    const names = JSON.parse(readFileSync(new URL(lang + '/dialogs.json', root), 'utf8')).pageLabels;
    for (const key of ['level', 'table', 'tableError', 'checkRow']) assert.ok(names[key]?.trim(), lang + key);
    assert.ok(names.checkRow.includes('{{row}}'));
  }
});
