import { state, getActiveDocument, imageCache } from '../core/state.js';
import { annotationBounds } from './spatial-index.js';
import { omhullendKader, centreerVerschuiving } from './plak-bij-muis.js';
import { normalizeCollection, COLLECTION_TYPES } from './tool-set-collection.js';
import { SAVED_PROPERTY_KEYS, newId } from './tool-sets.js';
import { drawAnnotation, redrawAnnotations, redrawContinuous } from './rendering.js';
import { applyMoveRigid } from './transforms.js';
import { recordBulkAdd } from '../core/undo-manager.js';
import { registerTool } from '../tools/tool-registry.js';
import { isPdfAReadOnly } from '../pdf/loader.js';
import { resolvePointerCoords } from '../tools/tool-context.js';
import { renewDynamicStamp } from './dynamic-stamp.js';
import { refitAfterEdit } from './dynamic-stamp-layout.js';
import { isPaginaDoel } from '../quantities/schedule-pointer-drag.js';

function redraw() { if (getActiveDocument()?.viewMode === 'continuous') redrawContinuous(); else redrawAnnotations(); }
function thumbnail(members, b) {
  const c = document.createElement('canvas'); c.width = 224; c.height = 144;
  const ctx = c.getContext('2d'); const scale = Math.min(208 / Math.max(1,b.width),128 / Math.max(1,b.height));
  ctx.translate(112-(b.x+b.width/2)*scale,72-(b.y+b.height/2)*scale); ctx.scale(scale,scale);
  for (const a of members) { ctx.save(); drawAnnotation(ctx,{...a,_ignoreViewFilters:true}); ctx.restore(); }
  return c.toDataURL('image/png');
}
export function captureCollection(members, name) {
  if (members.length < 2 || members.some(a => !COLLECTION_TYPES.has(a.type) || a.page !== members[0].page)) return null;
  const copies = members.map(a => JSON.parse(JSON.stringify(a)));
  for (const a of copies) {
    if (!['image','stamp','signature'].includes(a.type)) continue;
    const img = imageCache.get(a.imageId);
    if (img) {
      const c=document.createElement('canvas'); c.width=img.naturalWidth || img.width;c.height=img.naturalHeight || img.height;
      if (!c.width || !c.height) return null;
      c.getContext('2d').drawImage(img,0,0);a.imageData=c.toDataURL('image/png');
    }
  }
  const bounds = omhullendKader(copies.map(a => annotationBounds(a))); if (!bounds) return null;
  const clean = normalizeCollection({members:copies,bounds,thumbnail:thumbnail(copies,bounds)},SAVED_PROPERTY_KEYS);
  return clean ? {id:newId('tsi'),type:'collection',name,props:{},createdAt:new Date().toISOString(),...clean} : null;
}
export async function placeCollection(item, x, y, pageNum, valid = () => true) {
  const doc = getActiveDocument(); if (!doc?.pdfDoc || isPdfAReadOnly() || !Number.isFinite(x) || !Number.isFinite(y)) return null;
  const clean=normalizeCollection(item,SAVED_PROPERTY_KEYS);if (!clean) return null;
  const page=pageNum || doc.currentPage; const pdfDoc=doc.pdfDoc;
  const copies=clean.members; const images=[];
  for (const a of copies) {
    if (!a.imageData) continue;
    const img=new Image();img.src=a.imageData;await img.decode();
    a.imageId=newId('image');images.push([a.imageId,img]);
  }
  // A date stamp in the group gets the date, user and page of now (#1472).
  if (copies.some(a => a.dynamicStamp)) {
    const context=await (await import('./dynamic-stamp-place.js')).stampContext(doc,page);
    for (const a of copies) {
      if (!a.dynamicStamp) continue;
      const before=JSON.parse(JSON.stringify(a.dynamicStamp));
      renewDynamicStamp(a,context);refitAfterEdit(a,before);
    }
  }
  if (getActiveDocument()!==doc || !state.documents.includes(doc) || doc.pdfDoc!==pdfDoc || !valid() || isPdfAReadOnly()) return null;
  const {dx,dy}=centreerVerschuiving(clean.bounds,{x,y});const group=newId('grp');const now=new Date().toISOString();
  for (const a of copies) {
    applyMoveRigid(a,dx,dy);a.id=newId('ann');a.groupId=group;a.page=page;a.createdAt=now;a.modifiedAt=now;
  }
  for (const [id,img] of images) imageCache.set(id,img);
  doc.annotations.push(...copies);recordBulkAdd(copies);
  doc.selectedAnnotations=copies;doc.selectedAnnotation=copies[0];redraw();return copies;
}
export function placeCollectionAtPoint(item,clientX,clientY) {
  const target=document.elementFromPoint(clientX,clientY);
  if (!isPaginaDoel(target,getActiveDocument()?.viewMode)) return null;
  const p=resolvePointerCoords({clientX,clientY,target});return placeCollection(item,p.x,p.y,p.pageNum);
}
let active=null;
registerTool('toolSetCollection',{
  cursor:'crosshair',
  onPointerDown(ctx,e) { const item=active;if (e.button===0 && item) placeCollection(item,ctx.x,ctx.y,ctx.pageNum,()=>active===item).catch(console.error); },
  onDeactivate() { active=null; },
});
export function armCollection(item) { active=JSON.parse(JSON.stringify(item)); }
