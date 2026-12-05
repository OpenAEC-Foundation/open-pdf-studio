// Draaiing van punten die een ander programma niet zelf draaide (#1330):
// pure functies van vreemde-draaiing.js.

import assert from 'node:assert/strict';
import test from 'node:test';
import {
  na, pasToe, beginCm, appearanceNaarPagina, draaihoek, kiesGeometrieDraaiing, metGeometrieTransform,
  overschot, draaiingOmMidden,
} from './vreemde-draaiing.js';

const bijna = (a, b, wat, tol = 1e-6) => assert.ok(Math.abs(a - b) <= tol, `${wat}: ${a} i.p.v. ${b}`);
const GRAD = Math.PI / 180;
const draai = (h) => [Math.cos(h * GRAD), Math.sin(h * GRAD), -Math.sin(h * GRAD), Math.cos(h * GRAD), 0, 0];

test('na: eerst de eerste matrix, dan de tweede', () => {
  const m = na([1, 0, 0, 1, 10, 0], draai(90));
  const [x, y] = pasToe(m, 0, 0);
  bijna(x, 0, 'x'); bijna(y, 10, 'y');
});

test('beginCm: de cm vóór de eerste tekenopdracht, niet een die al gesloten is', () => {
  assert.deepEqual(beginCm('q 1 0 0 1 5 6 cm 0 0 m 10 10 l S Q'), [1, 0, 0, 1, 5, 6]);
  assert.deepEqual(beginCm('q 2 0 0 2 0 0 cm Q 0 0 m S'), [1, 0, 0, 1, 0, 0]);
  // Twee cm's na elkaar: de tweede werkt eerst op de punten.
  const m = beginCm('1 0 0 1 100 0 cm 0 1 -1 0 0 0 cm 0 0 10 10 re f');
  const [x, y] = pasToe(m, 1, 0);
  bijna(x, 100, 'x'); bijna(y, 1, 'y');
  // Een cm voor tekst of een beeld hoort daarbij, niet bij het pad.
  assert.deepEqual(beginCm('q 0 1 -1 0 50 50 cm BT /F1 9 Tf (a) Tj ET Q 0 0 m 5 5 l S'), [1, 0, 0, 1, 0, 0]);
  assert.deepEqual(beginCm('0 0 1 RG /GS0 gs 3 w 0 0 m 5 5 l S'), [1, 0, 0, 1, 0, 0]);
});

test('appearanceNaarPagina: /BBox door /Matrix, de omhullende op /Rect', () => {
  // Een /BBox van 100×20 een kwartslag gedraaid wordt 20×100, op /Rect gelegd.
  const T = appearanceNaarPagina({ rect: [200, 300, 220, 400], bbox: [0, 0, 100, 20], matrix: draai(90) });
  const [x, y] = pasToe(T, 0, 0);
  bijna(x, 220, 'hoek x'); bijna(y, 300, 'hoek y');
  bijna(draaihoek(T), 90, 'hoek');
});

test('draaihoek: alleen een draaiing zonder scheefstand of spiegeling', () => {
  bijna(draaihoek(draai(-30)), -30, 'hoek');
  assert.equal(draaihoek([1, 0, 0, -1, 0, 0]), null, 'spiegeling');
  assert.equal(draaihoek([1, 0.5, 0, 1, 0, 0]), null, 'scheef');
});

const ZIGZAG = [100, 600, 160, 600, 175, 630, 190, 570, 205, 600, 260, 600];

test('kiesGeometrieDraaiing: de draaiing uit de appearance als de punten daarmee in /Rect vallen', () => {
  const R = na(na([1, 0, 0, 1, -180, -600], draai(45)), [1, 0, 0, 1, 180, 600]);
  const gedraaid = [];
  for (let i = 0; i < ZIGZAG.length; i += 2) gedraaid.push(...pasToe(R, ZIGZAG[i], ZIGZAG[i + 1]));
  const xs = gedraaid.filter((_, i) => i % 2 === 0), ys = gedraaid.filter((_, i) => i % 2 === 1);
  const rect = [Math.min(...xs) - 2, Math.min(...ys) - 2, Math.max(...xs) + 2, Math.max(...ys) + 2];
  const k = kiesGeometrieDraaiing({ punten: ZIGZAG, rect, ap: R, lijndikte: 2 });
  assert.ok(k, 'draaiing gevonden');
  bijna(k.hoek, 45, 'hoek');
  // Een appearance die iets anders tekent dan de punten: niet gebruiken.
  assert.equal(kiesGeometrieDraaiing({ punten: ZIGZAG, rect, ap: na(R, [1, 0, 0, 1, 300, 0]), lijndikte: 2 }), null);
  // Geen draaiing in de appearance (de app zelf): niets.
  assert.equal(kiesGeometrieDraaiing({ punten: gedraaid, rect, ap: [1, 0, 0, 1, 0, 0], lijndikte: 2 }), null);
});

test('kiesGeometrieDraaiing: /Rotate alleen als /Rect bij de gedraaide punten past, nooit twee keer', () => {
  const veelhoek = [320, 560, 420, 560, 420, 620, 370, 650, 320, 620];
  const M = draaiingOmMidden(veelhoek, [0, 0, 0, 0], 30);
  const gedraaid = [];
  for (let i = 0; i < veelhoek.length; i += 2) gedraaid.push(...pasToe(M, veelhoek[i], veelhoek[i + 1]));
  const xs = gedraaid.filter((_, i) => i % 2 === 0), ys = gedraaid.filter((_, i) => i % 2 === 1);
  const rect = [Math.min(...xs) - 1, Math.min(...ys) - 1, Math.max(...xs) + 1, Math.max(...ys) + 1];
  const k = kiesGeometrieDraaiing({ punten: veelhoek, rect, rotate: 30, lijndikte: 1 });
  assert.ok(k, 'draaiing uit /Rotate');
  bijna(k.hoek, 30, 'hoek');
  const terug = [];
  for (let i = 0; i < veelhoek.length; i += 2) terug.push(...pasToe(k.matrix, veelhoek[i], veelhoek[i + 1]));
  assert.ok(overschot(terug, rect) <= 1, 'punten in /Rect');
  // Punten die al gedraaid zijn, met de hoek ook in /Rotate: blijven staan.
  assert.equal(kiesGeometrieDraaiing({ punten: gedraaid, rect, rotate: 30, lijndikte: 1 }), null);
  // /Rotate gelijk aan wat al te zien is (geen hoek): niets.
  assert.equal(kiesGeometrieDraaiing({ punten: gedraaid, rect, rotate: 0, lijndikte: 1 }), null);
});

test('metGeometrieTransform: /Vertices, /InkList en /L mee, de rest onaangeroerd', () => {
  const m = [1, 0, 0, 1, 10, 20];
  const { annot, extraColors } = metGeometrieTransform(
    { vertices: new Float32Array([0, 0, 1, 1]), inkLists: [[0, 0, 2, 2]], lineCoordinates: [0, 0, 3, 3], rect: [0, 0, 5, 5] },
    { geometrieTransform: m, lineCoords: [0, 0, 3, 3], ic: '#ff0000' });
  assert.deepEqual(annot.vertices, [10, 20, 11, 21]);
  assert.deepEqual(annot.inkLists, [[10, 20, 12, 22]]);
  assert.deepEqual(annot.lineCoordinates, [10, 20, 13, 23]);
  assert.deepEqual(annot.rect, [0, 0, 5, 5]);
  assert.deepEqual(extraColors.lineCoords, [10, 20, 13, 23]);
  assert.equal(extraColors.ic, '#ff0000');
});
