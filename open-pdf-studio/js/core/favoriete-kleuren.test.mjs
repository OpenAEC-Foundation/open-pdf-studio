// node --test js/core/favoriete-kleuren.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  parseHex, parseRgb, parseHsv, rgbNaarHex, hexNaarRgb, rgbNaarHsv, hsvNaarRgb, toonRgb, toonHsv,
  kleurUitInvoer, schoonLijst, voegToe, verwijderOp, verplaats, hernoemOp, vervangKleurOp,
  zoekKleur, favorietTitel, schoonNaam, MAX_FAVORIETEN, MAX_NAAM,
} from './favoriete-kleuren.js';
import { PALETTE_COLUMNS } from './kleurpalet.js';

test('hex: #RRGGBB, zonder #, #RGB; kleine letters als uitkomst', () => {
  assert.equal(parseHex('#1A2B3C'), '#1a2b3c');
  assert.equal(parseHex('1a2b3c'), '#1a2b3c');
  assert.equal(parseHex(' #fa0 '), '#ffaa00');
  for (const slecht of ['#GG0000', '#12345', '#1234567', '', '#', 'rood', null, undefined, 12, '#12 34 56']) {
    assert.equal(parseHex(slecht), null, String(slecht));
  }
});

test('RGB: "R, G, B" met gehele getallen 0-255', () => {
  assert.equal(parseRgb('26, 43, 60'), '#1a2b3c');
  assert.equal(parseRgb('26 43 60'), '#1a2b3c');
  assert.equal(parseRgb('rgb(255, 0, 0)'), '#ff0000');
  assert.equal(parseRgb('0,0,0'), '#000000');
  for (const slecht of ['300, 0, 0', '-1, 0, 0', '1, 2', '1, 2, 3, 4', '1.5, 2, 3', 'a, b, c', '', '256,0,0']) {
    assert.equal(parseRgb(slecht), null, slecht);
  }
});

test('HSV: H 0-360, S en V 0-100, naar de dichtstbijzijnde RGB', () => {
  assert.equal(parseHsv('0, 100, 100'), '#ff0000');
  assert.equal(parseHsv('120, 100, 100'), '#00ff00');
  assert.equal(parseHsv('240°, 100%, 100%'), '#0000ff');
  assert.equal(parseHsv('360, 100, 100'), '#ff0000');
  assert.equal(parseHsv('0, 0, 50'), '#808080');
  assert.equal(parseHsv('210, 57, 24'), rgbNaarHex(...hsvNaarRgb(210, 57, 24)));
  for (const slecht of ['400, 50, 50', '10, 101, 50', '10, 50, 101', '-1, 5, 5', '10, 50', 'x, y, z', '']) {
    assert.equal(parseHsv(slecht), null, slecht);
  }
});

test('rgb en hsv zijn elkaars omgekeerde voor elke gehele RGB-kleur (steekproef)', () => {
  for (let r = 0; r < 256; r += 15) for (let g = 0; g < 256; g += 15) for (let b = 0; b < 256; b += 15) {
    const [h, s, v] = rgbNaarHsv(r, g, b);
    assert.deepEqual(hsvNaarRgb(h, s, v), [r, g, b], `${r},${g},${b}`);
  }
});

