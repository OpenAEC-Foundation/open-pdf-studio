// Hoeveelheden — element-classificatie + veld-register (pure, geen UI-deps).
// Elk element (annotatie of native pseudo-element) krijgt een categorie en een
// set uitleesbare velden. Eén register, géén per-type code elders.

import { depthQuantity } from '../annotations/measure-depth.js';
import { totalBarLengthM } from '../annotations/stavenreeks.js';
import { nettoVlakOppervlak } from '../annotations/vlak-ringen.js';
import { veelhoekPunten, veelhoekKrommen } from '../annotations/veelhoek-punten.js';
import { hasCurves, pathLength, pathArea } from '../annotations/curve-path.js';
import { expandArcPoints, hasArcPoints } from '../annotations/arc-points.js';
import { vlakUitkomst } from '../annotations/oppervlakte-eenheid.js';

// --- Vertaalhaak -----------------------------------------------------------
// Deze module blijft puur: hij kent i18next niet. De UI-laag injecteert via
// setQuantityLabelResolver() een resolver die de sleutel opzoekt in de
// 'properties'-namespace. Zonder resolver (tests, pure aanroepen) valt elk
// label terug op de Engelse basistekst.
let translate = (_key, fallback) => fallback;

export function setQuantityLabelResolver(fn) {
  translate = typeof fn === 'function' ? fn : ((_k, f) => f);
}

/** Vertaal één hoeveelheden-sleutel met Engelse fallback. */
export function qLabel(key, fallback) {
  const out = translate(key, fallback);
  return (out == null || out === '') ? fallback : out;
}

// Engelse basisteksten per categorie + de i18n-sleutel die erbij hoort.
const CATEGORY_KEYS = {
  'text-annotation': 'textAnnotation',
  'text-built-in': 'textBuiltIn',
  'area': 'area',
  'line-based': 'lineBased',
  'count': 'count',
  'symbol': 'symbol',
  'image': 'image',
  'reinforcement': 'reinforcement',
  'item': 'item',
  'other': 'other',
};

export const CATEGORY_FALLBACKS = {
  'text-annotation': 'Text (annotation)',
  'text-built-in': 'Text (native)',
  'area': 'Area',
  'line-based': 'Linear',
  'count': 'Count',
  'symbol': 'Symbol',
  'image': 'Image',
  'reinforcement': 'Reinforcement',
  'item': 'Items',
  'other': 'Other',
};

/** Weergavenaam van een categorie in de actieve taal. */
export function categoryLabel(cat) {
  const sub = CATEGORY_KEYS[cat];
  if (!sub) return cat;
  return qLabel(`quantities.cat.${sub}`, CATEGORY_FALLBACKS[cat]);
}

export const CATEGORY_ORDER = [
  'area', 'line-based', 'count', 'reinforcement', 'text-annotation', 'text-built-in', 'symbol', 'image', 'other',
];

const TYPE_TO_CATEGORY = {
  textbox: 'text-annotation', callout: 'text-annotation', comment: 'text-annotation', text: 'text-annotation',
  measureArea: 'area', filledArea: 'area', box: 'area', circle: 'area', ellipse: 'area',
  polygon: 'area', cloud: 'area', cloudPolyline: 'area', scaleRegion: 'area', redaction: 'area', highlight: 'area',
  measureDistance: 'line-based', measurePerimeter: 'line-based', line: 'line-based', arrow: 'line-based',
  polyline: 'line-based', wall: 'line-based', spline: 'line-based', arc: 'line-based', draw: 'line-based', measureAngle: 'line-based',
  stavenreeks: 'line-based',
  // Betonbalk is lijnvormig: hij hoort bij de lengtes, niet bij 'overig'.
  betonbalk: 'line-based',
  count: 'count', parametricSymbol: 'symbol', stamp: 'symbol', signature: 'symbol', image: 'image',
};

/** Categorie-key van een element (pseudo-elementen kunnen __category forceren). */
export function categoryOf(el) {
  return el.__category || TYPE_TO_CATEGORY[el.type] || 'other';
}

