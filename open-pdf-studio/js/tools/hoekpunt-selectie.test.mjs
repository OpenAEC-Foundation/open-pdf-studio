// Aangewezen hoekpunten van een vorm (#1381).
import test from 'node:test';
import assert from 'node:assert/strict';
import { gekozenHoekpunten, isHoekpuntGekozen, kiesHoekpunten, wisselHoekpunt, wisHoekpunten } from './hoekpunt-selectie.js';

const vorm = (id, n = 4) => ({ id, points: Array.from({ length: n }, (_, i) => ({ x: i, y: 0 })) });

test('wisselen, erbij kiezen en wissen', () => {
  const a = vorm('a');
  wisselHoekpunt(a, 'polyline_node_0');
  wisselHoekpunt(a, 'polyline_node_2');
  assert.deepEqual(gekozenHoekpunten(a), ['polyline_node_0', 'polyline_node_2']);
  wisselHoekpunt(a, 'polyline_node_0');
  assert.equal(isHoekpuntGekozen(a, 'polyline_node_0'), false);
  kiesHoekpunten(a, ['polyline_node_3'], { erbij: true });
  assert.deepEqual(gekozenHoekpunten(a), ['polyline_node_2', 'polyline_node_3']);
  kiesHoekpunten(a, ['polyline_node_1']);
  assert.deepEqual(gekozenHoekpunten(a), ['polyline_node_1']);
  assert.equal(wisHoekpunten(), true);
  assert.equal(wisHoekpunten(), false);
});

test('hoort bij een vorm en vervalt als het aantal hoekpunten verandert', () => {
  const a = vorm('a');
  kiesHoekpunten(a, ['polyline_node_1']);
  assert.deepEqual(gekozenHoekpunten(vorm('b')), []);
  assert.deepEqual(gekozenHoekpunten(vorm('a', 5)), []);
  assert.deepEqual(gekozenHoekpunten({ ...a, holes: [[{ x: 0, y: 0 }]] }), []);
  assert.equal(wisHoekpunten(vorm('b')), false);
});
