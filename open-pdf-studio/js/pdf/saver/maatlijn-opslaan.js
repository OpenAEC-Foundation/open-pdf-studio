// Opslaan van een maat (measureDistance) als /Line /IT /LineDimension met
// /Measure, hulplijnen (/L + /LL) en een vector-appearance.
//
// Een maat uit een ander programma neemt zijn opmaak mee in het model
// (loader/maatlijn-uit-bestand.js): holle punten (headFill false), het
// bijschrift in de lijn (dimTextPosition 'inline'), tekstgrootte en
// tekstkleur. Na opslaan staat er OPS_Subtype in het bestand en geldt hij als
// eigen maat; die opmaak gaat daarom mee in eigen sleutels:
//   OPS_HeadFill false      holle punten
//   OPS_DimTextPos /Inline  bijschrift in de lijn
//   OPS_LabelColor [r g b]  tekstkleur
//   OPS_FontSize getal      ingestelde tekstgrootte (pt), ook bij eigen maten
// Uitloop en hulplijnen gaan al mee in de plattegrondsleutels
// (saver/plattegrond-meta.js). Zonder ingestelde tekstgrootte blijft de
// historische standaard 11 pt gelden.

import { PDFName, PDFString } from 'pdf-lib';
import { hexToColorArray } from '../../utils/colors.js';
import { buildBorderStyle, computeAnnotFlags } from './utils.js';
import { pdfTextString } from './pdf-text.js';
import { maatKopNaarLE, maatKoppenSleutel } from '../lijnkoppen.js';
import { schrijfPlattegrondMeta } from './plattegrond-meta.js';
import { buildMeasureDistanceAP, buildInlineMaatAP } from './appearance-vectors.js';
import { attachVectorAP } from './vector-ap.js';
import { writeDimensionMeasure, meetContents } from './dimension-measure.js';
import { maatlijnTekst, maatLabelRuimte, maatTekstMarge } from '../../annotations/maat-label.js';
import { maatlijnGeometrie, maatlijnVelden, papierMmNaarPt } from '../../annotations/maatlijn-geometrie.js';
import { inlineMaatlijn, helveticaBreedte } from '../../annotations/maatlijn-inline.js';
import { SPOT_COORD } from '../../annotations/spot-coord.js';

/** Een maat met opmaak uit een ander programma (zie de kop van dit bestand). */
export function heeftOvergenomenOpmaak(ann) {
  return ann?.dimTextPosition === 'inline' || ann?.headFill === false || !!ann?.labelColor;
}

/** De eigen sleutel voor holle punten; ook voor pijlen en omtrekmaten (saver.js). */
export function kopVullingSleutels(ann) {
  return ann?.headFill === false ? { OPS_HeadFill: false } : {};
}

/** Opmaak die bij opslaan en heropenen behouden moet blijven. */
export function maatlijnStijlSleutels(ann) {
  const uit = { ...kopVullingSleutels(ann) };
  if (ann?.dimTextPosition === 'inline') uit.OPS_DimTextPos = PDFName.of('Inline');
  if (ann?.labelColor) uit.OPS_LabelColor = hexToColorArray(ann.labelColor);
  if (Number.isFinite(Number(ann?.fontSize)) && Number(ann.fontSize) > 0) {
    uit.OPS_FontSize = Number(ann.fontSize);
  }
  return uit;
}

// Ruimte rondom een gecentreerde maatkop, onafhankelijk van de lijnhoek.
// De schuine pijlstaart is verder weg dan de puntmaat; /Rect én /AP /BBox
// moeten ook grote punten zonder bijschrift volledig omvatten (#1491).
function kopRuimte(stijl, maat, lijndikte) {
  if (stijl === 'none') return 0;
  const straal = stijl === 'openCircle' ? 4
    : stijl === 'circle' ? maat / 3
    : stijl === 'square' ? Math.SQRT2 * maat / 3
    : ['diamond', 'slash', 'butt'].includes(stijl) ? maat / 2
    : maat * 2 / Math.sqrt(3);
  return straal + Math.max(1, lijndikte); // inclusief verstek en haarlijn
}

