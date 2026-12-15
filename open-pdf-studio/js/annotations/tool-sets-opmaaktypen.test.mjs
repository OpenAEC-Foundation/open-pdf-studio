// Tool Sets voor tekstvak, callout, notitie, vrije hand, boog, gebogen pijl en
// wolklijn (#1435): bewaren zonder de tekst, tekenen met de stijl van het item
// zonder de eigen standaardstijl te veranderen, uitwisselen en door een oudere
// versie overgeslagen worden.

import assert from 'node:assert/strict';
import test from 'node:test';
import { register } from 'node:module';

register('../core/app-test-hooks.mjs', import.meta.url);
const { installeerBrowserStubs } = await import('../core/app-test-hooks.mjs');
installeerBrowserStubs();
globalThis.window.matchMedia ??= () => ({ matches: false, addEventListener() {}, removeEventListener() {} });

const { state } = await import('../core/state.ts');
const ts = await import('./tool-sets.js');
const sessie = await import('../tools/tool-set-session.js');
const { createAnnotationFromTool } = await import('../tools/annotation-creators.js');
const { notitieOpmaakUitVoorkeur } = await import('../core/style-prefs.js');

const NIEUW = ['textbox', 'callout', 'comment', 'draw', 'arc', 'splineArrow', 'cloudPolyline'];

function openen() {
  state.documents = [{
    id: 'doc-1', filePath: null, pdfDoc: { numPages: 1 }, currentPage: 1, scale: 1, viewMode: 'single',
    annotations: [], selectedAnnotation: null, selectedAnnotations: [], undoStack: [], redoStack: [],
    savedUndoStackLength: 0, modified: false, textEdits: [], watermarks: [], bookmarks: [],
    pageRotations: {}, measureScale: null,
  }];
  state.activeDocumentIndex = 0;
}
const STANDAARD = JSON.parse(JSON.stringify(state.preferences));
function verseVoorkeuren() {
  for (const k of Object.keys(state.preferences)) delete state.preferences[k];
  Object.assign(state.preferences, JSON.parse(JSON.stringify(STANDAARD)));
}

const TEKSTVAK = (type) => ({
  type, id: 'x', page: 1, x: 10, y: 10, width: 120, height: 40, text: 'GEHEIM',
  strokeColor: '#cc0000', color: '#cc0000', fillColor: '#ffffcc', lineWidth: 2, borderStyle: 'dashed',
  opacity: 0.8, fontFamily: 'Georgia', fontSize: 14, textColor: '#aa0000',
  fontBold: true, fontItalic: true, fontUnderline: true, fontStrikethrough: true,
  textAlign: 'center', textVAlign: 'middle', textPadding: 6, lineSpacing: 1.4,
  rotation: 30, textRuns: [[{ text: 'GEHEIM', bold: true }]],
});

test('de nieuwe soorten hebben een eigen gereedschap en een naam', () => {
  for (const type of NIEUW) {
    assert.equal(ts.toolForType(type), type, type);
    assert.ok(ts.TYPE_LABEL_KEYS[type], `${type} heeft een naam`);
  }
  // De stempel past niet in een item en de kromme polylijn is een polylijn.
  assert.equal(ts.toolForType('stamp'), null);
  assert.equal(ts.toolForType('spline'), null);
});

for (const type of ['textbox', 'callout']) {
  test(`${type}: het item bewaart de opmaak, niet de tekst, geometrie of draaiing`, () => {
    const item = ts.captureItem(TEKSTVAK(type));
    assert.equal(item.type, type);
    for (const k of ['text', 'textRuns', 'x', 'y', 'width', 'height', 'id', 'page', 'rotation']) {
      assert.equal(k in item.props, false, k);
    }
    for (const [k, v] of Object.entries({
      fontFamily: 'Georgia', fontSize: 14, textColor: '#aa0000', fontBold: true, fontItalic: true,
      fontUnderline: true, fontStrikethrough: true, textAlign: 'center', textPadding: 6,
      strokeColor: '#cc0000', fillColor: '#ffffcc', lineWidth: 2, borderStyle: 'dashed', opacity: 0.8,
    })) assert.equal(item.props[k], v, k);
  });

  test(`${type}: tekenen met het item geeft de opmaak en laat de eigen standaard met rust`, () => {
    verseVoorkeuren(); openen();
    const eigen = JSON.parse(JSON.stringify(state.preferences));
    const item = ts.captureItem(TEKSTVAK(type));
    assert.equal(sessie.armToolSetItem(item, state.preferences), true);
    const nieuw = createAnnotationFromTool(type, 20, 20, 220, 120);
    assert.equal(sessie.applyToolSetToNewAnnotation(nieuw, type, state.documents[0]), true);
    for (const [k, v] of Object.entries({
      fontFamily: 'Georgia', fontSize: 14, textColor: '#aa0000', fontBold: true, fontItalic: true,
      fontUnderline: true, fontStrikethrough: true, textAlign: 'center', textVAlign: 'middle', textPadding: 6,
      strokeColor: '#cc0000', fillColor: '#ffffcc', lineWidth: 2, borderStyle: 'dashed', opacity: 0.8,
    })) assert.equal(nieuw[k], v, k);
    assert.equal(nieuw.text, '', 'de tekst is geen deel van het item');
    assert.equal(nieuw.rotation, undefined);
    sessie.endToolSetSession();
    const verschil = Object.keys({ ...eigen, ...state.preferences }).filter((k) => JSON.stringify(eigen[k]) !== JSON.stringify(state.preferences[k]));
    assert.deepEqual(verschil, [], 'de normale standaardstijl is terug');
    // En het volgende tekstvak zonder item heeft weer de gewone opmaak.
    assert.notEqual(createAnnotationFromTool(type, 20, 20, 220, 120).fontFamily, 'Georgia');
  });
}

