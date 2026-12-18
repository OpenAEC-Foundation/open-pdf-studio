import { meetPunt } from './meet-punt.js';
import { tekenDocument as getActiveDocument } from './rendering/document-context.js';
import { batch } from 'solid-js';
import { roundingStep } from './measurement-rounding.js';
import { state } from '../core/state.js';
import { openDialog } from '../bridge.js';
import { redrawAnnotations, redrawContinuous } from './rendering.js';
import { savePreferences } from '../core/preferences.js';
import { getScaleForPoint } from './scale-bar.js';
import { getScaleFromRegion } from './scale-region.js';
import { documentSchaalOpPagina } from './scale-region-scale.js';
import { schaalBronnen, metSchaalBronnen } from './schaal-bronnen.js';
import { cloneAnnotation } from './factory.js';
import { leesOpslagJson, schrijfOpslagJson, verwijderOpslag } from '../core/opslag.js';
import { nettoVlakOppervlak } from './vlak-ringen.js';
import { vlakZijden, lengteEenheid } from './vlak-zijden.js';
import { vlakWeergave, isAlleenOppervlakte, decimalenAlleenOppervlakte } from './oppervlakte-eenheid.js';
import { isSpotCoord, spotCoordTekst } from './spot-coord.js';
import { paginaNulpunt } from './coord-nulpunt.js';
import { formatGetal, eenheidNotatie } from '../core/maat-notatie.js';
import { toontVoetInch, formatVoetInch, lengteNotatie } from '../core/voet-inch.js';
import { maatTekst, opmaakVanMaat, maatEenheid } from '../core/maat-opmaak.js';
import { standaardenVoorStelsel } from './eenhedenstelsel.js';
import {
  recordBulkModify,
  recordMeasureScale,
  beginUndoTransaction,
  endUndoTransaction,
} from '../core/undo-manager.js';

// Scale calibration: pixels per unit
// Priority: scaleRegion (innermost containing point) → viewport annotation →
//          scaleBar on the page → PDF viewport (/VP + /Measure in the file
//          itself, #400) → per-document scale → scaleBar elsewhere →
//          legacy global → default
// The point-bound part of that order lives in schaal-op-punt.js (via
// getScaleForPoint), shared with the light scale bridges.
// Without any scale the default follows the Units preference (#1158): metric
// counts points as millimetres (as it always did), imperial gives the size on
// paper in inches.
export function getMeasureScale(pageNum, x, y) {
  return findMeasureScale(pageNum, x, y) || { ...standaardenVoorStelsel().zonderSchaal };
}

// Dezelfde opzoeking als getMeasureScale, maar null als er nergens een schaal
// is in plaats van de terugval op 1 punt per mm. Voor wie dan gewoon punten
// toont, zoals de lengte in de tooltip bij het slepen van een greep.
export function findMeasureScale(pageNum, x, y) {
  // 1. Check scaleRegion (innermost) — highest priority when a point is given
  if (pageNum != null && x != null && y != null) {
    const regionScale = getScaleFromRegion(pageNum, x, y);
    if (regionScale) return regionScale;
    const sbScale = getScaleForPoint(pageNum, x, y);
    if (sbScale) return sbScale;
  } else {
    // No point specified — check if any scaleBar exists (global fallback)
    const doc = getActiveDocument();
    if (doc?.annotations) {
      const scaleBars = schaalBronnen(doc).schaalbalken;
      if (scaleBars.length === 1) {
        return { pixelsPerUnit: scaleBars[0].pixelsPerUnit, unit: scaleBars[0].unit || 'mm' };
      }
    }
  }
  // 2. Per-document scale
  const doc = getActiveDocument();
  const docScale = documentSchaalOpPagina(doc, pageNum ?? doc?.currentPage);
  if (docScale) {
    return { pixelsPerUnit: docScale.pixelsPerUnit, unit: docScale.unit || 'mm' };
  }
  // 3. Legacy global preference
  const ms = state.preferences.measureScale;
  if (ms && ms.pixelsPerUnit > 0) {
    return { pixelsPerUnit: ms.pixelsPerUnit, unit: ms.unit || 'mm' };
  }
  return null;
}

