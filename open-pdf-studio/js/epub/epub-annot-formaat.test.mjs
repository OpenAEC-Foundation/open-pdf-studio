import assert from 'node:assert/strict';
import test from 'node:test';
import { BESTAND, maakAantekening, naarDocument, serialiseer, parseer, kopieer, maakId } from './epub-annot-formaat.js';

const basis = (extra = {}) => maakAantekening({
  id: 'urn:uuid:1', pad: 'OEBPS/tekst/h1.xhtml', spine: 0, start: 10, einde: 15, citaat: 'hallo', voor: 'zeg ', na: ' daar',
  kleur: 'green', soort: 'highlight', notitie: '', auteur: 'Kim', gemaakt: '2026-01-01T10:00:00.000Z', gewijzigd: '2026-01-02T10:00:00.000Z', ...extra,
});

test('het bestand heet zoals het formaat zegt', () => {
  assert.equal(BESTAND, 'META-INF/org.openaec.annotations.json');
});

test('serialiseren: W3C-achtige vorm met positie- en citaatselector', () => {
  const d = naarDocument([basis(), basis({ id: 'urn:uuid:2', notitie: 'let op', soort: 'note' })], { boekId: 'urn:isbn:1', titel: 'Boek' });
  assert.equal(d.version, 1);
  assert.deepEqual(d.book, { identifier: 'urn:isbn:1', title: 'Boek' });
  const [a, b] = d.annotations;
  assert.equal(a.motivation, 'highlighting');
  assert.equal(a.body, undefined);
  assert.deepEqual(a.target.selector, [
    { type: 'TextPositionSelector', start: 10, end: 15 },
    { type: 'TextQuoteSelector', exact: 'hallo', prefix: 'zeg ', suffix: ' daar' },
  ]);
  assert.equal(a.target.source, 'OEBPS/tekst/h1.xhtml');
  assert.equal(a['opds:color'], 'green');
  assert.deepEqual(a.creator, { type: 'Person', name: 'Kim' });
  assert.equal(b.motivation, 'commenting');
  assert.deepEqual(b.body, { type: 'TextualBody', value: 'let op', format: 'text/plain' });
  assert.equal(b['opds:kind'], 'note');
});

test('rondreis: schrijven en weer lezen geeft dezelfde aantekeningen', () => {
  const lijst = [basis(), basis({ id: 'urn:uuid:2', start: 20, einde: 25, citaat: 'wereld', notitie: 'mooi', soort: 'underline', kleur: 'pink' })];
  const gelezen = parseer(serialiseer(lijst, { boekId: 'b', titel: 't' }), { spineVan: (p) => (p === 'OEBPS/tekst/h1.xhtml' ? 0 : -1) });
  assert.equal(gelezen.overgeslagen, 0);
  assert.equal(gelezen.boekId, 'b');
  assert.equal(gelezen.versie, 1);
  assert.deepEqual(gelezen.annotaties, lijst);
});

test('onbekende velden blijven bewaard, op elk niveau', () => {
  const bron = JSON.stringify({
    '@context': 'x', type: 'AnnotationCollection', version: 1, book: { identifier: 'b', title: 't', uitgever: 'U' },
    toekomst: { a: 1 },
    annotations: [{
      id: 'urn:uuid:9', type: 'Annotation', motivation: 'commenting', 'opds:color': 'blue', 'opds:kind': 'note',
      body: { type: 'TextualBody', value: 'n', language: 'nl' },
      target: { source: 'a.xhtml', scope: 'x', selector: [
        { type: 'TextPositionSelector', start: 1, end: 3 }, { type: 'TextQuoteSelector', exact: 'ab', prefix: '', suffix: '' },
        { type: 'CssSelector', value: '#x' },
      ] },
      label: 'van een ander programma',
    }],
  });
  const gelezen = parseer(bron);
  assert.deepEqual(gelezen.extra, { toekomst: { a: 1 } });
  const uit = JSON.parse(serialiseer(gelezen.annotaties, { boekId: gelezen.boekId, titel: gelezen.titel, extra: gelezen.extra }));
  assert.deepEqual(uit.toekomst, { a: 1 });
  const a = uit.annotations[0];
  assert.equal(a.label, 'van een ander programma');
  assert.equal(a.body.language, 'nl');
  assert.equal(a.target.scope, 'x');
  assert.deepEqual(a.target.selector.at(-1), { type: 'CssSelector', value: '#x' });
});

test('kapotte invoer geeft geen fout: onleesbare aantekeningen worden geteld', () => {
  assert.deepEqual(parseer('geen json').annotaties, []);
  assert.deepEqual(parseer('[]').annotaties, []);
  const r = parseer(JSON.stringify({ version: 1, annotations: [null, { target: {} }, { target: { source: 'a', selector: [{ type: 'TextQuoteSelector', exact: 'x' }] } }] }));
  assert.equal(r.annotaties.length, 1);
  assert.equal(r.overgeslagen, 2);
  assert.equal(r.annotaties[0].einde, 1, 'positie volgt uit het citaat als de positieselector ontbreekt');
});

test('ongeldige kleur of soort valt terug op de standaard', () => {
  const a = maakAantekening({ pad: 'a', start: 0, einde: 1, kleur: 'paars', soort: 'tekening' });
  assert.equal(a.kleur, 'yellow');
  assert.equal(a.soort, 'highlight');
  assert.match(maakId(), /^urn:uuid:[0-9a-f-]{36}$/);
});

test('kopieer maakt een diepe kopie', () => {
  const l = [basis({ extra: { x: { y: 1 } } })];
  const k = kopieer(l);
  k[0].extra.x.y = 2;
  assert.equal(l[0].extra.x.y, 1);
});
