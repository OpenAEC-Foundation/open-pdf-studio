// De tabbladen van het linkerpaneel (#1616) en de eigenschappen en
// tekengereedschappen als tabblad (#1395).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { LEFT_PANEL_TABS, LEFT_PANEL_TAB_IDS } from './leftPanelTabs.js';
import { zichtbarePanelen, metPaneelZichtbaar, metPaneelVolgorde, leegInterfaceLayout } from '../../core/interface-layout.js';

const lees = (pad) => readFileSync(new URL(pad, import.meta.url), 'utf8');
const paneel = lees('../components/left-panel/LeftPanel.jsx');

test('standaard dezelfde tabbladen als eerst, met de markeringslagen erbij', () => {
  const zichtbaar = zichtbarePanelen(leegInterfaceLayout(), LEFT_PANEL_TABS);
  assert.deepEqual(zichtbaar, [
    'thumbnails', 'bookmarks', 'annotations', 'attachments', 'signatures', 'layers', 'annotation-layers', 'form-fields',
    'destinations', 'tags', 'links', 'measurements', 'schedules', 'tool-sets', 'stamps']);
});

test('eigenschappen aanzetten en vooraan zetten blijft bewaard', () => {
  let l = metPaneelZichtbaar(null, LEFT_PANEL_TABS, 'properties', true);
  l = metPaneelZichtbaar(l, LEFT_PANEL_TABS, 'stamps', false);
  l = metPaneelVolgorde(l, LEFT_PANEL_TAB_IDS, ['properties', ...LEFT_PANEL_TAB_IDS.filter((id) => id !== 'properties')]);
  const zichtbaar = zichtbarePanelen(JSON.parse(JSON.stringify(l)), LEFT_PANEL_TABS);
  assert.equal(zichtbaar[0], 'properties');
  assert.ok(!zichtbaar.includes('stamps'));
});

test('elk tabblad heeft een pictogram, een inhoud en in elke taal een naam', () => {
  assert.equal(new Set(LEFT_PANEL_TAB_IDS).size, LEFT_PANEL_TAB_IDS.length);
  const iconen = paneel.slice(paneel.indexOf('const ICONS = {'), paneel.indexOf('};', paneel.indexOf('const ICONS = {')));
  const map = new URL('../../i18n/locales/', import.meta.url);
  const pak = (o, pad) => pad.split('.').reduce((a, k) => a?.[k], o);
  for (const tab of LEFT_PANEL_TABS) {
    assert.match(iconen, new RegExp(`(?:'${tab.id}'|\\b${tab.id}): \\w+`), tab.id);
    for (const taal of readdirSync(map)) {
      for (const sleutel of [tab.title, tab.label].filter(Boolean)) {
        const [ns, pad] = sleutel.split(':');
        const v = pak(JSON.parse(readFileSync(new URL(`${taal}/${ns}.json`, map), 'utf8')), pad);
        assert.ok(typeof v === 'string' && v.trim(), `${taal}: ${sleutel}`);
      }
    }
  }
  for (const id of ['annotation-layers', 'properties', 'drawing-tools']) {
    assert.match(paneel, new RegExp(`activeTab\\(\\) === '${id}'`), id);
  }
});

test('de knoppen in het lint openen het tabblad als dat er staat', () => {
  assert.match(lees('../stores/annotationLayersStore.js'), /if \(isTabZichtbaar\(TAB\)\) wisselTab\(TAB\);/);
  assert.match(lees('../../ui/panels/properties-panel.js'), /if \(propertiesInTab\(\)\) \{ togglePropertiesTab\(\); return; \}/);
  // Nooit twee eigenschappenpanelen tegelijk.
  assert.match(lees('../components/properties-panel/PropertiesPanel.jsx'), /panelVisible\(\) && !nativePanelHidden\(\) && !propertiesInTab\(\)/);
});
