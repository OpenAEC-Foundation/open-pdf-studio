import assert from 'node:assert/strict';
import test from 'node:test';
import { PDFDocument, PDFName, PDFString } from 'pdf-lib';
import { radioStanden, radioWeergaveData, schrijfRadioWaarde } from './radio-fields.js';

async function fixture({ duplicate = false, noOpt = false } = {}) {
  const pdf = await PDFDocument.create();
  const page = pdf.addPage();
  const group = pdf.getForm().createRadioGroup('choice');
  for (const [i, option] of ['first', 'second', 'third'].entries()) {
    group.addOptionToPage(option, page, { x: 30 + i * 40, y: 60, width: 20, height: 20 });
  }
  if (duplicate) group.acroField.dict.set(PDFName.of('Opt'), pdf.context.obj(['same', 'same', 'third'].map(PDFString.of)));
  if (noOpt) group.acroField.dict.delete(PDFName.of('Opt'));
  group.acroField.setValue(group.acroField.getWidgets()[0].getOnValue());
  return { pdf, group };
}

for (const options of [{}, { duplicate: true }, { noOpt: true }]) {
  test(`radio boolean bewaart het exacte widget na twee rondgangen ${JSON.stringify(options)}`, async () => {
    let { pdf, group } = await fixture(options);
    for (const chosen of [1, 0, 2]) {
      const widgets = group.acroField.getWidgets();
      const on = widgets[chosen].getOnValue().decodeText();
      const appearances = widgets.map(w => w.dict.get(PDFName.of('AP')).toString());
      // Zowel voorafgaande als volgende false-waarden mogen de keuze niet wissen.
      for (const [i, w] of widgets.entries()) schrijfRadioWaarde(group, i === chosen, `${group.acroField.Kids().get(i).objectNumber}R`);
      assert.equal(group.acroField.getValue().decodeText(), on);
      assert.deepEqual(widgets.map(w => w.dict.get(PDFName.of('AP')).toString()), appearances, 'bestaande weergaven blijven behouden');
      for (let round = 0; round < 2; round++) {
        pdf = await PDFDocument.load(await pdf.save());
        group = pdf.getForm().getRadioGroup('choice');
        assert.equal(group.acroField.getValue().decodeText(), on);
        assert.deepEqual(group.acroField.getWidgets().map(w => w.getAppearanceState()?.decodeText()), widgets.map((_, i) => i === chosen ? on : 'Off'));
      }
    }
  });
}

test('ontbrekende of onbekende widgetwaarde wijzigt de bestaande selectie niet', async () => {
  const { group } = await fixture();
  const original = group.acroField.getValue();
  for (const buttonValue of [undefined, null, '', 'not-a-widget']) schrijfRadioWaarde(group, true, buttonValue);
  assert.equal(group.acroField.getValue(), original);
});

test('alleen false, null of undefined wist geen bestaande selectie', async () => {
  const { group } = await fixture();
  const original = group.acroField.getValue();
  for (const v of [false, null, undefined]) schrijfRadioWaarde(group, v, original.decodeText());
  assert.equal(group.acroField.getValue(), original);
});

test('bestaande stringexportwaarde blijft ondersteund', async () => {
  const { group } = await fixture();
  schrijfRadioWaarde(group, 'third');
  assert.equal(group.getSelected(), 'third');
  schrijfRadioWaarde(group, 'Off');
  assert.equal(group.getSelected(), undefined);
});

test('widgetreferentie met een niet-nul generatie wordt herkend', async () => {
  const { PDFRef } = await import('pdf-lib');
  const { pdf, group } = await fixture();
  const widget = group.acroField.getWidgets()[1];
  const ref = PDFRef.of(pdf.context.largestObjectNumber + 1, 7);
  pdf.context.assign(ref, widget.dict);
  group.acroField.Kids().set(1, ref);
  schrijfRadioWaarde(group, true, `${ref.objectNumber}R7`);
  assert.equal(group.acroField.getValue(), widget.getOnValue());
});

test('een samengevoegd veld/widget zonder Kids kan worden gekozen', async () => {
  const { pdf, group } = await fixture();
  const widget = group.acroField.getWidgets()[1];
  for (const [key, value] of widget.dict.entries()) {
    if (key !== PDFName.of('Parent')) group.acroField.dict.set(key, value);
  }
  group.acroField.dict.delete(PDFName.of('Kids'));
  group.acroField.setValue(PDFName.of('Off'));
  schrijfRadioWaarde(group, true, `${group.ref.objectNumber}R`);
  assert.equal(group.acroField.getValue(), widget.getOnValue());
});

