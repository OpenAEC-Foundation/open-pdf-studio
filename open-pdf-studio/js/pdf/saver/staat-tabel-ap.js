// The appearance of a placed schedule table, drawn as the screen draws it
// (annotations/rendering.js, case 'scheduleTable'), so other programs, printing
// and flattening show the table and not an empty rectangle. Text is Helvetica
// (WinAnsi); characters outside it take the bundled fallback fonts.
//
// Only pdf-lib and pure modules: the saver and "copy without prices" use it.

import { PDFName, StandardFontEmbedder } from 'pdf-lib';
import { heeftNietWinAnsi, winAnsiLiteral } from './pdf-text.js';
import { isKleurCel } from '../../quantities/kleur-cel.js';

// The same measures as on screen.
const SIZE = 10;
const HEADER = 22;
const ROW = 18;
const IMAGE_ROW = 40;
const LEGACY_HEADERS = ['Label', 'Subject', 'Value', 'Unit', 'Pg'];
const LEGACY_AT = [0, 0.22, 0.42, 0.65, 0.82];

const isImage = (v) => typeof v === 'string' && v.startsWith('data:image');

/** What is drawn and how large, or null for a table with nothing to show. */
export function tableGeometry(ann) {
  if (Array.isArray(ann?.columns) && Array.isArray(ann.rows)) {
    const n = Math.max(1, ann.columns.length);
    const width = ann.width || Math.max(300, n * 90);
    const rows = ann.rows.map((r) => r || {});
    const rowH = rows.some((r) => !r.group && !r.total && Array.isArray(r.cells) && r.cells.some(isImage)) ? IMAGE_ROW : ROW;
    return {
      legacy: false, width, height: HEADER + rows.length * rowH, rowH, pad: 6,
      header: ann.columns, rows, at: Array.from({ length: n }, (_, i) => (i * width) / n), colW: width / n,
    };
  }
  const data = Array.isArray(ann?.scheduleData) ? ann.scheduleData : [];
  if (!data.length) return null;
  const width = ann.width || 400;
  return {
    legacy: true, width, height: HEADER + data.length * ROW, rowH: ROW, pad: 8,
    header: LEGACY_HEADERS, at: LEGACY_AT.map((f) => f * width), colW: width,
    rows: data.map((d) => ({
      cells: [d.label || d.type || '', d.subject || '', d.text || String(d.value || ''), d.unit || '', String(d.page || '')],
    })),
  };
}

/**
 * The /Rect of a table on its page.
 * @param {(x: number, y: number) => {x: number, y: number}} toPdf  view to PDF
 */
export function tableRect(ann, toPdf) {
  const g = tableGeometry(ann);
  if (!g) return null;
  const a = toPdf(ann.x, ann.y);
  const b = toPdf(ann.x + g.width, ann.y + g.height);
  return [Math.min(a.x, b.x), Math.min(a.y, b.y), Math.max(a.x, b.x), Math.max(a.y, b.y)];
}

// Table coordinates (x right, y down, from the top left corner) to the page,
// upright in the view of a page with this /Rotate.
function placement([x1, y1, x2, y2], rotate) {
  if (rotate === 90) return [0, 1, 1, 0, x1, y1];
  if (rotate === 180) return [-1, 0, 0, 1, x2, y1];
  if (rotate === 270) return [0, -1, -1, 0, x2, y2];
  return [1, 0, 0, -1, x1, y2];
}

const n = (v) => String(Math.round(v * 1000) / 1000 || 0);
const rgb = (hex) => {
  let h = hex.replace('#', '');
  if (h.length === 3) h = [...h].map((c) => c + c).join('');
  return [0, 2, 4].map((i) => n(parseInt(h.slice(i, i + 2), 16) / 255)).join(' ');
};
// Spaces and minus signs of number notations that WinAnsi does not have.
const plain = (s) => String(s ?? '').replace(/[\u2007\u2009\u202f]/g, '\u00a0').replace(/\u2212/g, '-')
  .replace(/[\u0000-\u001f]/g, ' ');

