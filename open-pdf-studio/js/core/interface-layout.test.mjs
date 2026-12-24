// Eigen inrichting van lint, tekenpalet en linkerpaneel (#1395, #1612, #1615,
// #1616): opschonen, volgorde, onbekende id's en de weg terug.
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  leegInterfaceLayout, normaliseerInterfaceLayout, groepStand, metGroepStand, paletLijst, metPalet,
  zichtbaarPalet, paneelVolgorde, zichtbarePanelen, metPaneelZichtbaar, metPaneelVolgorde, verplaats,
  herstelDeel, isStandaard, MAX_PALET_ITEMS,
} from './interface-layout.js';
import {
  LAYOUT_SLEUTELS, leesLayout, layoutWijzigingen, zelfdeLayout, normaliseerWerkruimten,
} from './werkruimte.js';

const STD = ['hand', 'select', 'sep', 'line', 'box'];
const PANELEN = [{ id: 'a' }, { id: 'b' }, { id: 'c' }, { id: 'extra', hidden: true }];
const IDS = PANELEN.map((p) => p.id);

test('beschadigde waarden vallen weg, onbekende id\'s blijven bewaard', () => {
  for (const ruw of [null, undefined, 3, 'x', []]) assert.deepEqual(normaliseerInterfaceLayout(ruw), leegInterfaceLayout());
  const uit = normaliseerInterfaceLayout({
    ribbon: { 'z.weg': 'hidden', 'drawing.snap': 'collapsed', 'a b': 'hidden', x: 'groot', 'ext.tab/groep': 'hidden' },
    palette: ['sep', 'line', 'line', 'sep', 'sep', 7, 'pal:weg/knop', '<b>', 'sep'],
    panels: { order: ['b', 'b', 5, 'weg'], visible: { a: false, b: 'nee' } },
    rommel: 1,
  });
  assert.deepEqual(uit, {
    ribbon: { 'drawing.snap': 'collapsed', 'ext.tab/groep': 'hidden', 'z.weg': 'hidden' },
    palette: ['line', 'sep', 'pal:weg/knop'],
    panels: { order: ['b', 'weg'], visible: { a: false } },
  });
  assert.equal(normaliseerInterfaceLayout({ palette: Array.from({ length: 500 }, (_, i) => `t${i}`) }).palette.length, MAX_PALET_ITEMS);
  assert.deepEqual(normaliseerInterfaceLayout(JSON.parse('{"ribbon":{"__proto__":"hidden"}}')).ribbon, {});
});

test('lintgroep: vol, ingeklapt, verborgen en terug', () => {
  let l = metGroepStand(undefined, 'drawing.snap', 'collapsed');
  assert.equal(groepStand(l, 'drawing.snap'), 'collapsed');
  assert.equal(groepStand(l, 'toString'), 'full');
  l = metGroepStand(l, 'drawing.snap', 'hidden');
  assert.equal(groepStand(l, 'drawing.snap'), 'hidden');
  l = metGroepStand(l, 'drawing.snap', 'full');
  assert.ok(isStandaard(l), 'vol wordt niet bewaard');
});

test('palet: standaard, eigen lijst, ontbrekende knoppen', () => {
  assert.deepEqual(paletLijst(leegInterfaceLayout(), STD), STD);
  const l = metPalet(undefined, ['line', 'sep', 'pal:x/y', 'sep', 'hand'], STD);
  assert.deepEqual(paletLijst(l, STD), ['line', 'sep', 'pal:x/y', 'sep', 'hand']);
  const bestaat = (id) => !id.startsWith('pal:');
  assert.deepEqual(zichtbaarPalet(paletLijst(l, STD), bestaat), ['line', 'sep', 'hand'], 'geen dubbele lijn');
  assert.deepEqual(l.palette, ['line', 'sep', 'pal:x/y', 'sep', 'hand'], 'bewaard blijft hij wel');
  assert.equal(metPalet(l, STD, STD).palette, null, 'gelijk aan de standaard = de standaard');
  assert.deepEqual(metPalet(l, [], STD).palette, [], 'een leeg palet is een eigen keuze');
});

