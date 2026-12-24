// Run: node --test js/text/selectie-in-invoer.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { selectieInInvoer } from './selectie-in-invoer.js';

const knoop = (extra = {}, kinderen = []) => {
  const k = { ...extra, contains: (n) => n === k || kinderen.some((c) => c === n || c.contains?.(n)) };
  return k;
};

test('de cursor in een invoerveld hoort bij het veld (#1579)', () => {
  for (const extra of [{ tagName: 'INPUT', type: 'text' }, { tagName: 'TEXTAREA' }]) {
    const veld = knoop(extra);
    const ouder = knoop({ tagName: 'DIV' }, [veld]);
    assert.equal(selectieInInvoer({ anchorNode: ouder }, veld), true);
  }
});

test('een bewerkbaar element: alleen een selectie binnen dat element', () => {
  const tekst = knoop();
  const editor = knoop({ tagName: 'DIV', isContentEditable: true }, [tekst]);
  assert.equal(selectieInInvoer({ anchorNode: tekst }, editor), true);
  assert.equal(selectieInInvoer({ anchorNode: knoop() }, editor), false);
});

test('paginatekst blijft wel te deselecteren', () => {
  const tekst = knoop();
  const veld = knoop({ tagName: 'INPUT', type: 'text' });
  assert.equal(selectieInInvoer({ anchorNode: tekst }, veld), false, 'selectie elders');
  assert.equal(selectieInInvoer({ anchorNode: tekst }, knoop({ tagName: 'BODY' })), false);
  assert.equal(selectieInInvoer({ anchorNode: tekst }, null), false);
  assert.equal(selectieInInvoer({ anchorNode: null }, veld), false);
  const schuif = knoop({ tagName: 'INPUT', type: 'range' });
  assert.equal(selectieInInvoer({ anchorNode: knoop({}, [schuif]) }, schuif), false, 'een schuif heeft geen cursor');
});
