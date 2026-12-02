// Corner handles keep the aspect ratio, as a preference (#1323).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { schaalRechthoekMetGreep } from './minimummaat.js';

const vak = { x: 100, y: 100, width: 200, height: 100 };

test('from the centre: the centre stays and both sides move', () => {
  const r = schaalRechthoekMetGreep(vak, 'br', 20, 10, { vanuitMidden: true });
  assert.deepEqual(r, { x: 80, y: 90, width: 240, height: 120 });
  // With a fixed ratio from the centre.
  const v = schaalRechthoekMetGreep(vak, 'br', 40, 0, { vanuitMidden: true, vasteVerhouding: true, verhouding: 2 });
  assert.equal(v.width / v.height, 2);
  assert.equal(v.x + v.width / 2, 200);
  assert.equal(v.y + v.height / 2, 150);
  // A rotated shape keeps its centre too.
  const g = schaalRechthoekMetGreep(vak, 'tl', -10, -10, { vanuitMidden: true, rotatie: 30 });
  assert.ok(Math.abs(g.x + g.width / 2 - 200) < 1e-9 && Math.abs(g.y + g.height / 2 - 150) < 1e-9);
});

test('without the option nothing changes: the opposite corner stays', () => {
  const r = schaalRechthoekMetGreep(vak, 'br', 20, 10, {});
  assert.deepEqual(r, { x: 100, y: 100, width: 220, height: 110 });
});

// hoekGreepStand lives in transforms.js, which needs the app; it is loaded as
// text with its own helper set, like the other transforms tests.
const bron = readFileSync(new URL('./transforms.js', import.meta.url), 'utf8');
const start = bron.indexOf('const _HOEKGREPEN = new Set([');
const eind = bron.indexOf('const _MAATGREPEN = new Set([');
const HANDLE_TYPES = { TOP_LEFT: 'tl', TOP_RIGHT: 'tr', BOTTOM_LEFT: 'bl', BOTTOM_RIGHT: 'br' };
const hoekGreepStand = new Function('HANDLE_TYPES', bron.slice(start, eind).replace('export function', 'function') + '\nreturn hoekGreepStand;')(HANDLE_TYPES);

test('the preference is off by default: corner handles behave as before', () => {
  for (const voorkeuren of [{}, { cornerHandlesKeepRatio: false }, undefined]) {
    assert.deepEqual(hoekGreepStand({ greep: 'br', shift: false, ctrl: true, eigenVast: false, voorkeuren }),
      { vasteVerhouding: false, vanuitMidden: false });
    assert.deepEqual(hoekGreepStand({ greep: 'br', shift: true, ctrl: false, eigenVast: true, voorkeuren }),
      { vasteVerhouding: true, vanuitMidden: false }, 'an image keeps Shift as before');
  }
});

test('with the preference on: corners keep the ratio, Shift frees it, Ctrl scales from the centre', () => {
  const voorkeuren = { cornerHandlesKeepRatio: true };
  assert.deepEqual(hoekGreepStand({ greep: 'tl', shift: false, ctrl: false, voorkeuren }), { vasteVerhouding: true, vanuitMidden: false });
  assert.deepEqual(hoekGreepStand({ greep: 'tl', shift: true, ctrl: false, voorkeuren }), { vasteVerhouding: false, vanuitMidden: false });
  assert.deepEqual(hoekGreepStand({ greep: 'br', shift: false, ctrl: true, voorkeuren }), { vasteVerhouding: true, vanuitMidden: true });
  assert.deepEqual(hoekGreepStand({ greep: 'br', shift: true, ctrl: false, vergrendeld: true, voorkeuren }),
    { vasteVerhouding: true, vanuitMidden: false }, 'a locked ratio stays locked');
  assert.deepEqual(hoekGreepStand({ greep: 'r', shift: false, ctrl: true, eigenVast: false, voorkeuren }),
    { vasteVerhouding: false, vanuitMidden: false }, 'side handles stretch as before');
});
