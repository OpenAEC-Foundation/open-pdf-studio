// The item list (#1401) is an open format: docs/postenlijst-bestandsformaat.md
// describes it. This test keeps that description equal to the code: the same
// keys in the same order, the same limits, and the example reads and is
// written again without a change.

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  LIST_FORMAT, LIST_VERSION, LIST_KEYS, COLUMN_KEYS, ITEM_KEYS, COMPONENT_KEYS, OVERRIDE_KEYS,
  QUANTITY_KINDS, COLUMN_TYPES, MAX_ITEMS, MAX_COLUMNS, MAX_COMPONENTS, MAX_LIST_CHARS,
  parseList, serializeList, emptyList, validateItem, putItem, addColumn,
} from './model.js';
import { HEADERS } from './csv.js';
import { ITEMS_KEY } from '../pdf/saver/posten-catalog.js';

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const DOC = fs.readFileSync(path.join(repo, 'docs', 'postenlijst-bestandsformaat.md'), 'utf8').replace(/\r\n/g, '\n');

function chapter(heading) {
  const begin = DOC.indexOf(`\n## ${heading}\n`);
  assert.ok(begin >= 0, `chapter ${heading}`);
  const end = DOC.indexOf('\n## ', begin + 4);
  return DOC.slice(begin, end < 0 ? undefined : end);
}

/** The first `code` word of every table row. */
const keys = (text) => text.split('\n')
  .map((r) => /^\| `([^`]+)` \|/.exec(r)?.[1]).filter(Boolean);

const example = () => /```json\n([\s\S]*?)\n```/.exec(chapter('Voorbeeld'))[1];

test('format, version, catalog key and limits are described as they are', () => {
  assert.ok(DOC.includes(`\`"${LIST_FORMAT}"\``));
  assert.ok(DOC.includes(`nu \`${LIST_VERSION}\``));
  assert.ok(DOC.includes(`\`/${ITEMS_KEY}\``));
  assert.ok(DOC.includes(`${MAX_LIST_CHARS / 1024 / 1024} MiB`));
  assert.ok(chapter('De lijst').includes(`kolommen, hooguit ${MAX_COLUMNS}`));
  assert.ok(chapter('De lijst').includes(`posten, hooguit ${MAX_ITEMS}`));
  assert.ok(chapter('Een post').includes(`onderdelen, hooguit ${MAX_COMPONENTS}`));
});

test('the described keys are exactly the written keys, in that order', () => {
  assert.deepEqual(keys(chapter('De lijst')), [...LIST_KEYS]);
  assert.deepEqual(keys(chapter('Een eigen kolom')), [...COLUMN_KEYS]);
  assert.deepEqual(keys(chapter('Een post')), [...ITEM_KEYS, ...COMPONENT_KEYS]);
  assert.deepEqual(keys(chapter('Het CSV-bestand')), [...HEADERS]);
  const last = chapter('Een post').split('Een afwijking op een markering')[1];
  assert.deepEqual([...last.matchAll(/`([^`]+)`/g)].map((m) => m[1]), [...OVERRIDE_KEYS]);
  for (const k of [...QUANTITY_KINDS]) assert.ok(chapter('Een post').includes(`\`${k}\``), k);
  for (const k of [...COLUMN_TYPES]) assert.ok(chapter('Een eigen kolom').includes(`\`${k}\``), k);
});

test('what the app makes has exactly those keys', () => {
  let list = addColumn(emptyList(), { name: 'Work package' }).list;
  list = putItem(list, { id: 'b', code: 'B' }).list;
  list = putItem(list, { id: 'a', code: 'A', components: [{ formula: 'count', itemId: 'b' }] }).list;
  const out = JSON.parse(serializeList(list));
  assert.deepEqual(Object.keys(out), [...LIST_KEYS]);
  assert.deepEqual(Object.keys(out.columns[0]), [...COLUMN_KEYS]);
  assert.deepEqual(Object.keys(out.items[1]), [...ITEM_KEYS]);
  assert.deepEqual(Object.keys(out.items[1].components[0]), [...COMPONENT_KEYS]);
});

test('the example reads without an error and is written again unchanged', () => {
  const list = parseList(example());
  assert.ok(list);
  for (const item of list.items) assert.deepEqual(validateItem(list, item), [], item.code);
  assert.equal(serializeList(list), JSON.stringify(JSON.parse(example())));
});

test('unknown keys stay behind the known ones; another format is not read', () => {
  const raw = JSON.parse(example());
  const text = serializeList(parseList(JSON.stringify({ later: 1, ...raw, items: [{ extra: 2, ...raw.items[1] }] })));
  assert.deepEqual(Object.keys(JSON.parse(text)), [...LIST_KEYS, 'later']);
  assert.deepEqual(Object.keys(JSON.parse(text).items[0]), [...ITEM_KEYS, 'extra']);
  assert.equal(parseList(JSON.stringify({ ...raw, format: 'open-pdf-studio/tool-set' })), null);
  assert.equal(parseList(JSON.stringify({ ...raw, format: undefined })), null);
});
