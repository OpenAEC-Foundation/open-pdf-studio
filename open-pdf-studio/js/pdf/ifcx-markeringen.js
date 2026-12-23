// What a markup of the app becomes in IFCX (openaec::pdf::* and the shared
// concepts of the OpenAEC schema, see ifcx-schema.js): its own attributes,
// leaders, review status, replies, measurement and scale, and the values of
// the item list.
//
// Pure (no app state), so it runs under node --test. The writer
// (ifcx-document.js) turns these values into nodes.

import { ifcEntityFor } from './ifc-entity.js';
import { schaalnoemerUitMeetschaal } from './cad-export-logica.js';
import { parseScaleString } from '../annotations/scale-region-scale.js';
import { normaliseerEenheid, rekenOm } from '../quantities/eenheid-omrekening.js';
import { depthQuantity } from '../annotations/measure-depth.js';
import { lengteEenheid } from '../annotations/vlak-zijden.js';

const tekst = (v) => (typeof v === 'string' && v.length ? v : undefined);
const getal = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : undefined);
const rad = (graden) => Math.round(graden * Math.PI / 180 * 1e6) / 1e6;
/** Without the keys that have no value. */
export const zonderLeeg = (o) => JSON.parse(JSON.stringify(o));

const punt = (p) => Number.isFinite(p?.x) && Number.isFinite(p?.y);

/**
 * A UUID that is the same for the same text, so a remark and its comments keep
 * their guid from one export to the next.
 */