test('weergave onderscheidt dubbele exportteksten zonder actiegegevens te veranderen', async () => {
  const { radioWeergaveData } = await import('./radio-fields.js');
  const { pdf, group } = await fixture({ duplicate: true });
  const widgets = group.acroField.getWidgets();
  group.acroField.dict.set(PDFName.of('DV'), widgets[2].getOnValue());
  for (const [index, widget] of widgets.entries()) {
    const ann = Object.freeze({ radioButton: true, fieldName: 'choice', id: `${group.acroField.Kids().get(index).objectNumber}R`, buttonValue: index < 2 ? 'same' : 'third', fieldValue: 'same', defaultFieldValue: 'third', actions: { MouseUp: ['unchanged'] } });
    const display = radioWeergaveData(pdf, ann);
    assert.equal(display.buttonValue, widget.getOnValue().decodeText());
    assert.equal(display.fieldValue, widgets[0].getOnValue().decodeText());
    assert.equal(display.defaultFieldValue, widgets[2].getOnValue().decodeText());
    assert.equal(ann.fieldValue, 'same');
    assert.equal(display.actions, ann.actions);
  }
});

test('weergave blijft documentgebonden bij dezelfde widgetreferenties', async () => {
  const { radioWeergaveData } = await import('./radio-fields.js');
  const a = await fixture({ duplicate: true });
  const b = await fixture({ duplicate: true });
  b.group.acroField.setValue(b.group.acroField.getWidgets()[1].getOnValue());
  const ann = { radioButton: true, fieldName: 'choice', id: `${a.group.acroField.Kids().get(0).objectNumber}R` };
  assert.notEqual(radioWeergaveData(a.pdf, ann).fieldValue, radioWeergaveData(b.pdf, ann).fieldValue);
});

test('onbekende en andere velden behouden de oorspronkelijke weergavegegevens', async () => {
  const { radioWeergaveData } = await import('./radio-fields.js');
  const { pdf } = await fixture();
  for (const ann of [{ radioButton: false }, { radioButton: true, fieldName: 'unknown', id: '1R' }, { radioButton: true, fieldName: 'choice', id: 'missing' }]) {
    assert.equal(radioWeergaveData(pdf, ann), ann);
    assert.equal(radioWeergaveData(null, ann), ann);
  }
});

// De widgets zoals pdf.js ze geeft, door de weergavehelper.
const getoond = (pdf, group) => group.acroField.getWidgets().map((_, i) => radioWeergaveData(pdf, {
  radioButton: true, fieldName: 'choice', id: `${group.acroField.Kids().get(i).objectNumber}R`,
})).map(a => a.fieldValue === a.buttonValue);

test('zonder /V bepaalt de weergavestand de keuze (#1584)', async () => {
  const { pdf, group } = await fixture();
  const widgets = group.acroField.getWidgets();
  group.acroField.dict.delete(PDFName.of('V'));
  assert.deepEqual(getoond(pdf, group), [true, false, false]);
  assert.equal(group.acroField.dict.get(PDFName.of('V')), undefined, 'tonen wijzigt het bestand niet');
  widgets[0].setAppearanceState(PDFName.of('Off'));
  assert.deepEqual(getoond(pdf, group), [false, false, false], 'alles uit blijft uit');
  widgets[0].setAppearanceState(widgets[0].getOnValue());
  widgets[1].setAppearanceState(widgets[1].getOnValue());
  assert.deepEqual(getoond(pdf, group), [false, false, false], 'twee verschillende aan-standen: niets gekozen');
});

test('een aanwezige /V blijft leidend boven de weergavestand (#1584)', async () => {
  const { pdf, group } = await fixture();
  group.acroField.dict.set(PDFName.of('V'), PDFName.of('Off'));
  assert.deepEqual(getoond(pdf, group), [false, false, false]);
});

test('de groep herkent bij gelijke exportteksten de gekozen widget zonder /V', async () => {
  const { pdf, group } = await fixture({ duplicate: true });
  const widgets = group.acroField.getWidgets();
  group.acroField.setValue(widgets[1].getOnValue());
  group.acroField.dict.delete(PDFName.of('V'));
  const standen = radioStanden(pdf, 'choice');
  assert.deepEqual([...standen.values()], [false, true, false]);
  assert.equal(standen.get(`${group.acroField.Kids().get(1).objectNumber}R`), true);
  assert.equal(radioStanden(null, 'choice').size, 0);
});

test('alleen een volledig uitgeschakelde groep wist de eerder opgeslagen keuze', async () => {
  const { group } = await fixture();
  const ids = group.acroField.getWidgets().map((_, i) => `${group.acroField.Kids().get(i).objectNumber}R`);
  const waarden = new Map([[ids[0], false], [ids[1], false]]);
  const opslag = { getRawValue: id => ({ value: waarden.get(id) }) };
  schrijfRadioWaarde(group, false, ids[0], opslag);
  assert.equal(group.getSelected(), 'first', 'de derde knop is nog onbekend');
  waarden.set(ids[2], true);
  schrijfRadioWaarde(group, false, ids[0], opslag);
  assert.equal(group.getSelected(), 'first', 'een buurknop staat aan');
  waarden.set(ids[2], false);
  schrijfRadioWaarde(group, false, ids[0], opslag);
  assert.equal(group.getSelected(), undefined);
});
