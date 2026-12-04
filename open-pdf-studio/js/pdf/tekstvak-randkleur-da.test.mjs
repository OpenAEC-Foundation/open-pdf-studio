// The border colour of a text box or callout in /DA (#1333).
//
// Other programs take the border colour of a FreeText from the colour in its
// default appearance, and the text colour from /DS. The saver wrote the text
// colour in /DA, so as soon as another program edited the annotation and drew
// it again, the red frame took the colour of the text. /C is the background
// of a FreeText, not its border, and /IC is this app's own place for it. See
// tekstvak-interop.js.
import test from 'node:test';
import assert from 'node:assert/strict';
import { PDFDocument, PDFName, PDFArray, PDFString, PDFHexString } from 'pdf-lib';
import { opslaan, laad, leegBlad } from './rondgang.testhulp.mjs';

async function tekstVan(bytes, sleutel) {
  const doc = await PDFDocument.load(bytes);
  const annots = doc.getPages()[0].node.lookup(PDFName.of('Annots'), PDFArray);
  const uit = [];
  for (let i = 0; i < annots.size(); i++) {
    const d = annots.lookup(i);
    if (String(d.get(PDFName.of('Subtype'))) !== '/FreeText') continue;
    const da = d.lookup(PDFName.of(sleutel));
    uit.push(da instanceof PDFString || da instanceof PDFHexString ? da.decodeText() : String(da));
  }
  return uit;
}
const daVan = (bytes) => tekstVan(bytes, 'DA');

const vak = (extra = {}) => ({
  id: 'v', type: 'textbox', page: 1, x: 100, y: 100, width: 160, height: 50, text: 'Note',
  fontSize: 12, fontFamily: 'Arial', textColor: '#0000ff', strokeColor: '#ff0000', lineWidth: 2, ...extra,
});

for (const type of ['textbox', 'callout']) {
  test(`a ${type} writes its border colour as the colour in /DA and its text colour in /DS`, async () => {
    const extra = type === 'callout' ? { arrowX: 40, arrowY: 200 } : {};
    const bytes = await opslaan(await leegBlad(), [vak({ type, ...extra })]);
    const [da] = await daVan(bytes);
    assert.match(da, /(^|\s)1 0 0 rg(\s|$)/, `border colour as the non-stroking colour in /DA: ${da}`);
    assert.match(da, /(^|\s)1 0 0 RG(\s|$)/, `border colour as the stroking colour in /DA: ${da}`);
    assert.doesNotMatch(da, /0 0 1/, `no text colour in /DA: ${da}`);
    assert.match(da, /Tf\s*$/, 'the font comes last');
    const [ds] = await tekstVan(bytes, 'DS');
    assert.match(ds, /(^|;)color:#0000ff;/, `text colour in /DS: ${ds}`);
    // Reopened here, the colours are what they were.
    const [terug] = await laad(bytes);
    assert.equal(terug.type, type);
    assert.equal(terug.textColor.toLowerCase(), '#0000ff');
    assert.equal(terug.strokeColor.toLowerCase(), '#ff0000');
    assert.equal(terug.fontSize, 12);
  });
}

test('a text box without a border colour writes no stroking colour and keeps the text colour', async () => {
  for (const strokeColor of ['none', 'transparent', null]) {
    const [da] = await daVan(await opslaan(await leegBlad(), [vak({ strokeColor })]));
    assert.doesNotMatch(da, /RG/, `${strokeColor}: ${da}`);
    assert.match(da, /0 0 1 rg/);
  }
});
