// Size of new markups from the sheet (#1652): what counts as a printed
// dimension, which height wins, the paper size as fallback, and the way
// through the drawing tools with the option on and off.
import assert from 'node:assert/strict';
import test from 'node:test';
import { register } from 'node:module';
import { maatSoort, gedrukteMaathoogte, hoogteVoorPapier, bladmaatPercentage, pasBladmaatToe } from './bladmaat.js';

register('../core/app-test-hooks.mjs', import.meta.url);
register('../pdf/saver-test-hooks.mjs', import.meta.url);
const { installeerBrowserStubs } = await import('../core/app-test-hooks.mjs');
installeerBrowserStubs();
const { state } = await import('../core/state.ts');
const { DEFAULT_PREFERENCES } = await import('../core/constants.ts');
const { bereidBladmaatVoor, bladTeksthoogte, metBladmaat } = await import('./bladmaat-app.js');
const { createAnnotationFromTool, createMeasureAreaAnnotation } = await import('../tools/annotation-creators.js');

const keer = (n, text, height) => Array.from({ length: n }, () => ({ text, height }));

test('dimension notation: feet and inches, plain millimetres, and what is neither', () => {
  for (const t of ['34"', '7 9/16"', '2\'-10 1/16"', "12'", '2\u2032-10\u2033', "2' - 0\"", '3/4"', '1.5"']) assert.equal(maatSoort(t), 'inch', t);
  for (const t of ['90', '1200', '12 500', '1.250']) assert.equal(maatSoort(t), 'mm', t);
  for (const t of ['', '3', 'A3', '1:100', '01-02-2026', '2.5', 'see 34"', '0612345678', null, undefined]) assert.equal(maatSoort(t), null, String(t));
});

test('the smallest height that occurs more than once wins, not the most common one', () => {
  const blad = [...keer(12, '34"', 9.1), ...keer(3, '2\'-10 1/16"', 6.4), ...keer(1, '4"', 4), ...keer(5, '7"', 48)];
  assert.equal(gedrukteMaathoogte(blad), 6.5);
  assert.equal(gedrukteMaathoogte(keer(1, '34"', 6.5)), null, 'one text is no evidence');
  assert.equal(gedrukteMaathoogte([]), null);
});

test('metric sheets: plain numbers need more evidence and give way to feet and inches', () => {
  assert.equal(gedrukteMaathoogte([...keer(40, '1200', 7), ...keer(3, '2026', 4)]), 7, 'a few small numbers of the title block do not count');
  assert.equal(gedrukteMaathoogte(keer(2, '1200', 7)), null);
  assert.equal(gedrukteMaathoogte([...keer(20, '1200', 5), ...keer(2, '34"', 8)]), 8);
});

test('without printed dimensions the long side of the paper decides', () => {
  assert.equal(hoogteVoorPapier(17 * 72), 6.5);
  assert.equal(hoogteVoorPapier(36 * 72), 9);
  assert.equal(hoogteVoorPapier(48 * 72), 9);
  assert.equal(hoogteVoorPapier(842), 6.5);
  assert.equal(hoogteVoorPapier(26.5 * 72), 8);
  assert.equal(hoogteVoorPapier(NaN), 6.5);
});

test('the overall size stays between 75 and 200 percent', () => {
  assert.deepEqual([50, 75, 120, 500, 'x', 0].map(bladmaatPercentage), [75, 75, 120, 200, 100, 100]);
});

test('a dimension takes the height, text and arrows keep their size on the reference sheet', () => {
  const maat = pasBladmaatToe({ type: 'measureDistance', headSize: 12, fontSize: undefined, lineWidth: 2 }, 6.5);
  assert.deepEqual([maat.fontSize, maat.headSize, maat.lineWidth], [6.5, 6.5, 1.18]);
  const pijl = pasBladmaatToe({ type: 'arrow', headSize: 10, lineWidth: 2 }, 6.5, { pijlKop: 10 });
  const ballon = pasBladmaatToe({ type: 'callout', headSize: 7, fontSize: 14, lineWidth: 1 }, 6.5, { pijlKop: 10 });
  assert.equal(pijl.headSize, 10);
  assert.equal(ballon.headSize, pijl.headSize, 'arrows and callouts have the same arrowhead');
  assert.equal(ballon.fontSize, 14);
  const vak = { type: 'box', lineWidth: 2 };
  assert.equal(pasBladmaatToe(vak, 6.5), vak);
});