// Vriendelijke type-namen (Engelse basistekst; vertaald via quantities.type.*).
export const TYPE_NAMES = {
  line: 'Line', arrow: 'Arrow', wall: 'Wall', box: 'Rectangle', mask: 'Mask',
  redaction: 'Redaction', circle: 'Circle', ellipse: 'Ellipse', highlight: 'Highlight',
  cloud: 'Cloud', polygon: 'Polygon', polyline: 'Polyline', cloudPolyline: 'Cloud polyline',
  spline: 'Spline', arc: 'Arc', draw: 'Freehand', filledArea: 'Fill Region',
  textbox: 'Text box', callout: 'Callout', comment: 'Sticky note', text: 'Text',
  stamp: 'Stamp', signature: 'Signature', image: 'Image',
  parametricSymbol: 'Symbol', count: 'Count marker',
  measureDistance: 'Distance', measureArea: 'Area', measurePerimeter: 'Perimeter',
  measureAngle: 'Angle', scaleRegion: 'Scale region', viewport: 'Viewport',
  stavenreeks: 'Bar series',
  betonbalk: 'Concrete beam',
  scheduleTable: 'Quantities table', builtinText: 'Text',
  // Wapening: één buigstaat-regel (pseudo-element uit quantities/wapening.js).
  rebarPosition: 'Reinforcement bar',
};

/** Weergavenaam van een elementtype in de actieve taal. */
export function typeName(type) {
  const fallback = TYPE_NAMES[type];
  if (!fallback) return type;
  return qLabel(`quantities.type.${type}`, fallback);
}

// Velddefinitie. `label` is een getter zodat de tekst bij elke uitlezing in de
// actieve taal komt (en binnen een Solid-memo/render reactief blijft).
// `unitOf` is optioneel: een functie die per element de werkelijke eenheid
// teruggeeft. De engine kiest daarmee de kolomeenheid, zodat een staat niet
// langer "m²" boven millimeters kan zetten. Levert hij niets op, dan geldt de
// vaste `unit` als terugval.
const F = (key, fallback, kind, get, unit = '', dec, unitOf) => ({
  key, kind, unit, unitOf, get, dec,
  labelKey: `quantities.field.${key}`,
  get label() { return qLabel(`quantities.field.${key}`, fallback); },
});

// Wrapper voor stavenreeks-specifieke velden binnen de gedeelde 'line-based'-
// categorie: geeft null (lege cel) voor elk ander lijnvormig element.
const srField = (get) => (el) => (el.type === 'stavenreeks' ? get(el) : null);

// Velden die per regel een eigenschap zijn (diameter, lengte per staaf,
// kg/m): optellen in een subtotaal zou onzin opleveren.
const geenSom = (f) => { f.sum = false; return f; };

// Buigstaat-regel (pseudo-element 'rebarPosition', zie quantities/wapening.js).
const rb = (get) => (el) => (el.rebar ? get(el.rebar) : null);
// Een numeriek staafnummer als getal, zodat 2 vóór 10 sorteert.
const staafnummerWaarde = (r) => (/^\d+$/.test(r.staafnummer) ? Number(r.staafnummer) : r.staafnummer);

const MM2 = 'mm\u00B2';
const M2 = 'm\u00B2';

/**
 * Meetwaarden staan in de TEKENEENHEID van het document: bij een mm-schaal dus
 * millimeters en vierkante millimeters. Op het blad rekent formatMeasurement
 * mm² door naar m²; de staat deed dat niet en zette er tóch "m²" boven,
 * waardoor een vlak van 20 m² als 20.000.000 in de lijst kwam. Deze helper
 * past exact dezelfde omrekening toe en geeft de eenheid die er echt bij hoort.
 *
 * Zonder bekende eenheid wordt er niets omgerekend en levert hij `unit: null`
 * — de kolom houdt dan zijn vaste eenheid.
 */
export function normaliseerMeting(value, unit) {
  if (typeof value !== 'number' || Number.isNaN(value)) return null;
  if (unit === MM2) return { value: value / 1e6, unit: M2 };
  return { value, unit: unit || null };
}

// Getekende vlakken (dus niet de meet-vlakken, die hun exacte waarde al
// dragen) waarvan de oppervlakte uit de geometrie volgt. scaleRegion valt er
// bewust buiten: dat is een hulpobject, geen hoeveelheid.
const GEOMETRISCHE_VLAKKEN = new Set([
  'filledArea', 'polygon', 'cloud', 'cloudPolyline',
  'box', 'mask', 'redaction', 'highlight', 'circle', 'ellipse',
]);

