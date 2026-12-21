import { readFileSync, writeFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { createRequire } from 'node:module';
import { isolatedPatternFixture } from './pdfjs-isolated-pattern-fixture.mjs';
import { patchPdfjsDisplay, patchPdfjsWorker } from './pdfjs-postscript-progress.mjs';
import { patchEvenOddFill } from './pdfjs-even-odd-fill.mjs';
import { patchSoftMaskBounds } from './pdfjs-soft-mask-bounds.mjs';
import { patchKnockoutBounds } from './pdfjs-knockout-bounds.mjs';
const require=createRequire(import.meta.url), lib=require('@napi-rs/canvas');
globalThis.DOMMatrix ??=lib.DOMMatrix; globalThis.Path2D ??=lib.Path2D; globalThis.ImageData ??=lib.ImageData;
class CanvasFactory {
  create(w,h) { const canvas=lib.createCanvas(w,h); return {canvas,context:canvas.getContext('2d')}; }
  reset(e,w,h){e.canvas.width=w;e.canvas.height=h;}
  destroy(e){e.canvas.width=e.canvas.height=0;e.canvas=null;e.context=null;}
}
const [mode='patched',build='legacy',original]=process.argv.slice(2);
const temp=mkdtempSync(join(tmpdir(),'opds-pattern-'));
try {
  const modulePath=`pdfjs-dist/${build==='legacy'?'legacy/':''}build/pdf.mjs`;
  const raw=readFileSync(require.resolve(modulePath),'utf8');
  writeFileSync(join(temp,'pdf.mjs'),mode==='baseline'?patchEvenOddFill(patchSoftMaskBounds(patchKnockoutBounds(raw))):patchPdfjsDisplay(raw));
  writeFileSync(join(temp,'pdf.worker.mjs'),patchPdfjsWorker(readFileSync(require.resolve(modulePath.replace('pdf.mjs','pdf.worker.mjs')),'utf8')));
  const pdfjs=await import(pathToFileURL(join(temp,'pdf.mjs')).href);
  pdfjs.GlobalWorkerOptions.workerSrc=pathToFileURL(join(temp,'pdf.worker.mjs')).href;
  for(const thin of [false,true]) {
    const data=!thin && original ? new Uint8Array(readFileSync(original)) : isolatedPatternFixture({thin});
    const task=pdfjs.getDocument({data:data.slice(),CanvasFactory,verbosity:0});
    try {
      const page=await (await task.promise).getPage(1);
      for(const scale of thin?[1]:[6,10]) for(const crop of thin?['full']:['full','transform','offset']) {
        const clipped=crop!=='full',w=(thin?200:clipped?150:600)*scale,h=(thin?100:clipped?300:600)*scale;
        const canvas=lib.createCanvas(w,h),ctx=canvas.getContext('2d');
        const viewport=page.getViewport({scale,...(crop==='offset'?{offsetX:-450*scale,offsetY:-150*scale}:{})});
        await page.render({canvasContext:ctx,viewport,...(crop==='transform'?{transform:[1,0,0,1,-450*scale,-150*scale]}:{})}).promise;
        const sample=[...ctx.getImageData((thin?100:clipped?75:525)*scale,(thin?50:clipped?150:300)*scale,1,1).data];
        console.log(JSON.stringify({mode,build,thin,scale,crop,sample}));canvas.width=canvas.height=0;
      }
    } finally {await task.destroy();}
  }
} finally {rmSync(temp,{recursive:true,force:true});}
