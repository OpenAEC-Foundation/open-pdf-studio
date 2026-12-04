// Save the overlay of a comparison as a PDF (#1362): one page per page pair,
// showing the pair as the compare view shows it. The recipient needs no
// compare tool to see where two drawings differ.
//
// What a page shows follows the single-pane modes of the view:
//   overlay            the new page, with the change markings on top;
//   overlay + colours  the old page in its colour, placed with the alignment,
//                      multiplied over the new page in its colour: where both
//                      have ink the result is dark, a difference keeps the
//                      colour of its drawing;
//   split line         the new page, with the old page (aligned) left of the
//                      line.
//
// The source pages go in as vectors (Form XObjects, like "Save as PDF" in the
// print dialog): text stays text, lines stay lines, at any zoom. The colour
// of a side is made the way the view makes it per pixel (overlay-renderer.js,
// kleurInkt): ink takes the colour by its darkness, paper stays white. In a
// PDF that is a fill in the colour through a luminosity soft mask of the
// page, with a transfer function that turns darkness into coverage. Each
// coloured side is its own transparency group, and the old one is painted
// with blend mode Multiply. The blend mode sits on the group, not on the
// masked fill: a reader that drops the blend mode of a masked fill would show
// the old drawing covering the new one.
//
// Markups stored in a source file are flattened into the page first, so they
// show as they do in the view (form fields and links have no place here).
// Layers that are off by default in a source stay off.
//
// Pure module (pdf-lib only): the caller collects the pairs, the alignments
// and the changes and writes the file (overlay-export-run.js). Unit tested in
// overlay-export.test.mjs.

import {
  PDFDocument, PDFName, PDFDict, PDFArray, PDFRef,
  pushGraphicsState, popGraphicsState, concatTransformationMatrix, drawObject, setGraphicsState,
  rectangle, moveTo, lineTo, fill, stroke, clip, endPath, setFillingRgbColor, setStrokingRgbColor, setLineWidth,
} from 'pdf-lib';
import { alignmentMatrix, applyRect, normalizeAlignment } from './alignment.js';
import { HIGHLIGHT_COLORS } from './overlay-renderer.js';
import { knipselMatrix, metInhoud } from '../pdf/vector-embed.js';
import { bronVak, weergaveMaat, neemLagenMee, verwijderOnbereikbaar } from '../pdf/print-vector.js';
import { vlakDocument } from '../pdf/flatten-bytes.js';
import { isSinglePaneMode, normalizeCompareMode } from './split-line.js';

/** Bitmap pixels per point in the view at zoom 1 (pane-geometry.js): the markings are drawn in those pixels. */
const VIEW_PX_PER_PT = 1.5;
/** Width of the contour of a marking, as in the view at 100 %: 2 px. */
export const CONTOUR_PT = 2 / VIEW_PX_PER_PT;
/** The split line on the page. */
export const SPLIT_LINE_RGB = Object.freeze([0, 120 / 255, 212 / 255]);
const SPLIT_LINE_PT = 0.75;

const N = (s) => PDFName.of(s);
const r3 = (v) => {
  const r = Math.round(v * 1e3) / 1e3;
  return Object.is(r, -0) ? 0 : r;
};
// Matrix entries keep six decimals: on an A0 a rotation rounded to three
// would move the far corner by a point.
const r6 = (v) => {
  const r = Math.round(v * 1e6) / 1e6;
  return Object.is(r, -0) ? 0 : r;
};
// No exponent notation in a content stream.
const fmt = (v) => {
  const s = r6(v).toFixed(6).replace(/\.?0+$/, '');
  return s === '-0' || s === '' ? '0' : s;
};

/** '#rrggbb' -> [r, g, b] in 0..1, or null. */
export function hexToRgb(hex) {
  const m = /^#([0-9a-f]{6})$/i.exec(String(hex || ''));
  if (!m) return null;
  return [0, 2, 4].map((i) => parseInt(m[1].slice(i, i + 2), 16) / 255);
}

