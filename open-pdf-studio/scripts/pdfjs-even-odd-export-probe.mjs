import * as pdfjs from 'pdfjs-dist';
import workerUrl from 'virtual:opds-pdfjs-worker-url';
import { state, createDocument } from '../js/core/state.js';
import { renderPageOffscreen, canvasToBytes } from '../js/pdf/exporter.js';
import { evenOddFixture } from './pdfjs-even-odd-fixture.mjs';
export { renderFill } from './pdfjs-even-odd-browser-probe.mjs';
pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;
export async function exportFill(options, scale, cropped) {
  const task = pdfjs.getDocument({ data: evenOddFixture(options).slice() });
  const oldIndex = state.activeDocumentIndex;
  let doc;
  try {
    doc = createDocument(); doc.pdfDoc = await task.promise;
    state.documents.push(doc); state.activeDocumentIndex = state.documents.length - 1;
    const deel = cropped ? { x: 20*scale, y: 0, breedte: 80*scale, hoogte: 100*scale } : null;
    const canvas = await renderPageOffscreen(1, scale, { deel, markeringen: false });
    return Array.from(await canvasToBytes(canvas, 'png'));
  } finally {
    if (doc && state.documents.includes(doc)) state.documents.splice(state.documents.indexOf(doc), 1);
    state.activeDocumentIndex = oldIndex;
    await task.destroy();
  }
}
