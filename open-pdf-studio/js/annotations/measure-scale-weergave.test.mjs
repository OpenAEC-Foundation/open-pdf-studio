// De schaal als tekenverhouding tonen (#1583).
//   node --test js/annotations/measure-scale-weergave.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { leesMeetSchaal, schaalAlsVerhouding } from './measure-scale-input.js';

test('een ingevoerde verhouding komt als 1:N terug, in elke eenheid', () => {
  for (const eenheid of ['mm', 'cm', 'm', 'in', 'ft']) {
    for (const [invoer, uit] of [['1:30', '1:30'], ['2:100', '1:50'], ['5:250', '1:50'], ['1:96', '1:96'], ['2:1', '1:0.5']]) {
      const v = schaalAlsVerhouding(leesMeetSchaal(invoer, eenheid), eenheid);
      assert.deepEqual(v, { tekst: uit, exact: true }, `${invoer} in ${eenheid}`);
    }
  }
});

test('de waarden uit de melding', () => {
  assert.equal(schaalAlsVerhouding(10.583333333333332, 'mm').tekst, '1:30');
  assert.equal(schaalAlsVerhouding(3.5277777777777777, 'mm').tekst, '1:10');
  assert.equal(schaalAlsVerhouding(1.0583333333333333, 'cm').tekst, '1:30');
});

test('geen rond getal: afgerond, en als niet exact gemerkt', () => {
  assert.deepEqual(schaalAlsVerhouding(10.48, 'mm'), { tekst: '1:29.7', exact: false });
});

test('UserUnit telt mee; zonder schaal of vaste lengte-eenheid geen verhouding', () => {
  assert.equal(schaalAlsVerhouding(leesMeetSchaal('1:50', 'mm', 2), 'mm', 2).tekst, '1:50');
  assert.equal(schaalAlsVerhouding(0, 'mm'), null);
  assert.equal(schaalAlsVerhouding(2, 'px'), null);
});
