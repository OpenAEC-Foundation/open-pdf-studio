import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeWallTypes, wallTypeSettings, resolveWallType, wallThicknessPresets, WALL_MATERIALS } from './wall-type-preferences.js';
import { buildProfile, readProfile, serializeProfile, planImport, applyPlanToPreferences } from '../profile/profile-model.js';
const prefab = { hatchPattern: 'nen47-beton-prefab' };
const prefs = { wallTypes: { [prefab.hatchPattern]: { bg:'#112233', fg:'#445566', thicknesses:[120, 250, 400] } } };
test('office colours apply to existing and newly constructed walls without changing registry or annotation', () => {
  const old = {...prefab, dikteMm:100};
  for(const ann of [old, {...prefab, dikteMm:250}]) {
    assert.equal(resolveWallType(ann, prefs).bg, '#112233');
    assert.equal(resolveWallType(ann, prefs).fg, '#445566');
    assert.equal(resolveWallType(ann, prefs).pattern, 'diagonal-left');
  }
  assert.deepEqual(old, {...prefab,dikteMm:100});
  assert.equal(WALL_MATERIALS.find(m=>m.id===prefab.hatchPattern).bg, '#808080');
});
test('each material owns its thickness list and default metric list includes 250', () => {
  assert.deepEqual(wallTypeSettings(prefab.hatchPattern, prefs).thicknesses,[120,250,400]);
  assert.deepEqual(wallTypeSettings('nen47-metselwerk-kunststeen',prefs).thicknesses,[100,150,214]);
  assert.deepEqual(wallTypeSettings('nen47-metselwerk-baksteen',prefs).thicknesses,[100,150,200,250,300]);
});
test('legacy and current insulation IDs use the same submaterial preferences', () => {
  const p={wallTypes:{'iso-glaswol':{bg:'#010203',fg:'#040506'}}};
  assert.deepEqual(resolveWallType({hatchPattern:'iso-glaswol'},p),resolveWallType({hatchPattern:'isolatie',isolatieType:'glaswol'},p));
  assert.equal(resolveWallType({hatchPattern:'iso-glaswol'},p).iso.bg,'#010203');
  assert.equal(resolveWallType({hatchPattern:'isolatie',isolatieType:'unknown'},p).iso.bg,'#b3a04a');
});
test('unconfigured imperial sheets retain US sizes; explicit lists remain in millimetres', () => {
  const us=[{dikteMm:152.4,label:'6"'}];
  assert.deepEqual(wallThicknessPresets(prefab,{},true,us),us);
  assert.deepEqual(wallThicknessPresets(prefab,prefs,true,us),[120,250,400].map(mm=>({dikteMm:mm,label:`${mm} mm`})));
});
test('malformed preferences cannot introduce invalid sizes, CSS or unknown materials', () => {
  assert.deepEqual(normalizeWallTypes(null),{});
  assert.deepEqual(normalizeWallTypes({unknown:{bg:'#123456'},[prefab.hatchPattern]:{bg:'url(x)',fg:'#123456',thicknesses:[NaN,Infinity,-5,0,9,10,250,250,1001,'100'],pattern:'changed'}}),{[prefab.hatchPattern]:{fg:'#123456',thicknesses:[10,250]}});
  assert.deepEqual(wallTypeSettings(prefab.hatchPattern,{wallTypes:{[prefab.hatchPattern]:{thicknesses:[]}}}).thicknesses,[100,150,200,250,300]);
});
test('no-hatch and unknown catalog materials keep their previous meaning', () => {
  assert.equal(resolveWallType({hatchPattern:'none'},prefs),null);
  assert.deepEqual(resolveWallType({hatchPattern:'custom'},prefs),{id:'custom',kind:'hatch',pattern:'custom'});
});
test('office settings survive the actual profile export/import pipeline', () => {
  const defaults={wallTypes:{}};
  const exported=buildProfile({preferences:prefs},{defaults,parts:['preferences']});
  const read=readProfile(serializeProfile(exported));
  const plan=planImport(read.profile,{preferences:{wallTypes:{}},toolSets:{}},{defaults,parts:['preferences']});
  assert.deepEqual(applyPlanToPreferences({},plan).wallTypes,prefs.wallTypes);
});
