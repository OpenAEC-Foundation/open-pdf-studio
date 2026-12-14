// Getalopmaak van formulierveld (#1442): de opmaakactie lezen (alleen de vaste
// standaardaanroep) en getallen opmaken. Scheidingsstijlen volgens PDF.js.
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  leesOpmaakScript, leesGetal, formatteerWaarde, ruweWaarde, opgemaakteVeldTekst, maakOpgemaaktGetal,
} from './getal-opmaak.js';

const DOLLAR = leesOpmaakScript('AFNumber_Format(2, 0, 0, 0, "$", true);');

test('leest de standaardaanroep van een bedragveld', () => {
  assert.deepEqual(DOLLAR, {
    soort: 'getal', decimalen: 2, scheiding: 0, negatief: 0, valuta: '$', valutaVoor: true,
  });
  assert.equal(leesOpmaakScript("AFNumber_Format(0,1,3,0,'EUR',false)").valutaVoor, false);
  assert.equal(leesOpmaakScript('  AFNumber_Format(2,2,0,0,"",true)  ').scheiding, 2);
  const pct = leesOpmaakScript('AFPercent_Format(1, 0);');
  assert.equal(pct.soort, 'percentage');
  assert.equal(pct.decimalen, 1);
});

test('negeert alles wat niet precies de ondersteunde aanroep is', () => {
  const fout = [
    'AFNumber_Format(2, 0, 0, 0, "$", true); app.alert(1);',
    'app.alert(1); AFNumber_Format(2, 0, 0, 0, "$", true);',
    'AFNumber_Format(2, 0, 0, 0, "$", true); AFNumber_Format(2, 0, 0, 0, "$", true);',
    'AFNumber_Format(AFMakeNumber("2"), 0, 0, 0, "$", true);',
    'AFNumber_Format(2, 0, 0, 0, "$" + x, true);',
    'AFNumber_Format(2, 0, 0, 0, "\\u0024", true);',
    'AFNumber_Format(2, 0, 0, 0, "$", true) || evil();',
    'AFNumber_Format(2, 0, 0, 0, "$", true)(1)',
    'AFNumber_Format(2, 0, 0, 0, "$", 1);',
    'AFNumber_Format(21, 0, 0, 0, "$", true);',
    'AFNumber_Format(2, 5, 0, 0, "$", true);',
    'AFNumber_Format(2, 0, 4, 0, "$", true);',
    'AFNumber_Format(2, 0, 0, 0, "$", true, 5);',
    'AFNumber_Keystroke(2, 0, 0, 0, "$", true);',
    'AFSpecial_Format(0);',
    'eval("AFNumber_Format(2, 0, 0, 0, \\"$\\", true)");',
    'this.AFNumber_Format(2, 0, 0, 0, "$", true);',
    'AFPercent_Format(2, 0); x=1;',
    'AFPercent_Format(2, 0, 0);',
    '',
    null,
    undefined,
    42,
  ];
  for (const tekst of fout) assert.equal(leesOpmaakScript(tekst), null, String(tekst));
});

test('1234 wordt $1,234.00', () => {
  assert.equal(formatteerWaarde('1234', DOLLAR), '$1,234.00');
  assert.equal(formatteerWaarde('1234.5', DOLLAR), '$1,234.50');
  assert.equal(formatteerWaarde('0', DOLLAR), '$0.00');
  assert.equal(formatteerWaarde('1234567.891', DOLLAR), '$1,234,567.89');
});

test('de vier scheidingsstijlen (en stijl 4)', () => {
  const stijl = (n) => leesOpmaakScript(`AFNumber_Format(2, ${n}, 0, 0, "", true);`);
  assert.equal(maakOpgemaaktGetal(1234.56, stijl(0)), '1,234.56');
  assert.equal(maakOpgemaaktGetal(1234.56, stijl(1)), '1234.56');
  assert.equal(maakOpgemaaktGetal(1234.56, stijl(2)), '1.234,56');
  assert.equal(maakOpgemaaktGetal(1234.56, stijl(3)), '1234,56');
  assert.equal(maakOpgemaaktGetal(1234.56, stijl(4)), "1'234.56");
  assert.equal(maakOpgemaaktGetal(1234567.5, stijl(2)), '1.234.567,50');
});

