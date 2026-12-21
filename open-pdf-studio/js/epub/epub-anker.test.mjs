import assert from 'node:assert/strict';
import test from 'node:test';
import { maakAnker, vindAnker, overlappen, aantekeningenOp, overlapGroepen, CONTEXT } from './epub-anker.js';

const tekst = 'De zee is groot. Aan de kust ligt een dorp. De zee is ook diep, en de zee is blauw.';

test('maakAnker: citaat met begrensde context ervoor en erna', () => {
  const s = tekst.indexOf('Aan de kust');
  const a = maakAnker(tekst, s, s + 11);
  assert.equal(a.citaat, 'Aan de kust');
  assert.equal(a.voor, 'De zee is groot. ');
  assert.equal(a.na.length, CONTEXT);
  assert.deepEqual(maakAnker('abc', 2, 0), { start: 0, einde: 2, citaat: 'ab', voor: '', na: 'c' });
});

test('vindAnker: dezelfde tekst geeft exact', () => {
  const a = maakAnker(tekst, 3, 6);
  assert.deepEqual(vindAnker(tekst, a), { status: 'exact', start: 3, einde: 6 });
});

test('vindAnker: verschoven tekst wordt teruggevonden aan de hand van het citaat', () => {
  const s = tekst.indexOf('Aan de kust');
  const a = maakAnker(tekst, s, s + 11);
  const nieuw = 'Voorwoord toegevoegd. ' + tekst;
  const r = vindAnker(nieuw, a);
  assert.equal(r.status, 'verplaatst');
  assert.equal(nieuw.slice(r.start, r.einde), 'Aan de kust');
});

test('vindAnker: bij meerdere treffers wint die met de passende omgeving', () => {
  const s = tekst.lastIndexOf('zee');
  const a = maakAnker(tekst, s, s + 3);
  assert.equal(a.voor.endsWith('en de '), true);
  const nieuw = 'x'.repeat(40) + tekst;
  const r = vindAnker(nieuw, a);
  assert.equal(r.status, 'verplaatst');
  assert.equal(r.start, nieuw.lastIndexOf('zee'), 'de laatste "zee", niet de eerste');
  // Staat het citaat nog precies op de bewaarde plek, dan wint die plek.
  assert.deepEqual(vindAnker(tekst, { ...a, start: 3, einde: 6 }), { status: 'exact', start: 3, einde: 6 });
});

test('vindAnker: bij gelijke omgeving wint de treffer het dichtst bij de oude plek', () => {
  const t = 'ab cd ab cd ab';
  const r = vindAnker(t, { start: 7, einde: 9, citaat: 'ab', voor: '', na: '' });
  assert.equal(r.start, 6);
});

test('vindAnker: witruimte in het citaat mag anders zijn', () => {
  const a = { start: 0, einde: 10, citaat: 'Aan de  kust', voor: '', na: '' };
  const r = vindAnker('xx Aan de\nkust ligt', a);
  assert.equal(r.status, 'verplaatst');
  assert.equal('xx Aan de\nkust ligt'.slice(r.start, r.einde), 'Aan de\nkust');
});

test('vindAnker: een verdwenen citaat is niet gevonden, met de oude plek bewaard', () => {
  const a = maakAnker(tekst, 3, 6);
  assert.deepEqual(vindAnker('compleet andere tekst', a), { status: 'niet-gevonden', start: 3, einde: 6 });
  assert.equal(vindAnker('x', { start: 0, einde: 0, citaat: '' }).status, 'niet-gevonden');
});

test('overlappen: gedeelde tekst telt, aansluiten niet', () => {
  assert.equal(overlappen({ start: 0, einde: 5 }, { start: 4, einde: 8 }), true);
  assert.equal(overlappen({ start: 0, einde: 5 }, { start: 5, einde: 8 }), false);
  assert.equal(overlappen({ start: 2, einde: 3 }, { start: 0, einde: 10 }), true);
});

test('aantekeningenOp: de binnenste aantekening eerst', () => {
  const l = [{ id: 'groot', start: 0, einde: 20 }, { id: 'klein', start: 5, einde: 8 }, { id: 'ver', start: 30, einde: 40 }];
  assert.deepEqual(aantekeningenOp(l, 6).map((a) => a.id), ['klein', 'groot']);
  assert.deepEqual(aantekeningenOp(l, 8).map((a) => a.id), ['groot']);
  assert.deepEqual(aantekeningenOp(l, 25), []);
});

test('overlapGroepen: ketens van overlappende bereiken vormen een groep', () => {
  const l = [{ id: 'c', start: 30, einde: 35 }, { id: 'a', start: 0, einde: 10 }, { id: 'b', start: 8, einde: 14 }, { id: 'd', start: 14, einde: 20 }];
  const g = overlapGroepen(l);
  assert.deepEqual(g.map((x) => x.leden.map((a) => a.id)), [['a', 'b'], ['d'], ['c']]);
  assert.deepEqual(g.map((x) => [x.start, x.einde]), [[0, 14], [14, 20], [30, 35]]);
});
