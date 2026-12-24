// Derived from Mozilla PDF.js, Copyright Mozilla Foundation, Apache-2.0.
// https://www.apache.org/licenses/LICENSE-2.0
// #1411: adapts the merged PDF.js #22697 to 6.4. The fallback for simple
// Chinese fonts that are not embedded turns the font into a composite one, which
// looks its widths up by CID. The /Widths of the simple font are now carried
// over to those CIDs instead of being dropped for the default of 1000.
import { exactBackport } from './pdfjs-exact-backport.mjs';

const REPLACEMENTS = [
  [
    `"\\xBF\\xAC\\xCC\\xE5_GB2312", "\\xB7\\xC2\\xCB\\xCE_GB2312"`,
    `"\\xBF\\xAC\\xCC\\xE5-GB2312", "\\xB7\\xC2\\xCB\\xCE-GB2312"`
  ],
  [
    `      if (chineseFontNames.includes(fontName)) {
`,
    `      // Without a FontDescriptor the name arrives already normalized.
      if (chineseFontNames.includes(normalizeFontName(fontName))) {
        properties.opdsGbkFallback = true;
`
  ],
  [
    `      const widths = dict.get("W");
      if (Array.isArray(widths)) {
        for (let i = 0, ii = widths.length; i < ii; i++) {
`,
    `      const simpleWidths = properties.opdsGbkFallback ? dict.get("Widths") : null;
      if (Array.isArray(simpleWidths)) {
        for (const [index, entry] of simpleWidths.entries()) {
          const width = xref.fetchIfRef(entry);
          const cid = properties.cMap.lookup(properties.firstChar + index);
          if (typeof width === "number" && Number.isInteger(cid)) {
            glyphsWidths[cid] = width;
          }
        }
      }
      const widths = properties.opdsGbkFallback ? null : dict.get("W");
      if (Array.isArray(widths)) {
        for (let i = 0, ii = widths.length; i < ii; i++) {
`
  ],
  [
    `    if (isMonospace) {
      properties.flags |= FontFlags.FixedPitch;
`,
    `    // The half-width Latin glyphs of the fallback do not make it proportional.
    if (isMonospace || properties.opdsGbkFallback) {
      properties.flags |= FontFlags.FixedPitch;
`
  ],
  [
    `        const newProperties = await this.extractDataStructures(dict, properties);
        if (Array.isArray(widths)) {
`,
    `        const newProperties = await this.extractDataStructures(dict, properties);
        if (newProperties.opdsGbkFallback) {
          this.extractWidths(dict, Dict.empty, newProperties);
        } else if (Array.isArray(widths)) {
`
  ],
];

export function patchGbkWidths(source) {
  return exactBackport(source, REPLACEMENTS, 'pdfjs-gbk-widths');
}
