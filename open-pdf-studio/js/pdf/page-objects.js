// Page objects: read the vector content of a page as objects, and remove or
// move chosen objects (or single subpaths of a path) in the page content.
//
// Every painted path and every text-showing operation gets an id for this revision of the page,
// with its geometry in app page space (points, top-left origin, as shown,
// page rotation applied — the same space as plugin `readPageContent` edges
// and annotations). `removePageObjects` rewrites the content stream without
// them, leaving every other operation byte for byte as it was.
//
// Ids: `<kind>:<op>` where op is the index of the painting (or showing)
// operation in the page's content (all content streams lexed in order), and
// for content inside a Form XObject `x<op>/` in front, per nesting level
// (op = the index of the `Do`). A form that loses something is copied for
// this one placement (a form shared with other pages or placements is never
// changed in place).
//
// Paths: a painted path (S s f F f* B B* b b*) is one object; its subpaths
// can be removed one by one. A path that is also a clipping path (W/W* before
// the paint) keeps its clip: removing it only stops it painting. Clip-only
// paths (n) are not objects (they paint nothing).
// Layers: `layer` is the name of the optional content group an object is drawn
// in (the innermost named one), or null.
// Text: each Tj, TJ, ' and " is one object. Removing it keeps the text
// position for what follows on the line (its advance becomes a TJ position
// adjustment); when the font's widths are unknown and something later on the
// same line depends on that advance, the removal is refused
// (PAGE_OBJECTS_FONT_UNKNOWN) rather than moving the rest of the line.
//
// Pure: pdf-lib, the redaction content helpers and the text decoder only.

import { PDFDict, PDFStream, PDFRef, PDFArray } from 'pdf-lib';
import { lexContent, Name, Str, ser, fmtNum, bytesOf } from './redaction/lexer.js';
import { IDENTITY, mul, apply, invert, flattenCubic } from './redaction/geometry.js';
import { loadFont, unknownFont } from './redaction/fonts.js';
import { N, get, nameOf, numOf, numbers, resolve, streamBytes } from './redaction/pdf-values.js';
import { decodePdfTextObject } from './saver/pdf-text.js';

export class PageObjectsError extends Error {
  constructor(code, detail) { super(code); this.code = code; this.detail = detail; }
}
const fail = (code, detail) => { throw new PageObjectsError(code, detail); };

const MAX_FORM_DEPTH = 12;
const PAINT = new Set(['S', 's', 'f', 'F', 'f*', 'B', 'B*', 'b', 'b*', 'n']);
const CONSTRUCT = new Set(['m', 'l', 'c', 'v', 'y', 're', 'h']);
const SHOW = new Set(['Tj', 'TJ', "'", '"']);
const LINE_OPS = new Set(['Td', 'TD', 'Tm', 'T*', "'", '"', 'ET', 'BT']);

// ── Page space ────────────────────────────────────────────────────────────

/**
 * PDF default user space → app page space (top-left of the page as shown,
 * points, page rotation applied), as a matrix in row-vector form.
 */
export function pageSpaceMatrix(page, extraRotation = 0) {
  const crop = visibleBox(page);
  const unit = numOf(get(page.node.context, page.node, 'UserUnit'), 1);
  const rot = ((((page.getRotation().angle || 0) + extraRotation) % 360) + 360) % 360;
  const { x, y, width: w, height: h } = crop;
  // Unrotated: (px, py) → (px - x, y + h - py).
  let M = [1, 0, 0, -1, -x, y + h];
  if (rot === 90) M = mul(M, [0, 1, -1, 0, h, 0]);
  else if (rot === 180) M = mul(M, [-1, 0, 0, -1, w, h]);
  else if (rot === 270) M = mul(M, [0, -1, 1, 0, 0, w]);
  return unit > 0 && unit !== 1 ? mul(M, [unit, 0, 0, unit, 0, 0]) : M;
}

/** What is shown of the page: the crop box within the media box. */
function visibleBox(page) {
  const c = page.getCropBox(), m = page.getMediaBox();
  const x = Math.max(c.x, m.x), y = Math.max(c.y, m.y);
  const width = Math.min(c.x + c.width, m.x + m.width) - x, height = Math.min(c.y + c.height, m.y + m.height) - y;
  return width > 0 && height > 0 ? { x, y, width, height } : m;
}

// ── Interpreting content ──────────────────────────────────────────────────

function contentStreams(context, page) {
  const c = page.node.get(N('Contents'));
  const v = resolve(context, c);
  const refs = v instanceof PDFArray ? v.asArray() : c ? [c] : [];
  return refs.map((r) => ({ ref: r, stream: resolve(context, r) })).filter((x) => x.stream instanceof PDFStream);
}

