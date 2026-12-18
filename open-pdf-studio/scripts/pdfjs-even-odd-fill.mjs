// #1521: qualified adaptation of the still-unmerged Mozilla PDF.js #22780
// proposal (9545562170), Apache-2.0, Copyright Mozilla Foundation.
// https://www.apache.org/licenses/LICENSE-2.0
// Consume a path's fill rule even when clipping/optional content skips painting.
// Keep the tiling-pattern fast path, which already consumes its own flag.
// Remove only after qualifying a PDF.js release containing this correction.
const BEFORE = `    if (this.contentVisible && intersect !== null) {
      if (this.pendingEOFill) {
        ctx.fill(path, "evenodd");
        this.pendingEOFill = false;
      } else {
        ctx.fill(path);
      }
    }`;
const AFTER = `    // Consume this path's rule even when painting is skipped (#1521).
    const evenOdd = this.pendingEOFill;
    this.pendingEOFill = false;
    if (this.contentVisible && intersect !== null) {
      if (evenOdd) {
        ctx.fill(path, "evenodd");
      } else {
        ctx.fill(path);
      }
    }`;
export function patchEvenOddFill(source) {
  if (source.split(AFTER).length === 2 && !source.includes(BEFORE)) return source;
  if (source.split(BEFORE).length !== 2 || source.includes("Consume this path's rule")) {
    throw new Error('PDF.js even-odd fill fix no longer matches; qualify pdf.mjs before updating PDF.js (#1521).');
  }
  return source.replace(BEFORE, AFTER);
}