// Snap an endpoint so that the distance from (fromX,fromY) to the result
// is rounded to the nearest N measured units (N from preferences).  Returns { x, y }.
// The scale is the one at the midpoint of the segment on `pageNum` (default:
// the current page) — the same source calculateDistance uses for the label,
// so a segment inside a PDF viewport or scale region snaps to round measured
// values instead of round paper points (#400).
export function snapDistanceTo10(fromX, fromY, toX, toY, pageNum) {
  const dx = toX - fromX, dy = toY - fromY;
  const pixelDist = Math.sqrt(dx * dx + dy * dy);
  if (pixelDist === 0) return { x: toX, y: toY };
  const step = state.preferences.measureCtrlSnap || 10;
  const page = pageNum ?? getActiveDocument()?.currentPage ?? 1;
  const ms = getMeasureScale(page, (fromX + toX) / 2, (fromY + toY) / 2);
  const measuredValue = pixelDist / ms.pixelsPerUnit;
  const snappedValue = Math.max(Math.round(measuredValue / step) * step, step);
  const ratio = (snappedValue * ms.pixelsPerUnit) / pixelDist;
  return { x: fromX + dx * ratio, y: fromY + dy * ratio };
}

// Calculate distance between two points
// Optionally pass pageNum to resolve the scale at the midpoint. An annotation
// with extension lines resolves it at the measured points, before the offset.
export function calculateDistance(x1, y1, x2, y2, pageNum, annotation) {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const pixelDist = Math.sqrt(dx * dx + dy * dy);
  const { x: midX, y: midY } = meetPunt(annotation || { startX: x1, startY: y1, endX: x2, endY: y2 });
  const scale = (pageNum != null)
    ? getMeasureScale(pageNum, midX, midY)
    : getMeasureScale();
  return {
    value: pixelDist / scale.pixelsPerUnit,
    unit: scale.unit,
    pixels: pixelDist,
    // Getalopmaak van de viewport van de pagina (core/maat-opmaak.js).
    ...(scale.opmaak ? { opmaak: scale.opmaak } : {}),
  };
}

// Boogsegmenten: de zuivere rekenkant staat in arc-points.js, zodat ook
// headless modules (vlak-ringen.js) hem kunnen gebruiken. Hier opnieuw
// geexporteerd omdat de tekenlaag ze al via measurement.js haalt.
export { arcControlPoint, expandArcPoints } from './arc-points.js';

// Calculate area of a polygon, with the extra rings subtracted (holes) or
// added (separate parts). Welke ring wat is bepaalt vlak-ringen.js \u2014 dezelfde
// regel die het scherm, de hoeveelheden en de opgeslagen appearance volgen
// (GitHub #457). Boogsegmenten worden daarbij uitgeklapt tot rechte stukjes.
// Optionally pass pageNum to resolve scale from scaleBar annotations at the centroid
export function calculateArea(points, holes, pageNum) {
  if (!points || points.length < 3) return { value: 0, unit: 'px\u00B2', pixels: 0 };

  const area = nettoVlakOppervlak(points, holes);

  // Resolve scale using centroid of the polygon when page is provided
  let scale;
  if (pageNum != null && points.length > 0) {
    const cx = points.reduce((s, p) => s + p.x, 0) / points.length;
    const cy = points.reduce((s, p) => s + p.y, 0) / points.length;
    scale = getMeasureScale(pageNum, cx, cy);
  } else {
    scale = getMeasureScale();
  }
  const scaledArea = area / (scale.pixelsPerUnit * scale.pixelsPerUnit);
  return {
    value: scaledArea,
    unit: scale.unit + '\u00B2',
    pixels: area
  };
}

