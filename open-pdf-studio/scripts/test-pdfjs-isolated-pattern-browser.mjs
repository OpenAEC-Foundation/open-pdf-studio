// Real legacy/modern production assets and actual partial PNG exporter;
// independent MuPDF reference, including fine detail and compositing controls.
import assert from 'node:assert/strict';
import { build,preview } from 'vite';
import { chromium } from 'playwright';
import { mkdtempSync,rmSync,writeFileSync,readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { resolve,join } from 'node:path';
import { createRequire } from 'node:module';
import * as mupdf from 'mupdf';
import { patternCases,isolatedPatternFixture } from './pdfjs-isolated-pattern-fixture.mjs';
import { patchEvenOddFill } from './pdfjs-even-odd-fill.mjs';
import { patchKnockoutBounds } from './pdfjs-knockout-bounds.mjs';
import { patchSoftMaskBounds } from './pdfjs-soft-mask-bounds.mjs';
const require=createRequire(import.meta.url),{createCanvas,loadImage}=require('@napi-rs/canvas');
const temp=mkdtempSync(join(tmpdir(),'opds-pattern-browser-')),errors=[];
let renders=0,exports=0,reproduced=0;
const browser=await chromium.launch({headless:true});
try {
  for(const target of ['app','web-unit']) {
    const outDir=join(temp,target),configFile=resolve(target==='app'?'vite.config.js':'vite.web-unit.config.js');
    const built=await build({configFile,cacheDir:join(temp,'cache-'+target),logLevel:'warn',build:{outDir,rollupOptions:{input:{main:resolve(target==='app'?'index.html':'web-unit/src/index.js'),probe:resolve(`scripts/pdfjs-isolated-pattern-${target==='app'?'export':'browser'}-probe.mjs`)},preserveEntrySignatures:'exports-only'}}});
    const probe=(Array.isArray(built)?built[0]:built).output.find(c=>c.type==='chunk'&&c.isEntry&&c.name==='probe');assert.ok(probe);
    writeFileSync(join(outDir,'control-pdfjs.mjs'),patchEvenOddFill(patchSoftMaskBounds(patchKnockoutBounds(readFileSync(require.resolve(`pdfjs-dist/${target==='app'?'legacy/':''}build/pdf.mjs`),'utf8')))));
    writeFileSync(join(outDir,'pattern-test.html'),'<!doctype html><title>Pattern regression</title>');
    const server=await preview({configFile,build:{outDir},preview:{host:'127.0.0.1',port:0}});
    try {
      const page=await browser.newPage();page.on('pageerror',e=>errors.push(e.message));
      await page.goto(server.resolvedUrls.local[0]+'pattern-test.html');
      const blendControl=await page.evaluate(async url=>{
        const m=await import(url),options={background:0.8};
        return [(await m.renderPattern(options,1,'full')).png,(await m.renderPattern(options,1,'full',true)).png];
      },'/'+probe.fileName);
      assert.equal(blendControl[0],blendControl[1],target+': existing internal Multiply backdrop behavior is unchanged');
      for(const options of patternCases.filter(o=>!process.env.OPDS_PATTERN_CASE||o.name.includes(process.env.OPDS_PATTERN_CASE)))for(const scale of options.scales) {
        const doc=mupdf.Document.openDocument(isolatedPatternFixture(options),'application/pdf');
        const refPage=doc.loadPage(0),pix=refPage.toPixmap(mupdf.Matrix.scale(scale,scale),mupdf.ColorSpace.DeviceRGB,false,false);
        const reference=await loadImage(pix.asPNG());pix.destroy();refPage.destroy();doc.destroy();
        for(const crop of options.thin?['full']:['full','transform','offset']) {
          const args={url:'/'+probe.fileName,options,scale,crop};
          const got=await page.evaluate(async a=>(await import(a.url)).renderPattern(a.options,a.scale,a.crop),args);
          if(options.baselineFull) {
            // Existing repeated/sheared-cell pixels differ from MuPDF. This
            // change must preserve that separate, unchanged repeat path.
            const before=await page.evaluate(async a=>(await import(a.url)).renderPattern(a.options,a.scale,a.crop,true),args);
            assert.equal(got.png,before.png,`${target}: unchanged repeated/sheared path`);
          } else await compare(got.png,reference,options,scale,crop,`${target}/${options.name}/${scale}/${crop}`);
          renders++;
          if((options.name==='original'&&scale>=6)||(options.thin&&scale===1)) {
            assert.deepEqual(got.center,[0,0,0,255]);
            const before=await page.evaluate(async a=>(await import(a.url)).renderPattern(a.options,a.scale,a.crop,true),args);
            if(crop!=='full'||options.thin){assert.notDeepEqual(before.center,got.center);reproduced++;}
            if(target==='app'&&options.name==='original'&&scale===6&&crop==='transform'&&process.env.OPDS_PATTERN_EVIDENCE){writeFileSync(join(process.env.OPDS_PATTERN_EVIDENCE,'opds1575-after.png'),Buffer.from(got.png.split(',')[1],'base64'));writeFileSync(join(process.env.OPDS_PATTERN_EVIDENCE,'opds1575-before.png'),Buffer.from(before.png.split(',')[1],'base64'));}
          }
        }
        if(target==='app'&&!options.baselineFull&&(scale===6||options.thin)) {
          const bytes=await page.evaluate(async a=>(await import(a.url)).exportPattern(a.options,a.scale),{url:'/'+probe.fileName,options,scale});
          await compare(Buffer.from(bytes),reference,options,scale,'export',`export/${options.name}/${scale}`);exports++;
        }
        console.log(`PASS ${target}/${options.name}/${scale}`);
      }
      await page.close();
    } finally {await new Promise(r=>server.httpServer.close(r));}
  }
  assert.deepEqual(errors,[]);console.log(JSON.stringify({renders,exports,reproduced,reference:'MuPDF',pageErrors:errors}));
} finally {await browser.close();rmSync(temp,{recursive:true,force:true});}
async function compare(png,reference,options,scale,crop,label) {
  const clipped=crop!=='full',thinCrop=options.thin&&crop==='export';
  const w=(options.thin?(thinCrop?100:200):clipped?150:600)*scale,h=(options.thin?100:clipped?300:600)*scale;
  const actual=await loadImage(png);assert.equal(actual.width,w);assert.equal(actual.height,h);
  const canvas=createCanvas(w,h),ctx=canvas.getContext('2d');ctx.drawImage(actual,0,0);const got=ctx.getImageData(0,0,w,h).data;
  ctx.clearRect(0,0,w,h);ctx.drawImage(reference,thinCrop?-50*scale:clipped?-450*scale:0,options.thin?0:clipped?-150*scale:0);const expected=ctx.getImageData(0,0,w,h).data;
  let count=0;const step=options.thin?1:4;
  for(let y=2;y<h-2;y+=step)for(let x=2;x<w-2;x+=step) {
    const i=(y*w+x)*4;
    if([-8,8,-8*w,8*w].some(offset=>[0,1,2,3].some(c=>expected[i+offset+c]!==expected[i+c])))continue;
    for(let c=0;c<4;c++)if(Math.abs(got[i+c]-expected[i+c])>3)assert.fail(`${label}: (${x},${y}) channel${c}: ${got[i+c]} vs ${expected[i+c]}`);count++;
  }
  // The thin two-unit black stripe is checked explicitly, not excluded as an edge.
  if(options.thin){const x=(thinCrop?50:100)*scale,y=50*scale,i=(y*w+x)*4;assert.deepEqual([...got.slice(i,i+4)],[0,0,0,255],label+' thin stripe');}
  assert.ok(count>w*h/(step*step)*0.6,label+' interior coverage');canvas.width=canvas.height=0;
}
