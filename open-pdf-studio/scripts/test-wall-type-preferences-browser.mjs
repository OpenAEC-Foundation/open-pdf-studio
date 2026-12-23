// #1542: voorkeuren, bestaande/nieuwe wand, dikteknoppen en profielrondgang.
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PDFDocument, PDFName, decodePDFRawStream } from 'pdf-lib';
import { chromium } from 'playwright';
import { createServer } from 'vite';
import { openPdf } from './lint-meting-hulp.mjs';
const root = fileURLToPath(new URL('../', import.meta.url));
const cache = await mkdtemp(path.join(tmpdir(), 'opds-wall-types-'));
const server = await createServer({ root, cacheDir: cache, logLevel:'error', server:{host:'127.0.0.1',port:0,hmr:false} });
let browser;
try {
  await server.listen(); browser=await chromium.launch({headless:true});
  const page=await browser.newPage({viewport:{width:1440,height:1000}});
  const errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/`,{timeout:120000});
  await page.waitForSelector('[data-tab="view"]',{timeout:120000}); await openPdf(page);
  await page.evaluate(async()=>{
    const s=await import('/js/core/state.ts'); const {createAnnotation}=await import('/js/annotations/factory.js');
    const d=s.getActiveDocument();d.measureScale={pixelsPerUnit:0.1,unit:'mm'};
    d.annotations=[createAnnotation({id:'existing-wall',type:'wall',page:1,startX:50,startY:80,endX:450,endY:80,dikteMm:200,hatchPattern:'nen47-beton-prefab',color:'#000000',strokeColor:'#000000',lineWidth:1})];
    window.fixture={...s};
    const {openDialog}=await import('/js/solid/stores/dialogStore.js');openDialog('preferences',{tab:'wallTypes'});
  });
  await page.locator('#pref-wall-types').waitFor();
  const editColor=async(id,color)=>page.locator(`#${id} input[type=color]`).evaluate((el,color)=>{el.value=color;el.dispatchEvent(new Event('input',{bubbles:true}));},color);
  await editColor('pref-wall-background','#123456');await editColor('pref-wall-lines','#abcdef');
  await page.locator('#pref-wall-thicknesses').fill('120; 250; 400');await page.locator('#pref-wall-thicknesses').press('Tab');
  assert.equal(await page.evaluate(()=>window.fixture.state.preferences.wallTypes?.['nen47-beton-prefab']),undefined,'draft must not leak');
  await page.locator('.pref-footer-right .pref-btn-primary').click();
  await page.evaluate(async()=>{
    const {showProperties}=await import('/js/ui/panels/properties-panel.js');
    const {addToSelection}=await import('/js/core/stores/selection-helpers.ts');
    const a=window.fixture.getActiveDocument().annotations[0];addToSelection(a);showProperties(a);
  });
  const buttons=page.locator('#prop-wall-thickness-preset button');
  await buttons.first().waitFor();
  assert.deepEqual(await buttons.allTextContents(),['120 mm','250 mm','400 mm']);
  await buttons.filter({hasText:'250 mm'}).click();
  assert.equal(await page.evaluate(()=>window.fixture.getActiveDocument().annotations[0].dikteMm),250);
  await page.locator('#prop-wall-section select').first().selectOption('nen47-metselwerk-kunststeen');
  assert.deepEqual(await buttons.allTextContents(),['100 mm','150 mm','214 mm']);
  await page.locator('#prop-wall-section select').first().selectOption('nen47-beton-prefab');
  const render=await page.evaluate(async()=>{
    const {drawWall,resolveWallMaterial}=await import('/js/annotations/rendering/walls.js');
    const d=window.fixture.getActiveDocument();
    const ann=d.annotations[0];
    const canvas=document.createElement('canvas');canvas.width=500;canvas.height=160;
    const ctx=canvas.getContext('2d');drawWall(ctx,ann,[ann]);
    const pixels=ctx.getImageData(0,0,500,160).data;
    let matching=0;for(let i=0;i<pixels.length;i+=4) if(pixels[i]===0x12&&pixels[i+1]===0x34&&pixels[i+2]===0x56&&pixels[i+3]===255) matching++;
    const {createAnnotation}=await import('/js/annotations/factory.js');
    const newer=createAnnotation({...ann,id:'new-wall',startY:130,endY:130});d.annotations.push(newer);
    const {redrawAnnotations}=await import('/js/annotations/rendering.js');redrawAnnotations();
    return {matching,existing:resolveWallMaterial(ann),newer:resolveWallMaterial(newer)};
  });
  assert.ok(render.matching>500,'real canvas contains the office background');
  assert.equal(render.existing.bg,'#123456');assert.equal(render.newer.fg,'#abcdef');
  await page.evaluate(async()=>{(await import('/js/solid/stores/dialogStore.js')).openDialog('preferences',{tab:'wallTypes'});});
  await page.locator('#pref-wall-types').waitFor();
  await page.locator('#pref-wall-thicknesses').fill('0; nope; 1200');
  await page.locator('#pref-wall-thicknesses').press('Tab');
  assert.equal(await page.locator('#pref-wall-thicknesses').inputValue(),'120; 250; 400');
  assert.equal(await page.locator('#pref-wall-types [role=alert]').count(),1);
  if(process.env.OPDS_SCREENSHOT)await page.screenshot({path:process.env.OPDS_SCREENSHOT.replace('.png','-preferences.png'),fullPage:true});
  await editColor('pref-wall-background','#ff0000');
  await page.locator('.pref-footer-right .pref-btn-secondary').click();
  assert.equal(await page.evaluate(()=>window.fixture.state.preferences.wallTypes['nen47-beton-prefab'].bg),'#123456','Cancel retains saved colour');
  await page.evaluate(async()=>{
    const {buildProfile,serializeProfile,readProfile,planImport,applyPlanToPreferences}=await import('/js/profile/profile-model.js');
    const {DEFAULT_PREFERENCES}=await import('/js/core/constants.ts');
    const s=window.fixture.state;
    const file=serializeProfile(buildProfile({preferences:s.preferences},{defaults:DEFAULT_PREFERENCES,parts:['preferences']}));
    const plan=planImport(readProfile(file).profile,{preferences:{}},{defaults:DEFAULT_PREFERENCES,parts:['preferences']});
    const before=JSON.stringify(s.preferences.wallTypes);s.preferences.wallTypes={};
    s.preferences.wallTypes=applyPlanToPreferences({},plan).wallTypes;
    if(JSON.stringify(s.preferences.wallTypes)!==before)throw new Error('profile roundtrip changed wall types');
  });
  assert.deepEqual(await buttons.allTextContents(),['120 mm','250 mm','400 mm']);
  if(process.env.OPDS_SCREENSHOT)await page.screenshot({path:process.env.OPDS_SCREENSHOT,fullPage:true});
  const saved=await page.evaluate(async()=>{
    const {savePDF}=await import('/js/pdf/saver.js');
    const {getCachedPdfBytes}=await import('/js/pdf/loader.js');
    const ok=await savePDF('/wall-types.pdf',{zonderHandtekeningVraag:true},window.fixture.getActiveDocument());
    return {ok,bytes:Array.from(getCachedPdfBytes('/wall-types.pdf')||[])};
  });
  assert.equal(saved.ok,true);
  const pdf=await PDFDocument.load(new Uint8Array(saved.bytes));
  const annots=pdf.getPage(0).node.Annots();assert.equal(annots.size(),2);
  for(let i=0;i<annots.size();i++) {
    const ap=annots.lookup(i).lookup(PDFName.of('AP')).lookup(PDFName.of('N'));
    const text=new TextDecoder().decode(decodePDFRawStream(ap).decode());
    const has=(hex,op)=>[...text.matchAll(new RegExp('([0-9.]+) ([0-9.]+) ([0-9.]+) '+op,'g'))].some(m=>[0,1,2].every(k=>Math.abs(Number(m[k+1])-parseInt(hex.slice(k*2,k*2+2),16)/255)<0.001));
    assert.ok(has('123456','rg'),'saved PDF background matches office preference');
    assert.ok(has('abcdef','RG'),'saved PDF hatch lines match office preference');
  }
  assert.deepEqual(errors,[]);
  console.log('PASS: preference Save/Cancel, existing/new wall colours and actual canvas, material-specific thickness buttons, custom added size profile roundtrip and saved PDF appearances');
} finally { await browser?.close();await server.close();await rm(cache,{recursive:true,force:true}); }
