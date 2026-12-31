import assert from 'node:assert/strict';
import test from 'node:test';
import { register } from 'node:module';

register('../../core/app-test-hooks.mjs', import.meta.url);
const { installeerBrowserStubs } = await import('../../core/app-test-hooks.mjs');
installeerBrowserStubs();
const { state } = await import('../../core/state.ts');
const { normaliseerInterfaceLayout } = await import('../../core/interface-layout.js');
const tabs = await import('./leftPanelStore.js');

test('reorder, dock, restore, collapse and reset without losing the opposite panel', () => {
  const initial = tabs.alleTabs();
  tabs.movePanelTab('bookmarks', false, 'thumbnails');
  assert.equal(tabs.activeTab(), 'thumbnails');
  tabs.movePanelTab('annotations', true);
  assert.ok(tabs.isTabOpen('thumbnails') && tabs.isTabOpen('annotations'));
  tabs.movePanelTab('layers', true, 'annotations');
  tabs.switchToLeftPanelTab('annotations');
  const saved = JSON.stringify(state.preferences.interfaceLayout);
  tabs.herstelTabs();
  assert.deepEqual(tabs.alleTabs(), initial);
  assert.equal(tabs.rightTab(), null);
  state.preferences.interfaceLayout = normaliseerInterfaceLayout(JSON.parse(saved));
  tabs.herstelLeftPanel({ tab: 'thumbnails' });
  assert.deepEqual(tabs.tabsOnSide(false).slice(0, 2), ['bookmarks', 'thumbnails']);
  assert.deepEqual(tabs.tabsOnSide(true), ['layers', 'annotations']);
  assert.equal(tabs.rightTab(), 'annotations');
  tabs.toggleRightPanelCollapsed();
  assert.ok(!tabs.isTabOpen('annotations') && tabs.isTabOpen('thumbnails'));
  tabs.switchToLeftPanelTab('layers');
  tabs.toggleLeftPanelCollapsed();
  assert.ok(tabs.isTabOpen('layers') && !tabs.isTabOpen('thumbnails'));
  tabs.zetTabZichtbaar('layers', false);
  assert.equal(tabs.rightTab(), 'annotations');
  tabs.movePanelTab('annotations', false, 'bookmarks');
  assert.equal(tabs.rightTab(), null);
  assert.ok(tabs.isTabOpen('annotations'));
  tabs.herstelTabs();
  assert.deepEqual(tabs.tabsOnSide(false), initial.slice(0, -2));
  assert.equal(tabs.activeTab(), 'thumbnails');
});

test('moving an active panel selects a replacement and preserves hidden tabs', () => {
  tabs.herstelTabs();
  tabs.zetTabZichtbaar('bookmarks', false);
  tabs.movePanelTab('thumbnails', true);
  assert.equal(tabs.activeTab(), 'annotations');
  assert.ok(tabs.isTabOpen('thumbnails'));
  tabs.movePanelTab('layers', true, 'thumbnails');
  tabs.movePanelTab('layers', true);
  assert.deepEqual(tabs.tabsOnSide(true), ['thumbnails', 'layers']);
  tabs.zetTabZichtbaar('bookmarks', true);
  assert.ok(tabs.tabsOnSide(false).includes('bookmarks'));
  assert.equal(new Set(tabs.alleTabs()).size, tabs.alleTabs().length);
  tabs.herstelTabs();
});
