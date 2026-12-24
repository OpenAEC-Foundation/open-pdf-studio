// Derived from Mozilla PDF.js, Copyright Mozilla Foundation, Apache-2.0.
// https://www.apache.org/licenses/LICENSE-2.0
// #1462: composes a spacing accent with the letter it is painted over, in
// either drawing order (TeX draws "na¨ıve" for "naïve"). The table and the
// overlap test come from PDF.js #22750; the bookkeeping is written for the
// extractor of 6.4. Only glyphs of one font and one text direction are
// composed, and only when the accent sits centred on the letter.
import { exactBackport } from './pdfjs-exact-backport.mjs';

// Spacing accent, its combining marks, and 1 when these go above the letter
// (Unicode 17.0.0: compatibility decomposition, or the mark of the same name).
const ACCENTS = `005e 0302 1|0060 0300 1|00a8 0308 1|00af 0304 1|00b4 0301 1|00b8 0327 0|02c6 0302 1|02c7 030c 1
02c9 0304 1|02ca 0301 1|02cb 0300 1|02d8 0306 1|02d9 0307 1|02da 030a 1|02db 0328 0|02dc 0303 1|02dd 030b 1
037a 0345 0|0384 0301 1|0385 0308,0301 1|1fbd 0313 1|1fbf 0313 1|1fc0 0342 1|1fc1 0308,0342 1|1fcd 0313,0300 1
1fce 0313,0301 1|1fcf 0313,0342 1|1fdd 0314,0300 1|1fde 0314,0301 1|1fdf 0314,0342 1|1fed 0308,0300 1
1fee 0308,0301 1|1fef 0300 1|1ffd 0301 1|1ffe 0314 1|2017 0333 0|203e 0305 1|2e2f 033e 1|309b 3099 0|309c 309a 0
a67f a67d 1|fc5e 064c,0651 0|fc5f 064d,0651 0|fc60 064e,0651 0|fc61 064f,0651 0|fc62 0650,0651 0|fc63 0651,0670 0
fe49 0305 1|fe4a 0305 1|fe4b 0305 1|fe4c 0305 1|fe70 064b 0|fe72 064c 0|fe74 064d 0|fe76 064e 0|fe78 064f 0
fe7a 0650 0|fe7c 0651 0|fe7e 0652 0|ff3e 0302 1|ff40 0300 1|ffe3 0304 1`.split(/[|\n\r]+/).map(line => {
  const [accent, marks, above] = line.split(' ');
  return `["\\u${accent}", ["${marks.split(',').map(mark => `\\u${mark}`).join('')}", ${above === '1'}]]`;
}).join(', ');

