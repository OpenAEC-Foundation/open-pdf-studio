// Mengmodus als standaardstijl (#1379): "Als standaardstijl instellen" bewaart
// de mengmodus naast de dekking, elk tekengereedschap met een dekking heeft een
// voorkeur voor de mengmodus, en de standaard is 'normal' (markeren: 'multiply').

import assert from 'node:assert/strict';
import test from 'node:test';
import { writeStylePrefs } from './style-prefs.js';
import { getStyleMapping } from './stijl-mapping.js';
import { DEFAULT_PREFERENCES } from './constants.ts';

const SOORTEN = ['box', 'circle', 'line', 'arrow', 'polygon', 'cloud', 'textbox', 'callout', 'draw', 'polyline',
  'filledArea', 'measureDistance', 'measureArea', 'measurePerimeter', 'highlight'];

test('elke soort met een dekkingsvoorkeur heeft ook een mengmodus-voorkeur met standaardwaarde', () => {
  for (const type of SOORTEN) {
    const m = getStyleMapping(type);
    if (!m || !m.opacity) continue;
    assert.ok(m.blendMode, `${type} mist blendMode in de stijltabel`);
    assert.ok(m.prefix + m.blendMode in DEFAULT_PREFERENCES, `${type}: standaardwaarde ontbreekt`);
  }
  assert.equal(DEFAULT_PREFERENCES.rectBlendMode, 'normal');
  assert.equal(DEFAULT_PREFERENCES.highlightBlendMode, 'multiply');
});

test('"Als standaardstijl instellen" bewaart de mengmodus van een rechthoek', () => {
  const prefs = {};
  writeStylePrefs({ type: 'box', strokeColor: '#ff0000', lineWidth: 2, opacity: 1, blendMode: 'multiply' }, prefs);
  assert.equal(prefs.rectBlendMode, 'multiply');
});

test('zonder eigen mengmodus wordt de standaard van de soort bewaard', () => {
  const prefs = {};
  writeStylePrefs({ type: 'box', strokeColor: '#ff0000', lineWidth: 2, opacity: 1 }, prefs);
  assert.equal(prefs.rectBlendMode, 'normal');
  const m = {};
  writeStylePrefs({ type: 'highlight', color: '#ffff00', opacity: 0.5 }, m);
  assert.equal(m.highlightBlendMode, 'multiply');
});

test('een onbekende of gemengde waarde laat de voorkeur staan', () => {
  const prefs = { rectBlendMode: 'screen' };
  writeStylePrefs({ type: 'box', opacity: 1, blendMode: 'mixed' }, prefs);
  assert.equal(prefs.rectBlendMode, 'screen');
});
