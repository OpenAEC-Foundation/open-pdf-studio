// Fonts for the Compare PDF report (#1431): the standard PDF font only has
// Latin letters, so a report with Japanese, Chinese, Korean, Cyrillic, ...
// text needs a real font. This finds font files that have the characters the
// report uses, from the same sources the saver uses for text boxes:
//   1. the bundled Noto Sans TC / SC (desktop; also what the OCR layer uses),
//   2. installed system fonts through the systeem_lettertype_* commands
//      (desktop only).
// The order follows the script of the text and the interface language
// (rapportFontVolgorde): Han characters look different in Japanese, Chinese
// and Korean fonts, so Japanese text must reach an installed Japanese font
// before the bundled Chinese ones.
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
  'Noto Sans CJK JP', 'Noto Sans CJK KR', 'Noto Sans', 'DejaVu Sans',
]);

/** Installed families with Japanese letterforms (kanji in their Japanese shapes), best first. */
export const JA_FAMILIES = Object.freeze(['Yu Gothic', 'Meiryo', 'Noto Sans CJK JP', 'Hiragino Sans']);
/** Installed families with Korean letterforms. */
export const KO_FAMILIES = Object.freeze(['Malgun Gothic', 'Apple SD Gothic Neo', 'Noto Sans CJK KR']);

const KANA = /[\u3040-\u30ff\u31f0-\u31ff\uff66-\uff9f]/;
const HANGUL = /[\u1100-\u11ff\u3130-\u318f\uac00-\ud7af\ua960-\ua97f\ud7b0-\ud7ff]/;

/** Interface language to script: 'ja', 'ko', 'zh-hant' (Traditional), 'zh-hans' (Simplified) or ''. */
function taalScript(taal) {
  const t = String(taal || '').toLowerCase().replace(/_/g, '-');
  if (t === 'ja' || t.startsWith('ja-')) return 'ja';
  if (t === 'ko' || t.startsWith('ko-')) return 'ko';
  if (t === 'zh' || t.startsWith('zh-')) return /^zh-(tw|hk|mo|hant)/.test(t) ? 'zh-hant' : 'zh-hans';
  return '';
}

/**
 * The order in which font sources are tried, by script of the text and the
 * interface language. Each source is { bundeld: file } or { familie }.
 *  - kana in the text, or interface `ja`: installed Japanese families first,
 *    then the bundled fonts;
 *  - Hangul in the text, or interface `ko`: installed Korean families first;
 *    (kana outweighs everything else, a Korean group follows when both occur);
 *  - interface zh / zh-CN / zh-Hans: bundled Simplified before Traditional;
 *    zh-TW / zh-HK / zh-Hant: Traditional before Simplified;
 *  - otherwise the bundled fonts (Traditional, Simplified), then the system list.
 * Limit: one order serves the whole report. A report that mixes languages (a
 * Japanese and a Chinese file name) shows the minority script in the forms of
 * the first font that has the characters, per character via the fallback.
 * @returns {Array<{bundeld?: string, familie?: string}>}
 */
export function rapportFontVolgorde(teksten, taal = '', { bestanden = CJK_FONTS.map((f) => f.bestand), families = SYSTEM_FAMILIES } = {}) {
  const alles = (teksten || []).filter((x) => typeof x === 'string').join('\n');
  const script = taalScript(taal);
  const kana = KANA.test(alles) || (script === 'ja' && !HANGUL.test(alles));
  const hangul = HANGUL.test(alles) || script === 'ko';
  const groepen = [];
  if (kana) groepen.push(JA_FAMILIES);
  if (hangul) groepen.push(KO_FAMILIES);
  const bundeld = [...bestanden];
  const sc = (b) => /SC/.test(b);
  if (!kana && !hangul && script === 'zh-hans') bundeld.sort((a, b) => sc(b) - sc(a));
  else if (!kana && !hangul && script === 'zh-hant') bundeld.sort((a, b) => sc(a) - sc(b));
  const uit = [];
  const gezien = new Set();
  const voeg = (bron, sleutel) => { if (!gezien.has(sleutel)) { gezien.add(sleutel); uit.push(bron); } };
  for (const groep of groepen) for (const f of groep) if (families.includes(f)) voeg({ familie: f }, `f:${f}`);
  for (const b of bundeld) voeg({ bundeld: b }, `b:${b}`);
  for (const f of families) voeg({ familie: f }, `f:${f}`);
  return uit;
}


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
 * A font is only read when characters are still open, so a font that covers
 * everything is the only one loaded. A collection (.ttc) is read as the one
 * face the Rust side extracts (systeem_lettertype_lezen), a standalone font.
 * @param {string[]} teksten every text the report shows
 * @param {{ bundeld?: (file:string)=>Promise<Uint8Array>, zoek?: Function, lees?: Function,
 *   families?: string[], bestanden?: string[], taal?: string }} [opties] injectable for tests;
 *   taal is the interface language (see rapportFontVolgorde)
 * @returns {Promise<Uint8Array[]>}
 */
export async function laadRapportFontBytes(teksten, {
  bundeld = loadBundledFontBytes,
  zoek = zoekSysteemFont,
  lees = leesBytes,
  families = SYSTEM_FAMILIES,
  bestanden = CJK_FONTS.map((f) => f.bestand),
  taal = '',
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
  for (const bron of rapportFontVolgorde(teksten, taal, { bestanden, families })) {
    if (bron.bundeld) await probeer(() => bundeld(bron.bundeld));
    else {
      await probeer(async () => {
        const r = await zoek(bron.familie, false, false);
        if (!r?.exact || !r.insluitbaar || !r.pad) return null;
        return lees(r.pad, r.gezicht ?? 0);
      });
    }
  }
  return gekozen;
}
