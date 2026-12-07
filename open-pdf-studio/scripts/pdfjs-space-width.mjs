// Derived from Mozilla PDF.js, Copyright Mozilla Foundation, Apache-2.0.
// https://www.apache.org/licenses/LICENSE-2.0
// #1347: string reverse lookup for mapped spaces. Narrow qualification of PDF.js #22690.
import { exactBackport } from './pdfjs-exact-backport.mjs';

const REPLACEMENTS = [
  [
    `  get _spaceWidth() {
    const possibleSpaceReplacements = ["space", "minus", "one", "i", "I"];
    let width;
    for (const glyphName of possibleSpaceReplacements) {
      if (glyphName in this.widths) {
        width = this.widths[glyphName];
        break;
      }
      const glyphsUnicodeMap = getGlyphsUnicode();
      const glyphUnicode = glyphsUnicodeMap[glyphName];
      let charcode = 0;
      if (this.composite && this.cMap.contains(glyphUnicode)) {
        charcode = this.cMap.lookup(glyphUnicode);
        if (typeof charcode === "string") {
          charcode = convertCidString(glyphUnicode, charcode);
        }
      }
      if (!charcode && this.toUnicode) {
        charcode = this.toUnicode.charCodeOf(glyphUnicode);
      }
      if (charcode <= 0) {
        charcode = glyphUnicode;
      }
      width = this.widths[charcode];
      if (width) {
        break;
      }
    }
`,
    `  get _opdsMappedSpaceWidth() {
    // Only custom space codes need the 6.4 extractor's tracking threshold adjusted.
    let code = this.toUnicode?.charCodeOf(" ") ?? -1;
    let width = 0;
    if (code >= 0 && code !== 32) {
      if (this.composite && this.cMap?.contains(code)) {
        const cid = this.cMap.lookup(code);
        code = typeof cid === "string" ? convertCidString(code, cid) : cid;
      }
      width = this.widths[code];
    }
    return util_shadow(this, "_opdsMappedSpaceWidth", Number.isFinite(width) && width > 0 ? width : 0, true);
  }
  get _spaceWidth() {
    const possibleSpaceReplacements = ["space", "minus", "one", "i", "I"];
    let width;
    for (const glyphName of possibleSpaceReplacements) {
      if (glyphName in this.widths) {
        width = this.widths[glyphName];
        break;
      }
      const glyphsUnicodeMap = getGlyphsUnicode();
      const glyphUnicode = glyphsUnicodeMap[glyphName];
      let charcode = 0;
      if (this.composite && this.cMap.contains(glyphUnicode)) {
        charcode = this.cMap.lookup(glyphUnicode);
        if (typeof charcode === "string") {
          charcode = convertCidString(glyphUnicode, charcode);
        }
      }
      if (!charcode && this.toUnicode) {
        // ToUnicodeMap stores strings; IdentityToUnicodeMap expects numbers.
        charcode = this.toUnicode.charCodeOf(String.fromCodePoint(glyphUnicode));
        if (charcode < 0) charcode = this.toUnicode.charCodeOf(glyphUnicode);
      }
      if (charcode < 0) {
        charcode = glyphUnicode;
      }
      width = this.widths[charcode];
      if (width) {
        break;
      }
    }
`
  ],
  [
    `      textContentItem.trackingSpaceMin = fontSize * TRACKING_SPACE_FACTOR;`,
    `      textContentItem.trackingSpaceMin = fontSize * TRACKING_SPACE_FACTOR;
      // 6.4 predates the new font-based extractor: use a custom-mapped space
      // to distinguish tracking from word gaps. Explicit space glyphs stay intact.
      if (!font.vertical && font._opdsMappedSpaceWidth > 0) {
        textContentItem.trackingSpaceMin = Math.max(textContentItem.trackingSpaceMin,
          Math.abs(fontSize * textState.fontMatrix[0] * font._opdsMappedSpaceWidth) * 0.6);
      }`
  ]
];

export function patchSpaceWidth(source) {
  const pairs = source.includes('function util_shadow(') ? REPLACEMENTS
    : REPLACEMENTS.map(pair => pair.map(s => s.replaceAll('util_shadow', 'shadow')));
  return exactBackport(source, pairs, 'pdfjs-space-width');
}
