// Blokselectie en Kopieer als tabel (#1448): de rekenregels.
//   node --test js/text/blok-selectie.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  normaliseerRechthoek, middenBinnen, tekenReeksenBinnen, blokRegels, blokTekst, tabelRijen,
  celTekst, tabelNaarTsv, tabelNaarHtml, htmlEscape,
} from './blok-selectie.js';

// Een fragment in paginapunten; `z` rekent het om naar schermpixels.
const f = (text, x, y, w, h = 10, z = 1) => ({ text, left: x * z, top: y * z, right: (x + w) * z, bottom: (y + h) * z });

// Een tabel met een kop, drie gegevensrijen (een lege cel, een afgebroken cel).
function bestek(z = 1) {
  return [
    f('Description', 0, 0, 55, 10, z), f('Qty', 245, 0, 15, 10, z), f('Price', 300, 0, 30, 10, z), f('Total', 370, 0, 30, 10, z),
    f('Concrete slab C30/37', 0, 14, 100, 10, z), f('12', 248, 14, 12, 10, z), f('1.234,50', 290, 14, 40, 10, z), f('14.814,00', 346, 14, 54, 10, z),
    f('Rebar B500B', 0, 28, 60, 10, z), f('1500', 230, 28, 30, 10, z), f('3.000,00', 350, 28, 50, 10, z),
    f('Formwork for walls,', 0, 42, 90, 10, z), f('40', 248, 42, 12, 10, z), f('25,00', 305, 42, 25, 10, z), f('1.000,00', 352, 42, 48, 10, z),
    f('including stripping', 0, 54, 85, 10, z),
  ];
}

test('de rechthoek hoort bij elke sleeprichting hetzelfde', () => {
  assert.deepEqual(normaliseerRechthoek(50, 60, 10, 20), { left: 10, top: 20, right: 50, bottom: 60 });
  assert.ok(middenBinnen(10, 20, { left: 10, top: 20, right: 50, bottom: 60 }));
  assert.ok(!middenBinnen(9.9, 30, { left: 10, top: 20, right: 50, bottom: 60 }));
});

test('alleen de tekens waarvan het midden in de rechthoek ligt', () => {
  const tekst = 'AB CD EF';
  // letters 10 breed: A=5, B=15, spatie=25, C=35, D=45, spatie=55, E=65, F=75
  const middens = [...tekst].map((c, i) => (c === ' ' ? null : { x: i * 10 + 5, y: 5 }));
  assert.deepEqual(tekenReeksenBinnen(tekst, middens, { left: 30, top: 0, right: 50, bottom: 10 }), [[3, 5]]);
  // de rand van de rechthoek tussen twee letters: het midden beslist
  assert.deepEqual(tekenReeksenBinnen(tekst, middens, { left: 12, top: 0, right: 38, bottom: 10 }), [[1, 4]]);
  assert.deepEqual(tekenReeksenBinnen(tekst, middens, { left: 0, top: 20, right: 80, bottom: 30 }), []);
  // witruimte aan de uiteinden valt weg
  assert.deepEqual(tekenReeksenBinnen(tekst, middens, { left: 18, top: 0, right: 48, bottom: 10 }), [[3, 5]]);
});

test('blokselectie: de tekst in leesvolgorde, een regel per regel', () => {
  const fr = [
    f('world', 40, 0, 25), f('Hello', 0, 0, 35),
    f('second', 0, 14, 40), f('line', 45, 14, 20),
    f('third', 0, 28, 30),
  ];
  assert.equal(blokTekst(fr), 'Hello world\nsecond line\nthird');
  assert.deepEqual(blokRegels(fr), ['Hello world', 'second line', 'third']);
});

test('een kolom van één pagina geeft één regel per cel', () => {
  const kolom = bestek().filter((x) => x.left < 150);
  assert.deepEqual(blokRegels(kolom), ['Description', 'Concrete slab C30/37', 'Rebar B500B', 'Formwork for walls,', 'including stripping']);
});

test('de tabel: kolommen volgen de plaats van de tekst, lege cel blijft leeg', () => {
  const rijen = tabelRijen(bestek());
  assert.deepEqual(rijen, [
    ['Description', 'Qty', 'Price', 'Total'],
    ['Concrete slab C30/37', '12', '1.234,50', '14.814,00'],
    ['Rebar B500B', '1500', '', '3.000,00'],
    ['Formwork for walls, including stripping', '40', '25,00', '1.000,00'],
  ]);
});

test('de tabel is hetzelfde op elke zoom', () => {
  const basis = tabelRijen(bestek(1), 1);
  for (const z of [0.25, 0.6, 1.5, 4]) assert.deepEqual(tabelRijen(bestek(z), z), basis, `zoom ${z}`);
});

