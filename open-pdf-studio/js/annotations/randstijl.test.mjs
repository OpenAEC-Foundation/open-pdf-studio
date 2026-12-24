// "None" in the border style list (#1626) and the line samples (#1613).
import assert from 'node:assert/strict';
import test from 'node:test';
import { randstijlKeuze, herstelRand } from './randstijl.js';
import { lijnVoorbeeld, VOORBEELD_BREEDTE } from './lijn-voorbeeld.js';
import { LIJNTYPEN } from './line-types.js';
import { GEOMETRIC_LINE_STYLES } from './geometric-line-styles.js';

test('the list shows None for a shape without a border, else its line type', () => {
  assert.equal(randstijlKeuze('dashed', 'none', true), 'none');
  assert.equal(randstijlKeuze('dashed', 'transparent', true), 'none');
  assert.equal(randstijlKeuze('dashed', '#ff0000', true), 'dashed');
  assert.equal(randstijlKeuze(undefined, '#ff0000', true), 'solid');
  assert.equal(randstijlKeuze('mixed', 'mixed', true), 'mixed');
  assert.equal(randstijlKeuze('dashed', 'none', false), 'dashed', 'a line has no None');
});

test('a line type brings a missing border back in the own colour', () => {
  const vak = { type: 'textbox', strokeColor: 'none', color: '#123456' };
  assert.equal(herstelRand(vak), true);
  assert.equal(vak.strokeColor, '#123456');
  assert.equal(herstelRand(vak), false);
  const zonder = { type: 'box', strokeColor: 'none' };
  herstelRand(zonder);
  assert.equal(zonder.strokeColor, '#000000');
  assert.equal(herstelRand({ type: 'line', strokeColor: 'none' }), false);
});

test('every entry of the border style list has its own line sample', () => {
  const gezien = new Set();
  for (const id of [...LIJNTYPEN.map((t) => t.id), ...GEOMETRIC_LINE_STYLES]) {
    const v = lijnVoorbeeld(id);
    assert.ok(v?.d.startsWith('M'), id);
    assert.doesNotMatch(v.d, /NaN|undefined/, id);
    gezien.add(`${v.d}|${v.streep}`);
    // The whole pattern must fit, or two types would look the same.
    if (v.streep) assert.ok(v.streep.split(' ').reduce((a, b) => a + Number(b), 0) <= VOORBEELD_BREEDTE, id);
  }
  assert.equal(gezien.size, LIJNTYPEN.length + GEOMETRIC_LINE_STYLES.length);
  assert.equal(lijnVoorbeeld('pdf-dash:[7,1]').streep, '7 1');
  assert.equal(lijnVoorbeeld('none'), null);
  assert.equal(lijnVoorbeeld('mixed'), null);
});
