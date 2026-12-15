import { PDFRef } from 'pdf-lib';

// PDF.js bewaart per radiowidget een boolean. pdf-lib.select verwacht juist
// exporttekst; true doorgeven faalt, en exporttekst kan dubbel voorkomen.
export function schrijfRadioWaarde(field, value, annotId) {
  if (value === true) {
    const widgets = field.acroField.getWidgets();
    const kids = field.acroField.Kids();
    const index = widgets.findIndex((_, i) => {
      const ref = kids ? kids.get(i) : field.ref;
      return ref instanceof PDFRef && `${ref.objectNumber}R${ref.generationNumber || ''}` === annotId;
    });
    const on = widgets[index]?.getOnValue();
    if (!on) return;
    // De echte aan-waarde zet /V en alle /AS-standen, met behoud van /AP.
    field.acroField.setValue(on);
  } else if (typeof value === 'string') {
    if (value === 'Off') field.clear();
    else field.select(value);
  }
  // false is een uitgeschakelde buurknop, geen opdracht om de groep te wissen.
}
