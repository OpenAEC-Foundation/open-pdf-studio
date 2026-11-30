import { createSignal } from 'solid-js';
import { state, getActiveDocument, getAnnotationBounds } from '../core/state.js';
import { recordBulkModify } from '../core/undo-manager.js';
import { cloneAnnotation } from './factory.js';
import { redrawAnnotations, redrawContinuous } from './rendering.js';
import { matchAnnotationSizes } from './size-matching.js';
import { correctionKind } from './corrections/model.js';
import { annotationBounds } from './spatial-index.js';
import { applyMoveRigid, recalcCalloutLeader } from './transforms.js';
import { paginaMaat, weergaveRotatie } from '../pdf/weergave-ruimte.js';
import { paginaUitlijnenInPaginaruimte } from './uitlijnen-pagina.js';
import { heeftTekstkader, maakKadersPassend, pastAutomatisch } from './kader-passend.js';
import { isLayerLocked } from './annotatie-lagen.js';
import { layoutTextboxForExport, isRTLText } from './rendering/shapes.js';

// Uitlijn-referentie (arr-align-to dropdown, issue #313):
//  - 'selection' (default): uitlijnen op de collectieve bounding box
//  - 'last': uitlijnen op de laatst geselecteerde annotatie
//  - 'page': uitlijnen op de pagina (#968); werkt ook met een enkele markering
// De keuze blijft de hele sessie staan (signaal op moduleniveau).
const [alignTarget, setAlignTarget] = createSignal('selection');
export { alignTarget, setAlignTarget };
// Bij 'page': standaard schuift de selectie als groep (onderlinge ligging
// blijft); met deze optie gaat elke markering apart tegen de rand.
const [alignPageEach, setAlignPageEach] = createSignal(false);
export { alignPageEach, setAlignPageEach };

function redraw() {
  if (getActiveDocument()?.viewMode === 'continuous') {
    redrawContinuous();
  } else {
    redrawAnnotations();
  }
}

// Get selected annotations (multi-selection or single). Een
// proefleescorrectie (#508) zit aan haar tekst vast: uitlijnen, verdelen en
// maat gelijkmaken slaan haar over.
function getSelected() {
  const _alDoc = getActiveDocument();
  const _alSel = (_alDoc ? _alDoc.selectedAnnotations : []).filter(a => correctionKind(a) === null);
  if (_alSel.length >= 2) return _alSel;
  return [];
}

// Snapshot annotations before modification (for single undo step)
function snapshotAll(annotations) {
  return annotations.map(a => cloneAnnotation(a));
}

// Move an annotation by delta, handling different position models
function moveAnnotation(ann, dx, dy) {
  if (dx === 0 && dy === 0) return;
  ann.modifiedAt = new Date().toISOString();

  switch (ann.type) {
    case 'line':
    case 'arrow':
    case 'measureDistance':
      ann.startX += dx;
      ann.startY += dy;
      ann.endX += dx;
      ann.endY += dy;
      break;
    case 'draw':
      if (ann.path) ann.path.forEach(p => { p.x += dx; p.y += dy; });
      break;
    case 'polyline':
    case 'measureArea':
    case 'measurePerimeter':
      if (ann.points) ann.points.forEach(p => { p.x += dx; p.y += dy; });
      break;
    case 'callout':
      ann.x += dx;
      ann.y += dy;
      if (ann.arrowX !== undefined) { ann.arrowX += dx; ann.arrowY += dy; }
      if (ann.kneeX !== undefined) { ann.kneeX += dx; ann.kneeY += dy; }
      break;
    default:
      if (ann.x !== undefined) { ann.x += dx; ann.y += dy; }
      break;
  }
}

// Wrapper: snapshot, apply operation, record single undo
function withUndo(selected, applyFn) {
  const originals = snapshotAll(selected);
  applyFn();
  recordBulkModify(selected, originals);
  redraw();
}

