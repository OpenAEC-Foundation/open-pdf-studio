// Lettertype van een datum- of tekststempel (#1472): bewaard in de
// stempeldefinitie, gebruikt in voorbeeld en plaatsing, en in de PDF als het
// standaardfont dat erop lijkt. Een stempel zonder lettertype blijft precies zoals hij was.
import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs';
import { PDFDocument, PDFName } from 'pdf-lib';
import { normalizeTemplate, normalizeDynamicStamp, createDynamicStamp, exportTemplateSet, parseTemplateSet } from './dynamic-stamp.js';
import { layoutDynamicStamp, stempelStandaardFonts, stempelFontCss, measureStampTextStandard } from './dynamic-stamp-layout.js';
import { drawDynamicStamp } from './rendering/dynamic-stamp-draw.js';
import { dynamicStampContent, writeDynamicStamp } from '../pdf/saver/dynamic-stamp-ap.js';

const lees = (p) => fs.readFileSync(new URL(p, import.meta.url), 'utf8');
const basis = { name: 'T', lines: [{ text: 'APPROVED', fontSize: 16, bold: true }, { text: '{date}', fontSize: 9 }] };
const NOW = new Date(2026, 9, 28, 9, 5, 7);

test('het lettertype wordt bewaard, geschoond en begrensd', () => {
  assert.equal(normalizeTemplate({ ...basis, fontFamily: ' Georgia ' }).template.fontFamily, 'Georgia');
  assert.equal(normalizeTemplate({ ...basis, fontFamily: 'Ge\norgia' }).template.fontFamily, 'Georgia');
  assert.equal(normalizeTemplate({ ...basis, fontFamily: 'x'.repeat(500) }).template.fontFamily.length, 100);
  assert.equal(normalizeTemplate({ ...basis, fontFamily: 42 }).template.fontFamily, undefined);
});

test('een stempel zonder lettertype heeft geen sleutel: identiek aan vroeger', () => {
  const zonder = normalizeTemplate(basis).template;
  assert.ok(!('fontFamily' in zonder));
  assert.ok(!('fontFamily' in normalizeTemplate({ ...basis, fontFamily: '' }).template));
  assert.ok(!('fontFamily' in normalizeTemplate({ ...basis, fontFamily: '   ' }).template));
});

test('het lettertype overleeft plaatsen, bestandsvorm en sjabloonbestand', () => {
  const t = normalizeTemplate({ ...basis, fontFamily: 'Georgia' }).template;
  const ds = createDynamicStamp(t, { now: NOW, locale: 'nl', user: 'U', page: 1, pages: 1, filename: 'a.pdf', title: 'T' });
  assert.equal(ds.template.fontFamily, 'Georgia');
  assert.equal(normalizeDynamicStamp(JSON.parse(JSON.stringify(ds))).template.fontFamily, 'Georgia');
  const set = parseTemplateSet(exportTemplateSet([t]));
  assert.equal(set.templates[0].fontFamily, 'Georgia');
});

test('het tekenen gebruikt het lettertype, zonder lettertype Helvetica zoals altijd', () => {
  assert.equal(stempelFontCss(''), 'Helvetica, Arial, sans-serif');
  assert.equal(stempelFontCss('Georgia'), "'Georgia', Helvetica, Arial, sans-serif");
  assert.equal(stempelFontCss("Ev'il"), "'Evil', Helvetica, Arial, sans-serif");
  const lettertypen = [];
  const ctx = new Proxy({ roundRect() {}, rect() {}, beginPath() {}, fill() {}, stroke() {}, save() {}, restore() {}, translate() {}, rotate() {}, scale() {}, fillText() {} },
    { set(o, k, v) { if (k === 'font') lettertypen.push(v); o[k] = v; return true; } });
  for (const fontFamily of [undefined, 'Georgia']) {
    const template = normalizeTemplate({ ...basis, ...(fontFamily ? { fontFamily } : {}) }).template;
    drawDynamicStamp(ctx, { x: 0, y: 0, width: 100, height: 40, dynamicStamp: { template, values: {} } });
  }
  assert.ok(lettertypen.some((f) => /px Helvetica, Arial, sans-serif$/.test(f)), 'zonder lettertype');
  assert.ok(lettertypen.some((f) => /px 'Georgia', Helvetica/.test(f)), 'met lettertype');
});