/** 'rgba(r, g, b, a)' -> { rgb: [0..1 x3], alpha }. */
function cssRgba(css) {
  const m = /rgba?\(([^)]+)\)/.exec(css || '');
  const p = m ? m[1].split(',').map((v) => parseFloat(v)) : [0, 0, 0, 1];
  return { rgb: [p[0] / 255, p[1] / 255, p[2] / 255], alpha: Number.isFinite(p[3]) ? p[3] : 1 };
}

/** The colours of the markings, the same as on screen (overlay-renderer.js). */
export const MARKING_COLOURS = Object.freeze(Object.fromEntries(
  Object.entries(HIGHLIGHT_COLORS).map(([type, c]) => [type, { fill: cssRgba(c.fill), stroke: cssRgba(c.stroke) }]),
));

/**
 * The look of the overlay, from the settings of the view.
 * @param {{mode?:string, colours?:boolean, oldColour?:string, newColour?:string, split?:number,
 *   showBox?:boolean, showContour?:boolean, visibleTypes?:{added?:boolean,removed?:boolean,modified?:boolean}}} o
 * @returns {{mode:'overlay'|'split', colours:boolean, oldColour:number[], newColour:number[],
 *   oldHex:string, newHex:string, split:number,
 *   showBox:boolean, showContour:boolean, visibleTypes:{added:boolean,removed:boolean,modified:boolean}}|null}
 *   null: this mode has no overlay
 */
export function overlayLook(o = {}) {
  // Side by side shows no overlay.
  if (!isSinglePaneMode(o.mode)) return null;
  const mode = normalizeCompareMode(o.mode);
  const split = Number.isFinite(o.split) ? Math.max(0, Math.min(1, o.split)) : 0.5;
  const v = o.visibleTypes || {};
  const oldHex = hexToRgb(o.oldColour) ? o.oldColour : '#dc2626';
  const newHex = hexToRgb(o.newColour) ? o.newColour : '#2563eb';
  return {
    mode,
    // Colours belong to the overlay mode only, as in the view.
    colours: mode === 'overlay' && !!o.colours,
    oldColour: hexToRgb(oldHex),
    newColour: hexToRgb(newHex),
    oldHex,
    newHex,
    split,
    showBox: o.showBox !== false,
    showContour: o.showContour !== false,
    visibleTypes: { added: v.added !== false, removed: v.removed !== false, modified: v.modified !== false },
  };
}

/**
 * The name the save dialog proposes, from the names of the two files.
 * @param {string} suffix the word for "overlay"
 */