// Bounds van de laatst geselecteerde annotatie wanneer de uitlijn-referentie
// op 'last' staat; anders null (= collectieve bounding box gebruiken).
function getRefBounds(selected, bounds) {
  if (alignTarget() !== 'last') return null;
  const ref = selected[selected.length - 1];
  const entry = bounds.find(e => e.ann === ref);
  return entry ? entry.b : null;
}

// --- Uitlijnen op de pagina (#968) ---

// Selectie voor uitlijnen op de pagina: al vanaf een markering. Vergrendelde
// markeringen en proefleescorrecties (#508) blijven staan.
function getSelectedVoorPagina() {
  const doc = getActiveDocument();
  if (!doc) return [];
  let sel = Array.isArray(doc.selectedAnnotations) ? doc.selectedAnnotations : [];
  if (sel.length === 0 && doc.selectedAnnotation) sel = [doc.selectedAnnotation];
  return sel.filter(a => a && !a.locked && correctionKind(a) === null);
}

// Zichtbaar kader in de paginaruimte. Rechthoekige markeringen via
// annotationBounds: die rekent een rotatie en aanhaallijnen mee. Lijnen en
// puntenlijsten via de selectiegeometrie, zonder de klikmarge.
function paginaKader(a) {
  if (a.x != null && a.y != null && a.width > 0 && a.height > 0) {
    return annotationBounds(a) || getAnnotationBounds(a);
  }
  return getAnnotationBounds(a) || annotationBounds(a);
}

function alignToPage(kant) {
  const doc = getActiveDocument();
  const selected = getSelectedVoorPagina();
  if (!doc || selected.length === 0) return;
  withUndo(selected, () => {
    // Per pagina uitlijnen: een markering hoort bij haar eigen pagina.
    const perPagina = new Map();
    for (const a of selected) {
      const page = a.page || doc.currentPage || 1;
      if (!perPagina.has(page)) perPagina.set(page, []);
      perPagina.get(page).push(a);
    }
    const now = new Date().toISOString();
    for (const [page, groep] of perPagina) {
      // Paginaruimte: na /Rotate en paginarotatie, binnen de CropBox, in
      // pagina-eenheden (/UserUnit). De weergaverotatie bepaalt wat links is.
      const maat = paginaMaat(page, doc);
      if (!maat) continue;
      const verschuivingen = paginaUitlijnenInPaginaruimte(
        groep.map(paginaKader), maat, weergaveRotatie(doc), kant, { perStuk: alignPageEach() });
      groep.forEach((a, i) => {
        const { x, y } = verschuivingen[i];
        if (!x && !y) return;
        applyMoveRigid(a, x, y);
        a.modifiedAt = now;
      });
    }
  });
}

// --- Alignment ---

export function alignLeft() {
  if (alignTarget() === 'page') { alignToPage('left'); return; }
  const selected = getSelected();
  if (selected.length < 2) return;
  withUndo(selected, () => {
    const bounds = selected.map(a => ({ ann: a, b: getAnnotationBounds(a) })).filter(e => e.b);
    const refB = getRefBounds(selected, bounds);
    const minX = refB ? refB.x : Math.min(...bounds.map(e => e.b.x));
    for (const { ann, b } of bounds) moveAnnotation(ann, minX - b.x, 0);
  });
}

export function alignCenter() {
  if (alignTarget() === 'page') { alignToPage('center'); return; }
  const selected = getSelected();
  if (selected.length < 2) return;
  withUndo(selected, () => {
    const bounds = selected.map(a => ({ ann: a, b: getAnnotationBounds(a) })).filter(e => e.b);
    const refB = getRefBounds(selected, bounds);
    const allMinX = Math.min(...bounds.map(e => e.b.x));
    const allMaxX = Math.max(...bounds.map(e => e.b.x + e.b.width));
    const centerX = refB ? refB.x + refB.width / 2 : (allMinX + allMaxX) / 2;
    for (const { ann, b } of bounds) {
      moveAnnotation(ann, centerX - (b.x + b.width / 2), 0);
    }
  });
}

