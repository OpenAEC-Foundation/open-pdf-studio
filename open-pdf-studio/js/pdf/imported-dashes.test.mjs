import assert from 'node:assert/strict';
import test from 'node:test';
import { PDFName, decodePDFRawStream } from 'pdf-lib';
import { laad, opslaan, woordenboeken } from './rondgang.testhulp.mjs';
import { importedDashPdf, IMPORTED_DASHES } from './imported-dashes.fixture.mjs';
import { applyBorderStyle } from '../annotations/rendering/decorations.js';
import { streepPatroon, importedDashPattern, preserveDashPattern } from '../annotations/line-types.js';
for (const dash of [...IMPORTED_DASHES, [3], [0, 6], [8, 6, 4, 6], [2, 2], [4.02, 2.98]]) {
  test(`imported /D ${JSON.stringify(dash)} retains exact screen, BS and AP pattern through two saves`, async () => {
    let bytes = await importedDashPdf([dash]);
    for (let round = 0; round < 2; round++) {
      const [ann] = await laad(bytes);
      assert.equal(ann.type, 'line');
      assert.equal(ann.lineWidth, 2);
      let drawn;
      applyBorderStyle({ setLineDash(d) { drawn = d; } }, ann.borderStyle);
      assert.deepEqual(drawn, dash, 'canvas pattern');
      assert.deepEqual(streepPatroon(ann.borderStyle), dash);
      bytes = await opslaan(bytes, [ann]);
      const list = await woordenboeken(bytes), ctx = list.doc.context, dict = list[0].dict;
      const bs = ctx.lookup(dict.get(PDFName.of('BS')));
      assert.deepEqual(ctx.lookup(bs.get(PDFName.of('D'))).asArray().map(n => n.asNumber()), dash);
      const ap = ctx.lookup(ctx.lookup(dict.get(PDFName.of('AP'))).get(PDFName.of('N')));
      const text = Buffer.from(decodePDFRawStream(ap).decode()).toString('latin1');
      assert.ok(text.includes(`[${dash.join(' ')}] 0 d`), text);
    }
  });
}
test('choosing a named style replaces the imported pattern', async () => {
  const bytes = await importedDashPdf([[6, 6]]), [ann] = await laad(bytes);
  ann.borderStyle = 'solid';
  const [solid] = await laad(await opslaan(bytes, [ann]));
  assert.equal(streepPatroon(solid.borderStyle), null);
  ann.borderStyle = 'dash-dot';
  const [changed] = await laad(await opslaan(bytes, [ann]));
  assert.deepEqual(streepPatroon(changed.borderStyle), [10, 8, 2, 8]);
});

test('invalid imported style encodings never reach Canvas or PDF operators', () => {
  for (const style of ['pdf-dash:broken', 'pdf-dash:{}', 'pdf-dash:[-1,2]', 'pdf-dash:[0,0]', 'pdf-dash:[null,2]', 'pdf-dash:[1e999,2]', 'pdf-dash:["1",2]']) {
    assert.equal(importedDashPattern(style), null);
    assert.equal(streepPatroon(style), null);
  }
  assert.equal(preserveDashPattern([3,4], 'dashed'), 'dashed');
  const style = preserveDashPattern([6,6], 'dashed');
  const d = streepPatroon(style); d[0] = 999;
  assert.deepEqual(streepPatroon(style), [6,6], 'independent arrays');
});
