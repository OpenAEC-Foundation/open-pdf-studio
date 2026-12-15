// Stijl kopieren / plakken en de stijlkwast (issue 1429): welke eigenschappen
// bij een stijl horen en voor welke soort annotatie ze gelden.
//
// Pure module: geen DOM, geen app-state. De lijst en de regels staan hier op een
// plek, zodat "Stijl kopieren", "Stijl plakken" en de stijlkwast hetzelfde doen
// en een test ze kan vastleggen. De regels per soort zijn dezelfde als waarmee
// het eigenschappenpaneel bepaalt welke velden het toont (propertiesStore:
// computeSectionVisibility): arcering (HATCH_TYPES), wolkrand en booggrootte
// (annotations/wolk-boog.js), kruis (annotations/kruis-geometrie.js), mengmodus
// (zelfde groep als de doorzichtigheid), tekstvakvorm en regelafstand.
//
// Geometrie, tekstinhoud, positie, rotatie, id, laag, slot, onderwerp en auteur
// zijn geen stijl en staan in geen enkele lijst.

import { effectiveBlendMode, isBlendMode } from './blend-modes.js';
import { kanWolkrand, heeftWolkeffect, heeftWolkrand, eigenBoog, begrensBoog } from './wolk-boog.js';
import { ondersteuntKruis } from './kruis-geometrie.js';

/** Eigenschappen die ook in een benoemde lijnstijl (preset) kunnen staan. */
export const BASIS_STIJLSLEUTELS = Object.freeze([
  'fillColor', 'strokeColor', 'color', 'opacity', 'fillOpacity', 'lineWidth',
  'borderStyle', 'startHead', 'endHead', 'headSize',
]);

/** Tekstopmaak (alleen op het klembord, niet in een preset). */
export const TEKST_STIJLSLEUTELS = Object.freeze([
  'fontFamily', 'fontSize', 'fontBold', 'fontItalic', 'fontUnderline',
  'fontStrikethrough', 'textColor', 'textAlign', 'textVAlign',
]);

/**
 * Overige uiterlijke eigenschappen uit het eigenschappenpaneel. De volgorde is
 * de volgorde van plakken: de wolkrand moet aan staan voor de booggrootte telt.
 */
export const EXTRA_STIJLSLEUTELS = Object.freeze([
  'blendMode',
  'hatchPattern', 'hatchColor', 'hatchScale', 'hatchAngle',
  'borderEffect', 'cloudArcSize',
  'boxShape', 'lineSpacing', 'cross', 'lijnKleur',
]);

/** Alles wat Stijl kopieren / plakken en de stijlkwast overnemen. */
export const KLEMBORD_STIJLSLEUTELS = Object.freeze([
  ...BASIS_STIJLSLEUTELS, ...TEKST_STIJLSLEUTELS, ...EXTRA_STIJLSLEUTELS,
]);

/** Soorten met een arceringsveld in het paneel (HatchPatternSection). */
export const HATCH_TYPES = Object.freeze(['box', 'circle', 'polygon', 'cloud', 'measureArea', 'filledArea']);

/** Soorten zonder doorzichtigheids- en mengmodus-veld in het paneel. */
const GEEN_DEKKINGSGROEP = new Set(['scaleBar', 'link']);

/** Heeft deze soort de groep doorzichtigheid + mengmodus in het paneel? */
export function heeftDekkingsgroep(type) {
  return !GEEN_DEKKINGSGROEP.has(type);
}

const TEKSTVAK_TYPES = new Set(['textbox', 'callout']);

/**
 * Kent deze annotatie de eigenschap `key` (een van EXTRA_STIJLSLEUTELS)?
 * Dezelfde vraag als "toont het paneel dit veld voor dit object".
 */
export function ondersteuntExtraStijl(ann, key) {
  if (!ann) return false;
  switch (key) {
    case 'blendMode': return heeftDekkingsgroep(ann.type);
    case 'hatchPattern': case 'hatchColor': case 'hatchScale': case 'hatchAngle':
      return HATCH_TYPES.includes(ann.type);
    case 'borderEffect': return kanWolkrand(ann);
    case 'cloudArcSize': return heeftWolkrand(ann);
    case 'boxShape': return ann.type === 'textbox';
    case 'lineSpacing': return TEKSTVAK_TYPES.has(ann.type);
    case 'cross': return ondersteuntKruis(ann.type);
    case 'lijnKleur': return ann.type === 'vectorSnippet';
    default: return false;
  }
}