export function alignRight() {
  if (alignTarget() === 'page') { alignToPage('right'); return; }
  const selected = getSelected();
  if (selected.length < 2) return;
  withUndo(selected, () => {
    const bounds = selected.map(a => ({ ann: a, b: getAnnotationBounds(a) })).filter(e => e.b);
    const refB = getRefBounds(selected, bounds);
    const maxX = refB ? refB.x + refB.width : Math.max(...bounds.map(e => e.b.x + e.b.width));
    for (const { ann, b } of bounds) moveAnnotation(ann, maxX - (b.x + b.width), 0);
  });
}

export function alignTop() {
  if (alignTarget() === 'page') { alignToPage('top'); return; }
  const selected = getSelected();
  if (selected.length < 2) return;
  withUndo(selected, () => {
    const bounds = selected.map(a => ({ ann: a, b: getAnnotationBounds(a) })).filter(e => e.b);
    const refB = getRefBounds(selected, bounds);
    const minY = refB ? refB.y : Math.min(...bounds.map(e => e.b.y));
    for (const { ann, b } of bounds) moveAnnotation(ann, 0, minY - b.y);
  });
}

export function alignMiddle() {
  if (alignTarget() === 'page') { alignToPage('middle'); return; }
  const selected = getSelected();
  if (selected.length < 2) return;
  withUndo(selected, () => {
    const bounds = selected.map(a => ({ ann: a, b: getAnnotationBounds(a) })).filter(e => e.b);
    const refB = getRefBounds(selected, bounds);
    const allMinY = Math.min(...bounds.map(e => e.b.y));
    const allMaxY = Math.max(...bounds.map(e => e.b.y + e.b.height));
    const centerY = refB ? refB.y + refB.height / 2 : (allMinY + allMaxY) / 2;
    for (const { ann, b } of bounds) {
      moveAnnotation(ann, 0, centerY - (b.y + b.height / 2));
    }
  });
}

export function alignBottom() {
  if (alignTarget() === 'page') { alignToPage('bottom'); return; }
  const selected = getSelected();
  if (selected.length < 2) return;
  withUndo(selected, () => {
    const bounds = selected.map(a => ({ ann: a, b: getAnnotationBounds(a) })).filter(e => e.b);
    const refB = getRefBounds(selected, bounds);
    const maxY = refB ? refB.y + refB.height : Math.max(...bounds.map(e => e.b.y + e.b.height));
    for (const { ann, b } of bounds) moveAnnotation(ann, 0, maxY - (b.y + b.height));
  });
}

// --- Distribution ---

export function distributeSpaceH() {
  const selected = getSelected();
  if (selected.length < 3) return;
  withUndo(selected, () => {
    const items = selected.map(a => ({ ann: a, b: getAnnotationBounds(a) })).filter(e => e.b);
    items.sort((a, b) => a.b.x - b.b.x);
    const totalWidth = items.reduce((s, e) => s + e.b.width, 0);
    const totalSpan = items[items.length - 1].b.x + items[items.length - 1].b.width - items[0].b.x;
    const gap = (totalSpan - totalWidth) / (items.length - 1);
    let x = items[0].b.x;
    for (const { ann, b } of items) {
      moveAnnotation(ann, x - b.x, 0);
      x += b.width + gap;
    }
  });
}

export function distributeSpaceV() {
  const selected = getSelected();
  if (selected.length < 3) return;
  withUndo(selected, () => {
    const items = selected.map(a => ({ ann: a, b: getAnnotationBounds(a) })).filter(e => e.b);
    items.sort((a, b) => a.b.y - b.b.y);
    const totalHeight = items.reduce((s, e) => s + e.b.height, 0);
    const totalSpan = items[items.length - 1].b.y + items[items.length - 1].b.height - items[0].b.y;
    const gap = (totalSpan - totalHeight) / (items.length - 1);
    let y = items[0].b.y;
    for (const { ann, b } of items) {
      moveAnnotation(ann, 0, y - b.y);
      y += b.height + gap;
    }
  });
}