function concatBytes(parts) {
  let n = 0;
  for (const p of parts) n += p.length + 1;
  const out = new Uint8Array(n);
  let o = 0;
  for (const p of parts) { out.set(p, o); o += p.length; out[o++] = 10; }
  return out;
}

const nums = (a) => a.filter((x) => typeof x === 'number');

/** Name of an optional content group (or of the first group of an OCMD). */
function groupName(context, value, depth = 0) {
  const d = resolve(context, value);
  if (d instanceof PDFArray) return d.size() && depth < 4 ? groupName(context, d.get(0), depth + 1) : null;
  if (!(d instanceof PDFDict) || depth > 4) return null;
  if (nameOf(get(context, d, 'Type')) === 'OCMD') return groupName(context, d.get(N('OCGs')), depth + 1);
  const name = get(context, d, 'Name');
  return name ? decodePdfTextObject(name) || null : null;
}

/**
 * Walk one content stream. Calls onPath / onText / onForm with what each
 * object needs for both listing and rewriting.
 */
function walk(ctx, bytes, resources, startCtm, visit, startLayer = null) {
  const { context } = ctx;
  const ops = lexContent(bytes);
  const fontDict = resources ? get(context, resources, 'Font') : null;
  const xobjDict = resources ? get(context, resources, 'XObject') : null;
  const fontFor = (name) => {
    const ref = fontDict instanceof PDFDict ? fontDict.get(N(name)) : undefined;
    if (ref === undefined) return unknownFont();
    const key = ref instanceof PDFRef ? ref.tag : ref;
    if (ctx.fontCache.has(key)) return ctx.fontCache.get(key);
    const f = loadFont(context, ref);
    ctx.fontCache.set(key, f);
    return f;
  };
  let gs = { ctm: startCtm.slice(), font: null, fontInfo: null, fs: 0, tc: 0, tw: 0, th: 1, tl: 0, ts: 0, tr: 0, lw: 1 };
  const stack = [];
  let tm = null, tlm = null;
  // The path being built: subpaths with their operations and points.
  let path = null;
  let clip = null;
  // The layer of each marked-content level.
  const layers = [startLayer];
  const layer = () => layers[layers.length - 1];
  const nieuwPad = () => ({ subpaths: [], first: -1, cur: null, start: null });

  for (let i = 0; i < ops.length; i++) {
    const o = ops[i], a = o.operands, n = nums(a);
    switch (o.op) {
      case 'q': stack.push({ ...gs, ctm: gs.ctm.slice() }); break;
      case 'Q': if (stack.length) gs = stack.pop(); break;
      case 'cm': if (n.length >= 6) gs.ctm = mul(n.slice(-6), gs.ctm); break;
      case 'BMC': layers.push(layer()); break;
      case 'BDC': {
        const names = a.filter((x) => x instanceof Name);
        const props = names[0]?.v === 'OC' && names[1] ? get(context, resources, 'Properties') : null;
        layers.push((props instanceof PDFDict && groupName(context, props.get(N(names[1].v)))) || layer());
        break;
      }
      case 'EMC': if (layers.length > 1) layers.pop(); break;
      case 'w': if (n.length) gs.lw = n[n.length - 1]; break;
      case 'm': case 'l': case 'c': case 'v': case 'y': case 're': case 'h': {
        if (!path) { path = nieuwPad(); path.first = i; }
        const P = (x, y) => apply(gs.ctm, x, y);
        if (o.op === 'm') {
          if (n.length < 2) break;
          path.cur = { ops: [i], segs: [], chords: [], closed: false };
          path.subpaths.push(path.cur);
          path.start = path.last = P(n[0], n[1]);
        } else if (o.op === 're') {
          if (n.length < 4) break;
          const [x, y, w, h] = n.slice(-4);
          const pts = [P(x, y), P(x + w, y), P(x + w, y + h), P(x, y + h)];
          const sp = { ops: [i], segs: [], chords: [], closed: true };
          for (let k = 0; k < 4; k++) sp.segs.push([pts[k], pts[(k + 1) % 4]]);
          sp.chords = sp.segs.slice();
          path.subpaths.push(sp);
          path.cur = null; path.start = path.last = pts[0];
        } else {
          if (!path.cur) {   // a segment without a moveto: start at the current point
            path.cur = { ops: [], segs: [], chords: [], closed: false };
            path.subpaths.push(path.cur);
          }
          path.cur.ops.push(i);
          const from = path.last || [0, 0];
          if (o.op === 'l' && n.length >= 2) { const p = P(n[0], n[1]); path.cur.segs.push([from, p]); path.cur.chords.push([from, p]); path.last = p; }
          else if (o.op === 'h') { if (path.start) { path.cur.segs.push([from, path.start]); path.cur.chords.push([from, path.start]); } path.cur.closed = true; path.last = path.start; }
          else if (o.op === 'c' || o.op === 'v' || o.op === 'y') {
            const q = n.slice(-(o.op === 'c' ? 6 : 4));
            let p1, p2, p3;
            if (o.op === 'c') { p1 = P(q[0], q[1]); p2 = P(q[2], q[3]); p3 = P(q[4], q[5]); }
            else if (o.op === 'v') { p1 = from; p2 = P(q[0], q[1]); p3 = P(q[2], q[3]); }
            else { p1 = P(q[0], q[1]); p2 = P(q[2], q[3]); p3 = p2; }
            const pts = [];
            flattenCubic(from, p1, p2, p3, 0.1, pts);
            let prev = from;
            for (const p of pts) { path.cur.segs.push([prev, p]); prev = p; }
            if (!pts.length || prev !== p3) path.cur.segs.push([prev, p3]);
            // The control polygon: the same under a rotation or mirror image,
            // unlike the number of flattened steps.
            path.cur.chords.push([from, p1], [p1, p2], [p2, p3]);
            path.last = p3;
          }
        }
        break;
      }
      case 'W': case 'W*': clip = { op: i }; break;
      case 'S': case 's': case 'f': case 'F': case 'f*': case 'B': case 'B*': case 'b': case 'b*': case 'n': {
        if (path && o.op !== 'n') {
          if (o.op === 's' || o.op === 'b' || o.op === 'b*') for (const sp of path.subpaths) if (!sp.closed && sp.segs.length) { sp.closed = true; }
          visit.path?.({ op: i, first: path.first, subpaths: path.subpaths, paint: o.op, clip: clip?.op ?? null, lw: gs.lw, ctm: gs.ctm, layer: layer() });
        }
        path = null; clip = null;
        break;
      }
      case 'BT': tm = IDENTITY.slice(); tlm = IDENTITY.slice(); break;
      case 'ET': tm = null; tlm = null; break;
      case 'Tc': if (n.length) gs.tc = n[n.length - 1]; break;
      case 'Tw': if (n.length) gs.tw = n[n.length - 1]; break;
      case 'Tz': if (n.length) gs.th = n[n.length - 1] / 100; break;
      case 'TL': if (n.length) gs.tl = n[n.length - 1]; break;
      case 'Ts': if (n.length) gs.ts = n[n.length - 1]; break;
      case 'Tr': if (n.length) gs.tr = n[n.length - 1]; break;
      case 'Tf': {
        const nm = a.find((x) => x instanceof Name);
        if (nm) { gs.font = nm.v; gs.fontInfo = fontFor(nm.v); }
        if (n.length) gs.fs = n[n.length - 1];
        break;
      }
      case 'Td': case 'TD': {
        if (n.length >= 2) {
          const tx = n[n.length - 2], ty = n[n.length - 1];
          if (o.op === 'TD') gs.tl = -ty;
          tlm = mul([1, 0, 0, 1, tx, ty], tlm || IDENTITY); tm = tlm.slice();
        }
        break;
      }
      case 'Tm': if (n.length >= 6) { tlm = n.slice(-6); tm = tlm.slice(); } break;
      case 'T*': tlm = mul([1, 0, 0, 1, 0, -gs.tl], tlm || IDENTITY); tm = tlm.slice(); break;
      case 'Tj': case 'TJ': case "'": case '"': {
        if (!tm) { tm = IDENTITY.slice(); tlm = IDENTITY.slice(); }
        if (o.op === '"' && n.length >= 2) { gs.tw = n[0]; gs.tc = n[1]; }
        if (o.op === "'" || o.op === '"') { tlm = mul([1, 0, 0, 1, 0, -gs.tl], tlm); tm = tlm.slice(); }
        const font = gs.fontInfo || unknownFont();
        const items = o.op === 'TJ' ? (Array.isArray(a[0]) ? a[0] : []) : [a.find((x) => x instanceof Str)].filter(Boolean);
        const startTm = tm.slice();
        // The advance of vertical text is not along the line: not supported.
        let known = !font.vertical, adv = 0, text = '';
        for (const it of items) {
          if (typeof it === 'number') { adv += (-it / 1000) * gs.fs * gs.th; continue; }
          if (!(it instanceof Str)) continue;
          for (const g of font.glyphs(it.bytes)) {
            if (!g.known) known = false;
            adv += (g.w * gs.fs + gs.tc + (g.space ? gs.tw : 0)) * gs.th;
            if (font.kind !== 'type0') text += String.fromCharCode(g.code);
          }
        }
        // Box: from the start to the end of the run, descent to ascent.
        const trm = (x, y) => apply(mul([gs.fs * gs.th, 0, 0, gs.fs, 0, gs.ts], mul(startTm, gs.ctm)), x, y);
        const fsAbs = gs.fs || 1;
        const w = adv / (gs.fs * gs.th || 1);
        const asc = font.ascent ?? 0.9, desc = font.descent ?? -0.25;
        const quad = [trm(0, desc), trm(w, desc), trm(w, asc), trm(0, asc)];
        tm = mul([1, 0, 0, 1, adv, 0], tm);
        visit.text?.({ op: i, kind: o.op, quad, adv, known, text, fs: gs.fs, th: gs.th, fsAbs, startTm, tlm: tlm.slice(), ctm: gs.ctm.slice(), tr: gs.tr, layer: layer(), str: items.length === 1 && o.op !== 'TJ' ? items[0] : null });
        break;
      }
      case 'Do': {
        const nm = a.find((x) => x instanceof Name);
        const ref = nm && xobjDict instanceof PDFDict ? xobjDict.get(N(nm.v)) : undefined;
        const x = resolve(context, ref);
        if (!(x instanceof PDFStream) || nameOf(get(context, x, 'Subtype')) !== 'Form') break;
        const matrix = numbers(context, get(context, x, 'Matrix')) || IDENTITY.slice();
        visit.form?.({ op: i, name: nm.v, ref, stream: x, ctm: mul(matrix, gs.ctm), layer: groupName(context, x.dict.get(N('OC'))) || layer() });
        break;
      }
      default: break;
    }
  }
  return ops;
}