test('HSV-invoer wordt de dichtstbijzijnde RGB; heropenen toont HSV daarvan', () => {
  const hex = parseHsv('200, 33, 77');
  assert.match(hex, /^#[0-9a-f]{6}$/);
  const terug = toonHsv(hex);
  assert.match(terug, /^\d+, \d+, \d+$/);
  // De afgeleide HSV geeft dezelfde RGB-kleur terug.
  assert.equal(parseHsv(terug), hex);
});

test('de drie velden blijven gelijk: hex -> rgb -> hsv -> hex', () => {
  const hex = '#1a2b3c';
  assert.equal(toonRgb(hex), '26, 43, 60');
  assert.equal(parseRgb(toonRgb(hex)), hex);
  assert.equal(toonRgb('#zzzzzz'), '');
  assert.equal(toonHsv('nee'), '');
  assert.deepEqual(hexNaarRgb('#ff8000'), [255, 128, 0]);
  assert.equal(toonHsv('#ffffff'), '0, 0, 100');
  assert.equal(toonHsv('#000000'), '0, 0, 0');
});

test('kleurUitInvoer meldt welke soort fout is', () => {
  assert.deepEqual(kleurUitInvoer('hex', '#GG0000'), { ok: false, fout: 'hex' });
  assert.deepEqual(kleurUitInvoer('rgb', '300, 0, 0'), { ok: false, fout: 'rgb' });
  assert.deepEqual(kleurUitInvoer('hsv', '400, 50, 50'), { ok: false, fout: 'hsv' });
  assert.deepEqual(kleurUitInvoer('hex', '#1A2B3C'), { ok: true, hex: '#1a2b3c' });
  assert.equal(kleurUitInvoer('cmyk', '1,1,1,1').ok, false);
});

test('toevoegen: geen dubbelen, ongeldig wordt geweigerd, naam is optioneel', () => {
  let lijst = [];
  let r = voegToe(lijst, '#1A2B3C', '  Bedrijfsblauw ');
  assert.equal(r.resultaat, 'toegevoegd');
  lijst = r.lijst;
  assert.deepEqual(lijst, [{ color: '#1a2b3c', name: 'Bedrijfsblauw' }]);
  r = voegToe(lijst, '#1a2b3c');
  assert.equal(r.resultaat, 'dubbel');
  assert.equal(r.lijst, lijst, 'lijst ongewijzigd');
  assert.equal(voegToe(lijst, '#GG0000').resultaat, 'ongeldig');
  assert.equal(voegToe(lijst, 'transparent').resultaat, 'ongeldig');
  assert.deepEqual(voegToe(lijst, '#ff0000').lijst[1], { color: '#ff0000' });
});

test('de lijst heeft een bovengrens', () => {
  let lijst = [];
  for (let i = 0; i < MAX_FAVORIETEN; i++) lijst = voegToe(lijst, rgbNaarHex(i % 256, Math.floor(i / 256), 7)).lijst;
  assert.equal(lijst.length, MAX_FAVORIETEN);
  assert.equal(voegToe(lijst, '#fedcba').resultaat, 'vol');
});

test('verwijderen, verplaatsen, hernoemen en vervangen veranderen de invoer niet', () => {
  const a = [{ color: '#111111' }, { color: '#222222', name: 'B' }, { color: '#333333' }];
  const kopie = JSON.stringify(a);
  assert.deepEqual(verwijderOp(a, 1).map((f) => f.color), ['#111111', '#333333']);
  assert.equal(verwijderOp(a, 9), a);
  assert.equal(verwijderOp(a, -1), a);
  assert.deepEqual(verplaats(a, 0, 2).map((f) => f.color), ['#222222', '#333333', '#111111']);
  assert.deepEqual(verplaats(a, 2, 0).map((f) => f.color), ['#333333', '#111111', '#222222']);
  assert.equal(verplaats(a, 1, 1), a);
  assert.equal(verplaats(a, 0, 3), a);
  assert.deepEqual(hernoemOp(a, 0, 'Rood')[0], { color: '#111111', name: 'Rood' });
  assert.deepEqual(hernoemOp(a, 1, '  ')[1], { color: '#222222' }, 'lege naam haalt de naam weg');
  assert.deepEqual(vervangKleurOp(a, 1, '#444444').lijst[1], { color: '#444444', name: 'B' });
  assert.equal(vervangKleurOp(a, 1, '#333333').resultaat, 'dubbel');
  assert.equal(vervangKleurOp(a, 1, '#222222').resultaat, 'vervangen', 'dezelfde kleur op dezelfde plek mag');
  assert.equal(vervangKleurOp(a, 1, 'nee').resultaat, 'ongeldig');
  assert.equal(JSON.stringify(a), kopie);
});

test('schoonLijst: beschadigde opslag geeft nooit een fout', () => {
  assert.deepEqual(schoonLijst(undefined), []);
  assert.deepEqual(schoonLijst(null), []);
  assert.deepEqual(schoonLijst('#ff0000'), []);
  assert.deepEqual(schoonLijst({ color: '#ff0000' }), []);
  assert.deepEqual(schoonLijst(42), []);
  const rommel = [null, 7, {}, { color: 5 }, { color: '#GG0000' }, [], { color: '#FF0000', name: 12 },
    { color: '#ff0000', name: 'dubbel' }, '#00ff00', { color: '#0000FF', name: ' Blauw  \n\t kleur ' }];
  assert.deepEqual(schoonLijst(rommel), [
    { color: '#ff0000' }, { color: '#00ff00' }, { color: '#0000ff', name: 'Blauw kleur' },
  ]);
  assert.equal(schoonLijst(new Array(MAX_FAVORIETEN + 50).fill(0).map((_, i) => rgbNaarHex(i % 256, 1 + Math.floor(i / 256), 0))).length, MAX_FAVORIETEN);
  assert.equal(schoonNaam('x'.repeat(500)).length, MAX_NAAM);
  // Een goede lijst blijft precies zoals ze is.
  const goed = [{ color: '#112233', name: 'A' }, { color: '#445566' }];
  assert.deepEqual(schoonLijst(goed), goed);
});

test('zoekKleur en titel', () => {
  const l = [{ color: '#1a2b3c', name: 'Blauw' }, { color: '#ff0000' }];
  assert.equal(zoekKleur(l, '#1A2B3C'), 0);
  assert.equal(zoekKleur(l, 'rood'), -1);
  assert.equal(favorietTitel(l[0]), 'Blauw (#1A2B3C)');
  assert.equal(favorietTitel(l[1]), '#FF0000');
});

test('het standaardpalet is één bron: 7 kolommen van 6 geldige kleuren', () => {
  assert.equal(PALETTE_COLUMNS.length, 7);
  for (const kolom of PALETTE_COLUMNS) {
    assert.equal(kolom.length, 6);
    for (const k of kolom) assert.equal(parseHex(k), k);
  }
});