export function distributeLeft() {
  const selected = getSelected();
  if (selected.length < 3) return;
  withUndo(selected, () => {
    const items = selected.map(a => ({ ann: a, b: getAnnotationBounds(a) })).filter(e => e.b);
    items.sort((a, b) => a.b.x - b.b.x);
    const first = items[0].b.x;
    const last = items[items.length - 1].b.x;
    const step = (last - first) / (items.length - 1);
    for (let i = 0; i < items.length; i++) {
      moveAnnotation(items[i].ann, first + step * i - items[i].b.x, 0);
    }
  });
}

export function distributeCenter() {
  const selected = getSelected();
  if (selected.length < 3) return;
  withUndo(selected, () => {
    const items = selected.map(a => ({ ann: a, b: getAnnotationBounds(a) })).filter(e => e.b);
    items.sort((a, b) => (a.b.x + a.b.width / 2) - (b.b.x + b.b.width / 2));
    const firstC = items[0].b.x + items[0].b.width / 2;
    const lastC = items[items.length - 1].b.x + items[items.length - 1].b.width / 2;
    const step = (lastC - firstC) / (items.length - 1);
    for (let i = 0; i < items.length; i++) {
      const cx = items[i].b.x + items[i].b.width / 2;
      moveAnnotation(items[i].ann, firstC + step * i - cx, 0);
    }
  });
}

export function distributeRight() {
  const selected = getSelected();
  if (selected.length < 3) return;
  withUndo(selected, () => {
    const items = selected.map(a => ({ ann: a, b: getAnnotationBounds(a) })).filter(e => e.b);
    items.sort((a, b) => (a.b.x + a.b.width) - (b.b.x + b.b.width));
    const first = items[0].b.x + items[0].b.width;
    const last = items[items.length - 1].b.x + items[items.length - 1].b.width;
    const step = (last - first) / (items.length - 1);
    for (let i = 0; i < items.length; i++) {
      const right = items[i].b.x + items[i].b.width;
      moveAnnotation(items[i].ann, first + step * i - right, 0);
    }
  });
}

export function distributeTop() {
  const selected = getSelected();
  if (selected.length < 3) return;
  withUndo(selected, () => {
    const items = selected.map(a => ({ ann: a, b: getAnnotationBounds(a) })).filter(e => e.b);
    items.sort((a, b) => a.b.y - b.b.y);
    const first = items[0].b.y;
    const last = items[items.length - 1].b.y;
    const step = (last - first) / (items.length - 1);
    for (let i = 0; i < items.length; i++) {
      moveAnnotation(items[i].ann, 0, first + step * i - items[i].b.y);
    }
  });
}

export function distributeMiddle() {
  const selected = getSelected();
  if (selected.length < 3) return;
  withUndo(selected, () => {
    const items = selected.map(a => ({ ann: a, b: getAnnotationBounds(a) })).filter(e => e.b);
    items.sort((a, b) => (a.b.y + a.b.height / 2) - (b.b.y + b.b.height / 2));
    const firstC = items[0].b.y + items[0].b.height / 2;
    const lastC = items[items.length - 1].b.y + items[items.length - 1].b.height / 2;
    const step = (lastC - firstC) / (items.length - 1);
    for (let i = 0; i < items.length; i++) {
      const cy = items[i].b.y + items[i].b.height / 2;
      moveAnnotation(items[i].ann, 0, firstC + step * i - cy);
    }
  });
}

export function distributeBottom() {
  const selected = getSelected();
  if (selected.length < 3) return;
  withUndo(selected, () => {
    const items = selected.map(a => ({ ann: a, b: getAnnotationBounds(a) })).filter(e => e.b);
    items.sort((a, b) => (a.b.y + a.b.height) - (b.b.y + b.b.height));
    const first = items[0].b.y + items[0].b.height;
    const last = items[items.length - 1].b.y + items[items.length - 1].b.height;
    const step = (last - first) / (items.length - 1);
    for (let i = 0; i < items.length; i++) {
      const bottom = items[i].b.y + items[i].b.height;
      moveAnnotation(items[i].ann, 0, first + step * i - bottom);
    }
  });
}

