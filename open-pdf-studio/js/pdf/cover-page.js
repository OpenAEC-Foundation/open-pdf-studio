// A cover page in the house style for a merge (#1628): logo, title, the files,
// the date and the name of the company, in its colours and fonts.
import { PDFDocument, rgb } from 'pdf-lib';
import { accentColour, textColour } from '../core/house-style.js';
import { maakRapportTekst } from '../compare/change-report.js';
import { laadFontkit } from './saver/ocr-text-layer.js';

const colour = (hex) => rgb(...[1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255));

/** A font of the house style, with a check on the characters it has. */
async function ownFont(pdf, bytes) {
  if (!bytes) return null;
  try {
    const fontkit = await laadFontkit(), glyphs = fontkit.create(bytes);
    if (glyphs.fonts) return null;
    pdf.registerFontkit(fontkit);
    const font = await pdf.embedFont(bytes, { subset: !glyphs.directory?.tables?.fvar });
    return { font, has: (text) => Array.from(text).every((ch) => glyphs.hasGlyphForCodePoint(ch.codePointAt(0))) };
  } catch (e) {
    console.warn('[cover] font not used:', e?.message ?? e);
    return null;
  }
}

function wrap(text, max, width) {
  const lines = [];
  let line = '';
  for (const word of String(text).split(/\s+/).filter(Boolean)) {
    const next = line ? `${line} ${word}` : word;
    if (line && width(next) > max) { lines.push(line); line = word; } else line = next;
  }
  if (line) lines.push(line);
  return lines;
}

/**
 * @param {object} o  style (house-style.js), title, files (names), date (text),
 *   size [width, height] in points, logo { dataUrl, width, height } | null,
 *   fonts { heading, body } bytes, fallbackFonts for other scripts
 * @returns {Promise<Uint8Array>}
 */
export async function makeCoverPage({ style, title, files = [], date = '', size = [595.28, 841.89], logo = null, fonts = {}, fallbackFonts = [] }) {
  const pdf = await PDFDocument.create();
  const [w, h] = size;
  const page = pdf.addPage([w, h]);
  const base = await maakRapportTekst(pdf, fallbackFonts);
  const heading = await ownFont(pdf, fonts.heading), body = await ownFont(pdf, fonts.body);
  const writer = (own, bold) => ({
    width: (t, s) => (own?.has(t) ? own.font.widthOfTextAtSize(t, s) : base.width(t, s, bold)),
    draw: (t, x, y, s, color) => (own?.has(t) ? page.drawText(t, { x, y, size: s, font: own.font, color }) : base.draw(page, t, { x, y, size: s, bold, color })),
  });
  const head = writer(heading, true), text = writer(body, false);
  const fit = (t, s, max) => {
    if (text.width(t, s) <= max) return t;
    let chars = Array.from(t);
    while (chars.length > 1 && text.width(`${chars.join('')}...`, s) > max) chars = chars.slice(0, -1);
    return `${chars.join('')}...`;
  };

  // Everything grows with the sheet: an A1 cover looks like an A4 one.
  const u = Math.min(w, h) / 595.28, left = 64 * u, room = w - left - 48 * u;
  const accent = colour(accentColour(style) || '#d97706'), ink = colour(textColour(style) || '#36363e');
  page.drawRectangle({ x: 0, y: 0, width: 14 * u, height: h, color: accent });
  if (logo) {
    const png = await pdf.embedPng(logo.dataUrl);
    const k = Math.min((200 * u) / png.width, (80 * u) / png.height);
    page.drawImage(png, { x: left, y: h - 56 * u - png.height * k, width: png.width * k, height: png.height * k });
  }
  let y = h * 0.66;
  const big = 30 * u;
  for (const line of wrap(title, room, (t) => head.width(t, big)).slice(0, 4)) { head.draw(line, left, y, big, ink); y -= big * 1.25; }
  page.drawRectangle({ x: left, y: y + 8 * u, width: 72 * u, height: 3 * u, color: accent });
  y -= 24 * u;

  const small = 11 * u, step = 17 * u, bottom = 104 * u;
  const places = Math.max(0, Math.floor((y - bottom) / step));
  const shown = files.length > places ? files.slice(0, Math.max(0, places - 1)) : files;
  shown.forEach((name, i) => { text.draw(fit(`${i + 1}. ${name}`, small, room), left, y, small, ink); y -= step; });
  if (shown.length < files.length && places) text.draw(`+ ${files.length - shown.length}`, left, y, small, ink);

  if (date) text.draw(date, left, 72 * u, small, ink);
  head.draw(style.name, left, 54 * u, small, accent);
  return pdf.save();
}
