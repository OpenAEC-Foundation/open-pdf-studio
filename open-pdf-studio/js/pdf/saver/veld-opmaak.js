// Getalopmaak van een tekstveld bij het opslaan (#1442).
//
// Het veld bewaart als waarde (/V) het getal zoals de toetsaanslagregel het
// verwacht (`1234`); de weergave (/AP) toont de opgemaakte tekst
// (`$1,234.00`). Zo geven andere PDF-programma's, die de opmaakactie zelf
// uitvoeren, dezelfde tekst, en ze lezen er nog steeds een getal uit.
// De tekst van de opmaakactie wordt nooit uitgevoerd: getal-opmaak.js
// vergelijkt hem met een vast patroon.

import { PDFDict, PDFHexString, PDFName, PDFRawStream, PDFString, decodePDFRawStream } from 'pdf-lib';
import { leesOpmaakScript, opgemaakteVeldTekst } from '../form-layer/getal-opmaak.js';
import { tekstOngewijzigd, veldLettertype } from './veld-lettertype.js';

const N = (naam) => PDFName.of(naam);

function scriptTekst(context, js) {
  const obj = js ? context.lookup(js) : null;
  if (obj instanceof PDFString || obj instanceof PDFHexString) return obj.decodeText();
  if (obj instanceof PDFRawStream) {
    try {
      const bytes = decodePDFRawStream(obj).decode();
      return new TextDecoder('latin1').decode(bytes);
    } catch {
      return null;
    }
  }
  return null;
}

/** De opmaak (getal-opmaak.js) die de opmaakactie van dit veld of widget noemt, of `null`. */
export function leesVeldOpmaak(field) {
  const context = field.doc.context;
  const dicts = [field.acroField.dict, ...field.acroField.getWidgets().map((w) => w.dict)];
  for (const dict of dicts) {
    const aa = context.lookup(dict.get(N('AA')));
    if (!(aa instanceof PDFDict)) continue;
    const f = context.lookup(aa.get(N('F')));
    if (!(f instanceof PDFDict)) continue;
    const soort = context.lookup(f.get(N('S')));
    if (!(soort instanceof PDFName) || soort.asString() !== '/JavaScript') continue;
    const opmaak = leesOpmaakScript(scriptTekst(context, f.get(N('JS'))));
    if (opmaak) return opmaak;
  }
  return null;
}

/**
 * Zet een getypte waarde in een tekstveld met getalopmaak: de weergave wordt
 * de opgemaakte tekst, de waarde blijft het getal (`rondOpgemaakteVeldenAf`).
 * @returns {boolean} `true` als het veld hier is afgehandeld; `false`: het
 *   veld heeft geen ondersteunde opmaak of de tekst is geen getal, dan gaat
 *   het zoals voorheen.
 */
export function zetOpgemaaktTekstveld(field, tekst, wachtrij) {
  const opmaak = leesVeldOpmaak(field);
  if (!opmaak) return false;
  const uit = opgemaakteVeldTekst(tekst, opmaak);
  if (!uit) return false;
  if (tekstOngewijzigd(field, uit.waarde)) return true;
  field.setText(uit.getoond);
  wachtrij.push({ field, waarde: uit.waarde });
  return true;
}

/**
 * Maak de weergave van de opgemaakte velden en zet daarna hun waarde terug op
 * het getal. Lukt de opgemaakte weergave niet, dan krijgt het veld zijn waarde
 * zoals getypt en maakt pdf-lib de weergave zoals voorheen.
 */
export function rondOpgemaakteVeldenAf(pdfDocLib, wachtrij) {
  for (const { field, waarde } of wachtrij) {
    try {
      if (field.needsAppearancesUpdate()) {
        const widgets = field.acroField.getWidgets();
        const eigen = widgets.length ? veldLettertype(pdfDocLib, widgets[0].dict) : null;
        field.updateAppearances(eigen?.font ?? pdfDocLib.getForm().getDefaultFont());
      }
      field.acroField.dict.set(N('V'), PDFHexString.fromText(waarde));
    } catch {
      try { field.setText(waarde); } catch { /* alleen-lezen of onbruikbaar veld */ }
    }
  }
}
