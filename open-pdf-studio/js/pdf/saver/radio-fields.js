import { PDFName, PDFRadioGroup, PDFRef } from 'pdf-lib';

// PDF.js bewaart per radiowidget een boolean. pdf-lib.select verwacht juist
// exporttekst; true doorgeven faalt, en exporttekst kan dubbel voorkomen.
export function schrijfRadioWaarde(field, value, annotId, opslag) {
  if (value === true) {
    const on = radioWidget(field, annotId)?.getOnValue();
    if (!on) return;
    // De echte aan-waarde zet /V en alle /AS-standen, met behoud van /AP.
    field.acroField.setValue(on);
  } else if (typeof value === 'string') {
    if (value === 'Off') field.clear();
    else field.select(value);
  }
  // Eén uitgeschakelde buurknop mag de keuze niet wissen. Na ongedaan
  // maken tot een lege groep staan alle widgets expliciet uit, ook wanneer
  // de tussentijdse keuze al in de bron van de volgende save staat.
  if (value === false && opslag && widgetId(field, 0) === annotId &&
      field.acroField.getWidgets().every((_, i) => opslag.getRawValue(widgetId(field, i))?.value === false)) {
    field.clear();
  }
}

function widgetId(field, i) {
  const kids = field.acroField.Kids();
  const ref = kids ? kids.get(i) : field.ref;
  return ref instanceof PDFRef ? `${ref.objectNumber}R${ref.generationNumber || ''}` : null;
}

function radioWidget(field, annotId) {
  return field.acroField.getWidgets().find((_, i) => widgetId(field, i) === annotId);
}

// Ook de oude keuze op een nog niet getoonde pagina hoort bij de groep.
export function radioStanden(pdf, naam) {
  const standen = new Map();
  try {
    const field = pdf?.getForm().getField(naam);
    if (!(field instanceof PDFRadioGroup)) return standen;
    const keuze = groepWaarde(field);
    for (const [i, widget] of field.acroField.getWidgets().entries()) {
      const id = widgetId(field, i);
      if (id) standen.set(id, widget.getOnValue()?.decodeText() === keuze);
    }
  } catch { /* bij een onleesbaar veld blijven de zichtbare widgets bruikbaar */ }
  return standen;
}

// De waarde die de groep toont. /V (ook geerfd) beslist. Ontbreekt /V, dan
// geldt de weergavestand van de widgets (/AS), zoals andere lezers tonen
// (#1584): alleen als alle widgets die aan staan dezelfde aan-waarde hebben.
// Bij verschillende aan-standen wordt er niets gekozen. Het bestand verandert
// hier niet.
function groepWaarde(field) {
  if (field.acroField.getInheritableAttribute(PDFName.of('V')) !== undefined) {
    return field.acroField.getValue().decodeText();
  }
  const aan = new Set();
  for (const widget of field.acroField.getWidgets()) {
    const stand = widget.getAppearanceState();
    if (stand && stand === widget.getOnValue()) aan.add(stand);
  }
  return aan.size === 1 ? [...aan][0].decodeText() : 'Off';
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
      fieldValue: groepWaarde(field),
      defaultFieldValue: defaultValue instanceof PDFName ? defaultValue.decodeText() : 'Off',
    };
  } catch {
    return ann;
  }
}
