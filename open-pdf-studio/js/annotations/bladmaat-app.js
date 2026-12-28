// Size of new markups from the sheet (#1652), the app side: the option, the text
// height per page, and the default styles. The rules are in bladmaat.js.
//
// A drawing tool makes its annotation at once, reading the text of a page takes
// a moment. So a page is read as soon as a tool is picked or previews on it
// (bereidBladmaatVoor); until that is done the paper size decides.
import { state, getActiveDocument } from '../core/state.js';
import { userUnitVanPagina } from './scale-region-scale.js';
import { gedrukteMaathoogte, hoogteVoorPapier, bladmaatPercentage, pasBladmaatToe, volgtBlad } from './bladmaat.js';

/**
 * pdfDoc -> page -> { hoogte, zijde, klaar }: the printed text height (null while
 * reading or when there is none), the long side of the paper, both in points,
 * and the promise of the reading.
 */
const _hoogtes = new WeakMap();

export function bladmaatAan() {
  return state.preferences?.matchSheetSize === true;
}

/** Read the printed dimensions of a page once. Harmless to call often. */
export function bereidBladmaatVoor(doc = getActiveDocument(), pageNum = doc?.currentPage || 1) {
  const pdf = doc?.pdfDoc;
  if (!bladmaatAan() || typeof pdf?.getPage !== 'function') return undefined;
  let paginas = _hoogtes.get(pdf);
  if (!paginas) _hoogtes.set(pdf, paginas = new Map());
  let stand = paginas.get(pageNum);
  if (stand) return stand;
  stand = { hoogte: null, zijde: null, klaar: null };
  paginas.set(pageNum, stand);
  const eenheid = userUnitVanPagina(doc, pageNum) || 1;
  stand.klaar = (async () => {
    try {
      const page = await pdf.getPage(pageNum);
      const [x0, y0, x1, y1] = page.view;
      stand.zijde = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0)) * eenheid;
      const inhoud = await page.getTextContent();
      stand.hoogte = gedrukteMaathoogte((inhoud.items || []).map((i) => ({ text: i.str, height: i.height * eenheid })));
    } catch (e) {
      console.warn('[sheet size] page text not read:', e);
    }
  })();
  return stand;
}

/** Text height for a new dimension on this page, with the overall size setting. */
export function bladTeksthoogte(doc, pageNum) {
  const stand = bereidBladmaatVoor(doc, pageNum);
  const maat = doc?.pageDims?.[pageNum];
  const zijde = stand?.zijde
    || (maat ? Math.max(maat.widthPt, maat.heightPt) * (userUnitVanPagina(doc, pageNum) || 1) : 0);
  return (stand?.hoogte || hoogteVoorPapier(zijde)) * bladmaatPercentage(state.preferences.matchSheetSizePercent) / 100;
}

/**
 * The properties of an annotation being drawn, sized to its sheet; the same
 * object when the option is off or the type does not follow the sheet.
 */
export function metBladmaat(props) {
  if (!props || !bladmaatAan() || !volgtBlad(props.type)) return props;
  const doc = getActiveDocument();
  if (!doc) return props;
  const voorkeur = state.preferences;
  return pasBladmaatToe(props, bladTeksthoogte(doc, props.page || doc.currentPage || 1), {
    maatHoogte: Number(voorkeur.measureDistFontSize) || undefined,
    pijlKop: Number(voorkeur.arrowHeadSize) || 8,
  });
}
