import { PDFName, PDFRadioGroup, PDFRef } from 'pdf-lib';

// PDF.js bewaart per radiowidget een boolean. pdf-lib.select verwacht juist
// exporttekst; true doorgeven faalt, en exporttekst kan dubbel voorkomen.
export function schrijfRadioWaarde(field, value, annotId) {
  if (value === true) {
    const on = radioWidget(field, annotId)?.getOnValue();
    if (!on) return;
    // De echte aan-waarde zet /V en alle /AS-standen, met behoud van /AP.
    field.acroField.setValue(on);
  } else if (typeof value === 'string') {
    if (value === 'Off') field.clear();
    else field.select(value);
  }
  // false is een uitgeschakelde buurknop, geen opdracht om de groep te wissen.
}

function radioWidget(field, annotId) {
  const widgets = field.acroField.getWidgets();
  const kids = field.acroField.Kids();
  const index = widgets.findIndex((_, i) => {
    const ref = kids ? kids.get(i) : field.ref;
    return ref instanceof PDFRef && `${ref.objectNumber}R${ref.generationNumber || ''}` === annotId;
  });
  return widgets[index];
}

// PDF.js 6 vertaalt /V en de aan-waarde naar /Opt-exporttekst. Bij dubbele
// exporttekst worden zo twee verschillende knoppen gelijk. Alleen de kopie
// voor de HTML-laag gebruikt de ruwe namen; formulieracties houden hun exporttekst.
export function radioWeergaveData(pdf, ann) {
  if (!pdf || !ann.radioButton) return ann;
  try {
    const field = pdf.getForm().getField(ann.fieldName);
    if (!(field instanceof PDFRadioGroup)) return ann;
    const on = radioWidget(field, ann.id)?.getOnValue();
    if (!on) return ann;
    const defaultValue = pdf.context.lookup(field.acroField.getInheritableAttribute(PDFName.of('DV')));
    return {
      ...ann,
      buttonValue: on.decodeText(),
      fieldValue: field.acroField.getValue().decodeText(),
      defaultFieldValue: defaultValue instanceof PDFName ? defaultValue.decodeText() : 'Off',
    };
  } catch {
    return ann;
  }
}
