// Een benoemde stijl bewaart dezelfde eigenschappen als Stijl kopieren
// (issue 1469): ook tekstopmaak, mengmodus en de overige uiterlijke
// eigenschappen, niet alleen de lijnstijl. Een oudere stijl (alleen
// lijneigenschappen) blijft werken en laat de rest van het doel met rust.

import assert from 'node:assert/strict';
import test from 'node:test';
import { register } from 'node:module';

register('../../core/app-test-hooks.mjs', import.meta.url);
const { installeerBrowserStubs } = await import('../../core/app-test-hooks.mjs');
installeerBrowserStubs();
globalThis.window.matchMedia ??= () => ({ matches: false, addEventListener() {}, removeEventListener() {} });

const { state } = await import('../../core/state.ts');
const store = await import('./stylePresetsStore.js');
const { KLEMBORD_STIJLSLEUTELS } = await import('../../annotations/stijl-klembord.js');
const { saveStylePresetsToCatalog, readStylePresetsFromCatalog } = await import('../../pdf/saver/style-presets.js');
const { PDFDocument } = await import('pdf-lib');

function openen(annotaties) {
  const doc = {
    id: 'doc-1', filePath: null, pdfDoc: { numPages: 1 },
    currentPage: 1, scale: 1, viewMode: 'single', annotations: annotaties,
    selectedAnnotation: null, selectedAnnotations: [], undoStack: [], redoStack: [],
    savedUndoStackLength: 0, modified: false, textEdits: [], watermarks: [], bookmarks: [],
    pageRotations: {}, measureScale: null, stylePresets: [],
  };
  state.documents = [doc];
  state.activeDocumentIndex = 0;
  // De staat bewaart bij toewijzen een kopie: werk met het object uit de staat.
  return state.documents[0];
}

const BRON = () => ({
  id: 'a', type: 'textbox', page: 1, x: 10, y: 10, width: 120, height: 40, text: 'bron',
  strokeColor: '#112233', color: '#112233', fillColor: '#445566', lineWidth: 3, borderStyle: 'dashed',
  opacity: 0.6, fontFamily: 'Georgia', fontSize: 17, textColor: '#778899',
  fontBold: true, fontItalic: true, fontUnderline: true, fontStrikethrough: false,
  textAlign: 'center', textVAlign: 'middle', lineSpacing: 1.5, blendMode: 'multiply',
});
const DOEL = () => ({
  id: 'b', type: 'textbox', page: 1, x: 200, y: 200, width: 80, height: 20, text: 'doel',
  strokeColor: '#000000', color: '#000000', fillColor: '#ffffff', lineWidth: 1, borderStyle: 'solid',
  opacity: 1, fontFamily: 'Arial', fontSize: 8, textColor: '#000000',
});

test('een benoemde stijl van een tekstvak bewaart de tekstopmaak en zet hem op een ander tekstvak', () => {
  const doc = openen([BRON(), DOEL()]);
  const [bron, doel] = doc.annotations;
  doc.selectedAnnotations = [bron]; doc.selectedAnnotation = bron;
  const preset = store.createStylePreset('Opmerking');
  for (const sleutel of ['fontFamily', 'fontSize', 'textColor', 'fontBold', 'fontItalic', 'textAlign', 'textVAlign', 'lineSpacing', 'blendMode', 'lineWidth']) {
    assert.ok(sleutel in preset.props, `${sleutel} in de stijl`);
  }
  // Alleen uiterlijk: geen tekstinhoud, plaats of maat.
  for (const k of Object.keys(preset.props)) assert.ok(KLEMBORD_STIJLSLEUTELS.includes(k), k);

  doc.selectedAnnotations = [doel]; doc.selectedAnnotation = doel;
  store.applyStylePresetById(preset.id);
  assert.equal(doel.fontFamily, 'Georgia');
  assert.equal(doel.fontSize, 17);
  assert.equal(doel.textColor, '#778899');
  assert.equal(doel.fontBold, true);
  assert.equal(doel.fontUnderline, true);
  assert.equal(doel.fontStrikethrough, false);
  assert.equal(doel.textAlign, 'center');
  assert.equal(doel.textVAlign, 'middle');
  assert.equal(doel.lineSpacing, 1.5);
  assert.equal(doel.blendMode, 'multiply');
  assert.equal(doel.lineWidth, 3);
  assert.equal(doel.borderStyle, 'dashed');
  assert.equal(doel.text, 'doel');
  assert.equal(doel.x, 200);
  assert.equal(doel.width, 80);
});

test('dezelfde regel per soort als Stijl plakken: tekst op een rechthoek wordt niet gezet', () => {
  const rechthoek0 = { id: 'r', type: 'box', page: 1, x: 0, y: 0, width: 50, height: 50, strokeColor: '#000000', color: '#000000', fillColor: null, lineWidth: 1, opacity: 1 };
  const doc = openen([BRON(), rechthoek0]);
  const [bron, rechthoek] = doc.annotations;
  doc.selectedAnnotations = [bron]; doc.selectedAnnotation = bron;
  const preset = store.createStylePreset('Tekst');
  doc.selectedAnnotations = [rechthoek]; doc.selectedAnnotation = rechthoek;
  store.applyStylePresetById(preset.id);
  assert.equal(rechthoek.lineWidth, 3);
  assert.equal('fontSize' in rechthoek, false);
  assert.equal('fontFamily' in rechthoek, false);
});

test('een stijl van een oudere versie (alleen lijneigenschappen) laat de tekst van het doel staan', () => {
  const doc = openen([DOEL()]);
  const doel = doc.annotations[0];
  doc.selectedAnnotations = [doel]; doc.selectedAnnotation = doel;
  store.applyStyleToSelection({ strokeColor: '#ff0000', lineWidth: 4, opacity: 50 });
  assert.equal(doel.lineWidth, 4);
  assert.equal(doel.fontFamily, 'Arial');
  assert.equal(doel.fontSize, 8);
  assert.equal(doel.textColor, '#000000');
});

test('de stijlen in het document: nieuwe eigenschappen blijven bewaard en een oude lezer krijgt gewoon het object', async () => {
  const doc = openen([BRON()]);
  const bron = doc.annotations[0];
  doc.selectedAnnotations = [bron]; doc.selectedAnnotation = bron;
  store.createStylePreset('Opmerking');
  const pdf = await PDFDocument.create();
  saveStylePresetsToCatalog(pdf, doc.stylePresets);
  const terug = readStylePresetsFromCatalog(pdf);
  assert.equal(terug.length, 1);
  assert.equal(terug[0].props.fontSize, 17);
  assert.equal(terug[0].props.textColor, '#778899');
  // De lezer filtert geen sleutels: een oudere versie leest dezelfde structuur
  // (id, name, props) en past alleen de sleutels toe die ze kent.
  assert.deepEqual(Object.keys(terug[0]).sort(), ['id', 'name', 'props']);
});
