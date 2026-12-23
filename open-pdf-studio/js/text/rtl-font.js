// Een lettertype voor rechts-naar-links tekst (#1607).
//
// De meegeleverde fonts hebben geen Arabisch of Hebreeuws, en het originele
// subsetfont van de pagina kan niet opnieuw gevormd worden. Daarom een
// geïnstalleerd lettertype (desktop; de webversie kan er geen lezen, dan wordt
// de bewerking geweigerd). Een lettertype telt alleen mee als het elk teken
// heeft én elke gevormde glyf een eigen tekencode in zijn cmap: anders schrijft
// pdf-lib een ToUnicode zonder die glyfen en is de tekst niet meer te zoeken of
// te kopiëren.

import { zoekSysteemFont, leesBytes, subsetTag } from '../pdf/saver/systeem-fonts.js';
import { laadFontkit } from '../pdf/saver/ocr-text-layer.js';
import { OntbrekendeGlyfenFout } from './glyf-dekking.js';

const SANS = ['Arial', 'Tahoma', 'DejaVu Sans', 'Noto Sans Arabic', 'Noto Sans Hebrew', 'Segoe UI', 'Times New Roman'];
const SERIF = ['Times New Roman', 'DejaVu Serif', ...SANS];

async function systeemBron(familie, vet, cursief) {
  const r = await zoekSysteemFont(familie, vet, cursief);
  if (!r?.insluitbaar || !r.pad) return null;
  return { sleutel: `${r.pad}|${r.gezicht ?? 0}`, subset: r.subset !== false, laad: () => leesBytes(r.pad, r.gezicht ?? 0) };
}

let bron = systeemBron;
const geladen = new Map();   // sleutel -> Promise<{ bytes, glyphs, bekend }>
const ingebed = new WeakMap();

/** Alleen voor tests en proeven: waar de lettertypebestanden vandaan komen. */
export function zetRtlFontBron(nieuw) {
  bron = nieuw || systeemBron;
  geladen.clear();
}

async function laad(b) {
  if (!geladen.has(b.sleutel)) {
    geladen.set(b.sleutel, (async () => {
      const bytes = await b.laad();
      const fontkit = await laadFontkit();
      const glyphs = fontkit.create(bytes);
      if (glyphs.fonts) throw new Error('font collection');
      const bekend = new Set(glyphs.characterSet.map(cp => glyphs.glyphForCodePoint(cp).id));
      return { bytes, glyphs, bekend };
    })());
  }
  return geladen.get(b.sleutel);
}

function ontbrekend(font, tekst) {
  return [...new Set([...tekst].filter(c => c.trim() && !font.glyphs.hasGlyphForCodePoint(c.codePointAt(0))))];
}

function bruikbaar(font, tekst) {
  if (ontbrekend(font, tekst).length) return false;
  return font.glyphs.layout(tekst).glyphs.every(g => g.id !== 0 && font.bekend.has(g.id));
}

/**
 * Het eerste bruikbare lettertype voor `tekst`.
 * @param {{ familie?: string, vet?: boolean, cursief?: boolean }} [stijl]
 *        familie: Helvetica, TimesRoman of Courier
 * @returns {Promise<null | { bytes, glyphs, sleutel: string, subset: boolean }>}
 */
export async function zoekRtlFont(tekst, { familie = 'Helvetica', vet = false, cursief = false } = {}) {
  for (const naam of /times/i.test(familie) ? SERIF : SANS) {
    try {
      const b = await bron(naam, vet, cursief);
      if (!b) continue;
      const font = await laad(b);
      if (bruikbaar(font, tekst)) return { ...font, sleutel: b.sleutel, subset: b.subset };
    } catch (e) {
      console.warn(`[text-edits] lettertype ${naam} niet bruikbaar:`, e?.message || e);
    }
  }
  return null;
}

/** Het lettertype voor `tekst`, ingebed in `pdfDocLib`; gooit als er geen is. */
export async function embedRtlFont(pdfDocLib, tekst, stijl) {
  const gevonden = await zoekRtlFont(tekst, stijl);
  if (!gevonden) throw new OntbrekendeGlyfenFout([...tekst].filter(c => c.trim() && c.codePointAt(0) > 0x7F));
  let perDoc = ingebed.get(pdfDocLib);
  if (!perDoc) { perDoc = new Map(); ingebed.set(pdfDocLib, perDoc); }
  if (!perDoc.has(gevonden.sleutel)) {
    pdfDocLib.registerFontkit(await laadFontkit());
    const ps = String(gevonden.glyphs.postscriptName || 'Font').replace(/[^A-Za-z0-9-]/g, '') || 'Font';
    const variabel = !!gevonden.glyphs.directory?.tables?.fvar;
    perDoc.set(gevonden.sleutel, pdfDocLib.embedFont(gevonden.bytes, variabel || !gevonden.subset
      ? { subset: false, customName: ps }
      : { subset: true, customName: `${subsetTag(ps + perDoc.size)}+${ps}` }));
  }
  return perDoc.get(gevonden.sleutel);
}
