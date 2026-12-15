// Een dubbelklik rondt Meetvlak en Omtrek af, zoals Polylijn en Veelhoek (#1375).
//
// De dispatcher geeft de dubbelklik door als een pointerdown met detail 2,
// nadat twee gewone klikken al twee hoekpunten (het laatste dubbel) hebben
// gezet. De afronding laat dat dubbele punt vallen en geeft hetzelfde
// resultaat als Enter / rechtsklik.
import { zonderDubbelEindpunt } from './dubbelklik-afronden.js';
import assert from 'node:assert/strict';
import test from 'node:test';
import { register } from 'node:module';

register('../../core/app-test-hooks.mjs', import.meta.url);
register('../../pdf/saver-test-hooks.mjs', import.meta.url);
// Na het afronden schakelt de tool via een dynamische import van manager.js
// terug naar de selectietool; die module (met de hele gereedschapsset) laadt
// onder node niet af en houdt het proces open. Hier is hij een lege stub.
register(`data:text/javascript,${encodeURIComponent(`
export async function load(url, context, nextLoad) {
  if (url.startsWith('file:') && url.endsWith('/js/tools/manager.js')) {
    return { format: 'module', shortCircuit: true, source: 'export function maybeRevertToSelect() {}' };
  }
  return nextLoad(url, context);
}`)}`);
const { installeerBrowserStubs } = await import('../../core/app-test-hooks.mjs');
installeerBrowserStubs();

const { state } = await import('../../core/state.ts');
const snapEngine = await import('../snap-engine.js');
const { snapAngle } = await import('../../utils/helpers.js');
const meas = await import('../../annotations/measurement.js');
const { measureAreaTool, measurePerimeterTool } = await import('./measurement-tool.js');

// Een canvas-context die alles slikt.
function stilCanvas() {
  const opgeslagen = {};
  return new Proxy(opgeslagen, {
    get: (doel, sleutel) => (sleutel in doel ? doel[sleutel] : () => {}),
    set: (doel, sleutel, waarde) => { doel[sleutel] = waarde; return true; },
  });
}

function openen() {
  state.documents = [{
    id: `doc-${Math.random().toString(36).slice(2, 8)}`, filePath: null, pdfDoc: { numPages: 1 },
    currentPage: 1, scale: 1, viewMode: 'single', annotations: [],
    selectedAnnotation: null, selectedAnnotations: [],
    undoStack: [], redoStack: [], savedUndoStackLength: 0, modified: false,
    textEdits: [], watermarks: [], bookmarks: [], pageRotations: {}, measureScale: null,
  }];
  state.activeDocumentIndex = 0;
  state.measurePoints = null;
  state.measurePhase = 'outer';
  state.measureOuterPoints = null;
  state.measureHoles = [];
  return state.documents[0];
}

function voorkeuren(extra) {
  Object.assign(state.preferences, {
    enableObjectSnap: false, enableGridSnap: false,
    polarTrackingEnabled: false, polarIncrement: 45, polarTolerance: 3,
    enableAngleSnap: true, angleSnapDegrees: 45,
  }, extra);
}

function ctxBij(x, y) {
  const doc = state.documents[state.activeDocumentIndex];
  return {
    x, y, state, pageNum: 1, scale: 1, canvasCtx: stilCanvas(),
    snap: (px, py, uitsluiten, punten) => snapEngine.performSnap(px, py, doc.annotations, 1, 1, uitsluiten, punten),
    snapAngle,
    setPolarAnchor: snapEngine.setPolarAnchor,
    clearPolarAnchor: snapEngine.clearPolarAnchor,
    snapDistanceTo10: (x1, y1, x2, y2) => ({ x: x2, y: y2 }),
    redraw() {}, drawSnapIndicator() {}, drawMeasureAreaShape() {}, drawMeasurePerimeterShape() {},
    drawCentroidLabel() {},
    calculateArea: meas.calculateArea, calculatePerimeter: meas.calculatePerimeter,
    formatMeasurement: meas.formatMeasurement,
    createMeasureAreaAnnotation: (points, holes) => ({ id: 'nieuw', type: 'measureArea', page: 1, points, holes }),
    createMeasurePerimeterAnnotation: (points) => ({ id: 'omtrek', type: 'measurePerimeter', page: 1, points }),
    recordAdd() {},
  };
}

