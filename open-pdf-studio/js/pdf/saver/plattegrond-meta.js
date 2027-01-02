// Eigen sleutels voor de plattegrond-eigenschappen van maten en meetvlakken.
//
//   OPS_DimNoUnit   true   maatlijn toont alleen het getal (dimShowUnit false)
//   OPS_DimOvershoot, OPS_DimExtGap, OPS_DimExtOvershoot   getal (mm papier)
//                          uitloop maatlijn, vrije afstand en doorloop hulplijn
//   OPS_DimOvershootEnds   /start | /end | /none: waar de uitloop komt
//   OPS_DimChain    tekst  id van de maatketting; OPS_DimRole /chain | /total
//   OPS_NoLabel     true   meting zonder eigen label (measureShowLabel false)
//   OPS_EdgeLengths true   meetvlak toont de lengte van elke zijde
//                          (measureShowEdgeLengths, #536); de maten zelf
//                          staan in de appearance
//   OPS_EdgeFontSize getal  tekstgrootte (pt) van de zijdematen, alleen als die
//                          van 11 pt afwijkt (measureEdgeFontSize, #1529)
//   OPS_EdgeLabelOffsets tekst  verschoven zijdematen als JSON [[zijde, dx, dy], ...]
//                          in PDF-eenheden ten opzichte van de standaardplaats
//                          (measureEdgeLabelOffsets, #1529); de maten staan al
//                          op die plek in de appearance
//   OPS_ShowPerimeter true meetvlak toont de omtrek achter de oppervlakte in
//                          zijn label (measureShowPerimeter, #1464); /Contents
//                          blijft de oppervlakte alleen. Zonder sleutel: uit
//   OPS_Depth       getal  diepte van een maat, omtrek of meetvlak (#311), in
//                          de eenheid van de meting (measureDepth)
//   OPS_AreaUnit    tekst  eenheid waarin een meetvlak zijn oppervlakte toont
//   OPS_MeasureName tekst  de naam van een meetvlak (eigenschappenpaneel)
//                          (measureAreaUnit, #1129): ac, ha, m², ft²; zonder
//                          sleutel het kwadraat van de lengte-eenheid
//   OPS_RuimteZaad  [x y]  zaadpunt van een ruimte, in PDF-coördinaten
//   OPS_RuimteNaam  tekst  de naam van die ruimte
//   OPS_RuimteNummer tekst het nummer van die ruimte
//   OPS_Openings    tekst  de gehoste openingen van een wand (#1229), als
//                          JSON: [{ key, afstandMm, breedteMm, soort, zijde }].
//                          `key` staat ook in het kozijnsymbool
//                          (params.hostKey); daarmee koppelt de lader ze weer
//
// Het zaadpunt is hoe `app_floorplan {action:"rooms", refresh:true}` een
// geplaatst ruimtevlak terugvindt; zonder deze sleutel was het na heropenen
// een los meetvlak. De lader leest ze in loader/plattegrond-meta.js.

import { PDFName } from 'pdf-lib';
import { pdfTextString } from './pdf-text.js';
import { oppervlakteEenheid } from '../../annotations/oppervlakte-eenheid.js';
import { wandOpeningen, OPENING_SOORTEN } from '../../annotations/wand-openingen.js';
import { zijdeTekstGrootte, zijdeOffsets, ZIJDE_TEKST_GROOTTE } from '../../annotations/vlak-zijden.js';

/**
 * De verschoven zijdematen zoals ze in het bestand komen: [[zijde, dx, dy], ...]
 * in PDF-eenheden (y omhoog), gesorteerd op zijde. `X`/`Y` zijn de omrekening
 * van de saver; een verschuiving is het verschil van twee punten, dus een
 * eventuele verplaatsing valt weg.
 */
export function zijdeOffsetsVoorBestand(ann, X, Y) {
  const rond = (v) => Math.round(v * 1000) / 1000;
  return Object.entries(zijdeOffsets(ann))
    .map(([i, v]) => [Number(i), rond(X(v.x) - X(0)), rond(Y(v.y) - Y(0))])
    .sort((a, b) => a[0] - b[0]);
}

/**
 * De openingen van een wand zoals ze in het bestand komen: alleen wat een
 * opening beschrijft, zonder de annotatie-id (die verandert bij heropenen).
 */
export function openingenVoorBestand(wand) {
  return wandOpeningen(wand)
    .filter((o) => typeof o.key === 'string' && o.key)
    .map((o) => ({
      key: o.key,
      afstandMm: Math.round(Number(o.afstandMm) * 1000) / 1000,
      breedteMm: Math.round(Number(o.breedteMm) * 1000) / 1000,
      soort: OPENING_SOORTEN.includes(o.soort) ? o.soort : 'deur',
      zijde: Number(o.zijde) === -1 ? -1 : 1,
    }));
}

/** Getalvelden van een maat en hun sleutel (papiermillimeters). */
export const MAAT_GETALLEN = Object.freeze([
  ['dimLineOvershootMm', 'OPS_DimOvershoot'],
  ['dimExtGapMm', 'OPS_DimExtGap'],
  ['dimExtOvershootMm', 'OPS_DimExtOvershoot'],
]);

