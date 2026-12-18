import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { createServer } from 'vite';
const root=fileURLToPath(new URL('../',import.meta.url));const cache=await mkdtemp(path.join(tmpdir(),'opds-collection-'));
const server=await createServer({root,cacheDir:cache,logLevel:'error',server:{host:'127.0.0.1',port:0,hmr:false}});let browser;
try {
 await server.listen();browser=await chromium.launch({headless:true});const page=await browser.newPage({viewport:{width:1500,height:1000}});const errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/`,{timeout:120000});await page.waitForSelector('#tool-select',{timeout:120000});
 await page.evaluate(async()=>{
  const {getActiveDocument,imageCache}=await import('/js/core/state.ts');await(await import('/js/pdf/loader.js')).createBlankPDF(595,842,1);const doc=getActiveDocument();
  const {createAnnotation}=await import('/js/annotations/factory.js');const c=document.createElement('canvas');c.width=12;c.height=12;c.getContext('2d').fillRect(0,0,12,12);const img=new Image();img.src=c.toDataURL();await img.decode();imageCache.set('source-image',img);
  doc.annotations=[createAnnotation({type:'box',page:1,x:50,y:50,width:200,height:100,color:'#123456',lineWidth:2}),createAnnotation({type:'textbox',page:1,x:65,y:65,width:140,height:35,text:'Fabric 0202',fontSize:12,fontFamily:'Arial',textColor:'#000000'}),createAnnotation({type:'line',page:1,startX:50,startY:110,endX:250,endY:110,color:'#ff0000',lineWidth:2}),createAnnotation({type:'image',page:1,x:210,y:65,width:25,height:25,imageId:'source-image'})];
  doc.selectedAnnotations=[...doc.annotations];doc.selectedAnnotation=doc.annotations[0];(await import('/js/annotations/rendering.js')).redrawAnnotations();

 });
 const menuPoint=await page.evaluate(async()=>{
  const d=(await import('/js/core/state.ts')).getActiveDocument();const r=document.querySelector('#annotation-canvas').getBoundingClientRect();
  const p=window.__pdfViewport?.active ? (await import('/js/pdf/pdf-viewport.js')).worldToScreen(50,135) : {x:50*d.scale,y:135*d.scale};return {x:r.left+p.x,y:r.top+p.y};
 });
 await page.mouse.click(menuPoint.x,menuPoint.y,{button:'right'});
 const saveLabel=await page.evaluate(async()=> (await import('/js/i18n/config.js')).default.t('context:annotation.saveToToolSet'));
 await page.getByText(saveLabel,{exact:true}).click();
 await page.waitForFunction(async()=> (await import('/js/solid/stores/toolSetsStore.js')).catalog().sets[0]?.items.length===1);
 const captured=await page.evaluate(async()=>{const item=(await import('/js/solid/stores/toolSetsStore.js')).catalog().sets[0].items[0];return {id:item.id,item};});
 assert.ok(captured.id);assert.equal(captured.item.members.length,4);assert.ok(captured.item.thumbnail.startsWith('data:image/png;'));assert.ok(captured.item.members[3].imageData.startsWith('data:image/png;'));
 await page.locator('.toolset-item').first().click();await page.waitForFunction(async()=> (await import('/js/core/state.ts')).state.currentTool==='toolSetCollection');
 await page.locator('#annotation-canvas').click({position:{x:450,y:400}});await page.waitForFunction(async()=> (await import('/js/core/state.ts')).getActiveDocument().annotations.length===8);
 const placed=await page.evaluate(async()=>{const a=(await import('/js/core/state.ts')).getActiveDocument().annotations.slice(4);return {types:a.map(x=>x.type),groups:a.map(x=>x.groupId),ids:a.map(x=>x.id),dx:a[1].x-a[0].x,dy:a[1].y-a[0].y,text:a[1].text,color:a[0].color};});
 assert.deepEqual(placed.types,['box','textbox','line','image']);assert.equal(new Set(placed.groups).size,1);assert.equal(new Set(placed.ids).size,4);assert.equal(placed.dx,15);assert.equal(placed.dy,15);assert.equal(placed.text,'Fabric 0202');assert.equal(placed.color,'#123456');

 const history=await page.evaluate(async()=>{const {getActiveDocument}=await import('/js/core/state.ts');const u=await import('/js/core/undo-manager.js');await u.undo();const undone=getActiveDocument().annotations.length;await u.redo();return [undone,getActiveDocument().annotations.length];});assert.deepEqual(history,[4,8]);
 await page.locator('#tool-select').click();
 const textPoint=await page.evaluate(async()=>{
  const {getActiveDocument}=await import('/js/core/state.ts');const d=getActiveDocument();const a=d.annotations[5];const canvas=document.querySelector('#annotation-canvas');const r=canvas.getBoundingClientRect();const x=a.x+30,y=a.y+a.height/2;
  const p=window.__pdfViewport?.active ? (await import('/js/pdf/pdf-viewport.js')).worldToScreen(x,y) : {x:x*d.scale,y:y*d.scale};return {x:r.left+p.x,y:r.top+p.y};
 });
 await page.mouse.dblclick(textPoint.x,textPoint.y);await page.locator('.inline-text-editor').fill('Fabric 0201');await page.locator('.inline-text-editor').press('Escape');await page.locator('.inline-text-editor').waitFor({state:'detached'});
 const edited=await page.evaluate(async()=>{const {getActiveDocument}=await import('/js/core/state.ts');const s=await import('/js/solid/stores/toolSetsStore.js');return [getActiveDocument().annotations[5].text,s.catalog().sets[0].items[0].members[1].text];});assert.deepEqual(edited,['Fabric 0201','Fabric 0202']);
 const independent=await page.evaluate(async()=>{
  const {getActiveDocument,imageCache}=await import('/js/core/state.ts');const s=await import('/js/solid/stores/toolSetsStore.js');const f=await import('/js/annotations/tool-sets.js');const parsed=f.parseToolSetsFile(f.serializeToolSets(s.catalog().sets));if(!parsed.ok)throw Error(parsed.error);
  await s.replaceToolSetsCatalog({sets:parsed.sets});await(await import('/js/pdf/loader.js')).createBlankPDF(595,842,1);imageCache.clear();const doc=getActiveDocument();doc.measureScale={pixelsPerUnit:72/5080,unit:'mm'};const item=s.catalog().sets[0].items[0];
  const r=await import('/js/annotations/tool-set-collection-runtime.js');const a=await r.placeCollection(item,250,250,1);const b=await r.placeCollection(item,350,400,1);a[1].text='Fabric 0201';return {differentGroups:a[0].groupId!==b[0].groupId,saved:item.members[1].text,other:b[1].text,width:b[0].width,imageLoaded:!!imageCache.get(b[3].imageId)};
 });
 assert.deepEqual(independent,{differentGroups:true,saved:'Fabric 0202',other:'Fabric 0202',width:200,imageLoaded:true});

 const roundtrip=await page.evaluate(async()=>{
  const {getActiveDocument}=await import('/js/core/state.ts');const bytes=await(await import('/js/pdf/saver.js')).bouwMomentopname(getActiveDocument());
  const {index}= (await import('/js/ui/chrome/tabs.js')).createTab('/toolset-key.pdf');await(await import('/js/pdf/loader.js')).loadPDF('/toolset-key.pdf',index,bytes.slice());await getActiveDocument()._annotationCompletion;
  const anns=getActiveDocument().annotations;return {count:anns.length,groups:[...new Set(anns.map(a=>a.groupId))],texts:anns.filter(a=>a.type==='textbox').map(a=>a.text).sort()};
 });assert.equal(roundtrip.count,8);assert.equal(roundtrip.groups.length,2);assert.ok(roundtrip.groups.every(Boolean));assert.deepEqual(roundtrip.texts,['Fabric 0201','Fabric 0202']);
 const ungrouped=await page.evaluate(async()=>{
  const {getActiveDocument}=await import('/js/core/state.ts');const doc=getActiveDocument();const group=doc.annotations[0].groupId;
  for(const a of doc.annotations)if(a.groupId===group)a.groupId=null;
  const bytes=await(await import('/js/pdf/saver.js')).bouwMomentopname(doc);
  const {index}=(await import('/js/ui/chrome/tabs.js')).createTab('/toolset-ungrouped.pdf');await(await import('/js/pdf/loader.js')).loadPDF('/toolset-ungrouped.pdf',index,bytes.slice());await getActiveDocument()._annotationCompletion;
  return getActiveDocument().annotations.filter(a=>!!a.groupId).length;
 });assert.equal(ungrouped,4);
 const row=await page.locator('.toolset-item').first().boundingBox();const target=await page.locator('#annotation-canvas').boundingBox();
 await page.mouse.move(row.x+row.width/2,row.y+row.height/2);await page.mouse.down();await page.mouse.move(target.x+350,target.y+350,{steps:10});await page.mouse.up();
 await page.waitForFunction(async()=> (await import('/js/core/state.ts')).getActiveDocument().annotations.length===12);
 await page.reload();await page.waitForSelector('#tool-select',{timeout:120000});const restored=await page.evaluate(async()=>{const s=await import('/js/solid/stores/toolSetsStore.js');await s.ensureToolSetsLoaded();return s.catalog().sets[0].items[0];});
 assert.equal(restored.members[1].text,'Fabric 0202');assert.equal(restored.members.length,4);assert.ok(restored.thumbnail);assert.deepEqual(errors,[]);
 console.log('Collection capture, thumbnail, click/drag placement, undo/redo, inline text edit, independent copies, cross-document import, PDF roundtrip and app restart passed.');
} finally {await browser?.close();await server.close();await rm(cache,{recursive:true,force:true});}
