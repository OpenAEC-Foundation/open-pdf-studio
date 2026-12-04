// werkOudTekstvakBij: the standard keys on a FreeText dictionary of an earlier
// version, from what the file itself says. The appearance never changes.

import assert from 'node:assert/strict';
import test from 'node:test';
import { PDFDocument, PDFName, PDFString, PDFHexString } from 'pdf-lib';

import { werkOudTekstvakBij } from './tekstvak-bijwerken.js';
import { apSom } from '../tekstvak-interop.js';

const N = (n) => PDFName.of(n);
const RECT = [100, 682, 270, 742];
const RAND = '1 1 0 rg\n2 w\n1 0 0 RG\n100 682 170 60 re\nB\n';
const TEKST = 'BT\n0 0 1 rg 0 Tc 0 Tw 100 Tz 0 Tr\n/Helvetica 12 Tf\n102 728 Td\n(Note) Tj\nET\n';

/** A FreeText as an earlier version wrote it, with `sleutels` over it. */
async function oud({ inhoud = RAND + TEKST, sleutels = {}, zonder = [], stroom = {} } = {}) {
  const doc = await PDFDocument.create();
  const ctx = doc.context;
  const ap = ctx.register(ctx.stream(inhoud, {
    Type: 'XObject', Subtype: 'Form', BBox: RECT, Matrix: [1, 0, 0, 1, -RECT[0], -RECT[1]], ...stroom,
  }));
  const dict = ctx.obj({
    Type: 'Annot', Subtype: 'FreeText', Rect: RECT, Contents: PDFString.of('Note'),
    DA: PDFString.of('0 0 1 rg /Helvetica 12 Tf'), DS: PDFString.of('font-family:Arial;font-size:12pt;color:#0000ff;'),
    C: [1, 1, 0], IC: [1, 0, 0], AP: { N: ap }, OPS_Rotation: 0, ...sleutels,
  });
  for (const k of zonder) dict.delete(N(k));
  return { ctx, dict, inhoud };
}
const tekst = (dict, k) => { const v = dict.get(N(k)); return v instanceof PDFString || v instanceof PDFHexString ? v.decodeText() : undefined; };
const getal = (dict, k) => dict.get(N(k))?.asNumber?.();

test('border colour into /DA, /Rotate from the page, and the checksum of the appearance', async () => {
  const { ctx, dict, inhoud } = await oud();
  assert.equal(werkOudTekstvakBij(ctx, dict, 90), true);
  assert.equal(tekst(dict, 'DA'), '1 0 0 RG 1 0 0 rg /Helvetica 12 Tf');
  assert.equal(getal(dict, 'Rotate'), 90);
  assert.equal(getal(dict, 'OPS_APSum'), apSom(inhoud));
  assert.equal(tekst(dict, 'DS'), 'font-family:Arial;font-size:12pt;color:#0000ff;');
  // A second time there is nothing left to do.
  assert.equal(werkOudTekstvakBij(ctx, dict, 90), false);
});

test('/Rotate follows /OPS_Rotation; upright on an unrotated page writes none', async () => {
  const recht = await oud();
  werkOudTekstvakBij(recht.ctx, recht.dict, 0);
  assert.equal(recht.dict.get(N('Rotate')), undefined);
  const gedraaid = await oud({ sleutels: { OPS_Rotation: 90 } });
  werkOudTekstvakBij(gedraaid.ctx, gedraaid.dict, 0);
  assert.equal(getal(gedraaid.dict, 'Rotate'), 270);
  const mee = await oud({ sleutels: { OPS_Rotation: 90 } });
  werkOudTekstvakBij(mee.ctx, mee.dict, 90);
  assert.equal(mee.dict.get(N('Rotate')), undefined);
});

test('the stroking colour an earlier version already wrote in /DA is replaced, not doubled', async () => {
  const { ctx, dict } = await oud({ sleutels: { DA: PDFString.of('1 0 0 RG 0 0 1 rg /Helvetica 12 Tf') } });
  werkOudTekstvakBij(ctx, dict, 0);
  assert.equal(tekst(dict, 'DA'), '1 0 0 RG 1 0 0 rg /Helvetica 12 Tf');
});

test('/Q goes into /DS as text-align', async () => {
  const { ctx, dict } = await oud({ sleutels: { Q: 2 } });
  werkOudTekstvakBij(ctx, dict, 0);
  assert.equal(tekst(dict, 'DS'), 'font-family:Arial;font-size:12pt;color:#0000ff;text-align:right;');
});

test('nothing stroked before the text: /DA keeps the text colour', async () => {
  const { ctx, dict, inhoud } = await oud({ inhoud: `1 1 0 rg\n100 682 170 60 re\nf\n${TEKST}`, zonder: ['IC'] });
  assert.equal(werkOudTekstvakBij(ctx, dict, 0), true);
  assert.equal(tekst(dict, 'DA'), '0 0 1 rg /Helvetica 12 Tf');
  assert.equal(getal(dict, 'OPS_APSum'), apSom(inhoud));
});

test('/DA is left alone when the text colour would be lost or the string needs escapes', async () => {
  const zonderDs = await oud({ zonder: ['DS'] });
  werkOudTekstvakBij(zonderDs.ctx, zonderDs.dict, 0);
  assert.equal(tekst(zonderDs.dict, 'DA'), '0 0 1 rg /Helvetica 12 Tf');
  const haakje = await oud({ sleutels: { DA: PDFString.of('0 0 1 rg /A\\(b\\) 12 Tf') } });
  werkOudTekstvakBij(haakje.ctx, haakje.dict, 0);
  assert.equal(tekst(haakje.dict, 'DA'), '0 0 1 rg /A(b) 12 Tf');
});

test('not a text box of an earlier version: untouched', async () => {
  const gevallen = [
    await oud({ sleutels: { Subtype: 'Square' } }),
    await oud({ sleutels: { OPS_APSum: 1 } }),
    await oud({ zonder: ['OPS_Rotation'] }),
    await oud({ zonder: ['AP'] }),
    // The appearance of another editor: no /Matrix, or one that is no plain shift of the /BBox.
    await oud({ stroom: { Matrix: undefined } }),
    await oud({ stroom: { Matrix: [1, 0, 0, 1, 0, 0] } }),
    await oud({ stroom: { Matrix: [0, 1, -1, 0, -RECT[0], -RECT[1]] } }),
  ];
  for (const { ctx, dict } of gevallen) {
    const voor = dict.toString();
    assert.equal(werkOudTekstvakBij(ctx, dict, 90), false);
    assert.equal(dict.toString(), voor);
  }
  assert.equal(werkOudTekstvakBij(gevallen[0].ctx, null, 0), false);
});
