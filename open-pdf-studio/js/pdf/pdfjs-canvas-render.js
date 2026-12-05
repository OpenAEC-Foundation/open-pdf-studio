// PDF.js owns a canvas until its render promise settles, including cancellation.
// A newer zoom must wait before resizing it (which also clears its pixels).
import { begrensdeBacking, canvasBudget, reserveerBacking } from './canvas-budget.js';

const renders = new WeakMap();

export function renderPdfJsCanvas({ page, viewport, canvas, dpr, onResize, renderOptions }) {
  const previous = renders.get(canvas);
  const current = { task: null, done: null };
  renders.set(canvas, current);
  previous?.task?.cancel();
  current.done = (async () => {
    if (previous) await previous.done.catch(() => {});
    if (renders.get(canvas) !== current) return false;
    const options = await renderOptions();
    if (renders.get(canvas) !== current) return false;
    // Keep the logical page size for annotation and pointer coordinates. Only
    // the backing store is reduced when a large drawing exceeds the budget,
    // and again when WebKit gives the canvas no backing store at all (#1247):
    // a lower resolution instead of a white page.
    const maat = begrensdeBacking(viewport.width, viewport.height, dpr, { maxPixels: canvasBudget().maxCanvasPixels });
    const backing = reserveerBacking(canvas, maat.width, maat.height);
    if (!backing) throw new Error(`no canvas backing store for page (${maat.width}x${maat.height})`);
    const { ctx, width, height } = backing;
    canvas.style.width = Math.floor(viewport.width) + 'px';
    canvas.style.height = Math.floor(viewport.height) + 'px';
    onResize?.();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, width, height);
    current.task = page.render({ canvasContext: ctx, viewport, annotationMode: 0, ...options,
      transform: [width / viewport.width, 0, 0, height / viewport.height, 0, 0] });
    try {
      await current.task.promise;
    } catch (error) {
      if (renders.get(canvas) !== current && error?.name === 'RenderingCancelledException') return false;
      throw error;
    }
    return renders.get(canvas) === current;
  })().finally(() => {
    if (renders.get(canvas) === current) renders.delete(canvas);
  });
  return current.done;
}

// Stop the PDF.js render that owns `canvas`, if any (the canvas is being
// released, #1247). Its promise then resolves false, like a superseded render.
// A marker keeps the canvas owned until that render has settled, so a next
// render still waits for it (PDF.js may not draw on one canvas twice at once).
export function stopPdfJsCanvas(canvas) {
  const current = renders.get(canvas);
  if (!current) return false;
  const stopped = { task: null, done: current.done.then(() => false, () => false) };
  renders.set(canvas, stopped);
  current.task?.cancel();
  stopped.done.then(() => { if (renders.get(canvas) === stopped) renders.delete(canvas); });
  return true;
}
