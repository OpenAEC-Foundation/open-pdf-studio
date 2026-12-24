import test from 'node:test';
import assert from 'node:assert/strict';
import { getoondeKolommen, kolomBreedte, renderBreedteVoorLijst, indelingBijMaat, maatNaWiel, MIN_KOLOM } from './miniatuur-maat.js';
test('chosen columns are an upper limit that survives narrowing and widening', () => {
  assert.equal(getoondeKolommen(620, 2), 2);
  assert.equal(getoondeKolommen(100, 2), 1);
  assert.equal(getoondeKolommen(780, 2), 2);
  assert.equal(getoondeKolommen(620, 0), 9);
  assert.equal(getoondeKolommen(780, 0), 11);
  for (const width of [64, 100, 620, 780]) {
    for (const choice of [0, 1, 2, 4, 999]) assert.ok(kolomBreedte(width, undefined, undefined, choice) >= MIN_KOLOM);
  }
});
test('larger thumbnails request a larger bitmap, within the existing memory cap', () => {
  assert.equal(kolomBreedte(620, undefined, undefined, 2), 308);
  assert.equal(renderBreedteVoorLijst(620, 1), 280);
  assert.equal(renderBreedteVoorLijst(620, 1, 2), 320);
  assert.equal(renderBreedteVoorLijst(620, 2, 1), 600);
  for (const invalid of [-1, NaN, Infinity, 1.5, '2']) assert.equal(getoondeKolommen(620, invalid), 9);
});
let serial = 0;
const fresh = () => import(`./miniatuur-kolommen.js?test=${++serial}`);
test('choice survives reload; auto removes storage; subscriptions can be removed', async () => {
  const values = new Map();
  globalThis.localStorage = { getItem: k => values.get(k) ?? null, setItem: (k,v) => values.set(k,v), removeItem: k => values.delete(k) };
  try {
    const m = await fresh(); assert.equal(m.gekozenKolommen(), 0);
    const seen = []; const stop = m.bijKolomWijziging(n => seen.push(n));
    m.zetGekozenKolommen(2); m.zetGekozenKolommen(2);
    assert.deepEqual(seen, [2]); assert.equal((await fresh()).gekozenKolommen(), 2);
    stop(); m.zetGekozenKolommen(0); assert.deepEqual(seen, [2]);
    assert.equal(values.size, 0); assert.equal((await fresh()).gekozenKolommen(), 0);
  } finally { delete globalThis.localStorage; }
});
test('unavailable storage and malformed preferences do not break the slider', async () => {
  globalThis.localStorage = { getItem: () => 'garbage', setItem() { throw Error('blocked'); }, removeItem() { throw Error('blocked'); } };
  try {
    const m = await fresh(); assert.equal(m.gekozenKolommen(), 0);
    m.zetGekozenKolommen(3); assert.equal(m.gekozenKolommen(), 3);
    m.zetGekozenKolommen(-2); assert.equal(m.gekozenKolommen(), 0);
  } finally { delete globalThis.localStorage; }
});

// ── A size chosen with Ctrl + wheel (#1590) ──────────────────────────────

test('the columns follow from the size and the width of the list', () => {
  assert.deepEqual(indelingBijMaat(180, 88), { breedte: 88, kolommen: 2 });
  assert.deepEqual(indelingBijMaat(180, 97), { breedte: 97, kolommen: 1 });
  assert.deepEqual(indelingBijMaat(400, 97), { breedte: 97, kolommen: 4 });
  assert.deepEqual(indelingBijMaat(180, 900), { breedte: 180, kolommen: 1 }, 'never wider than the list');
  assert.equal(indelingBijMaat(180, 0), null);
  assert.equal(renderBreedteVoorLijst(620, 1, 0, 400), 400);
});
test('the wheel changes the size in small steps within the limits', () => {
  let b = 88;
  for (let i = 0; i < 3; i++) b = maatNaWiel(b, -100, 0, 400);
  assert.ok(Math.abs(b - 88 * 1.331) < 0.01, 'three notches up');
  assert.ok(Math.abs(maatNaWiel(b, 300, 0, 400) - 88) < 0.01, 'and back');
  assert.ok(maatNaWiel(88, -3, 1, 400) > 96, 'a mouse that counts in lines');
  assert.ok(maatNaWiel(88, -5, 0, 400) < 89, 'a trackpad');
  assert.equal(maatNaWiel(390, -300, 0, 400), 400);
  assert.equal(maatNaWiel(66, 300, 0, 400), MIN_KOLOM);
});
test('the size is remembered; choosing columns ends it', async () => {
  const values = new Map();
  globalThis.localStorage = { getItem: k => values.get(k) ?? null, setItem: (k,v) => values.set(k,v), removeItem: k => values.delete(k) };
  try {
    const m = await fresh(); let meldingen = 0; m.bijKolomWijziging(() => { meldingen++; });
    m.zetGekozenMaat(120.04); assert.equal(m.gekozenMaat(), 120);
    assert.equal((await fresh()).gekozenMaat(), 120);
    m.zetGekozenKolommen(0); assert.equal(m.gekozenMaat(), 0, 'also when the column choice itself stays');
    assert.equal(meldingen, 2); assert.equal(values.size, 0);
    m.zetGekozenMaat(NaN); assert.equal(m.gekozenMaat(), 0);
  } finally { delete globalThis.localStorage; }
});
