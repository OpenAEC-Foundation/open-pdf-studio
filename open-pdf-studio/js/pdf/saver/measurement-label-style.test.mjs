import test from 'node:test';
import assert from 'node:assert/strict';
import { PDFDocument } from 'pdf-lib';
import { maatlijnAnnotatie } from './maatlijn-opslaan.js';
import { schrijfPlattegrondMeta } from './plattegrond-meta.js';
import { leesPlattegrondMeta, plattegrondUitExtra } from '../loader/plattegrond-meta.js';
import { buildMeasureAreaAP, buildPolylineMeasureAP } from './appearance-vectors.js';
import { meetvlakRect } from './meetvlak-opslaan.js';

const X = x => x, Y = y => 792 - y;
const points = [{ x: 50, y: 80 }, { x: 56, y: 80 }, { x: 53, y: 85 }];

for (const dimTextPosition of ['above', 'inline']) {
  test('dimension mask follows the rotated text and round-trips: ' + dimTextPosition, async () => {
    const { context } = await PDFDocument.create();
    const create = extra => maatlijnAnnotatie({
      context, convertX: X, convertY: Y, opacity: 1, borderWidth: 1,
      ann: { type: 'measureDistance', startX: 60, startY: 40, endX: 60, endY: 200,
        dimTextPosition, measureText: '160 mm', textOffsetX: 12, fontSize: 18, ...extra },
    });
    const content = dict => Buffer.from(dict.lookup(context.obj('AP')).lookup(context.obj('N')).getContents()).toString('latin1');
    const masked = create({ dimLabelMask: '#00ff00', textOffsetX: 200 });
    // The mask must remain within the PDF clipping box after dragging the text.
    assert.ok(masked.lookup(context.obj('Rect')).asArray()[2].asNumber() >= 260);
    assert.equal(plattegrondUitExtra(leesPlattegrondMeta(masked, context)).dimLabelMask, '#00ff00');
    assert.match(content(masked), /0 1 0 rg\s+0 -?1 -?1 0 [^\n]+ cm\s+[^\n]+ re f\s+Q\s+BT\s+\/Helv 18 Tf/);
    assert.doesNotMatch(content(create({})), / re f/);
    assert.doesNotMatch(content(create({ dimLabelMask: '#00ff00', measureShowLabel: false })), / re f/);
  });
}

for (const [type, build] of [['measureArea', buildMeasureAreaAP], ['measurePerimeter', buildPolylineMeasureAP]]) {
  test(type + ' uses the selected point size in the PDF and when reopened', async () => {
    const { context } = await PDFDocument.create();
    const dict = context.obj({});
    const ann = { type, points, fontSize: 22.5 };
    schrijfPlattegrondMeta(dict, ann, context, X, Y);
    assert.equal(plattegrondUitExtra(leesPlattegrondMeta(dict, context)).fontSize, 22.5);
    assert.match(build({ ...ann, X, Y, text: '12 m' }).content, /\/Helv 22\.5 Tf/);
    assert.match(build({ points, X, Y, text: '12 m' }).content, /\/Helv 11 Tf/);
    assert.doesNotMatch(build({ ...ann, X, Y, text: '' }).content, / Tf/);
  });
}

test('the PDF rectangle includes a large label even on a small measured area', () => {
  const rect = meetvlakRect({ points, fontSize: 32 }, X, Y, [], 0, '10 m²');
  assert.ok(rect[2] - rect[0] >= 84);
});
