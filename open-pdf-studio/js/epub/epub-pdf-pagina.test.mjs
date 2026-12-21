import assert from 'node:assert/strict';
import test from 'node:test';
import { PAPIER, paginaMaten, bepaalPaginaGrenzen, paginaVan, naarPdfPunt, naarPdfRechthoek, eerstePaginas, mmNaarPt, pxNaarPt } from './epub-pdf-pagina.js';

const dichtbij = (a, b, m = 0.01) => assert.ok(Math.abs(a - b) < m, `${a} ≈ ${b}`);

test('papierformaten en marges: A4 met 20 mm marge', () => {
  const m = paginaMaten({ papier: 'A4', marge: 'normaal' });
  dichtbij(m.breedtePt, 595.28);
  dichtbij(m.margePt, mmNaarPt(20));
  dichtbij(m.inhoudBreedtePt, 595.28 - 2 * mmNaarPt(20));
  assert.equal(m.inhoudBreedtePx, Math.floor((595.28 - 2 * mmNaarPt(20)) / 0.75));
  assert.ok(paginaMaten({ marge: 'smal' }).inhoudBreedtePx > m.inhoudBreedtePx);
  assert.deepEqual([paginaMaten({ papier: 'Letter' }).breedtePt, paginaMaten({ papier: 'Letter' }).hoogtePt], PAPIER.Letter);
  assert.equal(paginaMaten({ papier: 'onbekend' }).breedtePt, PAPIER.A4[0], 'onbekend papier valt terug op A4');
  dichtbij(pxNaarPt(96), 72);
});

const regels = (n, hoogte = 20) => Array.from({ length: n }, (_, i) => ({ top: i * hoogte, bottom: i * hoogte + hoogte }));

test('paginagrenzen: regels van 20 px op pagina\'s van 100 px', () => {
  assert.deepEqual(bepaalPaginaGrenzen(regels(12), 100), [0, 100, 200]);
  assert.deepEqual(bepaalPaginaGrenzen(regels(5), 100), [0]);
  assert.deepEqual(bepaalPaginaGrenzen([], 100), [0]);
});

test('een regel wordt nooit doorgesneden: de grens gaat naar boven de regel', () => {
  const items = [...regels(4), { top: 80, bottom: 120 }, { top: 120, bottom: 140 }];
  items.splice(3, 1); // de vierde regel (60-80) blijft, de hoge regel 80-120 valt over de grens 100
  const starts = bepaalPaginaGrenzen(items, 100);
  assert.equal(starts[1], 80);
});

test('naast elkaar liggende elementen (tabelcellen) worden ook niet doorgesneden', () => {
  const items = [{ top: 0, bottom: 90 }, { top: 70, bottom: 130 }, { top: 70, bottom: 85 }, { top: 130, bottom: 160 }];
  const starts = bepaalPaginaGrenzen(items, 100);
  assert.equal(starts[1], 70);
});

test('een element dat hoger is dan een pagina wordt wel doorgesneden', () => {
  const starts = bepaalPaginaGrenzen([{ top: 0, bottom: 20 }, { top: 20, bottom: 320 }], 100);
  assert.deepEqual(starts, [0, 20, 120, 220]);
});

test('paginaVan en omrekenen naar PDF-punten', () => {
  const maten = paginaMaten({ papier: 'A4', marge: 'normaal' });
  const starts = [0, 500, 1000];
  assert.equal(paginaVan(starts, 0), 0);
  assert.equal(paginaVan(starts, 499.9), 0);
  assert.equal(paginaVan(starts, 500), 1);
  assert.equal(paginaVan(starts, 4000), 2);
  const p = naarPdfPunt({ x: 100, y: 650 }, starts, maten);
  assert.equal(p.pagina, 1);
  dichtbij(p.x, maten.margePt + 75);
  dichtbij(p.y, maten.hoogtePt - maten.margePt - 112.5);
  const r = naarPdfRechthoek({ x: 0, y: 10, breedte: 200, hoogte: 20 }, starts, maten);
  assert.equal(r.pagina, 0);
  dichtbij(r.rect[2] - r.rect[0], 150);
  dichtbij(r.rect[3] - r.rect[1], 15);
});

test('eerste pagina per hoofdstuk', () => {
  assert.deepEqual(eerstePaginas([3, 1, 0, 2]), [0, 3, 4, 5]);
});
