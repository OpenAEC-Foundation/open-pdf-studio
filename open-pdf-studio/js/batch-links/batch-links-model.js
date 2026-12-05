// Batch links (#1324): find terms (sheet numbers, detail references) in the
// text of many pages at once and turn every hit into a link annotation of the
// app that jumps to the page the term stands for.
//
// Pure: no DOM, no app state. The app glue (batch-links-app.js) reads the text
// with PDF.js and hands the items in; the tests feed made-up items.
//
// Everything here works in PDF user space of the page (unrotated, the space of
// the text matrices and of /Rect), so a search area drawn on one page applies
// to every other page at the same place, whatever /Rotate or /UserUnit the
// pages have. Only the very last step (vakNaarApp) maps a box into app space,
// through the page viewport the caller passes in.

/** The private key a batch link carries, in the model and in the file. */
export const BATCH_SLEUTEL = 'batchLink';

/** Upper bounds, so a huge drawing set cannot lock the app. */
export const MAX_TERMEN = 2000;
export const MAX_LINKS = 5000;
export const MAX_TERM_LENGTE = 80;

// Letters, digits and the underscore count as part of a word: "A-101" does not
// match inside "A-1010" or "XA-101", but does match in "(A-101)" or "A-101.".
const WOORDTEKEN = '[\\p{L}\\p{N}_]';
const escape = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** A term as compared: trimmed, single spaces, NFC, lower case. */
export function termSleutel(term) {
  return String(term ?? '').normalize('NFC').trim().replace(/\s+/g, ' ').toLowerCase();
}

const isGetal = (v) => typeof v === 'number' && Number.isFinite(v);

// ── Text lines with character geometry ────────────────────────────────────

// Unit direction of the run and its "up" direction, in PDF space.
function richting(item) {
  const [a, b, c, d] = item.transform;
  const lu = Math.hypot(a, b) || 1;
  const u = [a / lu, b / lu];
  const lv = Math.hypot(c, d);
  // Mirrored or skewed matrices: the text "up" follows the matrix if it can.
  const v = lv > 0 ? [c / lv, d / lv] : [-u[1], u[0]];
  return { u, v };
}

// The four corners of a character range [s, e] (distances along the run) of
// an item: from a little below the baseline to about the cap height.
function hoeken(item, s, e) {
  const { u, v } = richting(item);
  const h = Math.abs(item.height) || Math.hypot(item.transform[2], item.transform[3]) || 1;
  const x = item.transform[4];
  const y = item.transform[5];
  const onder = -0.2 * h;
  const boven = 0.85 * h;
  const p = (t, n) => [x + u[0] * t + v[0] * n, y + u[1] * t + v[1] * n];
  return [p(s, onder), p(e, onder), p(s, boven), p(e, boven)];
}

function omhullende(punten) {
  const xs = punten.map((p) => p[0]);
  const ys = punten.map((p) => p[1]);
  return { left: Math.min(...xs), bottom: Math.min(...ys), right: Math.max(...xs), top: Math.max(...ys) };
}

/**
 * The text items of a page (PDF.js getTextContent().items) as lines: runs on
 * one baseline that follow each other are joined, with a space where the gap
 * is wide. PDF.js often splits "A-101" into "A-" and "101", or emits one item
 * per glyph; a line puts them back together.
 *
 * @param {Array<{str:string, transform:number[], width:number, height:number, hasEOL?:boolean}>} items
 * @returns {Array<{text:string, tekens:Array<{item:object, s:number, e:number}|null>, grootte:number}>}
 *   `tekens[i]` is the geometry of character i of `text` (null for a joining space)
 */