test('toetsaanslagvorm bij stijl 2 en 3 heeft een decimale komma', () => {
  const eu = leesOpmaakScript('AFNumber_Format(2, 2, 0, 0, "€", false);'.replace('€', 'EUR'));
  assert.equal(formatteerWaarde('1234,5', eu), '1.234,50EUR');
  assert.equal(formatteerWaarde('1234.5', eu), '1234.5', 'een punt is bij stijl 2 geen decimaalteken: geen getal');
  assert.equal(ruweWaarde('1.234,50EUR', eu), '1234,5');
});

test('valuta voor of achter', () => {
  const achter = leesOpmaakScript('AFNumber_Format(0, 0, 0, 0, " kr", false);');
  assert.equal(formatteerWaarde('1500', achter), '1,500 kr');
  assert.equal(formatteerWaarde('1500', leesOpmaakScript('AFNumber_Format(0, 0, 0, 0, "$", true);')), '$1,500');
});

test('negatieve getallen volgens de negatieve stijl', () => {
  const stijl = (n) => leesOpmaakScript(`AFNumber_Format(2, 0, ${n}, 0, "$", true);`);
  assert.equal(formatteerWaarde('-1234', stijl(0)), '-$1,234.00');
  assert.equal(formatteerWaarde('-1234', stijl(1)), '-$1,234.00');
  assert.equal(formatteerWaarde('-1234', stijl(2)), '($1,234.00)');
  assert.equal(formatteerWaarde('-1234', stijl(3)), '($1,234.00)');
  assert.equal(formatteerWaarde('-0.001', stijl(0)), '$0.00', 'geen min voor een afgeronde nul');
});

test('percentage: de waarde is een breuk', () => {
  const pct = leesOpmaakScript('AFPercent_Format(1, 0);');
  assert.equal(formatteerWaarde('0.125', pct), '12.5%');
  assert.equal(ruweWaarde('12.5%', pct), '0.125');
  assert.equal(formatteerWaarde('0.125', leesOpmaakScript('AFPercent_Format(0, 0, true);')), '%13');
});

test('wat geen getal is blijft zoals getypt', () => {
  for (const tekst of ['abc', '12abc', '$', '1,2,3', '--5', '1e5', '1 234', '']) {
    assert.equal(formatteerWaarde(tekst, DOLLAR), tekst, tekst);
    assert.equal(opgemaakteVeldTekst(tekst, DOLLAR), null, tekst);
  }
});

test('een al opgemaakte tekst wordt als getal gelezen', () => {
  assert.equal(leesGetal('$1,234.00', DOLLAR), 1234);
  assert.equal(leesGetal('-$1,234.00', DOLLAR), -1234);
  assert.equal(leesGetal('($1,234.00)', DOLLAR), -1234);
  assert.equal(leesGetal('1,234', DOLLAR), 1234);
  assert.equal(formatteerWaarde('$1,234.00', DOLLAR), '$1,234.00');
  assert.equal(ruweWaarde('$1,234.50', DOLLAR), '1234.5');
});

test('de ruwe waarde blijft zoals getypt als ze al een getal is', () => {
  assert.equal(ruweWaarde('1234', DOLLAR), '1234');
  assert.equal(ruweWaarde('1234.50', DOLLAR), '1234.50');
  assert.deepEqual(opgemaakteVeldTekst('1234', DOLLAR), { waarde: '1234', getoond: '$1,234.00' });
  assert.deepEqual(opgemaakteVeldTekst('1,234', DOLLAR), { waarde: '1234', getoond: '$1,234.00' });
});