// ── Listing ───────────────────────────────────────────────────────────────

/**
 * The page's vector content as objects.
 * @param {import('pdf-lib').PDFDocument} pdf
 * @param {number} pageIndex 0-based
 * @param {{extraRotation?: number, forms?: boolean}} [opts] extraRotation: the
 *   view rotation the app adds on top of /Rotate
 * @returns {{objects: object[]}}
 */
export function listPageObjects(pdf, pageIndex, opts = {}) {
  const page = pdf.getPages()[pageIndex];
  if (!page) fail('PAGE_OBJECTS_NO_PAGE', `no page ${pageIndex + 1}`);
  const context = pdf.context;
  const S = pageSpaceMatrix(page, opts.extraRotation || 0);
  const toApp = ([x, y]) => { const p = apply(S, x, y); return [round(p[0]), round(p[1])]; };
  const ctx = { context, fontCache: new Map() };
  const objects = [];
  const visitIn = (bytes, resources, ctm, prefix, depth, seen, startLayer) => {
    walk(ctx, bytes, resources, ctm, {
      path(p) {
        const subpaths = p.subpaths.map((sp, k) => ({
          index: k, closed: !!sp.closed,
          segments: sp.segs.map(([q, r]) => [...toApp(q), ...toApp(r)]),
        })).filter((sp) => sp.segments.length);
        if (!subpaths.length) return;
        objects.push({
          id: `${prefix}p:${p.op}`, kind: 'path', paint: p.paint,
          stroke: /^[SsBb]/.test(p.paint), fill: /^[fFBb]/.test(p.paint), clip: p.clip !== null, layer: p.layer,
          lineWidth: round(p.lw * scaleAlong(p.ctm)), subpaths, bbox: bboxOfSegs(subpaths),
        });
      },
      text(t) {
        const quad = t.quad.map(toApp);
        objects.push({ id: `${prefix}t:${t.op}`, kind: 'text', show: t.kind, text: t.text, layer: t.layer, quad, bbox: bboxOfPts(quad), knownWidths: t.known });
      },
      form(f) {
        if (opts.forms === false || depth >= MAX_FORM_DEPTH) return;
        const tag = f.ref instanceof PDFRef ? f.ref.tag : null;
        if (tag && seen.has(tag)) return;
        let b;
        try { b = streamBytes(f.stream); } catch { return; }
        const fres = get(context, f.stream, 'Resources');
        const next = new Set(seen); if (tag) next.add(tag);
        visitIn(b, fres instanceof PDFDict ? fres : resources, f.ctm, `${prefix}x${f.op}/`, depth + 1, next, f.layer);
      },
    }, startLayer);
  };
  const list = contentStreams(context, page);
  let bytes;
  try { bytes = concatBytes(list.map((x) => streamBytes(x.stream))); } catch (e) { fail('PAGE_OBJECTS_CONTENT', `content cannot be decoded (${e?.message || e})`); }
  const res = page.node.Resources();
  visitIn(bytes, res instanceof PDFDict ? res : null, IDENTITY.slice(), '', 0, new Set(), null);
  return { objects };
}

