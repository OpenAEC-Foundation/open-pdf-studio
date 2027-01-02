// De plattegrond-sleutels terug uit het bestand (zie saver/plattegrond-meta.js).

import { PDFName, PDFArray } from 'pdf-lib';
import { pdfNum } from './pdf-helpers.js';
import { decodePdfTextObject } from '../saver/pdf-text.js';
import { MAAT_GETALLEN, EINDEN } from '../saver/plattegrond-meta.js';
import { oppervlakteEenheid } from '../../annotations/oppervlakte-eenheid.js';
import { OPENING_SOORTEN } from '../../annotations/wand-openingen.js';
import { ZIJDE_TEKST_MIN, ZIJDE_TEKST_MAX } from '../../annotations/vlak-zijden.js';

/**
 * De verschoven zijdematen uit de JSON-tekst van OPS_EdgeLabelOffsets:
 * [[zijde, dx, dy], ...] in PDF-eenheden. Wat geen bruikbare regel is valt
 * weg; een onleesbare tekst geeft een lege lijst.
 */
export function leesZijdeOffsets(tekst) {
  if (typeof tekst !== 'string' || !tekst) return [];
  let lijst;
  try { lijst = JSON.parse(tekst); } catch { return []; }
  if (!Array.isArray(lijst)) return [];
  const uit = [];
  for (const r of lijst) {
    if (!Array.isArray(r) || r.length < 3) continue;
    const [i, dx, dy] = r.map(Number);
    if (!Number.isInteger(i) || i < 0 || !Number.isFinite(dx) || !Number.isFinite(dy)) continue;
    uit.push([i, dx, dy]);
  }
  return uit;
}

function waar(context, raw) {
  if (raw === undefined || raw === null) return false;
  const v = context.lookup(raw) || raw;
  return v === true || (v && typeof v.value === 'boolean' && v.value)
    || (v && typeof v.asBoolean === 'function' && v.asBoolean());
}

/**
 * Leest de sleutels uit een annotatiewoordenboek. Het zaadpunt blijft in
 * PDF-coördinaten; `plattegrondUitExtra` rekent het om.
 */
