// The texts of the item list: Dutch has every key English has, and every key
// the code asks for exists.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';

const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');
const texts = (lang) => JSON.parse(read(`../i18n/locales/${lang}/posten.json`));
const keys = (o, prefix = '') => Object.entries(o)
  .flatMap(([k, v]) => (typeof v === 'string' ? [`${prefix}${k}`] : keys(v, `${prefix}${k}.`)));
const placeholders = (s) => [...s.matchAll(/\{\{(\w+)\}\}/g)].map((m) => m[1]).sort();

test('Dutch has the keys and placeholders of English', () => {
  const en = texts('en'), nl = texts('nl');
  assert.deepEqual(keys(nl).sort(), keys(en).sort());
  const get = (o, k) => k.split('.').reduce((x, p) => x[p], o);
  for (const k of keys(en)) assert.deepEqual(placeholders(get(nl, k)), placeholders(get(en, k)), k);
});

test('every literal key in the code exists', () => {
  const known = new Set(keys(texts('en')));
  const files = ['app.js', 'staat.js', ...readdirSync(new URL('./ui/', import.meta.url)).map((f) => `ui/${f}`)]
    .filter((f) => /\.jsx?$/.test(f));
  for (const file of files) {
    for (const m of read(`./${file}`).matchAll(/\b(?:t|tp|translate)\('([A-Za-z][\w.-]*)'/g)) {
      assert.ok(known.has(m[1]), `${file}: ${m[1]}`);
    }
  }
});

test('every problem code of the logic has a text', () => {
  const known = texts('en').problem;
  const code = ['formule.js', 'model.js', 'hoeveelheid.js', 'begroting.js'].map((f) => read(`./${f}`)).join('\n');
  const found = [...code.matchAll(/(?:fout\(|code: )'([a-z-]+)'/g)].map((m) => m[1]);
  for (const c of [...found, 'no-length', 'no-area', 'no-volume']) assert.ok(known[c], c);
});