function writer(cjk) {
  const metrics = {
    Helv: StandardFontEmbedder.for('Helvetica'),
    HeBo: StandardFontEmbedder.for('Helvetica-Bold'),
  };
  const fallback = new Map();   // character -> {naam, font} | null
  const used = new Map();       // resource name -> ref of a fallback font
  const widths = new Map();

  async function glyph(ch, bold) {
    const base = bold ? 'HeBo' : 'Helv';
    if (!heeftNietWinAnsi(ch)) return { font: base, ch };
    if (!fallback.has(ch)) {
      const run = cjk ? (await cjk.runs(ch))[0] : null;
      fallback.set(ch, run ? { naam: run.naam, font: run.font } : null);
    }
    const f = fallback.get(ch);
    if (!f) return { font: base, ch: '?' };
    used.set(f.naam, f.font.ref);
    return { font: f.naam, ch, embedded: f.font };
  }
  const width = (g) => {
    const key = `${g.font}|${g.ch}`;
    if (!widths.has(key)) widths.set(key, (g.embedded || metrics[g.font]).widthOfTextAtSize(g.ch, SIZE));
    return widths.get(key);
  };

  /** The glyphs of a text cut to `max` wide with an ellipsis, as on screen. */
  async function fit(text, max, bold) {
    const glyphs = [];
    for (const ch of plain(text)) glyphs.push(await glyph(ch, bold));
    let total = glyphs.reduce((s, g) => s + width(g), 0);
    if (total <= max) return glyphs;
    const dots = await glyph('\u2026', bold);
    while (glyphs.length > 1 && total + width(dots) > max) total -= width(glyphs.pop());
    return [...glyphs, dots];
  }

  /** Operators that write glyphs with their baseline at (x, y), y downward. */
  function write(glyphs, x, y) {
    if (!glyphs.length) return '';
    let out = `BT 1 0 0 -1 ${n(x)} ${n(y)} Tm `;
    let i = 0;
    while (i < glyphs.length) {
      const { font, embedded } = glyphs[i];
      let run = '';
      while (i < glyphs.length && glyphs[i].font === font) run += glyphs[i++].ch;
      out += `/${font} ${SIZE} Tf ${embedded ? embedded.encodeText(run).toString() : `(${winAnsiLiteral(run)})`} Tj `;
    }
    return `${out}ET\n`;
  }

  return { fit, write, fonts: used };
}

async function embedImage(pdfDoc, url, embedPng) {
  const m = /^data:image\/(png|jpe?g);base64,(.+)$/s.exec(url);
  if (!m) return null;
  try {
    const bytes = Uint8Array.from(atob(m[2]), (c) => c.charCodeAt(0));
    if (m[1] !== 'png') return await pdfDoc.embedJpg(bytes);
    return embedPng ? await embedPng(bytes) : await pdfDoc.embedPng(bytes);
  } catch {
    return null;
  }
}

/**
 * Set /AP /N of a schedule table annotation.
 * @param {import('pdf-lib').PDFDocument} pdfDoc
 * @param {import('pdf-lib').PDFDict} dict  the annotation; its /Rect is `rect`
 * @param {object} ann  the table (columns and rows, or the older scheduleData)
 * @param {{rect: number[], rotate?: number, opacity?: number, cjk?: object,
 *   embedPng?: (bytes: Uint8Array) => Promise<object>}} options
 * @returns {Promise<boolean>} false for a table with nothing to show
 */