const REPLACEMENTS = [
  [
    `    let twoLastCharsPos = 0;
`,
    `    let twoLastCharsPos = 0;
    const spacingAccents = new Map([${ACCENTS}]);
    // The last glyph added to the current item; the transform is that of its end.
    const lastGlyph = {
      unicode: "",
      font: null,
      transform: null,
      advance: 0,
      gap: 0
    };
    let gapBeforeGlyph = 0;
    // Returns 0 when nothing is composed, 1 when the glyph is an accent on the
    // previous letter and 2 when it is the letter under the previous accent.
    function composeOverprintedAccent(glyph) {
      const { font, fontMatrix } = textState;
      if (intersector || font.vertical || lastGlyph.font !== font || !textContentItem.initialized) {
        return 0;
      }
      const unicode = disableNormalization ? glyph.unicode : glyph.normalizedUnicode;
      const previousAccent = spacingAccents.get(lastGlyph.unicode);
      const accent = previousAccent ?? spacingAccents.get(unicode);
      if (!accent) {
        return 0;
      }
      let letter = previousAccent ? unicode : lastGlyph.unicode;
      if (letter === "\\uf6be") {
        letter = "\\u0237"; // dotlessj has a private use value in the glyph list
      }
      // A letter, but not a modifier letter such as the accent itself.
      if (!/^(?!\\p{Lm})\\p{L}\\p{M}*$/u.test(letter)) {
        return 0;
      }
      const previous = lastGlyph.transform;
      const current = getCurrentTextTransform();
      const size = Math.hypot(previous[0], previous[1], previous[2], previous[3]);
      const det = previous[0] * previous[3] - previous[1] * previous[2];
      if (!det || !(Math.max(...[0, 1, 2, 3].map(i => Math.abs(previous[i] - current[i]))) <= 1e-3 * size)) {
        return 0;
      }
      // Offset in ems from the end of the previous glyph, in its own axes: any
      // rotation, reflection or shear of the page falls away.
      const dx = current[4] - previous[4],
        dy = current[5] - previous[5];
      const x = (dx * previous[3] - dy * previous[2]) / det,
        y = (dy * previous[0] - dx * previous[1]) / det;
      const advance = glyph.width * fontMatrix[0];
      const centerOffset = x + (advance + lastGlyph.advance) / 2;
      const rise = previousAccent ? -y : y;
      const letterAdvance = previousAccent ? advance : lastGlyph.advance;
      // The slant of the letter can shift a raised accent sideways.
      if (!(Math.abs(rise) <= 0.5 && Math.abs(centerOffset) <= letterAdvance / 4 + Math.max(0, rise) * 0.5)) {
        return 0;
      }
      const [marks, above] = accent;
      if (above) {
        letter = letter.replace("\\u0131", "i").replace("\\u0237", "j");
      }
      const { str } = textContentItem;
      lastGlyph.unicode = str[str.length - 1] = (letter + marks).normalize("NFC");
      if (!previousAccent) {
        return 1;
      }
      // From here on the letter, not the accent, gives position and extent.
      const unit = Math.hypot(previous[0], previous[1]) / textContentItem.textAdvanceScale;
      if (lastGlyph.gap > 0 && lastGlyph.gap + (x + lastGlyph.advance) * unit < textContentItem.spaceInFlowMin) {
        // The accent starts right of its letter, which was taken for a space.
        const before = textContent.items[textContent.items.length - 1];
        if (str[str.length - 2] === " ") {
          str.splice(-2, 1);
        } else if (str.length === 1 && before?.dir === "ltr" && before.str?.endsWith(" ")) {
          before.str = before.str.slice(0, -1);
        }
      }
      if (str.slice(0, -1).join("").trim()) {
        textContentItem.width += x * unit;
      } else {
        textContentItem.transform = current;
        textContentItem.width = textContentItem.totalWidth = 0;
      }
      lastGlyph.advance = advance;
      return 2;
    }
`
  ],
  [
    `          saveLastChar(" ");
          continue;
`,
    `          saveLastChar(" ");
          lastGlyph.font = null;
          continue;
`
  ],
  [
    `        if (!category.isZeroWidthDiacritic && !compareWithLastPosition(scaledDim)) {
`,
    `        const composed = lastGlyph.font === font && !category.isZeroWidthDiacritic ? composeOverprintedAccent(glyph) : 0;
        if (composed) {
          scaledDim *= textState.textHScale;
          textState.translateTextMatrix(scaledDim, 0);
          if (composed === 2) {
            textContentItem.width += scaledDim;
            lastGlyph.transform = textContentItem.prevTransform = getCurrentTextTransform();
            textContentItem.prevTextRise = textState.textRise;
          }
          textState.translateTextMatrix(charSpacing * textState.textHScale, 0);
          continue;
        }
        gapBeforeGlyph = 0;
        if (!category.isZeroWidthDiacritic && !compareWithLastPosition(scaledDim)) {
`
  ],
  [
    `        const glyphUnicode = glyph.unicode;
`,
    `        lastGlyph.font = scaledDim && !font.vertical ? font : null;
        lastGlyph.unicode = disableNormalization ? glyph.unicode : glyph.normalizedUnicode;
        lastGlyph.transform = textChunk.prevTransform;
        lastGlyph.advance = glyph.width * textState.fontMatrix[0];
        lastGlyph.gap = gapBeforeGlyph;
        const glyphUnicode = glyph.unicode;
`
  ],
  [
    `          textContentItem.str.push(" ");
          intersector?.addExtraChar(" ");
        }
        return false;
`,
    `          textContentItem.str.push(" ");
          intersector?.addExtraChar(" ");
          gapBeforeGlyph = width;
        }
        return false;
`
  ],
];

export function patchOverprintedAccents(source) {
  return exactBackport(source, REPLACEMENTS, 'pdfjs-overprinted-accents');
}