/**
 * De extra stijl van een bron, zoals het paneel hem toont. Alleen wat de bron
 * zelf kent komt erin. `null` betekent "uit / standaard": een waarde die de bron
 * niet instelt (arceerkleur volgt de randkleur, booggrootte standaard, ...) en
 * die bij het plakken op het doel ook weer teruggezet wordt. Een eigenschap die
 * de bron niet kent ontbreekt, en laat het doel dus met rust.
 */
export function vangExtraStijl(ann) {
  const props = {};
  if (!ann) return props;
  for (const key of EXTRA_STIJLSLEUTELS) {
    if (!ondersteuntExtraStijl(ann, key)) continue;
    switch (key) {
      case 'blendMode': props.blendMode = effectiveBlendMode(ann); break;
      case 'hatchPattern':
        props.hatchPattern = ann.hatchPattern || (ann.type === 'measureArea' ? 'diagonal-left' : 'none');
        break;
      case 'hatchColor': case 'hatchScale': case 'hatchAngle':
        props[key] = ann[key] ?? null;
        break;
      case 'borderEffect': props.borderEffect = heeftWolkeffect(ann) ? 'cloudy' : 'none'; break;
      case 'cloudArcSize': props.cloudArcSize = eigenBoog(ann); break;
      case 'boxShape': props.boxShape = ann.boxShape || 'rect'; break;
      case 'lineSpacing': props.lineSpacing = ann.lineSpacing ?? null; break;
      case 'cross': props.cross = ann.cross === true; break;
      case 'lijnKleur': props.lijnKleur = ann.lijnKleur ?? null; break;
    }
  }
  return props;
}

function eindig(v) {
  const n = typeof v === 'number' ? v : parseFloat(v);
  return Number.isFinite(n) ? n : null;
}

/**
 * Plak de extra stijl op een annotatie. Alleen eigenschappen die het doel kent
 * en die in `props` staan (undefined = niet gekopieerd, dus laten staan).
 * De maat van het doel is geen stijl: een geplakte regelafstand laat het vak
 * even hoog, net als een geplakte lettergrootte.
 */
export function plakExtraStijl(ann, props) {
  if (!ann || !props) return;
  for (const key of EXTRA_STIJLSLEUTELS) {
    const v = props[key];
    if (v === undefined || !ondersteuntExtraStijl(ann, key)) continue;
    switch (key) {
      case 'blendMode':
        if (isBlendMode(v)) ann.blendMode = v;
        break;
      case 'hatchPattern':
        if (typeof v === 'string') ann.hatchPattern = v;
        break;
      case 'hatchColor':
        if (v === null) delete ann.hatchColor;
        else if (typeof v === 'string') ann.hatchColor = v;
        break;
      case 'hatchScale': case 'hatchAngle': {
        if (v === null) { delete ann[key]; break; }
        const n = eindig(v);
        if (n !== null) ann[key] = Math.trunc(n);
        break;
      }
      case 'borderEffect':
        if (v === 'cloudy') ann.borderEffect = 'cloudy';
        else if (v === 'none') delete ann.borderEffect;
        break;
      case 'cloudArcSize': {
        const boog = v === null ? null : begrensBoog(v);
        if (boog) ann.cloudArcSize = boog;
        else delete ann.cloudArcSize;
        break;
      }
      case 'boxShape':
        if (v === 'rect') delete ann.boxShape;
        else if (v === 'rounded' || v === 'ellipse') ann.boxShape = v;
        break;
      case 'lineSpacing': {
        const n = v === null ? null : eindig(v);
        if (v !== null && n === null) break;
        if (n === null) delete ann.lineSpacing; else ann.lineSpacing = n;
        break;
      }
      case 'cross':
        if (v === true) ann.cross = true; else delete ann.cross;
        break;
      case 'lijnKleur':
        if (v === null) delete ann.lijnKleur;
        else if (typeof v === 'string') ann.lijnKleur = v;
        break;
    }
  }
}
