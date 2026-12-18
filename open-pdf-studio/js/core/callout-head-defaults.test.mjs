// #1556: lijnkoppen van tekstvakleiders in standaardstijl en Tool Sets.
import assert from 'node:assert/strict';
import test from 'node:test';
import { register } from 'node:module';

register('./app-test-hooks.mjs', import.meta.url);
// De echte preferences.js in plaats van de stub van app-test-hooks.
register(`data:text/javascript,${encodeURIComponent(`
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
export async function load(url, context, nextLoad) {
  if (url.startsWith('file:') && url.endsWith('/js/core/preferences.js')) {
    return { format: 'module', shortCircuit: true, source: readFileSync(fileURLToPath(url), 'utf8') };
  }
  return nextLoad(url, context);
}`)}`);
const { installeerBrowserStubs } = await import('./app-test-hooks.mjs');
installeerBrowserStubs();
globalThis.window.matchMedia ??= () => ({ matches: false, addEventListener() {}, removeEventListener() {} });

const { state } = await import('./state.ts');
const { setAsDefaultStyle, applyDefaultStyle } = await import('./preferences.js');
const { buildAnnotationProps } = await import('../tools/annotation-creators.js');
const { captureItem } = await import('../annotations/tool-sets.js');
const { armToolSetItem, endToolSetSession, applyToolSetToNewAnnotation, prefsForStorage } = await import('../tools/tool-set-session.js');
const { koppenVan } = await import('../pdf/lijnkoppen.js');
const original = JSON.parse(JSON.stringify(state.preferences));
function reset() {
  endToolSetSession();
  for (const key of Object.keys(state.preferences)) delete state.preferences[key];
  Object.assign(state.preferences, JSON.parse(JSON.stringify(original)));
}
function create(type) { return buildAnnotationProps(type, 20, 20, 220, 120, {}); }
const own = { startHead: 'circle', endHead: 'open', headSize: 11 };
const itemHeads = { startHead: 'diamond', endHead: 'none', headSize: 9 };
for (const type of ['callout', 'textbox']) {
  test(`${type}: Set as Default Style bewaart None, beide koppen en de maat`, () => {
    reset();
    setAsDefaultStyle({ type, ...own });
    assert.deepEqual(koppenVan(create(type)), own);
    setAsDefaultStyle({ type, ...itemHeads });
    assert.deepEqual(koppenVan(create(type)), itemHeads);
    const defaults = { type };
    applyDefaultStyle(defaults);
    assert.deepEqual(koppenVan(defaults), itemHeads, 'het gereedschapseigenschappenpaneel leest dezelfde stijl');
  });
  test(`${type}: zonder nieuwe voorkeuren blijft de bestaande standaard gelden`, () => {
    reset();
    for (const suffix of ['StartHead', 'EndHead', 'HeadSize']) delete state.preferences[type + suffix];
    assert.deepEqual(koppenVan(create(type)), { startHead: 'none', endHead: 'closed', headSize: 7 });
  });
  test(`${type}: Tool Set gebruikt de koppen voor de voorvertoning en herstelt eigen voorkeuren`, () => {
    reset(); setAsDefaultStyle({ type, ...own });
    const item = captureItem({ type, ...itemHeads });
    assert.equal(item.props.endHead, 'none');
    armToolSetItem(item, state.preferences);
    try {
      assert.deepEqual(koppenVan(create(type)), itemHeads, 'al correct voordat de recordAdd-hook het item toepast');
      const defaults = { type }; applyDefaultStyle(defaults);
      assert.deepEqual(koppenVan(defaults), itemHeads);
      assert.equal(prefsForStorage(state.preferences)[type + 'EndHead'], own.endHead);
      const ann = create(type);
      assert.equal(applyToolSetToNewAnnotation(ann, type, { annotations: [] }), true);
      assert.deepEqual(koppenVan(ann), itemHeads);
    } finally { endToolSetSession(); }
    assert.deepEqual(koppenVan(create(type)), own);
  });
  test(`${type}: een gewijzigde kop tijdens een Tool Set-sessie wint van het item`, () => {
    reset(); setAsDefaultStyle({ type, ...own });
    armToolSetItem(captureItem({ type, ...itemHeads }), state.preferences);
    try {
      state.preferences[type + 'EndHead'] = 'square';
      state.preferences[type + 'HeadSize'] = 13;
      const ann = create(type);
      applyToolSetToNewAnnotation(ann, type, { annotations: [] });
      assert.deepEqual(koppenVan(ann), { ...itemHeads, endHead: 'square', headSize: 13 });
    } finally { endToolSetSession(); }
    assert.deepEqual(koppenVan(create(type)), { ...own, endHead: 'square', headSize: 13 });
  });
}
