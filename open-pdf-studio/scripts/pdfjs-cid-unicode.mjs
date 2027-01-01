// Derived from Mozilla PDF.js, Copyright Mozilla Foundation, Apache-2.0.
// https://www.apache.org/licenses/LICENSE-2.0
// #1730: ToUnicodeMap.forEach passes only the first code point. The standard
// CIDFontType2 fallback needs that number for drawing, but extraction needs
// the full string, including combining marks and surrogate pairs.
import { exactBackport } from './pdfjs-exact-backport.mjs';

const before = `      if (!(this.toUnicode instanceof IdentityToUnicodeMap)) {
        this.toUnicode.forEach((charCode, unicodeCharCode) => {
          map.set(charCode, unicodeCharCode);
        });
      }
      this.toFontChar = map;
      this.toUnicode = new ToUnicodeMap(new Map(map));`;

const after = `      const extractionMap = new Map(map);
      if (!(this.toUnicode instanceof IdentityToUnicodeMap)) {
        this.toUnicode.forEach((charCode, unicodeCharCode) => {
          map.set(charCode, unicodeCharCode);
          const value = this.toUnicode.get(charCode);
          extractionMap.set(charCode, value.length > 1 ? value : unicodeCharCode);
        });
      }
      this.toFontChar = map;
      this.toUnicode = new ToUnicodeMap(extractionMap);`;

export function patchCidUnicode(source) {
  return exactBackport(source, [
    [before, after],
    // A combining mark after a base letter does not cancel its advance.
    ['isZeroWidthDiacritic: !!groups?.[2],', 'isZeroWidthDiacritic: !!groups?.[2] && groups.index === 0,'],
  ], 'CID ToUnicode strings');
}
