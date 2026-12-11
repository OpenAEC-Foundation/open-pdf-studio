// Stijl kopieren/plakken en stijlkwast (issue 1429): de lijst met stijl-
// eigenschappen en de regel welke eigenschap voor welke soort geldt.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  KLEMBORD_STIJLSLEUTELS, EXTRA_STIJLSLEUTELS, HATCH_TYPES,
  vangExtraStijl, plakExtraStijl, ondersteuntExtraStijl, heeftDekkingsgroep,
} from './stijl-klembord.js';

test('rechthoek met arcering en mengmodus naar een andere rechthoek', () => {
  const bron = {
    type: 'box', x: 10, y: 20, width: 100, height: 50, rotation: 30, id: 'a',
    blendMode: 'multiply', hatchPattern: 'diagonal-right', hatchColor: '#ff0000',
    hatchScale: 150, hatchAngle: 30, cross: true,
  };
  const doel = { type: 'box', x: 300, y: 400, width: 10, height: 10, id: 'b', hatchPattern: 'none' };
  plakExtraStijl(doel, vangExtraStijl(bron));
  assert.equal(doel.blendMode, 'multiply');
  assert.equal(doel.hatchPattern, 'diagonal-right');
  assert.equal(doel.hatchColor, '#ff0000');
  assert.equal(doel.hatchScale, 150);
  assert.equal(doel.hatchAngle, 30);
  assert.equal(doel.cross, true);
});

test('bron zonder eigen arceerkleur zet de arceerkleur van het doel terug', () => {
  const bron = { type: 'box', hatchPattern: 'none' };
  const doel = { type: 'box', hatchPattern: 'cross', hatchColor: '#00ff00', hatchScale: 200, cross: true };
  plakExtraStijl(doel, vangExtraStijl(bron));
  assert.equal(doel.hatchPattern, 'none');
  assert.equal('hatchColor' in doel, false);
  assert.equal('hatchScale' in doel, false);
  assert.equal('cross' in doel, false);
  assert.equal(doel.blendMode, 'normal');
});

test('wolkrand en booggrootte van een tekstvak naar een tekstvak', () => {
  const bron = { type: 'textbox', borderEffect: 'cloudy', cloudArcSize: 24, boxShape: 'rounded', lineSpacing: 2 };
  const doel = { type: 'textbox', text: 'x', width: 50, height: 20 };
  plakExtraStijl(doel, vangExtraStijl(bron));
  assert.equal(doel.borderEffect, 'cloudy');
  assert.equal(doel.cloudArcSize, 24);
  assert.equal(doel.boxShape, 'rounded');
  assert.equal(doel.lineSpacing, 2);
  // De maat van het doel is geen stijl.
  assert.equal(doel.width, 50);
  assert.equal(doel.height, 20);
});

test('wolkrand uit in de bron zet de wolkrand van het doel uit', () => {
  const bron = { type: 'textbox' };
  const doel = { type: 'textbox', borderEffect: 'cloudy', cloudArcSize: 24, boxShape: 'ellipse' };
  plakExtraStijl(doel, vangExtraStijl(bron));
  assert.equal('borderEffect' in doel, false);
  assert.equal('boxShape' in doel, false);
  // de bron heeft geen wolk: de booggrootte is niet haar eigenschap
  assert.equal(doel.cloudArcSize, 24);
});

test('veelhoek met wolkrand: booggrootte telt pas nadat de wolkrand aan staat', () => {
  const bron = { type: 'polygon', borderEffect: 'cloudy', cloudArcSize: 30 };
  const doel = { type: 'polygon', points: [] };
  plakExtraStijl(doel, vangExtraStijl(bron));
  assert.equal(doel.borderEffect, 'cloudy');
  assert.equal(doel.cloudArcSize, 30);
});

test('een eigenschap die het doel niet kent wordt overgeslagen', () => {
  const bron = { type: 'box', blendMode: 'screen', hatchPattern: 'cross', hatchScale: 120, cross: true };
  const lijn = { type: 'line', x1: 0, y1: 0, x2: 5, y2: 5 };
  plakExtraStijl(lijn, vangExtraStijl(bron));
  assert.equal(lijn.blendMode, 'screen'); // een lijn heeft wel een mengmodus
  for (const k of ['hatchPattern', 'hatchScale', 'cross', 'borderEffect', 'boxShape', 'lineSpacing']) {
    assert.equal(k in lijn, false, k);
  }
  const link = { type: 'link' };
  plakExtraStijl(link, vangExtraStijl(bron));
  assert.equal('blendMode' in link, false);
  // een kromme veelhoek kent geen wolkrand
  const kromme = { type: 'polygon', curves: [{}] };
  plakExtraStijl(kromme, { borderEffect: 'cloudy', cloudArcSize: 20 });
  assert.equal('borderEffect' in kromme, false);
  assert.equal('cloudArcSize' in kromme, false);
});

