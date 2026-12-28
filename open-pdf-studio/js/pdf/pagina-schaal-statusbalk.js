// The page scale in the status bar (#1325): what the field shows for the
// current page and what choosing an entry in its list does. The scale itself
// is the page scale of pagina-schalen.js; setting it goes through
// zetPaginaSchalen (pagina-schalen-app.js), the same path as the thumbnails:
// one undo step, saved in the file, the thumbnail badge follows.
//
// Pages: the current page, or the selected thumbnails when the current page
// is one of several selected pages. That is what Enter does in the scale
// editor of a thumbnail (besluitSchaalInvoer): a selection only counts when
// the page you work on is part of it.
//
// Pure functions only: no app state, so node can test them.

import { normaliseerSchaal, paginaSchaal } from './pagina-schalen.js';
import { scaleSelectOptions, isImperialScalePreset, scaleDisplayLabel } from '../annotations/scale-presets.js';

/** List values that are no scale. */
export const KEUZE_HUIDIG = '';
export const KEUZE_WIS = '__clear';
export const KEUZE_KALIBREER = '__calibrate';

const METRISCH = ['mm', 'cm', 'm'];
const IMPERIAAL = ['ft', 'in'];

/**
 * The scale that holds for the page as a whole.
 *  - bron 'page': its own page scale;
 *  - bron 'document': the document scale (ratio null when it was calibrated
 *    with a reference line and has no ratio);
 *  - bron null: no scale.
 * @returns {{bron:'page'|'document'|null, ratio:string|null, unit:string|null, method:string|null}}
 */
export function schaalVanPagina(doc, pageNum) {
  const eigen = paginaSchaal(doc, pageNum);
  if (eigen) {
    return { bron: 'page', ratio: eigen.scaleRatio, unit: eigen.unit || 'mm', method: eigen.method || 'manual' };
  }
  const ms = doc?.measureScale;
  const ratio = typeof ms?.scaleRatio === 'string' ? ms.scaleRatio.replace(/\s+/g, '') : '';
  if (ms && /^1:\d/.test(ratio)) return { bron: 'document', ratio, unit: ms.unit || 'mm', method: ms.method || null };
  if (ms?.pixelsPerUnit > 0) return { bron: 'document', ratio: null, unit: ms.unit || 'mm', method: ms.method || null };
  return { bron: null, ratio: null, unit: null, method: null };
}

/**
 * The scale regions of a page, as far as the status bar shows them (#1647).
 * A scale region goes before the page and the document scale for every
 * measurement inside it, so the field has to say so.
 *  - null: the page has no scale region;
 *  - heel true: measurements anywhere on the page use one region scale
 *    (`ratio`, `unit`). Probed at the middle and near the four corners; the
 *    innermost region wins at each point, as it does when measuring;
 *  - heel false: regions cover part of the page, or differ. `schalen` lists
 *    their scales.
 * @param {Array<{x:number, y:number, width:number, height:number, scaleString?:string, units?:string}>} gebieden
 * @param {{breedte:number, hoogte:number} | null} maat  page size in page units
 * @returns {{heel:boolean, ratio:string|null, unit:string|null, schalen:string[]} | null}
 */
export function schaalgebiedVanPagina(gebieden, maat) {
  const { gebieden: _raak, ...uit } = gebiedMetTreffers(gebieden, maat) || {};
  return gebiedMetTreffers(gebieden, maat) ? uit : null;
}

// As schaalgebiedVanPagina, with `gebieden`: the regions hit at the probe points.
function gebiedMetTreffers(gebieden, maat) {
  const lijst = (gebieden || []).filter((g) => g && g.width > 0 && g.height > 0);
  if (!lijst.length) return null;
  const ratioVan = (g) => normaliseerSchaal(g.scaleString || '1:100') || String(g.scaleString || '');
  const schalen = [...new Set(lijst.map(ratioVan))];
  const deels = { heel: false, ratio: null, unit: null, schalen };
  if (!(maat?.breedte > 0 && maat?.hoogte > 0)) return deels;
  const kleinsteEerst = [...lijst].sort((a, b) => (a.width * a.height) - (b.width * b.height));
  const op = (fx, fy) => {
    const x = fx * maat.breedte, y = fy * maat.hoogte;
    return kleinsteEerst.find((g) => x >= g.x && x <= g.x + g.width && y >= g.y && y <= g.y + g.height) || null;
  };
  const proef = [[0.5, 0.5], [0.1, 0.1], [0.9, 0.1], [0.1, 0.9], [0.9, 0.9]].map(([fx, fy]) => op(fx, fy));
  const eerste = proef[0];
  if (!eerste) return deels;
  const zelfde = (g) => g && ratioVan(g) === ratioVan(eerste) && (g.units || 'mm') === (eerste.units || 'mm');
  if (!proef.every(zelfde)) return deels;
  return { heel: true, ratio: ratioVan(eerste), unit: eerste.units || 'mm', schalen, gebieden: [...new Set(proef)] };
}

