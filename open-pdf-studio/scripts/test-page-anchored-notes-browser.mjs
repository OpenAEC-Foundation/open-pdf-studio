// #1568: notities volgen hun pagina, ook na slepen en bij paginawissels.
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { createServer } from 'vite';
import { PDFDocument } from 'pdf-lib';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
process.chdir(fileURLToPath(new URL('../', import.meta.url)));
const cache = await mkdtemp(path.join(tmpdir(), 'opds-page-notes-'));
const server = await createServer({ cacheDir: cache, logLevel: 'error', server: { host: '127.0.0.1', port: 0, hmr: false } });
let browser;
try {
 await server.listen(); browser = await chromium.launch({ headless: true });
 const page = await browser.newPage({ viewport: { width: 1400, height: 1000 } });
 const errors = []; page.on('pageerror', e => errors.push(e.message));
 await page.goto(server.resolvedUrls.local[0], { timeout: 120000 });
 await page.waitForSelector('#document-tabs', { timeout: 120000 });
 const pdf = await PDFDocument.create(); pdf.addPage([600,900]); pdf.addPage([600,900]);
 await page.evaluate(async bytes => {
  const { createTab } = await import('/js/ui/chrome/tabs.js');
  const { loadPDF } = await import('/js/pdf/loader.js');
  const tab = createTab('/page-notes.pdf'); await loadPDF('/page-notes.pdf', tab.index, new Uint8Array(bytes));
  const { getActiveDocument } = await import('/js/core/state.ts'); const doc = getActiveDocument();
  await doc._annotationCompletion;
  const r = await import('/js/pdf/renderer.js'); await r.setViewMode('continuous'); await r.setZoom(1.5);
  const store = await import('/js/solid/stores/stickyNotePopupStore.js');
  const space = await import('/js/pdf/weergave-ruimte.js');
  doc.annotations.push({ id: 'highlight-note', type: 'textHighlight', page: 1, x: 80, y: 200,
    width: 150, height: 20, color: '#FFFF00', text: 'Original note', popupX: 250, popupY: 350,
    quadPoints: [{ x:80, y:200, width:150, height:20 }] });
  const followersBefore = window.__pdfViewportVolgers.size;
  store.openStickyPopup(doc.annotations[0]);
  window.noteTest = { doc, r, store, space, followersBefore, undo: (await import('/js/core/undo-manager.js')).undo };
 }, Array.from(await pdf.save()));
 const popup = page.locator('.sticky-popup'); await popup.waitFor();
 const settle = () => page.waitForTimeout(300);
 async function position() {
  return page.evaluate(() => {
   const { doc, space } = window.noteTest, a = doc.annotations[0];
   const p = document.querySelector('.sticky-popup').getBoundingClientRect();
   const expected = space.paginaNaarClient(a.page, a.popupX, a.popupY);
   return { x:p.x, y:p.y, expected, stored:[a.popupX,a.popupY], undo:doc.undoStack.length };
  });
 }
 function anchored(p) { assert.ok(Math.abs(p.x-p.expected.x)<2 && Math.abs(p.y-p.expected.y)<2, JSON.stringify(p)); }
 await settle(); const before = await position(); anchored(before);
 await page.evaluate(() => { document.getElementById('pdf-container').scrollTop += 120; });
 await settle(); const scrolled = await position();
 assert.ok(Math.abs(scrolled.expected.y-before.expected.y)>80, 'actual page scroll');
 anchored(scrolled); assert.deepEqual(scrolled.stored,before.stored); assert.equal(scrolled.undo,before.undo);
 await popup.locator('textarea').fill('Edited note survives scrolling');
 const header = await popup.locator('.sticky-popup-header').boundingBox();
 await page.mouse.move(header.x+35,header.y+12); await page.mouse.down();
 await page.mouse.move(header.x+105,header.y+52,{steps:5}); await page.mouse.up(); await settle();
 const dragged=await position(); anchored(dragged); assert.notDeepEqual(dragged.stored,before.stored);
 await page.evaluate(() => { document.getElementById('pdf-container').scrollTop += 100; });
 await settle(); anchored(await position());
 await page.evaluate(() => window.noteTest.undo()); await settle(); anchored(await position());
 assert.deepEqual((await position()).stored,before.stored);
 await page.evaluate(() => { document.getElementById('pdf-container').scrollTop=300; }); await settle();
 assert.equal(await popup.evaluate(e => {
  const r=document.getElementById('pdf-container').getBoundingClientRect(),p=e.getBoundingClientRect();
  return !!document.elementFromPoint(p.left+30,r.top-10)?.closest('.sticky-popup');
 }),false,'scrolled popup cannot cover toolbar');
 await page.evaluate(() => { document.getElementById('pdf-container').scrollTop=1500; }); await settle();
 assert.equal(await popup.evaluate(e => getComputedStyle(e).visibility),'hidden','page-one note not displayed on page two');
 await page.evaluate(() => { document.getElementById('pdf-container').scrollTop=0; }); await settle(); anchored(await position());
 assert.equal(await popup.locator('textarea').inputValue(),'Edited note survives scrolling');
 const resizeBefore=await position(); const corner=await popup.locator('.edge-tl').boundingBox();
 await page.mouse.move(corner.x+2,corner.y+2); await page.mouse.down();
 await page.mouse.move(corner.x-28,corner.y-18,{steps:5}); await page.mouse.up(); await settle();
 anchored(await position()); assert.notDeepEqual((await position()).stored,resizeBefore.stored,'top/left resize stores page position');
 await page.evaluate(() => { document.getElementById('pdf-container').scrollTop=80; }); await settle(); anchored(await position());
 await page.evaluate(() => window.noteTest.undo()); await settle();
 assert.deepEqual((await position()).stored,resizeBefore.stored);
 await page.evaluate(async () => { await window.noteTest.r.setZoom(1.25); }); await settle(); anchored(await position());
 if(process.env.OPDS_NOTE_SCREENSHOT) await page.screenshot({path:process.env.OPDS_NOTE_SCREENSHOT});
 await page.evaluate(async () => { const {r}=window.noteTest; await r.setViewMode('single'); await r.setZoom(2); }); await settle();
 anchored(await position());
 console.log('Single-page native viewport active:',await page.evaluate(()=>!!window.__pdfViewport?.active));
 await page.evaluate(() => { const c=document.getElementById('pdf-container'),vp=window.__pdfViewport;
  if(vp?.active){vp.offsetY-=70;vp.offsetX-=30;vp.dirty=true;} else {c.scrollTop+=70;c.scrollLeft+=30;}
 }); await settle(); anchored(await position());
 await page.evaluate(async () => { const {doc,r}=window.noteTest; doc.currentPage=2; await r.renderPage(2); }); await settle();
 assert.equal(await popup.evaluate(e=>getComputedStyle(e).visibility),'hidden','single view hides page-one editor on page two');
 await page.evaluate(async () => { const {doc,r}=window.noteTest; doc.currentPage=1; await r.renderPage(1); }); await settle(); anchored(await position());
 await page.setViewportSize({width:1200,height:850}); await settle(); anchored(await position());
 // De webtest gebruikt PDF.js. Test daarnaast de native viewport-coördinaten
 // en de gedeelde notificatie zonder een native PDFium-backend te simuleren.
 await page.evaluate(() => {
  window.noteTest.realViewport=window.__pdfViewport;
  window.__pdfViewport={...window.__pdfViewport,active:true,pageNum:1,zoom:1.4,offsetX:60,offsetY:90,pageW:600,pageH:900};
  for(const notify of window.__pdfViewportVolgers) notify();
 }); await settle(); anchored(await position());
 const nativeBefore=await position();
 await page.evaluate(() => { window.__pdfViewport.offsetY-=70; window.__pdfViewport.offsetX-=30;
  for(const notify of window.__pdfViewportVolgers) notify();
 }); await settle(); const nativeAfter=await position(); anchored(nativeAfter);
 assert.ok(Math.abs(nativeAfter.y-nativeBefore.y+70)<2 && Math.abs(nativeAfter.x-nativeBefore.x+30)<2);
 await page.evaluate(() => { window.__pdfViewport=window.noteTest.realViewport; window.noteTest.store.closeAllPopups(); });
 assert.equal(await page.evaluate(()=>window.__pdfViewportVolgers.size===window.noteTest.followersBefore),true,'viewport subscription removed');
 assert.equal(await popup.count(),0); assert.deepEqual(errors,[]);
 console.log('PASS: continuous scroll, stored coordinates, drag/undo, off-page visibility, text retention, single-page pan/navigation, resize and cleanup.');
} finally { await browser?.close(); await server.close(); await rm(cache,{recursive:true,force:true}); }
