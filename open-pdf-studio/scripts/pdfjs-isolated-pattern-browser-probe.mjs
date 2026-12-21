import * as pdfjs from 'pdfjs-dist';
import workerUrl from 'virtual:opds-pdfjs-worker-url';
import { isolatedPatternFixture } from './pdfjs-isolated-pattern-fixture.mjs';
pdfjs.GlobalWorkerOptions.workerSrc=workerUrl;
export async function renderPattern(options,scale,crop='full',baseline=false) {
  const control='/control-pdfjs.mjs';
  const lib=baseline?await import(/* @vite-ignore */ control):pdfjs;
  lib.GlobalWorkerOptions.workerSrc=workerUrl;
  const task=lib.getDocument({data:isolatedPatternFixture(options).slice()});
  const canvas=document.createElement('canvas');
  try {
    const page=await (await task.promise).getPage(1),clipped=crop!=='full';
    canvas.width=(options.thin?200:clipped?150:600)*scale;canvas.height=(options.thin?100:clipped?300:600)*scale;
    const viewport=page.getViewport({scale,...(crop==='offset'?{offsetX:-450*scale,offsetY:-150*scale}:{})});
    await page.render({canvas,viewport,...(crop==='transform'?{transform:[1,0,0,1,-450*scale,-150*scale]}:{})}).promise;
    const center=[...canvas.getContext('2d').getImageData((options.thin?100:clipped?75:525)*scale,(options.thin?50:clipped?150:300)*scale,1,1).data];
    return {png:canvas.toDataURL('image/png'),center};
  } finally {canvas.width=canvas.height=0;await task.destroy();}
}
