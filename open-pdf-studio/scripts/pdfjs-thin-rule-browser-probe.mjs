import * as pdfjs from 'pdfjs-dist';
import workerUrl from 'virtual:opds-pdfjs-worker-url';
import { thinRuleFixture } from './pdfjs-thin-rule-fixture.mjs';
import { renderPdfJsCanvas } from '../js/pdf/pdfjs-canvas-render.js';
pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;
export function column(canvas) {
  const { data } = canvas.getContext('2d').getImageData(canvas.width >> 1, 0, 1, canvas.height);
  return Array.from({ length: canvas.height }, (_, y) => [...data.subarray(y * 4, y * 4 + 4)]);
}
// De weergaveroute van de app: hetzelfde canvas, dpr als extra transform.
export async function renderRules(route, options, scale, dpr) {
  const task = pdfjs.getDocument({ data: thinRuleFixture(route, options).slice() });
  const canvas = document.createElement('canvas');
  try {
    const page = await (await task.promise).getPage(1);
    const started = performance.now();
    await renderPdfJsCanvas({ page, viewport: page.getViewport({ scale: scale / dpr }), canvas, dpr, renderOptions: async () => ({}) });
    return { line: column(canvas), ms: performance.now() - started };
  } finally { canvas.width = canvas.height = 0; await task.destroy(); }
}
