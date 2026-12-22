import { test } from 'node:test';
import { register } from 'node:module';
import assert from 'node:assert/strict';
import { PDFDocument, PDFName } from 'pdf-lib';
import { labelVerschuiving, labelUitBestand, LABEL_SLEUTEL } from './meet-label.js';

// bron-behoud.js pulls TypeScript modules in through annotations/transforms.js.
register('../../core/app-test-hooks.mjs', import.meta.url);
const { installeerBrowserStubs } = await import('../../core/app-test-hooks.mjs');
installeerBrowserStubs();
const { samenvoegen } = await import('./bron-behoud.js');

const points = [{ x: 10, y: 10 }, { x: 30, y: 10 }, { x: 30, y: 30 }, { x: 10, y: 30 }];
// A page with an offset and UserUnit 2: app units are twice the PDF points, y down.
const X = (x) => -100 + x / 2;
const Y = (y) => 500 - y / 2;
const terug = (px, py) => [(px + 100) * 2, (500 - py) * 2];

test('a moved label of a measurement survives the round trip (#1600)', () => {
  const v = labelVerschuiving({ points, labelX: 50, labelY: 14 }, X, Y);
  assert.deepEqual(v, [15, 3]);
  assert.deepEqual(labelUitBestand(v, points, terug), { labelX: 50, labelY: 14 });
});

test('an untouched label writes and reads nothing', () => {
  assert.equal(labelVerschuiving({ points }, X, Y), null);
  assert.deepEqual(labelUitBestand(undefined, points, terug), {});
});

test('a partial rewrite adds, updates and removes the key with the shape', async () => {
  const { context } = await PDFDocument.create();
  const met = (v) => context.obj(v ? { [LABEL_SLEUTEL]: v } : {});
  const uit = (oud, nieuw) => samenvoegen(context, oud, nieuw, { vorm: true }).get(PDFName.of(LABEL_SLEUTEL))?.toString();
  assert.equal(uit(met(), met([1, 2])), '[ 1 2 ]');
  assert.equal(uit(met([5, 5]), met([1, 2])), '[ 1 2 ]');
  assert.equal(uit(met([5, 5]), met()), undefined);
});
