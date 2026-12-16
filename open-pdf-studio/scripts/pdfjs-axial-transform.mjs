// Derived from Mozilla PDF.js, Copyright Mozilla Foundation, Apache-2.0.
// https://www.apache.org/licenses/LICENSE-2.0
// #1372: inverse-transpose color bands. PDF.js #22674, 186f559b6f208397ae61961996b875f9522daca8.
import { exactBackport } from './pdfjs-exact-backport.mjs';

const REPLACEMENTS = [
  [
    `  getPattern(ctx, owner, inverse, pathType) {
    const transferMaps = owner.current.transferMapsFallback;
    if (pathType === PathType.STROKE || pathType === PathType.FILL) {
      if (this.isOriginBased() && !transferMaps) {
        let transf = Util.transform(inverse, owner.baseTransform);
        if (this.matrix) {
          transf = Util.transform(transf, this.matrix);
        }
        const precision = 1e-3;
        const n1 = Math.hypot(transf[0], transf[1]);
        const n2 = Math.hypot(transf[2], transf[3]);
        const ps = (transf[0] * transf[2] + transf[1] * transf[3]) / (n1 * n2);
        if (Math.abs(ps) < precision) {
          if (this.isRadial()) {
            if (Math.abs(n1 - n2) < precision) {
              return this._createGradient(ctx, transf);
            }
          } else {
            return this._createGradient(ctx, transf);
          }
        }
      }`,
    `  getPattern(ctx, owner, inverse, pathType) {
    const transferMaps = owner.current.transferMapsFallback;
    if (pathType === PathType.STROKE || pathType === PathType.FILL) {
      if (!transferMaps && !this._bbox) {
        let transf = Util.transform(inverse, owner.baseTransform);
        if (this.matrix) transf = Util.transform(transf, this.matrix);
        if (!this.isRadial()) return this._createGradient(ctx, transf);
        if (this.isOriginBased()) {
          const precision = 1e-3;
          const n1 = Math.hypot(transf[0], transf[1]);
          const n2 = Math.hypot(transf[2], transf[3]);
          const ps = (transf[0] * transf[2] + transf[1] * transf[3]) / (n1 * n2);
          if (Math.abs(ps) < precision && Math.abs(n1 - n2) < precision * Math.max(n1, n2)) {
            return this._createGradient(ctx, transf);
          }
        }
      }`
  ],
  [
    `    return this._p0[0] === 0 && this._p0[1] === 0 && (!this.isRadial() || this._p1[0] === 0 && this._p1[1] === 0);`,
    `    return this._p0[0] === 0 && this._p0[1] === 0 && this._p1[0] === 0 && this._p1[1] === 0;`
  ],
  [
    `    if (this._type === "axial") {
      grad = ctx.createLinearGradient(`,
    `    if (this._type === "axial") {
      if (transform) {
        const [a, b, c, d] = transform;
        const dx = this._p1[0] - this._p0[0];
        const dy = this._p1[1] - this._p0[1];
        const hx = d * dx - b * dy;
        const hy = a * dy - c * dx;
        const hh = hx * hx + hy * hy;
        if (hh > 0) {
          const s = ((a * d - b * c) * (dx * dx + dy * dy)) / hh;
          secondPoint[0] = firstPoint[0] + s * hx;
          secondPoint[1] = firstPoint[1] + s * hy;
        }
      }
      grad = ctx.createLinearGradient(`
  ]
];

export function patchAxialTransform(source) {
  return exactBackport(source, REPLACEMENTS, "pdfjs-axial-transform");
}