// Oppervlakte in pixels². Boogsegmenten (bulge) worden als rechte segmenten
// benaderd — de meet-vlakken, waar het op aankomt, gaan niet langs dit pad.
// Een extra ring is een gat (trekt af) of een los deel (telt op); die indeling
// komt uit vlak-ringen.js — dezelfde regel die het scherm en het opgeslagen
// bestand volgen (GitHub #457).
function pixelArea(el) {
  // Een veelhoek (#622): de hoekpunten zoals het scherm ze in zijn vak tekent.
  const pts = (el.type === 'polygon' && veelhoekPunten(el)) || (Array.isArray(el.points) ? el.points : null);
  // Veelhoek met krommen (#1169): de oppervlakte onder de krommen, exact.
  if (el.type === 'polygon' && pts && pts.length >= 3 && hasCurves(el.curves)) {
    return pathArea(pts, veelhoekKrommen(el));
  }
  if (pts && pts.length >= 3) return nettoVlakOppervlak(pts, el.holes);
  const w = Math.abs(el.width || 0), h = Math.abs(el.height || 0);
  if (w > 0 && h > 0) {
    return (el.type === 'circle' || el.type === 'ellipse')
      ? Math.PI * (w / 2) * (h / 2)
      : w * h;
  }
  return null;
}

// Oppervlakte + eenheid van een vlak-element.
function areaMeting(el) {
  if (el.type === 'measureArea') {
    // In de eenheid waarin het vlak zijn oppervlakte op het blad toont
    // (measureAreaUnit: acres, hectares, ..., #1129; anders mm² als m², zie
    // normaliseerMeting). De kolom rekent daarna alle rijen om naar één
    // eenheid (eenheid-omrekening.js).
    return vlakUitkomst(el);
  }
  // Getekende vormen droegen tot nu toe géén oppervlakte: de kolom bleef leeg.
  // De store verrijkt ze met de opgeloste schaal (__pxPerUnit/__unit), net als
  // bij de lengte-kolom, zodat hier een echte hoeveelheid uit komt.
  if (!GEOMETRISCHE_VLAKKEN.has(el.type)) return null;
  const px2 = pixelArea(el);
  if (px2 == null) return null;
  const ppu = (typeof el.__pxPerUnit === 'number' && el.__pxPerUnit > 0) ? el.__pxPerUnit : 1;
  return normaliseerMeting(px2 / (ppu * ppu), el.__unit ? el.__unit + '\u00B2' : null);
}

function areaValue(el) {
  const m = areaMeting(el);
  return m ? m.value : null;
}

function areaUnit(el) {
  const m = areaMeting(el);
  return m ? m.unit : null;
}

// Som van de pixel-lengtes van de segmenten van een element. Ondersteunt zowel
// start/eind-geometrie (line/arrow) als een points-array (polyline/wand/spline/
// arc/pen). Retourneert null als er geen bruikbare geometrie is.
function pixelLength(el) {
  if (typeof el.startX === 'number' && typeof el.endX === 'number'
      && typeof el.startY === 'number' && typeof el.endY === 'number') {
    return Math.hypot(el.endX - el.startX, el.endY - el.startY);
  }
  const pts = Array.isArray(el.points) ? el.points
    : (Array.isArray(el.path) ? el.path : null);
  // Polylijn met krommen (#1169): de lengte van de krommen zelf.
  if (el.type === 'polyline' && pts && pts.length >= 2 && hasCurves(el.curves)) {
    return pathLength(pts, el.curves);
  }
  if (pts && pts.length >= 2) {
    let total = 0;
    for (let i = 0; i < pts.length - 1; i++) {
      const a = pts[i], b = pts[i + 1];
      if (!a || !b) continue;
      total += Math.hypot((b.x ?? 0) - (a.x ?? 0), (b.y ?? 0) - (a.y ?? 0));
    }
    return total;
  }
  return null;
}

// Lengte van een gesloten ring in pagina-eenheden (boogsegmenten uitgeklapt,
// net als bij de oppervlakte), inclusief het sluitende segment.
function ringOmtrek(ring) {
  if (!Array.isArray(ring) || ring.length < 2) return 0;
  const p = hasArcPoints(ring) ? expandArcPoints(ring) : ring;
  let total = 0;
  for (let i = 0; i < p.length; i++) {
    const a = p[i], b = p[(i + 1) % p.length];
    if (!a || !b) continue;
    total += Math.hypot((b.x ?? 0) - (a.x ?? 0), (b.y ?? 0) - (a.y ?? 0));
  }
  return total;
}

