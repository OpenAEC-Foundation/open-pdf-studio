// The stored appearance (/AP /N) of an annotation as a list of drawing
// instructions, so the app can show exactly what the file holds (#1636).
//
// The list is vector: paths, tiling patterns, text and transparency groups,
// each with its colours, line style and matrix. It stays sharp at every zoom
// and costs a few hundred bytes per annotation; a bitmap per annotation would
// blur and fill the memory of a drawing with thousands of markups.
// rendering/opgeslagen-uiterlijk.js draws it and decides when it applies.
//
// Whatever this reader does not know (an image, a shading, a soft mask, a
// font whose characters cannot be named) makes the whole list null: the app
// then draws the annotation from its settings, as it does without /AP. Half
// an appearance is worse than none.
//
// Coordinates are those of the PDF page. No DOM, no app state.

import { PDFName, PDFArray, PDFDict, PDFNumber, PDFRawStream, PDFStream, StandardFontEmbedder, StandardFonts, decodePDFRawStream } from 'pdf-lib';
import {
  tokenizeContentStream, matMul, buildSimpleEncodingMap, parseToUnicodeCMap, parseWArray, fontVariantFromBaseName,
} from '../../text/content-stream-text.js';
import { META_VELDEN } from '../saver/bron-velden.js';

const N = (n) => PDFName.of(n);
const EENHEID = [1, 0, 0, 1, 0, 0];
// Limits: an appearance above them is drawn from the settings.
const MAX_BYTES = 2_000_000;
const MAX_ITEMS = 20_000;
export const MAX_TEGELS = 20_000;
const MAX_KNIP_TEGELS = 400;
const MAX_DIEPTE = 8;

/** The kinds of annotation this applies to; the others have a drawing of their own (attachments, stamps, carets). */
const SOORTEN = new Set(['/FreeText', '/Line', '/Square', '/Circle', '/Polygon', '/PolyLine', '/Ink',
  '/Highlight', '/Underline', '/StrikeOut', '/Squiggly', '/Text']);
// Keys of the app that say nothing about the drawing: a markup of another
// program may carry them after the user gave it a location or a category.
const NIET_TEKENENDE_SLEUTELS = new Set([...META_VELDEN.values()].flat().filter((k) => k.startsWith('OPS_')));

class NietOndersteund extends Error {}
const stop = (reden) => { throw new NietOndersteund(reden); };

// ── reading objects ─────────────────────────────────────────────────────────

function opzoeker(context) {
  const zoek = (v) => (v === undefined ? undefined : context.lookup(v) ?? undefined);
  const getal = (v) => { const w = zoek(v); return w instanceof PDFNumber ? w.asNumber() : null; };
  const getallen = (v) => {
    const w = zoek(v);
    if (!(w instanceof PDFArray)) return null;
    const uit = w.asArray().map(getal);
    return uit.every((x) => x !== null) ? uit : null;
  };
  const dict = (v) => { const w = zoek(v); return w instanceof PDFDict ? w : w instanceof PDFStream ? w.dict : null; };
  const naam = (v) => { const w = zoek(v); return w instanceof PDFName ? w.decodeText() : null; };
  return { zoek, getal, getallen, dict, naam };
}

function inhoudVan(stream) {
  if (!(stream instanceof PDFRawStream)) return stop('stream');
  if (stream.contents.length > MAX_BYTES) stop('size');
  const bytes = decodePDFRawStream(stream).decode();
  if (bytes.length > MAX_BYTES) stop('size');
  let uit = '';
  for (let i = 0; i < bytes.length; i += 8192) uit += String.fromCharCode.apply(null, bytes.subarray(i, i + 8192));
  return uit;
}

// ── geometry ────────────────────────────────────────────────────────────────

const punt = (m, x, y) => [x * m[0] + y * m[2] + m[4], x * m[1] + y * m[3] + m[5]];
const schaalVan = (m) => Math.sqrt(Math.abs(m[0] * m[3] - m[1] * m[2]));
const isRecht = (m) => (Math.abs(m[1]) < 1e-9 && Math.abs(m[2]) < 1e-9) || (Math.abs(m[0]) < 1e-9 && Math.abs(m[3]) < 1e-9);
const leegVak = () => [Infinity, Infinity, -Infinity, -Infinity];
function neemOp(vak, [x, y]) {
  if (x < vak[0]) vak[0] = x;
  if (y < vak[1]) vak[1] = y;
  if (x > vak[2]) vak[2] = x;
  if (y > vak[3]) vak[3] = y;
}
function vakDoor(m, [x0, y0, x1, y1]) {
  const uit = leegVak();
  for (const p of [[x0, y0], [x1, y0], [x1, y1], [x0, y1]]) neemOp(uit, punt(m, p[0], p[1]));
  return uit;
}
function omgekeerd(m) {
  const det = m[0] * m[3] - m[1] * m[2];
  if (!(Math.abs(det) > 1e-12)) return null;
  return [m[3] / det, -m[1] / det, -m[2] / det, m[0] / det,
    (m[2] * m[5] - m[3] * m[4]) / det, (m[1] * m[4] - m[0] * m[5]) / det];
}
const kort = (v) => String(Number(v.toPrecision(8)));
const rechthoekPad = ([x0, y0, x1, y1]) => `M${kort(x0)} ${kort(y0)}L${kort(x1)} ${kort(y0)}L${kort(x1)} ${kort(y1)}L${kort(x0)} ${kort(y1)}Z`;