export function vasteGuid(bron) {
  const s = String(bron);
  let hex = '';
  for (let deel = 0; deel < 4; deel++) {
    let h = (0x811c9dc5 ^ Math.imul(deel + 1, 0x9e3779b1)) >>> 0;
    for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 0x01000193) >>> 0;
    hex += h.toString(16).padStart(8, '0');
  }
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-8${hex.slice(17, 20)}-${hex.slice(20)}`;
}

/**
 * openaec::pdf::annotation: the markup itself. `meter` converts points to
 * metres on paper, `P` a point of the app to the sheet.
 */
export function annotatieInfo(ann, e, laagNaam, meter, P) {
  const ringen = (lijst) => {
    const uit = (lijst || []).map((r) => r.filter(punt).map((q) => P(q.x, q.y).slice(0, 2))).filter((r) => r.length);
    return uit.length ? uit : undefined;
  };
  const rechten = (Array.isArray(ann.rects) ? ann.rects : [])
    .filter((r) => [r?.x, r?.y, r?.width, r?.height].every(Number.isFinite))
    .map(({ x, y, width: w, height: h }) => [{ x, y }, { x: x + w, y }, { x: x + w, y: y + h }, { x, y: y + h }]);
  const lijn = getal(e.style?.lineWidth);
  const letter = getal(ann.fontSize);
  return zonderLeeg({
    id: String(ann.id ?? ''),
    type: String(ann.type ?? ''),
    name: tekst(e.name),
    subject: tekst(ann.subject),
    author: tekst(ann.author),
    text: tekst(ann.text) ?? tekst(ann.contents),
    layer: tekst(laagNaam),
    createdAt: tekst(ann.createdAt),
    modifiedAt: tekst(ann.modifiedAt),
    color: tekst(e.style?.color),
    fillColor: tekst(ann.fillColor),
    opacity: getal(ann.opacity),
    lineWidth: lijn === undefined ? undefined : meter(lijn),
    lineStyle: tekst(ann.borderStyle),
    fontFamily: tekst(ann.fontFamily),
    fontSize: letter === undefined ? undefined : meter(letter),
    rotation: ann.rotation ? rad(Number(ann.rotation) || 0) : undefined,
    holes: ringen(ann.holes),
    areas: ringen(rechten),
    hatchPattern: tekst(ann.hatchPattern),
    systemType: tekst(ann.systeemTypeId),
    dimensionType: tekst(ann.dimType),
    properties: e.properties && Object.keys(e.properties).length ? e.properties : undefined,
  });
}

/** The leaders of a callout or text box: the main one first, then the rest. */
export function leiders(ann, P) {
  const uit = [];
  const voeg = (knieX, knieY, puntX, puntY, eind) => {
    if (!Number.isFinite(puntX) || !Number.isFinite(puntY)) return;
    const knie = Number.isFinite(knieX) && Number.isFinite(knieY) ? P(knieX, knieY).slice(0, 2) : undefined;
    uit.push(zonderLeeg({ knee: knie, tip: P(puntX, puntY).slice(0, 2), endStyle: tekst(eind) }));
  };
  if (ann.type === 'callout') voeg(ann.kneeX, ann.kneeY, ann.arrowX, ann.arrowY, ann.endHead);
  for (const l of Array.isArray(ann.leaders) ? ann.leaders : []) voeg(l?.kneeX, l?.kneeY, l?.tipX, l?.tipY, l?.endStyle);
  return uit.length ? uit : null;
}

const statusVan = (ann) => {
  const s = String(ann.status ?? '').trim();
  return s && s.toLowerCase() !== 'none' ? s : '';
};

/** openaec::pdf::statusHistory: who set which review status when. */
export function statusGeschiedenis(ann) {
  const uit = (Array.isArray(ann.statusHistory) ? ann.statusHistory : [])
    .filter((s) => s && typeof s.status === 'string')
    .map((s) => zonderLeeg({ status: s.status, by: tekst(s.by), at: tekst(s.at), model: tekst(s.model), label: tekst(s.label) }));
  if (!uit.length && statusVan(ann)) {
    uit.push(zonderLeeg({ status: statusVan(ann), by: tekst(ann.statusBy), at: tekst(ann.statusAt) }));
  }
  return uit.length ? uit : null;
}

/** Is this markup a remark: a note, or one with a review status or replies? */
export function isOpmerking(ann) {
  return ann.type === 'comment' || !!statusVan(ann) || (Array.isArray(ann.replies) && ann.replies.length > 0);
}

/**
 * openaec::issue: the remark with its review status and replies. `at` is the
 * place on the page in PDF points, from the lower left corner of the sheet.
 */
export function opmerking(ann, { bladzijde, hoogtePt, tijd }) {
  const anker = [{ x: ann.x, y: ann.y }, { x: ann.startX, y: ann.startY }, ...(ann.points || []), ann.vertex].find(punt);
  return zonderLeeg({
    guid: vasteGuid(`annotation:${ann.id}`),
    type: String(ann.type ?? ''),
    status: statusVan(ann) || 'open',
    author: String(ann.author ?? ''),
    date: String(ann.createdAt || ann.modifiedAt || tijd),
    description: String(ann.text || ann.contents || ann.subject || ''),
    page: bladzijde,
    at: anker ? [anker.x, hoogtePt - anker.y] : undefined,
    source: { kind: 'markup', markup: String(ann.id ?? '') },
    comments: (Array.isArray(ann.replies) ? ann.replies : []).map((r, i) => ({
      guid: vasteGuid(`reply:${ann.id}:${r?.id || i}`),
      author: String(r?.author ?? ''),
      date: String(r?.createdAt || r?.date || tijd),
      comment: String(r?.text ?? ''),
    })),
  });
}

const METING = { measureDistance: 'length', measurePerimeter: 'perimeter', measureArea: 'area', measureAngle: 'angle' };
const SI = { length: 'm', perimeter: 'm', area: 'm²', volume: 'm³' };
const EENHEID = { 'm': 'm', 'm²': 'm2', 'm³': 'm3' };

/** The scale of a measurement as N of 1:N: its own, or the one the app knows there. */
function meetNoemer(ann, schaalOp) {
  const eigen = Number(ann.measureScale);
  if (eigen > 0) {
    const n = schaalnoemerUitMeetschaal({ pixelsPerUnit: eigen, unit: lengteEenheid(ann.measureUnit) || 'mm' });
    if (n) return n;
  }
  return schaalOp?.(ann) ?? null;
}

/**
 * openaec::pdf::measurement and the quantities that follow from it, or null
 * when the markup measures nothing. The quantities are in SI units.
 * @param {(ann:object)=>number|null} [schaalOp]  the scale at a markup, from the app
 */
export function meting(ann, meter, schaalOp) {
  const kind = METING[ann.type];
  if (!kind) return null;
  const value = getal(ann.measureValue);
  const noemer = kind === 'angle' ? null : meetNoemer(ann, schaalOp);
  const eenheid = kind === 'angle' ? '°' : tekst(ann.measureUnit);
  const diepte = Number(ann.measureDepth);
  const lengte = lengteEenheid(ann.measureUnit);
  const diepteM = diepte > 0 && lengte ? rekenOm(diepte, normaliseerEenheid(lengte), 'm') : null;
  const info = zonderLeeg({
    kind,
    value,
    unit: eenheid,
    text: tekst(ann.measureText),
    precision: Number.isInteger(ann.measurePrecision) ? ann.measurePrecision : undefined,
    depth: diepteM ?? undefined,
    scaleDenominator: noemer ?? undefined,
  });
  const hoeveelheden = [];
  const formula = `measured on the PDF${noemer ? `, scale 1:${Math.round(noemer * 1000) / 1000}` : ''}`;
  const voeg = (naam, waarde, unit, hoe = formula) => {
    if (Number.isFinite(waarde)) hoeveelheden.push({ name: naam, value: Number(waarde.toPrecision(12)), unit, formula: hoe, status: 'measured' });
  };
  const naam = tekst(ann.measureName) || kind;
  if (value !== undefined) {
    if (kind === 'angle') voeg(naam, rad(value), 'rad', 'measured on the PDF');
    else voeg(naam, rekenOm(value, normaliseerEenheid(eenheid || ''), SI[kind]) ?? NaN, EENHEID[SI[kind]]);
  }
  const d = depthQuantity(ann);
  if (d) {
    const soort = d.kind === 'volume' ? 'volume' : 'area';
    voeg(`${naam} × depth`, rekenOm(d.value, normaliseerEenheid(d.unit), SI[soort]) ?? NaN, EENHEID[SI[soort]], `${formula}, times the depth`);
  }
  return { info, hoeveelheden };
}

/** openaec::pdf::scale of a scale region or scale bar, or null. */
export function schaalMarkering(ann) {
  if (ann.type === 'scaleRegion') {
    return zonderLeeg({
      kind: 'region', denominator: parseScaleString(ann.scaleString) ?? undefined,
      text: tekst(ann.scaleString), unit: tekst(ann.units),
    });
  }
  if (ann.type === 'scaleBar') {
    const n = schaalnoemerUitMeetschaal({ pixelsPerUnit: ann.pixelsPerUnit, unit: ann.unit || 'mm' });
    return zonderLeeg({ kind: 'bar', denominator: n ?? undefined, unit: tekst(ann.unit) });
  }
  return null;
}

/** openaec::pdf::countGroup of a count marker, or null when it has no group. */
export function telGroepInfo(ann) {
  if (ann.type !== 'count' || !ann.categoryId) return null;
  return zonderLeeg({
    id: String(ann.categoryId),
    name: String(ann.categoryName || ann.categoryId),
    color: tekst(ann.color) ?? tekst(ann.strokeColor),
    markerStyle: tekst(ann.markerStyle),
    symbol: tekst(ann.symbolId),
  });
}

/** Values of own columns as a list (the keys differ per document). */
export function kolomWaarden(fields) {
  return Object.entries(fields || {}).flatMap(([key, v]) => {
    if (typeof v === 'string') return [{ key, text: v }];
    if (typeof v === 'number' && Number.isFinite(v)) return [{ key, number: v }];
    if (typeof v === 'boolean') return [{ key, boolean: v }];
    return [];
  });
}

/** The deviations of a markup from its item, or undefined. */
export function afwijkingen(overrides) {
  const o = overrides || {};
  const velden = kolomWaarden(o.fields);
  const uit = zonderLeeg({
    code: typeof o.code === 'string' ? o.code : undefined,
    description: typeof o.description === 'string' ? o.description : undefined,
    unit: typeof o.unit === 'string' ? o.unit : undefined,
    price: getal(o.price),
    fields: velden.length ? velden : undefined,
  });
  return Object.keys(uit).length ? uit : undefined;
}

export { ifcEntityFor };
