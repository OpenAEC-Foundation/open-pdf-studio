// A fixed rotation in a stamp template, and a date stamp in a saved group (#1472).
import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs';
import { normalizeTemplate, createDynamicStamp, exportTemplateSet, parseTemplateSet, normalizeStampRotation, renewDynamicStamp } from './dynamic-stamp.js';
import { normalizeCollection } from './tool-set-collection.js';
import { serializeToolSet, parseToolSetFile, SAVED_PROPERTY_KEYS } from './tool-sets.js';

const basis = { name: 'Date', lines: [{ text: '{date:yyyy-MM-dd} {Job}', fontSize: 12 }], color: '#c00000' };
const lees = (p) => fs.readFileSync(new URL(p, import.meta.url), 'utf8');

test('the rotation is kept in the template, normalised, and absent without one', () => {
  assert.deepEqual([90, -90, 450, 12.34, '45', 'x', NaN, null, 360, 359.99].map(normalizeStampRotation),
    [90, 270, 90, 12.3, 45, 0, 0, 0, 0, 0]);
  const t = normalizeTemplate({ ...basis, rotation: 90 }).template;
  assert.equal(parseTemplateSet(exportTemplateSet([t])).templates[0].rotation, 90);
  assert.ok(!('rotation' in normalizeTemplate(basis).template), 'an older template stays as it was');
  assert.match(lees('./dynamic-stamp-place.js'), /rotation: \(rechtopRotatie\(\) \+ \(ds\.template\.rotation \|\| 0\)\) % 360/);
});

const stempel = (extra) => ({ type: 'stamp', x: 0, y: 0, width: 100, height: 30, rotation: 90, stampText: '2026-01-02 A',
  dynamicStamp: createDynamicStamp({ ...basis, ...extra }, { now: new Date(2026, 0, 2) }, { Job: 'A' }) });
const groep = (extra) => ({ id: 'i', name: 'Seal', type: 'collection', props: {}, bounds: { x: 0, y: 0, width: 200, height: 100 },
  members: [stempel(extra), { type: 'box', x: 0, y: 0, width: 200, height: 100, color: '#000000' }] });

test('a group with a date stamp can be saved and exchanged, in its own file version', () => {
  const schoon = normalizeCollection(groep(), SAVED_PROPERTY_KEYS);
  assert.equal(schoon.members[0].dynamicStamp.values.Job, 'A');
  const tekst = serializeToolSet({ id: 's', name: 'S', items: [groep()] });
  assert.equal(JSON.parse(tekst).version, 4);
  assert.equal(parseToolSetFile(tekst).set.items[0].members[0].dynamicStamp.template.name, 'Date');
  const kapot = groep(); kapot.members[0].dynamicStamp = { template: { name: '' } };
  assert.equal(normalizeCollection(kapot, SAVED_PROPERTY_KEYS), null);
});

test('placing it again gives the date of now, keeps the filled-in text and stays final', () => {
  const ctx = { now: new Date(2027, 4, 6) };
  const los = stempel();
  renewDynamicStamp(los, ctx);
  assert.equal(los.stampText, '2027-05-06 A');
  assert.ok(!los.locked);
  const vast = stempel({ lockOnPlace: true });
  renewDynamicStamp(vast, ctx);
  assert.equal(vast.stampText, '2027-05-06 A');
  assert.equal(vast.dynamicStamp.locked && vast.locked && vast.readOnly, true);
});
