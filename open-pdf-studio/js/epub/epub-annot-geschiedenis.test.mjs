import assert from 'node:assert/strict';
import test from 'node:test';
import { maakGeschiedenis } from './epub-annot-geschiedenis.js';

const a = (id, extra = {}) => ({ id, start: 0, einde: 1, notitie: '', ...extra });

test('begin: niets te herstellen, niet gewijzigd', () => {
  const g = maakGeschiedenis([a('1')]);
  assert.equal(g.kanUndo(), false);
  assert.equal(g.kanRedo(), false);
  assert.equal(g.isGewijzigd(), false);
  assert.equal(g.undo(), null);
  assert.equal(g.redo(), null);
});

test('registreren, ongedaan maken en opnieuw', () => {
  const g = maakGeschiedenis([]);
  g.registreer([a('1')]);
  g.registreer([a('1'), a('2')]);
  assert.equal(g.isGewijzigd(), true);
  assert.deepEqual(g.undo().map((x) => x.id), ['1']);
  assert.deepEqual(g.undo(), []);
  assert.equal(g.isGewijzigd(), false, 'terug op de beginstand is niet gewijzigd');
  assert.deepEqual(g.redo().map((x) => x.id), ['1']);
  assert.deepEqual(g.redo().map((x) => x.id), ['1', '2']);
  assert.equal(g.redo(), null);
});

test('een nieuwe wijziging na ongedaan maken laat "opnieuw" vervallen', () => {
  const g = maakGeschiedenis([]);
  g.registreer([a('1')]);
  g.registreer([a('1'), a('2')]);
  g.undo();
  g.registreer([a('1'), a('3')]);
  assert.equal(g.kanRedo(), false);
  assert.deepEqual(g.huidig().map((x) => x.id), ['1', '3']);
});

test('gewijzigd volgt het opgeslagen punt, ook na ongedaan maken en opnieuw', () => {
  const g = maakGeschiedenis([]);
  g.registreer([a('1')]);
  g.markeerOpgeslagen();
  assert.equal(g.isGewijzigd(), false);
  g.registreer([a('1', { notitie: 'x' })]);
  assert.equal(g.isGewijzigd(), true);
  g.undo();
  assert.equal(g.isGewijzigd(), false, 'terug op het opgeslagen punt');
  g.undo();
  assert.equal(g.isGewijzigd(), true, 'voor het opgeslagen punt is gewijzigd');
  g.redo();
  assert.equal(g.isGewijzigd(), false);
});

test('een opgeslagen stand die uit de geschiedenis valt, blijft gewijzigd', () => {
  const g = maakGeschiedenis([], { max: 3 });
  g.registreer([a('1')]);
  g.markeerOpgeslagen();
  g.undo();
  g.registreer([a('2')]); // de opgeslagen stap vervalt
  assert.equal(g.isGewijzigd(), true);
  g.undo();
  assert.equal(g.isGewijzigd(), true);
});

test('de geschiedenis is begrensd', () => {
  const g = maakGeschiedenis([], { max: 3 });
  for (let i = 0; i < 6; i++) g.registreer([a(String(i))]);
  let n = 0;
  while (g.undo()) n++;
  assert.equal(n, 2);
});

test('wat uit de geschiedenis komt is een kopie: aanpassen werkt niet door', () => {
  const g = maakGeschiedenis([a('1')]);
  const l = g.huidig();
  l[0].notitie = 'gewijzigd';
  assert.equal(g.huidig()[0].notitie, '');
});