test('een bron die de eigenschap niet kent legt hem niet vast', () => {
  const lijn = { type: 'line', blendMode: 'overlay' };
  const props = vangExtraStijl(lijn);
  assert.deepEqual(Object.keys(props), ['blendMode']);
  const doel = { type: 'box', hatchPattern: 'cross', hatchColor: '#123456', cross: true };
  plakExtraStijl(doel, props);
  assert.equal(doel.hatchPattern, 'cross');
  assert.equal(doel.hatchColor, '#123456');
  assert.equal(doel.cross, true);
  assert.equal(doel.blendMode, 'overlay');
});

test('ongedefinieerde sleutels in de stijl laten het doel met rust', () => {
  const doel = { type: 'box', blendMode: 'multiply', hatchPattern: 'cross', hatchScale: 80 };
  plakExtraStijl(doel, { hatchColor: '#abcdef' });
  assert.equal(doel.blendMode, 'multiply');
  assert.equal(doel.hatchPattern, 'cross');
  assert.equal(doel.hatchScale, 80);
  assert.equal(doel.hatchColor, '#abcdef');
});

test('geometrie en tekstinhoud worden nooit gekopieerd', () => {
  const bron = {
    type: 'textbox', id: 'src', x: 1, y: 2, width: 300, height: 120, rotation: 45,
    text: 'inhoud', textRuns: [[{ text: 'inhoud' }]], points: [{ x: 0, y: 0 }],
    locked: true, subject: 'onderwerp', author: 'iemand', layer: 'L1', page: 3,
    borderEffect: 'cloudy', lineSpacing: 1.8,
  };
  const props = vangExtraStijl(bron);
  for (const k of Object.keys(props)) assert.ok(KLEMBORD_STIJLSLEUTELS.includes(k), k);
  for (const k of ['x', 'y', 'width', 'height', 'rotation', 'text', 'textRuns', 'points', 'id',
    'locked', 'subject', 'author', 'layer', 'page']) {
    assert.equal(KLEMBORD_STIJLSLEUTELS.includes(k), false, k);
  }
  const doel = { type: 'textbox', id: 'dst', x: 9, y: 8, width: 7, height: 6, rotation: 5, text: 'anders', page: 1 };
  const voor = JSON.parse(JSON.stringify(doel));
  plakExtraStijl(doel, { ...props, x: 100, text: 'hacked', id: 'zzz', width: 1 });
  for (const k of Object.keys(voor)) assert.deepEqual(doel[k], voor[k], k);
});

test('regels per soort komen overeen met het paneel', () => {
  assert.deepEqual([...HATCH_TYPES].sort(), ['box', 'circle', 'cloud', 'filledArea', 'measureArea', 'polygon']);
  assert.equal(heeftDekkingsgroep('scaleBar'), false);
  assert.equal(heeftDekkingsgroep('link'), false);
  assert.equal(heeftDekkingsgroep('box'), true);
  assert.equal(ondersteuntExtraStijl({ type: 'textbox' }, 'lineSpacing'), true);
  assert.equal(ondersteuntExtraStijl({ type: 'callout' }, 'lineSpacing'), true);
  assert.equal(ondersteuntExtraStijl({ type: 'callout' }, 'boxShape'), false);
  assert.equal(ondersteuntExtraStijl({ type: 'cloud' }, 'cloudArcSize'), true);
  assert.equal(ondersteuntExtraStijl({ type: 'cloud' }, 'borderEffect'), false);
  assert.equal(ondersteuntExtraStijl({ type: 'circle' }, 'cross'), true);
  assert.equal(ondersteuntExtraStijl({ type: 'polygon' }, 'cross'), false);
  for (const k of EXTRA_STIJLSLEUTELS) assert.equal(ondersteuntExtraStijl(null, k), false);
});
