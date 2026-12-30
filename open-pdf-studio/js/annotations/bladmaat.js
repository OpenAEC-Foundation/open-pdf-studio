// Size of new markups from the sheet (#1652), without the app: which text on a
// page is a printed dimension, how high that text is, and what follows from it
// for a new annotation. The app side is bladmaat-app.js.

/** Text height of a dimension without a height of its own (rendering/measurements.js). */
export const BASIS_TEKSTHOOGTE = 11;

// Heights outside this range are titles, or specks of a scaled detail.
const MIN_HOOGTE = 3;
const MAX_HOOGTE = 30;

const BREUK = '\\d+\\s*\\/\\s*\\d+';
const INCH = `(?:\\d+(?:\\.\\d+)?(?:[\\s-]+${BREUK})?|${BREUK})\\s*"`;
const VOET = '\\d+(?:\\.\\d+)?\\s*\'';
const IMPERIAAL = new RegExp(`^(?:${VOET}(?:\\s*-?\\s*${INCH})?|${INCH})$`);
// Plain millimetres: 90, 1200, 12 500. One digit is a grid number or a tag.
const MILLIMETER = /^(?:[1-9]\d{1,4}|[1-9]\d{0,2}(?:[ \u00a0.]\d{3})+)$/;

/** 'inch', 'mm' or null for one piece of text on a page. */
export function maatSoort(tekst) {
  const t = String(tekst ?? '').trim()
    .replace(/[\u2032\u2019\u00b4]/g, "'").replace(/[\u2033\u201d\u201c]|''/g, '"').replace(/[\u2010-\u2013]/g, '-');
  if (!t || t.length > 24) return null;
  if (IMPERIAAL.test(t)) return 'inch';
  return MILLIMETER.test(t) ? 'mm' : null;
}

const halveStap = (v) => Math.round(v * 2) / 2;

/**
 * The text height of the dimensions printed on a page, in the unit of the given
 * heights, or null. Tables and tags use the same notation in larger text, so
 * the smallest height that occurs more than once wins, not the most common one.
 * Plain numbers are a weaker sign than feet and inches: they only count without
 * the latter, and then a height needs three of them and a tenth of the total.
 * @param {Array<{text:string, height:number}>} teksten
 */
export function gedrukteMaathoogte(teksten) {
  const tel = { inch: new Map(), mm: new Map() };
  for (const r of teksten || []) {
    if (!(r?.height >= MIN_HOOGTE && r.height <= MAX_HOOGTE)) continue;
    const soort = maatSoort(r.text);
    if (!soort) continue;
    const h = halveStap(r.height);
    tel[soort].set(h, (tel[soort].get(h) || 0) + 1);
  }
  const kleinste = (m, minstens) => {
    const h = [...m].filter(([, n]) => n >= minstens).map(([hoogte]) => hoogte);
    return h.length ? Math.min(...h) : null;
  };
  const totaalMm = [...tel.mm.values()].reduce((a, b) => a + b, 0);
  return kleinste(tel.inch, 2) ?? kleinste(tel.mm, Math.max(3, totaalMm / 10));
}

// Reference for text boxes, callouts and arrows, independent of the dimension style.
const REFERENTIE_17_INCH = 6.5;

/** Text height by the long side of the paper (points): 6.5 pt at 17 inch, 9 pt from 36 inch. */
export function hoogteVoorPapier(langeZijde) {
  if (!(langeZijde > 0)) return REFERENTIE_17_INCH;
  const deel = Math.min(1, Math.max(0, (langeZijde / 72 - 17) / (36 - 17)));
  return halveStap(REFERENTIE_17_INCH + deel * (9 - REFERENTIE_17_INCH));
}

/** The overall size setting in percent: 75 to 200, 100 when it is no number. */
export function bladmaatPercentage(waarde) {
  const n = Number(waarde);
  return Number.isFinite(n) && n > 0 ? Math.min(200, Math.max(75, n)) : 100;
}

const MAATLIJN = new Set(['measureDistance']);
const PIJL = new Set(['arrow', 'splineArrow']);
const TEKST = new Set(['callout', 'textbox']);
const LIJN = new Set(['measureArea', 'measurePerimeter', 'measureAngle']);

/** Does this type follow the sheet? */
export function volgtBlad(type) {
  return MAATLIJN.has(type) || PIJL.has(type) || TEKST.has(type) || LIJN.has(type);
}

/**
 * The properties of a new annotation, sized to the sheet. A dimension gets the
 * height itself for its text and arrowheads. Text and arrows scale from
 * the reference sheet, measurement strokes from the dimension style.
 * @param {object} props    properties with the sizes of the default style
 * @param {number} hoogte   text height for a dimension on this page
 * @param {{maatHoogte?: number, pijlKop?: number}} [standaard] dimension text
 *   height and arrowhead size of the default styles
 */
export function pasBladmaatToe(props, hoogte, { maatHoogte = BASIS_TEKSTHOOGTE, pijlKop = 0 } = {}) {
  if (!props || !volgtBlad(props.type) || !(hoogte > 0)) return props;
  const basis = TEKST.has(props.type) || PIJL.has(props.type)
    ? REFERENTIE_17_INCH
    : (maatHoogte > 0 ? maatHoogte : BASIS_TEKSTHOOGTE);
  const verhouding = hoogte / basis;
  const uit = { ...props };
  if (uit.lineWidth > 0) uit.lineWidth = Math.max(0.25, Math.round(uit.lineWidth * verhouding * 100) / 100);
  if (MAATLIJN.has(uit.type)) {
    uit.fontSize = Math.round(hoogte * 10) / 10;
    uit.headSize = uit.fontSize;
    return uit;
  }
  if (uit.fontSize > 0) uit.fontSize = Math.max(4, halveStap(uit.fontSize * verhouding));
  if (uit.measureEdgeFontSize > 0 || uit.measureShowEdgeLengths) {
    uit.measureEdgeFontSize = Math.max(4, halveStap((uit.measureEdgeFontSize || BASIS_TEKSTHOOGTE) * verhouding));
  }
  // An arrow and the leader of a callout get the same arrowhead.
  const kop = TEKST.has(uit.type) && pijlKop > 0 ? pijlKop : uit.headSize;
  if (kop > 0) uit.headSize = Math.max(2, Math.round(kop * verhouding * 10) / 10);
  return uit;
}