/** A document with a sheet with and one without dimensions. */
function document_() {
  const blad = (view, items) => ({ view, getTextContent: async () => ({ items }) });
  const paginas = [
    blad([0, 0, 17 * 72, 11 * 72], keer(4, '34"', 6.5).map((i) => ({ str: i.text, height: i.height }))),
    blad([0, 0, 36 * 72, 24 * 72], []),
  ];
  const doc = {
    id: `blad-${Math.random()}`, filePath: null, currentPage: 1, scale: 1, viewMode: 'single', annotations: [],
    selectedAnnotation: null, selectedAnnotations: [], undoStack: [], redoStack: [], pageRotations: {},
    measureScale: null, pdfDoc: { numPages: 2, getPage: async (n) => paginas[n - 1] },
  };
  state.documents = [doc];
  state.activeDocumentIndex = 0;
  return state.documents[0];
}

async function metVoorkeur(velden, fn) {
  const oud = {};
  for (const k of Object.keys(velden)) { oud[k] = state.preferences[k]; state.preferences[k] = velden[k]; }
  try { await fn(); } finally { Object.assign(state.preferences, oud); }
}

test('off by default, and then nothing changes', async () => {
  assert.equal(DEFAULT_PREFERENCES.matchSheetSize, false);
  const doc = document_();
  assert.equal(bereidBladmaatVoor(doc, 1), undefined);
  const props = { type: 'arrow', headSize: 10, lineWidth: 2 };
  assert.equal(metBladmaat(props), props);
  assert.equal(createAnnotationFromTool('arrow', 10, 10, 200, 10).headSize, state.preferences.arrowHeadSize || 8);
});

test('every page its own size, also through the drawing tools', () => metVoorkeur({ matchSheetSize: true, matchSheetSizePercent: 100, dynamicMarkupScaling: true }, async () => {
  const doc = document_();
  await Promise.all([bereidBladmaatVoor(doc, 1).klaar, bereidBladmaatVoor(doc, 2).klaar]);
  assert.equal(bladTeksthoogte(doc, 1), 6.5);
  assert.equal(bladTeksthoogte(doc, 2), 9);
  const pijl = createAnnotationFromTool('arrow', 10, 10, 200, 10);
  const ballon = createAnnotationFromTool('callout', 10, 10, 300, 200);
  assert.equal(pijl.headSize, ballon.headSize);
  assert.equal(pijl.headSize, state.preferences.arrowHeadSize || 8);
  doc.currentPage = 2;
  assert.ok(createAnnotationFromTool('arrow', 10, 10, 200, 10).headSize > pijl.headSize);
  const vlak = createMeasureAreaAnnotation([{ x: 0, y: 0 }, { x: 50, y: 0 }, { x: 50, y: 50 }]);
  assert.ok(vlak.lineWidth < state.preferences.measureAreaLineWidth);
  state.preferences.matchSheetSizePercent = 200;
  assert.equal(bladTeksthoogte(doc, 1), 13);
}));

test('while the page is still being read the paper size decides', () => metVoorkeur({ matchSheetSize: true, matchSheetSizePercent: 100 }, async () => {
  const doc = document_();
  doc.pageDims = { 1: { widthPt: 48 * 72, heightPt: 36 * 72 } };
  assert.equal(bladTeksthoogte(doc, 1), 9);
  await bereidBladmaatVoor(doc, 1).klaar;
  assert.equal(bladTeksthoogte(doc, 1), 6.5);
}));

test('a page that cannot be read falls back without an error', () => metVoorkeur({ matchSheetSize: true, matchSheetSizePercent: 100 }, async () => {
  const doc = document_();
  doc.pdfDoc = { numPages: 1, getPage: async () => { throw new Error('gone'); } };
  const warn = console.warn; console.warn = () => {};
  try { await bereidBladmaatVoor(doc, 1).klaar; } finally { console.warn = warn; }
  assert.equal(bladTeksthoogte(doc, 1), 6.5);
}));

test('changing the dimension style leaves new sheet-sized text and arrows alone (#1670)', () => {
  for (const maatHoogte of [5, 8, 11]) {
    const stijl = { maatHoogte, pijlKop: 13 };
    for (const type of ['arrow', 'splineArrow', 'textbox', 'callout']) {
      const a = pasBladmaatToe({ type, headSize: 13, lineWidth: 1.3, fontSize: 13 }, 8, stijl);
      assert.deepEqual([a.headSize, a.lineWidth, a.fontSize], [16, 1.6, 16], type);
    }
    const maat = pasBladmaatToe({ type: 'measureDistance', fontSize: maatHoogte }, 8, stijl);
    assert.deepEqual([maat.fontSize, maat.headSize], [8, 8]);
  }
});
