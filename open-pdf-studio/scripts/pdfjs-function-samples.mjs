// #1639: weergavekant van de fijne monsters uit pdfjs-function-shading.mjs.
// Lokale correctie voor PDF.js 6.4.299 (Apache-2.0, Copyright Mozilla
// Foundation, https://www.apache.org/licenses/LICENSE-2.0); upstream is dit nog
// open (PDF.js #22814). Vier delen:
// - render() geeft de schaal van het echte canvas mee (machten van twee, 2..16).
//   Alleen een pagina met een functieverloop dat nog fijner kan, wordt bij een
//   hogere trede opnieuw uitgelezen; de vervangen lijst wordt dan opgeruimd.
// - het monsterraster wordt per apparaatpixel naar oppervlak gemiddeld, binnen
//   het canvas. Zo houdt een dunne lijn haar plaats en breedte.
// - een gedraaid of scheef raster loopt via een tussencanvas met hoogstens
//   evenveel pixels als er monsters zijn.
// - PDF.js sorteert de singuliere waarden, dus een tegel die hoger dan breed
//   geschaald is kreeg een canvas met verwisselde assen: te weinig rijen. Alleen
//   dan gelden de echte aslengtes; elke andere tegel, ook een
//   scheve, houdt zijn maat.
import { exactBackport } from './pdfjs-exact-backport.mjs';

