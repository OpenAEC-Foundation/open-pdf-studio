// Fit the frame to the text after typing, as a preference (#1328).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { pastAutomatisch } from './kader-passend.js';
import { SHORTCUT_PRESETS } from '../core/keybindings/presets.js';

test('off by default, and only for text boxes and callouts that may be edited', () => {
  const vak = { type: 'textbox' };
  assert.equal(pastAutomatisch({}, vak), false);
  assert.equal(pastAutomatisch(undefined, vak), false);
  assert.equal(pastAutomatisch({ textboxAutoFit: false }, vak), false);
  assert.equal(pastAutomatisch({ textboxAutoFit: true }, vak), true);
  assert.equal(pastAutomatisch({ textboxAutoFit: true }, { type: 'callout' }), true);
  assert.equal(pastAutomatisch({ textboxAutoFit: true }, { type: 'box' }), false);
  assert.equal(pastAutomatisch({ textboxAutoFit: true }, { type: 'textbox', locked: true }), false);
  assert.equal(pastAutomatisch({ textboxAutoFit: true }, null), false);
});

test('both ways out of the editor fit the frame, inside the undo step of the edit', () => {
  const bron = readFileSync(new URL('../tools/text-editing.js', import.meta.url), 'utf8');
  const stukken = bron.split('pasKaderNaTypen(');
  assert.equal(stukken.length - 1, 2, 'commit and finishTextEditing');
  for (const na of stukken.slice(1)) {
    const tot = na.indexOf('recordModify(');
    assert.ok(tot > 0 && tot < 1200, 'the fit comes before the undo step is recorded');
  }
  const standaard = readFileSync(new URL('../core/constants.ts', import.meta.url), 'utf8');
  assert.match(standaard, /textboxAutoFit: false/);
});

test('the markup-style shortcut set has Alt+Z for fitting the frame to its text', () => {
  const set = SHORTCUT_PRESETS.find((p) => p.id === 'markup-style');
  assert.deepEqual(set.shortcuts['ribbon:#arr-fit-text-box'], ['Alt+Z']);
});
