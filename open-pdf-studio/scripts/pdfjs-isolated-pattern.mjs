// #1575: adaptation of Mozilla PDF.js proposal #22801 at 9edbf24aeb05.
// Apache-2.0, Copyright Mozilla Foundation.
// https://www.apache.org/licenses/LICENSE-2.0
// The proposal is not merged/released. Qualify against pinned 6.4.299;
// preserve the existing repeating-cell path and other display backports.
const REPLACEMENTS = [
  [`  _renderTileCanvas(owner, opIdx, dimx, dimy) {
    const [x0, y0, x1, y1] = this.bbox;
    const tmpCanvas = owner.canvasFactory.create(dimx.size, dimy.size);
    const tmpCtx = tmpCanvas.context;
    const graphics = this.canvasGraphicsFactory.createCanvasGraphics(tmpCtx, opIdx);
    graphics.groupLevel = owner.groupLevel;
    graphics.current.transferMapsFallback = owner.current.transferMapsFallback;
    this.setFillAndStrokeStyleToContext(graphics, this.paintType, this.color);
    tmpCtx.translate(-dimx.scale * x0, -dimy.scale * y0);
    graphics.transform(0, dimx.scale, 0, 0, dimy.scale, 0, 0);
    tmpCtx.save();
    graphics.dependencyTracker?.save();
    this.clipBbox(graphics, x0, y0, x1, y1);
    graphics.baseTransform = getCurrentTransform(graphics.ctx);
    graphics.executeOperatorList(this.operatorList);
    graphics.endDrawing();
    graphics.dependencyTracker?.restore();
    tmpCtx.restore();
    return tmpCanvas;
  }
`, `  _renderTileCanvas(owner, opIdx, dimx, dimy) {
    const [x0, y0] = this.bbox;
    const tmpCanvas = owner.canvasFactory.create(dimx.size, dimy.size);
    tmpCanvas.context.translate(-dimx.scale * x0, -dimy.scale * y0);
    this._paintTile(owner, opIdx, tmpCanvas.context, [dimx.scale, 0, 0, dimy.scale, 0, 0]);
    return tmpCanvas;
  }
  _paintTile(owner, opIdx, tmpCtx, transform) {
    const [x0, y0, x1, y1] = this.bbox;
    const graphics = this.canvasGraphicsFactory.createCanvasGraphics(tmpCtx, opIdx);
    graphics.groupLevel = owner.groupLevel;
    graphics.current.transferMapsFallback = owner.current.transferMapsFallback;
    this.setFillAndStrokeStyleToContext(graphics, this.paintType, this.color);
    graphics.transform(0, ...transform);
    tmpCtx.save();
    graphics.dependencyTracker?.save();
    this.clipBbox(graphics, x0, y0, x1, y1);
    graphics.baseTransform = getCurrentTransform(graphics.ctx);
    graphics.executeOperatorList(this.operatorList);
    graphics.endDrawing();
    graphics.dependencyTracker?.restore();
    tmpCtx.restore();
  }
  _drawClippedTile(owner, opIdx) {
    // #1575: keep device resolution, tile translation and destination clipping.
    const bounds = owner.current.getClippedPathBoundingBox();
    if (!bounds) return;
    const x = Math.max(0, Math.floor(bounds[0]));
    const y = Math.max(0, Math.floor(bounds[1]));
    const right = Math.min(owner.ctx.canvas.width, Math.ceil(bounds[2]));
    const bottom = Math.min(owner.ctx.canvas.height, Math.ceil(bounds[3]));
    if (!(right > x && bottom > y)) return;
    // No allocation proportional to the unbounded pattern BBox: at most the
    // reachable destination pixels, including for rotated/sheared cells.
    const tmpCanvas = owner.canvasFactory.create(right - x, bottom - y);
    try {
      const transform = getCurrentTransform(owner.ctx);
      transform[4] -= x;
      transform[5] -= y;
      this._paintTile(owner, opIdx, tmpCanvas.context, transform);
      owner.ctx.setTransform(1, 0, 0, 1, 0, 0);
      owner.ctx.drawImage(tmpCanvas.canvas, x, y);
    } finally {
      owner.canvasFactory.destroy(tmpCanvas);
    }
  }
`],
  [`      const tmpCanvas = this._renderTileCanvas(owner, opIdx, dimx, dimy);
      owner.ctx.drawImage(tmpCanvas.canvas, x0, y0, bboxWidth, bboxHeight);
      owner.canvasFactory.destroy(tmpCanvas);`, `      if (bboxWidth * combinedScaleX > dimx.size || bboxHeight * combinedScaleY > dimy.size) {
        this._drawClippedTile(owner, opIdx);
      } else {
        const tmpCanvas = this._renderTileCanvas(owner, opIdx, dimx, dimy);
        owner.ctx.drawImage(tmpCanvas.canvas, x0, y0, bboxWidth, bboxHeight);
        owner.canvasFactory.destroy(tmpCanvas);
      }`]
];
export function patchIsolatedPatternCrop(source) {
  const complete = REPLACEMENTS.every(([before, after]) => source.split(after).length === 2 && !source.includes(before));
  if (complete) return source;
  if (!REPLACEMENTS.every(([before, after]) => source.split(before).length === 2 && !source.includes(after)) || source.includes('_drawClippedTile(')) {
    throw new Error('PDF.js isolated-pattern fix no longer matches; qualify pdf.mjs before updating PDF.js (#1575).');
  }
  for (const [before, after] of REPLACEMENTS) source = source.replace(before, after);
  return source;
}