// ── Meetvlak: eigen schaal en zijdematen (GitHub #536) ────────────────────
//
// Een meetvlak kan een EIGEN schaal hebben (measureScale, eenheden per punt,
// in de lengte-eenheid van measureUnit). Zonder eigen schaal geldt de schaal
// op het zwaartepunt van de punten, precies zoals calculateArea hem opzoekt.
// De oppervlaktetekst en de zijdematen rekenen met dezelfde lengteschaal.

function zwaartepunt(points) {
  let x = 0, y = 0;
  for (const p of points) { x += p.x; y += p.y; }
  return { x: x / points.length, y: y / points.length };
}

/**
 * De lengteschaal van een meetvlak of omtrek: { perPt (eenheden per punt), unit }.
 * Een eigen schaal wint; anders de schaal op het zwaartepunt.
 */
export function vlakLengteSchaal(ann) {
  const eigen = Number(ann?.measureScale);
  if (eigen > 0) return { perPt: eigen, unit: lengteEenheid(ann.measureUnit) || 'mm' };
  const points = ann?.points || [];
  let scale;
  if (ann?.page != null && points.length > 0) {
    const c = zwaartepunt(points);
    scale = getMeasureScale(ann.page, c.x, c.y);
  } else {
    scale = getMeasureScale();
  }
  return { perPt: 1 / scale.pixelsPerUnit, unit: scale.unit || 'mm' };
}

/** De oppervlakte van een meetvlak ({ value, unit, pixels }), met zijn eigen schaal. */
export function vlakMeting(ann) {
  // Zonder eigen schaal: precies calculateArea, zodat bestaande vlakken
  // dezelfde waarde houden als voorheen.
  if (!ann?.points || ann.points.length < 3 || !(Number(ann.measureScale) > 0)) {
    return calculateArea(ann?.points, ann?.holes, ann?.page);
  }
  const { perPt, unit } = vlakLengteSchaal(ann);
  const pixels = nettoVlakOppervlak(ann.points, ann.holes);
  return { value: pixels * perPt * perPt, unit: unit + '²', pixels };
}

/**
 * De oppervlaktetekst van een meetvlak: de meting in de weergave-eenheid van
 * het vlak (`measureAreaUnit`: acres, hectares, ..., #1129). Zonder die keuze
 * het kwadraat van de schaal-eenheid, zoals altijd. `ann` mag ook alleen
 * `{ measureAreaUnit }` zijn (de voorvertoning van een nieuw vlak).
 * @param {{measureAreaUnit?: string, measurePrecision?: number}|null} ann
 * @param {{value: number, unit: string}} meting  in het kwadraat van de schaal-eenheid
 */
export function vlakTekst(ann, meting) {
  const weergave = vlakWeergave(meting, ann?.measureAreaUnit);
  const precisie = ann?.measurePrecision;
  if (!Number.isInteger(precisie) || precisie < 0 || precisie > 9) {
    return formatMeasurement(weergave);
  }
  // #1443: rond pas af in de eenheid van het label. De afrondingsstap van
  // lengtematen mag de oppervlakte niet al vóór deze keuze afronden.
  const unit = weergave.unit === 'mm²' ? 'm²' : weergave.unit;
  const value = weergave.unit === 'mm²' ? weergave.value / 1e6 : weergave.value;
  return `${formatGetal(value, precisie)} ${eenheidNotatie(unit)}`;
}

/**
 * Tekst, waarde en eenheid van een meetvlak opnieuw uit zijn punten en zijn
 * (eigen of document-)schaal. Eén routine voor het eigenschappenpaneel, het
 * verslepen van hoekpunten en het toevoegen van een gat.
 *
 * measureValue en measureUnit blijven in het kwadraat van de schaal-eenheid
 * (daar rekenen de eigen schaal, de omtrek en de inhoud mee); alleen de tekst
 * volgt de weergave-eenheid van het vlak.
 */