// Omtrek van een vlak in pagina-eenheden: de buitenring plus de extra ringen
// (gaten en losse delen hebben ook een rand). Rechthoekige vormen uit hun vak,
// cirkel/ellips met de benadering van Ramanujan. Null zonder geometrie.
function pixelOmtrek(el) {
  const pts = (el.type === 'polygon' && veelhoekPunten(el)) || (Array.isArray(el.points) ? el.points : null);
  // Veelhoek met krommen (#1169): de lengte van de krommen zelf.
  if (el.type === 'polygon' && pts && pts.length >= 3 && hasCurves(el.curves)) {
    return pathLength(pts, veelhoekKrommen(el), { closed: true });
  }
  if (pts && pts.length >= 3) {
    let total = ringOmtrek(pts);
    if (Array.isArray(el.holes)) {
      for (const h of el.holes) if (Array.isArray(h) && h.length >= 3) total += ringOmtrek(h);
    }
    return total;
  }
  const w = Math.abs(el.width || 0), h = Math.abs(el.height || 0);
  if (w > 0 && h > 0) {
    if (el.type === 'circle' || el.type === 'ellipse') {
      const a = w / 2, b = h / 2;
      return Math.PI * (3 * (a + b) - Math.sqrt((3 * a + b) * (a + 3 * b)));
    }
    return 2 * (w + h);
  }
  return null;
}

// Lengte-eenheid bij een oppervlakte-eenheid: 'mm²' → 'mm', 'sq ft' → 'ft'.
function lengteEenheidVan(eenheid) {
  if (typeof eenheid !== 'string') return null;
  const kaal = eenheid.trim().replace(/²$/, '').replace(/^sq\.?\s+/i, '').trim();
  return kaal || null;
}

// Omtrek van een vlak in de schaal-eenheid (GitHub #982). De lengte-kolom van
// een vlak toonde de puntlengte van de OPEN puntenlijst zonder schaal: een
// meetvlak van 4,7 x 5,2 m op 1:50 kwam zo als 827,72 "m" in de staat.
//
// Een meetvlak draagt zijn oppervlakte al in de tekeneenheid. De lengteschaal
// leiden we daaruit af (√(waarde / pagina-oppervlak)), zodat omtrek en
// oppervlakte altijd met dezelfde schaal gerekend zijn: eigen schaal,
// schaalgebied, PDF-viewport of documentschaal, /UserUnit inbegrepen. Lukt
// dat niet, dan de schaal die de store meegaf; zonder schaal blijft de cel
// leeg in plaats van een getal in pagina-eenheden te tonen.
export function omtrekMeting(el) {
  const px = pixelOmtrek(el);
  if (px == null) return null;
  if (el.type === 'measureArea') {
    const pxArea = pixelArea(el);
    const unit = lengteEenheidVan(el.measureUnit);
    if (typeof el.measureValue === 'number' && el.measureValue > 0 && pxArea > 0 && unit) {
      return normaliseerMeting(px * Math.sqrt(el.measureValue / pxArea), unit);
    }
    if (typeof el.__pxPerUnit === 'number' && el.__pxPerUnit > 0) {
      return normaliseerMeting(px / el.__pxPerUnit, el.__unit || null);
    }
    return null;
  }
  if (!GEOMETRISCHE_VLAKKEN.has(el.type)) return null;
  // Getekende vlakken: dezelfde schaal als hun oppervlakte-kolom.
  const ppu = (typeof el.__pxPerUnit === 'number' && el.__pxPerUnit > 0) ? el.__pxPerUnit : 1;
  return normaliseerMeting(px / ppu, el.__unit || null);
}

// Lengte in de schaal-eenheid. Per categorie:
//  - lijnvormig: meet-annotaties dragen hun waarde al in `measureValue`.
//    Gewone lijnen/pijlen (en points-lijnen) hebben die niet: bereken de
//    pixel-lengte uit de coördinaten en reken om via de meegegeven schaal
//    (`__pxPerUnit`, in px per schaal-eenheid). De store verrijkt elementen
//    met deze schaal, net zoals de meet-tools dat doen (zie
//    annotations/measurement.js getMeasureScale). Zonder schaal (bv. in tests
//    die 1 px = 1 unit aannemen) valt `__pxPerUnit` terug op 1.
//  - vlak: de omtrek (zie omtrekMeting).
//  - overige categorieën (tekst, telling, symbool, ...): geen lengte. De
//    engine leest elk veld op elke rij; zonder deze grens kreeg bv. een
//    tekstballon de lengte van zijn aanwijslijn in pagina-eenheden.
function lengthMeting(el) {
  const cat = categoryOf(el);
  if (cat === 'area') return omtrekMeting(el);
  if (cat !== 'line-based') return null;
  if ((el.type === 'measureDistance' || el.type === 'measurePerimeter')
      && typeof el.measureValue === 'number') {
    return normaliseerMeting(el.measureValue, el.measureUnit || el.__unit || null);
  }
  const px = pixelLength(el);
  if (px == null) return null;
  const ppu = (typeof el.__pxPerUnit === 'number' && el.__pxPerUnit > 0) ? el.__pxPerUnit : 1;
  return normaliseerMeting(px / ppu, el.__unit || null);
}