export function regelsUitItems(items) {
  const regels = [];
  let huidig = null; // { text, tekens, grootte, u, v, eind:[x,y] }
  const sluit = () => {
    if (huidig && huidig.text.trim()) regels.push({ text: huidig.text, tekens: huidig.tekens, grootte: huidig.grootte });
    huidig = null;
  };
  for (const item of items || []) {
    if (!item || typeof item.str !== 'string' || !Array.isArray(item.transform) || item.transform.length < 6
      || !item.transform.every(isGetal)) {
      if (item?.hasEOL) sluit();
      continue;
    }
    if (!item.str) {
      if (item.hasEOL) sluit();
      continue;
    }
    const breedte = isGetal(item.width) && item.width > 0 ? item.width : 0;
    const { u, v } = richting(item);
    const grootte = Math.abs(item.height) || Math.hypot(item.transform[2], item.transform[3]) || 1;
    const start = [item.transform[4], item.transform[5]];
    let samen = false;
    let spatie = false;
    if (huidig && u[0] * huidig.u[0] + u[1] * huidig.u[1] > 0.999) {
      const dx = start[0] - huidig.eind[0];
      const dy = start[1] - huidig.eind[1];
      const langs = dx * huidig.u[0] + dy * huidig.u[1];
      const dwars = dx * huidig.v[0] + dy * huidig.v[1];
      const maat = Math.max(grootte, huidig.grootte);
      if (Math.abs(dwars) < 0.35 * maat && langs > -0.3 * maat && langs < 1.0 * maat) {
        samen = true;
        spatie = langs > 0.25 * maat && !/\s$/.test(huidig.text) && !/^\s/.test(item.str);
      }
    }
    if (!samen) {
      sluit();
      huidig = { text: '', tekens: [], grootte, u, v, eind: start };
    } else if (spatie) {
      huidig.text += ' ';
      huidig.tekens.push(null);
    }
    // Characters share the advance of the run evenly: good enough for the
    // box around a sheet number, without the font metrics.
    const tekens = Array.from(item.str);
    const stap = tekens.length ? breedte / tekens.length : 0;
    tekens.forEach((teken, i) => {
      huidig.text += teken;
      // One code point can be two UTF-16 units: keep the index of every unit.
      for (let k = 0; k < teken.length; k++) huidig.tekens.push({ item, s: stap * i, e: stap * (i + 1) });
    });
    huidig.grootte = Math.max(huidig.grootte, grootte);
    huidig.eind = [start[0] + u[0] * breedte, start[1] + u[1] * breedte];
    if (item.hasEOL) sluit();
  }
  sluit();
  return regels;
}

/** The PDF-space box { left, bottom, right, top } of characters [start, end) of a line, or null. */
export function vakVanBereik(regel, start, end) {
  const punten = [];
  for (let i = start; i < end; i++) {
    const t = regel.tekens[i];
    if (!t || !regel.text[i].trim()) continue;
    punten.push(...hoeken(t.item, t.s, t.e));
  }
  return punten.length ? omhullende(punten) : null;
}

// ── Areas ─────────────────────────────────────────────────────────────────

/** A usable area { left, bottom, right, top } (corners in any order), or null. */
export function normaliseerGebied(g) {
  if (!g) return null;
  const n = [g.left, g.bottom, g.right, g.top];
  if (!n.every(isGetal)) return null;
  const uit = {
    left: Math.min(n[0], n[2]), bottom: Math.min(n[1], n[3]),
    right: Math.max(n[0], n[2]), top: Math.max(n[1], n[3]),
  };
  return uit.right - uit.left >= 1 && uit.top - uit.bottom >= 1 ? uit : null;
}

/** Is the middle of `vak` inside one of `gebieden`? Without areas the whole page counts. */
export function inGebieden(vak, gebieden) {
  const lijst = (gebieden || []).map(normaliseerGebied).filter(Boolean);
  if (!lijst.length) return true;
  const cx = (vak.left + vak.right) / 2;
  const cy = (vak.bottom + vak.top) / 2;
  return lijst.some((g) => cx >= g.left && cx <= g.right && cy >= g.bottom && cy <= g.top);
}

// ── Words, and the sheet number of a page ─────────────────────────────────

/**
 * The words of the lines (split on white space) with their PDF-space box and
 * text size, optionally only those whose middle lies in one of `gebieden`.
 * @returns {Array<{text:string, vak:object, grootte:number}>}
 */
export function woordenUitRegels(regels, gebieden = null) {
  const uit = [];
  for (const regel of regels || []) {
    for (const m of regel.text.matchAll(/\S+/gu)) {
      const vak = vakVanBereik(regel, m.index, m.index + m[0].length);
      if (!vak) continue;
      if (gebieden && !inGebieden(vak, gebieden)) continue;
      uit.push({ text: m[0], vak, grootte: regel.grootte });
    }
  }
  return uit;
}

