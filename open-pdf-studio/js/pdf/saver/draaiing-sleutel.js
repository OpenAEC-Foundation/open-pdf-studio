// De hoek van een gedraaide rechthoek voor andere PDF-programma's: de sleutel
// /Rotation op de annotatie (#1330, #1439, #1456).
//
// De app zet de draaiing in de appearance (/Matrix) en in /OPS_Rotation. Een
// ander programma toont de vorm dan goed, maar bouwt hem bij selecteren of
// bewerken opnieuw op uit /Rect en zijn EIGEN hoek, en die ontbrak: de vorm
// sprong terug naar 0 graden.
//
// Wat zulke programma's schrijven, gemeten aan bestanden die daar gemaakt zijn
// (de bijlage van #1456 en tekeningen met samen 432 gedraaide rechthoeken):
// - /Rotation is de draaiing van de /Matrix van de appearance, in graden MET
//   de klok mee: /Rotation 45 hoort bij [cos -sin sin cos] van 45 graden. Dat
//   is ook de richting van `rotation` in het model van de app;
// - het bereik ligt niet vast: 45 en 90, maar ook -356.34 voor 3.66 graden.
//   De app schrijft [0, 360); bij 0 staat de sleutel er niet;
// - /Rect is de omhullende van de gedraaide /BBox; de /BBox is het ongedraaide
//   vak met de rand erin, en /RD (als hij er is) telt in de ruimte van dat
//   ongedraaide vak. Zonder /RD ligt de hartlijn een halve lijndikte binnen de
//   /BBox. Zo schrijft de app een gedraaide vorm al (pdf/vorm-rand-inzet.js):
//   alleen de sleutel ontbrak.
//
// Welke soorten:
// - /Square: ja.
// - /Circle: alleen als het bestand de sleutel op deze ellips al had. In de
//   gemeten bestanden komt geen gedraaide ellips voor.
// - /FreeText: nooit. Daar telt /Rotation OP bij /Rotate en is ook hij de hoek
//   van de /Matrix. De app draait een tekstvak in de inhoud, met een /Matrix
//   zonder draaiing, en geeft de hoek al in /Rotate: met /Rotation erbij zou
//   een ander programma de tekst twee keer draaien.
// - /Polygon, /PolyLine, /Ink en /Line: nooit. De app schrijft de punten zelf
//   al gedraaid.
//
// Bij het LEZEN telt /Rotation niet: PDF-lezers tonen de appearance en negeren
// de sleutel, en de app doet dat ook.
//
// Alleen pdf-lib: ook in node te testen.

import { PDFName, PDFDict, PDFArray, PDFNumber, PDFStream } from 'pdf-lib';

const N = (n) => PDFName.of(n);
const SLEUTEL = N('Rotation');
const soortVan = (dict) => dict.get(N('Subtype'))?.toString();

/** Een hoek als waarde voor /Rotation: [0, 360), op 1e-4 graad; 0 = geen sleutel. */
export function draaiSleutelWaarde(graden) {
  if (!Number.isFinite(graden)) return 0;
  const r = Math.round((((graden % 360) + 360) % 360) * 1e4) / 1e4;
  return r >= 360 ? 0 : r;
}

/**
 * De draaiing van de /Matrix van de appearance, in graden met de klok mee;
 * null zonder appearance of /Matrix, of als die meer doet dan draaien.
 */
function matrixDraaiing(context, dict) {
  const ap = context.lookup(dict.get(N('AP')));
  const stroom = ap instanceof PDFDict ? context.lookup(ap.get(N('N'))) : null;
  const arr = stroom instanceof PDFStream ? context.lookup(stroom.dict.get(N('Matrix'))) : null;
  if (!(arr instanceof PDFArray) || arr.size() !== 6) return null;
  const [a, b, c, d] = arr.asArray().map((v) => (v instanceof PDFNumber ? v.asNumber() : NaN));
  if (!(Math.abs(a - d) < 1e-4 && Math.abs(b + c) < 1e-4 && Math.abs(Math.hypot(a, b) - 1) < 1e-4)) return null;
  return -Math.atan2(b, a) * 180 / Math.PI;
}

const zelfdeHoek = (a, b) => Math.abs((((a - b) % 360) + 540) % 360 - 180) < 0.01;

/**
 * Zet /Rotation op een woordenboek dat de saver net uit het model schreef, of
 * haal hem weg. Alleen als de appearance dezelfde hoek draait: een sleutel die
 * iets anders zegt dan wat een lezer toont, is erger dan geen sleutel.
 * @param {import('pdf-lib').PDFContext} context
 * @param {PDFDict} dict  het nieuwe woordenboek, met zijn /AP
 * @param {number|undefined} rotatie  graden met de klok mee, uit het model
 * @param {PDFDict|null} [bron]  het woordenboek waar de annotatie uit komt
 */
export function zetDraaiSleutel(context, dict, rotatie, bron = null) {
  if (!(dict instanceof PDFDict)) return;
  const soort = soortVan(dict);
  const mag = soort === '/Square'
    || (soort === '/Circle' && bron instanceof PDFDict && soortVan(bron) === soort && bron.get(SLEUTEL) !== undefined);
  const waarde = mag ? draaiSleutelWaarde(rotatie) : 0;
  const getekend = waarde ? matrixDraaiing(context, dict) : null;
  if (getekend !== null && zelfdeHoek(getekend, waarde)) dict.set(SLEUTEL, PDFNumber.of(waarde));
  else dict.delete(SLEUTEL);
}

/**
 * Een rechthoek die een eerdere versie van de app draaide en die de gebruiker
 * niet veranderde: zijn woordenboek blijft staan (bron-behoud.js), met de
 * sleutel erbij. Alleen met /OPS_Rotation, zonder /Rotation, en als de
 * appearance die hoek draait. Al het andere blijft zoals het is.
 * @returns {boolean} of het woordenboek veranderde
 */
export function vulDraaiSleutelAan(context, dict) {
  if (!(dict instanceof PDFDict) || soortVan(dict) !== '/Square' || dict.get(SLEUTEL) !== undefined) return false;
  const eigen = context.lookup(dict.get(N('OPS_Rotation')));
  if (!(eigen instanceof PDFNumber)) return false;
  zetDraaiSleutel(context, dict, eigen.asNumber());
  return dict.get(SLEUTEL) !== undefined;
}
