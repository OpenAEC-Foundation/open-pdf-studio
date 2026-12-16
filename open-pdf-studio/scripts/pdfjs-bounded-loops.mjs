// Bounds for loops whose count comes straight from the document.
// The patched methods are part of PDF.js, Copyright Mozilla Foundation, Apache-2.0.
// Remove this backport only after qualifying a pdfjs-dist release that bounds them.
//
// #1428: the /W and /W2 tables of a CID font give ranges of character codes.
// PDF.js walks such a range without a limit, so a range up to 2^53 never ends
// (and above 2^53 adding one does not even change the counter). A CID is at
// most 65535, so nothing outside 0..65535 can ever be used. Upstream (PDF.js
// #22704) only asks for safe integers; that still leaves 9e15 steps.
//
// #1466: `copy`, `index` and `roll` in a Type 4 function take their count from
// the stack. A count that is not a whole number between zero and the number of
// values on the stack is an error in PostScript; the operator is then skipped.

const WIDTHS_BEFORE = `            for (let j = start; j <= code; j++) {
              glyphsWidths[j] = width;
            }
`;
const WIDTHS_AFTER = `            for (let j = Math.max(start, 0), end = Math.min(code, 0xffff); j <= end; j++) {
              glyphsWidths[j] = width;
            }
`;
const VMETRICS_BEFORE = `              for (let j = start; j <= code; j++) {
                glyphsVMetrics[j] = vmetric;
              }
`;
const VMETRICS_AFTER = `              for (let j = Math.max(start, 0), end = Math.min(code, 0xffff); j <= end; j++) {
                glyphsVMetrics[j] = vmetric;
              }
`;
const COPY_BEFORE = `          const n = Math.trunc(stack[--this.#sp]);
          const base = this.#sp - n;
          for (let k = 0; k < n; k++) {
`;
const COPY_AFTER = `          const n = Math.trunc(stack[--this.#sp]);
          if (!(n >= 0 && n <= this.#sp)) {
            break;
          }
          const base = this.#sp - n;
          for (let k = 0; k < n; k++) {
`;
const INDEX_BEFORE = `          const i = Math.trunc(stack[--this.#sp]);
          this.#push(stack[this.#sp - 1 - i]);
`;
const INDEX_AFTER = `          const i = Math.trunc(stack[--this.#sp]);
          if (!(i >= 0 && i < this.#sp)) {
            break;
          }
          this.#push(stack[this.#sp - 1 - i]);
`;
const ROLL_BEFORE = `          if (n > 1 && j !== 0) {
            const mod = (j % n + n) % n;
`;
const ROLL_AFTER = `          if (n > 1 && n <= this.#sp && Number.isFinite(j) && j !== 0) {
            const mod = (j % n + n) % n;
`;

const PATCHES = [
  ['/W range', '#1428', WIDTHS_BEFORE, WIDTHS_AFTER],
  ['/W2 range', '#1428', VMETRICS_BEFORE, VMETRICS_AFTER],
  ['copy', '#1466', COPY_BEFORE, COPY_AFTER],
  ['index', '#1466', INDEX_BEFORE, INDEX_AFTER],
  ['roll', '#1466', ROLL_BEFORE, ROLL_AFTER],
];

export function patchBoundedLoops(source) {
  for (const [name, issue, before, after] of PATCHES) {
    // Fail closed on dependency drift instead of silently shipping an unpatched worker.
    if (source.split(after).length === 2 && !source.includes(before)) continue;
    if (source.split(before).length !== 2) {
      throw new Error(`PDF.js bounded-loop backport (${name}) no longer matches; qualify the worker before updating PDF.js (${issue}).`);
    }
    source = source.replace(before, () => after);
  }
  return source;
}
