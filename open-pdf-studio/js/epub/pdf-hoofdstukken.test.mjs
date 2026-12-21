import assert from 'node:assert/strict';
import test from 'node:test';
import { splitsHoofdstukken, hoofdstukBestand, kopTekst } from './pdf-hoofdstukken.js';

const label = { voorwerk: 'Voorwerk', paginas: (a, b) => `Pagina ${a}–${b}` };
const al = (pagina, t = 'tekst') => ({ soort: 'alinea', pagina, runs: [{ t, vet: false, cursief: false }] });
const kop = (pagina, t, niveau = 1) => ({ soort: 'kop', niveau, pagina, kopSleutel: `k${pagina}${niveau}`, runs: [{ t, vet: false, cursief: false }] });
const paginas = (n) => Array.from({ length: n }, (_, i) => i + 1);

test('hoofdstukken bij de bladwijzers op het hoogste niveau; de inhoudsopgave volgt', () => {
  const elementen = [al(1, 'omslag'), kop(2, 'Een'), al(2), al(3), kop(4, 'Twee'), al(5), al(6)];
  const bladwijzers = [
    { id: 'a', title: 'Hoofdstuk Een', page: 2, parentId: null },
    { id: 'b', title: 'Paragraaf 1.1', page: 3, parentId: 'a' },
    { id: 'c', title: 'Hoofdstuk Twee', page: 4, parentId: null },
  ];
  const r = splitsHoofdstukken(elementen, { bladwijzers, aantalPaginas: 6, paginaNummers: paginas(6), titel: 'Boek', label });
  assert.equal(r.soort, 'bladwijzers');
  assert.deepEqual(r.hoofdstukken.map((h) => [h.titel, h.vanPagina, h.totPagina]), [['Voorwerk', 1, 1], ['Hoofdstuk Een', 2, 3], ['Hoofdstuk Twee', 4, 6]]);
  assert.deepEqual(r.toc.map((t) => [t.titel, t.hoofdstuk]), [['Voorwerk', 0], ['Hoofdstuk Een', 1], ['Hoofdstuk Twee', 2]]);
  assert.deepEqual(r.toc[1].kinderen.map((k) => [k.titel, k.hoofdstuk, k.anker]), [['Paragraaf 1.1', 1, 'p3']]);
  assert.equal(r.hoofdstukken[1].elementen.length, 3);
});

test('zonder voorwerk begint het eerste hoofdstuk op de eerste pagina', () => {
  const bw = [{ id: 'a', title: 'A', page: 1, parentId: null }, { id: 'b', title: 'B', page: 3, parentId: null }];
  const r = splitsHoofdstukken([al(1), al(2), al(3)], { bladwijzers: bw, aantalPaginas: 3, paginaNummers: [1, 2, 3], titel: 'T', label });
  assert.deepEqual(r.hoofdstukken.map((h) => h.titel), ['A', 'B']);
});

test('twee bladwijzers op dezelfde pagina geven één hoofdstuk', () => {
  const bw = [{ id: 'a', title: 'A', page: 1, parentId: null }, { id: 'b', title: 'B', page: 1, parentId: null }, { id: 'c', title: 'C', page: 2, parentId: null }];
  const r = splitsHoofdstukken([al(1), al(2)], { bladwijzers: bw, aantalPaginas: 2, paginaNummers: [1, 2], titel: 'T', label });
  assert.equal(r.hoofdstukken.length, 2);
});

test('zonder bladwijzers: splitsen bij de koppen van niveau 1; niveau 2 komt in de inhoudsopgave', () => {
  const elementen = [al(1, 'intro'), kop(1, 'Eerste'), al(1), kop(2, 'Deel', 2), al(2), kop(3, 'Tweede'), al(3)];
  const r = splitsHoofdstukken(elementen, { aantalPaginas: 3, paginaNummers: [1, 2, 3], titel: 'Boek', label });
  assert.equal(r.soort, 'koppen');
  assert.deepEqual(r.hoofdstukken.map((h) => h.titel), ['Voorwerk', 'Eerste', 'Tweede']);
  assert.deepEqual(r.toc[1].kinderen.map((k) => [k.titel, k.anker]), [['Deel', 'k22']]);
});

test('zonder bladwijzers en koppen: elke N pagina\'s een hoofdstuk', () => {
  const elementen = paginas(25).map((p) => al(p));
  const r = splitsHoofdstukken(elementen, { aantalPaginas: 25, paginaNummers: paginas(25), titel: 'Boek', label, perN: 10 });
  assert.equal(r.soort, 'paginas');
  assert.deepEqual(r.hoofdstukken.map((h) => h.titel), ['Pagina 1–10', 'Pagina 11–20', 'Pagina 21–25']);
  assert.deepEqual(r.toc.map((t) => t.hoofdstuk), [0, 1, 2]);
});

test('een kort document zonder structuur is één hoofdstuk', () => {
  const r = splitsHoofdstukken([al(1), al(2)], { aantalPaginas: 2, paginaNummers: [1, 2], titel: 'Boek', label });
  assert.equal(r.soort, 'enkel');
  assert.equal(r.hoofdstukken[0].titel, 'Boek');
});

test('een paginabereik dat niet bij 1 begint werkt ook', () => {
  const bw = [{ id: 'a', title: 'A', page: 5, parentId: null }, { id: 'b', title: 'B', page: 7, parentId: null }];
  const r = splitsHoofdstukken([al(5), al(6), al(7)], { bladwijzers: bw, aantalPaginas: 10, paginaNummers: [5, 6, 7], titel: 'T', label });
  assert.deepEqual(r.hoofdstukken.map((h) => [h.vanPagina, h.totPagina]), [[5, 6], [7, 7]]);
});

test('hulpfuncties', () => {
  assert.equal(hoofdstukBestand(0), 'tekst/h001.xhtml');
  assert.equal(hoofdstukBestand(11), 'tekst/h012.xhtml');
  assert.equal(kopTekst(kop(1, '  Een  \n titel ')), 'Een titel');
});

test('een titel die steeds terugkomt (omslag, titelpagina, lopende kop) maakt maar één hoofdstuk', () => {
  const elementen = [kop(1, 'Rapport'), al(1), kop(2, 'Rapport'), al(2), kop(3, 'Inleiding'), al(3), kop(5, 'Uitgangspunten'), al(5), kop(6, 'Rapport'), al(6)];
  const r = splitsHoofdstukken(elementen, { aantalPaginas: 6, paginaNummers: paginas(6), titel: 'Boek', label });
  assert.equal(r.soort, 'koppen');
  assert.deepEqual(r.hoofdstukken.map((h) => h.titel), ['Rapport', 'Inleiding', 'Uitgangspunten']);
});

test('zonder bladwijzers en koppen van niveau 1: de naam van een stuk is zijn eerste kop, anders de pagina\'s', () => {
  const elementen = paginas(25).map((p) => (p === 12 ? kop(p, 'Een tussenkop', 2) : al(p)));
  const r = splitsHoofdstukken(elementen, { aantalPaginas: 25, paginaNummers: paginas(25), titel: 'Boek', label, perN: 10 });
  assert.deepEqual(r.hoofdstukken.map((h) => h.titel), ['Pagina 1–10', 'Een tussenkop', 'Pagina 21–25']);
});