test('de indeling zonder lettertype is ongewijzigd; met lettertype volgt de breedte het lettertype', () => {
  const zonder = layoutDynamicStamp(normalizeTemplate(basis).template, {});
  const gemeten = [];
  layoutDynamicStamp(normalizeTemplate({ ...basis, fontFamily: 'Georgia' }).template, {}, (t, s, b, f) => { gemeten.push(f); return 50; });
  assert.deepEqual(gemeten, ['Georgia', 'Georgia']);
  const oud = [];
  layoutDynamicStamp(normalizeTemplate(basis).template, {}, (t, s, b, f) => { oud.push(f); return 50; });
  assert.deepEqual(oud, ['', ''], 'zonder lettertype een lege familie');
  assert.ok(zonder.width > 0);
  // Courier is breder dan Helvetica voor dezelfde tekst.
  assert.ok(measureStampTextStandard('Illiii', 10, false, 'Consolas') > measureStampTextStandard('Illiii', 10, false, ''));
});

test('de PDF krijgt een standaardfont dat op het lettertype lijkt', () => {
  assert.deepEqual(stempelStandaardFonts(''), { regular: 'Helvetica', bold: 'Helvetica-Bold' });
  assert.deepEqual(stempelStandaardFonts('Georgia'), { regular: 'Times-Roman', bold: 'Times-Bold' });
  assert.deepEqual(stempelStandaardFonts('Consolas'), { regular: 'Courier', bold: 'Courier-Bold' });
  assert.deepEqual(stempelStandaardFonts('Verdana'), { regular: 'Helvetica', bold: 'Helvetica-Bold' });
});

test('de appearance van een stempel zonder lettertype is byte voor byte die van vroeger', async () => {
  const ds = { template: normalizeTemplate(basis).template, values: {} };
  const placement = { prefix: '', visW: 120, visH: 50 };
  const zonder = dynamicStampContent(ds, placement);
  const metLeeg = dynamicStampContent({ template: normalizeTemplate({ ...basis, fontFamily: '' }).template, values: {} }, placement);
  assert.equal(zonder, metLeeg);
  const pdf = await PDFDocument.create();
  const fonts = async (ds2) => {
    const annotDict = pdf.context.obj({});
    await writeDynamicStamp({ context: pdf.context, annotDict, ds: ds2, placement: { ...placement, bboxW: 120, bboxH: 50 } });
    const n = annotDict.lookup(PDFName.of('AP')).lookup(PDFName.of('N'));
    const f = n.dict.lookup(PDFName.of('Resources')).lookup(PDFName.of('Font'));
    return ['F1', 'F2'].map((k) => f.lookup(PDFName.of(k)).lookup(PDFName.of('BaseFont')).asString().replace(/^\//, ''));
  };
  assert.deepEqual(await fonts(ds), ['Helvetica', 'Helvetica-Bold']);
  assert.deepEqual(await fonts({ template: normalizeTemplate({ ...basis, fontFamily: 'Georgia' }).template, values: {} }), ['Times-Roman', 'Times-Bold']);
});

test('het dialoogvenster kent de keuze, met dezelfde lettertypelijst als de tekst-eigenschappen', () => {
  const dlg = lees('../solid/components/dialogs/StampTemplatesDialog.jsx');
  assert.match(dlg, /import \{ systemFontList \} from '\.\.\/\.\.\/stores\/fontStore\.js'/);
  assert.match(dlg, /id="stpl-font"/);
  assert.match(dlg, /change\('fontFamily', e\.currentTarget\.value\)/);
  assert.match(lees('../solid/components/properties-panel/TextFormatSection.jsx'), /import \{ systemFontList \} from '\.\.\/\.\.\/stores\/fontStore\.js'/);
  for (const taal of ['en', 'nl', 'de', 'fr']) {
    const d = JSON.parse(lees(`../i18n/locales/${taal}/dialogs.json`));
    assert.ok(d.stampTemplates.font && d.stampTemplates.fontDefault, taal);
  }
});