/**
 * The painted subpaths and the form placements of a page, for counting parts
 * (quantities/drawing-parts.js). `visit.subpath({ chords, segments, layer })`
 * gets every painted subpath in app page space; `chords` are its straight
 * segments and the control polygons of its curves. `visit.form({ key, layer,
 * box })` gets every form placement and may return an object with its own
 * `subpath` to receive what is inside.
 */
export function visitPageParts(pdf, pageIndex, visit, opts = {}) {
  const page = pdf.getPages()[pageIndex];
  if (!page) fail('PAGE_OBJECTS_NO_PAGE', `no page ${pageIndex + 1}`);
  const context = pdf.context;
  const S = pageSpaceMatrix(page, opts.extraRotation || 0);
  const toApp = (p) => apply(S, p[0], p[1]);
  const lines = (list) => list.map(([a, b]) => [...toApp(a), ...toApp(b)]);
  const ctx = { context, fontCache: new Map() };
  const run = (bytes, resources, ctm, target, depth, seen, startLayer) => walk(ctx, bytes, resources, ctm, {
    path(p) {
      for (const sp of p.subpaths) if (sp.segs.length) target.subpath({ chords: lines(sp.chords), segments: lines(sp.segs), layer: p.layer });
    },
    form(f) {
      if (depth >= MAX_FORM_DEPTH || seen.has(f.stream)) return;
      const box = numbers(context, get(context, f.stream, 'BBox'));
      const corners = box?.length === 4
        ? [[box[0], box[1]], [box[2], box[1]], [box[2], box[3]], [box[0], box[3]]].map(([x, y]) => toApp(apply(f.ctm, x, y))) : null;
      const inside = target.form?.({ key: f.ref instanceof PDFRef ? f.ref.tag : `direct ${f.op}`, layer: f.layer, box: corners ? bboxOfPts(corners) : null });
      let b;
      try { b = streamBytes(f.stream); } catch { return; }
      const fres = get(context, f.stream, 'Resources');
      run(b, fres instanceof PDFDict ? fres : resources, f.ctm, inside || target, depth + 1, new Set(seen).add(f.stream), f.layer);
    },
  }, startLayer);
  let bytes;
  try { bytes = concatBytes(contentStreams(context, page).map((x) => streamBytes(x.stream))); } catch (e) { fail('PAGE_OBJECTS_CONTENT', `content cannot be decoded (${e?.message || e})`); }
  const res = page.node.Resources();
  run(bytes, res instanceof PDFDict ? res : null, IDENTITY.slice(), visit, 0, new Set(), null);
}