export function herberekenVlakMaat(ann) {
  if (!ann?.points || ann.points.length < 3) return;
  const meting = vlakMeting(ann);
  ann.measureText = vlakTekst(ann, meting);
  ann.measureValue = meting.value;
  ann.measureUnit = meting.unit;
}

/**
 * De zijdematen van een meetvlak: elke rechte zijde van de buitenring
 * (vlak-zijden.js) met haar lengte als tekst, in dezelfde schaal, eenheid en
 * afronding als de oppervlaktetekst (formatMeasurement).
 */
export function vlakZijdeTeksten(ann) {
  const zijden = vlakZijden(ann?.points);
  if (zijden.length === 0) return [];
  const { perPt, unit } = vlakLengteSchaal(ann);
  return zijden.map((z) => ({ ...z, tekst: formatMeasurement({ value: z.lengte * perPt, unit }) }));
}

// Calculate perimeter of a polyline
// Optionally pass pageNum to resolve the scale at the midpoint. An annotation
// with extension lines resolves it at the measured points, before the offset.
export function calculatePerimeter(points, pageNum, annotation) {
  if (!points || points.length < 2) return { value: 0, unit: 'px', pixels: 0 };

  let totalPixels = 0;
  for (let i = 0; i < points.length - 1; i++) {
    const dx = points[i + 1].x - points[i].x;
    const dy = points[i + 1].y - points[i].y;
    totalPixels += Math.sqrt(dx * dx + dy * dy);
  }

  // Own scale and unit must survive Properties, grip and MCP edits (#1286).
  // The same centroid lookup serves measuring areas and perimeters.
  const scale = vlakLengteSchaal({ ...annotation, points, page: pageNum });
  return {
    value: totalPixels * scale.perPt,
    unit: scale.unit,
    pixels: totalPixels
  };
}

// Dimension-label formatter (maatlijnen): same as formatMeasurement, but in
// mm the unit suffix is OMITTED — NL drafting convention writes "436", not
// "436 mm" (mm is the implied drawing unit). Other units keep their suffix.
export function formatDimensionText(measurement) {
  const s = formatMeasurement(measurement);
  return (measurement?.unit || 'mm') === 'mm' ? s.replace(/\s*mm$/, '') : s;
}

/**
 * De tekst van een maatlijn (core/maat-opmaak.js): de eigen opmaak van de
 * maat (measureFraction of measurePrecision), anders die van de viewport van
 * de pagina (`measurement.opmaak`), anders de voorkeur. Een maat zonder eigen
 * opmaak volgt ook de afrondingsvoorkeur, zoals formatDimensionText.
 * @param {object|null} ann
 * @param {{value: number, unit: string, opmaak?: object}} measurement
 */
export function maatlijnTekst(ann, measurement) {
  // Zonder uitdrukkelijke keuze (measureFraction niet gezet) neemt een maat
  // die de schaal van de pagina volgt niet zijn measurePrecision: de
  // voorkeur measureDistDimPrecision is standaard 0 en zou "7 m" geven in
  // plaats van "7.06 m". Zie opmaakVanMaat.
  const eigenSchaal = Number(ann?.measureScale) > 0;
  const opmaak = opmaakVanMaat(ann, measurement?.opmaak, { eigenSchaal });
  if (!opmaak.fractie && !opmaak.decimaal && opmaak.decimalen === undefined) {
    const rounding = state.preferences?.measureRounding;
    if (rounding && rounding !== 'none' && !toontVoetInch(maatEenheid(measurement.unit))) {
      return formatDimensionText({ value: measurement.value, unit: maatEenheid(measurement.unit) });
    }
  }
  return maatTekst(measurement.value, measurement.unit, opmaak, { voorkeur: lengteNotatie() });
}

