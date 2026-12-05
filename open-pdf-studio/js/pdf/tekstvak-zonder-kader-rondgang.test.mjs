// A text box without a frame (#1370) through the real saver and loader.
//
// The ribbon now offers "No border" for a text box (border colour 'none'), and
// a border width of 0 also leaves the box without a frame. Either way the file
// must say so in the standard keys (/BS /W 0, no border colour), the
// appearance must not stroke the box, and the box must reopen without a frame
// and with the font size it was given. Another PDF editor that rebuilds the
// appearance from the dictionary then draws no frame either.

import assert from 'node:assert/strict';
import test from 'node:test';
import { PDFName, PDFString, PDFHexString, PDFNumber } from 'pdf-lib';

import { opslaan, laad, leegBlad, woordenboeken } from './rondgang.testhulp.mjs';

const tekst = (o) => (o instanceof PDFString || o instanceof PDFHexString ? o.decodeText() : o === undefined ? undefined : String(o));

async function freeText(bytes) {
  const lijst = await woordenboeken(bytes);
  const ctx = lijst.doc.context;
  const item = lijst.find((l) => String(l.dict.get(PDFName.of('Subtype'))) === '/FreeText');
  const d = item.dict;
  const zoek = (naam) => ctx.lookup(d.get(PDFName.of(naam)));
  const bs = zoek('BS');
  const w = bs ? ctx.lookup(bs.get(PDFName.of('W'))) : undefined;
  const ap = ctx.lookup(ctx.lookup(d.get(PDFName.of('AP'))).get(PDFName.of('N')));
  return {
    w: w instanceof PDFNumber ? w.asNumber() : undefined,
    da: tekst(zoek('DA')), ds: tekst(zoek('DS')),
    heeft: (naam) => d.get(PDFName.of(naam)) !== undefined,
    ap: new TextDecoder().decode(ap.getContents()),
  };
}

// The part of the appearance before the text: the box itself.
const vakDeel = (ap) => ap.slice(0, Math.max(0, ap.search(/(?:^|\s)BT(?=\s|$)/)));
const strookt = (ops) => /(?:^|\s)(S|s|B\*?|b\*?)(?=\s|$)/.test(ops);

// As the text box tool makes it after "No border" and a font size in the
// ribbon: the own colour stays, the border colour is 'none'.
const vak = (extra = {}) => ({
  id: 'tb', type: 'textbox', page: 1, x: 100, y: 100, width: 170, height: 40, rotation: 0,
  text: 'Label', fontSize: 20, fontFamily: 'Arial', textColor: '#000000', opacity: 1,
  color: '#ff0000', strokeColor: 'none', fillColor: null, lineWidth: 1, borderStyle: 'solid', ...extra,
});

for (const blad of [0, 90]) {
  test(`blad ${blad}: a text box with "No border" saves without a frame and reopens without one`, async () => {
    const bron = await leegBlad({ rotatie: blad });
    const bytes = await opslaan(bron, [vak()]);
    const ft = await freeText(bytes);
    assert.equal(ft.w, 0, '/BS /W 0');
    assert.equal(ft.heeft('OPS_BorderColor'), false, 'no border colour');
    assert.equal(ft.heeft('IC'), false);
    assert.equal(ft.heeft('C'), false, 'no fill');
    assert.ok(!strookt(vakDeel(ft.ap)), `the appearance strokes no frame: ${vakDeel(ft.ap)}`);
    assert.match(ft.da, / 20 Tf$/, ft.da);
    assert.match(ft.ds, /font-size:20pt/, ft.ds);

    const [terug] = await laad(bytes);
    assert.equal(terug.type, 'textbox');
    assert.equal(terug.strokeColor, 'none');
    assert.equal(terug.fontSize, 20);
    assert.equal(terug.fillColor ?? null, null);

    // Saving the reopened box again changes nothing about the frame.
    const [weer] = await laad(await opslaan(bron, [terug]));
    assert.equal(weer.strokeColor, 'none');
    assert.equal(weer.fontSize, 20);
  });

  test(`blad ${blad}: a text box with border width 0 keeps its colour but draws no frame`, async () => {
    const bron = await leegBlad({ rotatie: blad });
    const bytes = await opslaan(bron, [vak({ strokeColor: '#ff0000', lineWidth: 0, fillColor: '#ffffff' })]);
    const ft = await freeText(bytes);
    assert.equal(ft.w, 0);
    assert.ok(!strookt(vakDeel(ft.ap)), `the appearance strokes no frame: ${vakDeel(ft.ap)}`);
    const [terug] = await laad(bytes);
    assert.equal(terug.lineWidth, 0);
    assert.equal(terug.fontSize, 20);
  });
}

test('a text box with a border keeps it (the frameless path changes nothing else)', async () => {
  const bron = await leegBlad();
  const bytes = await opslaan(bron, [vak({ strokeColor: '#ff0000', lineWidth: 1.5 })]);
  const ft = await freeText(bytes);
  assert.equal(ft.w, 1.5);
  assert.ok(ft.heeft('OPS_BorderColor'));
  assert.ok(strookt(vakDeel(ft.ap)));
  const [terug] = await laad(bytes);
  assert.equal(String(terug.strokeColor).toLowerCase(), '#ff0000');
});
