// A text box of another program whose background is only in its appearance
// (no /C) keeps that background (#1348); our own files do not get one.
import test from 'node:test';
import assert from 'node:assert/strict';
import { PDFDocument, PDFName, PDFString } from 'pdf-lib';
import { laad } from '../rondgang.testhulp.mjs';

async function metTekstvak({ c, eigen = false, inhoud }) {
  const doc = await PDFDocument.create();
  const pagina = doc.addPage([595, 842]);
  const ctx = doc.context;
  const ap = ctx.register(ctx.stream(inhoud, { Type: 'XObject', Subtype: 'Form', BBox: [100, 700, 300, 740] }));
  const annot = ctx.obj({
    Type: 'Annot', Subtype: 'FreeText', Rect: [100, 700, 300, 740], F: 4,
    Contents: PDFString.of('PREVOIR LEDS'), DA: PDFString.of('1 0 1 rg /Helv 12 Tf'),
    AP: { N: ap }, ...(c ? { C: c } : {}), ...(eigen ? { OPS_Rotation: 0 } : {}),
  });
  pagina.node.set(PDFName.of('Annots'), ctx.obj([ctx.register(annot)]));
  return doc.save();
}
const GEEL_VAK = '1 1 0 rg 100 700 200 40 re f BT 1 0 1 rg /Helv 12 Tf 104 715 Td (PREVOIR LEDS) Tj ET';

test('a background painted only in the appearance comes back as the fill', async () => {
  const [vak] = await laad(await metTekstvak({ inhoud: GEEL_VAK }));
  assert.equal(vak.type, 'textbox');
  assert.equal(String(vak.fillColor).toLowerCase(), '#ffff00');
  assert.equal(String(vak.textColor).toLowerCase(), '#ff00ff', 'the text keeps its own colour');
});

test('/C wins over the appearance', async () => {
  const [vak] = await laad(await metTekstvak({ inhoud: GEEL_VAK, c: [0, 1, 0] }));
  assert.equal(String(vak.fillColor).toLowerCase(), '#00ff00');
});

test('an appearance without a filled box gives no fill, and neither does a file of our own', async () => {
  const [zonder] = await laad(await metTekstvak({ inhoud: 'BT 1 0 1 rg /Helv 12 Tf 104 715 Td (PREVOIR LEDS) Tj ET' }));
  assert.ok(!zonder.fillColor || zonder.fillColor === 'none', `no fill (${zonder.fillColor})`);
  const [eigen] = await laad(await metTekstvak({ inhoud: GEEL_VAK, eigen: true }));
  assert.ok(!eigen.fillColor || eigen.fillColor === 'none', `our own file: no /C is no fill (${eigen.fillColor})`);
});