function lengthValue(el) {
  const m = lengthMeting(el);
  return m ? m.value : null;
}

function lengthUnit(el) {
  const m = lengthMeting(el);
  return m ? m.unit : null;
}
// Leesbare naam voor een afbeelding/stempel: expliciete stempelnaam, anders de
// bestandsnaam uit een gekoppeld pad, anders het label. Puur (geen IO).
function imageName(el) {
  if (el.stampName) return el.stampName;
  const p = el.linkedPath || el.fileName || '';
  const base = String(p).split(/[\\/]/).pop();
  return base || el.label || el.subject || '';
}
// Surface of a length measurement with a height (measure-depth.js).
const depthSurface = (el) => {
  const q = depthQuantity(el);
  return q?.kind === 'surface' ? q : null;
};
const depthArea = (el) => depthSurface(el)?.value ?? null;
const depthAreaUnit = (el) => depthSurface(el)?.unit ?? null;

function realArea(el) {
  const a = areaValue(el);
  if (a == null) return null;
  const d = el.dakhoek || 0;
  return d ? a / Math.cos(d * Math.PI / 180) : a;
}

// Gemeenschappelijke velden voor élke categorie. 'count' (=1 per rij) levert
// Revit-stijl tellingen via groeperen + subtotalen.
const COMMON = [
  F('category', 'Category', 'text', el => categoryLabel(categoryOf(el))),
  F('type', 'Type', 'text', el => typeName(el.type)),
  F('page', 'Page', 'number', el => el.page || 1, '', 0),
  // measureName is de naam die je in het eigenschappenpaneel aan een
  // meet-vlak geeft ("Woonkamer"). Die stond nergens in de staat, waardoor de
  // Label-kolom voor oppervlaktes altijd leeg bleef.
  F('label', 'Label', 'text', el => el.label || el.measureName || el.subject || ''),
  F('location', 'Location', 'text', el => el.__location?.path || ''),
  F('locationSource', 'Location source', 'text', el => el.__location?.source || 'none'),
  // Annotatielaag (#1130): de weergavenaam, zodat een staat per laag kan
  // filteren en groeperen. De store zet `__layer` (staatElementen.js).
  F('layer', 'Layer', 'text', el => el.__layer || ''),
  F('color', 'Color', 'text', el => el.color || el.strokeColor || el.fillColor || ''),
  F('ifcCategory', 'IFC category', 'text', el => el.ifcCategory || ''),
  F('count', 'Count', 'number', () => 1, '', 0),
];

// Velden die per element een zone-opzoeking kosten (spatial-zones.js).
const LOCATION_FIELDS = new Set(['location', 'locationSource']);

/**
 * Heeft de staat de locatie van de elementen nodig: als kolom, filter of
 * sortering? Alleen dan zoekt de hoeveelhedenstaat per element de zone op.
 * @param {{fields?: string[], filters?: {field: string}[], sort?: {field: string}[]}} cfg
 */
export function scheduleUsesLocation({ fields = [], filters = [], sort = [] } = {}) {
  return (fields || []).some((key) => LOCATION_FIELDS.has(key))
    || (filters || []).some((f) => LOCATION_FIELDS.has(f?.field))
    || (sort || []).some((s) => LOCATION_FIELDS.has(s?.field));
}

