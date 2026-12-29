import assert from 'node:assert/strict';
import test from 'node:test';
import { register } from 'node:module';
register('../core/app-test-hooks.mjs', import.meta.url);
const { installeerBrowserStubs } = await import('../core/app-test-hooks.mjs');
installeerBrowserStubs();
const { state } = await import('../core/state.ts');
const { formatMeasurement, formatDimensionText } = await import('./measurement.js');
const { stelVoetInchBronIn } = await import('../core/voet-inch.js');
const { toolDefaultsForSystem, handmatigeSchaal } = await import('./eenhedenstelsel.js');
const { migreerGeladenVoorkeuren } = await import('../core/voorkeuren-migratie.js');
const { roundingStep, roundingChoices } = await import('./measurement-rounding.js');
const { writeStylePrefs } = await import('../core/style-prefs.js');

test('legacy 5 mm rounds physical lengths, never twelve feet to ten feet', () => {
  state.preferences.measureRounding = '5';
  stelVoetInchBronIn(() => ({ formaat: 'decimal' }));
  for (const [value, unit, expected] of [
    [12, 'ft', '12.01 ft'], [12, 'in', '12.01 in'], [12.123, 'm', '12.125 m'],
    [12.3, 'cm', '12.5 cm'], [123, 'mm', '125 mm'], [12.3, 'ft²', '12.30 ft²'],
    [12.3, '°', '12.3 °'], [12300000, 'mm²', '12.30 m²'],
  ]) assert.equal(formatMeasurement({ value, unit }), expected, unit);
  assert.equal(formatDimensionText({ value: 123, unit: 'mm' }), '125');
});

test('explicit inch increments convert to the displayed length unit', () => {
  state.preferences.measureRounding = '0.1in';
  assert.equal(formatMeasurement({ value: 12.004, unit: 'ft' }), '12.000 ft');
  assert.equal(formatMeasurement({ value: 12.04, unit: 'in' }), '12.00 in');
  assert.equal(roundingStep('1in', 'mm'), 25.4);
  state.preferences.measureRounding = '1in';
  assert.equal(formatMeasurement({ value: 25, unit: 'mm' }), '25.4 mm');
  for (const pref of ['none', '', '-1', 'Infinity', '5feet']) assert.equal(roundingStep(pref, 'ft'), 0);
  assert.equal(roundingStep('1in', 'px'), 0);
});

test('fractional feet/inches uses the fraction precision and none preserves decimal defaults', () => {
  state.preferences.measureRounding = '10';
  stelVoetInchBronIn(() => ({ formaat: 'feetInch', precisie: 16 }));
  assert.equal(formatMeasurement({ value: 12.53125, unit: 'ft' }), '12\'-6 3/8"');
  stelVoetInchBronIn(() => ({ formaat: 'decimal' }));
  state.preferences.measureRounding = 'none';
  assert.equal(formatMeasurement({ value: 12, unit: 'ft' }), '12.00 ft');
});

test('system choices display units honestly and retain a saved increment', () => {
  const imperial = roundingChoices('imperial', '5', 'None');
  assert.deepEqual(imperial.map(x => x.label), ['None', '0.01 in', '0.1 in', '1 in', '5 mm']);
  const metric = roundingChoices('metric', '0.1in', 'None');
  assert.equal(metric.at(-1).label, '0.1 in');
});

const defaults = (scale = 1) => Object.fromEntries(['measureDist', 'measureArea', 'measurePerim'].flatMap(t => [
  [`${t}DimScale`, scale], [`${t}DimUnit`, 'mm'],
]));
test('all untouched tool defaults follow the system and preserve the physical imperial fallback', () => {
  const original = { ...defaults(), scaleUnitSystem: 'metric' };
  const patch = toolDefaultsForSystem('imperial', original);
  for (const tool of ['measureDist', 'measureArea', 'measurePerim']) {
    assert.equal(patch[`${tool}DimUnit`], 'in');
    assert.equal(patch[`${tool}DimScale`] * 72, 1);
  }
  assert.deepEqual(original, { ...defaults(), scaleUnitSystem: 'metric' }, 'input is immutable');
  assert.deepEqual(toolDefaultsForSystem('metric', { ...original, ...patch, scaleUnitSystem: 'imperial' }), defaults(25.4 / 72));
});

test('custom tool units/scales and explicit choices matching old defaults survive system changes', () => {
  const prefs = { ...defaults(), measureDistDimUnit: 'ft', measureAreaDimScale: 2, measurePerimDimSystem: false };
  assert.deepEqual(toolDefaultsForSystem('imperial', prefs), {});
  assert.deepEqual(handmatigeSchaal(prefs, 'measurePerim', 'imperial'), { scale: 1, unit: 'mm' });
});

test('existing imperial preferences migrate untouched tools only and remain idempotent', () => {
  const loaded = { ...defaults(), scaleUnitSystem: 'imperial', measureDistDimUnit: 'ft', measureRounding: '5' };
  migreerGeladenVoorkeuren(loaded);
  assert.equal(loaded.measureDistDimUnit, 'ft');
  assert.equal(loaded.measureAreaDimUnit, 'in');
  assert.equal(loaded.measurePerimDimScale, 1 / 72);
  assert.equal(loaded.measureRounding, '5');
  const sparse = { scaleUnitSystem: 'imperial' };
  migreerGeladenVoorkeuren(sparse);
  assert.equal(sparse.measureAreaDimUnit, 'in', 'missing fields inherit imperial defaults');
  const currentProfile = { ...defaults(), scaleUnitSystem: 'imperial', measureAreaDimSystem: true };
  migreerGeladenVoorkeuren(currentProfile);
  assert.equal(currentProfile.measureAreaDimUnit, 'mm', 'current profile values round-trip unchanged');
  const once = structuredClone(loaded);
  migreerGeladenVoorkeuren(loaded);
  assert.deepEqual(loaded, once);
});

test('saving a manual dimension style marks its scale as explicit', () => {
  const prefs = { ...defaults() };
  writeStylePrefs({ type: 'measureDistance', measureScale: 1, measureUnit: 'mm' }, prefs);
  assert.equal(prefs.measureDistDimSystem, false);
});

test('legacy metric defaults migrate to paper units and explicit scales survive (#1681)', () => {
  const loaded = { ...defaults(), scaleUnitSystem: 'metric', measureDistDimSystem: true,
    measurePerimDimSystem: false };
  migreerGeladenVoorkeuren(loaded);
  assert.equal(loaded.measureDistDimScale, 25.4 / 72);
  assert.equal(loaded.measureAreaDimScale, 25.4 / 72);
  assert.equal(loaded.measurePerimDimScale, 1);
  const once = structuredClone(loaded);
  migreerGeladenVoorkeuren(loaded);
  assert.deepEqual(loaded, once);
  assert.equal(toolDefaultsForSystem('imperial', loaded).measureDistDimScale, 1 / 72);
});
