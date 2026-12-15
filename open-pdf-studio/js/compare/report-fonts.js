// Fonts for the Compare PDF report (#1431): the standard PDF font only has
// Latin letters, so a report with Japanese, Chinese, Korean, Cyrillic, ...
// text needs a real font. This finds font files that have the characters the
// report uses, from the same sources the saver uses for text boxes:
//   1. the bundled Noto Sans TC / SC (desktop; also what the OCR layer uses),
//   2. installed system fonts through the systeem_lettertype_* commands
//      (desktop only).
// The browser version has neither; it gets an empty list and the report
// prints a notice line instead of silent question marks.

import { loadBundledFontBytes, laadFontkit } from '../pdf/saver/ocr-text-layer.js';
import { zoekSysteemFont, leesBytes } from '../pdf/saver/systeem-fonts.js';
import { toWinAnsiText } from '../pdf/saver/pdf-text.js';
import { CJK_FONTS } from '../pdf/saver/cjk-fonts.js';

/** Installed families that cover the scripts the bundled fonts do not (Hangul, Cyrillic, Arabic, ...), per platform. */
export const SYSTEM_FAMILIES = Object.freeze([
  'Segoe UI', 'Yu Gothic', 'Microsoft YaHei', 'Malgun Gothic', 'Meiryo', 'Microsoft JhengHei',
  'Hiragino Sans', 'PingFang SC', 'Apple SD Gothic Neo', 'Arial Unicode MS',
  'Noto Sans CJK JP', 'Noto Sans', 'DejaVu Sans',
]);

/** The characters of the texts that the standard font cannot show. */
export function tekensZonderStandaardFont(teksten) {
  const out = new Set();
  for (const t of teksten || []) {
    if (typeof t !== 'string') continue;
    for (const ch of t) if (toWinAnsiText(ch) !== ch && toWinAnsiText(ch).includes('?')) out.add(ch.codePointAt(0));
  }
  return out;
}

/**
 * Font files that together cover as many of the missing characters as
 * possible. Empty when every character is Latin or no font is available.
 * @param {string[]} teksten every text the report shows
 * @param {{ bundeld?: (file:string)=>Promise<Uint8Array>, zoek?: Function, lees?: Function,
 *   families?: string[], bestanden?: string[] }} [opties] injectable for tests
 * @returns {Promise<Uint8Array[]>}
 */
export async function laadRapportFontBytes(teksten, {
  bundeld = loadBundledFontBytes,
  zoek = zoekSysteemFont,
  lees = leesBytes,
  families = SYSTEM_FAMILIES,
  bestanden = CJK_FONTS.map((f) => f.bestand),
} = {}) {
  const open = tekensZonderStandaardFont(teksten);
  if (!open.size) return [];
  const fontkit = await laadFontkit();
  const gekozen = [];
  const probeer = async (haal) => {
    if (!open.size) return;
    let bytes;
    try { bytes = await haal(); } catch (_) { return; }
    if (!bytes) return;
    bytes = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
    let glyphs;
    try { glyphs = fontkit.create(bytes); } catch (_) { return; }
    if (glyphs?.fonts) return;
    const gedekt = [...open].filter((cp) => glyphs.hasGlyphForCodePoint(cp));
    if (!gedekt.length) return;
    for (const cp of gedekt) open.delete(cp);
    gekozen.push(bytes);
  };
  for (const bestand of bestanden) await probeer(() => bundeld(bestand));
  for (const familie of families) {
    await probeer(async () => {
      const r = await zoek(familie, false, false);
      if (!r?.exact || !r.insluitbaar || !r.pad) return null;
      return lees(r.pad, r.gezicht ?? 0);
    });
  }
  return gekozen;
}
