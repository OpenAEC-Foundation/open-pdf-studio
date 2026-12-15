import assert from 'node:assert/strict';
import test from 'node:test';
import { PDFDocument, PDFName, PDFString } from 'pdf-lib';
import { schrijfRadioWaarde } from './radio-fields.js';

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
