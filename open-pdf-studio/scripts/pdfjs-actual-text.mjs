// Derived from Mozilla PDF.js, Copyright Mozilla Foundation, Apache-2.0.
// https://www.apache.org/licenses/LICENSE-2.0
// #1410: the /ActualText of a marked-content sequence replaces the text of the
// glyphs drawn inside it. Same behaviour as PDF.js #22686, written against the
// extractor of 6.4, which the upstream change does not fit.
//
// - One text item per sequence, with the extent of its glyphs on their first line.
// - The replacement is in logical order already and must not pass through bidi().
// - The outermost replacement wins; a Form XObject inside keeps its own text.
// - A replacement by a lone soft hyphen only says that the drawn hyphen breaks a
//   word. The text keeps the visible hyphen, as for documents without ActualText.
// - Text for annotations (the intersector) still follows the drawn glyphs.
import { exactBackport } from './pdfjs-exact-backport.mjs';

const REPLACEMENTS = [
  [
    `    let textMarkedContentLevel = null;
`,
    `    let textMarkedContentLevel = null;
    let actualText = null;
`
  ],
  [
    `    function buildTextContentItem({
      chars,
      extraSpacing
    }) {
      if (currentTextState !== textState && (`,
    `    function beginActualText(props) {
      if (intersector) {
        return null;
      }
      if (props instanceof Name) {
        const properties = resources.get("Properties");
        props = properties instanceof Dict ? properties.get(props.name) : null;
      }
      const raw = props instanceof Dict ? props.get("ActualText") : null;
      if (typeof raw !== "string") {
        return null;
      }
      let text = stringToPDFString(raw).replaceAll(/[\\x00-\\x08\\x0b\\x0c\\x0e-\\x1f\\x7f]/g, "");
      if (!disableNormalization) {
        text = normalizeUnicode(text);
      }
      return text === "\\u00ad" ? null : {
        text,
        depth: 1,
        inText: textMarkedContentLevel !== null,
        started: false,
        skippedBlank: null,
        origin: null,
        min: 0,
        max: 0
      };
    }
    function startActualText(scaledDim) {
      const { text } = actualText;
      if (!compareWithLastPosition(scaledDim)) {
        return;
      }
      const item = ensureTextContentItem();
      if (/^\\s/.test(text)) {
        resetLastChars();
      } else if (saveLastChar(text[0])) {
        item.str.push(" ");
      }
      item.str.push(text);
      if (/\\s$/.test(text)) {
        resetLastChars();
      } else if (text.length > 1) {
        saveLastChar(text[text.length - 1]);
      }
      item.isActualText = actualText.started = true;
      actualText.origin = item.transform;
    }
    function addActualTextGlyph(scaledDim, isWhitespace) {
      const { text } = actualText;
      const { vertical } = textState.font;
      const isBlank = isWhitespace && !/^\\s|\\s$/.test(text);
      if (!text.trim()) {
        if (text) {
          // Separates words, like a whitespace glyph.
          saveLastChar(" ");
        }
      } else if (!actualText.started) {
        if (isBlank) {
          actualText.skippedBlank ??= { state: textState.clone(), scaledDim };
        } else {
          if (actualText.skippedBlank) {
            saveLastChar(" ");
          }
          startActualText(scaledDim);
        }
      }
      const from = getCurrentTextTransform();
      if (!vertical) {
        scaledDim *= textState.textHScale;
        textState.translateTextMatrix(scaledDim, 0);
      } else {
        textState.translateTextMatrix(0, scaledDim);
      }
      if (!actualText.started || isBlank || !scaledDim) {
        return;
      }
      const to = getCurrentTextTransform();
      textContentItem.prevTransform = to;
      textContentItem.prevTextRise = textState.textRise;
      if (!textContentItem.isActualText) {
        return;
      }
      // Extent along the baseline of the first glyph, in page space.
      const { origin } = actualText;
      let ux = vertical ? -origin[2] : origin[0],
        uy = vertical ? -origin[3] : origin[1];
      const length = Math.hypot(ux, uy);
      if (!length) {
        return;
      }
      ux /= length;
      uy /= length;
      const lineSize = vertical ? Math.hypot(origin[0], origin[1]) : Math.hypot(origin[2], origin[3]);
      if (Math.abs((from[4] - origin[4]) * uy - (from[5] - origin[5]) * ux) > 0.5 * lineSize) {
        return;
      }
      for (const point of [from, to]) {
        const offset = (point[4] - origin[4]) * ux + (point[5] - origin[5]) * uy;
        actualText.min = Math.min(actualText.min, offset);
        actualText.max = Math.max(actualText.max, offset);
      }
      const { min, max } = actualText;
      textContentItem.transform = [...origin.slice(0, 4), origin[4] + ux * min, origin[5] + uy * min];
      if (vertical) {
        textContentItem.height = 0;
        textContentItem.totalHeight = max - min;
      } else {
        textContentItem.width = 0;
        textContentItem.totalWidth = scaledDim < 0 ? min - max : max - min;
      }
    }
    function endActualText() {
      const { skippedBlank, started, text } = actualText;
      if (skippedBlank && !started && text.trim()) {
        // Only whitespace glyphs were drawn: the replacement takes their place.
        const savedState = textState;
        textState = skippedBlank.state;
        startActualText(skippedBlank.scaledDim);
        addActualTextGlyph(skippedBlank.scaledDim, false);
        textState = savedState;
      }
      flushTextContentItem();
      actualText = null;
    }
    function getActualTextItem(textChunk) {
      const str = textChunk.str.join("");
      const strong = str.match(/\\p{L}/u)?.[0];
      textChunk.isActualText = false;
      return {
        str,
        dir: textChunk.vertical ? "ttb" : strong && /[\\u0590-\\u08ff\\ufb1d-\\ufdff\\ufe70-\\ufefc\\u{10800}-\\u{10fff}\\u{1e800}-\\u{1efff}]/u.test(strong) ? "rtl" : "ltr",
        width: Math.abs(textChunk.totalWidth),
        height: Math.abs(textChunk.totalHeight),
        transform: textChunk.transform,
        fontName: textChunk.fontName,
        hasEOL: textChunk.hasEOL
      };
    }
    function buildTextContentItem({
      chars,
      extraSpacing
    }) {
      if (!actualText?.started && currentTextState !== textState && (`
  ],
  [
    `        if (keepWhiteSpace) {
          compareWithLastPosition(0);`,
    `        if (keepWhiteSpace && !actualText) {
          compareWithLastPosition(0);`
  ],
  [
    `        if (category.isInvisibleFormatMark) {
          continue;`,
    `        if (category.isInvisibleFormatMark && !actualText) {
          continue;`
  ],
  [
    `        if (!keepWhiteSpace && category.isWhitespace) {
`,
    `        if (actualText) {
          addActualTextGlyph(scaledDim, category.isWhitespace);
          if (font.vertical) {
            textState.translateTextMatrix(0, -charSpacing);
          } else {
            textState.translateTextMatrix(charSpacing * textState.textHScale, 0);
          }
          continue;
        }
        if (!keepWhiteSpace && category.isWhitespace) {
`
  ],
  [
    `      textContent.items.push(runBidiTransform(textContentItem));
`,
    `      textContent.items.push(textContentItem.isActualText ? getActualTextItem(textContentItem) : runBidiTransform(textContentItem));
`
  ],
  [
    `          case OPS.endText:
`,
    `          case OPS.endText:
            if (actualText?.inText) {
              endActualText();
            }
`
  ],
  [
    `          case OPS.beginMarkedContent:
            flushTextContentItem();
            if (includeMarkedContent) {
`,
    `          case OPS.beginMarkedContent:
            if (actualText) {
              actualText.depth++;
            } else {
              flushTextContentItem();
            }
            if (includeMarkedContent) {
`
  ],
  [
    `          case OPS.beginMarkedContentProps:
            flushTextContentItem();
            if (includeMarkedContent) {
`,
    `          case OPS.beginMarkedContentProps:
            if (actualText) {
              actualText.depth++;
            } else {
              flushTextContentItem();
              actualText = beginActualText(args[1]);
            }
            if (includeMarkedContent) {
`
  ],
  [
    `          case OPS.endMarkedContent:
            flushTextContentItem();
            if (includeMarkedContent) {
`,
    `          case OPS.endMarkedContent:
            if (!actualText) {
              flushTextContentItem();
            } else if (--actualText.depth === 0) {
              endActualText();
            }
            if (includeMarkedContent) {
`
  ],
  [
    `      flushTextContentItem();
      closePendingMarkedContentItems();
      enqueueChunk();
      resolve();
`,
    `      if (actualText) {
        endActualText();
      }
      flushTextContentItem();
      closePendingMarkedContentItems();
      enqueueChunk();
      resolve();
`
  ],
];

export function patchActualText(source) {
  return exactBackport(source, REPLACEMENTS, 'pdfjs-actual-text');
}
