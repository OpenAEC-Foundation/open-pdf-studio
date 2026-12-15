// "Als standaardstijl instellen" (issue 1469, tweede klacht): "I set a line
// style as default, but the next comment gets another colour and size."
//
// Tabelgestuurd: per soort een annotatie met ELKE stijleigenschap op een
// waarde die afwijkt van de gewone, die als standaard markeren, en dan
// controleren dat de volgende annotatie van die soort dezelfde waarden heeft.
// De echte preferences.js en de echte annotatiemakers draaien hier.

import assert from 'node:assert/strict';
import test from 'node:test';
import { register } from 'node:module';

register('./app-test-hooks.mjs', import.meta.url);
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
const { setAsDefaultStyle } = await import('./preferences.js');
const { createAnnotationFromTool } = await import('../tools/annotation-creators.js');
const { notitieOpmaakUitVoorkeur } = await import('./style-prefs.js');
const { migreerGeladenVoorkeuren } = await import('./voorkeuren-migratie.js');

function openen() {
  state.documents = [{
    id: `doc-${Math.random().toString(36).slice(2, 8)}`, filePath: null, pdfDoc: { numPages: 1 },
    currentPage: 1, scale: 1, viewMode: 'single', annotations: [],
    selectedAnnotation: null, selectedAnnotations: [], undoStack: [], redoStack: [],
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

const TEKST = {
  fontSize: 17, fontFamily: 'Georgia', textColor: '#778899',
  fontBold: true, fontItalic: true, fontUnderline: true, fontStrikethrough: true,
  textAlign: 'center', textVAlign: 'middle', lineSpacing: 1.5,
};
const VAK = {
  strokeColor: '#112233', color: '#112233', fillColor: '#445566',
  lineWidth: 3, borderStyle: 'dashed', opacity: 0.6, blendMode: 'multiply',
};

// tool, de bron-annotatie met elke eigenschap gezet, en hoe de nieuwe wordt gemaakt.
const TABEL = [
  { naam: 'tekstvak', tool: 'textbox', bron: { type: 'textbox', ...VAK, ...TEKST } },
  { naam: 'callout', tool: 'callout', bron: { type: 'callout', ...VAK, ...TEKST } },
  { naam: 'markering', tool: 'highlight', bron: { type: 'highlight', color: '#12ab34', fillColor: '#12ab34', opacity: 0.4, blendMode: 'normal' } },
  { naam: 'lijn', tool: 'line', bron: { type: 'line', strokeColor: '#112233', color: '#112233', lineWidth: 5, borderStyle: 'dotted', opacity: 0.7, blendMode: 'multiply' } },
  { naam: 'rechthoek', tool: 'box', bron: { type: 'box', ...VAK } },
];

function verwacht(bron, nieuw, naam) {
  for (const [k, v] of Object.entries(bron)) {
    if (k === 'type' || k === 'fillColor' && bron.type === 'highlight') continue;
    if (k === 'color' && (bron.strokeColor !== undefined)) continue; // randkleur: strokeColor
    assert.deepEqual(nieuw[k], v, `${naam}: ${k}`);
  }
}

for (const rij of TABEL) {
  test(`${rij.naam}: de volgende krijgt elke eigenschap van de standaardstijl`, () => {
    verseVoorkeuren(); openen();
    setAsDefaultStyle(JSON.parse(JSON.stringify(rij.bron)));
    const nieuw = createAnnotationFromTool(rij.tool, 20, 20, 220, 120);
    verwacht(rij.bron, nieuw, rij.naam);
  });
}


test('notitie (comment): de volgende krijgt kleur, pictogram, dekking en maat', () => {
  verseVoorkeuren(); openen();
  const gewoon = notitieOpmaakUitVoorkeur(state.preferences);
  assert.equal(gewoon.width, 24);
  assert.equal(gewoon.opacity, undefined, 'zonder voorkeur de gewone dekking');
  // color staat achter fillColor (het paneel zette alleen color): getekend wint.
  const bron = { type: 'comment', color: '#abcdef', fillColor: '#12ab34', icon: 'note', opacity: 0.5, width: 36, height: 36 };
  setAsDefaultStyle(bron);
  const nieuw = notitieOpmaakUitVoorkeur(state.preferences);
  assert.equal(nieuw.color, '#12ab34');
  assert.equal(nieuw.fillColor, '#12ab34');
  assert.equal(nieuw.icon, 'note');
  assert.equal(nieuw.opacity, 0.5);
  assert.equal(nieuw.width, 36);
  assert.equal(nieuw.height, 36);
});

test('de dekking van de markering werkt en is 30 procent zolang niemand iets kiest', () => {
  verseVoorkeuren(); openen();
  assert.equal(createAnnotationFromTool('highlight', 20, 20, 220, 60).opacity, 0.3);
  // Oude opgeslagen voorkeuren: de onaangeroerde 50 wordt eenmalig 30.
  assert.equal(migreerGeladenVoorkeuren({ highlightOpacity: 50 }).highlightOpacity, 30);
  assert.equal(migreerGeladenVoorkeuren({ highlightOpacity: 70 }).highlightOpacity, 70);
  // Daarna blijft een zelf gekozen 50 staan.
  assert.equal(migreerGeladenVoorkeuren({ highlightOpacity: 50, highlightOpacityLive: true }).highlightOpacity, 50);
});
