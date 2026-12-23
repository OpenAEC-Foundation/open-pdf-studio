// What is set in Properties before drawing holds for the next wall, beam and
// rebar series, also after choosing another tool (#1609).
import assert from 'node:assert/strict';
import test from 'node:test';

const { register } = await import('node:module');
register('../../core/app-test-hooks.mjs', import.meta.url);
const { installeerBrowserStubs } = await import('../../core/app-test-hooks.mjs');
installeerBrowserStubs();
window.matchMedia ??= () => ({ matches: false, addEventListener() {} });
const { state } = await import('../../core/state.js');
const { updateAnnotProp, annotProps, hideToolDefaults } = await import('./propertiesStore.js');
const { createAnnotationFromTool } = await import('../../tools/annotation-creators.js');
const { toonGereedschapVelden } = await import('./gereedschapVelden.js');

state.documents = [{ id: 'blad', scale: 1, currentPage: 1, annotations: [] }];
state.activeDocumentIndex = 0;

for (const [tool, wijzigingen, verwacht] of [
  ['wall', [['dikteMm', 250], ['hatchPattern', 'nen47-beton-prefab'], ['hatchBg', '#123456']],
    { dikteMm: 250, hatchPattern: 'nen47-beton-prefab', hatchBg: '#123456' }],
  ['betonbalk', [['breedteMm', '400'], ['lijnstijl', 'gestippeld'], ['tagTonen', true]],
    { breedteMm: 400, lijnstijl: 'gestippeld', tagTonen: true }],
  ['stavenreeks', [['srCount', '7'], ['srDiameter', '16']], { count: 7, diameter: 16 }],
]) {
  test(`${tool}: the settings before drawing reach the next two elements`, async () => {
    state.toolOverrides = null;
    await toonGereedschapVelden(tool);
    assert.equal(annotProps.annotationType, tool);
    for (const [sleutel, waarde] of wijzigingen) updateAnnotProp(sleutel, waarde);
    for (const y of [10, 60]) {
      const ann = createAnnotationFromTool(tool, 10, y, 200, y, null);
      for (const [veld, waarde] of Object.entries(verwacht)) assert.equal(ann[veld], waarde, `${tool}.${veld}`);
    }
    // Another tool and back: the panel shows them again.
    hideToolDefaults();
    state.toolOverrides = null;
    await toonGereedschapVelden(tool);
    const na = createAnnotationFromTool(tool, 10, 90, 200, 90, null);
    for (const [veld, waarde] of Object.entries(verwacht)) assert.equal(na[veld], waarde, `${tool}.${veld} after reselect`);
  });
}
