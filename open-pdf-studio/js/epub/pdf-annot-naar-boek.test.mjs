import assert from 'node:assert/strict';
import test from 'node:test';
import { dichtstbijzijndeKleur, tekstOnderRechthoeken, vindTekst, markeringenNaarAantekeningen } from './pdf-annot-naar-boek.js';

const box = (text, x, y, w = 40, h = 12) => ({ text, x, y, width: w, height: h });

test('kleuren: de dichtstbijzijnde van de vier, geel als er geen kleur is', () => {
  assert.equal(dichtstbijzijndeKleur([255, 255, 0]), 'yellow');
  assert.equal(dichtstbijzijndeKleur([0, 255, 0]), 'green');
  assert.equal(dichtstbijzijndeKleur([100, 180, 255]), 'blue');
  assert.equal(dichtstbijzijndeKleur([255, 105, 180]), 'pink');
  assert.equal(dichtstbijzijndeKleur(null), 'yellow');
});

test('tekst onder een markering: de boxen waarvan het midden erin valt, in leesvolgorde', () => {
  const boxen = [box('de', 72, 100), box('zee', 120, 100), box('is', 170, 100), box('groot', 72, 114)];
  assert.equal(tekstOnderRechthoeken(boxen, [{ x: 118, y: 99, breedte: 100, hoogte: 14 }]), 'zee is');
  assert.equal(tekstOnderRechthoeken(boxen, [{ x: 70, y: 99, breedte: 150, hoogte: 30 }]), 'de zee is groot');
  assert.equal(tekstOnderRechthoeken(boxen, [{ x: 400, y: 400, breedte: 10, hoogte: 10 }]), '');
});

test('een box die een hele regel is: alleen het stuk onder de markering, op hele woorden', () => {
  const regel = box('The old lighthouse stood on a cliff above the sea', 72, 100, 280, 12);
  // markering over "lighthouse stood" (ongeveer 8 tot 24 van 50 tekens)
  const x1 = 72 + 280 * (8 / 50);
  const x2 = 72 + 280 * (24 / 50);
  assert.equal(tekstOnderRechthoeken([regel], [{ x: x1, y: 98, breedte: x2 - x1, hoogte: 14 }]), 'lighthouse stood');
  // de hele regel
  assert.equal(tekstOnderRechthoeken([regel], [{ x: 60, y: 98, breedte: 400, hoogte: 14 }]), 'The old lighthouse stood on a cliff above the sea');
});

test('vindTekst: bij voorkeur op de pagina, anders in het hele hoofdstuk, ook over afbreking heen', () => {
  const t = 'zee op pagina een. Daarna kwam de zee weer, en nog een zee.';
  assert.deepEqual(vindTekst(t, 'zee', { vanaf: 20, tot: 50 }), { start: 34, einde: 37 });
  assert.deepEqual(vindTekst(t, 'Daarna kwam'), { start: 19, einde: 30 });
  assert.equal(vindTekst(t, 'bestaat niet'), null);
  assert.deepEqual(vindTekst('een opge deeld woord', 'opge- deeld'), { start: 4, einde: 14 });
});

test('markeringen worden aantekeningen met de notitie; wat niet te vinden is wordt geteld', () => {
  const hoofdstuk = { pad: 'OEBPS/tekst/h001.xhtml', spine: 0, vanPagina: 1, totPagina: 2, tekst: 'Kop' + 'De zee is groot en blauw.' + 'Tweede pagina met een bijzondere zin.', paginaStart: new Map([[1, 0], [2, 28]]) };
  const boxen = new Map([
    [1, [box('zee', 90, 100), box('is', 130, 100), box('groot', 160, 100)]],
    [2, [box('bijzondere', 100, 100), box('zin.', 160, 100)]],
  ]);
  const r = markeringenNaarAantekeningen([
    { pagina: 1, soort: 'highlight', kleur: [255, 255, 0], notitie: 'mooi', auteur: 'Kim', rects: [{ x: 88, y: 98, breedte: 120, hoogte: 16 }] },
    { pagina: 2, soort: 'underline', kleur: null, notitie: '', rects: [{ x: 98, y: 98, breedte: 100, hoogte: 16 }] },
    { pagina: 2, soort: 'highlight', kleur: null, notitie: 'weg', rects: [{ x: 500, y: 500, breedte: 10, hoogte: 10 }] },
  ], boxen, [hoofdstuk], { auteur: 'Standaard' });
  assert.equal(r.gemist, 1);
  assert.equal(r.aantekeningen.length, 2);
  const [a, b] = r.aantekeningen;
  assert.equal(a.citaat, 'zee is groot');
  assert.equal(a.notitie, 'mooi');
  assert.equal(a.auteur, 'Kim');
  assert.equal(hoofdstuk.tekst.slice(a.start, a.einde), 'zee is groot');
  assert.equal(b.soort, 'underline');
  assert.equal(b.citaat, 'bijzondere zin.');
  assert.equal(b.auteur, 'Standaard');
  assert.equal(b.pad, 'OEBPS/tekst/h001.xhtml');
});