// Leading and trailing punctuation is not part of a sheet number: "A-101." or
// "(A-101)" become "A-101". Inner hyphens, dots and slashes stay.
const RAND = /^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu;

/**
 * The sheet number among the words of the sheet number area of one page: the
 * largest text that holds a digit (a title block puts the number bigger than
 * its caption "SHEET NO."); without digits the largest word. Null when the
 * area holds no text.
 * @param {Array<{text:string, grootte:number}>} woorden
 * @returns {string|null}
 */
export function kiesBladnummer(woorden) {
  const schoon = (woorden || [])
    .map((w) => ({ ...w, text: String(w.text ?? '').replace(RAND, '') }))
    .filter((w) => w.text && w.text.length <= MAX_TERM_LENGTE);
  if (!schoon.length) return null;
  const metCijfer = schoon.filter((w) => /\p{N}/u.test(w.text));
  const kandidaten = metCijfer.length ? metCijfer : schoon;
  let beste = kandidaten[0];
  for (const w of kandidaten.slice(1)) {
    // Bigger text wins; among equal sizes the first in reading order.
    if (w.grootte > beste.grootte * 1.05) beste = w;
  }
  return beste.text;
}

// ── Terms and destinations ────────────────────────────────────────────────

/**
 * The table of terms and destination pages, cleaned up: empty or too long
 * terms and pages outside the document are dropped; a term that occurs twice
 * keeps its first page and is reported in `dubbel`.
 * @param {Array<{term:string, page:number|string}>} rijen
 * @param {number} aantalPaginas
 * @returns {{termen: Array<{term:string, page:number}>, dubbel: string[], ongeldig: number}}
 */
export function normaliseerTermen(rijen, aantalPaginas) {
  const termen = [];
  const gezien = new Map();
  const dubbel = new Set();
  let ongeldig = 0;
  for (const rij of rijen || []) {
    const term = String(rij?.term ?? '').normalize('NFC').trim().replace(/\s+/g, ' ');
    const page = Number(rij?.page);
    if (!term && (rij?.page === '' || rij?.page == null)) continue; // an empty row
    if (!term || term.length > MAX_TERM_LENGTE || !Number.isInteger(page) || page < 1 || page > aantalPaginas) {
      ongeldig++;
      continue;
    }
    const sleutel = termSleutel(term);
    if (gezien.has(sleutel)) {
      if (gezien.get(sleutel) !== page) dubbel.add(term);
      continue;
    }
    gezien.set(sleutel, page);
    termen.push({ term, page });
    if (termen.length >= MAX_TERMEN) break;
  }
  return { termen, dubbel: [...dubbel], ongeldig };
}

/**
 * Destinations from detected sheet numbers: every page with a number becomes
 * "number -> this page". A number found on two pages is ambiguous: it keeps
 * the first page and is listed in `dubbel`, so the user can fix the table.
 * @param {Array<{page:number, term:string|null}>} gevonden
 */
export function bestemmingenUitBladnummers(gevonden) {
  const rijen = [];
  const eerste = new Map();
  const dubbel = new Set();
  for (const { page, term } of gevonden || []) {
    if (!term) continue;
    const sleutel = termSleutel(term);
    if (eerste.has(sleutel)) {
      dubbel.add(term);
      continue;
    }
    eerste.set(sleutel, page);
    rijen.push({ term, page });
  }
  return { rijen, dubbel: [...dubbel] };
}

/**
 * Pages to search: '' or 'all' is every page; otherwise "1-3, 5". Null for
 * an invalid range.
 */