// Format measurement for display
// Default: mm → no decimals; m/cm → 1 decimal; ft/in → 2 decimals
// Distances in mm >= 1000 are automatically shown as meters
// Area measurements in mm² are automatically converted to m² for readability
// The number uses the decimal separator of the app language (or the
// preference override) via core/maat-notatie.js: "2,50 m" in Dutch (#629).
export function formatMeasurement(measurement) {
  // Lengtes in ft/in als voet-inch-breuk als de voorkeur dat zegt (#996):
  // 12'-6 3/8". De breuk is de afronding; oppervlaktes blijven sq ft.
  if (toontVoetInch(measurement.unit) && Number.isFinite(Number(measurement.value))) {
    return formatVoetInch(measurement.value, measurement.unit);
  }
  // Acres en hectares (#1129): geen afronding op de stap van de lengtematen
  // (die zou 2,3 ac tot 2 ac maken), wel genoeg decimalen voor een kavel.
  if (isAlleenOppervlakte(measurement.unit)) {
    const waarde = Number(measurement.value);
    return `${formatGetal(waarde, decimalenAlleenOppervlakte(waarde))} ${eenheidNotatie(measurement.unit)}`;
  }
  const step = roundingStep(state.preferences.measureRounding, measurement.unit || 'mm');
  let val = step ? Math.round(measurement.value / step) * step : measurement.value;
  let unit = eenheidNotatie(measurement.unit || 'mm') || 'mm';
  const fg = (v, d) => formatGetal(v, d);

  // Keep mm as mm — common architectural/CAD convention. Whole numbers only
  // Except when an explicit inch increment converts to fractional millimetres.
  if (unit === 'mm') {
    const suffix = ` ${unit}`;
    if (step && !Number.isInteger(step)) {
      const decimals = step.toFixed(9).replace(/0+$/, '').split('.')[1]?.length || 0;
      return `${fg(val, decimals)}${suffix}`;
    }
    return `${fg(Math.round(val), 0)}${suffix}`;
  }

  // Always convert mm² areas to m²
  if (unit === 'mm\u00B2') {
    val = val / 1000000;
    unit = 'm\u00B2';
  }

  // Recalculate suffix after unit conversion
  const suffix = unit === 'px' ? '' : ` ${unit}`;
  if (step) {
    // Conversion can make a millimetre increment a fraction of a foot/metre.
    // Retain enough decimal places to show it instead of rounding again to integers.
    const decimals = Math.min(9, Math.max(unit === 'cm' ? 1 : 2, Math.ceil(-Math.log10(step))));
    return `${fg(val, decimals)}${suffix}`;
  }
  // Default formatting per unit
  if (unit === 'cm') return `${fg(val, 1)}${suffix}`;
  if (unit === '°') return `${fg(val, 1)}${suffix}`;
  if (val < 0.01 && unit !== 'm\u00B2' && unit !== 'm' && unit !== 'cm\u00B2'
      && unit !== 'ft\u00B2' && unit !== 'in\u00B2' && unit !== 'ft' && unit !== 'in') {
    return `0${suffix}`;
  }
  return `${fg(val, 2)}${suffix}`;
}

// Show scale calibration dialog, optionally with a reference pixel length
export function showCalibrationDialog(referencePixelLength) {
  openDialog('calibration', { referencePixelLength: referencePixelLength || null });
}

