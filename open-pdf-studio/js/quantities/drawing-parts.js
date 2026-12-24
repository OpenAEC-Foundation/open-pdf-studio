// Count parts in the drawing itself (#1341): blocks and shapes that occur more
// than once, per layer.
//
// - block: a form drawn in several places (how a CAD export keeps a block).
//   What is in it counts as one part.
// - shape: loose linework that hangs together: subpaths on one layer whose end
//   points meet, or that lie inside one another. A drawing without forms has
//   its doors and sockets like that.
//
// Two parts are the same when they are on the same layer and one is a moved,
// rotated or mirrored copy of the other. The comparison uses only what such a
// copy keeps: the lengths of the lines and their distances to the middle. A
// block that some placements draw loose is counted with the others.
//
// Pure: pdf-lib through page-objects.js only.

import { visitPageParts } from '../pdf/page-objects.js';

const JOIN = 0.6;            // pt: end points this close belong together
const SAME = 0.35;           // pt: tolerance on lengths and distances
const MIN_SIZE = 1.5;        // pt: smaller is a dot or a dash
const MAX_SHARE = 0.4;       // of the longest page side: larger is not a part
const CELL = 24;             // pt: grid for shapes inside one another
const MAX_PER_CELL = 300;    // a denser cell is a hatch, not a set of parts
export const MAX_ROWS = 1000;

const NONE = '\u0000';
const boxOf = (segments, box = [Infinity, Infinity, -Infinity, -Infinity]) => {
  for (const [a, b, c, d] of segments) {
    if (Math.min(a, c) < box[0]) box[0] = Math.min(a, c);
    if (Math.min(b, d) < box[1]) box[1] = Math.min(b, d);
    if (Math.max(a, c) > box[2]) box[2] = Math.max(a, c);
    if (Math.max(b, d) > box[3]) box[3] = Math.max(b, d);
  }
  return box;
};
const sizeOf = (b) => Math.max(b[2] - b[0], b[3] - b[1]);

/** What a moved, rotated or mirrored copy keeps, or null for a loose line. */
function featuresOf(chords) {
  const list = chords.map(([a, b, c, d]) => [Math.hypot(c - a, d - b), (a + c) / 2, (b + d) / 2]).filter((x) => x[0] > 0.05);
  if (list.length < 2) return null;
  let total = 0, mx = 0, my = 0;
  for (const [l, x, y] of list) { total += l; mx += l * x; my += l * y; }
  mx /= total; my /= total;
  const lengths = list.map((x) => x[0]).sort((a, b) => a - b);
  const distances = list.map((x) => Math.hypot(x[1] - mx, x[2] - my)).sort((a, b) => a - b);
  if (distances[distances.length - 1] < 0.1) return null;
  return { n: list.length, total, lengths, distances };
}

const alike = (a, b) => {
  for (let i = 0; i < a.n; i++) {
    if (Math.abs(a.lengths[i] - b.lengths[i]) > SAME || Math.abs(a.distances[i] - b.distances[i]) > SAME) return false;
  }
  return true;
};

/** Join the loose subpaths of one layer into shapes. */
function joinShapes(items, maxSize) {
  const small = items.filter((it) => sizeOf(it.box) <= maxSize);
  const parent = small.map((_, i) => i);
  const root = (i) => { while (parent[i] !== i) { parent[i] = parent[parent[i]]; i = parent[i]; } return i; };
  const join = (i, j) => { const a = root(i), b = root(j); if (a !== b) parent[b] = a; };
  // End points that meet.
  const points = new Map();
  small.forEach((it, i) => {
    for (const [x, y] of it.ends) {
      const cx = Math.floor(x / JOIN), cy = Math.floor(y / JOIN);
      for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) {
        const near = points.get(`${cx + dx},${cy + dy}`);
        if (near) for (const [j, px, py] of near) if (Math.hypot(px - x, py - y) <= JOIN) join(j, i);
      }
      const k = `${cx},${cy}`, here = points.get(k);
      // One entry per shape and place is enough: those already joined need no more.
      if (!here) points.set(k, [[i, x, y]]);
      else if (here.length < 8) here.push([i, x, y]);
    }
  });
  // Shapes inside one another.
  const cells = new Map();
  small.forEach((it, i) => {
    for (let x = Math.floor(it.box[0] / CELL); x <= Math.floor(it.box[2] / CELL); x++) {
      for (let y = Math.floor(it.box[1] / CELL); y <= Math.floor(it.box[3] / CELL); y++) {
        const k = `${x},${y}`;
        if (cells.has(k)) cells.get(k).push(i); else cells.set(k, [i]);
      }
    }
  });
  small.forEach((it, i) => {
    const [x0, y0, x1, y1] = it.box;
    const cell = cells.get(`${Math.floor((x0 + x1) / 2 / CELL)},${Math.floor((y0 + y1) / 2 / CELL)}`);
    if (!cell || cell.length > MAX_PER_CELL) return;
    for (const j of cell) {
      const b = small[j].box;
      if (j !== i && b[0] <= x0 + JOIN && b[1] <= y0 + JOIN && b[2] >= x1 - JOIN && b[3] >= y1 - JOIN) join(j, i);
    }
  });
  const shapes = new Map();
  small.forEach((it, i) => {
    const r = root(i);
    if (!shapes.has(r)) shapes.set(r, { chords: [], box: [Infinity, Infinity, -Infinity, -Infinity] });
    const s = shapes.get(r);
    for (const c of it.chords) s.chords.push(c);
    boxOf([it.box], s.box);
  });
  return [...shapes.values()];
}