const round = (v) => Math.round(v * 1000) / 1000;
const scaleAlong = (M) => Math.sqrt(Math.abs(M[0] * M[3] - M[1] * M[2])) || 1;
function bboxOfPts(pts) {
  const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
  return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
}
function bboxOfSegs(subpaths) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const sp of subpaths) for (const [a, b, c, d] of sp.segments) {
    x0 = Math.min(x0, a, c); y0 = Math.min(y0, b, d); x1 = Math.max(x1, a, c); y1 = Math.max(y1, b, d);
  }
  return [x0, y0, x1, y1];
}

// ── Removing ──────────────────────────────────────────────────────────────

/**
 * Parse a selection into a tree per content level:
 * { here: Map<op, {whole, subpaths:Set}>, forms: Map<doOp, tree> }
 */
function selectionTree(selection) {
  const root = { here: new Map(), forms: new Map() };
  for (const s of selection || []) {
    const id = String(s?.id || '');
    const parts = id.split('/');
    let node = root;
    for (const part of parts.slice(0, -1)) {
      const m = /^x(\d+)$/.exec(part);
      if (!m) fail('PAGE_OBJECTS_BAD_ID', id);
      const k = Number(m[1]);
      if (!node.forms.has(k)) node.forms.set(k, { here: new Map(), forms: new Map() });
      node = node.forms.get(k);
    }
    const m = /^([pt]):(\d+)$/.exec(parts[parts.length - 1]);
    if (!m) fail('PAGE_OBJECTS_BAD_ID', id);
    const op = Number(m[2]);
    if (node.here.has(op) && node.here.get(op).kind !== m[1]) fail('PAGE_OBJECTS_NOT_FOUND', id);
    const e = node.here.get(op) || { kind: m[1], whole: false, subpaths: new Set(), move: null };
    if (s.move) {
      const dx = Number(s.move.dx), dy = Number(s.move.dy);
      if (!Number.isFinite(dx) || !Number.isFinite(dy)) fail('PAGE_OBJECTS_BAD_MOVE', id);
      if (e.whole || e.subpaths.size) fail('PAGE_OBJECTS_BAD_MOVE', `${id}: an object is moved or removed, not both`);
      e.move = { dx, dy };
    } else {
      if (e.move) fail('PAGE_OBJECTS_BAD_MOVE', `${id}: an object is moved or removed, not both`);
      if (s.subpaths === undefined || s.subpaths === null) e.whole = true;
      else {
        // An empty list must not remove the whole path.
        if (m[1] !== 'p' || !Array.isArray(s.subpaths) || !s.subpaths.length) fail('PAGE_OBJECTS_BAD_ID', `${id}: subpaths`);
        for (const k of s.subpaths) {
          if (!Number.isInteger(k) || k < 0) fail('PAGE_OBJECTS_BAD_ID', `${id}: subpaths`);
          e.subpaths.add(k);
        }
      }
    }
    node.here.set(op, e);
  }
  return root;
}