const gebeurtenis = (extra = {}) => ({ button: 0, shiftKey: false, ctrlKey: false, altKey: false, detail: 1, preventDefault() {}, ...extra });

function klik(tool, x, y, extra) {
  tool.onPointerDown(ctxBij(x, y), gebeurtenis(extra));
}
const dubbel = (tool, x, y) => klik(tool, x, y, { detail: 2 });

function vlakTekenen(tool) {
  openen();
  voorkeuren({});
  klik(tool, 0, 0); klik(tool, 100, 0); klik(tool, 100, 100); klik(tool, 0, 100);
  klik(tool, 0, 100); // de tweede klik van de dubbelklik
}

test('dubbelklik op het vierde punt geeft een gesloten vlak met precies vier hoekpunten', () => {
  vlakTekenen(measureAreaTool);
  const doc = state.documents[0];
  dubbel(measureAreaTool, 0, 100);
  assert.equal(doc.annotations.length, 1);
  assert.equal(doc.annotations[0].type, 'measureArea');
  assert.equal(doc.annotations[0].points.length, 4);
  assert.equal(state.measurePoints, null, 'toestand opgeruimd');
});

test('dubbelklik rondt de omtrek af zonder dubbel eindpunt', () => {
  openen();
  voorkeuren({});
  klik(measurePerimeterTool, 0, 0); klik(measurePerimeterTool, 100, 0); klik(measurePerimeterTool, 100, 100);
  klik(measurePerimeterTool, 100, 100);
  dubbel(measurePerimeterTool, 100, 100);
  const doc = state.documents[0];
  assert.equal(doc.annotations.length, 1);
  assert.equal(doc.annotations[0].points.length, 3);
});

test('te weinig punten: net als rechtsklik geen annotatie', () => {
  openen();
  voorkeuren({});
  klik(measureAreaTool, 0, 0); klik(measureAreaTool, 100, 0); klik(measureAreaTool, 100, 0);
  dubbel(measureAreaTool, 100, 0);
  assert.equal(state.documents[0].annotations.length, 0);
});

test('gatenfase: dubbelklik sluit het gat, daarna rondt een dubbelklik zonder gat af', () => {
  vlakTekenen(measureAreaTool);
  const doc = state.documents[0];
  // Buitencontour met rechtsklik sluiten (blijft in de gatenfase).
  measureAreaTool.onPointerDown(ctxBij(0, 0), gebeurtenis({ button: 2 }));
  assert.equal(state.measurePhase, 'holes');
  klik(measureAreaTool, 20, 20); klik(measureAreaTool, 40, 20); klik(measureAreaTool, 40, 40);
  klik(measureAreaTool, 40, 40);
  dubbel(measureAreaTool, 40, 40);
  assert.equal(doc.annotations.length, 0, 'nog niet vastgelegd');
  assert.equal(state.measureHoles.length, 1);
  assert.equal(state.measureHoles[0].length, 3);
  // Zonder gat in uitvoering: dubbelklik legt het vlak met gat vast.
  klik(measureAreaTool, 70, 70); klik(measureAreaTool, 70, 70);
  dubbel(measureAreaTool, 70, 70);
  assert.equal(doc.annotations.length, 1);
  assert.equal(doc.annotations[0].holes.length, 1);
});

test('zonderDubbelEindpunt laat alleen een punt op dezelfde plek vallen', () => {
  assert.deepEqual(zonderDubbelEindpunt([{ x: 0, y: 0 }, { x: 10, y: 10 }, { x: 11, y: 10 }]), [{ x: 0, y: 0 }, { x: 10, y: 10 }]);
  assert.equal(zonderDubbelEindpunt([{ x: 0, y: 0 }, { x: 10, y: 10 }, { x: 40, y: 10 }]).length, 3);
  assert.equal(zonderDubbelEindpunt([{ x: 0, y: 0 }, { x: 0.4, y: 0 }], 10).length, 1, 'tolerantie volgt de zoom');
  assert.equal(zonderDubbelEindpunt([{ x: 0, y: 0 }, { x: 4, y: 0 }], 10).length, 2, 'ver genoeg bij sterke zoom: eigen punt');
  assert.deepEqual(zonderDubbelEindpunt(null), []);
  const inv = [{ x: 1, y: 1 }, { x: 1, y: 1 }];
  zonderDubbelEindpunt(inv);
  assert.equal(inv.length, 2, 'invoer onaangetast');
});
