// The arc size of a cloud and the cloud border of a polygon (#1334).
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  begrensBoog, eigenBoog, boogRechteWolk, boogVrijeWolk, isWolkVeelhoek, heeftWolkrand,
  getoondeBoog, buitenom, aantalBogen, WOLK_BOOG_MIN, WOLK_BOOG_MAX,
} from './wolk-boog.js';
import { buildCloudPolylinePath } from './rendering/shapes.js';
import { cloudPolyOutlinePts } from '../pdf/saver/appearance-vectors.js';

test('without an own arc size the clouds keep the sizes they had', () => {
  assert.equal(boogRechteWolk({ type: 'cloud' }), 15);
  assert.equal(boogRechteWolk({ type: 'cloud', cloudIntensity: 1 }), 9);
  assert.equal(boogRechteWolk({ type: 'cloud', cloudIntensity: 2 }), 15);
  assert.equal(boogVrijeWolk({ type: 'cloudPolyline' }), 18);
  assert.equal(eigenBoog({}), null);
});

test('an own arc size wins and stays within its limits', () => {
  assert.equal(boogRechteWolk({ cloudArcSize: 30, cloudIntensity: 1 }), 30);
  assert.equal(boogVrijeWolk({ cloudArcSize: 6 }), 6);
  assert.equal(begrensBoog(0.1), WOLK_BOOG_MIN);
  assert.equal(begrensBoog(1e6), WOLK_BOOG_MAX);
  for (const fout of [0, -4, NaN, 'x', null, undefined]) assert.equal(begrensBoog(fout), null, String(fout));
  assert.equal(begrensBoog('12.5'), 12.5);
});

test('which annotations have a cloud outline', () => {
  assert.equal(heeftWolkrand({ type: 'cloud' }), true);
  assert.equal(heeftWolkrand({ type: 'cloudPolyline' }), true);
  assert.equal(heeftWolkrand({ type: 'polygon' }), false);
  assert.equal(heeftWolkrand({ type: 'polygon', borderEffect: 'cloudy' }), true);
  assert.equal(isWolkVeelhoek({ type: 'polygon', borderEffect: 'cloudy', curves: [{}] }), false, 'curved sides keep their own outline');
  assert.equal(heeftWolkrand({ type: 'box', borderEffect: 'cloudy' }), false);
  assert.equal(getoondeBoog({ type: 'cloud' }), 15);
  assert.equal(getoondeBoog({ type: 'polygon', borderEffect: 'cloudy' }), 18);
  assert.equal(getoondeBoog({ type: 'polygon', borderEffect: 'cloudy', cloudArcSize: 40 }), 40);
});

test('the outline is walked so that the arcs lie on the outside', () => {
  const metDeKlok = [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 10 }, { x: 0, y: 10 }];
  assert.equal(buitenom(metDeKlok), metDeKlok);
  const andersom = [...metDeKlok].reverse();
  assert.deepEqual(buitenom(andersom), metDeKlok);
  assert.deepEqual(buitenom([{ x: 0, y: 0 }]), [{ x: 0, y: 0 }]);
});

test('a larger arc size gives fewer arcs on the same edge', () => {
  assert.equal(aantalBogen(180, 18), 10);
  assert.equal(aantalBogen(180, 36), 5);
  assert.equal(aantalBogen(180, 9), 20);
  assert.equal(aantalBogen(3, 18), 1, 'a short edge still gets one arc');
});

// The screen and the saved appearance draw the same arcs.
function schermBogen(punten, boog) {
  const bogen = [];
  const ctx = { beginPath() {}, closePath() {}, arc: (x, y, r) => bogen.push({ x, y, r }) };
  buildCloudPolylinePath(ctx, punten, true, boog);
  return bogen;
}

test('screen: the arc size sets the number and the radius of the arcs', () => {
  const vierkant = [{ x: 0, y: 0 }, { x: 180, y: 0 }, { x: 180, y: 180 }, { x: 0, y: 180 }];
  const standaard = schermBogen(vierkant);
  assert.equal(standaard.length, 40);
  assert.ok(Math.abs(standaard[0].r - 9) < 1e-9);
  const groot = schermBogen(vierkant, 36);
  assert.equal(groot.length, 20);
  assert.ok(Math.abs(groot[0].r - 18) < 1e-9);
  const klein = schermBogen(vierkant, 9);
  assert.equal(klein.length, 80);
});

test('saved appearance: the outline follows the same arc size', () => {
  const vierkant = [{ x: 0, y: 0 }, { x: 180, y: 0 }, { x: 180, y: 180 }, { x: 0, y: 180 }];
  const uitsteek = (boog) => {
    const pts = cloudPolyOutlinePts(vierkant, true, boog);
    assert.ok(pts.length > 20);
    return -Math.min(...pts.map((p) => p.y));
  };
  // The arcs bulge out by their radius: half the arc size.
  assert.ok(Math.abs(uitsteek(undefined) - 9) < 0.2, String(uitsteek(undefined)));
  assert.ok(Math.abs(uitsteek(36) - 18) < 0.3, String(uitsteek(36)));
  assert.ok(Math.abs(uitsteek(9) - 4.5) < 0.2, String(uitsteek(9)));
});

test('a text box and a callout can carry a cloud border (#1342)', async () => {
  const m = await import('./wolk-boog.js');
  assert.equal(m.kanWolkrand({ type: 'textbox' }), true);
  assert.equal(m.kanWolkrand({ type: 'callout' }), true);
  assert.equal(m.kanWolkrand({ type: 'polygon', curves: [{}] }), false);
  assert.equal(m.kanWolkrand({ type: 'line' }), false);
  assert.equal(m.heeftWolkeffect({ type: 'textbox', borderEffect: 'cloudy' }), true);
  assert.equal(m.heeftWolkeffect({ type: 'textbox' }), false);
  assert.equal(m.heeftWolkrand({ type: 'callout', borderEffect: 'cloudy' }), true);
  assert.equal(m.getoondeBoog({ type: 'textbox', borderEffect: 'cloudy' }), m.BOOG_RECHTE_WOLK);
});
