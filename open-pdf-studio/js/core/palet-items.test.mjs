// Welke knoppen het tekenpalet kan tonen (#1615).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  KLEMBORD, standaardPalet, lintKnoppenVoorPalet, paletGereedschappen, paletHoogte,
} from './palet-items.js';
import { paletLijst, metPalet, zichtbaarPalet, normaliseerInterfaceLayout } from './interface-layout.js';
import { RIBBON_COMMANDS } from './keybindings/ribbon-commands.generated.js';
import { RIBBON_BUTTONS } from '../solid/data/palette-ribbon-buttons.generated.js';
import { genereer, DOEL } from '../../scripts/genereer-palet-knoppen.mjs';

const paletBron = readFileSync(new URL('../solid/components/ToolPalette.jsx', import.meta.url), 'utf8');
const blok = paletBron.slice(paletBron.indexOf('const tools = ['), paletBron.indexOf('// --- Drag and dock'));
const TOOLS = [...blok.matchAll(/\{ tool: (?:'(\w+)'|LINK_TOOL), .*group: (\d) \}/g)]
  .map((m) => ({ tool: m[1] || 'link', group: Number(m[2]) }));

test('de standaardlijst is het palet zoals het was, met de hoogte van toen', () => {
  assert.equal(TOOLS.length, 21);
  const lijst = standaardPalet(TOOLS);
  assert.deepEqual(lijst.slice(0, 4), ['hand', 'select', 'sep', 'highlight']);
  assert.deepEqual(lijst.slice(-3), ['measurePerimeter', 'sep', KLEMBORD]);
  assert.equal(paletHoogte(lijst, false), 702);
  assert.equal(paletHoogte(lijst, true), 1010);
});

test('elke lintknop met een vast id is te kiezen, zonder dubbele gereedschappen', () => {
  const keuze = lintKnoppenVoorPalet(RIBBON_COMMANDS, RIBBON_BUTTONS, TOOLS);
  const knopIds = keuze.map((x) => x.knopId);
  for (const id of ['dr-wall', 'dr-room', 'dr-angular', 'dr-area-rect', 'dr-trim']) assert.ok(knopIds.includes(id), id);
  for (const id of ['dr-line', 'tool-highlight', 'tool-link', 'dr-measure']) assert.ok(!knopIds.includes(id), id);
  const tools = keuze.map((x) => x.tool).filter(Boolean);
  assert.equal(new Set(tools).size, tools.length);
  for (const x of keuze) {
    assert.match(x.icon, /^<svg[\s\S]*<\/svg>$/, x.id);
    assert.deepEqual(normaliseerInterfaceLayout({ palette: [x.id] }).palette, [x.id], 'id is te bewaren');
  }
});

test('Kamer toevoegen en twee weglaten staat er na een herstart nog zo', () => {
  const standaard = standaardPalet(TOOLS);
  const lijst = [...standaard.filter((id) => id !== 'cloud' && id !== 'stamp'), 'rib:dr-room'];
  const herstart = JSON.parse(JSON.stringify(metPalet(null, lijst, standaard)));
  assert.deepEqual(paletLijst(herstart, standaard), lijst);
  assert.equal(metPalet(herstart, standaard, standaard).palette, null, 'gelijk aan de standaard');
});

test('een knop van een extensie die weg is, wordt overgeslagen maar blijft bewaard', () => {
  const palet = { id: 'nl.voorbeeld.palet', tools: [
    { id: 'los', tool: 'line' }, { id: 'groep', subTools: [{ id: 'a', tool: 'box' }, { id: 'b', tool: 'circle' }] }] };
  const ids = paletGereedschappen(palet).map((x) => x.id);
  assert.deepEqual(ids, ['pal:nl.voorbeeld.palet/los', 'pal:nl.voorbeeld.palet/a', 'pal:nl.voorbeeld.palet/b']);
  const bewaard = metPalet(null, ['line', 'sep', ids[1], 'ext:nl.voorbeeld:actie'], standaardPalet(TOOLS));
  const lijst = paletLijst(bewaard, []);
  assert.deepEqual(zichtbaarPalet(lijst, (id) => id === 'line'), ['line']);
  assert.deepEqual(zichtbaarPalet(lijst, () => true), lijst);
});

test('het gegenereerde bestand met lintknoppen is bijgewerkt', async () => {
  const nu = readFileSync(DOEL, 'utf8').replace(/\r\n/g, '\n');
  assert.equal(nu, await genereer(), 'draai: node scripts/genereer-palet-knoppen.mjs');
});
