// Lettergrootte in het lint (#1370): de keuzes en de hoogte op papier.

import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync, readdirSync } from 'node:fs';

import { LETTERGROOTTES, lettergrootteInMm } from './lettergrootte.js';

test('de keuzes lopen op en bevatten de standaardgroottes van tekstvak en callout', () => {
  for (let i = 1; i < LETTERGROOTTES.length; i++) assert.ok(LETTERGROOTTES[i] > LETTERGROOTTES[i - 1]);
  for (const pt of [8, 14]) assert.ok(LETTERGROOTTES.includes(pt), String(pt));
  assert.ok(Object.isFrozen(LETTERGROOTTES));
});

test('punten naar mm op papier, op één decimaal', () => {
  assert.equal(lettergrootteInMm(72), 25.4);
  assert.equal(lettergrootteInMm(8), 2.8);
  assert.equal(lettergrootteInMm(14), 4.9);
  assert.equal(lettergrootteInMm('10'), 3.5);
  for (const fout of [0, -1, 'x', null, '', undefined, NaN]) assert.equal(lettergrootteInMm(fout), null, String(fout));
});

test('de nieuwe teksten van het lint staan in elke taal', () => {
  const map = new URL('../../../i18n/locales/', import.meta.url);
  for (const taal of readdirSync(map)) {
    const r = JSON.parse(readFileSync(new URL(`${taal}/ribbon.json`, map), 'utf8'));
    for (const k of ['noFill', 'noBorder', 'fontSizeLabel', 'fontSizeHint']) {
      assert.ok(typeof r.format?.[k] === 'string' && r.format[k].trim(), `${taal} format.${k}`);
    }
    assert.match(r.format.fontSizeHint, /\{\{mm\}\}/, `${taal}: the hint shows the size in mm`);
    for (const k of ['fontSize', 'fontSizeHint']) {
      assert.ok(typeof r.comment?.[k] === 'string' && r.comment[k].trim(), `${taal} comment.${k}`);
    }
  }
});