// --- Grootte gelijkmaken (issue #313) ---
// Referentie = de laatst geselecteerde annotatie; die blijft zelf ongewijzigd.

function matchDimensions(opts) {
  const selected = getSelected();
  if (selected.length < 2) return;
  const reference = selected[selected.length - 1];
  withUndo(selected, () => {
    const entries = selected.map(a => ({ ann: a, b: getAnnotationBounds(a) })).filter(e => e.b);
    const changed = matchAnnotationSizes(entries, reference, opts);
    const now = new Date().toISOString();
    for (const ann of changed) ann.modifiedAt = now;
  });
}

export function sameSize() { matchDimensions({ width: true, height: true }); }
export function sameWidth() { matchDimensions({ width: true }); }
export function sameHeight() { matchDimensions({ height: true }); }

// --- Kader passend maken (#1144) ---
// De regel staat in kader-passend.js. Hier: de selectie, een ongedaan-stap
// voor alles, en het meten met dezelfde lettertypeketen als het canvas en de
// opgeslagen appearance (layoutTextboxForExport).

/**
 * Na het typen (#1328): met de voorkeur aan krijgt het kader de maat van zijn
 * tekst. Geen eigen ongedaan-stap en geen hertekenen: de editor legt de
 * wijziging vast en tekent opnieuw.
 */
export function pasKaderNaTypen(ann) {
  if (!pastAutomatisch(state.preferences, ann)) return false;
  return maakKadersPassend([ann], {
    measureVoor: (a) => layoutTextboxForExport(a).measure,
    rtlVoor: (a) => isRTLText(a.text || ''),
    herberekenAanhaallijn: recalcCalloutLeader,
  }).length > 0;
}

/** De geselecteerde tekstvakken en aanhaalvakken die bewerkt mogen worden. */
export function tekstkadersInSelectie(lijst = null) {
  const doc = getActiveDocument();
  if (!doc) return [];
  let sel = Array.isArray(lijst) ? lijst : (Array.isArray(doc.selectedAnnotations) ? doc.selectedAnnotations : []);
  if (!lijst && sel.length === 0 && doc.selectedAnnotation) sel = [doc.selectedAnnotation];
  return sel.filter(a => heeftTekstkader(a) && !a.locked && !a.readOnly
    && !isLayerLocked(doc, a) && correctionKind(a) === null);
}

/**
 * Maakt het kader van elk geselecteerd tekstvak en aanhaalvak passend om zijn
 * tekst. `lijst`: deze annotaties in plaats van de selectie (contextmenu).
 * @returns {number} het aantal veranderde vakken
 */
export function fitBoxToText(lijst = null) {
  // Tijdens het typen beheert de editor de maat van het vak.
  if (state.isEditingText) return 0;
  const kaders = tekstkadersInSelectie(Array.isArray(lijst) ? lijst : null);
  if (kaders.length === 0) return 0;
  const originelen = snapshotAll(kaders);
  const gewijzigd = maakKadersPassend(kaders, {
    measureVoor: (a) => layoutTextboxForExport(a).measure,
    rtlVoor: (a) => isRTLText(a.text || ''),
    herberekenAanhaallijn: recalcCalloutLeader,
  });
  if (gewijzigd.length === 0) return 0;
  const now = new Date().toISOString();
  for (const a of gewijzigd) a.modifiedAt = now;
  // Alleen de veranderde vakken in de ongedaan-stap, in een keer.
  recordBulkModify(gewijzigd, gewijzigd.map(a => originelen[kaders.indexOf(a)]));
  redraw();
  return gewijzigd.length;
}