const latin1 = (bytes) => { let s = ''; for (const b of bytes) s += String.fromCharCode(b); return s; };

/**
 * Rewrite one content stream without the selected objects.
 * Returns { bytes, removed, forms: Map<doOp, {name, stream}> } or null when
 * nothing changed.
 */
function rewrite(ctx, bytes, resources, ctm, tree, depth, stats) {
  const { context } = ctx;
  const drop = new Map();       // op index -> replacement text ('' = drop)
  const paths = [], texts = [];
  const formsHere = [];
  const ops = walk(ctx, bytes, resources, ctm, {
    path(p) { if (tree.here.has(p.op)) paths.push(p); },
    text(t) { texts.push(t); },
    form(f) { if (tree.forms.has(f.op)) formsHere.push(f); },
  });
  const kinds = new Map([...paths.map((p) => [p.op, 'p']), ...texts.map((t) => [t.op, 't'])]);
  for (const [op, e] of tree.here) if (kinds.get(op) !== e.kind) fail('PAGE_OBJECTS_NOT_FOUND', `no object ${e.kind}:${op} (stale id?)`);
  for (const p of paths) for (const k of tree.here.get(p.op).subpaths) if (k >= p.subpaths.length) fail('PAGE_OBJECTS_NOT_FOUND', `no subpath ${k} in p:${p.op}`);
  const formOps = new Set(formsHere.map((f) => f.op));
  for (const op of tree.forms.keys()) if (!formOps.has(op)) fail('PAGE_OBJECTS_NOT_FOUND', `no form at operation ${op} (stale id?)`);

  // Paths: drop the construction and the paint, or only some subpaths.
  const raw = (i) => latin1(bytes.subarray(ops[i].s, ops[i].e));
  // A move in app page space as a translation in the user space of a CTM.
  const shift = (move, M) => {
    const SL = [ctx.S[0], ctx.S[1], ctx.S[2], ctx.S[3], 0, 0];
    const d = apply(invert(SL) || IDENTITY, move.dx, move.dy);
    const ML = invert([M[0], M[1], M[2], M[3], 0, 0]);
    if (!ML) fail('PAGE_OBJECTS_UNSUPPORTED', 'the object is drawn with a flat transform');
    const t = apply(ML, d[0], d[1]);
    return `1 0 0 1 ${fmtNum(t[0])} ${fmtNum(t[1])} cm`;
  };
  for (const p of paths) {
    const sel = tree.here.get(p.op);
    if (sel.move) {
      if (p.clip !== null) fail('PAGE_OBJECTS_UNSUPPORTED', 'a clipping path cannot be moved');
      drop.set(p.first, `q ${shift(sel.move, p.ctm)} ${raw(p.first)}`);
      drop.set(p.op, `${raw(p.op)} Q`);
      stats.moved++;
      continue;
    }
    const keep = sel.whole ? [] : p.subpaths.map((_, k) => k).filter((k) => !sel.subpaths.has(k));
    if (!sel.whole && keep.length === p.subpaths.length) continue;
    const allOps = [];
    for (let i = p.first; i < p.op; i++) if (CONSTRUCT.has(ops[i].op)) allOps.push(i);
    const keepOps = new Set(keep.flatMap((k) => p.subpaths[k].ops));
    // A subpath whose segments started without a moveto keeps nothing it can
    // stand on once earlier subpaths go: only remove it whole with the path.
    for (const i of allOps) if (!keepOps.has(i)) drop.set(i, '');
    if (p.clip !== null && keep.length) fail('PAGE_OBJECTS_UNSUPPORTED', 'part of a clipping path cannot be removed (the clip would change)');
    if (!keep.length) {
      // Nothing left to paint. A clipping path keeps its clip ("W n").
      drop.set(p.op, p.clip !== null ? 'n' : '');
      if (p.clip !== null) for (const i of allOps) drop.delete(i);   // the clip needs its geometry
    } else {
      // A kept subpath that was continued from an earlier (removed) one
      // without its own moveto needs one: give it the right start point.
      for (const k of keep) {
        const sp = p.subpaths[k];
        const firstOp = ops[sp.ops[0]];
        if (firstOp && firstOp.op !== 'm' && firstOp.op !== 're') fail('PAGE_OBJECTS_UNSUPPORTED', 'a kept subpath has no start point of its own');
      }
    }
    stats.paths += sel.whole ? 1 : 0;
    stats.subpaths += sel.whole ? p.subpaths.length : p.subpaths.length - keep.length;
  }

  // Text: each removed show operation keeps the position for what follows.
  // Does text later on the same line depend on the advance of `t`?
  const textByOp = new Map(texts.map((t) => [t.op, t]));
  const isDependedOn = (t) => {
    for (let i = t.op + 1; i < ops.length; i++) {
      const op = ops[i].op;
      if (SHOW.has(op) && op !== "'" && op !== '"') {
        // Also removed: keep looking.
        const later = tree.here.get(i);
        if (textByOp.has(i) && later && !later.move) continue;
        return true;
      }
      if (LINE_OPS.has(op)) return false;
    }
    return false;
  };
  for (const t of texts) {
    if (!tree.here.has(t.op)) continue;
    const selT = tree.here.get(t.op);
    if (selT.move) {
      // Shown in a text object of its own, moved; then the text matrices are
      // put back as they would be after it, for what follows.
      if (t.tr >= 4) fail('PAGE_OBJECTS_UNSUPPORTED', 'clipping text cannot be moved');
      if (!t.known && isDependedOn(t)) fail('PAGE_OBJECTS_FONT_UNKNOWN', `the widths of the font are unknown (operation ${t.op})`);
      const o = ops[t.op];
      let pre = '', show = raw(t.op);
      if (o.op === "'" || o.op === '"') {
        const n = nums(o.operands);
        pre = o.op === '"' ? `${fmtNum(n[0] ?? 0)} Tw ${fmtNum(n[1] ?? 0)} Tc T* ` : 'T* ';
        if (!t.str) fail('PAGE_OBJECTS_UNSUPPORTED', 'text operation without a string');
        show = `${ser(t.str)} Tj`;
      }
      const tmAfter = mul([1, 0, 0, 1, t.adv, 0], t.startTm);
      const inv = invert(t.tlm);
      const R = inv ? mul(tmAfter, inv) : null;
      if (!R || Math.abs(R[5]) > 1e-6 || Math.abs(R[0] - 1) > 1e-6 || Math.abs(R[3] - 1) > 1e-6) fail('PAGE_OBJECTS_UNSUPPORTED', 'the text position after the run cannot be restored');
      const back = Math.abs(R[4]) > 1e-9
        ? (t.fs && t.th ? ` [${fmtNum((-R[4] / (t.fs * t.th)) * 1000)}] TJ` : fail('PAGE_OBJECTS_UNSUPPORTED', 'zero font size'))
        : '';
      const mtx = (M) => M.map(fmtNum).join(' ');
      drop.set(t.op, `${pre}ET q ${shift(selT.move, t.ctm)} BT ${mtx(t.startTm)} Tm ${show} ET Q BT ${mtx(t.tlm)} Tm${back}`);
      stats.moved++;
      continue;
    }
    const dependent = isDependedOn(t);
    if (dependent && !t.known) fail('PAGE_OBJECTS_FONT_UNKNOWN', `the widths of the font are unknown (operation ${t.op})`);
    const adj = dependent && t.fs && t.th ? `[${fmtNum((-t.adv / (t.fs * t.th)) * 1000)}] TJ` : '';
    const o = ops[t.op];
    if (o.op === "'") drop.set(t.op, `T*${adj ? ` ${adj}` : ''}`);
    else if (o.op === '"') { const n = nums(o.operands); drop.set(t.op, `${fmtNum(n[0] ?? 0)} Tw ${fmtNum(n[1] ?? 0)} Tc T*${adj ? ` ${adj}` : ''}`); }
    else drop.set(t.op, adj);
    stats.texts++;
  }

  // Forms: rewrite a copy of each one that loses something.
  const newForms = new Map();
  for (const f of formsHere) {
    if (depth >= MAX_FORM_DEPTH) fail('PAGE_OBJECTS_UNSUPPORTED', 'forms nested too deeply');
    let b;
    try { b = streamBytes(f.stream); } catch (e) { fail('PAGE_OBJECTS_CONTENT', `form content cannot be decoded (${e?.message || e})`); }
    const fres = get(context, f.stream, 'Resources');
    const r = rewrite(ctx, b, fres instanceof PDFDict ? fres : resources, f.ctm, tree.forms.get(f.op), depth + 1, stats);
    if (!r) continue;
    const dict = f.stream.dict.clone(context);
    dict.delete(N('Filter')); dict.delete(N('DecodeParms')); dict.delete(N('Length'));
    let fresOut = fres instanceof PDFDict ? fres : null;
    if (r.forms.size) fresOut = withForms(context, fresOut || resources, r.forms);
    if (fresOut) dict.set(N('Resources'), fresOut);
    const stream = context.flateStream(r.bytes, Object.fromEntries([...dict.entries()].map(([k, v]) => [k.decodeText(), v])));
    const name = `OPSObj${ctx.stempel}x${ctx.counter++}`;
    newForms.set(f.op, { name, ref: context.register(stream) });
    drop.set(f.op, `${ser(new Name(name))} Do`);
    stats.forms++;
  }

  if (!drop.size) return null;
  let s = '';
  let last = 0;
  for (let i = 0; i < ops.length; i++) {
    if (!drop.has(i)) continue;
    s += latin1(bytes.subarray(last, ops[i].s));
    const rep = drop.get(i);
    if (rep) s += ` ${rep} `;
    last = ops[i].e;
  }
  s += latin1(bytes.subarray(last));
  return { bytes: bytesOf(s), forms: newForms };
}

