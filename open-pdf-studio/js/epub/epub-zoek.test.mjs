import assert from 'node:assert/strict';
import test from 'node:test';
import { zoekPatroon, vindTreffers, zoekInBoek } from './epub-zoek.js';

test('te korte vragen zoeken niet', () => {
  assert.equal(zoekPatroon(''), null);
  assert.equal(zoekPatroon(' a '), null);
  assert.deepEqual(vindTreffers('abc', 'a'), []);
});

test('hoofdletterongevoelig, witruimte flexibel, speciale tekens letterlijk', () => {
  assert.equal(vindTreffers('De Zee, de zee.', 'zee').length, 2);
  assert.equal(vindTreffers('twee\n  woorden', 'twee woorden').length, 1);
  assert.equal(vindTreffers('a.b axb', 'a.b').length, 1);
  assert.equal(vindTreffers('(x) [y]', '(x)').length, 1);
});

test('zoekInBoek: treffers per hoofdstuk met volgnummer en context', () => {
  const teksten = ['Eerste zee en tweede zee.', 'geen', 'De ZEE is groot.'];
  const r = zoekInBoek(teksten, 'zee', { context: 6 });
  assert.deepEqual(r.map((x) => [x.spine, x.nummer]), [[0, 0], [0, 1], [2, 0]]);
  assert.equal(r[2].treffer, 'ZEE');
  assert.equal(r[2].voor, 'De ');
  assert.equal(r[0].na, ' en tw');
});

test('zoekInBoek stopt bij het maximum', () => {
  assert.equal(zoekInBoek(['aa aa aa aa'], 'aa', { max: 2 }).length, 2);
});
