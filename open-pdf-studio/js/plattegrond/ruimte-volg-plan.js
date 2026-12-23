// Gedeelde, synchrone ruimtegeometrie voor wandbewerkingen en MCP-refresh.
// Geen import van de overige MCP-acties: die laden pas bij gebruik.
import { ruimtenUitWanden, ruimteBijZaad } from './ruimte.js';
import { isRuimteTag, ruimteVanTag } from './ruimte-koppeling.js';
import { PRESETS as GEVEL_PRESETS } from '../gevelelement/catalogus.js';
import { indeling as gevelIndeling } from '../gevelelement/indeling.js';
import { twoPointEndpoints } from '../symbols/two-point.js';
import { tagVolgtRuimte } from '../symbols/templates/ruimtetag.js';
import { wandOpeningen } from '../annotations/wand-openingen.js';
const RUIMTE_ZAAD = 'opsRuimteZaad', RUIMTE_NAAM = 'opsRuimteNaam', RUIMTE_NUMMER = 'opsRuimteNummer';
function getal(v) { const n = Number(v); return Number.isFinite(n) ? n : null; }

/** Gevelelementen (vliesgevel, kozijn — #475) op een pagina. */
export function gevelelementenOpPagina(annotaties, page) {
  return (annotaties || []).filter((a) => a?.type === 'parametricSymbol'
    && GEVEL_PRESETS[a.symbolId] && (a.page ?? 1) === page);
}

/** De wanden op een pagina, in de vorm die de rekenmodules verwachten. */
export function wandenOpPagina(annotaties, page) {
  return (annotaties || [])
    .filter((a) => a?.type === 'wall' && (a.page ?? 1) === page)
    .map((a) => ({
      id: a.id, startX: a.startX, startY: a.startY, endX: a.endX, endY: a.endY,
      dikteMm: getal(a.dikteMm) || 100,
      // Join per uiteinde (#476), voor inspect.
      noJoinStart: a.noJoinStart === true, noJoinEnd: a.noJoinEnd === true,
      // Gehoste openingen (#1229), voor inspect en de maatketting.
      ...(wandOpeningen(a).length ? { openingen: wandOpeningen(a) } : {}),
    }));
}

/**
 * Wat een ruimte omsluit: de wanden plus de gevelelementen. Een vliesgevel
 * sluit een ruimte net zo goed af als een wand; hij telt mee met de dikte
 * van de wand waarin hij staat (dan loopt de contour recht door het gat), of
 * los met zijn eigen diepte.
 */
export function omsluitingOpPagina(annotaties, page) {
  const wanden = wandenOpPagina(annotaties, page);
  for (const g of gevelelementenOpPagina(annotaties, page)) {
    const l = twoPointEndpoints(g);
    const dikte = getal(g.params?.host?.dikteMm) || gevelIndeling(g.params, g.symbolId).diepteMm;
    wanden.push({ id: g.id, startX: l.startX, startY: l.startY, endX: l.endX, endY: l.endY, dikteMm: dikte });
  }
  return wanden;
}


export function middenVan(wanden) {
  if (!wanden.length) return { x: 0, y: 0 };
  let x = 0, y = 0;
  for (const w of wanden) { x += (w.startX + w.endX) / 2; y += (w.startY + w.endY) / 2; }
  return { x: x / wanden.length, y: y / wanden.length };
}


/** Dezelfde volgwijzigingen voor MCP-refresh en een wandbewerking in de app. */
export function ruimteVolgPlan(annotaties, page, pxPerMmAt, imperiaal = () => false) {
  const wanden = omsluitingOpPagina(annotaties, page);
  const midden = middenVan(wanden);
  const pxPerMm = pxPerMmAt(page, midden.x, midden.y);
  if (!wanden.length || !(pxPerMm > 0)) return [];
  const { ruimten } = ruimtenUitWanden(wanden, { pxPerMm, maxGatMm: 3000 });
  const patches = [];
  for (const a of annotaties) {
    if ((a.page ?? 1) !== page || !zaadVan(a)) continue;
    const r = ruimteBijZaad(ruimten, zaadVan(a));
    // Een opengebroken contour houdt zijn laatst bekende vorm, zoals MCP-refresh.
    if (!r) continue;
    const eigen = isRuimteTag(a) ? ruimteVanTag(a, annotaties) : null;
    const unit = imperiaal(page, r.labelPunt.x, r.labelPunt.y) ? 'ft²' : 'm²';
    patches.push({ id: a.id, props: ruimteVolgPatch(a, r, eigen, unit) });
  }
  return patches;
}

export function ruimteVolgPatch(a, r, eigenRuimte, unit) {
  if (a.type === 'measureArea') return { points: r.polygoon, holes: r.holes };
  if (isRuimteTag(a)) {
    const { oppervlakteEenheid: _oud, ...params } = a.params || {};
    return {
      ...tagVolgtRuimte(a, r.labelPunt),
      params: {
        ...params,
        ...(eigenRuimte ? { naam: eigenRuimte[RUIMTE_NAAM] || '', nummer: eigenRuimte[RUIMTE_NUMMER] || '' } : {}),
        oppervlakteM2: reserveOppervlakte(r.oppervlakteM2, unit),
        ...(unit === 'ft²' ? { oppervlakteEenheid: unit } : {}),
        ankerX: r.labelPunt.x, ankerY: r.labelPunt.y,
      },
    };
  }
  return { x: r.labelPunt.x - (a.width || 0) / 2, y: r.labelPunt.y - (a.height || 0) / 2 };
}

/**
 * De reservekopie van de oppervlakte in een tag (m²). Metrisch op twee
 * decimalen, zoals altijd; voor een tag in vierkante voet fijner, zodat het
 * afronden op hele voet niet van de afgeronde m² afhangt.
 */
export function reserveOppervlakte(oppervlakteM2, eenheid) {
  const f = eenheid === 'ft²' ? 1e6 : 100;
  return Math.round(oppervlakteM2 * f) / f;
}


/** Het zaadpunt van een geplaatst ruimte-onderdeel (vlak, tag of oud label). */
export function zaadVan(a) {
  if (isRuimteTag(a)) {
    const x = getal(a.params?.zaadX), y = getal(a.params?.zaadY);
    return x !== null && y !== null ? { x, y } : null;
  }
  const z = a?.[RUIMTE_ZAAD];
  return z && getal(z.x) !== null && getal(z.y) !== null ? z : null;
}
