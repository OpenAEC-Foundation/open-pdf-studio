// Derived from Mozilla PDF.js, Copyright Mozilla Foundation, Apache-2.0.
// https://www.apache.org/licenses/LICENSE-2.0
// #1319: transform-aware bounded meshes. PDF.js #22618/#22628/#22629, adapted to synchronous 6.4.299 evaluator.
// #1639: thin rules inside a function get a bounded raster of samples at the
// device scale (sent by the display side, see pdfjs-function-samples.mjs). The
// mesh stays for functions it already reproduces, so gradients do not change.
import { exactBackport } from './pdfjs-exact-backport.mjs';

const REPLACEMENTS = [
  [
    `class FunctionBasedShading extends BaseShading {
  static MAX_STEP_COUNT = 512;
  constructor(dict, xref, resources, pdfFunctionFactory, globalColorSpaceCache, localColorSpaceCache) {
    super();
    this.bbox = lookupNormalRect(dict.getArray("BBox"), null);
    const cs = ColorSpaceUtils.parse({
      cs: dict.getRaw("CS") || dict.getRaw("ColorSpace"),
      xref,
      resources,
      pdfFunctionFactory,
      globalColorSpaceCache,
      localColorSpaceCache
    });
    this.background = dict.has("Background") ? cs.getRgb(dict.get("Background"), 0) : null;
    const fnObj = dict.getRaw("Function");
    if (!fnObj) {
      throw new FormatError("FunctionBasedShading: missing /Function");
    }
    const fn = parseShadingFunction(fnObj, pdfFunctionFactory, 2, cs.numComps);
    const [x0, x1, y0, y1] = lookupRect(dict.getArray("Domain"), [0, 1, 0, 1]);
    const matrix = lookupMatrix(dict.getArray("Matrix"), IDENTITY_MATRIX);
    this.bounds = BBOX_INIT.slice();
    Util.axialAlignedBoundingBox([x0, y0, x1, y1], matrix, this.bounds);
    const bboxW = this.bounds[2] - this.bounds[0];
    const bboxH = this.bounds[3] - this.bounds[1];
    const stepsX = MathClamp(Math.ceil(bboxW), 1, FunctionBasedShading.MAX_STEP_COUNT);
    const stepsY = MathClamp(Math.ceil(bboxH), 1, FunctionBasedShading.MAX_STEP_COUNT);
    const verticesPerRow = stepsX + 1;
    const totalVertices = (stepsY + 1) * verticesPerRow;
    const coords = this.coords = new Float32Array(totalVertices * 2);
    const colors = this.colors = new Uint8ClampedArray(totalVertices * 4);
    const {
      numComps
    } = cs;
    const xyBuf = new Float32Array(2);
    const batchSize = getColorConversionBatchSize(totalVertices, numComps);
    const comps = new Float32Array(batchSize * numComps);
    const rangeX = (x1 - x0) / stepsX;
    const rangeY = (y1 - y0) / stepsY;
    const halfStepX = rangeX / 2;
    const halfStepY = rangeY / 2;
    let coordOffset = 0;
    let compOffset = 0;
    let batchCount = 0;
    let colorOffset = 0;
    for (let row = 0; row <= stepsY; row++) {
      const yDomain = y0 + rangeY * row;
      xyBuf[1] = row === stepsY ? yDomain - halfStepY : yDomain;
      for (let col = 0; col <= stepsX; col++) {
        const xDomain = x0 + rangeX * col;
        xyBuf[0] = col === stepsX ? xDomain - halfStepX : xDomain;
        fn(xyBuf, 0, comps, compOffset);
        compOffset += numComps;
        batchCount++;
        coords[coordOffset] = xDomain;
        coords[coordOffset + 1] = yDomain;
        Util.applyTransform(coords, matrix, coordOffset);
        coordOffset += 2;
        if (batchCount === batchSize) {
          cs.getRgbItems(comps, batchCount, colors, colorOffset, 1);
          colorOffset += batchCount * 4;
          compOffset = batchCount = 0;
        }
      }
    }
    if (batchCount > 0) {
      cs.getRgbItems(comps, batchCount, colors, colorOffset, 1);
    }
    const ps = new Uint32Array(totalVertices);
    for (let i = 0; i < totalVertices; i++) {
      ps[i] = i;
    }
    this.figures = [{
      type: MeshFigureType.LATTICE,
      coords: ps,
      colors: new Uint32Array(ps),
      verticesPerRow
    }];
  }
  getIR() {
    const {
      posData,
      colData,
      vertexCount
    } = buildMeshVertexData(this.coords, this.colors, this.figures);
    return ["Mesh", ShadingType.FUNCTION_BASED, posData, colData, vertexCount, this.bounds, this.bbox, this.background];
  }
}`,
    `class FunctionBasedShading extends BaseShading {
  static MAX_STEP_COUNT = 512;
  static MAX_FINE_AXIS = 8192;
  static MAX_FINE_SAMPLES = 1 << 23;
  static MESH_TOLERANCE = 8;
  constructor(dict, xref, resources, pdfFunctionFactory, globalColorSpaceCache, localColorSpaceCache) {
    super();
    this.bbox = lookupNormalRect(dict.getArray("BBox"), null);
    const cs = ColorSpaceUtils.parse({
      cs: dict.getRaw("CS") || dict.getRaw("ColorSpace"),
      xref,
      resources,
      pdfFunctionFactory,
      globalColorSpaceCache,
      localColorSpaceCache
    });
    this.background = dict.has("Background") ? cs.getRgb(dict.get("Background"), 0) : null;
    const fnObj = dict.getRaw("Function");
    if (!fnObj) {
      throw new FormatError("FunctionBasedShading: missing /Function");
    }
    const fn = parseShadingFunction(fnObj, pdfFunctionFactory, 2, cs.numComps);
    const [x0, x1, y0, y1] = this.domain = lookupRect(dict.getArray("Domain"), [0, 1, 0, 1]);
    const matrix = this.matrix = lookupMatrix(dict.getArray("Matrix"), IDENTITY_MATRIX);
    this.bounds = BBOX_INIT.slice();
    Util.axialAlignedBoundingBox([x0, y0, x1, y1], matrix, this.bounds);
    this.cs = cs;
    this.fn = fn;
  }
  getSamplingGrid(transform) {
    const [x0, x1, y0, y1] = this.domain;
    const [a, b, c, d] = Util.transform(transform, this.matrix);
    const steps = (span, scale) => MathClamp(Math.ceil(Math.abs(span) * scale), 1, FunctionBasedShading.MAX_STEP_COUNT);
    return [steps(x1 - x0, Math.hypot(a, b)), steps(y1 - y0, Math.hypot(c, d))];
  }
  // #1639: samples at twice the device resolution, for correct rule widths.
  // Null when the transform gives no usable size; capped grids are final.
  getFineGrid(transform, scale) {
    const [x0, x1, y0, y1] = this.domain;
    const [a, b, c, d] = Util.transform(transform, this.matrix);
    const width = Math.abs(x1 - x0) * Math.hypot(a, b) * scale * 2;
    const height = Math.abs(y1 - y0) * Math.hypot(c, d) * scale * 2;
    if (!(width > 0 && height > 0)) return null;
    let nx = MathClamp(Math.ceil(width), 1, FunctionBasedShading.MAX_FINE_AXIS);
    let ny = MathClamp(Math.ceil(height), 1, FunctionBasedShading.MAX_FINE_AXIS);
    const shrink = Math.sqrt(FunctionBasedShading.MAX_FINE_SAMPLES / (nx * ny));
    if (shrink < 1) {
      nx = Math.floor(nx * shrink);
      ny = Math.floor(ny * shrink);
    }
    return { nx, ny, capped: nx < width || ny < height };
  }
  // Returns the samples, or null when the mesh colors already describe them or
  // when the work budget of the page is used up.
  getFineSamples({ nx, ny }, stepsX, stepsY, meshColors, budget) {
    if (nx * ny > budget.samples) return null;
    budget.samples -= nx * ny;
    const { cs, fn } = this;
    const [x0, x1, y0, y1] = this.domain;
    const samples = new Uint8ClampedArray(nx * ny * 4);
    const comps = new Float32Array(nx * cs.numComps);
    const xyBuf = new Float32Array(2);
    // The last mesh vertex holds the color half a step inside the domain.
    const locate = (i, count, steps) => {
      const position = (i + 0.5) / count * steps;
      const cell = Math.min(Math.floor(position), steps - 1);
      return [cell, (position - cell) * (cell === steps - 1 ? 2 : 1)];
    };
    const cells = new Uint16Array(nx), weights = new Float32Array(nx);
    for (let i = 0; i < nx; i++) [cells[i], weights[i]] = locate(i, nx, stepsX);
    const start = Date.now();
    let differs = false;
    for (let j = 0; j < ny; j++) {
      xyBuf[1] = y0 + (y1 - y0) * (j + 0.5) / ny;
      for (let i = 0, offset = 0; i < nx; i++, offset += cs.numComps) {
        xyBuf[0] = x0 + (x1 - x0) * (i + 0.5) / nx;
        fn(xyBuf, 0, comps, offset);
      }
      const rowOffset = j * nx * 4;
      cs.getRgbItems(comps, nx, samples, rowOffset, 1);
      if (Date.now() - start > budget.time) {
        budget.time = 0;
        return null;
      }
      if (differs) continue;
      const [row, wy] = locate(j, ny, stepsY);
      const top = row * (stepsX + 1) * 4, bottom = top + (stepsX + 1) * 4;
      for (let i = 0; i < nx && !differs; i++) {
        const left = cells[i] * 4, wx = weights[i];
        for (let k = 0; k < 3; k++) {
          const upper = meshColors[top + left + k] * (1 - wx) + meshColors[top + left + 4 + k] * wx;
          const lower = meshColors[bottom + left + k] * (1 - wx) + meshColors[bottom + left + 4 + k] * wx;
          const color = MathClamp(upper * (1 - wy) + lower * wy, 0, 255);
          if (Math.abs(color - samples[rowOffset + i * 4 + k]) > FunctionBasedShading.MESH_TOLERANCE) differs = true;
        }
      }
    }
    budget.time -= Date.now() - start;
    return differs ? samples : null;
  }
  getIR([stepsX, stepsY], fineGrid = null, budget = null) {
    const { cs, fn, matrix } = this;
    const [x0, x1, y0, y1] = this.domain;
    const verticesPerRow = stepsX + 1;
    const totalVertices = (stepsY + 1) * verticesPerRow;
    const coords = new Float32Array(totalVertices * 2);
    const colors = new Uint8ClampedArray(totalVertices * 4);
    const {
      numComps
    } = cs;
    const xyBuf = new Float32Array(2);
    const batchSize = getColorConversionBatchSize(totalVertices, numComps);
    const comps = new Float32Array(batchSize * numComps);
    const rangeX = (x1 - x0) / stepsX;
    const rangeY = (y1 - y0) / stepsY;
    const halfStepX = rangeX / 2;
    const halfStepY = rangeY / 2;
    let coordOffset = 0;
    let compOffset = 0;
    let batchCount = 0;
    let colorOffset = 0;
    for (let row = 0; row <= stepsY; row++) {
      const yDomain = y0 + rangeY * row;
      xyBuf[1] = row === stepsY ? yDomain - halfStepY : yDomain;
      for (let col = 0; col <= stepsX; col++) {
        const xDomain = x0 + rangeX * col;
        xyBuf[0] = col === stepsX ? xDomain - halfStepX : xDomain;
        fn(xyBuf, 0, comps, compOffset);
        compOffset += numComps;
        batchCount++;
        coords[coordOffset] = xDomain;
        coords[coordOffset + 1] = yDomain;
        Util.applyTransform(coords, matrix, coordOffset);
        coordOffset += 2;
        if (batchCount === batchSize) {
          cs.getRgbItems(comps, batchCount, colors, colorOffset, 1);
          colorOffset += batchCount * 4;
          compOffset = batchCount = 0;
        }
      }
    }
    if (batchCount > 0) {
      cs.getRgbItems(comps, batchCount, colors, colorOffset, 1);
    }
    const refinable = !!fineGrid && !fineGrid.capped;
    const samples = fineGrid && budget.time > 0 ? this.getFineSamples(fineGrid, stepsX, stepsY, colors, budget) : null;
    if (samples) {
      return ["FunctionSamples", samples, fineGrid.nx, fineGrid.ny, this.domain, matrix, this.bbox, this.background, refinable];
    }
    const ps = new Uint32Array(totalVertices);
    for (let i = 0; i < totalVertices; i++) {
      ps[i] = i;
    }
    const figures = [{
      type: MeshFigureType.LATTICE,
      coords: ps,
      colors: new Uint32Array(ps),
      verticesPerRow
    }];
    const {
      posData,
      colData,
      vertexCount
    } = buildMeshVertexData(coords, colors, figures);
    return ["Mesh", ShadingType.FUNCTION_BASED, posData, colData, vertexCount, this.bounds, this.bbox, this.background, refinable];
  }
}`
  ],
  [
    `  parseShading({
    shading,
    resources,
    localColorSpaceCache,
    localShadingPatternCache
  }) {
    let id = localShadingPatternCache.get(shading);
    if (id) {
      return id;
    }
    let patternIR;
    try {
      const shadingFill = Pattern.parseShading(shading, this.xref, resources, this._pdfFunctionFactory, this.globalColorSpaceCache, localColorSpaceCache);
      patternIR = shadingFill.getIR();
    } catch (reason) {
      if (reason instanceof AbortException) {
        return null;
      }
      if (this.options.ignoreErrors) {
        warn(\`parseShading - ignoring shading: "\${reason}".\`);
        localShadingPatternCache.set(shading, null);
        return null;
      }
      throw reason;
    }
    id = \`pattern_\${this.idFactory.createObjId()}\`;
    if (this.parsingType3Font) {
      id = \`\${this.idFactory.getDocId()}_type3_\${id}\`;
    }
    localShadingPatternCache.set(shading, id);
    if (this.parsingType3Font) {
      const buffer = compilePatternInfo(patternIR);
      this.handler.send("commonobj", [id, "Pattern", buffer], [buffer]);
    } else {
      this.handler.send("obj", [id, this.pageProxyId, "Pattern", patternIR]);
    }
    return id;
  }`,
    `  parseShading({ shading, resources, localColorSpaceCache, localShadingPatternCache, transform = IDENTITY_MATRIX }) {
    const cached = localShadingPatternCache.get(shading);
    if (typeof cached === "string") return cached;
    try {
      const parsed = cached?.parsed ?? Pattern.parseShading(shading, this.xref, resources, this._pdfFunctionFactory, this.globalColorSpaceCache, localColorSpaceCache);
      if (!(parsed instanceof FunctionBasedShading)) {
        const id = this._sendShadingPattern(parsed.getIR());
        localShadingPatternCache.set(shading, id);
        return id;
      }
      const entry = cached ?? { parsed, ids: new Map() };
      const grid = parsed.getSamplingGrid(transform);
      // A Type 3 glyph uses a binary form that only knows the mesh.
      const sampling = this._functionSampling;
      const fineGrid = this.parsingType3Font ? null : parsed.getFineGrid(transform, sampling.scale);
      const key = [...grid, fineGrid?.nx, fineGrid?.ny].join(",");
      let id = entry.ids.get(key);
      if (!id) {
        id = this._sendShadingPattern(parsed.getIR(grid, fineGrid, sampling));
        // Bound lookup metadata; already-emitted meshes remain owned by the operator list.
        if (entry.ids.size >= 8) entry.ids.delete(entry.ids.keys().next().value);
        entry.ids.set(key, id);
      }
      localShadingPatternCache.set(shading, entry);
      return id;
    } catch (reason) {
      if (reason instanceof AbortException) return null;
      if (this.options.ignoreErrors) {
        warn(\`parseShading - ignoring shading: "\${reason}".\`);
        return null;
      }
      throw reason;
    }
  }
  _sendShadingPattern(patternIR) {
    let id = \`pattern_fs\${this._functionSampling.scale}_\${this.idFactory.createObjId()}\`;
    if (this.parsingType3Font) {
      id = \`\${this.idFactory.getDocId()}_type3_\${id}\`;
      const buffer = compilePatternInfo(patternIR);
      this.handler.send("commonobj", [id, "Pattern", buffer], [buffer]);
    } else {
      this.handler.send("obj", [id, this.pageProxyId, "Pattern", patternIR], patternIR[0] === "FunctionSamples" ? [patternIR[1].buffer] : undefined);
    }
    return id;
  }`
  ],
  [
    `    const patterns = resources.get("Pattern") || Dict.empty;
    const stateManager = new StateManager(initialState);`,
    `    const patterns = resources.get("Pattern") || Dict.empty;
    const baseTransform = initialState.ctm;
    const stateManager = new StateManager(initialState);`
  ],
  [
    `    await this.getOperatorList({
      stream: xobj,`,
    `    if (matrix) initialState.ctm = Util.transform(initialState.ctm, matrix);
    await this.getOperatorList({
      stream: xobj,`
  ],
  [
    `self.handleColorN(operatorList, OPS.setFillColorN, args, cs, patterns, resources, task, localColorSpaceCache, localTilingPatternCache, localShadingPatternCache, seenRefs)`,
    `self.handleColorN(operatorList, OPS.setFillColorN, args, cs, patterns, resources, task, localColorSpaceCache, localTilingPatternCache, localShadingPatternCache, seenRefs, baseTransform)`
  ],
  [
    `self.handleColorN(operatorList, OPS.setStrokeColorN, args, cs, patterns, resources, task, localColorSpaceCache, localTilingPatternCache, localShadingPatternCache, seenRefs)`,
    `self.handleColorN(operatorList, OPS.setStrokeColorN, args, cs, patterns, resources, task, localColorSpaceCache, localTilingPatternCache, localShadingPatternCache, seenRefs, baseTransform)`
  ],
  [
    `  handleColorN(operatorList, fn, args, cs, patterns, resources, task, localColorSpaceCache, localTilingPatternCache, localShadingPatternCache, seenRefs) {`,
    `  handleColorN(operatorList, fn, args, cs, patterns, resources, task, localColorSpaceCache, localTilingPatternCache, localShadingPatternCache, seenRefs, baseTransform) {`
  ],
  [
    `          const shading = dict.get("Shading");
          const objId = this.parseShading({
            shading,
            resources,
            localColorSpaceCache,
            localShadingPatternCache
          });
          if (objId) {
            const matrix = lookupMatrix(dict.getArray("Matrix"), null);`,
    `          const shading = dict.get("Shading");
          const matrix = lookupMatrix(dict.getArray("Matrix"), null);
          const objId = this.parseShading({
            shading, resources, localColorSpaceCache, localShadingPatternCache,
            transform: matrix ? Util.transform(baseTransform, matrix) : baseTransform
          });
          if (objId) {`
  ],
  [
    `            const patternId = self.parseShading({
              shading,
              resources,
              localColorSpaceCache,
              localShadingPatternCache
            });`,
    `            const patternId = self.parseShading({
              shading, resources, localColorSpaceCache, localShadingPatternCache,
              transform: stateManager.state.ctm
            });`
  ],
  [
    `  handleTilingType(fn, color, resources, pattern, patternDict, operatorList, task, localTilingPatternCache, seenRefs) {
    const tilingOpList = new CheckedOperatorList();`,
    `  handleTilingType(fn, color, resources, pattern, patternDict, operatorList, task, localTilingPatternCache, seenRefs, baseTransform) {
    const tilingOpList = new CheckedOperatorList();
    const matrix = lookupMatrix(patternDict.getArray("Matrix"), null);
    const initialState = new EvalState();
    initialState.ctm = matrix ? Util.transform(baseTransform, matrix) : baseTransform;`
  ],
  [
    `this.handleTilingType(fn, color, resources, pattern, dict, operatorList, task, localTilingPatternCache, seenRefs)`,
    `this.handleTilingType(fn, color, resources, pattern, dict, operatorList, task, localTilingPatternCache, seenRefs, baseTransform)`
  ],
  [
    `      operatorList: tilingOpList,
      prevRefs: seenRefs`,
    `      operatorList: tilingOpList,
      initialState,
      prevRefs: seenRefs`
  ],
  [
    `    await evaluator.getOperatorList({
      stream: appearance,`,
    `    const initialState = new EvalState();
    initialState.ctm = Util.transform(transform, matrix);
    await evaluator.getOperatorList({
      stream: appearance,`
  ],
  [
    `      fallbackFontDict: this._fallbackFontDict
    });`,
    `      fallbackFontDict: this._fallbackFontDict,
      initialState
    });`
  ],
  // #1639: device scale per operator list, and one sampling budget per page.
  [
    `    this.options = options || DefaultPartialEvaluatorOptions;`,
    `    this.options = options || DefaultPartialEvaluatorOptions;
    this._functionSampling = { scale: 2, samples: 1 << 24, time: 2000 };`
  ],
  [
    `      cacheKey,
      annotationStorage,
      modifiedIds
    }, sink) {`,
    `      cacheKey,
      annotationStorage,
      modifiedIds,
      functionScale
    }, sink) {`
  ],
  [
    `          modifiedIds,
          pageIndex,
          pageProxyId
        }).then(() => {`,
    `          modifiedIds,
          functionScale,
          pageIndex,
          pageProxyId
        }).then(() => {`
  ],
  [
    `    annotationStorage = null,
    modifiedIds = null
  }) {
    const contentStreamPromise = this.getContentStream();`,
    `    annotationStorage = null,
    modifiedIds = null,
    functionScale = 2
  }) {
    const contentStreamPromise = this.getContentStream();`
  ],
  [
    `    const partialEvaluator = this._createPartialEvaluator(handler, pageIndex, pageProxyId);`,
    `    const partialEvaluator = this._createPartialEvaluator(handler, pageIndex, pageProxyId);
    partialEvaluator._functionSampling.scale = functionScale;`
  ]
];

export function patchFunctionShading(source) {
  return exactBackport(source, REPLACEMENTS, "pdfjs-function-shading");
}
