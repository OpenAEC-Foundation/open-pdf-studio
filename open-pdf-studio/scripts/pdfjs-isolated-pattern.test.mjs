import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { patchIsolatedPatternCrop } from './pdfjs-isolated-pattern.mjs';
import { patchPdfjsDisplay, pdfjsPostscriptProgress } from './pdfjs-postscript-progress.mjs';
const require=createRequire(import.meta.url);
for(const build of ['legacy','modern']) {
  const id=require.resolve(`pdfjs-dist/${build==='legacy'?'legacy/':''}build/pdf.mjs`),source=readFileSync(id,'utf8');
  test(`${build}: isolated-pattern patch rejects drift/partial application and composes idempotently`,()=>{
    const fixed=patchIsolatedPatternCrop(source);
    assert.notEqual(fixed,source);assert.equal(patchIsolatedPatternCrop(fixed),fixed);
    assert.equal(patchPdfjsDisplay(patchPdfjsDisplay(source)),patchPdfjsDisplay(source));
    assert.equal(pdfjsPostscriptProgress().transform(source,id).code,patchPdfjsDisplay(source));
    for(const bad of [source+source,source.replace('  _renderTileCanvas(owner, opIdx, dimx, dimy) {','  _renderTileCanvas(other) {'),fixed.replace('transform[4] -= x;', 'transform[4] -= 0;'),fixed.replace('this._drawClippedTile(owner, opIdx);','this._renderTileCanvas(owner, opIdx, dimx, dimy);'),fixed+source])assert.throws(()=>patchIsolatedPatternCrop(bad),/no longer matches/);
  });
  test(`${build}: clipped allocation is bounded by the destination and releases failed renders`,()=>{
    const fixed=patchIsolatedPatternCrop(source),start=fixed.indexOf('  _drawClippedTile(owner, opIdx) {'),end=fixed.indexOf('  _getCombinedScales()',start);
    const method=Function('getCurrentTransform','return ({'+fixed.slice(start,end)+'})._drawClippedTile')(()=>[1,0,0,1,-200,20]);
    const allocated=[],painted=[],draws=[],destroyed=[];
    const owner={ctx:{canvas:{width:150,height:300},setTransform(){},drawImage:(...a)=>draws.push(a)},current:{getClippedPathBoundingBox:()=>[-1e12,-1e12,1e12,1e12]},canvasFactory:{create:(w,h)=>{allocated.push([w,h]);return {canvas:'tile',context:{}};},destroy:e=>destroyed.push(e)}};
    const pattern={_paintTile:(_owner,_idx,_ctx,transform)=>painted.push(transform)};
    method.call(pattern,owner,1);assert.deepEqual(allocated,[[150,300]]);assert.deepEqual(painted,[[1,0,0,1,-200,20]]);assert.deepEqual(draws,[['tile',0,0]]);assert.equal(destroyed.length,1);
    owner.current.getClippedPathBoundingBox=()=>[10.2,20.8,100.1,80.1];method.call(pattern,owner,1);
    assert.deepEqual(allocated[1],[91,61]);assert.deepEqual(painted[1],[1,0,0,1,-210,0]);
    pattern._paintTile=()=>{throw new Error('render failed');};assert.throws(()=>method.call(pattern,owner,1),/render failed/);assert.equal(destroyed.length,3);
    for(const bounds of [null,[200,0,300,100],[0,400,20,500],[NaN,0,10,10]]){owner.current.getClippedPathBoundingBox=()=>bounds;method.call(pattern,owner,1);}
    assert.equal(allocated.length,3);
  });
}
test('real legacy API reproduces wrong cropped colours before the fix and retains the thin second-cell stripe',()=>{
  const probe=fileURLToPath(new URL('./isolated-pattern-probe.mjs',import.meta.url));
  const run=mode=>{const r=spawnSync(process.execPath,[probe,mode],{encoding:'utf8',timeout:120000,maxBuffer:4*1024*1024});assert.equal(r.status,0,r.stdout+r.stderr);return r.stdout.split('\n').filter(l=>l.startsWith('{')).map(JSON.parse);};
  const before=run('baseline'),after=run('patched');assert.equal(after.length,7);
  for(let i=0;i<after.length;i++) {
    assert.deepEqual(after[i].sample,[0,0,0,255],JSON.stringify(after[i]));
    const b=before[i];assert.deepEqual(b.sample,b.thin?[255,0,0,255]:b.crop==='full'?[0,0,0,255]:b.scale===6?[0,0,255,255]:[0,255,0,255],JSON.stringify(b));
  }
});
