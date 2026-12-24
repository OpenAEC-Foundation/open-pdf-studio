import * as pdfjs from 'pdfjs-dist';
import workerUrl from 'virtual:opds-pdfjs-worker-url';
import { state, createDocument } from '../js/core/state.js';
import { renderPageOffscreen } from '../js/pdf/exporter.js';
import { thinRuleFixture } from './pdfjs-thin-rule-fixture.mjs';
import { column } from './pdfjs-thin-rule-browser-probe.mjs';
export { renderRules } from './pdfjs-thin-rule-browser-probe.mjs';
pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;
// De echte rasterexport van de app.
export async function exportRules(route, options, scale) {
  const task = pdfjs.getDocument({ data: thinRuleFixture(route, options).slice() }), oldIndex = state.activeDocumentIndex;
  let doc, canvas;
  try {
    doc = createDocument(); doc.pdfDoc = await task.promise;
    state.documents.push(doc); state.activeDocumentIndex = state.documents.length - 1;
    canvas = await renderPageOffscreen(1, scale, { markeringen: false });
    return column(canvas);
  } finally {
    if (canvas) canvas.width = canvas.height = 0;
    if (doc && state.documents.includes(doc)) state.documents.splice(state.documents.indexOf(doc), 1);
    state.activeDocumentIndex = oldIndex; await task.destroy();
  }
}
