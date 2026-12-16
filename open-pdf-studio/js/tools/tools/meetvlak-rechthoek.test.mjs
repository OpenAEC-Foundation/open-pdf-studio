// Meetvlak als rechthoek in twee klikken (#1374): hoekpunten en getypte maten.
import assert from 'node:assert/strict';
import test from 'node:test';
import { rechthoekPunten, rechthoekEindUitTekst } from './meetvlak-rechthoek.js';

const A = { x: 100, y: 200 };

test('twee tegenoverliggende hoeken geven vier hoekpunten rond de rechthoek', () => {
  const p = rechthoekPunten(A, { x: 640, y: 560 });
  assert.deepEqual(p, [{ x: 100, y: 200 }, { x: 640, y: 200 }, { x: 640, y: 560 }, { x: 100, y: 560 }]);
});

test('ook van rechtsonder naar linksboven: nog steeds een gesloten rechthoek', () => {
  const p = rechthoekPunten({ x: 640, y: 560 }, A);
  assert.equal(p.length, 4);
  assert.deepEqual(p.map((q) => q.x).sort((a, b) => a - b), [100, 100, 640, 640]);
  assert.deepEqual(p.map((q) => q.y).sort((a, b) => a - b), [200, 200, 560, 560]);
});

test('een rechthoek zonder breedte of zonder diepte maakt niets', () => {
  assert.equal(rechthoekPunten(A, { x: 100, y: 500 }), null);
  assert.equal(rechthoekPunten(A, { x: 400, y: 200 }), null);
  assert.equal(rechthoekPunten(A, A), null);
  assert.equal(rechthoekPunten(A, null), null);
  assert.equal(rechthoekPunten(A, { x: NaN, y: 3 }), null);
});

const eind = (buffer, cursor, extra = {}) =>
  rechthoekEindUitTekst({ buffer, eenheid: 'mm', start: A, cursor, ppu: 0.5, ...extra });

test('5400,3600 is breedte en diepte in meeteenheden, in het kwadrant van de cursor', () => {
  assert.deepEqual(eind('5400,3600', { x: 300, y: 300 }), { x: 100 + 2700, y: 200 + 1800 });
  assert.deepEqual(eind('5400,3600', { x: 0, y: 300 }), { x: 100 - 2700, y: 200 + 1800 });
  assert.deepEqual(eind('5400,3600', { x: 300, y: 0 }), { x: 100 + 2700, y: 200 - 1800 });
});

test('een min keert de richting van die maat om', () => {
  assert.deepEqual(eind('-5400,3600', { x: 300, y: 300 }), { x: 100 - 2700, y: 200 + 1800 });
  assert.deepEqual(eind('5400,-3600', { x: 300, y: 300 }), { x: 100 + 2700, y: 200 - 1800 });
});

test('een enkel getal is een vierkant; zonder diepte (5400,) volgt de diepte de cursor', () => {
  assert.deepEqual(eind('1000', { x: 300, y: 300 }), { x: 100 + 500, y: 200 + 500 });
  assert.deepEqual(eind('5400,', { x: 300, y: 340 }), { x: 100 + 2700, y: 340 });
});

test('polair, absoluut, leeg en nul zijn geen maten', () => {
  for (const b of ['100<45', '=400,300', '', 'abc', '0', '0,5', '5,0']) assert.equal(eind(b, { x: 300, y: 300 }), null, b);
});

test('gedraaide weergave: breedte is horizontaal op het SCHERM, dus langs de paginaverticaal', () => {
  // Weergave 90 graden: scherm-u = pagina-y, scherm-v = -pagina-x (voorbeeld).
  const naarWeergave = (dx, dy) => ({ x: dy, y: -dx });
  const naarPagina = (du, dv) => ({ x: -dv, y: du });
  // Cursor rechtsonder op het scherm: pagina-dx = -30, pagina-dy = +40.
  const cursor = { x: A.x - 30, y: A.y + 40 };
  const p = eind('5400,3600', cursor, { naarWeergave, naarPagina });
  // Schermbreedte 2700 langs scherm-u (= pagina +y), schermdiepte 1800 langs scherm-v (= pagina -x).
  assert.deepEqual(p, { x: A.x - 1800, y: A.y + 2700 });
  const q = rechthoekPunten(A, p);
  assert.ok(q, 'nog steeds een rechthoek met zijden evenwijdig aan de assen');
});
