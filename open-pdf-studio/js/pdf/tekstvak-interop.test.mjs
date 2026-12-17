// The pure parts of tekstvak-interop.js: what a FreeText dictionary says to
// another PDF editor, and reading it back.

import assert from 'node:assert/strict';
import test from 'node:test';

import {
  tekstvakRotate, daKleuren, apSom, apSomUitBestand, apSomKomtOvereen, daKleurenLezen, daLijnkleur, dsOpmaakLezen, randkleurVoorTekst,
} from './tekstvak-interop.js';
import { lijnkleurUitAp } from './loader/ap-lijnkleur.js';
import { tekstvakRotatie } from './loader/tekstvak-rotatie.js';

test('/Rotate is the direction of the text, counter-clockwise in unrotated page space', () => {
  // Upright on screen: the page rotation.
  for (const blad of [0, 90, 180, 270]) assert.equal(tekstvakRotate(blad, 0), blad);
  // Turned a quarter clockwise on an unrotated page: 270 counter-clockwise.
  assert.equal(tekstvakRotate(0, 90), 270);
  assert.equal(tekstvakRotate(0, -90), 90);
  assert.equal(tekstvakRotate(0, 180), 180);
  // Turned with the page: no rotation left in page space.
  assert.equal(tekstvakRotate(90, 90), 0);
  assert.equal(tekstvakRotate(270, -90), 0);
  assert.equal(tekstvakRotate(270, 90), 180);
  assert.equal(tekstvakRotate(180, 270), 270);
});

test('/Rotate of an angle that is no quarter turn is the nearest quarter', () => {
  assert.equal(tekstvakRotate(0, 30), 0);
  assert.equal(tekstvakRotate(0, 60), 270);
  assert.equal(tekstvakRotate(90, 30), 90);
  assert.equal(tekstvakRotate(0, -350), 0);
  assert.equal(tekstvakRotate(undefined, undefined), 0);
});

test('/DA carries the colour of the border, in both colour operators', () => {
  assert.equal(daKleuren([1, 0, 0], [0, 0, 1]), '1 0 0 RG 1 0 0 rg');
  // No border and no callout line: the text colour, so a reader that takes
  // the text from /DA still has it right.
  assert.equal(daKleuren(null, [0, 0, 1]), '0 0 1 rg');
});

test('the colours of a /DA string, in every colour operator', () => {
  assert.deepEqual(daKleurenLezen('1 0 0 RG 0 0 1 rg /Helv 12 Tf'), { vul: '#0000ff', lijn: '#ff0000' });
  assert.deepEqual(daKleurenLezen('0.9176471 0.3411765 0.04313726 rg /Helv 12 Tf'), { vul: '#ea570b', lijn: null });
  assert.deepEqual(daKleurenLezen('.5 g /F1 10 Tf'), { vul: '#808080', lijn: null });
  assert.deepEqual(daKleurenLezen('0 1 1 0 k /F1 10 Tf'), { vul: '#ff0000', lijn: null });
  assert.deepEqual(daKleurenLezen('/Helv 12 Tf'), { vul: null, lijn: null });
  assert.deepEqual(daKleurenLezen(undefined), { vul: null, lijn: null });
});

test('the border colour of /DA: the stroking colour when there is one, else the colour', () => {
  assert.equal(daLijnkleur('1 0 0 rg /Helv 12 Tf'), '#ff0000');
  // A file of this app from before the text colour moved to /DS.
  assert.equal(daLijnkleur('1 0 0 RG 0 0 1 rg /Helvetica 12 Tf'), '#ff0000');
  assert.equal(daLijnkleur('/Helv 12 Tf'), null);
});

test('colour and alignment of a /DS string', () => {
  assert.deepEqual(dsOpmaakLezen('font-family:Arial;font-size:12pt;color:#0000FF;text-align:center;'),
    { kleur: '#0000ff', textAlign: 'center' });
  assert.deepEqual(dsOpmaakLezen('font: Helvetica 36pt; text-align:right; text-valign:bottom; line-height:41.4pt; color:#234894'),
    { kleur: '#234894', textAlign: 'right', textVAlign: 'bottom' });
  assert.deepEqual(dsOpmaakLezen('color:rgb(255, 0, 0)'), { kleur: '#ff0000' });
  assert.deepEqual(dsOpmaakLezen('color:#f00;'), { kleur: '#ff0000' });
  // background-color is not the text colour.
  assert.deepEqual(dsOpmaakLezen('background-color:#ff0000;font-size:10pt'), {});
  assert.deepEqual(dsOpmaakLezen(null), {});
});

