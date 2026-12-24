// Omtrek bewerken: een zijde evenwijdig verschuiven (#1380), meer hoekpunten
// tegelijk (#1381) en schalen met een kader (#1383).
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  verschuifZijde, zijdeGreepBij, zijdeMidden, verplaatsHoekpunten, hoekpuntenInKader,
  alleHoekpunten, hoekpuntOpPagina, schaalMetVak, vakGrepen, contourVan,
} from './contour-bewerken.js';
import { veelhoekUitPunten, veelhoekPuntenOpScherm } from './veelhoek-punten.js';
import { arcControlPoint } from './arc-points.js';

const P = (...xy) => xy.map(([x, y]) => ({ x, y }));
const bijna = (a, b, wat = '') => assert.ok(Math.abs(a - b) < 1e-6, `${wat} ${a} <> ${b}`);
const gelijk = (a, b) => { assert.equal(a.length, b.length); a.forEach((p, i) => { bijna(p.x, b[i].x, `x${i}`); bijna(p.y, b[i].y, `y${i}`); }); };
const rechthoek = P([0, 0], [40, 0], [40, 30], [0, 30]);
const vlak = (extra = {}) => ({ type: 'measureArea', points: rechthoek.map((p) => ({ ...p })), x: 0, y: 0, width: 40, height: 30, ...extra });
const veelhoek = (punten, extra = {}) => ({ type: 'polygon', ...veelhoekUitPunten(punten), ...extra });

test('de rechterzijde van 4 x 3 een eenheid naar rechts geeft 5 x 3', () => {
  const uit = verschuifZijde(vlak(), 'edge_move_0_1', 10, 7);
  gelijk(uit.points, P([0, 0], [50, 0], [50, 30], [0, 30]));
  assert.deepEqual([uit.x, uit.y, uit.width, uit.height], [0, 0, 50, 30]);
});

test('buurzijden houden hun richting, ook als ze schuin staan', () => {
  // Trapezium: de bovenzijde omhoog, de benen lopen door.
  const uit = verschuifZijde({ ...vlak(), points: P([10, 0], [30, 0], [40, 20], [0, 20]) }, 'edge_move_0_0', 0, -10);
  gelijk(uit.points, P([15, -10], [25, -10], [40, 20], [0, 20]));
});

test('de zijde stopt voordat zij of een buur verdwijnt', () => {
  const smal = verschuifZijde(vlak(), 'edge_move_0_1', -500, 0);
  assert.ok(smal.points[1].x > 0 && smal.points[1].x < 0.1);
  const top = verschuifZijde({ ...vlak(), points: P([10, 0], [30, 0], [40, 20], [0, 20]) }, 'edge_move_0_0', 0, -500);
  assert.ok(top.points[0].x < top.points[1].x && top.points[0].y > -21);
});

test('open polylijn: een eindzijde schuift aan haar vrije kant recht opzij', () => {
  const lijn = { type: 'polyline', points: P([0, 0], [40, 0], [40, 30]) };
  gelijk(verschuifZijde(lijn, 'edge_move_0_0', 3, 10).points, P([0, 10], [40, 10], [40, 30]));
  assert.equal(verschuifZijde(lijn, 'edge_move_0_2', 3, 10), null, 'een open lijn heeft geen sluitzijde');
});

test('een vrijwel evenwijdige buur laat het hoekpunt niet wegschieten', () => {
  const uit = verschuifZijde({ type: 'polyline', points: P([0, 0], [40, 0], [80, 0.2]) }, 'edge_move_0_0', 0, 10);
  gelijk(uit.points, P([0, 10], [40, 10], [80, 0.2]));
});

test('gedraaide veelhoek: de andere hoekpunten blijven op het scherm staan', () => {
  const v = veelhoek(rechthoek, { rotation: 30 });
  const voor = veelhoekPuntenOpScherm(v);
  const m = zijdeMidden(v, 'edge_move_0_1');
  const na = veelhoekPuntenOpScherm({ ...v, ...verschuifZijde(v, 'edge_move_0_1', -m.nx * 10, -m.ny * 10) });
  bijna(na[0].x, voor[0].x); bijna(na[3].y, voor[3].y);
  bijna(Math.hypot(na[1].x - na[0].x, na[1].y - na[0].y), 50);
  bijna((na[1].x - na[0].x) * (na[2].x - na[1].x) + (na[1].y - na[0].y) * (na[2].y - na[1].y), 0, 'rechte hoek');
});

test('de zijde van een gat verschuift het gat, een gebogen zijde doet niet mee', () => {
  const met = vlak({ holes: [P([10, 10], [20, 10], [20, 20], [10, 20])] });
  assert.equal(zijdeGreepBij(met, 20.5, 15, 1), 'edge_move_1_1');
  const uit = verschuifZijde(met, 'edge_move_1_1', 5, 0);
  gelijk(uit.holes[0], P([10, 10], [25, 10], [25, 20], [10, 20]));
  gelijk(uit.points, rechthoek);
  const boog = vlak(); boog.points[1].arc = true; boog.points[1].bulge = 0.2;
  assert.equal(zijdeGreepBij(boog, 20, 0.5, 1), null);
  assert.equal(verschuifZijde(boog, 'edge_move_0_0', 0, 5), null);
  assert.equal(zijdeGreepBij({ type: 'box', x: 0, y: 0, width: 5, height: 5 }, 0, 2, 1), null);
});

