import * as pdfjs from 'pdfjs-dist';
import workerUrl from 'virtual:opds-pdfjs-worker-url';
import { state,createDocument } from '../js/core/state.js';
import { renderPageOffscreen,canvasToBytes } from '../js/pdf/exporter.js';
import { isolatedPatternFixture } from './pdfjs-isolated-pattern-fixture.mjs';
export { renderPattern } from './pdfjs-isolated-pattern-browser-probe.mjs';
pdfjs.GlobalWorkerOptions.workerSrc=workerUrl;
export async function exportPattern(options,scale) {
  const task=pdfjs.getDocument({data:isolatedPatternFixture(options).slice()}),oldIndex=state.activeDocumentIndex;
  let doc,canvas;
  try {
    doc=createDocument();doc.pdfDoc=await task.promise;
    state.documents.push(doc);state.activeDocumentIndex=state.documents.length-1;
    const deel=options.thin?{x:50*scale,y:0,breedte:100*scale,hoogte:100*scale}:{x:450*scale,y:150*scale,breedte:150*scale,hoogte:300*scale};
    canvas=await renderPageOffscreen(1,scale,{deel,markeringen:false});
    return Array.from(await canvasToBytes(canvas,'png'));
  } finally {
    if(canvas)canvas.width=canvas.height=0;
    if(doc&&state.documents.includes(doc))state.documents.splice(state.documents.indexOf(doc),1);
    state.activeDocumentIndex=oldIndex;await task.destroy();
  }
}