/** The parts of one page: [{ kind, layer, box, features }]. */
export function pageParts(pdf, pageIndex, { extraRotation = 0, repeatedForms = null } = {}) {
  const { width, height } = pdf.getPages()[pageIndex].getCropBox();
  const maxSize = Math.max(width, height) * MAX_SHARE;
  const loose = new Map(), blocks = [];
  const target = {
    subpath({ chords, segments, layer }) {
      const k = layer ?? NONE;
      if (!loose.has(k)) loose.set(k, []);
      const last = segments[segments.length - 1];
      const ends = chords.length > 12 ? [chords[0].slice(0, 2), last.slice(2)] : chords.flatMap(([a, b, c, d]) => [[a, b], [c, d]]);
      loose.get(k).push({ chords, box: boxOf(segments), ends });
    },
    form({ key, layer }) {
      if (repeatedForms && !repeatedForms.has(key)) return null;   // one placement: look inside
      const block = { chords: [], box: [Infinity, Infinity, -Infinity, -Infinity], layer };
      blocks.push(block);
      const inside = {
        subpath(s) {
          for (const c of s.chords) block.chords.push(c);
          boxOf(s.segments, block.box);
          block.layer ??= s.layer;
        },
        form: () => inside,
      };
      return inside;
    },
  };
  visitPageParts(pdf, pageIndex, target, { extraRotation });
  const parts = blocks.map((b) => ({ kind: 'block', layer: b.layer ?? null, box: b.box, chords: b.chords }));
  for (const [k, items] of loose) {
    for (const s of joinShapes(items, maxSize)) parts.push({ kind: 'shape', layer: k === NONE ? null : k, ...s });
  }
  return parts.flatMap(({ chords, ...p }) => {
    const size = p.box[2] >= p.box[0] ? sizeOf(p.box) : 0;
    if (size < MIN_SIZE || size > maxSize) return [];
    const features = featuresOf(chords);
    return features ? [{ ...p, features }] : [];
  });
}

/** Forms drawn at least twice on the given pages. */
function formsDrawnTwice(pdf, pageIndexes) {
  const counts = new Map();
  for (const i of pageIndexes) {
    const visit = { subpath() {}, form({ key }) { counts.set(key, (counts.get(key) || 0) + 1); return null; } };
    try { visitPageParts(pdf, i, visit); } catch { /* reported by the count itself */ }
  }
  return new Set([...counts].filter(([, n]) => n > 1).map(([k]) => k));
}

/**
 * Count the parts on the given pages.
 * @param {import('pdf-lib').PDFDocument} pdf
 * @param {number[]} pages 1-based
 * @param {{ rotationOf?: (page: number) => number, pause?: () => Promise<void>, minCount?: number }} [opts]
 *   pause: called between pages (keeps the window alive; may throw to stop)
 * @returns {Promise<{ rows: { id: string, kind: 'block'|'shape', layer: string|null, count: number,
 *   width: number, height: number, places: { page: number, bounds: object }[] }[], truncated: boolean }>}
 *   the largest number first; width and height in points, the longest side first
 */
export async function countDrawingParts(pdf, pages, { rotationOf = () => 0, pause = async () => {}, minCount = 2 } = {}) {
  const repeatedForms = formsDrawnTwice(pdf, pages.map((p) => p - 1));
  const groups = [], index = new Map();
  for (const page of pages) {
    await pause();
    for (const part of pageParts(pdf, page - 1, { extraRotation: rotationOf(page) || 0, repeatedForms })) {
      const f = part.features, bucket = Math.round(f.total);
      const key = (b) => `${part.layer ?? NONE}|${f.n}|${b}`;
      let group = null;
      for (const b of [bucket, bucket - 1, bucket + 1]) {
        group = index.get(key(b))?.find((g) => alike(g.features, f));
        if (group) break;
      }
      const [x0, y0, x1, y1] = part.box;
      if (!group) {
        group = { kind: part.kind, layer: part.layer, features: f, size: [x1 - x0, y1 - y0].sort((a, b) => b - a), places: [] };
        groups.push(group);
        if (index.has(key(bucket))) index.get(key(bucket)).push(group); else index.set(key(bucket), [group]);
      }
      if (part.kind === 'block') group.kind = 'block';
      group.places.push({ page, bounds: { x: x0, y: y0, width: x1 - x0, height: y1 - y0 } });
    }
  }
  const found = groups.filter((g) => g.places.length >= minCount)
    .sort((a, b) => b.places.length - a.places.length || String(a.layer ?? '').localeCompare(String(b.layer ?? '')));
  return {
    rows: found.slice(0, MAX_ROWS).map((g, i) => ({
      id: `part-${i + 1}`, kind: g.kind, layer: g.layer, count: g.places.length, width: g.size[0], height: g.size[1], places: g.places,
    })),
    truncated: found.length > MAX_ROWS,
  };
}