export const FIELD_REGISTRY = {
  'area': [...COMMON,
    F('area', 'Area', 'number', areaValue, 'm²', undefined, areaUnit),
    // Omtrek van het vlak (#982): dezelfde 'length'-sleutel als bij de
    // lijnvormige elementen, zodat een gemengde staat één lengte-kolom houdt.
    F('length', 'Length', 'number', lengthValue, 'm', undefined, lengthUnit),
    F('dakhoek', 'Roof pitch', 'number', el => el.dakhoek || 0, '°', 0),
    F('realArea', 'Actual area', 'number', realArea, 'm²', undefined, areaUnit),
  ],
  'line-based': [...COMMON,
    F('length', 'Length', 'number', lengthValue, 'm', undefined, lengthUnit),
    // A measurement with a height is also a surface (#1619).
    F('surface', 'Surface', 'number', depthArea, 'm²', undefined, depthAreaUnit),
    // Wapening (stavenreeks): stuks + strekkende meter. Deze getters geven
    // null voor gewone lijnvormige elementen, zodat die cellen leeg blijven.
    F('barCount', 'Bar count', 'number', srField(el => el.count || 0), '', 0),
    F('barDiameter', 'Diameter', 'number', srField(el => el.diameter || 0), 'mm', 0),
    F('barLength', 'Bar length', 'number', srField(el => el.barLengthMm || 0), 'mm', 0),
    F('totalBarLength', 'Total bar length', 'number', srField(totalBarLengthM), 'm'),
  ],
  'count': [...COMMON,
    F('countCat', 'Count category', 'text', el => el.__countCatName || el.categoryId || ''),
  ],
  'text-annotation': [...COMMON,
    F('text', 'Content', 'text', el => el.text || ''),
    F('fontSize', 'Size', 'number', el => el.fontSize || 0, 'pt', 0),
    F('fontFamily', 'Font', 'text', el => el.fontFamily || ''),
  ],
  'text-built-in': [...COMMON,
    F('text', 'Content', 'text', el => el.text || ''),
    F('fontSize', 'Size', 'number', el => Math.round((el.fontSize || 0) * 10) / 10, 'pt', 1),
  ],
  'symbol': [...COMMON,
    F('thumbnail', 'Preview', 'image', el => el.imageData || null),
    F('symbolId', 'Symbol', 'text', el => el.symbolId || el.stampType || el.stampName || ''),
  ],
  'image': [...COMMON,
    F('thumbnail', 'Preview', 'image', el => el.imageData || null),
    F('imageName', 'File name', 'text', imageName),
    F('width', 'Width', 'number', el => el.originalWidth || el.width || 0, 'px', 0),
    F('height', 'Height', 'number', el => el.originalHeight || el.height || 0, 'px', 0),
  ],
  'reinforcement': [...COMMON,
    F('rebarMark', 'Bar mark', 'text', rb(staafnummerWaarde)),
    geenSom(F('rebarDiameter', 'Ø', 'number', rb(r => r.diameter), 'mm', 0)),
    F('rebarShape', 'Shape code', 'text', rb(r => r.vormcode)),
    F('rebarGrade', 'Steel grade', 'text', rb(r => r.staalkwaliteit)),
    F('rebarCount', 'Number of bars', 'number', rb(r => r.aantal), '', 0),
    geenSom(F('rebarLength', 'Bar length', 'number', rb(r => r.lengteMm), 'mm', 0)),
    F('rebarTotalLength', 'Total length', 'number', rb(r => r.totaleLengteM), 'm', 2),
    geenSom(F('rebarMassPerM', 'Mass per metre', 'number', rb(r => r.massaPerMeter), 'kg/m', 3)),
    F('rebarMass', 'Mass', 'number', rb(r => r.massaKg), 'kg', 1),
  ],
  'other': [...COMMON],
};

/**
 * Heeft de staat de laagnaam van de elementen nodig: als kolom, filter of
 * sortering? Alleen dan zoekt de store per element de laag op.
 * @param {{fields?: string[], filters?: {field: string}[], sort?: {field: string}[]}} cfg
 */
export function scheduleUsesLayer({ fields = [], filters = [], sort = [] } = {}) {
  return (fields || []).includes('layer')
    || (filters || []).some((f) => f?.field === 'layer')
    || (sort || []).some((s) => s?.field === 'layer');
}

// Fields that come with a feature that loads later: the item list (issues
// 1401/1589) adds its item and own-column fields to every category.
let extraFields = () => [];
export function setExtraFieldProvider(fn) {
  extraFields = typeof fn === 'function' ? fn : () => [];
}

/** Unie van velddefinities over geselecteerde categorieën, uniek op key (eerste wint). */
export function fieldsForCategories(cats) {
  const m = new Map();
  for (const c of (cats || [])) {
    for (const f of [...(FIELD_REGISTRY[c] || []), ...extraFields(c)]) {
      if (!m.has(f.key)) m.set(f.key, f);
    }
  }
  return [...m.values()];
}

/** Eén velddefinitie op key, binnen de geselecteerde categorieën. */
export function fieldByKey(cats, key) {
  return fieldsForCategories(cats).find(f => f.key === key) || null;
}
