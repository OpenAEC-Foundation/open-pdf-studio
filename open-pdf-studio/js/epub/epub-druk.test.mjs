import assert from 'node:assert/strict';
import test from 'node:test';
import { kiesHoofdstukken, nummerNotities, maakDrukDocument, drukCss } from './epub-druk.js';

test('kiesHoofdstukken: boek, hoofdstuk en reeks (nummers vanaf 1, binnen het boek)', () => {
  assert.deepEqual(kiesHoofdstukken({ bereik: 'boek', huidig: 2, aantal: 4 }), [0, 1, 2, 3]);
  assert.deepEqual(kiesHoofdstukken({ bereik: 'hoofdstuk', huidig: 2, aantal: 4 }), [2]);
  assert.deepEqual(kiesHoofdstukken({ bereik: 'hoofdstuk', huidig: 9, aantal: 4 }), [3]);
  assert.deepEqual(kiesHoofdstukken({ bereik: 'reeks', huidig: 0, van: 2, tot: 3, aantal: 4 }), [1, 2]);
  assert.deepEqual(kiesHoofdstukken({ bereik: 'reeks', huidig: 0, van: 4, tot: 2, aantal: 4 }), [1, 2, 3], 'omgekeerde reeks wordt rechtgezet');
  assert.deepEqual(kiesHoofdstukken({ bereik: 'reeks', huidig: 0, van: 0, tot: 99, aantal: 3 }), [0, 1, 2], 'buiten het boek wordt begrensd');
  assert.deepEqual(kiesHoofdstukken({ bereik: 'boek', huidig: 0, aantal: 0 }), []);
});

test('nummerNotities: alleen met notitie, in tekstvolgorde, niet-gevonden doet niet mee', () => {
  const r = nummerNotities([
    { id: 'c', start: 30, notitie: 'derde' },
    { id: 'x', start: 5, notitie: '' },
    { id: 'a', start: 2, notitie: 'eerste' },
    { id: 'n', start: 1, notitie: 'kwijt', status: 'niet-gevonden' },
    { id: 'b', start: 10, notitie: 'tweede' },
  ]);
  assert.deepEqual(r.map((x) => [x.nr, x.aantekening.id]), [[1, 'a'], [2, 'b'], [3, 'c']]);
});

const hoofdstukken = [
  { kop: '<style>p{color:red}</style>', lichaam: '<p>Een <span class="epub-ann epub-ann-yellow epub-ann-highlight" data-ann="1">tekst</span><sup class="epub-noot">1</sup></p>', noten: [{ nr: 1, citaat: 'tekst <b>', notitie: 'let op & kijk' }] },
  { lichaam: '<p>Twee</p>' },
];

test('afdrukdocument: elk hoofdstuk een sectie, noten genummerd en veilig geschreven', () => {
  const html = maakDrukDocument({ titel: 'Boek "X"', taal: 'nl', hoofdstukken, notenKop: 'Notities' });
  assert.equal((html.match(/<section class="druk-hoofdstuk">/g) || []).length, 2);
  assert.match(html, /<html lang="nl">/);
  assert.match(html, /<title>Boek &quot;X&quot;<\/title>/);
  assert.match(html, /<li value="1"><blockquote>tekst &lt;b&gt;<\/blockquote>let op &amp; kijk<\/li>/);
  assert.match(html, /<h2>Notities<\/h2>/);
  assert.match(html, /<sup class="epub-noot">1<\/sup>/);
  assert.match(html, /Content-Security-Policy" content="default-src 'none'/);
  assert.ok(!/<script/i.test(html));
  assert.ok(html.indexOf('p{color:red}') < html.indexOf('@page'), 'de stijl van het boek komt vóór de afdrukstijl');
});

test('zonder noten geen notenblok', () => {
  const html = maakDrukDocument({ titel: 't', hoofdstukken: [{ lichaam: '<p>x</p>' }] });
  assert.ok(!html.includes('druk-noten">'));
});

test('afdrukstijl: zwart op wit, pagina-einde tussen hoofdstukken, marge en markeerkleuren', () => {
  const css = drukCss({ marge: 'smal' });
  assert.match(css, /@page \{ margin: 10mm; \}/);
  assert.match(drukCss({}), /@page \{ margin: 20mm; \}/);
  assert.match(css, /html, body \{ background: #ffffff !important; color: #000000 !important; \}/);
  assert.match(css, /\.druk-hoofdstuk \+ \.druk-hoofdstuk \{ break-before: page/);
  assert.match(css, /#druk img, #druk svg \{ max-width: 100% !important/);
  for (const k of ['yellow', 'green', 'blue', 'pink']) assert.match(css, new RegExp(`epub-ann-${k}\\.epub-ann-highlight`));
});

test('rtl en taal komen in het document', () => {
  assert.match(maakDrukDocument({ titel: 't', taal: 'ar', rtl: true, hoofdstukken: [] }), /<html lang="ar" dir="rtl">/);
});