export function leesPlattegrondMeta(annotDict, context) {
  const uit = {};
  if (!annotDict || typeof annotDict.get !== 'function') return uit;
  if (waar(context, annotDict.get(PDFName.of('OPS_DimNoUnit')))) uit.opsDimNoUnit = true;
  for (const [veld, sleutel] of MAAT_GETALLEN) {
    const raw = annotDict.get(PDFName.of(sleutel));
    if (!raw) continue;
    const n = pdfNum(context.lookup(raw) || raw);
    if (n !== null && n >= 0) uit[`ops_${veld}`] = n;
  }
  const eindenRaw = annotDict.get(PDFName.of('OPS_DimOvershootEnds'));
  if (eindenRaw) {
    const v = context.lookup(eindenRaw) || eindenRaw;
    const naam = String(v).replace(/^\//, '');
    if (EINDEN.includes(naam)) uit.opsDimOvershootEnds = naam;
  }
  const kettingRaw = annotDict.get(PDFName.of('OPS_DimChain'));
  if (kettingRaw) {
    const id = decodePdfTextObject(context.lookup(kettingRaw) || kettingRaw);
    if (typeof id === 'string' && id) uit.opsDimChain = id;
  }
  const rolRaw = annotDict.get(PDFName.of('OPS_DimRole'));
  if (rolRaw) {
    const rol = String(context.lookup(rolRaw) || rolRaw).replace(/^\//, '');
    if (rol === 'chain' || rol === 'total') uit.opsDimRole = rol;
  }
  const diepteRaw = annotDict.get(PDFName.of('OPS_Depth'));
  if (diepteRaw) {
    const d = pdfNum(context.lookup(diepteRaw) || diepteRaw);
    if (d !== null && d > 0) uit.opsDepth = d;
  }
  if (waar(context, annotDict.get(PDFName.of('OPS_NoLabel')))) uit.opsNoLabel = true;
  const maskerRaw = annotDict.get(PDFName.of('OPS_DimLabelMask'));
  if (maskerRaw) {
    const kleur = decodePdfTextObject(context.lookup(maskerRaw) || maskerRaw);
    if (/^#[0-9a-f]{6}$/i.test(kleur)) uit.opsDimLabelMask = kleur;
  }
  const grootteRaw = annotDict.get(PDFName.of('OPS_MeasureLabelSize'));
  if (grootteRaw) {
    const grootte = pdfNum(context.lookup(grootteRaw) || grootteRaw);
    if (grootte >= ZIJDE_TEKST_MIN && grootte <= ZIJDE_TEKST_MAX) uit.opsMeasureLabelSize = grootte;
  }
  if (waar(context, annotDict.get(PDFName.of('OPS_EdgeLengths')))) uit.opsEdgeLengths = true;
  if (waar(context, annotDict.get(PDFName.of('OPS_ShowPerimeter')))) uit.opsShowPerimeter = true;
  const maatGrootteRaw = annotDict.get(PDFName.of('OPS_EdgeFontSize'));
  if (maatGrootteRaw) {
    const g = pdfNum(context.lookup(maatGrootteRaw) || maatGrootteRaw);
    if (g !== null && g >= ZIJDE_TEKST_MIN && g <= ZIJDE_TEKST_MAX) uit.opsEdgeFontSize = g;
  }
  const maatOffsetRaw = annotDict.get(PDFName.of('OPS_EdgeLabelOffsets'));
  if (maatOffsetRaw) {
    const o = leesZijdeOffsets(decodePdfTextObject(context.lookup(maatOffsetRaw) || maatOffsetRaw));
    if (o.length) uit.opsEdgeLabelOffsets = o;
  }
  const vlakEenheidRaw = annotDict.get(PDFName.of('OPS_AreaUnit'));
  if (vlakEenheidRaw) {
    const eenheid = oppervlakteEenheid(decodePdfTextObject(context.lookup(vlakEenheidRaw) || vlakEenheidRaw));
    if (eenheid) uit.opsAreaUnit = eenheid;
  }
  const meetNaamRaw = annotDict.get(PDFName.of('OPS_MeasureName'));
  if (meetNaamRaw) {
    const meetNaam = decodePdfTextObject(context.lookup(meetNaamRaw) || meetNaamRaw);
    if (typeof meetNaam === 'string' && meetNaam) uit.opsMeasureName = meetNaam;
  }
  const zaadRaw = annotDict.get(PDFName.of('OPS_RuimteZaad'));
  if (zaadRaw) {
    const arr = context.lookup(zaadRaw) || zaadRaw;
    if (arr instanceof PDFArray && arr.size() >= 2) {
      const x = pdfNum(context.lookup(arr.get(0)) || arr.get(0));
      const y = pdfNum(context.lookup(arr.get(1)) || arr.get(1));
      if (x !== null && y !== null) uit.opsRuimteZaadPdf = { x, y };
    }
  }
  const naamRaw = annotDict.get(PDFName.of('OPS_RuimteNaam'));
  if (naamRaw) {
    const naam = decodePdfTextObject(context.lookup(naamRaw) || naamRaw);
    if (typeof naam === 'string' && naam) uit.opsRuimteNaam = naam;
  }
  const nummerRaw = annotDict.get(PDFName.of('OPS_RuimteNummer'));
  if (nummerRaw) {
    const nummer = decodePdfTextObject(context.lookup(nummerRaw) || nummerRaw);
    if (typeof nummer === 'string' && nummer) uit.opsRuimteNummer = nummer;
  }
  const openingenRaw = annotDict.get(PDFName.of('OPS_Openings'));
  if (openingenRaw) {
    const openingen = leesOpeningen(decodePdfTextObject(context.lookup(openingenRaw) || openingenRaw));
    if (openingen.length) uit.opsOpeningen = openingen;
  }
  return uit;
}

/**
 * De gehoste openingen van een wand (#1229) uit de JSON-tekst van
 * OPS_Openings. Wat geen bruikbare opening is, valt weg; een onleesbare
 * tekst geeft een lege lijst (de wand is dan gewoon dicht).
 */
export function leesOpeningen(tekst) {
  if (typeof tekst !== 'string' || !tekst) return [];
  let lijst;
  try { lijst = JSON.parse(tekst); } catch { return []; }
  if (!Array.isArray(lijst)) return [];
  const uit = [];
  for (const o of lijst) {
    const afstandMm = Number(o?.afstandMm), breedteMm = Number(o?.breedteMm);
    if (typeof o?.key !== 'string' || !o.key) continue;
    if (!Number.isFinite(afstandMm) || !(breedteMm > 0)) continue;
    uit.push({
      key: o.key,
      afstandMm,
      breedteMm,
      soort: OPENING_SOORTEN.includes(o.soort) ? o.soort : 'deur',
      zijde: Number(o.zijde) === -1 ? -1 : 1,
    });
  }
  return uit;
}

/**
 * De openingen voor het wandmodel uit de gelezen sleutels. De annotatie-id
 * van elk kozijn volgt na het omzetten van de hele pagina
 * (herkoppelOpeningen in annotations/wand-openingen.js).
 */
export function wandOpeningenUitExtra(extra) {
  const lijst = extra?.opsOpeningen;
  return Array.isArray(lijst) && lijst.length ? { openingen: lijst.map((o) => ({ ...o })) } : {};
}

/**
 * De annotatievelden uit de gelezen sleutels. `naarApp(pdfX, pdfY)` geeft
 * `[x, y]` in app-coördinaten (de viewport-omrekening van de lader).
 */
export function plattegrondUitExtra(extra, naarApp) {
  const e = extra || {};
  const uit = {};
  if (e.opsDimNoUnit) uit.dimShowUnit = false;
  for (const [veld] of MAAT_GETALLEN) {
    if (Number.isFinite(e[`ops_${veld}`])) uit[veld] = e[`ops_${veld}`];
  }
  if (e.opsDimOvershootEnds) uit.dimOvershootEnds = e.opsDimOvershootEnds;
  if (e.opsDimChain) uit.opsKettingId = e.opsDimChain;
  if (e.opsDimRole) uit.opsMaatRol = e.opsDimRole;
  if (Number.isFinite(e.opsDepth) && e.opsDepth > 0) uit.measureDepth = e.opsDepth;
  if (e.opsNoLabel) uit.measureShowLabel = false;
  if (e.opsDimLabelMask) uit.dimLabelMask = e.opsDimLabelMask;
  if (e.opsMeasureLabelSize) uit.fontSize = e.opsMeasureLabelSize;
  // Zijdematen van een meetvlak (#536); zonder sleutel blijven ze uit.
  if (e.opsEdgeLengths) uit.measureShowEdgeLengths = true;
  // Omtrek in het label (#1464); zonder sleutel blijft het label de oppervlakte alleen.
  if (e.opsShowPerimeter) uit.measureShowPerimeter = true;
  // Tekstgrootte en verschoven zijdematen (#1529); zonder sleutel standaard.
  if (Number.isFinite(e.opsEdgeFontSize)) uit.measureEdgeFontSize = e.opsEdgeFontSize;
  if (Array.isArray(e.opsEdgeLabelOffsets) && e.opsEdgeLabelOffsets.length && typeof naarApp === 'function') {
    // Een verschuiving is een vector: het verschil van twee punten in app-ruimte
    // (de weergave kan gedraaid zijn).
    const [x0, y0] = naarApp(0, 0);
    const verschoven = {};
    for (const [i, dx, dy] of e.opsEdgeLabelOffsets) {
      const [x1, y1] = naarApp(dx, dy);
      const x = Math.round((x1 - x0) * 1000) / 1000;
      const y = Math.round((y1 - y0) * 1000) / 1000;
      if (Number.isFinite(x) && Number.isFinite(y) && (x !== 0 || y !== 0)) verschoven[i] = { x, y };
    }
    if (Object.keys(verschoven).length) uit.measureEdgeLabelOffsets = verschoven;
  }
  // Weergave-eenheid van de oppervlakte (#1129): acres, hectares, ...
  if (oppervlakteEenheid(e.opsAreaUnit)) uit.measureAreaUnit = oppervlakteEenheid(e.opsAreaUnit);
  if (e.opsRuimteZaadPdf && typeof naarApp === 'function') {
    const [x, y] = naarApp(e.opsRuimteZaadPdf.x, e.opsRuimteZaadPdf.y);
    if (Number.isFinite(x) && Number.isFinite(y)) uit.opsRuimteZaad = { x, y };
  }
  // De naam van een meetvlak (#1320).
  if (e.opsMeasureName) uit.measureName = e.opsMeasureName;
  if (e.opsRuimteNaam) uit.opsRuimteNaam = e.opsRuimteNaam;
  if (e.opsRuimteNummer) uit.opsRuimteNummer = e.opsRuimteNummer;
  return uit;
}
