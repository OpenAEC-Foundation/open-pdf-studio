import assert from 'node:assert/strict';
import test from 'node:test';
import { captureItem, normalizeCatalog, serializeToolSet, serializeToolSets, parseToolSetFile, parseToolSetsFile, SAVED_PROPERTY_KEYS } from './tool-sets.js';
import { normalizeCollection } from './tool-set-collection.js';
const png='data:image/png;base64,AAAA';
const source=()=>({id:'item',name:'Key',type:'collection',props:{},bounds:{x:10,y:20,width:100,height:70},thumbnail:png,members:[
 {type:'textbox',id:'original',groupId:'source',page:3,x:10,y:20,width:100,height:30,text:'Fabric 0202',textRuns:[[{text:'Fabric',bold:true}]],fontSize:12,color:'#123456',replies:[{text:'private'}]},
 {type:'image',x:10,y:60,width:20,height:30,imageId:'local-only',imageData:png,cropLeft:.1},
]});
test('collection catalog and one/many-set exchange retain editable content and pixels independently',()=>{
 const raw=source();const set={id:'set',name:'Keys',items:[raw]};const catalog=normalizeCatalog({sets:[set]});
 const clean=catalog.sets[0].items[0];assert.equal(clean.members[0].text,'Fabric 0202');assert.equal(clean.members[1].imageData,png);assert.equal(clean.members[1].cropLeft,.1);
 for(const field of ['id','groupId','page','replies'])assert.equal(clean.members[0][field],undefined);
 assert.equal(clean.members[1].imageId,undefined);assert.notEqual(clean.members,raw.members);clean.members[0].text='changed';assert.equal(raw.members[0].text,'Fabric 0202');
 const one=serializeToolSet(set);assert.equal(JSON.parse(one).version,3);assert.equal(parseToolSetFile(one).set.items[0].members[0].text,'Fabric 0202');
 const many=serializeToolSets([set]);assert.equal(JSON.parse(many).version,3);assert.equal(parseToolSetsFile(many).sets[0].items[0].members[1].imageData,png);
});
test('ordinary style items keep their original exchange versions',()=>{
 const set={id:'s',name:'Styles',items:[captureItem({type:'box',color:'#112233'})]};assert.equal(JSON.parse(serializeToolSet(set)).version,1);assert.equal(JSON.parse(serializeToolSets([set])).version,2);
});
test('invalid member, missing image, external image and oversized collection reject the entire item',()=>{
 for(const change of [s=>s.members[1].imageData='https://example.com/image.png',s=>delete s.members[1].imageData,s=>s.members[0].x=NaN,s=>s.members[0].type='unsupported',s=>s.members=Array(201).fill(s.members[0]),s=>s.members[0].text='a'.repeat(4*1024*1024)]){
  const s=source();change(s);assert.equal(normalizeCollection(s,SAVED_PROPERTY_KEYS),null);
 }
 const s=source();s.members[1].imageData='data:image/svg+xml;base64,AAAA';assert.equal(normalizeCollection(s,SAVED_PROPERTY_KEYS),null);
});

test('export refuses a collection bundle exceeding its own import limit',()=>{
 const a=source();a.members[1].imageData='data:image/png;base64,'+'A'.repeat(2200000);
 const set={id:'s',name:'Large keys',items:[a,{...a,id:'second'}]};
 assert.throws(()=>serializeToolSet(set),/too large/);
 assert.throws(()=>serializeToolSets([set]),/too large/);
 const stamp=source();stamp.members[1]={...stamp.members[1],type:'stamp',stampText:'OK',imageData:'https://example.com/image.png'};
 assert.equal(normalizeCollection(stamp,SAVED_PROPERTY_KEYS),null);
});
