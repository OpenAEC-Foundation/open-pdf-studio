// Derived from Mozilla PDF.js, Copyright Mozilla Foundation, Apache-2.0.
// https://www.apache.org/licenses/LICENSE-2.0
// #1319: transform-aware bounded meshes. PDF.js #22618/#22628/#22629, adapted to synchronous 6.4.299 evaluator.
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
  getIR([stepsX, stepsY]) {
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
    return ["Mesh", ShadingType.FUNCTION_BASED, posData, colData, vertexCount, this.bounds, this.bbox, this.background];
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
      const key = grid.join(",");
      let id = entry.ids.get(key);
      if (!id) {
        id = this._sendShadingPattern(parsed.getIR(grid));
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
    let id = \`pattern_\${this.idFactory.createObjId()}\`;
    if (this.parsingType3Font) {
      id = \`\${this.idFactory.getDocId()}_type3_\${id}\`;
      const buffer = compilePatternInfo(patternIR);
      this.handler.send("commonobj", [id, "Pattern", buffer], [buffer]);
    } else {
      this.handler.send("obj", [id, this.pageProxyId, "Pattern", patternIR]);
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
  ]
];

export function patchFunctionShading(source) {
  return exactBackport(source, REPLACEMENTS, "pdfjs-function-shading");
}
