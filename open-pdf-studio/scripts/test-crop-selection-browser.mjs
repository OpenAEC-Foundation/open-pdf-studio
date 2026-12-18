// #1489: echte PDF.js-weergave, bijsnijdialoog, undo/redo en opslag-rondgang.
import assert from 'node:assert/strict';
import { PDFDocument, PDFName, rgb, degrees } from 'pdf-lib';
import { chromium } from 'playwright';
import { createServer } from 'vite';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const root=fileURLToPath(new URL('../',import.meta.url));process.chdir(root);
const cache=await mkdtemp(path.join(tmpdir(),'opds-crop-selection-'));
const server=await createServer({root,cacheDir:cache,logLevel:'error',server:{host:'127.0.0.1',port:0,hmr:false}});let browser;
const closeTo=(a,b,label)=>assert.ok(a.every((v,i)=>Math.abs(v-b[i])<.6),`${label}: ${a} != ${b}`);
try {
 await server.listen();browser=await chromium.launch({headless:true});const page=await browser.newPage({viewport:{width:1400,height:1000}});
 await page.addInitScript(()=>localStorage.setItem('opds:pdfEditorPreferences',JSON.stringify({language:'en'})));
 await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/`,{timeout:120000});await page.waitForSelector('#tool-select',{timeout:120000});
 for (const [rotation,userUnit,extraRotation,viewRotation,mode] of [[0,1,0,0,'single'],[90,1,0,0,'single'],[180,1,0,0,'single'],[270,1,0,0,'single'],[90,2,0,0,'single'],[0,1,90,90,'single'],[90,2,0,270,'continuous']]) {
  const pdf=await PDFDocument.create();const p=pdf.addPage([600,400]);p.setMediaBox(-20,-30,600,400);p.setCropBox(100,50,400,300);p.setRotation(degrees(rotation));p.node.set(PDFName.of('UserUnit'),pdf.context.obj(userUnit));
  p.drawRectangle({x:150,y:100,width:200,height:100,color:rgb(0,0,0)});
  console.log('CASE',rotation,userUnit,extraRotation,viewRotation,mode);
  const original=await page.evaluate(async({data,rotation,extraRotation,userUnit,viewRotation,mode})=>{
   const {createTab}=await import('/js/ui/chrome/tabs.js');const {loadPDF}=await import('/js/pdf/loader.js');window.cropDoc=(await import('/js/core/state.ts')).getActiveDocument;window.cropViewport=(await import('/js/pdf/pagina-viewport.js')).paginaViewport;
   const file=`/crop-${rotation}-${userUnit}-${extraRotation}.pdf`;const {index}=createTab(file);await loadPDF(file,index,new Uint8Array(data));
   const d=window.cropDoc();d.pageRotations[1]=extraRotation; d.viewRotation=viewRotation;
   await (await import('/js/pdf/renderer.js')).setViewMode(mode);
   const p=await d.pdfDoc.getPage(1);const vp=window.cropViewport(p,{scale:1,rotation:(rotation+extraRotation)%360});
   const r=[...vp.convertToViewportPoint(175,125),...vp.convertToViewportPoint(205,145)];
   const {createAnnotation}=await import('/js/annotations/factory.js');
   d.annotations.push(createAnnotation({id:'crop-marker',type:'box',page:1,x:Math.min(r[0],r[2]),y:Math.min(r[1],r[3]),width:Math.abs(r[2]-r[0]),height:Math.abs(r[3]-r[1]),strokeColor:'#ff0000',lineWidth:1}));
   d.annotations.push(createAnnotation({id:'crop-callout',type:'callout',page:1,
    x:Math.min(r[0],r[2]),y:Math.min(r[1],r[3]),width:10,height:10,
    arrowX:r[0],arrowY:r[1],kneeX:r[2],kneeY:r[3],armOriginX:r[0],armOriginY:r[3],locked:true}));
   window.cropInfo=async()=>{
    const doc=window.cropDoc(),pg=await doc.pdfDoc.getPage(1),v=window.cropViewport(pg,{scale:1,rotation:(pg.rotate+(doc.pageRotations[1]||0))%360});
    const a=doc.annotations.find(a=>a.type==='box');
    const callout=doc.annotations.find(a=>a.type==='callout');
    const anchors=callout?['arrow','knee','armOrigin'].flatMap(k=>v.convertToPdfPoint(callout[k+'X'],callout[k+'Y'])):null;
    return{view:pg.view,anchors,marker:a?[...v.convertToPdfPoint(a.x,a.y),...v.convertToPdfPoint(a.x+a.width,a.y+a.height)]:null};
   };
   return window.cropInfo();
  },{data:[...await pdf.save()],rotation,extraRotation,userUnit,viewRotation,mode});
  await page.evaluate(async()=>{window.beforeCropPdf=window.cropDoc().pdfDoc;(await import('/js/solid/stores/ribbonStore.js')).setActiveTab('organize');});
  await page.locator('#ep-crop-selection').click();
  await page.locator('.crop-select-overlay').waitFor();
  // Een echte sleepactie, daarna de rechterondergreep verplaatsen.
  const target=await page.evaluate(async()=>{
    const d=window.cropDoc(), p=await d.pdfDoc.getPage(1), v=window.cropViewport(p,{scale:1,rotation:(p.rotate+(d.pageRotations[1]||0)+(d.viewRotation||0))%360});
    const a=v.convertToViewportPoint(150,100),b=v.convertToViewportPoint(350,200);
    const {getCurrentCanvases}=await import('/js/tools/screenshot.js');
    const c=getCurrentCanvases().container.getBoundingClientRect();
    return {left:c.left+Math.min(a[0],b[0])*c.width/v.width,top:c.top+Math.min(a[1],b[1])*c.height/v.height,
      width:Math.abs(a[0]-b[0])*c.width/v.width,height:Math.abs(a[1]-b[1])*c.height/v.height};
  });
  await page.mouse.move(target.left,target.top);await page.mouse.down();
  await page.mouse.move(target.left+target.width-15,target.top+target.height-15,{steps:8});await page.mouse.up();
  const handle=await page.locator('.crop-select-rect [data-handle="se"]').boundingBox();
  await page.mouse.move(handle.x+handle.width/2,handle.y+handle.height/2);await page.mouse.down();
  await page.mouse.move(target.left+target.width,target.top+target.height,{steps:5});await page.mouse.up();
  if(process.env.OPDS_CROP_SCREENSHOT && rotation===0 && !extraRotation) await page.screenshot({path:process.env.OPDS_CROP_SCREENSHOT});
  if(rotation===180) await page.mouse.dblclick(target.left+target.width/2,target.top+target.height/2);
  else await page.keyboard.press('Enter');
  await page.locator('.crop-margins-dialog .pref-btn-primary').click();
  await page.waitForFunction(()=>window.cropDoc().pdfDoc!==window.beforeCropPdf&&window.cropDoc().undoStack.some(c=>c.type==='pageStructure'),null,{timeout:120000});
  const first=await page.evaluate(()=>window.cropInfo());closeTo(first.view,[150,100,350,200],'cropped view');closeTo(first.marker,original.marker,'annotation stays on PDF content');closeTo(first.anchors,original.anchors,'locked callout anchors');
  await page.evaluate(async()=>{await(await import('/js/core/undo-manager.js')).undo();});
  const undone=await page.evaluate(()=>window.cropInfo());closeTo(undone.view,original.view,'undo view');closeTo(undone.marker,original.marker,'undo marker');closeTo(undone.anchors,original.anchors,'undo callout anchors');
  await page.evaluate(async()=>{await(await import('/js/core/undo-manager.js')).redo();});
  await page.evaluate(async()=>{const d=window.cropDoc(),pdf=d.pdfDoc,p=await pdf.getPage(1),v=window.cropViewport(p,{scale:1,rotation:(p.rotate+(d.pageRotations[1]||0))%360});await(await import('/js/pdf/crop-selection.js')).cropSelection({pageNum:1,rect:{x:-10,y:-10,w:v.width+20,h:v.height+20},isCurrent:()=>window.cropDoc()===d&&d.pdfDoc===pdf},'current');});
  const twice=await page.evaluate(()=>window.cropInfo());closeTo(twice.view,first.view,'repeat must not expand');closeTo(twice.marker,original.marker,'repeat marker');closeTo(twice.anchors,original.anchors,'repeat callout anchors');
  await page.evaluate(async()=>{
   // De ronde hieronder is voor de rechthoek; pijlpunt/knik zijn hierboven getest.
   window.cropDoc().annotations=window.cropDoc().annotations.filter(a=>a.type==='box');
   const saved=await(await import('/js/pdf/saver.js')).bouwMomentopname(window.cropDoc());
   const file='/crop-reopened-'+window.cropDoc().id+'.pdf';const {index}=(await import('/js/ui/chrome/tabs.js')).createTab(file);
   await(await import('/js/pdf/loader.js')).loadPDF(file,index,saved.slice());
  });
  const reopened=await page.evaluate(()=>window.cropInfo());closeTo(reopened.view,first.view,'saved crop');closeTo(reopened.marker,original.marker,'saved marker');
 }
 // Paginabereik en alle pagina's: hetzelfde PDF-vak, nooit bestaande uitsneden vergroten.
 const multi=await PDFDocument.create();
 for(let n=0;n<3;n++) {const p=multi.addPage([600,400]);p.setCropBox(...(n===1?[160,110,140,70]:[100,50,400,300]));}
 await page.evaluate(async data=>{
   const file='/crop-multi.pdf', {index}=(await import('/js/ui/chrome/tabs.js')).createTab(file);
   await(await import('/js/pdf/loader.js')).loadPDF(file,index,new Uint8Array(data));
   window.cropViews=async()=>Promise.all([1,2,3].map(async n=>(await window.cropDoc().pdfDoc.getPage(n)).view));
   window.makeCropSelection=async()=>{
     const d=window.cropDoc(),pdf=d.pdfDoc,p=await pdf.getPage(1),v=window.cropViewport(p,{scale:1});
     const a=v.convertToViewportPoint(150,100),b=v.convertToViewportPoint(350,200);
     return{pageNum:1,rect:{x:a[0],y:b[1],w:b[0]-a[0],h:a[1]-b[1]},isCurrent:()=>window.cropDoc()===d&&d.pdfDoc===pdf};
   };
 },[...await multi.save()]);
 const full=await page.evaluate(()=>window.cropViews());
 // Escape annuleert zowel een leeg als een getekend vak zonder undo-stap.
 for(const drawn of [false,true]) {
   await page.locator('#ep-crop-selection').click();
   const overlay=page.locator('.crop-select-overlay');await overlay.waitFor();
   if(drawn) {const b=await overlay.boundingBox();await page.mouse.move(b.x+30,b.y+30);await page.mouse.down();await page.mouse.move(b.x+150,b.y+130);await page.mouse.up();}
   await page.keyboard.press('Escape');await overlay.waitFor({state:'detached'});
   assert.deepEqual(await page.evaluate(()=>window.cropViews()),full);
   assert.equal(await page.evaluate(()=>window.cropDoc().undoStack.length),0);
 }
 await page.evaluate(async()=>{
   const selection=await window.makeCropSelection();
   (await import('/js/bridge.js')).openDialog('crop-margins',{selection,totalPages:3,currentPage:1});
 });
 await page.locator('.crop-margins-select').selectOption('range');
 await page.locator('.crop-margins-input-wide').fill('2-3');
 await page.locator('.crop-margins-dialog .pref-btn-primary').click();
 await page.waitForFunction(()=>window.cropDoc().undoStack.length===1,null,{timeout:120000});
 const ranged=await page.evaluate(()=>window.cropViews());
 closeTo(ranged[0],full[0],'range leaves source alone');
 closeTo(ranged[1],[160,110,300,180],'range preserves smaller crop');
 closeTo(ranged[2],[150,100,350,200],'range');
 await page.evaluate(async()=>{await(await import('/js/core/undo-manager.js')).undo();});
 assert.deepEqual(await page.evaluate(()=>window.cropViews()),full);
 await page.evaluate(async()=>{
   const selection=await window.makeCropSelection();
   (await import('/js/bridge.js')).openDialog('crop-margins',{selection,totalPages:3,currentPage:1});
 });
 await page.locator('.crop-margins-select').selectOption('all');
 await page.locator('.crop-margins-dialog .pref-btn-primary').click();
 await page.waitForFunction(()=>window.cropDoc().undoStack.length===1,null,{timeout:120000});
 const allViews=await page.evaluate(()=>window.cropViews());
 closeTo(allViews[0],[150,100,350,200],'all first');
 closeTo(allViews[1],[160,110,300,180],'all preserves smaller crop');
 closeTo(allViews[2],[150,100,350,200],'all last');
 // Een dialoog van een ander document mag het nieuwe document niet bewerken.
 const stale=await page.evaluate(async()=>{
   const selection=await window.makeCropSelection();
   (await import('/js/ui/chrome/tabs.js')).createTab('/unrelated.pdf');
   return(await import('/js/pdf/crop-selection.js')).cropSelection(selection,'all');
 });
 assert.equal(stale.stale,true);
 console.log('PASS: Escape, page range, all pages, range undo, stale document guard');
 console.log('PASS: actual Crop to Selection ribbon, pointer drag, resize handles, Enter/double-click, continuous and single view, view rotation, existing CropBox, nonzero MediaBox origin, all rotations, UserUnit, app rotation, annotation position and locked callout anchors, repeated crop, undo/redo, real save/reopen');
}finally{await browser?.close();await server.close();await rm(cache,{recursive:true,force:true});}