// Set scale from a known line: given its pixel length and the real-world value + unit,
// update the document scale for future measurements.
// The source annotation's own measureScale/measureUnit are updated so the properties panel reflects the change.
export function setScaleFromLine(pixelLength, realValue, unit, sourceAnnotation) {
  if (!pixelLength || pixelLength <= 0 || !realValue || realValue <= 0) return;
  const pixelsPerUnit = pixelLength / realValue;
  const doc = getActiveDocument();
  if (!doc) return;
  const oldMeasureScale = doc.measureScale == null
    ? doc.measureScale
    : JSON.parse(JSON.stringify(doc.measureScale));
  const sourceOriginal = sourceAnnotation ? cloneAnnotation(sourceAnnotation) : null;
  doc.measureScale = { pixelsPerUnit, unit, method: 'quick-scale', scaleRatio: 0,
    ...(oldMeasureScale?.overridePdfScale === true ? { overridePdfScale: true } : {}) };
  saveDocumentScale();

  // Update default preferences so future measurements use this scale/unit
  const scaleVal = realValue / pixelLength;
  state.preferences.measureDistDimSystem = false;
  state.preferences.measureDistDimScale = scaleVal;
  state.preferences.measureDistDimUnit = unit;
  state.preferences.measureAreaDimSystem = false;
  state.preferences.measureAreaDimScale = scaleVal;
  state.preferences.measureAreaDimUnit = unit;
  state.preferences.measurePerimDimSystem = false;
  state.preferences.measurePerimDimScale = scaleVal;
  state.preferences.measurePerimDimUnit = unit;
  savePreferences();

  // Update the source annotation's own scale/unit properties
  if (sourceAnnotation && sourceAnnotation.type === 'measureDistance') {
    sourceAnnotation.measureScale = realValue / pixelLength;
    sourceAnnotation.measureUnit = unit;
    const prec = sourceAnnotation.measurePrecision !== undefined ? sourceAnnotation.measurePrecision : 2;
    sourceAnnotation.measureText = `${formatGetal(realValue, prec)} ${unit}`;
    sourceAnnotation.modifiedAt = new Date().toISOString();

    // Redraw canvas
    if (getActiveDocument()?.viewMode === 'continuous') {
      redrawContinuous();
    } else {
      redrawAnnotations();
    }

    // Refresh properties panel if this annotation is selected
    if (getActiveDocument()?.selectedAnnotation === sourceAnnotation) {
      import('../bridge.js').then(m => m.storeShowProperties(sourceAnnotation));
    }
  }
  beginUndoTransaction();
  if (sourceAnnotation && sourceOriginal) {
    recordBulkModify([sourceAnnotation], [sourceOriginal]);
  }
  recordMeasureScale(oldMeasureScale, doc.measureScale);
  endUndoTransaction();
}

// Get the representative point of a measurement annotation (for scale lookup)
function getAnnotationPoint(ann) {
  if (ann.type === 'measureDistance') {
    return { page: ann.page || 1, ...meetPunt(ann) };
  }
  if ((ann.type === 'measureArea' || ann.type === 'measurePerimeter') && ann.points?.length > 0) {
    // Centroid
    const cx = ann.points.reduce((s, p) => s + p.x, 0) / ann.points.length;
    const cy = ann.points.reduce((s, p) => s + p.y, 0) / ann.points.length;
    return { page: ann.page || 1, x: cx, y: cy };
  }
  if (ann.type === 'measureAngle' && ann.vertex) {
    return { page: ann.page || 1, x: ann.vertex.x, y: ann.vertex.y };
  }
  return { page: ann.page || 1, x: 0, y: 0 };
}

// Recalculate all measurement annotations after scale change
// Each annotation gets its scale from its position (scaleBar region awareness)
export function recalculateAllMeasurements() {
  const doc = getActiveDocument();
  if (!doc) return;

  // One pass: the scale sources are collected once instead of once per
  // annotation, and the measurement updates reach the reactive views as one
  // change instead of four per annotation (#491).
  batch(() => metSchaalBronnen(() => recalculateMeasurementsIn(doc)));

  // Redraw canvas
  if (getActiveDocument()?.viewMode === 'continuous') {
    redrawContinuous();
  } else {
    redrawAnnotations();
  }
}

/**
 * Spot Coord-label opnieuw opbouwen uit de plek van het beginpunt, met de
 * schaal die daar geldt (zoals het gereedschap hem maakte). Geen lengte.
 */