/**
 * The scale regions a scale chosen in the status bar is written to (#1660):
 * the regions that give the whole page one scale. Choosing a scale there
 * changes them, so the field and the "scale region on page" of the ribbon
 * stay one setting. Empty when regions cover only part of the page: those
 * are scales of a detail and keep their own value.
 * @returns {object[]}
 */
export function gebiedenVoorHelePagina(gebieden, maat) {
  const g = gebiedMetTreffers(gebieden, maat);
  return g?.heel ? g.gebieden : [];
}

/**
 * The scale as the field shows it: `1:50`, or `1/4" = 1'-0"` for an imperial
 * unit. '' when there is no ratio.
 */
export function schaalWeergave(stand) {
  if (!stand?.ratio) return '';
  return scaleDisplayLabel(stand.ratio, stand.unit || 'mm', { withRatio: false }) || stand.ratio;
}

/**
 * The preset scales of the list, in the unit system of the preferences
 * (scaleSelectOptions, as the calibration dialog). The page's own scale is
 * always in it, also when it is no preset (a detected 1:75) or from the
 * other system, so the field never shows an empty choice.
 * @param {{bron:string|null, ratio:string|null, unit:string|null}} stand  from schaalVanPagina
 * @param {{system?: string}} [opties]
 * @returns {{value:string, label:string}[]}
 */
export function statusSchaalOpties(stand, { system } = {}) {
  const eigen = stand?.bron === 'page' ? stand.ratio : null;
  const lijst = scaleSelectOptions(undefined, { ...(system ? { system } : {}), current: eigen || undefined });
  if (eigen && !lijst.some((o) => o.value === eigen)) {
    lijst.unshift({ value: eigen, label: scaleDisplayLabel(eigen, stand.unit || 'mm') || eigen });
  }
  return lijst;
}

/**
 * The pages a choice in the list applies to: the selected thumbnails when the
 * current page is one of several selected pages, else the current page.
 * @param {{pageNum:number, selectie?:Iterable<number>, numPages?:number}} invoer
 * @returns {number[]}
 */
export function doelPaginas({ pageNum, selectie = [], numPages = Infinity }) {
  const binnen = (p) => Number.isInteger(p) && p >= 1 && p <= numPages;
  const gekozen = [...new Set([...(selectie || [])])].filter(binnen).sort((a, b) => a - b);
  if (gekozen.length > 1 && gekozen.includes(pageNum)) return gekozen;
  return binnen(pageNum) ? [pageNum] : [];
}

/**
 * The unit of a page scale set from a preset. An imperial preset measures in
 * feet, as in the calibration dialog (inches stay inches); a metric preset in
 * millimetres, as a scale typed on a thumbnail (cm and m stay).
 */
export function eenheidVoorPreset(ratio, huidig) {
  if (isImperialScalePreset(ratio)) return IMPERIAAL.includes(huidig) ? huidig : 'ft';
  return METRISCH.includes(huidig) ? huidig : 'mm';
}

/**
 * What choosing `keuze` in the list does.
 *  - KEUZE_KALIBREER: open the calibration dialog;
 *  - KEUZE_WIS: clear the page scale of the pages that have one;
 *  - a scale: set it on the pages (doelPaginas), unless they all have it.
 *  A scale region that holds for the whole current page (`gebied`, from
 *  schaalgebiedVanPagina) counts as the scale of that page: its unit is kept
 *  and a choice that differs from it is carried out (#1660).
 * @param {{keuze:string, pageNum:number, selectie?:Iterable<number>, schalen?:object|null, numPages?:number, gebied?:object|null}} invoer
 * @returns {{actie:'niets'} | {actie:'kalibreer'} | {actie:'zet', paginas:number[], ratio:string|null, unit?:string}}
 */
export function besluitStatusSchaal({ keuze, pageNum, selectie = [], schalen = null, numPages = Infinity, gebied = null }) {
  const niets = { actie: 'niets' };
  if (keuze === KEUZE_KALIBREER) return { actie: 'kalibreer' };
  if (keuze == null || keuze === KEUZE_HUIDIG) return niets;
  const paginas = doelPaginas({ pageNum, selectie, numPages });
  if (!paginas.length) return niets;
  if (keuze === KEUZE_WIS) {
    const met = paginas.filter((p) => schalen?.[p]);
    return met.length ? { actie: 'zet', paginas: met, ratio: null } : niets;
  }
  const ratio = normaliseerSchaal(keuze);
  if (!ratio) return niets;
  const heel = gebied?.heel ? gebied : null;
  const unit = eenheidVoorPreset(ratio, heel ? heel.unit : schalen?.[pageNum]?.unit);
  const gebiedGelijk = !heel || (heel.ratio === ratio && (heel.unit || 'mm') === unit);
  const alGezet = gebiedGelijk && paginas.every((p) => schalen?.[p]?.scaleRatio === ratio && (schalen[p].unit || 'mm') === unit);
  return alGezet ? niets : { actie: 'zet', paginas, ratio, unit };
}
