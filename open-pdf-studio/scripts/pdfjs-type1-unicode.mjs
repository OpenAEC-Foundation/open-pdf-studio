// Derived from Mozilla PDF.js, Copyright Mozilla Foundation, Apache-2.0.
// https://www.apache.org/licenses/LICENSE-2.0
// #1434: adapts PDF.js #22721 (6d3c154) to the 6.4 font pipeline. An embedded
// simple Type 1 font whose ToUnicode map is incomplete gave its raw character
// codes, mostly control characters, for the glyphs missing from that map. The
// names of the glyphs the font really draws fill those gaps; entries that the
// document does supply are never changed.
import { exactBackport } from './pdfjs-exact-backport.mjs';

// Names used by TeX math fonts that the pinned glyph list does not know.
const NAMES = `arrowbothv 2195 arrowdblbothv 21d5 ceilingleft 2308 ceilingright 2309 circledivide 2298
circledot 2299 circleminus 2296 coproduct 2a3f diamondmath 22c4 epsilon1 03f5 equivasymptotic 224d
flat 266d floorleft 230a floorright 230b follows 227b followsequal 2ab0 greatermuch 226b Ifractur 2111
intersectionsq 2293 latticetop 22a4 lessmuch 226a lscript 2113 natural 266e negationslash 0338 owner 220b
parenleftbtA 239d parenleftexA 239c parenlefttpA 239b parenrightbtA 23a0 parenrightexA 239f parenrighttpA 239e
pi1 03d6 precedesequal 2aaf Rfractur 211c rho1 03f1 sharp 266f similarequal 2243 slurabove 2322 slurbelow 2323
star 22c6 subsetsqequal 2291 supersetsqequal 2292 triangle 25b3 triangleinv 25bd triangleleft 25c1
triangleright 25b7 turnstileleft 22a2 turnstileright 22a3 unionmulti 228e unionsq 2294 vector 20d7
wreathproduct 2240`.split(/\s+/);
const NAME_LINES = NAMES.flatMap((name, i) => i % 2 ? [] : [`  t.${name} = 0x${NAMES[i + 1]};\n`]).join('');

const REPLACEMENTS = [
  [
    `  t.intercal = 0x1d40;
`,
    `  t.intercal = 0x22ba;
`
  ],
  [
    `  t.vextendsingle = 0x2223;
});
`,
    `  t.vextendsingle = 0x2223;
${NAME_LINES}});
`
  ],
  [
    `      unicode = parseInt(hexStr, 16);
      if (unicode >= 0) {
        return unicode;
      }
`,
    `      unicode = parseInt(hexStr, 16);
      // Surrogates and values beyond U+10FFFF are not characters.
      if (unicode >= 0 && unicode <= 0x10ffff && (unicode < 0xd800 || unicode > 0xdfff)) {
        return unicode;
      }
`
  ],
  [
    `function amendFallbackToUnicode(properties) {
`,
    `function opdsFillToUnicodeFromGlyphNames(properties, charCodeToGlyphId, font) {
  const toUnicode = properties.toUnicode;
  if (!properties.hasIncludedToUnicodeMap || properties.composite || !(toUnicode instanceof ToUnicodeMap)) {
    return;
  }
  const glyphNames = font.getCharset(),
    glyphsUnicodeMap = getGlyphsUnicode(),
    missing = new Map();
  for (const [charCode, glyphId] of charCodeToGlyphId) {
    const glyphName = glyphNames[glyphId];
    if (toUnicode.has(charCode) || typeof glyphName !== "string" || glyphName === ".notdef" || !font.hasGlyphId(glyphId)) {
      continue;
    }
    // "parenleftbig.1" and "a.sc" have the value of the name before the suffix.
    const unicode = mapSpecialUnicodeValues(getUnicodeForGlyph(glyphName.split(".", 1)[0], glyphsUnicodeMap));
    if (unicode > 0) {
      missing.set(charCode, String.fromCodePoint(unicode));
    } else if ((charCode < 0x20 && !(charCode >= 9 && charCode <= 13) || charCode === 0x7f) && !properties.fallbackToUnicode?.has(charCode)) {
      // A drawn glyph with an unknown name: never pass its code off as a control
      // character. The codes 9-13 keep acting as the whitespace they always were.
      missing.set(charCode, "\\ufffd");
    }
  }
  toUnicode.amend(missing);
}
function amendFallbackToUnicode(properties) {
`
  ],
  [
    `      toUnicodeExtraMap = newMapping.toUnicodeExtraMap;
    }
    const {
      numGlyphs,
      seacs
    } = font;
`,
    `      toUnicodeExtraMap = newMapping.toUnicodeExtraMap;
    }
    // After adjustMapping: the cmap of the rebuilt font keeps using the document's own entries only.
    opdsFillToUnicodeFromGlyphNames(properties, mapping, font);
    const {
      numGlyphs,
      seacs
    } = font;
`
  ],
];

export function patchType1Unicode(source) {
  return exactBackport(source, REPLACEMENTS, 'pdfjs-type1-unicode');
}
