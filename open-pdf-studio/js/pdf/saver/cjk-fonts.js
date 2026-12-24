// Gebundelde fonts voor tekst die WinAnsi niet kan tonen.
//
// Eerst Liberation Sans, in de stijl van de tekst: Latijn met alle accenten,
// Cyrillisch en Grieks (#1624). De CJK-fonts hebben daar maar een deel van; wat
// ze missen kwam als leeg vakje (glyph 0) in de appearance en als U+0000 terug.
// Dit font staat al bij de standaardfonts van PDF.js en is er dus ook in de
// webversie.
//
// Daarna de CJK-fonts (Chinees, Japans, ...), pas geladen als een teken ze
// nodig heeft. Noto Sans TC komt eerst: dat dekt Big5 en HKSCS. Noto Sans SC
// vult de vereenvoudigde tekens aan die TC mist (测, 试, ...). Per teken kiest
// de keten het eerste font dat het teken heeft, zodat tekst die TC al toonde
// er precies zo uit blijft zien. Beide staan in src-tauri/resources/fonts
// (scripts/ocr-runtime.mjs).
//
// Een ontbrekend of onleesbaar fontbestand laat het opslaan nooit mislukken:
// de keten waarschuwt één keer en werkt met wat er wel is.

import { embedOcrFont, laadFontkit, loadBundledFontBytes } from './ocr-text-layer.js';
import { heeftNietWinAnsi } from './pdf-text.js';
import { pdfjsBronnen } from '../../core/basis-url.js';

/** De fonts in volgorde van voorkeur, met hun resourcenaam in een appearance. */
export const CJK_FONTS = Object.freeze([
  Object.freeze({ bestand: 'NotoSansTC-Regular.ttf', naam: 'OPSCjk' }),
  Object.freeze({ bestand: 'NotoSansSC-Regular.otf', naam: 'OPSCjkSC' }),
]);

/** Liberation Sans per stijl: bestand en resourcenaam. */
export function latijnsFont(vet = false, cursief = false) {
  const stijl = `${vet ? 'Bold' : ''}${cursief ? 'Italic' : ''}` || 'Regular';
  return { bestand: `LiberationSans-${stijl}.ttf`, naam: `OPSLatin${stijl === 'Regular' ? '' : stijl}` };
}

async function laadStandaardFont(bestand) {
  const antwoord = await fetch(pdfjsBronnen().standardFontDataUrl + bestand);
  if (!antwoord.ok) throw new Error(`HTTP ${antwoord.status}`);
  const bytes = new Uint8Array(await antwoord.arrayBuffer());
  // Een server die elk onbekend pad met de startpagina beantwoordt.
  if (bytes[0] === 0x3C) throw new Error('not a font file');
  return bytes;
}

/**
 * Verdeelt tekst in runs per font: elk teken gaat naar het eerste font dat
 * het heeft. Een teken dat geen enkel font heeft, blijft in de lopende run.
 * @param {string} tekst
 * @param {Array<(codePoint: number) => boolean>} dekt per font: heeft het dit teken?
 * @returns {Array<{ tekst: string, index: number }>}
 */
export function verdeelOverFonts(tekst, dekt) {
  const runs = [];
  for (const teken of String(tekst ?? '')) {
    const laatste = runs[runs.length - 1];
    let index = dekt.findIndex((heeft) => heeft(teken.codePointAt(0)));
    if (index < 0) index = laatste ? laatste.index : 0;
    if (laatste && laatste.index === index) laatste.tekst += teken;
    else runs.push({ tekst: teken, index });
  }
  return runs;
}

/**
 * De CJK-fonts voor één op te slaan document. Fonts worden pas geladen bij de
 * eerste vraag en pas ingebed als een run ze echt gebruikt: een ingebed maar
 * ongebruikt font zou een lege subset in het bestand zetten.
 * @param {import('pdf-lib').PDFDocument} pdfDocLib
 * @param {{ laadBytes?: (bestand: string) => Promise<Uint8Array>, laadLatijn?: (bestand: string) => Promise<Uint8Array>, waarschuw?: (melding: string) => void }} [opties]
 */
