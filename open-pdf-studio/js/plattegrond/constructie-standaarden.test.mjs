// Settings of the construction tools hold before drawing (#1609) and the hatch
// colours of one wall go before those of its wall type (#1608).
import assert from 'node:assert/strict';
import test from 'node:test';
import { leesStandaarden, metStandaarden, nieuweWandVelden, gewijzigdeVelden } from './constructie-standaarden.js';
import { wandKleuren } from './wall-type-preferences.js';

const standaard = { dikteMm: 100, hatchPattern: 'nen47-metselwerk-baksteen' };
const met = (patch, prefs = {}, imperiaal = false) => ({ ...prefs,
  constructionDefaults: metStandaarden(prefs, 'wall', imperiaal, patch) });

test('the next wall gets what was set for the tool', () => {
  const prefs = met({ dikteMm: 250, hatchPattern: 'nen47-beton-prefab' });
  const v = nieuweWandVelden({ prefs, standaard });
  assert.equal(v.dikteMm, 250);
  assert.equal(v.hatchPattern, 'nen47-beton-prefab');
  assert.equal(nieuweWandVelden({ prefs: {}, standaard }).dikteMm, 100);
});

test('a palette wall goes before the tool settings, and keeps its own colours', () => {
  const prefs = met({ dikteMm: 250, hatchBg: '#112233' });
  const v = nieuweWandVelden({ prefs, standaard, overrides: { wallDikteMm: 150, wallPattern: 'isolatie' } });
  assert.equal(v.dikteMm, 150);
  assert.equal(v.hatchPattern, 'isolatie');
  assert.equal(v.hatchBg, undefined);
  assert.equal(nieuweWandVelden({ prefs, standaard }).hatchBg, '#112233');
});

test('metric and imperial sheets keep their own settings; empty removes', () => {
  const prefs = met({ dikteMm: 250 });
  assert.deepEqual(leesStandaarden(prefs, 'wall', true), {});
  assert.deepEqual(leesStandaarden(met({ dikteMm: undefined }, prefs), 'wall'), {});
  assert.deepEqual(gewijzigdeVelden('wall', { dikteMm: 100, x: 1 }, { dikteMm: 250, x: 2 }), { dikteMm: 250 });
});

test('the own colour of a wall goes before the wall type, which follows the preferences', () => {
  const prefs = { wallTypes: { 'nen47-beton-prefab': { bg: '#00ff00' } } };
  const wand = { hatchPattern: 'nen47-beton-prefab' };
  assert.equal(wandKleuren(wand, prefs).bg, '#00ff00');
  assert.equal(wandKleuren({ ...wand, hatchBg: '#ff0000' }, prefs).bg, '#ff0000');
  assert.equal(wandKleuren({ ...wand, hatchBg: '#ff0000' }, prefs).typeBg, '#00ff00');
  assert.equal(wandKleuren({ hatchPattern: 'none' }, prefs), null);
});