test('the checksum of an appearance is the same for its text and for its bytes', () => {
  const inhoud = 'q\n1 0 0 RG 2 w\n300 582 170 60 re\nB\nQ\n';
  const bytes = new TextEncoder().encode(inhoud);
  assert.equal(apSom(inhoud), apSom(bytes));
  assert.notEqual(apSom(inhoud), apSom(inhoud.replace('1 0 0 RG', '0 0 1 RG')));
  assert.equal(apSom(''), 0x011c9dc5);
  assert.ok(Number.isInteger(apSom(inhoud)) && apSom(inhoud) >= 0);
});

test('the checksum fits an integer of a PDF file, whatever the appearance', () => {
  for (let i = 0; i < 400; i++) {
    const som = apSom(`q\n${i} 0 0 RG ${i * 7} w\n${i} ${i} 170 60 re\nB\nQ\n`);
    assert.ok(Number.isInteger(som) && som >= 0 && som <= 0x7fffffff, `${som}`);
  }
});

test('a checksum of 32 bits from a build before this, also wrapped by another program, is the same checksum', () => {
  // The low 31 bits are what apSom gives now.
  assert.equal(apSomUitBestand(4225366688), 4225366688 - 0x80000000);
  // Read as a signed 32-bit integer and written back.
  assert.equal(apSomUitBestand(4225366688 - 0x100000000), 4225366688 - 0x80000000);
  assert.equal(apSomUitBestand(1123965200), 1123965200);
  assert.equal(apSomUitBestand(0), 0);
  assert.equal(apSomUitBestand(4.2e9 + 0.5), null);
  assert.equal(apSomUitBestand(null), null);
});

test('the colour the box is stroked with before the text', () => {
  const rand = '1 1 0 rg\n2 w\n1 0 0 RG\n300 582 170 60 re\nB\n';
  const tekst = 'BT\n0 0 1 rg\n/Helvetica 12 Tf\n302 628 Td\n(S B s) Tj\nET\n';
  assert.equal(randkleurVoorTekst(rand + tekst, lijnkleurUitAp), '#ff0000');
  // No border: the underline after the text is no border.
  const onderstreept = `1 1 0 rg\n300 582 170 60 re\nf\n${tekst}0 0 1 RG 1 w [] 0 d 302 626 m 340 626 l S\n`;
  assert.equal(randkleurVoorTekst(onderstreept, lijnkleurUitAp), null);
  assert.equal(randkleurVoorTekst('', lijnkleurUitAp), null);
});

test('an appearance without /Matrix that turns its text follows /Rotate', () => {
  // Another editor: no /Matrix, the whole rotation in a `cm`, /Rotate 90.
  const extra = { apHasRotationOp: true };
  assert.equal(tekstvakRotatie({ extra, annotRotatie: 90, paginaRotatie: 90 }), 0, 'upright on a rotated page');
  assert.equal(tekstvakRotatie({ extra, annotRotatie: 90, paginaRotatie: 0 }), -90, 'turned on an unrotated page');
  assert.equal(tekstvakRotatie({ extra, annotRotatie: 270, paginaRotatie: 0 }), 90);
  // Without /Rotate, or with content that turns nothing: unrotated, as before.
  assert.equal(tekstvakRotatie({ extra, annotRotatie: 0, paginaRotatie: 90 }), 0);
  assert.equal(tekstvakRotatie({ extra: { apHasRotationOp: false }, annotRotatie: 90, paginaRotatie: 0 }), 0);
  assert.equal(tekstvakRotatie({ extra: {}, annotRotatie: 90, paginaRotatie: 0 }), 0);
});

test('appearance-checksum accepteert alleen de exacte eigen dekkingskop uit oude saves', () => {
  const inhoud = 'q\n0.866025 -0.5 0.5 0.866025 0 0 cm\n0 0 100 40 re f\nQ\n';
  const metDekking = '/GSo gs\n' + inhoud;
  for (const vorm of [s => s, s => new TextEncoder().encode(s)]) {
    assert.equal(apSomKomtOvereen(vorm(metDekking), apSom(metDekking)), true);
    assert.equal(apSomKomtOvereen(vorm(metDekking), apSom(inhoud)), true);
    assert.equal(apSomKomtOvereen(vorm(metDekking), apSom(inhoud) + 0x80000000), true);
    assert.equal(apSomKomtOvereen(vorm(metDekking + '0 0 m'), apSom(inhoud)), false);
    assert.equal(apSomKomtOvereen(vorm('/Other gs\n' + inhoud), apSom(inhoud)), false);
    assert.equal(apSomKomtOvereen(vorm('/GSo gs\n'), apSom('')), false);
    assert.equal(apSomKomtOvereen(vorm(metDekking), null), false);
  }
  assert.equal(apSomKomtOvereen(null, 0), false);
});
