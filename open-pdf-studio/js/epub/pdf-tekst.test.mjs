import assert from 'node:assert/strict';
import test from 'node:test';
import { bouwElementen, runsVoorRegel, stijlVanFontNaam, naarXhtml, verwijderKopVoet, tekstVanXhtml } from './pdf-tekst.js';

// Een regel tekst op hoogte y (punten, van boven), lettergrootte h, vanaf x.
const regel = (text, y, { h = 12, x = 72, vet = false, cursief = false, link } = {}) => ({
  text, x, y, width: text.length * h * 0.5, height: h, vet, cursief, ...(link ? { link } : {}),
});
const pagina = (nummer, boxen, extra = {}) => ({ nummer, breedte: 595, hoogte: 842, boxen, ...extra });
const soorten = (r) => r.elementen.map((e) => e.soort);
const tekst = (e) => e.runs.map((r) => r.t).join('');

test('stijlVanFontNaam: vet en cursief uit de naam', () => {
  assert.deepEqual(stijlVanFontNaam('ABCDEF+Arial-BoldMT'), { vet: true, cursief: false });
  assert.deepEqual(stijlVanFontNaam('Times-BoldItalic'), { vet: true, cursief: true });
  assert.deepEqual(stijlVanFontNaam('Garamond-Oblique'), { vet: false, cursief: true });
  assert.deepEqual(stijlVanFontNaam('Helvetica'), { vet: false, cursief: false });
});

test('alinea\'s worden uit regels opgebouwd, een afbreekstreepje aan het eind van de regel valt weg', () => {
  const r = bouwElementen([pagina(1, [
    regel('Dit is de eerste regel van een lange op-', 200),
    regel('gedeelde alinea die verder gaat.', 214.4),
    regel('Een tweede alinea begint hier.', 262),
  ])]);
  assert.deepEqual(soorten(r), ['alinea', 'alinea']);
  assert.equal(tekst(r.elementen[0]), 'Dit is de eerste regel van een lange opgedeelde alinea die verder gaat.');
  assert.equal(tekst(r.elementen[1]), 'Een tweede alinea begint hier.');
});

test('een streepje voor een hoofdletter of cijfer blijft staan (samenstelling)', () => {
  const r = bouwElementen([pagina(1, [regel('de tekst staat in Noord-', 200), regel('Holland en verder.', 214.4)])]);
  assert.equal(tekst(r.elementen[0]), 'de tekst staat in Noord- Holland en verder.');
});

test('koppen worden herkend aan grootte; een kop over twee regels is één kop', () => {
  const r = bouwElementen([pagina(1, [
    regel('Een grote titel', 100, { h: 24 }),
    regel('Een tussenkop', 150, { h: 17 }),
    regel('Gewone tekst van het boek, een flinke zin met woorden.', 190),
    regel('En nog een regel erbij.', 204.4),
    regel('Een heel lange titel die over twee', 300, { h: 24 }),
    regel('regels loopt', 328, { h: 24 }),
    regel('Meer tekst na de kop, ook weer een zin.', 380),
  ])]);
  assert.deepEqual(soorten(r), ['kop', 'kop', 'alinea', 'kop', 'alinea']);
  assert.deepEqual(r.elementen.filter((e) => e.soort === 'kop').map((e) => e.niveau), [1, 2, 1]);
  assert.equal(tekst(r.elementen[3]), 'Een heel lange titel die over twee regels loopt');
  assert.deepEqual(r.elementen.filter((e) => e.soort === 'kop').map((e) => e.kopSleutel), ['k1', 'k2', 'k3']);
});

test('titels uit de bladwijzers maken van een gewone regel een kop met dat niveau', () => {
  const r = bouwElementen([pagina(1, [
    regel('Inleiding', 100), regel('Tekst van de inleiding, zin één.', 140), regel('Methode', 400), regel('Tekst van de methode, zin twee.', 440),
  ])], { koppen: [{ titel: 'Inleiding', niveau: 1 }, { titel: 'Methode', niveau: 2 }] });
  assert.deepEqual(soorten(r), ['kop', 'alinea', 'kop', 'alinea']);
  assert.deepEqual(r.elementen.filter((e) => e.soort === 'kop').map((e) => e.niveau), [1, 2]);
});

test('opsommingen worden lijstitems; een nieuwe alinea na witruimte', () => {
  const r = bouwElementen([pagina(1, [
    regel('Een lijst:', 100),
    regel('• eerste punt', 130),
    regel('• tweede punt dat wat langer is', 144.4),
    regel('Daarna gewone tekst.', 220),
  ])]);
  assert.deepEqual(soorten(r), ['alinea', 'lijstitem', 'lijstitem', 'alinea']);
  assert.equal(tekst(r.elementen[1]), 'eerste punt');
});

test('een alinea loopt door over een paginagrens? nee: elke pagina begint een nieuw element, met een paginaanker', () => {
  const r = bouwElementen([
    pagina(1, [regel('Eerste pagina met tekst die niet eindigt', 700)]),
    pagina(2, [regel('en op de tweede pagina doorgaat.', 100)]),
  ]);
  assert.equal(r.elementen[0].paginaStart, 1);
  assert.equal(r.elementen.at(-1).paginaStart, 2);
});

