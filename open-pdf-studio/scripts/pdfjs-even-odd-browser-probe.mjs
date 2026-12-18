// Test entry only; normal app/web-unit builds do not import this module.
import * as pdfjs from 'pdfjs-dist';
import workerUrl from 'virtual:opds-pdfjs-worker-url';
import { evenOddFixture } from './pdfjs-even-odd-fixture.mjs';
pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;
export async function renderFill(options, scale, cropped, baseline = false) {
  const control = '/control-pdfjs.mjs';
  const lib = baseline ? await import(/* @vite-ignore */ control) : pdfjs;
  lib.GlobalWorkerOptions.workerSrc = workerUrl;
  const task = lib.getDocument({ data: evenOddFixture(options).slice() });
  try {
    const doc = await task.promise, page = await doc.getPage(1);
    const viewport = page.getViewport({ scale });
    const canvas = document.createElement('canvas');
    canvas.width = (cropped ? 80 : 100) * scale; canvas.height = 100 * scale;
    await page.render({ canvas, viewport, ...(cropped ? { transform: [1,0,0,1,-20*scale,0] } : {}) }).promise;
    const center = [...canvas.getContext('2d').getImageData((cropped ? 40 : 60)*scale,50*scale,1,1).data];
    return { png: canvas.toDataURL('image/png'), center };
  } finally { await task.destroy(); }
}