/** Waar de uitloop van een maat komt (zie maatlijn-geometrie.js). */
export const EINDEN = Object.freeze(['both', 'start', 'end', 'none']);

/**
 * Zet de plattegrond-sleutels van `ann` op het annotatiewoordenboek.
 * `X`/`Y` rekenen app-coördinaten om naar PDF-coördinaten (zoals overal in
 * de saver). Geeft het aantal geschreven sleutels terug.
 */
export function schrijfPlattegrondMeta(annotDict, ann, context, X, Y) {
  if (!annotDict || !ann) return 0;
  let n = 0;
  const zet = (sleutel, waarde) => { annotDict.set(PDFName.of(sleutel), waarde); n++; };
  if (ann.type === 'wall') {
    const openingen = openingenVoorBestand(ann);
    if (openingen.length) zet('OPS_Openings', pdfTextString(JSON.stringify(openingen)));
    return n;
  }
  if (ann.type === 'measureDistance') {
    if (ann.dimShowUnit === false) zet('OPS_DimNoUnit', context.obj(true));
    // Uitloop en hulplijnen in papiermillimeters (maatlijn-geometrie.js).
    for (const [veld, sleutel] of MAAT_GETALLEN) {
      const v = ann[veld];
      if (v !== null && v !== undefined && v !== '' && Number.isFinite(Number(v))) {
        zet(sleutel, context.obj(Math.max(0, Number(v))));
      }
    }
    if (EINDEN.includes(ann.dimOvershootEnds) && ann.dimOvershootEnds !== 'both') {
      zet('OPS_DimOvershootEnds', PDFName.of(ann.dimOvershootEnds));
    }
    // Welke ketting en welke rol: zo is een ketting na heropenen nog als
    // geheel te verlengen of in te korten.
    if (typeof ann.opsKettingId === 'string' && ann.opsKettingId) zet('OPS_DimChain', pdfTextString(ann.opsKettingId));
    if (ann.opsMaatRol === 'chain' || ann.opsMaatRol === 'total') zet('OPS_DimRole', PDFName.of(ann.opsMaatRol));
  }
  // Diepte (#311): maat, omtrek en meetvlak.
  if (['measureDistance', 'measurePerimeter', 'measureArea'].includes(ann.type)) {
    if (ann.measureShowLabel === false) zet('OPS_NoLabel', context.obj(true));
    if (ann.type === 'measureDistance') {
      // De maatlijn bewaart haar tekstgrootte al in OPS_FontSize.
      if (/^#[0-9a-f]{6}$/i.test(ann.dimLabelMask)) zet('OPS_DimLabelMask', pdfTextString(ann.dimLabelMask));
    } else if (Number.isFinite(ann.fontSize) && ann.fontSize > 0) {
      zet('OPS_MeasureLabelSize', context.obj(ann.fontSize));
    }
    const d = Number(ann.measureDepth);
    if (Number.isFinite(d) && d > 0) zet('OPS_Depth', context.obj(d));
  }
  if (ann.type === 'measureArea') {
    if (ann.measureShowEdgeLengths === true) zet('OPS_EdgeLengths', context.obj(true));
    if (ann.measureShowPerimeter === true) zet('OPS_ShowPerimeter', context.obj(true));
    // Eigen tekstgrootte en verschoven zijdematen (#1529); zonder sleutel de
    // standaard van 11 pt op de standaardplaats, zoals oudere bestanden.
    const maatGrootte = zijdeTekstGrootte(ann);
    if (maatGrootte !== ZIJDE_TEKST_GROOTTE) zet('OPS_EdgeFontSize', context.obj(maatGrootte));
    if (typeof X === 'function' && typeof Y === 'function') {
      const verschoven = zijdeOffsetsVoorBestand(ann, X, Y);
      if (verschoven.length) zet('OPS_EdgeLabelOffsets', pdfTextString(JSON.stringify(verschoven)));
    }
    const vlakEenheid = oppervlakteEenheid(ann.measureAreaUnit);
    if (vlakEenheid) zet('OPS_AreaUnit', pdfTextString(vlakEenheid));
    // De naam uit het eigenschappenpaneel (#1320): die stond nergens in het
    // bestand en was na opslaan en heropenen weg, ook in de hoeveelheden.
    if (typeof ann.measureName === 'string' && ann.measureName) {
      zet('OPS_MeasureName', pdfTextString(ann.measureName));
    }
    const z = ann.opsRuimteZaad;
    if (z && Number.isFinite(z.x) && Number.isFinite(z.y)) {
      zet('OPS_RuimteZaad', context.obj([X(z.x), Y(z.y)]));
    }
    if (typeof ann.opsRuimteNaam === 'string' && ann.opsRuimteNaam) {
      zet('OPS_RuimteNaam', pdfTextString(ann.opsRuimteNaam));
    }
    if (typeof ann.opsRuimteNummer === 'string' && ann.opsRuimteNummer) {
      zet('OPS_RuimteNummer', pdfTextString(ann.opsRuimteNummer));
    }
  }
  return n;
}
