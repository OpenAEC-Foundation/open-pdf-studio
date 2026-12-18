import test from 'node:test';
import assert from 'node:assert/strict';
import { cropBoxFromSelection, intersectCrop } from './crop-selection-geometry.js';
const view = [100, 50, 500, 350];
const vp = { convertToPdfPoint: (x, y) => [100 + x / 2, 350 - y / 2] };
test('doorlopende randen en UserUnit zonder extra pixel', () => {
  assert.deepEqual(cropBoxFromSelection({x:100,y:300,w:400,h:200}, vp, view), {x:150,y:100,width:200,height:100});
});
test('bestaande CropBox begrenst elke rand en herhaling vergroot niet', () => {
  const c = {x:90,y:40,width:440,height:340};
  assert.deepEqual(intersectCrop(c, view), {x:100,y:50,width:400,height:300});
  assert.deepEqual(intersectCrop(c, [150,100,350,200]), {x:150,y:100,width:200,height:100});
});
test('leeg, buiten papier, negatief en niet-eindig worden geweigerd', () => {
  for(const rect of [{x:0,y:0,w:0,h:10},{x:0,y:0,w:-1,h:10},{x:NaN,y:0,w:10,h:10},{x:900,y:0,w:10,h:10}]) {
    assert.equal(cropBoxFromSelection(rect, vp, view), null);
  }
  assert.equal(intersectCrop({x:600,y:600,width:10,height:10},view),null);
});
test('gedraaide viewport wordt teruggebracht naar ongedraaide PDF-coördinaten', () => {
  assert.deepEqual(cropBoxFromSelection({x:100,y:100,w:200,h:400},
    {convertToPdfPoint:(x,y)=>[100+y/2,50+x/2]}, view), {x:150,y:100,width:200,height:100});
});