test('hoekpunten samen verplaatsen, ook van een gat en een gedraaide veelhoek', () => {
  const met = vlak({ holes: [P([10, 10], [20, 10], [20, 20])] });
  const uit = verplaatsHoekpunten(met, ['polyline_node_1', 'polyline_node_2', 'polyline_node_hole_0_0'], 5, -2);
  gelijk(uit.points, P([0, 0], [45, -2], [45, 28], [0, 30]));
  gelijk(uit.holes[0], P([15, 8], [20, 10], [20, 20]));
  assert.equal(uit.width, 45);
  const v = veelhoek(rechthoek, { rotation: 90 });
  const voor = veelhoekPuntenOpScherm(v);
  const na = veelhoekPuntenOpScherm({ ...v, ...verplaatsHoekpunten(v, ['polyline_node_0', 'polyline_node_1'], 6, 4) });
  gelijk(na, voor.map((p, i) => (i < 2 ? { x: p.x + 6, y: p.y + 4 } : p)));
});

test('een kader pakt de hoekpunten zoals ze op de pagina liggen', () => {
  const v = veelhoek(rechthoek, { rotation: 90 });
  const p = hoekpuntOpPagina(v, 'polyline_node_2');
  assert.deepEqual(hoekpuntenInKader(v, { x: p.x - 1, y: p.y - 1, width: 2, height: 2 }), ['polyline_node_2']);
  assert.equal(alleHoekpunten(vlak({ holes: [P([1, 1], [2, 1], [2, 2])] })).length, 7);
});

test('schalen met het kader: hoekgreep, zijgreep, gaten en label', () => {
  const met = vlak({ holes: [P([10, 10], [20, 10], [20, 20])], labelX: 20, labelY: 15 });
  const vrij = schaalMetVak(met, 'vak_br', 40, 15);
  gelijk(vrij.points, P([0, 0], [80, 0], [80, 45], [0, 45]));
  gelijk(vrij.holes[0], P([20, 15], [40, 15], [40, 30]));
  assert.deepEqual([vrij.labelX, vrij.labelY], [40, 22.5]);
  const vast = schaalMetVak(met, 'vak_br', 40, 0, { vasteVerhouding: true });
  assert.deepEqual([vast.width, vast.height], [80, 60]);
  const zij = schaalMetVak(met, 'vak_l', -40, 99);
  gelijk(zij.points, P([-40, 0], [40, 0], [40, 30], [-40, 30]));
  const midden = schaalMetVak(met, 'vak_br', 10, 0, { vanuitMidden: true });
  assert.deepEqual([midden.x, midden.width], [-10, 60]);
});

test('schalen van een gedraaide veelhoek houdt het hoekpunt ertegenover vast', () => {
  const v = veelhoek(rechthoek, { rotation: 30 });
  const voor = veelhoekPuntenOpScherm(v);
  const r = Math.PI / 6;
  const na = veelhoekPuntenOpScherm({ ...v, ...schaalMetVak(v, 'vak_br', 20 * Math.cos(r), 20 * Math.sin(r)) });
  bijna(na[0].x, voor[0].x); bijna(na[0].y, voor[0].y);
  bijna(Math.hypot(na[1].x - na[0].x, na[1].y - na[0].y), 60);
  bijna(Math.hypot(na[3].x - na[0].x, na[3].y - na[0].y), 30);
});

test('een boog schaalt mee: gelijkmatig precies, en het vak omvat hem', () => {
  const boog = vlak(); boog.points[1].arc = true; boog.points[1].bulge = -0.5;
  const oud = arcControlPoint(boog.points[0], boog.points[1]);
  const vak = vakGrepen(boog);
  bijna(vak.find((g) => g.type === 'vak_tl').y, -10);
  const uit = schaalMetVak(boog, 'vak_br', 40, 0, { vasteVerhouding: true });
  bijna(uit.points[1].bulge, -0.5);
  const nieuw = arcControlPoint(uit.points[0], uit.points[1]);
  bijna(nieuw.x, oud.x * 2); bijna(nieuw.y, -10 + (oud.y + 10) * 2);
  const breed = schaalMetVak(boog, 'vak_r', 40, 0);
  bijna(breed.points[1].bulge, -0.25);
});

test('een veelhoek zonder eigen punten en een rechthoek hebben geen omtrek', () => {
  assert.equal(contourVan({ type: 'polygon', x: 0, y: 0, width: 5, height: 5, sides: 6 }), null);
  assert.deepEqual(vakGrepen({ type: 'box', x: 0, y: 0, width: 5, height: 5 }), []);
});