test('notitie: kleur, pictogram, dekking en maat uit het item', () => {
  verseVoorkeuren(); openen();
  const item = ts.captureItem({ type: 'comment', color: '#12ab34', fillColor: '#12ab34', icon: 'note', opacity: 0.5, width: 24, height: 24, text: 'x' });
  assert.equal(item.props.icon, 'note');
  assert.equal('text' in item.props, false);
  sessie.armToolSetItem(item, state.preferences);
  const opmaak = notitieOpmaakUitVoorkeur(state.preferences);
  assert.equal(opmaak.color, '#12ab34');
  assert.equal(opmaak.icon, 'note');
  assert.equal(opmaak.opacity, 0.5);
  const nieuw = { type: 'comment', ...opmaak };
  assert.equal(sessie.applyToolSetToNewAnnotation(nieuw, 'comment', state.documents[0]), true);
  sessie.endToolSetSession();
  assert.equal(notitieOpmaakUitVoorkeur(state.preferences).icon, 'comment');
});

test('vrije hand, boog, gebogen pijl en wolklijn: de stijl van het item komt op de nieuwe annotatie', () => {
  verseVoorkeuren(); openen();
  for (const type of ['draw', 'arc', 'splineArrow', 'cloudPolyline']) {
    const item = ts.captureItem({ type, strokeColor: '#0044cc', color: '#0044cc', lineWidth: 4, opacity: 0.5, id: 'q', points: [{ x: 1, y: 2 }] });
    assert.deepEqual(Object.keys(item.props).sort(), ['color', 'lineWidth', 'opacity', 'strokeColor']);
    sessie.armToolSetItem(item, state.preferences);
    let nieuw = { type, strokeColor: '#000000', color: '#000000', lineWidth: 1, opacity: 1 };
    if (type === 'draw') {
      // De vrije hand leest zijn voorkeuren in de maker.
      state.currentPath = [{ x: 1, y: 1 }, { x: 30, y: 20 }];
      nieuw = createAnnotationFromTool('draw', 0, 0, 30, 20);
    }
    assert.equal(sessie.applyToolSetToNewAnnotation(nieuw, type, state.documents[0]), true, type);
    assert.equal(nieuw.strokeColor, '#0044cc', type);
    assert.equal(nieuw.lineWidth, 4, type);
    assert.equal(nieuw.opacity, 0.5, type);
    sessie.endToolSetSession();
  }
});

test('uitwisselen: de nieuwe soorten blijven bewaard; een oudere lezer slaat ze over', () => {
  const items = NIEUW.map((type) => ts.captureItem(TEKSTVAK(type), { name: type }));
  const bestand = ts.serializeToolSet({ id: 's1', name: 'Opmerkingen', items });
  const terug = ts.parseToolSetFile(bestand);
  assert.equal(terug.ok, true);
  assert.equal(terug.skipped, 0);
  assert.deepEqual(terug.set.items.map((i) => i.type), NIEUW);
  assert.equal(terug.set.items[0].props.fontFamily, 'Georgia');
  // Een lezer die de soort niet kent (een oudere versie) telt het item als overgeslagen.
  const json = JSON.parse(bestand);
  json.toolSet.items.push({ id: 'z', name: 'stempel', type: 'stamp', props: {}, layer: null, createdAt: '2026-01-01T00:00:00.000Z' });
  const met = ts.parseToolSetFile(JSON.stringify(json));
  assert.equal(met.ok, true);
  assert.equal(met.skipped, 1);
  assert.equal(met.set.items.length, NIEUW.length);
  // Een bestand met meer werkkisten.
  const meer = ts.parseToolSetsFile(ts.serializeToolSets([{ id: 's1', name: 'A', items }, { id: 's2', name: 'B', items: items.slice(0, 2) }]));
  assert.equal(meer.ok, true);
  assert.equal(meer.sets.length, 2);
});