test('tabellen komen als tabel mee', () => {
  const r = bouwElementen([pagina(1, [
    regel('Naam', 100, { x: 72 }), regel('Prijs', 100, { x: 300 }),
    regel('Appel', 114.4, { x: 72 }), regel('1,00', 114.4, { x: 300 }),
    regel('Peer', 128.8, { x: 72 }), regel('2,00', 128.8, { x: 300 }),
  ])]);
  const tabel = r.elementen.find((e) => e.soort === 'tabel');
  assert.ok(tabel);
  assert.deepEqual(tabel.rijen[0], ['Naam', 'Prijs']);
});

test('afbeeldingen komen op hun plaats tussen de tekst', () => {
  const r = bouwElementen([pagina(1, [regel('Voor het plaatje.', 100), regel('Na het plaatje.', 400)], {
    afbeeldingen: [{ x: 72, y: 200, breedte: 300, hoogte: 150, naam: 'afb/p1-1.png' }],
  })]);
  assert.deepEqual(soorten(r), ['alinea', 'beeld', 'alinea']);
});

test('opmaak per stuk tekst: vet, cursief en links blijven bewaard', () => {
  const boxen = [
    { text: 'Gewoon ', x: 72, vet: false, cursief: false },
    { text: 'vet', x: 120, vet: true, cursief: false },
    { text: ' en ', x: 140, vet: false, cursief: false },
    { text: 'link', x: 170, vet: false, cursief: true, link: { url: 'https://example.org/' } },
  ];
  const runs = runsVoorRegel('Gewoon vet en link', boxen);
  assert.deepEqual(runs.map((r) => [r.t, r.vet, r.cursief, !!r.link]), [['Gewoon ', false, false, false], ['vet ', true, false, false], ['en ', false, false, false], ['link', false, true, true]]);
  // Past de tekst niet op de boxen, dan blijft er gewone tekst over.
  assert.deepEqual(runsVoorRegel('iets anders', boxen).map((r) => r.t), ['iets anders']);
});

test('naarXhtml: opgemaakte tekst, veilige links, paginaankers en de tekst zoals de lezer hem ziet', () => {
  const elementen = [
    { soort: 'kop', niveau: 1, kopSleutel: 'k1', paginaStart: 1, runs: [{ t: 'Titel & zo', vet: false, cursief: false }] },
    { soort: 'alinea', runs: [{ t: 'Gewoon ', vet: false, cursief: false }, { t: 'vet', vet: true, cursief: false }, { t: ' en ', vet: false, cursief: false },
      { t: 'extern', vet: false, cursief: false, link: { url: 'https://example.org/a?b=1&c=2' } }, { t: ' ', vet: false, cursief: false },
      { t: 'gevaar', vet: false, cursief: false, link: { url: 'javascript:alert(1)' } }, { t: ' ', vet: false, cursief: false },
      { t: 'intern', vet: false, cursief: false, link: { pagina: 4 } }] },
    { soort: 'lijstitem', runs: [{ t: 'punt', vet: false, cursief: false }], paginaStart: 2 },
    { soort: 'tabel', rijen: [['a', 'b']] },
    { soort: 'beeld', naam: 'afb/p1-1.png' },
  ];
  const r = naarXhtml(elementen, { hrefVoorPagina: (p) => `h002.xhtml#p${p}` });
  assert.match(r.html, /<h1 id="k1"><span id="p1"><\/span>Titel &amp; zo<\/h1>/);
  assert.match(r.html, /<strong>vet<\/strong>/);
  assert.match(r.html, /<a href="https:\/\/example.org\/a\?b=1&amp;c=2">extern<\/a>/);
  assert.ok(!/javascript/.test(r.html));
  assert.match(r.html, /<a href="h002.xhtml#p4">intern<\/a>/);
  assert.match(r.html, /<ul><li><span id="p2"><\/span>punt<\/li><\/ul>/);
  assert.match(r.html, /<table><tbody><tr><td>a<\/td><td>b<\/td><\/tr><\/tbody><\/table>/);
  assert.match(r.html, /<img src="afb\/p1-1.png" alt=""\/>/);
  assert.equal(r.tekst, 'Titel & zoGewoon vet en extern gevaar internpuntab');
  assert.equal(tekstVanXhtml(r.html), r.tekst, 'de tekst klopt met de tags weggehaald');
  assert.deepEqual([...r.paginaStart], [[1, 0], [2, r.tekst.indexOf('punt')]]);
});

test('terugkerende kop- en voetregels en paginanummers gaan eruit', () => {
  const p = (n) => ({ nummer: n, hoogte: 800, regels: [
    { tekst: 'Mijn boek', y: 20, bottom: 32 }, { tekst: String(n), y: 770, bottom: 782 },
    { tekst: `Echte tekst op pagina ${n}`, y: 300, bottom: 312 },
  ] });
  const paginas = [p(1), p(2), p(3), p(4)];
  const weg = verwijderKopVoet(paginas);
  assert.equal(weg, 8);
  assert.deepEqual(paginas[2].regels.map((r) => r.tekst), ['Echte tekst op pagina 3']);
});

test('lege invoer geeft een leeg boek, geen fout', () => {
  assert.deepEqual(bouwElementen([pagina(1, [])]).elementen, []);
});
