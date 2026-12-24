// De snelle schuifbalk van de doorlopende weergave (#1499).
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  MIN_GREEP, greepMaat, hoofdstukVan, inhoudsopgave, merkBij, sleepFactor, sleepStap, spoorMerken,
} from './schuifbalk-rekenen.js';

test('de greep is evenredig met het document, maar altijd te pakken', () => {
  assert.deepEqual(greepMaat({ spoor: 600, zichtbaar: 600, totaal: 2400, scrollTop: 900 }), { hoogte: 150, top: 225 });
  const lang = greepMaat({ spoor: 600, zichtbaar: 600, totaal: 600000, scrollTop: 599400 });
  assert.deepEqual(lang, { hoogte: MIN_GREEP, top: 600 - MIN_GREEP });
  assert.equal(greepMaat({ spoor: 600, zichtbaar: 600, totaal: 500, scrollTop: 0 }).hoogte, 0);
});

test('langzaam slepen verschuift fijn, snel slepen ver', () => {
  assert.ok(sleepFactor(0) < 0.5);
  assert.ok(sleepFactor(2) > 1);
  const stap = (dt) => sleepStap({ scrollTop: 0, dy: 10, dt, spoor: 600, greep: 50, bereik: 55000 });
  assert.ok(stap(10) > 4 * stap(500));
});

test('aan de rand van het spoor staat het document aan zijn eind', () => {
  const o = { scrollTop: 100, dy: 1, dt: 10, spoor: 600, greep: 50, bereik: 5000 };
  assert.equal(sleepStap({ ...o, aanRand: 1 }), 5000);
  assert.equal(sleepStap({ ...o, aanRand: -1 }), 0);
  assert.equal(sleepStap({ ...o, scrollTop: 4999, dy: 200 }), 5000);
});

const bladwijzers = [
  { id: 'b', title: 'Twee', page: 5, parentId: null, sortOrder: 1 },
  { id: 'a', title: 'Een', page: 1, parentId: null, sortOrder: 0 },
  { id: 'a1', title: 'Een-een', page: 3, parentId: 'a', sortOrder: 0 },
];

test('de inhoudsopgave volgt de boom', () => {
  assert.deepEqual(inhoudsopgave(bladwijzers).map((b) => [b.id, b.niveau]), [['a', 0], ['a1', 1], ['b', 0]]);
  assert.deepEqual(inhoudsopgave(null), []);
  // Een kring van ouders laat de lijst niet vastlopen.
  assert.deepEqual(inhoudsopgave([{ id: 'x', parentId: 'y' }, { id: 'y', parentId: 'x' }]), []);
});

test('streepjes staan waar de greep staat als die pagina in beeld is', () => {
  const merken = spoorMerken(inhoudsopgave(bladwijzers), { begin: (p) => (p - 1) * 1000, bereik: 8000, spoor: 500, greep: 100 });
  assert.deepEqual(merken.map((m) => [m.id, m.top]), [['a', 50], ['a1', 150], ['b', 250]]);
  assert.equal(merkBij(merken, 156).id, 'a1');
  assert.equal(merkBij(merken, 200), null);
});

test('het hoofdstuk van een pagina', () => {
  const items = inhoudsopgave(bladwijzers);
  assert.equal(hoofdstukVan(items, 4).id, 'a1');
  assert.equal(hoofdstukVan(items, 9).id, 'b');
  assert.equal(hoofdstukVan([], 9), null);
});