const REPLACEMENTS = [
  [
    `class DummyShadingPattern extends BaseShadingPattern {`,
    `function resampleFunctionSamples(samples, nx, ny, [x, width], [y, height], columns, rows) {
  // For each target pixel: the covered sample interval and its edge weights.
  // Pixels outside the domain repeat the nearest sample; the clip cuts them.
  const spans = (count, origin, size, total) => Array.from({ length: total }, (_, i) => {
    let from = (i - origin) / size * count, to = (i + 1 - origin) / size * count;
    if (from > to) [from, to] = [to, from];
    from = MathClamp(from, 0, count);
    to = MathClamp(to, 0, count);
    const first = Math.min(Math.floor(from), count - 1);
    const last = Math.max(first, Math.min(Math.ceil(to), count) - 1);
    if (!(to - from > 1e-9)) return { first, last: first, head: 1, tail: 1, sum: 1 };
    return first === last ? { first, last, head: 1, tail: 1, sum: 1 }
      : { first, last, head: first + 1 - from, tail: to - last, sum: to - from };
  });
  const across = spans(nx, x, width, columns), down = spans(ny, y, height, rows);
  const target = new ImageData(columns, rows), pixels = target.data;
  const line = new Float32Array(columns * 3), total = new Float32Array(columns * 3);
  let lineRow = -1;
  for (let row = 0, out = 0; row < rows; row++) {
    const { first, last, head, tail, sum } = down[row];
    total.fill(0);
    for (let j = first; j <= last; j++) {
      if (lineRow !== j) {
        lineRow = j;
        for (let column = 0, o = 0; column < columns; column++, o += 3) {
          const span = across[column];
          let r = 0, g = 0, b = 0;
          for (let i = span.first, p = (j * nx + i) * 4; i <= span.last; i++, p += 4) {
            const weight = i === span.first ? span.head : i === span.last ? span.tail : 1;
            r += samples[p] * weight;
            g += samples[p + 1] * weight;
            b += samples[p + 2] * weight;
          }
          line[o] = r / span.sum;
          line[o + 1] = g / span.sum;
          line[o + 2] = b / span.sum;
        }
      }
      const weight = (j === first ? head : j === last ? tail : 1) / sum;
      for (let o = 0; o < total.length; o++) total[o] += line[o] * weight;
    }
    for (let o = 0; o < total.length; o += 3, out += 4) {
      pixels[out] = total[o];
      pixels[out + 1] = total[o + 1];
      pixels[out + 2] = total[o + 2];
      pixels[out + 3] = 255;
    }
  }
  return target;
}
class FunctionSamplesPattern extends BaseShadingPattern {
  constructor(IR) {
    super();
    [, this._samples, this._nx, this._ny, this._domain, this._shadingMatrix, this._bbox, this._background] = IR;
  }
  isModifyingCurrentTransform() {
    return true;
  }
  _paint(ctx, owner, transferMaps) {
    const [x0, x1, y0, y1] = this._domain;
    ctx.transform(...this._shadingMatrix);
    applyBoundingBox(ctx, [x0, y0, x1, y1]);
    const [a, b, c, d, e, f] = getCurrentTransform(ctx);
    const w = x1 - x0, h = y1 - y0;
    const left = a * x0 + c * y0 + e, top = b * x0 + d * y0 + f;
    const isSmall = (p, q) => Math.abs(p * w) < 0.01 && Math.abs(q * h) < 0.01;
    const isUpright = isSmall(b, c), isQuarterTurn = !isUpright && isSmall(a, d);
    let across, down, columns, rows;
    if (isUpright || isQuarterTurn) {
      // Exact device pixels, limited to the part of the canvas that is reached,
      // plus one repeated pixel so that smoothing never reaches past the raster.
      const { width, height } = ctx.canvas;
      const limit = (origin, size, end) => {
        const start = MathClamp(Math.floor(Math.min(origin, origin + size)) - 1, -1, end - 1);
        const stop = MathClamp(Math.ceil(Math.max(origin, origin + size)) + 1, start + 1, end + 1);
        return [start, stop - start];
      };
      const [originX, sizeX, endX, originY, sizeY, endY] = isUpright
        ? [left, a * w, width, top, d * h, height] : [top, b * w, height, left, c * h, width];
      let startX, startY;
      [startX, columns] = limit(originX, sizeX, endX);
      [startY, rows] = limit(originY, sizeY, endY);
      across = [originX - startX, sizeX];
      down = [originY - startY, sizeY];
      if (isUpright) ctx.setTransform(1, 0, 0, 1, startX, startY);
      else ctx.setTransform(0, 1, 1, 0, startY, startX);
    } else {
      // One repeated pixel around the raster keeps the smoothed edge opaque.
      const innerX = MathClamp(Math.round(Math.hypot(a, b) * Math.abs(w)), 1, this._nx);
      const innerY = MathClamp(Math.round(Math.hypot(c, d) * Math.abs(h)), 1, this._ny);
      columns = innerX + 2;
      rows = innerY + 2;
      across = [1, innerX];
      down = [1, innerY];
      ctx.translate(x0, y0);
      ctx.scale(w / innerX, h / innerY);
      ctx.translate(-1, -1);
    }
    const entry = owner.canvasFactory.create(columns, rows);
    entry.context.putImageData(resampleFunctionSamples(this._samples, this._nx, this._ny, across, down, columns, rows), 0, 0);
    transferMaps?.applyToCanvas(entry.context);
    const pattern = ctx.createPattern(entry.canvas, "no-repeat");
    owner.canvasFactory.destroy(entry);
    return { pattern, columns, rows };
  }
  getPattern(ctx, owner, inverse, pathType) {
    if (pathType !== PathType.SHADING) {
      ctx.setTransform(...owner.baseTransform);
      if (this.matrix) {
        ctx.transform(...this.matrix);
      }
    }
    applyBoundingBox(ctx, this._bbox);
    const transferMaps = owner.current.transferMapsFallback;
    if (!this._background || pathType === PathType.SHADING) {
      return this._paint(ctx, owner, transferMaps).pattern;
    }
    // The background also covers the area outside the domain, again with one
    // extra pixel around the canvas for the smoothing.
    const width = ctx.canvas.width + 2, height = ctx.canvas.height + 2;
    const entry = owner.canvasFactory.create(width, height), context = entry.context;
    context.fillStyle = Util.makeHexColor(...this._background);
    context.fillRect(0, 0, width, height);
    context.save();
    context.setTransform(1, 0, 0, 1, 1, 1);
    context.transform(...getCurrentTransform(ctx));
    const { pattern: domain, columns, rows } = this._paint(context, owner, null);
    context.fillStyle = domain;
    context.fillRect(0, 0, columns, rows);
    context.restore();
    transferMaps?.applyToCanvas(context);
    ctx.setTransform(1, 0, 0, 1, -1, -1);
    const pattern = ctx.createPattern(entry.canvas, "no-repeat");
    owner.canvasFactory.destroy(entry);
    return pattern;
  }
}
class DummyShadingPattern extends BaseShadingPattern {`
  ],
  [
    `    Util.singularValueDecompose2dScale(this.baseTransform, scale);
    return [matrixScaleX * scale[0], matrixScaleY * scale[1]];`,
    `    const [a, b, c, d] = this.patternBaseMatrix;
    const lengthX = Math.hypot(a, b), lengthY = Math.hypot(c, d);
    if (lengthY > lengthX * 1.001 && Math.abs(a * c + b * d) < lengthX * lengthY * 1e-6) return [lengthX, lengthY];
    Util.singularValueDecompose2dScale(this.baseTransform, scale);
    return [matrixScaleX * scale[0], matrixScaleY * scale[1]];`
  ],
  [
    `      return new MeshShadingPattern(IR);
    case "Dummy":`,
    `      return new MeshShadingPattern(IR);
    case "FunctionSamples":
      return new FunctionSamplesPattern(IR);
    case "Dummy":`
  ],
  [
    `  getOperatorList({
    intent = "display",`,
    `  // #1639: function shadings are sampled for a device scale. Only when a
  // larger step can still add detail, the page is read again under its own key.
  #forFunctionScale(intentArgs, viewport, transform) {
    const [a, b, c, d] = transform ? Util.transform(transform, viewport.transform) : viewport.transform;
    const wanted = Math.max(Math.hypot(a, b), Math.hypot(c, d));
    let functionScale = 2;
    while (functionScale < 16 && functionScale < wanted) functionScale *= 2;
    const baseKey = intentArgs.cacheKey;
    const variants = [...this._intentStates].filter(([, state]) => state.functionBaseKey === baseKey);
    const usable = variants.find(([, state]) => state.functionScale >= functionScale);
    if (usable) return { ...intentArgs, cacheKey: usable[0], functionScale: usable[1].functionScale };
    if (variants.length > 0 && !this._functionRefinable) {
      return { ...intentArgs, cacheKey: variants.at(-1)[0], functionScale: variants.at(-1)[1].functionScale };
    }
    for (const [key, state] of variants) {
      if (state.renderTasks?.size !== 0 || !state.operatorList?.lastChunk || state.streamReader) continue;
      this._intentStates.delete(key);
      // Object ids are unique per reading; shared ones ("g_") live elsewhere.
      const { fnArray, argsArray } = state.operatorList;
      for (let i = 0; i < fnArray.length; i++) {
        if (fnArray[i] !== OPS.dependency) continue;
        for (const id of argsArray[i]) {
          if (id.startsWith("g_") || !this.objs.has(id)) continue;
          this.objs.get(id)?.bitmap?.close();
          this.objs.delete(id);
        }
      }
      // Pattern ids carry their scale; keep them while another list may use them.
      if ([...this._intentStates.values()].some(other => (other.functionScale ?? 2) === state.functionScale)) continue;
      for (const [id] of [...this.objs]) {
        if (id.startsWith(\`pattern_fs\${state.functionScale}_\`)) this.objs.delete(id);
      }
    }
    const cacheKey = variants.length > 0 ? \`\${baseKey}_fs\${functionScale}\` : baseKey;
    this._intentStates.set(cacheKey, { __proto__: null, functionBaseKey: baseKey, functionScale });
    return { ...intentArgs, cacheKey, functionScale };
  }
  getOperatorList({
    intent = "display",`
  ],
  [
    `    const intentArgs = this._transport.getRenderingIntent(intent, annotationMode, printAnnotationStorage, isEditing);`,
    `    const intentArgs = this.#forFunctionScale(this._transport.getRenderingIntent(intent, annotationMode, printAnnotationStorage, isEditing), viewport, transform);`
  ],
  [
    `    annotationStorageSerializable,
    modifiedIds
  }) {
    const {
      map,`,
    `    annotationStorageSerializable,
    modifiedIds,
    functionScale
  }) {
    const {
      map,`
  ],
  [
    `      annotationStorage: map,
      modifiedIds
    }, undefined, transfer);
    const reader = readableStream.getReader();`,
    `      annotationStorage: map,
      modifiedIds,
      functionScale
    }, undefined, transfer);
    const reader = readableStream.getReader();`
  ],
  [
    `        case "Image":
        case "Pattern":
          pageProxy.objs.resolve(id, imageData);`,
    `        case "Image":
        case "Pattern":
          if (type === "Pattern" && imageData[8] === true) pageProxy._functionRefinable = true;
          pageProxy.objs.resolve(id, imageData);`
  ]
];

export function patchFunctionSamples(source) {
  return exactBackport(source, REPLACEMENTS, 'pdfjs-function-samples');
}