export function overlayFileName(oldName, newName, suffix = 'overlay') {
  const stem = (n) => String(n || '').replace(/\.pdf$/i, '').replace(/[\\/:*?"<>|]+/g, '_').trim();
  const o = stem(oldName);
  const n = stem(newName);
  const both = o && n && o !== n ? `${o} - ${n}` : (n || o || 'compare');
  return `${both}-${stem(suffix) || 'overlay'}.pdf`;
}

/** Does this look draw the old page? (Plain overlay shows the new page only.) */
export function showsOldPage(look) {
  return !!look && (look.colours || (look.mode === 'split' && look.split > 0));
}

/** Are markings drawn at all with this look? */
export function showsMarkings(look) {
  if (!look || (!look.showBox && !look.showContour)) return false;
  const v = look.visibleTypes;
  return !!(v.added || v.removed || v.modified);
}

/**
 * The page pairs to save.
 * @param {'current'|'all'} scope
 * @param {Array<{old:number|null,new:number|null}>} pairs the pairing list of the view
 * @param {{old:number,new:number}} current the pair on screen
 * @returns {Array<{old:number,new:number}>} `all`: every matched pair once, in
 *   the order of the list; without a list the pair on screen
 */
export function exportPairs(scope, pairs, current) {
  const cur = { old: current.old, new: current.new };
  if (scope !== 'all') return [cur];
  const seen = new Set();
  const out = [];
  for (const p of pairs || []) {
    if (!p || p.old == null || p.new == null) continue;
    const key = `${p.old}|${p.new}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ old: p.old, new: p.new });
  }
  return out.length ? out : [cur];
}

/**
 * The page of the overlay in the coordinates of the new page (points,
 * top-left origin, y down): the new page, and with coloured sides the union
 * with the old page where the alignment puts it, as the view shows it.
 * @param {{width:number,height:number}} newSize
 * @param {{width:number,height:number}|null} oldSize
 * @param {number[]|null} matrix old page -> new page (alignment.js)
 * @returns {{x:number,y:number,width:number,height:number}}
 */
export function overlayPageBox(newSize, oldSize, matrix, look) {
  let x1 = 0, y1 = 0, x2 = newSize.width, y2 = newSize.height;
  if (look && look.colours && oldSize && matrix) {
    const o = applyRect(matrix, { x: 0, y: 0, width: oldSize.width, height: oldSize.height });
    x1 = Math.min(x1, o.x);
    y1 = Math.min(y1, o.y);
    x2 = Math.max(x2, o.x + o.width);
    y2 = Math.max(y2, o.y + o.height);
  }
  return { x: r3(x1), y: r3(y1), width: r3(x2 - x1), height: r3(y2 - y1) };
}

/**
 * The matrix (PDF `cm`) that puts an upright page (a form of srcHeight points
 * high, origin bottom-left, y up) on the overlay page. `matrix` takes the
 * page from its own view coordinates (top-left, y down) to those of the new
 * page; without it the page is the new page itself.
 * @param {{x:number,y:number,width:number,height:number}} box overlayPageBox
 * @returns {number[]} [a b c d e f]
 */
export function placementMatrix(box, srcHeight, matrix = null) {
  const [a, b, c, d, e, f] = matrix || [1, 0, 0, 1, 0, 0];
  // form (x, y) -> view (x, srcHeight - y) -> new page view -> page (X - box.x, box.height - (Y - box.y))
  return [a, -b, -c, d, c * srcHeight + e - box.x, box.height + box.y - d * srcHeight - f].map(r6);
}

/** A rectangle in the coordinates of the new page (y down) on the overlay page (y up). */
export function rectOnPage(box, r) {
  return { x: r3(r.x - box.x), y: r3(box.height + box.y - r.y - r.height), width: r3(r.width), height: r3(r.height) };
}

// --- the PDF ---------------------------------------------------------------------------

const cm = (m) => `${m.map(fmt).join(' ')} cm`;
const rect = (w, h) => `0 0 ${fmt(w)} ${fmt(h)} re`;

function formStream(ctx, content, { width, height, resources, group = false }) {
  return ctx.register(ctx.flateStream(content, {
    Type: 'XObject',
    Subtype: 'Form',
    FormType: 1,
    BBox: [0, 0, width, height],
    ...(group ? { Group: { Type: 'Group', S: 'Transparency', CS: 'DeviceRGB', I: true } } : {}),
    Resources: resources,
  }));
}

/**
 * One side in its colour, as a transparency group of the size of the page:
 * white, and the colour wherever the page has ink (by its darkness).
 * @returns {PDFRef}
 */
function colouredSide(ctx, { formRef, matrix, colour, width, height, invert }) {
  // The page on white: its luminosity is the mask ...
  const mask = formStream(ctx, `1 1 1 rg ${rect(width, height)} f q ${cm(matrix)} /P Do Q`, {
    width, height, group: true, resources: { XObject: { P: formRef } },
  });
  // ... and the transfer function turns darkness into coverage.
  const gs = ctx.obj({
    Type: 'ExtGState',
    SMask: { Type: 'Mask', S: 'Luminosity', G: mask, BC: [1, 1, 1], TR: invert },
  });
  return formStream(ctx, `1 1 1 rg ${rect(width, height)} f /M gs ${colour.map(fmt).join(' ')} rg ${rect(width, height)} f`, {
    width, height, group: true, resources: { ExtGState: { M: gs } },
  });
}

function drawMarkings(page, box, changes, look) {
  if (!showsMarkings(look) || !Array.isArray(changes) || !changes.length) return 0;
  const names = {};
  const gs = (alpha, stroking) => {
    const key = `${stroking ? 'S' : 'F'}${alpha}`;
    if (!names[key]) names[key] = page.node.newExtGState('OPSMark', page.doc.context.obj({ Type: 'ExtGState', [stroking ? 'CA' : 'ca']: alpha }));
    return names[key];
  };
  const ops = [];
  let n = 0;
  for (const c of changes) {
    if (!c || !look.visibleTypes[c.type]) continue;
    if (![c.x, c.y, c.width, c.height].every(Number.isFinite)) continue;
    const colours = MARKING_COLOURS[c.type] || MARKING_COLOURS.modified;
    const r = rectOnPage(box, c);
    n++;
    if (look.showBox) {
      ops.push(
        pushGraphicsState(), setGraphicsState(gs(colours.fill.alpha, false)), setFillingRgbColor(...colours.fill.rgb),
        rectangle(r.x, r.y, r.width, r.height), fill(), popGraphicsState(),
      );
    }
    if (look.showContour) {
      // Inside the rectangle, as on screen.
      const i = CONTOUR_PT / 2;
      ops.push(
        pushGraphicsState(), setGraphicsState(gs(colours.stroke.alpha, true)), setStrokingRgbColor(...colours.stroke.rgb),
        setLineWidth(CONTOUR_PT),
        rectangle(r.x + i, r.y + i, Math.max(0, r.width - 2 * i), Math.max(0, r.height - 2 * i)), stroke(), popGraphicsState(),
      );
    }
  }
  if (ops.length) page.pushOperators(...ops);
  return n;
}

// --- layers of two sources ------------------------------------------------------------

function refsOf(ctx, obj) {
  const arr = ctx.lookup(obj);
  return arr instanceof PDFArray ? arr.asArray() : [];
}

/** The layers a source leaves off: /OFF, or with base state OFF all but /ON. */
function layersOff(ctx, props) {
  const d = ctx.lookup(props.get(N('D')));
  if (!(d instanceof PDFDict)) return [];
  if (ctx.lookup(d.get(N('BaseState')))?.toString() === '/OFF') {
    const on = new Set(refsOf(ctx, d.get(N('ON'))).map(String));
    return refsOf(ctx, props.get(N('OCGs'))).filter((r) => !on.has(String(r)));
  }
  return refsOf(ctx, d.get(N('OFF')));
}

/**
 * One /OCProperties for the layers of both sources (each already copied into
 * the overlay document): all groups, off what either source leaves off.
 */
export function mergeLayers(ctx, list) {
  const parts = list.map((p) => ctx.lookup(p)).filter((p) => p instanceof PDFDict);
  if (!parts.length) return null;
  const all = (key) => parts.flatMap((p) => refsOf(ctx, p.get(N(key))));
  const fromD = (key) => parts.flatMap((p) => {
    const d = ctx.lookup(p.get(N('D')));
    return d instanceof PDFDict ? refsOf(ctx, d.get(N(key))) : [];
  });
  const d = { OFF: parts.flatMap((p) => layersOff(ctx, p)) };
  for (const key of ['Order', 'AS', 'Locked', 'RBGroups']) {
    const v = fromD(key);
    if (v.length) d[key] = v;
  }
  return ctx.obj({ OCGs: all('OCGs'), D: d });
}

// --- building -----------------------------------------------------------------------

/**
 * Build the overlay PDF.
 *
 * @param {object} o
 * @param {{key:string, bytes:Uint8Array}} o.oldSource  key: what tells the sources apart (the path)
 * @param {{key:string, bytes:Uint8Array}} o.newSource
 * @param {Array<{oldPage:number, newPage:number, alignment?:object, changes?:Array}>} o.pairs
 *   pages 1-based; alignment as in alignment.js; changes: records in points on
 *   the new page ({type, x, y, width, height})
 * @param {object} o.look  overlayLook()
 * @param {{title?:string, subject?:string}} [o.meta]
 * @param {(done:number, total:number) => void} [o.onProgress]
 * @returns {Promise<{bytes:Uint8Array, pages:Array<{width:number,height:number,markings:number}>}>}
 */
export async function buildOverlayPdf({ oldSource, newSource, pairs, look, meta = {}, onProgress }) {
  if (!look) throw new Error('this view has no overlay');
  if (!Array.isArray(pairs) || !pairs.length) throw new Error('no page pairs');
  const withOld = showsOldPage(look);

  // Each source once, also when both sides come from the same file.
  const docs = new Map();
  const load = async (src) => {
    if (!docs.has(src.key)) {
      const doc = await PDFDocument.load(src.bytes, { updateMetadata: false });
      // Markups of the file show in the view: make them page content.
      vlakDocument(doc, { herstelbaar: false });
      docs.set(src.key, { doc, pages: new Map() });
    }
    return docs.get(src.key);
  };
  const newDoc = await load(newSource);
  const oldDoc = withOld ? await load(oldSource) : null;

  const use = (entry, pageNo) => {
    if (entry.pages.has(pageNo)) return entry.pages.get(pageNo);
    const count = entry.doc.getPageCount();
    if (!Number.isInteger(pageNo) || pageNo < 1 || pageNo > count) throw new Error(`page ${pageNo} does not exist in the source document`);
    const page = metInhoud(entry.doc.getPage(pageNo - 1));
    // What is left in /Annots (links, form fields) is not drawn, and copying
    // it would drag other pages along.
    page.node.delete(N('Annots'));
    const maat = weergaveMaat(page);
    const unit = page.node.lookup(N('UserUnit'))?.asNumber?.() || 1;
    const vak = bronVak(page);
    const item = {
      page, vak,
      matrix: knipselMatrix(vak, maat.rotatie).matrix.map((n) => n * unit),
      size: { width: maat.breedtePt, height: maat.hoogtePt },
      form: null,
    };
    entry.pages.set(pageNo, item);
    return item;
  };
  const work = pairs.map((p) => ({
    pair: p,
    n: use(newDoc, p.newPage),
    o: withOld ? use(oldDoc, p.oldPage) : null,
  }));

  const pdf = await PDFDocument.create();
  if (meta.title) pdf.setTitle(meta.title);
  if (meta.subject) pdf.setSubject(meta.subject);
  pdf.setCreator('Open PDF Studio');
  pdf.setProducer('Open PDF Studio');
  const ctx = pdf.context;

  // One call per source: a font or image used on several pages comes along once.
  for (const entry of docs.values()) {
    const items = [...entry.pages.values()];
    if (!items.length) continue;
    const forms = await pdf.embedPages(items.map((i) => i.page), items.map((i) => i.vak), items.map((i) => i.matrix));
    items.forEach((item, i) => { item.form = forms[i]; });
  }

  const invert = ctx.register(ctx.obj({ FunctionType: 2, Domain: [0, 1], C0: [1], C1: [0], N: 1 }));
  const multiply = ctx.register(ctx.obj({ Type: 'ExtGState', BM: 'Multiply' }));

  const out = [];
  work.forEach(({ pair, n, o }, index) => {
    onProgress?.(index, work.length);
    const matrix = o ? alignmentMatrix(normalizeAlignment(pair.alignment), o.size, n.size) : null;
    const box = overlayPageBox(n.size, o?.size, matrix, look);
    const { width, height } = box;
    const page = pdf.addPage([width, height]);
    const mNew = placementMatrix(box, n.size.height);
    const mOld = o ? placementMatrix(box, o.size.height, matrix) : null;
    // White paper, whatever the reader shows behind a page.
    page.pushOperators(pushGraphicsState(), setFillingRgbColor(1, 1, 1), rectangle(0, 0, width, height), fill(), popGraphicsState());

    if (look.colours) {
      const sideNew = colouredSide(ctx, { formRef: n.form.ref, matrix: mNew, colour: look.newColour, width, height, invert });
      const sideOld = colouredSide(ctx, { formRef: o.form.ref, matrix: mOld, colour: look.oldColour, width, height, invert });
      page.pushOperators(
        drawObject(page.node.newXObject('OPSNew', sideNew)),
        pushGraphicsState(),
        setGraphicsState(page.node.newExtGState('OPSMultiply', multiply)),
        drawObject(page.node.newXObject('OPSOld', sideOld)),
        popGraphicsState(),
      );
    } else {
      page.pushOperators(
        pushGraphicsState(), concatTransformationMatrix(...mNew),
        drawObject(page.node.newXObject('OPSNew', n.form.ref)), popGraphicsState(),
      );
      if (o) {
        // Split line: the old page left of the line, on white where the
        // alignment moves it away from an edge.
        const w = look.split * n.size.width;
        page.pushOperators(
          pushGraphicsState(),
          rectangle(0, 0, w, height), clip(), endPath(),
          setFillingRgbColor(1, 1, 1), rectangle(0, 0, w, height), fill(),
          concatTransformationMatrix(...mOld),
          drawObject(page.node.newXObject('OPSOld', o.form.ref)),
          popGraphicsState(),
        );
      }
    }
    const markings = drawMarkings(page, box, pair.changes, look);
    if (look.mode === 'split') {
      const x = look.split * n.size.width;
      page.pushOperators(
        pushGraphicsState(), setStrokingRgbColor(...SPLIT_LINE_RGB), setLineWidth(SPLIT_LINE_PT),
        moveTo(x, 0), lineTo(x, height), stroke(), popGraphicsState(),
      );
    }
    out.push({ width, height, markings });
  });
  onProgress?.(work.length, work.length);

  // Only after the flush are the forms in the document: then the layers of
  // the sources, and out with what the copies dragged along.
  await pdf.flush();
  const layers = [];
  for (const entry of docs.values()) {
    const items = [...entry.pages.values()];
    pdf.catalog.delete(N('OCProperties'));
    if (items.length && neemLagenMee(entry.doc, pdf, items, items.map((i) => i.form))) {
      layers.push(pdf.catalog.get(N('OCProperties')));
    }
  }
  pdf.catalog.delete(N('OCProperties'));
  if (layers.length === 1) pdf.catalog.set(N('OCProperties'), layers[0]);
  else if (layers.length > 1) pdf.catalog.set(N('OCProperties'), mergeLayers(ctx, layers));
  verwijderOnbereikbaar(pdf);
  return { bytes: new Uint8Array(await pdf.save()), pages: out };
}

/**
 * The overlay as page images, for sources that cannot be placed as vectors
 * (a file the PDF library cannot read).
 * @param {object} o
 * @param {Array<{image:Uint8Array, width:number, height:number}>} o.pages PNG bytes and the page size in points
 * @param {(pdf: PDFDocument, png: Uint8Array) => Promise<any>} [o.embed] embeds a PNG (default: the library)
 * @returns {Promise<Uint8Array>}
 */
export async function buildOverlayImagePdf({ pages, meta = {}, embed = (pdf, png) => pdf.embedPng(png) }) {
  const pdf = await PDFDocument.create();
  if (meta.title) pdf.setTitle(meta.title);
  if (meta.subject) pdf.setSubject(meta.subject);
  pdf.setCreator('Open PDF Studio');
  pdf.setProducer('Open PDF Studio');
  for (const p of pages) {
    const page = pdf.addPage([p.width, p.height]);
    const image = await embed(pdf, p.image);
    page.drawImage(image, { x: 0, y: 0, width: p.width, height: p.height });
  }
  return new Uint8Array(await pdf.save());
}