export function paginasUitBereik(tekst, aantalPaginas) {
  const s = String(tekst ?? '').trim();
  if (!Number.isInteger(aantalPaginas) || aantalPaginas < 1) return null;
  if (!s || /^all$/i.test(s)) return Array.from({ length: aantalPaginas }, (_, i) => i + 1);
  const uit = new Set();
  for (const deel of s.split(/[,;]/)) {
    const d = deel.trim();
    if (!d) continue;
    const bereik = /^(\d+)\s*-\s*(\d+)$/.exec(d);
    if (bereik) {
      const a = Number(bereik[1]);
      const b = Number(bereik[2]);
      const lo = Math.max(1, Math.min(a, b));
      const hi = Math.min(aantalPaginas, Math.max(a, b));
      if (lo > hi) return null;
      for (let i = lo; i <= hi; i++) uit.add(i);
    } else if (/^\d+$/.test(d)) {
      const n = Number(d);
      if (n < 1 || n > aantalPaginas) return null;
      uit.add(n);
    } else {
      return null;
    }
  }
  return uit.size ? [...uit].sort((a, b) => a - b) : null;
}

// ── Matching ──────────────────────────────────────────────────────────────

/** One regular expression for all terms: whole words, case-insensitive, longest first. */
export function termenPatroon(termen) {
  const delen = [...new Set((termen || []).map((t) => termSleutel(t.term)).filter(Boolean))]
    .sort((a, b) => b.length - a.length)
    .map((t) => escape(t).replace(/ /g, '\\s+'));
  if (!delen.length) return null;
  return new RegExp(`(?<!${WOORDTEKEN})(?:${delen.join('|')})(?!${WOORDTEKEN})`, 'giu');
}

/**
 * The hits of the terms on one page.
 * @param {Array} regels  regelsUitItems of the page
 * @param {Array<{term:string, page:number}>} termen  normaliseerTermen().termen
 * @param {{ page:number, gebieden?:Array, zelfOverslaan?:boolean }} opties
 * @returns {{ treffers: Array<{page:number, term:string, target:number, vak:object}>, zelf:number }}
 *   `vak` in PDF space; `zelf` counts hits skipped because they point at their own page
 */
export function zoekOpPagina(regels, termen, { page, gebieden = null, zelfOverslaan = true, patroon = null } = {}) {
  const re = patroon || termenPatroon(termen);
  const treffers = [];
  let zelf = 0;
  if (!re) return { treffers, zelf };
  const doel = new Map((termen || []).map((t) => [termSleutel(t.term), t]));
  for (const regel of regels || []) {
    re.lastIndex = 0;
    for (const m of regel.text.matchAll(re)) {
      const t = doel.get(termSleutel(m[0]));
      if (!t) continue;
      const vak = vakVanBereik(regel, m.index, m.index + m[0].length);
      if (!vak || !inGebieden(vak, gebieden)) continue;
      if (t.page === page && zelfOverslaan) {
        zelf++;
        continue;
      }
      treffers.push({ page, term: t.term, target: t.page, vak });
    }
  }
  return { treffers, zelf };
}

// ── Into the app ──────────────────────────────────────────────────────────

/**
 * A PDF-space box as an app-space box { x, y, width, height }, through the
 * page viewport's convertToViewportPoint (rotation and /UserUnit included by
 * the caller's viewport). A little margin keeps the click target comfortable.
 */
export function vakNaarApp(vak, naarApp, marge = 0.5) {
  const hoek = [
    naarApp(vak.left, vak.bottom), naarApp(vak.right, vak.bottom),
    naarApp(vak.left, vak.top), naarApp(vak.right, vak.top),
  ];
  if (!hoek.every((p) => Array.isArray(p) && isGetal(p[0]) && isGetal(p[1]))) return null;
  const o = omhullende(hoek);
  return {
    x: o.left - marge, y: o.bottom - marge,
    width: o.right - o.left + 2 * marge, height: o.top - o.bottom + 2 * marge,
  };
}

/** Do two app-space boxes overlap for more than half of the smaller one? */
export function overlaptVeel(a, b) {
  const w = Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x);
  const h = Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y);
  if (w <= 0 || h <= 0) return false;
  const klein = Math.min(a.width * a.height, b.width * b.height);
  return klein > 0 && w * h > 0.5 * klein;
}

/** Is this annotation a link made by a batch run? */
export function isBatchLink(ann) {
  return !!ann && ann.type === 'link' && typeof ann[BATCH_SLEUTEL] === 'string' && !!ann[BATCH_SLEUTEL];
}
