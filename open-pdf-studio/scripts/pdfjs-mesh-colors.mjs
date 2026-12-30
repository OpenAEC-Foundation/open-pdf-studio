// Snippets derived from PDF.js, Copyright Mozilla Foundation, Apache-2.0.
// https://www.apache.org/licenses/LICENSE-2.0
// #1702, PDF.js 6.4.299. A mesh with /Function interpolates ONE parameter,
// not the RGB values at the corners. Keep PDF functions in the worker and
// sample the entire (possibly reversed) Decode interval once per shading.
import { exactBackport } from './pdfjs-exact-backport.mjs';

const worker = [
  [`      const ci = this.readBits(bitsPerComponent);
      components[i] = ci * scale`,
   `      const ci = this.readBits(bitsPerComponent);
      if (colorFn) return [ci * scale, 0, 0];
      components[i] = ci * scale`],
  [`    const reader = new MeshStreamReader(stream, decodeContext);`,
   `    if (fn) {
      const [, , , , start, end] = decodeContext.decode;
      const steps = 1024;
      this.meshRamp = new Uint8ClampedArray((steps + 1) * 3);
      const input = new Float64Array(1), output = new Float32Array(cs.numComps);
      for (let i = 0; i <= steps; i++) {
        input[0] = start + (end - start) * (i / steps);
        fn(input, 0, output, 0);
        cs.getRgbItem(output, 0, this.meshRamp, 3 * i);
      }
    }
    const reader = new MeshStreamReader(stream, decodeContext);`],
  // Coons and tensor patches build a lattice first. Do not quantize the
  // parameter to bytes during either axis of the bilinear interpolation.
  [`        figureColors[k] = colors.length;
        const newColor = new Uint8Array(3);`,
   `        figureColors[k] = colors.length;
        if (this.meshRamp) {
          const u = col / splitXBy, v = row / splitYBy;
          const left = c0[0] * (1 - v) + c2[0] * v;
          const right = c1[0] * (1 - v) + c3[0] * v;
          colors.push([left * (1 - u) + right * u, 0, 0]);
          continue;
        }
        const newColor = new Uint8Array(3);`],
  // Keep the existing vertex stride, including for large shared lattices.
  [`    meshPackData(this);`,
   `    if (this.meshRamp) {
      for (const color of this.colors) {
        const value = Math.round(color[0] * 65535);
        color[0] = value >> 8;
        color[1] = value & 255;
      }
    }
    meshPackData(this);`],
  [`    return ["Mesh", this.shadingType, posData, colData, vertexCount, this.bounds, this.bbox, this.background];`,
   `    return ["Mesh", this.shadingType, posData, colData, vertexCount, this.bounds, this.bbox, this.background, this.meshRamp];`],
  // Type 3 glyphs use a binary PatternInfo instead of structured clone.
  [`  const byteLen = 20 + nCoord * 8 + nColor * 4`,
   `  const meshRamp = kind === 3 && shadingType >= 4 ? ir[8] : null;
  const byteLen = (meshRamp?.length ?? 0) + 20 + nCoord * 8 + nColor * 4`],
  [`    u8data.set(background, offset);
  }
  return buffer;`,
   `    u8data.set(background, offset);
  }
  if (meshRamp) u8data.set(meshRamp, byteLen - meshRamp.length);
  return buffer;`],
];

const display = [
  [`      return ["Mesh", shadingType, coords, colors, nCoord, bounds, bbox, background];`,
   `      const meshRamp = shadingType >= 4 && offset < this.buffer.byteLength ? new Uint8Array(this.buffer, offset) : null;
      return ["Mesh", shadingType, coords, colors, nCoord, bounds, bbox, background, meshRamp];`],
  [`    this._background = IR[7];
    loadMeshShader();`,
   `    this._background = IR[7];
    this._meshRamp = IR[1] >= 4 ? IR[8] : null;
    if (!this._meshRamp) loadMeshShader();`],
  [`      colors: this._colData,
      offsetX: -offsetX,`,
   `      colors: this._colData,
      meshRamp: this._meshRamp,
      offsetX: -offsetX,`],
  // The stock GPU shader only interpolates RGBA. Use the existing bounded
  // CPU rasterizer for parameter meshes, including those above 48 vertices.
  [`    if (isGPUReady() && this._vertexCount > 48) {`,
   `    if (!this._meshRamp && isGPUReady() && this._vertexCount > 48) {`],
  [`      bytes[j++] = car - (car - cbr) * k | 0;`,
   `      if (context.meshRamp) {
        const ramp = context.meshRamp;
        const a = car * 256 + cag, b = cbr * 256 + cbg;
        const t = xa === xb ? a : a + (b - a) * k;
        const index = 3 * Math.round(MathClamp(t / 65535, 0, 1) * (ramp.length / 3 - 1));
        bytes[j++] = ramp[index];
        bytes[j++] = ramp[index + 1];
        bytes[j++] = ramp[index + 2];
        bytes[j++] = 255;
        continue;
      }
      bytes[j++] = car - (car - cbr) * k | 0;`],
];

export const patchMeshWorker = source => exactBackport(source, worker, 'mesh-worker');
export const patchMeshDisplay = source => exactBackport(source, display, 'mesh-display');