// ── colours ─────────────────────────────────────────────────────────────────

const hex = (v) => Math.round(Math.max(0, Math.min(1, v)) * 255).toString(16).padStart(2, '0');
function kleurVan(waarden) {
  if (waarden.length === 1) return `#${hex(waarden[0]).repeat(3)}`;
  if (waarden.length === 3) return `#${waarden.map(hex).join('')}`;
  if (waarden.length === 4) {
    const [c, m, y, k] = waarden;
    return `#${[c, m, y].map((v) => hex(1 - Math.min(1, v + k))).join('')}`;
  }
  return stop('colour');
}

/** The number of components of a colour space, or 'patroon' with the space under it. */
function kleurruimte(o, bronnen, naam) {
  const vast = { DeviceGray: 1, G: 1, CalGray: 1, DeviceRGB: 3, RGB: 3, CalRGB: 3, DeviceCMYK: 4, CMYK: 4 };
  if (vast[naam]) return { n: vast[naam] };
  if (naam === 'Pattern') return { patroon: true, n: 0 };
  const w = o.zoek(o.dict(bronnen?.get(N('ColorSpace')))?.get(N(naam)));
  if (w instanceof PDFName) return kleurruimte(o, null, w.decodeText());
  if (!(w instanceof PDFArray)) return stop('colour space');
  const soort = o.naam(w.get(0));
  if (vast[soort]) return { n: vast[soort] };
  if (soort === 'ICCBased') {
    const n = o.getal(o.dict(w.get(1))?.get(N('N')));
    return [1, 3, 4].includes(n) ? { n } : stop('ICC');
  }
  if (soort === 'Pattern') {
    const onder = w.size() > 1 ? o.zoek(w.get(1)) : null;
    if (onder instanceof PDFName) return { patroon: true, n: kleurruimte(o, null, onder.decodeText()).n };
    const icc = onder instanceof PDFArray && o.naam(onder.get(0)) === 'ICCBased' ? o.getal(o.dict(onder.get(1))?.get(N('N'))) : null;
    return { patroon: true, n: icc || (onder instanceof PDFArray ? vast[o.naam(onder.get(0))] || stop('pattern space') : 0) };
  }
  return stop('colour space');
}

// ── fonts ───────────────────────────────────────────────────────────────────

const STANDAARD = {
  helvetica: ['Helvetica', 'HelveticaBold', 'HelveticaOblique', 'HelveticaBoldOblique'],
  timesroman: ['TimesRoman', 'TimesRomanBold', 'TimesRomanItalic', 'TimesRomanBoldItalic'],
  courier: ['Courier', 'CourierBold', 'CourierOblique', 'CourierBoldOblique'],
};
const ALS_STANDAARD = { helvetica: 'helvetica', arial: 'helvetica', times: 'timesroman', timesnew: 'timesroman', timesnewroman: 'timesroman', courier: 'courier', couriernew: 'courier' };
const CSS_FAMILIE = {
  helvetica: 'Arial, "Liberation Sans", Helvetica, sans-serif',
  timesroman: '"Times New Roman", "Liberation Serif", Times, serif',
  courier: '"Courier New", "Liberation Mono", Courier, monospace',
};

// The dingbats of the standard font: their codes follow the Unicode block,
// except the characters Unicode already had elsewhere.
function dingbats() {
  const m = new Map();
  for (let c = 0x21; c <= 0x7e; c++) m.set(c, String.fromCharCode(0x26e0 + c));
  for (const [c, u] of [[0x25, 0x260e], [0x2a, 0x261b], [0x2b, 0x261e], [0x48, 0x2605], [0x6c, 0x25cf],
    [0x6e, 0x25a0], [0x73, 0x25b2], [0x74, 0x25bc], [0x75, 0x25c6], [0x77, 0x25d7]]) m.set(c, String.fromCharCode(u));
  m.set(0x20, ' ');
  return m;
}

