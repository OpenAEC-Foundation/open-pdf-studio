// Regressie: een polylijn met één segment (2 punten) hoort selecteerbaar te
// zijn met een selectievenster. Vóór de fix gaf getAnnotationBounds null,
// waardoor select-tool.js de annotatie oversloeg.
import assert from 'node:assert/strict';
import test from 'node:test';
import { register } from 'node:module';

register('../app-test-hooks.mjs', import.meta.url);
const { installeerBrowserStubs } = await import('../app-test-hooks.mjs');
installeerBrowserStubs();

const { state, getAnnotationBounds } = await import('../state.ts');
const { selectTool } = await import('../../tools/tools/select-tool.js');

function openen(annotations) {
  state.documents = [{
    id: `doc-${Math.random().toString(36).slice(2, 8)}`, filePath: null, pdfDoc: { numPages: 1 },
    currentPage: 1, scale: 1, viewMode: 'single', annotations,
    selectedAnnotation: null, selectedAnnotations: [],
    undoStack: [], redoStack: [], savedUndoStackLength: 0, modified: false,
    textEdits: [], watermarks: [], bookmarks: [], pageRotations: {}, measureScale: null,
  }];
  state.activeDocumentIndex = 0;
  return state.documents[0];
}

test('een polylijn met één segment heeft selectiegrenzen', () => {
  const b = getAnnotationBounds({
    type: 'polyline', page: 1,
    points: [{ x: 10, y: 20 }, { x: 110, y: 120 }],
  });
  assert.deepEqual(b, { x: 10, y: 20, width: 100, height: 100 });
});

test('een polylijn met meerdere knopen houdt dezelfde grenzen', () => {
  const b = getAnnotationBounds({
    type: 'polyline', page: 1,
    points: [{ x: 5, y: 90 }, { x: 220, y: 12 }, { x: 130, y: 300 }],
  });
  assert.deepEqual(b, { x: 5, y: 12, width: 215, height: 288 });
});

test('een selectievenster selecteert een polylijn met één segment', () => {
  const lijn = {
    id: 'lijn', type: 'polyline', page: 1,
    points: [{ x: 40, y: 60 }, { x: 160, y: 80 }],
    color: '#000000', strokeColor: '#000000', lineWidth: 2,
  };
  const ver = {
    id: 'ver', type: 'polyline', page: 1,
    points: [{ x: 400, y: 400 }, { x: 500, y: 500 }],
    color: '#000000', strokeColor: '#000000', lineWidth: 2,
  };
  const doc = openen([lijn, ver]);
  let getoond = 0;
  const ctx = {
    state, scale: 1, pageNum: 1, x: 200, y: 200,
    getAnnotationBounds,
    showProperties: () => { getoond++; },
    showMultiSelectionProperties: () => { getoond++; },
    hideProperties: () => {},
    redraw: () => {},
  };
  Object.assign(state, {
    isRubberBanding: true,
    rubberBandStartX: 20, rubberBandStartY: 30,
    rubberBandMode: null, rubberBandModifier: 'replace',
  });
  selectTool.onPointerUp(ctx, {});
  assert.deepEqual(doc.selectedAnnotations.map(a => a.id), ['lijn']);
  assert.ok(getoond > 0);
});
