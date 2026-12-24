// The size box next to a selected shape: place, unit and decimals (#1614).
import assert from 'node:assert/strict';
import test from 'node:test';
import { maatvakPlek, maatvakTekst, maatvakEenheid, leesMaatvak, leesPlaats, volgendeHoek } from './maatvak.js';
import { stelVoetInchBronIn } from '../core/voet-inch.js';

const venster = { width: 1000, height: 800 };
const vorm = { left: 300, top: 200, width: 200, height: 100 };
const vak = { width: 120, height: 60 };

test('the box stands at the chosen corner, plus how far it was dragged', () => {
  const op = (hoek, dx = 0, dy = 0) => maatvakPlek(vorm, vak, { hoek, dx, dy }, venster);
  assert.deepEqual(op('tr'), { x: 510, y: 200 });
  assert.deepEqual(op('br'), { x: 510, y: 240 });
  assert.deepEqual(op('bl'), { x: 170, y: 240 });
  assert.deepEqual(op('tl'), { x: 170, y: 200 });
  assert.deepEqual(op('tr', 40, -90), { x: 550, y: 110 });
  assert.deepEqual(op('tr', 5000, -5000), { x: 872, y: 8 }, 'always inside the window');
  assert.equal(['tr', 'br', 'bl', 'tl'].map(volgendeHoek).join(), 'br,bl,tl,tr');
  assert.deepEqual(leesPlaats(null), { hoek: 'tr', dx: 0, dy: 0 });
  assert.deepEqual(leesPlaats({ hoek: 'x', dx: 'a', dy: 3 }), { hoek: 'tr', dx: 0, dy: 3 });
});

test('5.4 x 3.6 m reads 5400 x 3600 in mm with precision 0', () => {
  const o = { decimalen: 0, taal: 'en' };
  assert.equal(maatvakTekst(5.4, 'm', 'mm', o), '5400');
  assert.equal(maatvakTekst(3.6000004, 'm', 'mm', o), '3600');
});

test('without a choice the number reads like a dimension line in the scale unit', () => {
  assert.equal(maatvakTekst(5.4000123, 'm', 'm', { taal: 'en' }), '5.40');
  assert.equal(maatvakTekst(5.4000123, 'm', 'm', { taal: 'nl' }), '5,40');
  assert.equal(maatvakTekst(5400.0123, 'mm', 'mm', { taal: 'nl' }), '5400');
  assert.equal(maatvakTekst(5403, 'mm', 'mm', { afronding: '5' }), '5405');
  assert.equal(maatvakTekst(5.403, 'm', 'm', { afronding: '5', taal: 'en' }), '5.405');
  assert.equal(maatvakTekst(NaN, 'm', 'm'), '');
});

test('feet and inches follow the preference; a typed size goes back to the scale unit', () => {
  stelVoetInchBronIn(() => ({ formaat: 'feetInch', precisie: 8 }));
  try { assert.equal(maatvakTekst(12.53125, 'ft', 'ft'), "12'-6 3/8\""); } finally { stelVoetInchBronIn(null); }
  assert.equal(leesMaatvak('5400', 'mm', 'm'), 5.4);
  assert.equal(leesMaatvak("1'", 'mm', 'm'), 0.3048);
  assert.ok(Number.isNaN(leesMaatvak('0', 'mm', 'm')));
  assert.ok(Number.isNaN(leesMaatvak('x', 'mm', 'm')));
  assert.equal(maatvakEenheid('mm', 'm'), 'mm');
  assert.equal(maatvakEenheid('', 'm'), 'm');
  assert.equal(maatvakEenheid('mm', 'px'), 'px');
});