const rond = (n) => Math.round(n * 1e6) / 1e6;

/**
 * Het annotatiewoordenboek van een maat, met appearance. `ann` staat al in
 * het ongedraaide paginaframe (saver.js); `convertX`/`convertY` rekenen naar
 * PDF-coördinaten. `paginaRotatie` is de /Rotate van de pagina.
 */
export function maatlijnAnnotatie({ ann, annRaw = ann, doc, preferences, scaleSources,
  context, convertX, convertY, opacity, borderWidth, paginaRotatie = 0 }) {
  let annotDict;
  const overgenomen = heeftOvergenomenOpmaak(ann);
  const inline = ann.dimTextPosition === 'inline';
  const label = ann.measureShowLabel === false ? '' : maatlijnTekst(ann.measureText, ann.dimShowUnit);
  const draaiing = (Number(paginaRotatie) || 0) * Math.PI / 180;
  const mapDimHead = maatKopNaarLE;
  // Save as Line annotation with Measure dictionary
  // Data model: startX/Y = dimension line, leaderX/Y = base object points
  const mdx1 = convertX(ann.startX);
  const mdy1 = convertY(ann.startY);
  const mdx2 = convertX(ann.endX);
  const mdy2 = convertY(ann.endY);

  // Compute rect including all points, plus room for the label that
  // sits above the line (the /AP BBox is the Rect: a tight Rect
  // would clip the text in other viewers).
  const mdPad = Math.max(
    kopRuimte(ann.startHead || 'openCircle', ann.headSize || 12, borderWidth),
    kopRuimte(ann.endHead || 'openCircle', ann.headSize || 12, borderWidth),
    maatLabelRuimte({
      fontSize: ann.fontSize, startHead: ann.startHead || 'openCircle',
      endHead: ann.endHead || 'openCircle', headSize: ann.headSize || 12,
      tekst: label,
    }));
  let mdRectMinX = Math.min(mdx1, mdx2) - mdPad;
  let mdRectMinY = Math.min(mdy1, mdy2) - mdPad;
  let mdRectMaxX = Math.max(mdx1, mdx2) + mdPad;
  let mdRectMaxY = Math.max(mdy1, mdy2) + mdPad;
  // De uitloop van de maatlijn en de doorloop van de hulplijnen
  // (maatlijn-geometrie.js) vallen ook binnen de Rect.
  const mdGeo = maatlijnGeometrie(maatlijnVelden(ann));
  for (const l of [mdGeo.maatlijn, ...mdGeo.hulplijnen]) {
    for (const [gx, gy] of [[convertX(l.x1), convertY(l.y1)], [convertX(l.x2), convertY(l.y2)]]) {
      mdRectMinX = Math.min(mdRectMinX, gx - 2); mdRectMaxX = Math.max(mdRectMaxX, gx + 2);
      mdRectMinY = Math.min(mdRectMinY, gy - 2); mdRectMaxY = Math.max(mdRectMaxY, gy + 2);
    }
  }
  // Een versleept masker kan ver buiten de maat liggen. Neem ook de
  // gedraaide hoeken mee, zodat de /BBox het vlak niet afknipt.
  function neemMaskerMee(x, y, hoogte) {
    if (!ann.dimLabelMask || !label) return;
    const r = Math.hypot(helveticaBreedte(label, ann.fontSize || 11) / 2 + 2, hoogte + 2);
    const px = convertX(x), py = convertY(y);
    mdRectMinX = Math.min(mdRectMinX, px - r); mdRectMaxX = Math.max(mdRectMaxX, px + r);
    mdRectMinY = Math.min(mdRectMinY, py - r); mdRectMaxY = Math.max(mdRectMaxY, py + r);
  }
  // Bijschrift in de lijn: ook de staarten en punten van een korte maat.
  if (inline) {
    const fs = Number(ann.fontSize) > 0 ? Number(ann.fontSize) : 11;
    const il = inlineMaatlijn({
      ...maatlijnVelden(ann), lineWidth: borderWidth, startHead: ann.startHead, endHead: ann.endHead,
      tekstBreedte: helveticaBreedte(label, fs), fontSize: fs,
      tekstOffsetX: ann.textOffsetX, tekstOffsetY: ann.textOffsetY, draaiing,
    });
    neemMaskerMee(il.tekst.x, il.tekst.y, fs);
    const marge = (ann.headSize || 12) + (borderWidth || 0) + 2;
    for (const l of il.lijnstukken) {
      for (const [gx, gy] of [[convertX(l.x1), convertY(l.y1)], [convertX(l.x2), convertY(l.y2)]]) {
        mdRectMinX = Math.min(mdRectMinX, gx - marge); mdRectMaxX = Math.max(mdRectMaxX, gx + marge);
        mdRectMinY = Math.min(mdRectMinY, gy - marge); mdRectMaxY = Math.max(mdRectMaxY, gy + marge);
      }
    }
  } else if (ann.dimLabelMask && label) {
    neemMaskerMee((ann.startX + ann.endX) / 2 + (ann.textOffsetX || 0),
      (ann.startY + ann.endY) / 2 + (ann.textOffsetY || 0),
      maatTekstMarge(ann) + (ann.fontSize || 11));
  }

  // PDF /L = base object points when leaders exist, else dimension line
  let pdfLX1 = mdx1, pdfLY1 = mdy1, pdfLX2 = mdx2, pdfLY2 = mdy2;

  const mdDict = {
    Type: 'Annot',
    Subtype: 'Line',
    C: hexToColorArray(ann.strokeColor || '#ff0000'),
    CA: opacity,
    T: pdfTextString(ann.author || 'User'),
    Contents: pdfTextString(ann.measureText || ''),
    M: PDFString.of(new Date().toISOString()),
    IT: PDFName.of('LineDimension'),
    OPS_Subtype: PDFString.of('measureDistance'),
    LE: [PDFName.of(mapDimHead(ann.startHead)), PDFName.of(mapDimHead(ann.endHead))],
    F: computeAnnotFlags(ann)
  };

  // De opmerking van de gebruiker (#1452): /Contents houdt de meettekst, die
  // andere lezers daar verwachten, dus de opmerking krijgt een eigen sleutel.
  if (typeof ann.text === 'string' && ann.text) mdDict.OPS_Comment = pdfTextString(ann.text);
  // Save custom properties for exact round-trip
  // De exacte koppen (none, gevulde punt) die /LE niet kan zeggen (#1413).
  const koppenSleutel = maatKoppenSleutel(ann.startHead, ann.endHead);
  if (koppenSleutel) mdDict.OPS_LineHeads = pdfTextString(koppenSleutel);
  if (ann.headSize && ann.headSize !== 12) mdDict.OPS_HeadSize = ann.headSize;
  if (ann.measurePrecision != null && ann.measurePrecision !== 2) mdDict.OPS_Precision = ann.measurePrecision;
  // Uitdrukkelijk decimaal (measureFraction 0, core/maat-opmaak.js): een
  // decimale /D alleen zegt dat niet, die schrijft de app voor elke maat.
  if (ann.measureFraction === 0) mdDict.OPS_DimDecimal = true;
  // Spot Coord: het label is een coördinaat, geen lengte (spot-coord.js).
  if (ann.dimKind === SPOT_COORD) mdDict.OPS_DimKind = PDFName.of('SpotCoord');
  // User-dragged text position: offset from the dimension-line
  // midpoint, stored in the same visual frame as the annotation
  // (loader reads it back verbatim — no coordinate conversion).
  if (ann.textOffsetX || ann.textOffsetY) {
    mdDict.OPS_TextOffsetX = ann.textOffsetX || 0;
    mdDict.OPS_TextOffsetY = ann.textOffsetY || 0;
  }
  // Overgenomen opmaak (holle punten, bijschrift in de lijn, tekst).
  Object.assign(mdDict, maatlijnStijlSleutels(ann));

  // Save leader line properties if extension lines exist
  if (ann.leaderStartX !== undefined) {
    // leaderStartX/Y = /L base object points in our data model
    const lsx = convertX(ann.leaderStartX);
    const lsy = convertY(ann.leaderStartY);
    const lex = convertX(ann.leaderEndX);
    const ley = convertY(ann.leaderEndY);
    // /L = base object points
    pdfLX1 = lsx; pdfLY1 = lsy;
    pdfLX2 = lex; pdfLY2 = ley;
    // Compute LL: perpendicular distance from /L base to dimension line
    const lineAngle = Math.atan2(ley - lsy, lex - lsx);
    const perpX = -Math.sin(lineAngle);
    const perpY = Math.cos(lineAngle);
    const ll = (mdx1 - lsx) * perpX + (mdy1 - lsy) * perpY;
    mdDict.LL = ll;
    mdDict.LLE = 5;
    // Een overgenomen maat schrijft /LLE en /LLO zoals hij ze tekent.
    if (overgenomen) {
      if (ann.dimExtOvershootMm !== undefined && ann.dimExtOvershootMm !== null) {
        mdDict.LLE = rond(papierMmNaarPt(ann.dimExtOvershootMm));
      }
      const llo = rond(papierMmNaarPt(ann.dimExtGapMm));
      if (llo > 0) mdDict.LLO = llo;
    }
    // Expand rect to include base points
    mdRectMinX = Math.min(mdRectMinX, lsx, lex);
    mdRectMinY = Math.min(mdRectMinY, lsy, ley);
    mdRectMaxX = Math.max(mdRectMaxX, lsx, lex);
    mdRectMaxY = Math.max(mdRectMaxY, lsy, ley);
  }

  mdDict.L = [pdfLX1, pdfLY1, pdfLX2, pdfLY2];

  mdDict.Rect = [mdRectMinX, mdRectMinY, mdRectMaxX, mdRectMaxY];

  // Keep scale and units machine-readable even when inherited from the page.
  mdDict.Cap = ann.measureShowLabel !== false;
  mdDict.CP = PDFName.of('Inline');

  annotDict = context.obj(mdDict);
  const meting = writeDimensionMeasure(annotDict, context, annRaw, doc, preferences, scaleSources);
  // /Contents met de eenheid erbij: een maat in mm toont alleen het getal,
  // een andere lezer ziet "3530 mm". De tekst van de app gaat mee in
  // OPS_MeasureText (lader: meettekstUitBestand). Een Spot Coord is geen lengte.
  if (ann.dimKind !== SPOT_COORD) {
    const { contents, eigen } = meetContents(ann.measureText, meting.unit);
    if (eigen !== null) {
      annotDict.set(PDFName.of('Contents'), pdfTextString(contents));
      annotDict.set(PDFName.of('OPS_MeasureText'), pdfTextString(eigen));
    }
  }

  annotDict.set(PDFName.of('BS'), buildBorderStyle(context, borderWidth, ann.borderStyle));
  // Vector /AP so the dimension line, extension lines AND the value
  // label render in other viewers (label was Contents-only) — #256.
  // Maat zonder eenheid (dimShowUnit false) en de plattegrond-sleutels.
  schrijfPlattegrondMeta(annotDict, ann, context, convertX, convertY);
  const apOpties = {
    dimLabelMask: ann.dimLabelMask,
    ...maatlijnVelden(ann),
    X: convertX, Y: convertY, strokeColorHex: ann.strokeColor || '#ff0000',
    lineWidth: borderWidth, borderStyle: ann.borderStyle,
    // De tekst zoals het scherm hem toont (maat-label.js).
    text: label,
    textOffsetX: ann.textOffsetX, textOffsetY: ann.textOffsetY,
    fontSize: ann.fontSize, startHead: ann.startHead || 'openCircle',
    endHead: ann.endHead || 'openCircle', headSize: ann.headSize || 12,
    headFill: ann.headFill,
  };
  // Bijschrift in de lijn: lijnstukken, punten en tekst zoals het scherm
  // (annotations/maatlijn-inline.js); anders de tekst boven de lijn.
  const ap = inline
    ? buildInlineMaatAP({ ...apOpties, labelColorHex: ann.labelColor, draaiing })
    : buildMeasureDistanceAP(ann.labelColor ? { ...apOpties, labelColorHex: ann.labelColor } : apOpties);
  attachVectorAP(context, annotDict, ap, mdDict.Rect);
  return annotDict;
}