export function maakCjkFontKeten(pdfDocLib, {
  laadBytes = loadBundledFontBytes,
  laadLatijn = laadStandaardFont,
  waarschuw = (melding) => console.warn(melding),
} = {}) {
  let geladen = null;
  const latijn = new Map(); // bestand -> Promise<font | null>
  const ingebed = new Map();

  const laadLatijnsFont = (vet, cursief) => {
    const f = latijnsFont(vet, cursief);
    if (!latijn.has(f.bestand)) {
      latijn.set(f.bestand, (async () => {
        try {
          const fontkit = await laadFontkit();
          const bytes = await laadLatijn(f.bestand);
          return { ...f, bytes, glyphs: fontkit.create(bytes) };
        } catch {
          return null; // dan de CJK-fonts, die zelf waarschuwen als ook zij ontbreken
        }
      })());
    }
    return latijn.get(f.bestand);
  };
  const heeft = (f) => (cp) => f.glyphs.hasGlyphForCodePoint(cp);

  const laad = () => {
    geladen ??= (async () => {
      const fontkit = await laadFontkit();
      const fonts = [];
      const fouten = [];
      for (const f of CJK_FONTS) {
        try {
          const bytes = await laadBytes(f.bestand);
          fonts.push({ ...f, bytes, glyphs: fontkit.create(bytes) });
        } catch (fout) {
          fouten.push(`${f.bestand}: ${fout?.message || fout}`);
        }
      }
      if (fouten.length) {
        const gevolg = fonts.length
          ? 'characters only those fonts have show as empty boxes'
          : 'text boxes with such text are saved with a WinAnsi appearance';
        waarschuw(`[save] CJK font not available (${fouten.join('; ')}); ${gevolg}`);
      }
      return fonts;
    })();
    return geladen;
  };

  return {
    /** Is er een font voor de tekens van `tekst` die WinAnsi niet heeft? */
    async beschikbaar(tekst = '') {
      const bijzonder = [...String(tekst)].filter((c) => heeftNietWinAnsi(c));
      const latijns = bijzonder.length ? await laadLatijnsFont(false, false) : null;
      if (latijns && bijzonder.some((c) => heeft(latijns)(c.codePointAt(0)))) return true;
      return (await laad()).length > 0;
    },
    /**
     * Tekst in runs, elk met het ingebedde pdf-lib-font en zijn resourcenaam.
     * Leeg als er geen font is.
     * @param {string} tekst
     * @param {{ vet?: boolean, cursief?: boolean }} [stijl]
     * @returns {Promise<Array<{ tekst: string, naam: string, font: import('pdf-lib').PDFFont }>>}
     */
    async runs(tekst, { vet = false, cursief = false } = {}) {
      const latijns = await laadLatijnsFont(vet, cursief);
      const fonts = latijns ? [latijns] : [];
      if (!latijns || [...String(tekst ?? '')].some((c) => c.codePointAt(0) > 0x20 && !heeft(latijns)(c.codePointAt(0)))) {
        fonts.push(...await laad());
      }
      if (!fonts.length) return [];
      const delen = verdeelOverFonts(tekst, fonts.map(heeft));
      const uit = [];
      for (const deel of delen) {
        const f = fonts[deel.index];
        if (!ingebed.has(f.naam)) ingebed.set(f.naam, await embedOcrFont(pdfDocLib, f.bytes));
        uit.push({ tekst: deel.tekst, naam: f.naam, font: ingebed.get(f.naam) });
      }
      return uit;
    },
    /** Ref van een ingebed font voor /Resources, of undefined als het niet gebruikt is. */
    ref(naam) {
      return ingebed.get(naam)?.ref;
    },
  };
}