test('panelen: volgorde met nieuwe tabbladen en minstens één zichtbaar', () => {
  assert.deepEqual(paneelVolgorde(null, IDS), IDS);
  assert.deepEqual(paneelVolgorde({ panels: { order: ['c', 'weg', 'a'] } }, IDS), ['c', 'extra', 'a', 'b']);
  assert.deepEqual(zichtbarePanelen(null, PANELEN), ['a', 'b', 'c']);
  let l = metPaneelZichtbaar(null, PANELEN, 'extra', true);
  assert.deepEqual(l.panels.visible, { extra: true });
  l = metPaneelZichtbaar(l, PANELEN, 'b', false);
  assert.deepEqual(zichtbarePanelen(l, PANELEN), ['a', 'c', 'extra']);
  l = metPaneelZichtbaar(l, PANELEN, 'b', true);
  assert.deepEqual(l.panels.visible, { extra: true }, 'gelijk aan de standaard wordt niet bewaard');
  for (const id of IDS) l = metPaneelZichtbaar(l, PANELEN, id, false);
  assert.equal(zichtbarePanelen(l, PANELEN).length, 1);
  assert.equal(zichtbarePanelen({ panels: { visible: { a: false, b: false, c: false } } }, PANELEN).length, 1);
  assert.deepEqual(metPaneelVolgorde(l, IDS, IDS).panels.order, []);
  assert.deepEqual(metPaneelVolgorde(l, IDS, ['b', 'a', 'c', 'extra']).panels.order, ['b', 'a', 'c', 'extra']);
});

test('verplaatsen en één deel terugzetten', () => {
  assert.deepEqual(verplaats(['a', 'b', 'c'], 0, 2), ['b', 'c', 'a']);
  assert.deepEqual(verplaats(['a', 'b'], 0, -1), ['a', 'b']);
  let l = metPalet(metGroepStand(null, 'x', 'hidden'), ['line'], STD);
  l = herstelDeel(l, 'ribbon');
  assert.ok(isStandaard(l, 'ribbon'));
  assert.ok(!isStandaard(l, 'palette'));
  assert.ok(isStandaard(herstelDeel(l, 'palette')));
});

test('de inrichting hoort bij de indeling: werkruimte, profiel en standaard', () => {
  assert.ok(LAYOUT_SLEUTELS.includes('interfaceLayout'));
  const eigen = metGroepStand(null, 'drawing.snap', 'hidden');
  const huidig = { interfaceLayout: eigen, ribbonCollapsed: false };
  const gelezen = leesLayout(huidig);
  assert.deepEqual(gelezen.interfaceLayout, eigen);
  gelezen.interfaceLayout.ribbon.x = 'hidden';
  assert.equal(eigen.ribbon.x, undefined, 'een diepe kopie');
  assert.ok(!zelfdeLayout({ interfaceLayout: eigen }, { interfaceLayout: leegInterfaceLayout() }));
  // Een werkruimte van vóór deze voorkeur laat de inrichting met rust.
  const STANDAARD = { interfaceLayout: leegInterfaceLayout(), ribbonCollapsed: false };
  assert.deepEqual(layoutWijzigingen(huidig, { ribbonCollapsed: true }, STANDAARD), { ribbonCollapsed: true });
  // Terug naar de standaard zet haar wel terug.
  assert.deepEqual(layoutWijzigingen(huidig, leesLayout(STANDAARD), STANDAARD), { interfaceLayout: leegInterfaceLayout() });
  // In een opgeslagen werkruimte blijft zij staan.
  assert.deepEqual(normaliseerWerkruimten([{ naam: 'A', layout: huidig }])[0].layout.interfaceLayout, eigen);
});