test('twee woorden in een cel blijven bij elkaar, ook als het twee runs zijn', () => {
  const fr = [
    f('Steel', 0, 0, 28), f('beam', 31, 0, 24), f('3', 200, 0, 6),
    f('Timber', 0, 14, 36), f('post', 39, 14, 24), f('8', 200, 14, 6),
  ];
  assert.deepEqual(tabelRijen(fr), [['Steel beam', '3'], ['Timber post', '8']]);
});

test('een tabel zonder koprij en met een lege eerste cel', () => {
  const fr = [
    f('7', 0, 0, 6), f('Door', 60, 0, 25), f('2,5', 150, 0, 18),
    f('Window', 60, 14, 35), f('3,1', 150, 14, 18),
    f('9', 0, 28, 6), f('Wall', 60, 28, 25), f('0,5', 150, 28, 18),
  ];
  assert.deepEqual(tabelRijen(fr), [['7', 'Door', '2,5'], ['', 'Window', '3,1'], ['9', 'Wall', '0,5']]);
});

test('de beschrijving die tussen twee regels doorloopt blijft één cel (qty op de middellijn)', () => {
  const fr = [
    f('Item', 0, 0, 25), f('Qty', 200, 0, 15),
    f('Formwork', 0, 14, 45), f('walls', 0, 26, 30), f('40', 200, 20, 12),
  ];
  assert.deepEqual(tabelRijen(fr), [['Item', 'Qty'], ['Formwork walls', '40']]);
});

test('een regel met één gevulde cel zonder gegevensrij erboven blijft een eigen rij', () => {
  const fr = [
    f('Section A', 0, 0, 50), f('Item', 0, 14, 25), f('5', 200, 14, 6), f('Item two', 0, 28, 40), f('6', 200, 28, 6),
  ];
  const rijen = tabelRijen(fr);
  assert.deepEqual(rijen[0], ['Section A', '']);
  assert.equal(rijen.length, 3);
});

test('getallen blijven tekst zoals ze staan', () => {
  const fr = [f('007', 0, 0, 20), f('1.234,50', 100, 0, 45), f('-12,5', 200, 0, 28), f('3e5', 300, 0, 18)];
  assert.deepEqual(tabelRijen(fr), [['007', '1.234,50', '-12,5', '3e5']]);
  assert.equal(tabelNaarTsv(tabelRijen(fr)), '007\t1.234,50\t-12,5\t3e5');
});

test('een tab of regeleinde in een cel wordt een spatie', () => {
  assert.equal(celTekst('a\tb\nc\r\nd'), 'a b c d');
  assert.equal(tabelNaarTsv([['a\tb', 'c\nd']]), 'a b\tc d');
});

test('formules uit een PDF worden geen formules, getallen blijven staan (zoals de CSV-export)', () => {
  assert.equal(celTekst('=1+1'), "'=1+1");
  assert.equal(celTekst('+31 6 1234'), "'+31 6 1234");
  assert.equal(celTekst('@SUM(A1)'), "'@SUM(A1)");
  assert.equal(celTekst('-12,50'), '-12,50');
  assert.equal(celTekst('-1.234,50'), '-1.234,50');
  assert.equal(celTekst('+5'), '+5');
  assert.equal(celTekst('Steel'), 'Steel');
});

test('de HTML-tabel zet tekens veilig om', () => {
  assert.equal(htmlEscape(`<b>&"'`), '&lt;b&gt;&amp;&quot;&#39;');
  const html = tabelNaarHtml([['<script>x</script>', 'a & b'], ['"q"', '']]);
  assert.equal(html, '<table><tbody><tr><td>&lt;script&gt;x&lt;/script&gt;</td><td>a &amp; b</td></tr><tr><td>&quot;q&quot;</td><td></td></tr></tbody></table>');
  assert.ok(!/<script/i.test(html));
});

test('de tsv heeft evenveel kolommen in elke rij en lege cellen blijven leeg', () => {
  const tsv = tabelNaarTsv(tabelRijen(bestek()));
  const regels = tsv.split('\n');
  assert.equal(regels.length, 4);
  assert.ok(regels.every((r) => r.split('\t').length === 4));
  assert.equal(regels[2], 'Rebar B500B\t1500\t\t3.000,00');
});

test('niets geselecteerd geeft niets', () => {
  assert.deepEqual(tabelRijen([]), []);
  assert.equal(blokTekst([]), '');
  assert.equal(blokTekst([f('  ', 0, 0, 5)]), '');
});
