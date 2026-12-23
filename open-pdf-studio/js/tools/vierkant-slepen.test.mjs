// Vierkant slepen met Shift of Ctrl (#1604).
//   node --test js/tools/vierkant-slepen.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { sleeptVierkant, vierkantEindpunt } from './vierkant-slepen.js';

test('Shift maakt elk vakgereedschap vierkant; Ctrl alleen met de voorkeur', () => {
  for (const tool of ['box', 'ellipse', 'cloud', 'mask', 'redaction', 'highlight']) {
    assert.equal(sleeptVierkant(tool, { shiftKey: true }, {}), true, tool);
    assert.equal(sleeptVierkant(tool, {}, { cornerHandlesKeepRatio: true }), false, tool);
    assert.equal(sleeptVierkant(tool, { ctrlKey: true }, {}), false, tool);
    assert.equal(sleeptVierkant(tool, { ctrlKey: true }, { cornerHandlesKeepRatio: true }), true, tool);
  }
  assert.equal(sleeptVierkant('circle', {}, {}), true);
  assert.equal(sleeptVierkant('textbox', { shiftKey: true }, {}), false);
  assert.equal(sleeptVierkant('line', { shiftKey: true }, {}), false);
});

test('het eindpunt volgt de grootste maat in de richting van de sleep', () => {
  assert.deepEqual(vierkantEindpunt(10, 10, 110, 40), { x: 110, y: 110 });
  assert.deepEqual(vierkantEindpunt(10, 10, -20, 90), { x: -70, y: 90 });
});