function leesFont(o, fd) {
  const soort = o.naam(fd.get(N('Subtype')));
  if (soort === 'Type3' || !soort) return stop('font');
  const basis = o.naam(fd.get(N('BaseFont'))) || 'Helvetica';
  const { family, bold, italic } = fontVariantFromBaseName(basis);
  const std = ALS_STANDAARD[family] || null;
  const tuRuw = o.zoek(fd.get(N('ToUnicode')));
  const tu = tuRuw instanceof PDFRawStream ? parseToUnicodeCMap(inhoudVan(tuRuw)).map : null;
  const nakomeling = soort === 'Type0' ? o.dict(o.zoek(fd.get(N('DescendantFonts')))?.get?.(0)) : null;
  const beschrijving = o.dict((nakomeling || fd).get(N('FontDescriptor')));
  const vlaggen = o.getal(beschrijving?.get(N('Flags'))) || 0;
  const eigen = basis.replace(/^[A-Z]{6}\+/, '').split(/[-,]/)[0].replace(/["\\]/g, '');
  const familie = family === 'zapfdingbats' ? '"Segoe UI Symbol", "Noto Sans Symbols 2", "Noto Sans Symbols", "Apple Symbols", sans-serif'
    : std ? CSS_FAMILIE[std]
      : `"${eigen}", "${eigen.replace(/([a-z])([A-Z])/g, '$1 $2')}", ${CSS_FAMILIE[vlaggen & 1 ? 'courier' : vlaggen & 2 ? 'timesroman' : 'helvetica']}`;
  const ingebed = ['FontFile', 'FontFile2', 'FontFile3'].some((k) => beschrijving?.get(N(k)) !== undefined);
  const uit = { bytes: 1, familie, ingebed: ingebed && !std, vet: bold, cursief: italic };

  if (soort === 'Type0') {
    if (!tu || !nakomeling || !/^Identity-H$/.test(o.naam(fd.get(N('Encoding'))) || '')) return stop('font encoding');
    const geneste = (v) => { const w = o.zoek(v); return w instanceof PDFArray ? w.asArray().map(geneste) : w instanceof PDFNumber ? w.asNumber() : null; };
    const w = parseWArray(geneste(nakomeling.get(N('W'))) || []);
    const dw = o.getal(nakomeling.get(N('DW'))) ?? 1000;
    return { ...uit, bytes: 2, teken: (c) => tu.get(c), breedte: (c) => (w.get(c) ?? dw) / 1000 };
  }

  if (family === 'symbol') return stop('symbol font');
  const cod = o.zoek(fd.get(N('Encoding')));
  const basisNaam = cod instanceof PDFName ? cod.decodeText() : o.naam(o.dict(fd.get(N('Encoding')))?.get(N('BaseEncoding')));
  const verschillen = o.zoek(o.dict(fd.get(N('Encoding')))?.get?.(N('Differences')));
  // An embedded font without any encoding uses its own: unreadable here.
  if (ingebed && !tu && !cod) return stop('font encoding');
  const lijst = verschillen instanceof PDFArray
    ? verschillen.asArray().map((v) => { const w = o.zoek(v); return w instanceof PDFNumber ? w.asNumber() : w instanceof PDFName ? w.decodeText() : null; }) : null;
  const map = family === 'zapfdingbats' ? dingbats() : buildSimpleEncodingMap(basisNaam || '', lijst).map;
  if (basisNaam && basisNaam !== 'WinAnsiEncoding' && !tu) for (const c of [...map.keys()]) if (c > 126) map.delete(c);
  const breedtes = o.zoek(fd.get(N('Widths')));
  const eerste = o.getal(fd.get(N('FirstChar'))) || 0;
  const ontbreekt = o.getal(beschrijving?.get(N('MissingWidth')));
  let maat = null;
  const standaard = (c) => {
    if (!std) return 0.5;
    if (!maat) maat = StandardFontEmbedder.for(StandardFonts[STANDAARD[std][(bold ? 1 : 0) + (italic ? 2 : 0)]]);
    try { return maat.widthOfTextAtSize(map.get(c) ?? ' ', 1); } catch { return 0.5; }
  };
  return {
    ...uit,
    teken: (c) => tu?.get(c) ?? map.get(c),
    breedte: (c) => {
      const w = breedtes instanceof PDFArray && c >= eerste && c - eerste < breedtes.size() ? o.getal(breedtes.get(c - eerste)) : null;
      return w !== null ? w / 1000 : ontbreekt !== null && breedtes ? ontbreekt / 1000 : standaard(c);
    },
  };
}

// Right-to-left text is stored as drawn; a canvas would reorder it.
const RTL = /[\u0590-\u08ff\ufb1d-\ufdff\ufe70-\ufeff]/;

// ── interpreter ─────────────────────────────────────────────────────────────

const beginStaat = (m) => ({
  m, vul: '#000000', lijn: '#000000', vulRuimte: { n: 1 }, lijnRuimte: { n: 1 }, vulPatroon: null, lijnPatroon: null,
  w: 1, cap: 'butt', join: 'miter', miter: 10, dash: null, off: 0, va: 1, la: 1, knip: [],
  font: null, maat: 0, tl: 0, tc: 0, tw: 0, tz: 1, tr: 0, ts: 0,
});
const CAPS = ['butt', 'round', 'square'];
const JOINS = ['miter', 'round', 'bevel'];

/** The clips an item really needs: a straight rectangle around it cuts nothing off. */
function nodigeKnippen(knip, vak) {
  const e = 0.05;
  const over = knip.filter((k) => !(k.recht && vak[0] >= k.vak[0] - e && vak[1] >= k.vak[1] - e && vak[2] <= k.vak[2] + e && vak[3] <= k.vak[3] + e));
  return over.length ? over.map(({ m, d, e: eo }) => ({ m, d, ...(eo ? { e: true } : {}) })) : null;
}

function voerUit(w, inhoud, bronnen, begin, basis, diepte) {
  const { o } = w;
  if (diepte > MAX_DIEPTE) stop('depth');
  const items = [];
  let s = begin;
  const stapel = [];
  let d = '';
  let vak = leegVak();
  let rechthoeken = 0;
  let delen = 0;
  let hier = [0, 0];
  let start = [0, 0];
  let knipRegel = null;
  let tm = EENHEID;
  let lm = EENHEID;
  const fonts = new Map();

  const voeg = (item, itemVak, rand = 0) => {
    if (++w.aantal > MAX_ITEMS) stop('items');
    const v = [itemVak[0] - rand, itemVak[1] - rand, itemVak[2] + rand, itemVak[3] + rand];
    // Wholly outside a clip: not visible.
    if (s.knip.some((k) => v[2] <= k.vak[0] || v[3] <= k.vak[1] || v[0] >= k.vak[2] || v[1] >= k.vak[3])) return;
    const knip = nodigeKnippen(s.knip, v);
    if (knip) item.knip = knip;
    item.vak = v;
    items.push(item);
  };
  const naar = (x, y) => { const p = punt(s.m, x, y); neemOp(vak, p); hier = [x, y]; return `${kort(x)} ${kort(y)}`; };
  const wisPad = () => { d = ''; vak = leegVak(); rechthoeken = 0; delen = 0; };
  const lijnStijl = () => ({
    l: s.lijn, la: s.la, w: s.w, cap: s.cap, join: s.join, miter: s.miter, ...(s.dash ? { dash: s.dash, off: s.off } : {}),
  });

  const verf = (vul, eo, lijn) => {
    if (d) {
      const eigenVul = vul && !s.vulPatroon;
      if (vul && s.vulPatroon) voegPatroon(eo);
      if (lijn && s.lijnPatroon) stop('stroke pattern');
      if (eigenVul || lijn) {
        voeg({ s: 'p', m: s.m, d, ...(eigenVul ? { v: s.vul, va: s.va, ...(eo ? { e: true } : {}) } : {}), ...(lijn ? lijnStijl() : {}) },
          vak, lijn ? (s.w * schaalVan(s.m)) / 2 : 0);
      }
    }
    eindePad();
  };
  const eindePad = () => {
    if (knipRegel && d) {
      s = { ...s, knip: [...s.knip, { m: s.m, d, e: knipRegel === 'eo', vak, recht: rechthoeken === 1 && delen === 1 && isRecht(s.m) }] };
    }
    knipRegel = null;
    wisPad();
  };

  const voegPatroon = (eo) => {
    const p = s.vulPatroon;
    const pm = matMul(p.matrix, basis);
    const terug = omgekeerd(pm);
    if (!terug) return;
    let deel = vak;
    for (const k of s.knip) if (k.recht) deel = [Math.max(deel[0], k.vak[0]), Math.max(deel[1], k.vak[1]), Math.min(deel[2], k.vak[2]), Math.min(deel[3], k.vak[3])];
    if (!(deel[2] > deel[0] && deel[3] > deel[1])) return;
    const g = vakDoor(terug, deel);
    const xs = Math.abs(p.xs);
    const ys = Math.abs(p.ys);
    const i0 = Math.floor((g[0] - p.bbox[2]) / xs);
    const i1 = Math.ceil((g[2] - p.bbox[0]) / xs);
    const j0 = Math.floor((g[1] - p.bbox[3]) / ys);
    const j1 = Math.ceil((g[3] - p.bbox[1]) / ys);
    const tegels = (i1 - i0 + 1) * (j1 - j0 + 1);
    if (!(tegels <= MAX_TEGELS)) stop('tiles');
    // The cell: its own colours, or the colour given with the pattern.
    const cel = voerUit(w, p.inhoud, p.bronnen, { ...beginStaat(EENHEID), ...(p.kleur ? { vul: p.kleur, lijn: p.kleur, vast: true } : {}) }, EENHEID, diepte + 1);
    if (!cel.length) return;
    // Only a cell with something well outside its box needs that box as a clip.
    const marge = Math.max(p.bbox[2] - p.bbox[0], p.bbox[3] - p.bbox[1]) * 0.05;
    const buiten = cel.some((c) => { const r = c.w ? c.w / 2 : 0; return c.vak[0] + r < p.bbox[0] - marge || c.vak[1] + r < p.bbox[1] - marge || c.vak[2] - r > p.bbox[2] + marge || c.vak[3] - r > p.bbox[3] + marge; });
    if (buiten && tegels > MAX_KNIP_TEGELS) stop('clipped tiles');
    voeg({ s: 't', m: s.m, d, ...(eo ? { e: true } : {}), pm, xs, ys, van: [i0, j0], tot: [i1, j1], items: cel, a: s.va, ...(buiten ? { cel: rechthoekPad(p.bbox) } : {}) }, vak);
  };

  const zetKleur = (operanden, lijn) => {
    if (s.vast) return; // an uncoloured cell ignores colour operators
    const ruimte = lijn ? s.lijnRuimte : s.vulRuimte;
    const waarden = operanden.filter((t) => t.t === 'num').map((t) => t.v);
    const naam = operanden.find((t) => t.t === 'name')?.v;
    if (ruimte.patroon) {
      const patroon = leesPatroon(naam, waarden, ruimte);
      s = { ...s, [lijn ? 'lijnPatroon' : 'vulPatroon']: patroon };
      return;
    }
    if (naam || waarden.length !== ruimte.n) stop('colour');
    s = { ...s, [lijn ? 'lijn' : 'vul']: kleurVan(waarden), [lijn ? 'lijnPatroon' : 'vulPatroon']: null };
  };
  const leesPatroon = (naam, waarden, ruimte) => {
    const stream = o.zoek(o.dict(bronnen?.get(N('Pattern')))?.get(N(naam || '')));
    if (!(stream instanceof PDFRawStream) || o.getal(stream.dict.get(N('PatternType'))) !== 1) return stop('pattern');
    const bbox = o.getallen(stream.dict.get(N('BBox')));
    const xs = o.getal(stream.dict.get(N('XStep')));
    const ys = o.getal(stream.dict.get(N('YStep')));
    if (!bbox || bbox.length !== 4 || !xs || !ys) return stop('pattern');
    const kleurloos = o.getal(stream.dict.get(N('PaintType'))) === 2;
    if (kleurloos && waarden.length !== ruimte.n) stop('pattern colour');
    return {
      inhoud: inhoudVan(stream), bronnen: o.dict(stream.dict.get(N('Resources'))) || bronnen,
      matrix: o.getallen(stream.dict.get(N('Matrix'))) || EENHEID,
      bbox: [Math.min(bbox[0], bbox[2]), Math.min(bbox[1], bbox[3]), Math.max(bbox[0], bbox[2]), Math.max(bbox[1], bbox[3])],
      xs, ys, kleur: kleurloos ? kleurVan(waarden) : null,
    };
  };

  const zetGs = (naam) => {
    const gs = o.dict(o.dict(bronnen?.get(N('ExtGState')))?.get(N(naam)));
    if (!gs) return;
    const n = { ...s };
    const masker = o.zoek(gs.get(N('SMask')));
    if (masker !== undefined && !(masker instanceof PDFName)) stop('soft mask');
    if (gs.get(N('Font')) !== undefined) stop('font in graphics state');
    const lees = (k, doe) => { const v = o.getal(gs.get(N(k))); if (v !== null) doe(v); };
    lees('ca', (v) => { n.va = Math.max(0, Math.min(1, v)); });
    lees('CA', (v) => { n.la = Math.max(0, Math.min(1, v)); });
    lees('LW', (v) => { n.w = v; });
    lees('LC', (v) => { n.cap = CAPS[v] || 'butt'; });
    lees('LJ', (v) => { n.join = JOINS[v] || 'miter'; });
    lees('ML', (v) => { n.miter = v; });
    const streep = o.zoek(gs.get(N('D')));
    if (streep instanceof PDFArray) { n.dash = streepVan(o.getallen(streep.get(0)) || []); n.off = o.getal(streep.get(1)) || 0; }
    s = n;
  };
  const streepVan = (rij) => (rij.length && rij.some((v) => v > 0) && rij.every((v) => v >= 0) ? rij : null);

  const doe = (naam) => {
    const x = o.zoek(o.dict(bronnen?.get(N('XObject')))?.get(N(naam)));
    if (!x) return;
    if (!(x instanceof PDFRawStream) || o.naam(x.dict.get(N('Subtype'))) !== 'Form') stop('image');
    const groep = o.naam(o.dict(x.dict.get(N('Group')))?.get(N('S'))) === 'Transparency' && (s.va < 1 || s.la < 1);
    const binnen = groep ? { ...s, va: 1, la: 1 } : s;
    const lijst = formulier(w, x, bronnen, binnen, diepte + 1);
    if (!groep || lijst.length < 2) {
      for (const it of lijst) {
        if (groep) { if (it.va !== undefined) it.va *= s.va; if (it.la !== undefined) it.la *= s.va; if (it.a !== undefined) it.a *= s.va; }
        items.push(it);
      }
      return;
    }
    const gv = leegVak();
    for (const it of lijst) { neemOp(gv, it.vak); neemOp(gv, [it.vak[2], it.vak[3]]); }
    items.push({ s: 'g', items: lijst, a: s.va, vak: gv });
  };

  const toon = (bytes) => {
    const f = s.font;
    if (!f) return stop('no font');
    if (s.tr >= 4) return stop('text as clip');
    const los = s.tc !== 0 || (s.tw !== 0 && f.bytes === 1);
    let tekst = '';
    let breed = 0;
    let vanaf = tm;
    const schuif = (dx) => { tm = matMul([1, 0, 0, 1, dx, 0], tm); };
    const schrijf = () => {
      if (tekst.trim() && s.tr !== 3) {
        if (RTL.test(tekst)) stop('right-to-left text');
        const m = matMul([s.maat * s.tz, 0, 0, s.maat, 0, s.ts], matMul(vanaf, s.m));
        const lijn = s.tr === 1 || s.tr === 2;
        const vul = s.tr === 0 || s.tr === 2;
        if ((vul && s.vulPatroon) || (lijn && s.lijnPatroon)) stop('text pattern');
        voeg({
          s: 'x', m, t: tekst, b: breed, f: f.familie, ...(f.ingebed ? { ingebed: true } : {}), ...(f.vet ? { vet: true } : {}), ...(f.cursief ? { cursief: true } : {}),
          ...(vul ? { v: s.vul, va: s.va } : {}),
          ...(lijn ? { ...lijnStijl(), w: s.maat ? s.w / Math.abs(s.maat) : 0 } : {}),
        }, vakDoor(m, [0, -0.25, breed, 0.95]));
      }
      tekst = '';
      breed = 0;
    };
    for (let i = 0; i + f.bytes <= bytes.length; i += f.bytes) {
      const code = f.bytes === 2 ? (bytes[i] << 8) | bytes[i + 1] : bytes[i];
      const t = f.teken(code);
      if (t === undefined && !(f.bytes === 1 && code < 32)) stop('unknown character');
      const b = t === undefined ? 0 : f.breedte(code);
      if (!tekst) vanaf = tm;
      tekst += t ?? '';
      breed += b;
      schuif((b * s.maat + s.tc + (code === 32 && f.bytes === 1 ? s.tw : 0)) * s.tz);
      if (los) schrijf();
    }
    schrijf();
  };
  const nieuweRegel = (tx, ty) => { lm = matMul([1, 0, 0, 1, tx, ty], lm); tm = lm; };

  let operanden = [];
  for (const tok of tokenizeContentStream(inhoud)) {
    if (tok.t !== 'op') { operanden.push(tok); continue; }
    const g = [];
    for (const t of operanden) if (t.t === 'num') g.push(t.v);
    const naam = () => operanden.find((t) => t.t === 'name')?.v || '';
    switch (tok.v) {
      case 'q': stapel.push(s); break;
      case 'Q': if (stapel.length) s = stapel.pop(); break;
      case 'cm': if (g.length >= 6) s = { ...s, m: matMul(g.slice(-6), s.m) }; break;
      case 'w': s = { ...s, w: Math.abs(g[0] ?? 1) }; break;
      case 'J': s = { ...s, cap: CAPS[g[0]] || 'butt' }; break;
      case 'j': s = { ...s, join: JOINS[g[0]] || 'miter' }; break;
      case 'M': s = { ...s, miter: g[0] ?? 10 }; break;
      case 'd': s = { ...s, dash: streepVan(g.slice(0, -1)), off: g[g.length - 1] || 0 }; break;
      case 'gs': zetGs(naam()); break;
      case 'm': if (g.length >= 2) { d += `M${naar(g[0], g[1])}`; start = hier; delen++; } break;
      case 'l': if (g.length >= 2) d += `${d ? 'L' : 'M'}${naar(g[0], g[1])}`; break;
      case 'c': if (g.length >= 6) d += `C${naar(g[0], g[1])} ${naar(g[2], g[3])} ${naar(g[4], g[5])}`; break;
      case 'v': if (g.length >= 4) d += `C${kort(hier[0])} ${kort(hier[1])} ${naar(g[0], g[1])} ${naar(g[2], g[3])}`; break;
      case 'y': if (g.length >= 4) d += `C${naar(g[0], g[1])} ${naar(g[2], g[3])} ${kort(g[2])} ${kort(g[3])}`; break;
      case 'h': if (d) { d += 'Z'; hier = start; } break;
      case 're':
        if (g.length >= 4) {
          d += `M${naar(g[0], g[1])}L${naar(g[0] + g[2], g[1])}L${naar(g[0] + g[2], g[1] + g[3])}L${naar(g[0], g[1] + g[3])}Z`;
          hier = [g[0], g[1]]; start = hier; rechthoeken++; delen++;
        }
        break;
      case 'W': knipRegel = 'nz'; break;
      case 'W*': knipRegel = 'eo'; break;
      case 'n': eindePad(); break;
      case 'S': verf(false, false, true); break;
      case 's': if (d) d += 'Z'; verf(false, false, true); break;
      case 'f': case 'F': verf(true, false, false); break;
      case 'f*': verf(true, true, false); break;
      case 'B': verf(true, false, true); break;
      case 'B*': verf(true, true, true); break;
      case 'b': if (d) d += 'Z'; verf(true, false, true); break;
      case 'b*': if (d) d += 'Z'; verf(true, true, true); break;
      case 'g': case 'rg': case 'k':
        s = { ...s, vulRuimte: { n: g.length } }; zetKleur(operanden, false); break;
      case 'G': case 'RG': case 'K':
        s = { ...s, lijnRuimte: { n: g.length } }; zetKleur(operanden, true); break;
      case 'cs': s = { ...s, vulRuimte: kleurruimte(o, bronnen, naam()), ...(s.vast ? {} : { vul: '#000000' }), vulPatroon: null }; break;
      case 'CS': s = { ...s, lijnRuimte: kleurruimte(o, bronnen, naam()), ...(s.vast ? {} : { lijn: '#000000' }), lijnPatroon: null }; break;
      case 'sc': case 'scn': zetKleur(operanden, false); break;
      case 'SC': case 'SCN': zetKleur(operanden, true); break;
      case 'Do': doe(naam()); break;
      case 'BT': tm = EENHEID; lm = EENHEID; break;
      case 'Tf': {
        const n = naam();
        if (!fonts.has(n)) {
          const fd = o.dict(o.dict(bronnen?.get(N('Font')))?.get(N(n)));
          fonts.set(n, fd ? leesFont(o, fd) : stop('font missing'));
        }
        s = { ...s, font: fonts.get(n), maat: g[g.length - 1] || 0 };
        break;
      }
      case 'Td': if (g.length >= 2) nieuweRegel(g[0], g[1]); break;
      case 'TD': if (g.length >= 2) { s = { ...s, tl: -g[1] }; nieuweRegel(g[0], g[1]); } break;
      case 'Tm': if (g.length >= 6) { lm = g.slice(-6); tm = lm; } break;
      case 'T*': nieuweRegel(0, -s.tl); break;
      case 'TL': s = { ...s, tl: g[0] || 0 }; break;
      case 'Tc': s = { ...s, tc: g[0] || 0 }; break;
      case 'Tw': s = { ...s, tw: g[0] || 0 }; break;
      case 'Tz': s = { ...s, tz: (g[0] ?? 100) / 100 }; break;
      case 'Tr': s = { ...s, tr: g[0] || 0 }; break;
      case 'Ts': s = { ...s, ts: g[0] || 0 }; break;
      case 'Tj': for (const t of operanden) if (t.t === 'str') toon(t.v); break;
      case "'": nieuweRegel(0, -s.tl); for (const t of operanden) if (t.t === 'str') toon(t.v); break;
      case '"': s = { ...s, tw: g[0] || 0, tc: g[1] || 0 }; nieuweRegel(0, -s.tl); for (const t of operanden) if (t.t === 'str') toon(t.v); break;
      case 'TJ':
        for (const t of operanden) {
          if (t.t === 'str') toon(t.v);
          else if (t.t === 'num') tm = matMul([1, 0, 0, 1, (-t.v / 1000) * s.maat * s.tz, 0], tm);
        }
        break;
      case 'sh': case 'BI..EI': stop('image'); break;
      default: break; // ET, marked content, rendering intent, flatness
    }
    operanden = [];
  }
  return items;
}

function formulier(w, stream, ouderBronnen, staat, diepte) {
  const { o } = w;
  const m = matMul(o.getallen(stream.dict.get(N('Matrix'))) || EENHEID, staat.m);
  const bbox = o.getallen(stream.dict.get(N('BBox')));
  const bronnen = o.dict(stream.dict.get(N('Resources'))) || ouderBronnen;
  const knip = bbox?.length === 4 ? [...staat.knip, { m, d: rechthoekPad(bbox), vak: vakDoor(m, bbox), recht: isRecht(m) }] : staat.knip;
  return voerUit(w, inhoudVan(stream), bronnen, { ...staat, m, knip }, m, diepte);
}

// ── callouts ────────────────────────────────────────────────────────────────

const puntenVan = (it) => {
  const g = (it.d || '').match(/-?[\d.]+(?:e-?\d+)?/g)?.map(Number) || [];
  const uit = [];
  for (let i = 0; i + 1 < g.length; i += 2) uit.push(punt(it.m, g[i], g[i + 1]));
  return uit;
};

/** The head size (as the app measures it) of the head drawn on the tip, or null. */
function kopmaatVan(items, tip, le) {
  for (const it of items) {
    if (it.s !== 'p' || !it.d) continue;
    const punten = puntenVan(it);
    const afstand = punten.map(([x, y]) => Math.hypot(x - tip[0], y - tip[1]));
    const verst = Math.max(...afstand);
    if (!(verst > 0.05)) continue;
    if (le === 'Circle') {
      const xs = punten.map((p) => p[0]);
      const r = (Math.max(...xs) - Math.min(...xs)) / 2;
      if (it.v && verst < r * 2.5) return 3 * r;
    } else if (le === 'ClosedArrow' || le === 'OpenArrow') {
      // Two sides from the tip; the line itself ends on the tip, a head turns there.
      const i = afstand.findIndex((a) => a < 0.1);
      const kop = it.v ? i >= 0 : i > 0 && i < punten.length - 1;
      if (kop && punten.length <= 5) return verst * Math.cos(Math.PI / 6);
    }
  }
  return null;
}

/**
 * The parts of a callout: the text box and the line. A move of the box alone
 * keeps the drawing of the box and gives only the line a new course (#1637).
 * Null when the appearance does not come apart that way.
 */
function calloutDelen(o, annotDict, items) {
  const cl = o.getallen(annotDict.get(N('CL')));
  const r = o.getallen(annotDict.get(N('Rect')));
  const rd = o.getallen(annotDict.get(N('RD')));
  if (!(cl?.length >= 4) || rd?.length !== 4) return null;
  const m = 0.6;
  const tekstvak = [Math.min(r[0], r[2]) + rd[0], Math.min(r[1], r[3]) + rd[1], Math.max(r[0], r[2]) - rd[2], Math.max(r[1], r[3]) - rd[3]];
  // A round box is drawn around the text box /RD gives.
  const rondVak = o.naam(annotDict.get(N('Shape'))) === 'Circle'
    ? items.find(({ s, l, vak: v }) => s === 'p' && l && v[0] <= tekstvak[0] && v[1] <= tekstvak[1] && v[2] >= tekstvak[2] && v[3] >= tekstvak[3]
      && !(cl[0] > v[0] && cl[0] < v[2] && cl[1] > v[1] && cl[1] < v[3])) : null;
  const vak = rondVak ? rondVak.vak : tekstvak;
  const binnen = ({ vak: v }) => v[0] >= vak[0] - m && v[1] >= vak[1] - m && v[2] <= vak[2] + m && v[3] <= vak[3] + m;
  const omvat = ({ vak: v }) => v[0] <= vak[0] + m && v[1] <= vak[1] + m && v[2] >= vak[2] - m && v[3] >= vak[3] - m;
  const doos = items.filter(binnen);
  const rest = items.filter((it) => !binnen(it));
  const le = o.zoek(annotDict.get(N('LE')));
  const naam = le instanceof PDFName ? le.decodeText() : le instanceof PDFArray ? o.naam(le.get(0)) : null;
  const kopmaat = kopmaatVan(rest, cl, naam);
  const apVak = rondVak ? { apVak: vak.map((v, i) => v + (i < 2 ? rondVak.w / 2 : -rondVak.w / 2)) } : {};
  if (!doos.length || rest.some(omvat)) return { kopmaat, ...apVak };
  const knip = leegVak();
  for (const { vak: v } of doos) { neemOp(knip, v); neemOp(knip, [v[2], v[3]]); }
  return { kopmaat, ...apVak, doos: { items: doos, knip, vak: tekstvak } };
}

// ── notes ───────────────────────────────────────────────────────────────────

/**
 * Page coordinates to those of the model for the icon of a note: upright on
 * the screen however the page is turned, with the upper left corner of /Rect
 * in place. That is where the app puts its own icon too.
 * @param {number[]} t  the matrix of the page
 * @param {number[]} notitie  the box of the icon
 */
export function notitieMatrix(t, [x0, , , y1]) {
  const k = schaalVan(t);
  const [x, y] = punt(t, x0, y1);
  return [k, 0, 0, -k, x - k * x0, y + k * y1];
}

/** The size of that icon in the coordinates of the model. */
export function notitieMaat(t, [x0, y0, x1, y1]) {
  const k = schaalVan(t);
  return { width: k * (x1 - x0), height: k * (y1 - y0) };
}

// ── entry ───────────────────────────────────────────────────────────────────

/** The normal appearance stream; with states the one /AS names. */
function normaalUiterlijk(o, annotDict) {
  const n = o.zoek(o.dict(annotDict.get(N('AP')))?.get(N('N')));
  if (n instanceof PDFRawStream) return n;
  if (!(n instanceof PDFDict)) return null;
  const s = o.zoek(n.get(N(o.naam(annotDict.get(N('AS'))) || '')));
  return s instanceof PDFRawStream ? s : null;
}

/** Whether this app wrote the drawing: it then has its own, richer route. */
function vanDeApp(annotDict) {
  for (const k of annotDict.keys()) {
    const naam = k.decodeText();
    if (naam.startsWith('OPS_') && !NIET_TEKENENDE_SLEUTELS.has(naam)) return true;
  }
  return false;
}

/**
 * The stored appearance of an annotation of another program.
 * @param {import('pdf-lib').PDFContext} context
 * @param {PDFDict} annotDict
 * @returns {{items: object[], vast: boolean, kopmaat?: number|null, doos?: object}|null}
 *   items in page coordinates; vast: the annotation does not turn with the page
 *   (NoRotate); kopmaat, apVak, doos: see calloutDelen; notitie: for a note,
 *   the box of its icon in page coordinates. Null when
 *   there is no appearance, the app wrote it, or it holds something this
 *   reader does not know.
 */
export function leesOpgeslagenUiterlijk(context, annotDict) {
  try {
    const o = opzoeker(context);
    if (!SOORTEN.has(annotDict.get(N('Subtype'))?.toString()) || vanDeApp(annotDict)) return null;
    const stream = normaalUiterlijk(o, annotDict);
    const rect = o.getallen(annotDict.get(N('Rect')));
    const bbox = stream && o.getallen(stream.dict.get(N('BBox')));
    if (!stream || rect?.length !== 4 || bbox?.length !== 4) return null;
    // ISO 32000-1, 12.5.5: the box of the appearance fills /Rect.
    const v = vakDoor(o.getallen(stream.dict.get(N('Matrix'))) || EENHEID, bbox);
    const r = [Math.min(rect[0], rect[2]), Math.min(rect[1], rect[3]), Math.max(rect[0], rect[2]), Math.max(rect[1], rect[3])];
    const vb = v[2] - v[0];
    const vh = v[3] - v[1];
    if (!(vb > 0 && vh > 0)) return null;
    const sx = (r[2] - r[0]) / vb;
    const sy = (r[3] - r[1]) / vh;
    const a = [sx, 0, 0, sy, r[0] - v[0] * sx, r[1] - v[1] * sy];
    const items = formulier({ o, aantal: 0 }, stream, null, beginStaat(a), 0);
    // Nothing drawn: an invisible markup is not something to copy.
    if (!items.length) return null;
    // A note never turns with the page, whatever its flags say (12.5.6.4).
    if (annotDict.get(N('Subtype')).toString() === '/Text') return { items, vast: true, notitie: r };
    return { items, vast: ((o.getal(annotDict.get(N('F'))) || 0) & 16) !== 0, ...calloutDelen(o, annotDict, items) };
  } catch (e) {
    if (!(e instanceof NietOndersteund)) console.warn('[loader] stored appearance not readable:', e?.message || e);
    return null;
  }
}