function withForms(context, resources, forms) {
  const res = resources instanceof PDFDict ? resources.clone(context) : context.obj({});
  const old = get(context, res, 'XObject');
  const xo = old instanceof PDFDict ? old.clone(context) : context.obj({});
  for (const { name, ref } of forms.values()) xo.set(N(name), ref);
  res.set(N('XObject'), xo);
  return res;
}

/**
 * Remove objects from a page.
 * @param {import('pdf-lib').PDFDocument} pdf (changed in place)
 * @param {number} pageIndex 0-based
 * @param {{id: string, subpaths?: number[]}[]} selection ids from listPageObjects
 * @returns {{paths: number, subpaths: number, texts: number, forms: number}}
 */
export function removePageObjects(pdf, pageIndex, selection, opts = {}) {
  return editPageObjects(pdf, pageIndex, selection, opts);
}

/**
 * Move objects on a page: [{ id, dx, dy }] with the move in app page space
 * (points, x to the right, y down as shown). Whole objects only.
 * @returns {{moved: number, forms: number}}
 */
export function movePageObjects(pdf, pageIndex, moves, opts = {}) {
  if (!Array.isArray(moves) || !moves.length) fail('PAGE_OBJECTS_NOTHING', 'nothing selected');
  const st = editPageObjects(pdf, pageIndex, moves.map((m) => ({ id: m?.id, move: { dx: m?.dx, dy: m?.dy } })), opts);
  return { moved: st.moved, forms: st.forms };
}