export function syncSpotCoord(ann) {
  const scale = getMeasureScale(ann.page, ann.startX, ann.startY);
  ann.measureText = spotCoordTekst(ann.startX, ann.startY, scale, paginaNulpunt(getActiveDocument(), ann.page));
  ann.measureUnit = scale.unit;
}

function recalculateMeasurementsIn(doc) {
  for (const ann of doc.annotations) {
    // Spot Coord: coördinaten, geen lengte (zie spot-coord.js).
    if (isSpotCoord(ann)) { syncSpotCoord(ann); continue; }
    const pt = getAnnotationPoint(ann);
    const scale = getMeasureScale(pt.page, pt.x, pt.y);

    if (ann.type === 'measureDistance') {
      const pixels = ann.measurePixels || Math.sqrt(
        (ann.endX - ann.startX) ** 2 + (ann.endY - ann.startY) ** 2
      );
      const value = pixels / scale.pixelsPerUnit;
      ann.measureValue = value;
      ann.measureUnit = scale.unit;
      ann.measureScale = undefined; // Clear legacy per-annotation scale so formatMeasurement uses the scaleBar
      ann.measureText = maatlijnTekst(ann, { value, unit: scale.unit, opmaak: scale.opmaak });
    } else if (ann.type === 'measureArea') {
      if (ann.points && ann.points.length >= 3) {
        // Use position-aware scale directly instead of calculateArea's global fallback;
        // de ringindeling (gat of extra deel) is dezelfde als in calculateArea.
        const netPixelArea = nettoVlakOppervlak(ann.points, ann.holes);
        const scaledArea = netPixelArea / (scale.pixelsPerUnit * scale.pixelsPerUnit);
        const areaUnit = scale.unit + '\u00B2';
        ann.measureValue = scaledArea;
        ann.measureUnit = areaUnit;
        ann.measureScale = undefined;
        ann.measureText = vlakTekst(ann, { value: scaledArea, unit: areaUnit });
      }
    } else if (ann.type === 'measurePerimeter') {
      if (ann.points && ann.points.length >= 2) {
        // Use position-aware scale directly
        let totalPixels = 0;
        for (let i = 0; i < ann.points.length - 1; i++) {
          const dx = ann.points[i + 1].x - ann.points[i].x;
          const dy = ann.points[i + 1].y - ann.points[i].y;
          totalPixels += Math.sqrt(dx * dx + dy * dy);
        }
        const value = totalPixels / scale.pixelsPerUnit;
        ann.measureValue = value;
        ann.measureUnit = scale.unit;
        ann.measureScale = undefined;
        ann.measureText = formatMeasurement({ value, unit: scale.unit });
      }
    }
  }
}

// Naam in de browseropslag (core/opslag.js) voor de schaal per document
function scaleStorageKey(filePath) {
  return 'ops_measureScale_' + filePath;
}

// Save the measure scale of the given (or active) document to browser storage.
// A caller that works on a specific document (loadPDF, also for background
// tabs) must pass it, or the scale of the tab in front is what gets stored.
export function saveDocumentScale(doc) {
  if (!doc) doc = getActiveDocument();
  if (!doc || !doc.filePath) return;
  const ms = doc.measureScale;
  if (ms) {
    try {
      schrijfOpslagJson(scaleStorageKey(doc.filePath), ms);
    } catch { /* quota exceeded or private mode */ }
  } else {
    verwijderOpslag(scaleStorageKey(doc.filePath));
  }
}

// Load measure scale from browser storage into the given (or active) document
export function loadDocumentScale(doc) {
  if (!doc) doc = getActiveDocument();
  if (!doc || !doc.filePath) return;
  try {
    const opgeslagen = leesOpslagJson(scaleStorageKey(doc.filePath));
    if (opgeslagen) {
      doc.measureScale = opgeslagen;
    }
  } catch { /* corrupted data */ }
}