export async function setTableAppearance(pdfDoc, dict, ann, { rect, rotate = 0, opacity = 1, cjk = null, embedPng = null }) {
  const g = tableGeometry(ann);
  if (!g) return false;
  const context = pdfDoc.context;
  const text = writer(cjk);
  const images = new Map();     // data url -> {name, image} | null
  const { width, height, rowH, pad, at, colW } = g;
  const fill = (color, x, y, w, h) => `${rgb(color)} rg ${n(x)} ${n(y)} ${n(w)} ${n(h)} re f\n`;
  const line = (color, w, x1, y1, x2, y2) => `${rgb(color)} RG ${n(w)} w ${n(x1)} ${n(y1)} m ${n(x2)} ${n(y2)} l S\n`;
  const box = (color, w, x, y, bw, bh) => `${rgb(color)} RG ${n(w)} w ${n(x)} ${n(y)} ${n(bw)} ${n(bh)} re S\n`;
  const black = '0 0 0 rg\n';
  const baseline = (top, h) => top + h / 2 + 3.5;

  let c = `q ${placement(rect, ((rotate % 360) + 360) % 360).map(n).join(' ')} cm\n`;
  if (opacity < 1) c += '/GS gs\n';
  c += `0 0 ${n(width)} ${n(height)} re W n\n`;
  c += fill('#ffffff', 0, 0, width, height);
  c += fill('#f0f0f0', 0, 0, width, HEADER);
  if (g.legacy) c += box('#999999', 0.5, 0, 0, width, HEADER);
  c += `${rgb('#333333')} rg\n`;
  const cellWidth = (i) => (g.legacy ? (at[i + 1] ?? width) - at[i] : colW);
  for (let i = 0; i < at.length; i++) {
    c += text.write(await text.fit(g.header[i] ?? '', cellWidth(i) - pad * 2, true), at[i] + pad, baseline(0, HEADER));
  }

  for (let r = 0; r < g.rows.length; r++) {
    const row = g.rows[r];
    const top = HEADER + r * rowH;
    if (row.group) c += fill('#eef2f7', 0, top, width, rowH);
    else if (row.total) c += fill(row.grand ? '#e6e6e6' : '#f4f4f4', 0, top, width, rowH);
    else if (r % 2 === 1) c += fill('#f8f8f8', 0, top, width, rowH);
    c += line('#dddddd', 0.5, 0, top + rowH, width, top + rowH);
    const bold = !!(row.total || row.group);
    const cells = Array.isArray(row.cells) ? row.cells : [];
    if (row.group) {
      c += black + text.write(await text.fit(cells[0] ?? '', width - pad * 2, true), pad, baseline(top, rowH));
      continue;
    }
    for (let i = 0; i < at.length; i++) {
      const raw = cells[i];
      const x = at[i];
      if (isImage(raw)) {
        if (!images.has(raw)) {
          const image = await embedImage(pdfDoc, raw, embedPng);
          images.set(raw, image ? { name: `Im${images.size + 1}`, image } : null);
        }
        const hit = images.get(raw);
        if (hit) {
          const s = Math.min((colW - pad * 2) / hit.image.width, (rowH - 6) / hit.image.height, 1);
          const w = hit.image.width * s, h = hit.image.height * s;
          c += `q ${n(w)} 0 0 ${n(-h)} ${n(x + (colW - w) / 2)} ${n(top + (rowH - h) / 2 + h)} cm /${hit.name} Do Q\n`;
        } else {
          // A format that cannot be embedded: a grey box in its place.
          c += fill('#dddddd', x + pad, top + 3, Math.max(0, colW - pad * 2), rowH - 6);
        }
        continue;
      }
      const value = raw != null ? String(raw) : '';
      if (!row.total && !g.legacy && isKleurCel(value)) {
        const h = Math.min(10, rowH - 6), w = Math.min(28, colW - pad * 2);
        const y = top + (rowH - h) / 2;
        c += fill(value.trim(), x + pad, y, w, h) + box('#888888', 0.5, x + pad, y, w, h);
        continue;
      }
      c += black + text.write(await text.fit(value, cellWidth(i) - pad * 2, bold), x + pad, baseline(top, rowH));
    }
  }
  if (!g.legacy) {
    for (let i = 1; i < at.length; i++) c += line('#e6e6e6', 0.5, at[i], 0, at[i], height);
  }
  c += box('#999999', 1, 0.5, 0.5, width - 1, height - 1);
  c += 'Q\n';

  const fonts = {
    Helv: context.obj({ Type: 'Font', Subtype: 'Type1', BaseFont: 'Helvetica', Encoding: 'WinAnsiEncoding' }),
    HeBo: context.obj({ Type: 'Font', Subtype: 'Type1', BaseFont: 'Helvetica-Bold', Encoding: 'WinAnsiEncoding' }),
  };
  for (const [name, ref] of text.fonts) fonts[name] = ref;
  const resources = { Font: context.obj(fonts) };
  const xobjects = [...images.values()].filter(Boolean);
  if (xobjects.length) resources.XObject = context.obj(Object.fromEntries(xobjects.map((i) => [i.name, i.image.ref])));
  if (opacity < 1) resources.ExtGState = context.obj({ GS: context.obj({ Type: 'ExtGState', ca: opacity, CA: opacity }) });
  const [x1, y1, x2, y2] = rect;
  const stream = context.flateStream(c, {
    Type: 'XObject', Subtype: 'Form', BBox: [x1, y1, x2, y2], Matrix: [1, 0, 0, 1, -x1, -y1],
    Resources: context.obj(resources),
  });
  dict.set(PDFName.of('AP'), context.obj({ N: context.register(stream) }));
  return true;
}