function editPageObjects(pdf, pageIndex, selection, opts = {}) {
  const page = pdf.getPages()[pageIndex];
  if (!page) fail('PAGE_OBJECTS_NO_PAGE', `no page ${pageIndex + 1}`);
  if (!Array.isArray(selection) || !selection.length) fail('PAGE_OBJECTS_NOTHING', 'nothing selected');
  const context = pdf.context;
  const tree = selectionTree(selection);
  const ctx = { context, fontCache: new Map(), counter: 1, stempel: Date.now().toString(36), S: pageSpaceMatrix(page, opts.extraRotation || 0) };
  const stats = { paths: 0, subpaths: 0, texts: 0, forms: 0, moved: 0 };
  const list = contentStreams(context, page);
  let bytes;
  try { bytes = concatBytes(list.map((x) => streamBytes(x.stream))); } catch (e) { fail('PAGE_OBJECTS_CONTENT', `content cannot be decoded (${e?.message || e})`); }
  const res = page.node.Resources();
  const r = rewrite(ctx, bytes, res instanceof PDFDict ? res : null, IDENTITY.slice(), tree, 0, stats);
  if (!r) return stats;
  page.node.set(N('Contents'), context.register(context.flateStream(r.bytes)));
  if (r.forms.size) page.node.set(N('Resources'), withForms(context, res, r.forms));
  return stats;
}

/** Bytes in, bytes out (for the app and for tests). */
export async function removePageObjectsFromBytes(bytes, pageIndex, selection) {
  const { PDFDocument } = await import('pdf-lib');
  const pdf = await PDFDocument.load(bytes, { updateMetadata: false });
  const stats = removePageObjects(pdf, pageIndex, selection);
  return { bytes: new Uint8Array(await pdf.save()), stats };
}

export async function movePageObjectsFromBytes(bytes, pageIndex, moves) {
  const { PDFDocument } = await import('pdf-lib');
  const pdf = await PDFDocument.load(bytes, { updateMetadata: false });
  const stats = movePageObjects(pdf, pageIndex, moves);
  return { bytes: new Uint8Array(await pdf.save()), stats };
}
