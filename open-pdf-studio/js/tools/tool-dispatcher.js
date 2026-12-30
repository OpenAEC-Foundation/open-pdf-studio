import { areaVertexHit, AREA_VERTEX_HIT_PX } from '../annotations/area-vertices.js';
import { bereidBladmaatVoor } from '../annotations/bladmaat-app.js';
import { puntHerstel } from './punt-stappen.js';
import { applyAreaVertexEdit } from './area-vertex-editing.js';
import { batch } from 'solid-js';
import { state, getActiveDocument, removeFromSelection } from '../core/state.js';
import { resolvePointerCoords, buildToolContext, isModalOpen, applyToolTransform, getEffectiveScale } from './tool-context.js';
import { zetRechtopRond } from '../pdf/weergave-ruimte.js';
import { getTool } from './tool-registry.js';
import { noteerAanwijzer } from './tools/draw-tool.js';
import { eindEventBijAfbreken } from './aanraak-gebaar.js';
import { cloneAnnotation } from '../annotations/factory.js';
import { applyResize, applyMove, applyRotation, applyFiguur } from '../annotations/transforms.js';
import { zetTerug } from '../annotations/figuur-transform.js';
import { groepBeweging, isGroepGreep } from '../annotations/groepsvak.js';
import { isTextAnchored } from '../annotations/corrections/model.js';
import { kanDraaipunt, heeftEigenDraaipunt, draaipuntVoorPunt, draaiOmDraaipunt, houdDraaipuntVast, schaalDeltaOmDraaipunt } from '../annotations/draaipunt.js';
import { redrawAnnotations, redrawContinuous, snapToGrid } from '../annotations/rendering.js';
import { showProperties, hideProperties, showMultiSelectionProperties } from '../ui/panels/properties-panel.js';
import { startTextEditing, finishTextEditing } from './text-editing.js';
import { openStickyPopup } from '../bridge.js';
import { findAnnotationAt } from '../annotations/geometry.js';
import { handlePanEnd, handleMiddleButtonPanEnd } from './pan-handler.js';
import { performSnap, drawSnapIndicator, drawAlignmentGuides, setPolarAnchor, clearPolarAnchor } from './snap-engine.js';
import { collectImageAlignRefs, snapImageMove, snapImageResize, drawImageAlignGuides } from './image-align-snap.js';
import { createAnnotationDragSnap } from './annotation-drag-snap.js';
import { buildInferenceOverlay, publishInferenceOverlay } from './move-inference.js';
import { weergaveRotatie, paginaVectorNaarWeergave, weergaveVectorNaarPagina } from '../pdf/weergave-ruimte.js';
import { isKwartslag } from '../pdf/weergave-rotatie.js';
import {
  recordAdd,
  recordModify,
  recordBulkModify,
  recordBulkAdd,
  recordMeasureScale,
  beginUndoTransaction,
  endUndoTransaction,
} from '../core/undo-manager.js';
import { cloneForInsert } from './edit-ops.js';
import { markDocumentModified } from '../ui/chrome/tabs.js';
import { isPdfAReadOnly } from '../pdf/loader.js';
import {
  setTypeLengthCursorScreen,
  typeLengthActive,
  typeLengthHasBuffer,
  typeLengthBuffer,
  enterTypeLengthMode,
  exitTypeLengthMode,
} from './type-length-input.js';
import { getAnnotationType } from '../plugins/annotation-type-registry.js';
import { getTemplate } from '../symbols/registry.js';
import { hideMenu } from '../bridge.js';
import { syncDocScale } from '../annotations/scale-bar.js';
import { recalculateAllMeasurements, getMeasureScale, findMeasureScale } from '../annotations/measurement.js';
import { parseCoordBuffer } from './coord-invoer.js';
import {
  gripLengteEindpunten,
  gripVerplaatsPunten,
  pixelsPerEenheidVoor,
  eenheidVoor,
  nieuwEindpuntVoorInvoer,
  isGripLengteStartToets,
} from './grip-lengte.js';
import { gekozenHoekpunten, wisselHoekpunt, wisHoekpunten } from './hoekpunt-selectie.js';
import { heeftPlakVoorbeeld } from '../annotations/vector-snippet-preview.js';
import { viewport, schermPaginaMaat, viewportCanvasMaat, wielPanViewport } from '../pdf/pdf-viewport.js';
import { herhaalEvent, gebaarBezig, volgtAanwijzer, randStap, begrensStap } from './sleep-volgen.js';
import { rechteVerplaatsing, verplaatstHeleVorm } from './sleep-as.js';
import { greepOorsprong, strekBasispunt, strekLengteTekst } from './greep-strek.js';
import { isBewerkbareVeelhoek, veelhoekPuntenOpScherm, veelhoekDeelBij, voegVeelhoekHoekpuntIn, pasVeelhoekToe } from '../annotations/veelhoek-punten.js';
import {
  isStramien, startMeeslepen, sleepMee, meesleepWijzigingen, herstelMeeslepen,
} from '../annotations/stramien-koppeling.js';
import { magMeeVeranderen } from '../annotations/stramien-slot.js';
import { hostingTijdensSleep } from '../plattegrond/hosting-haak.js';

// ── Gekoppelde stramienuiteinden meeslepen ─────────────────────────────────
// Sleep je de maatgreep aan het uiteinde van een stramienlijn waarvan dat
// uiteinde gekoppeld is, dan schuiven de gekoppelde uiteinden van de andere
// lijnen evenveel mee, elk langs de eigen lijn (stramien-koppeling.js). De
// sessie hoort bij één sleepgebaar: ze wordt bij de eerste sleepbeweging
// opgebouwd en is gekoppeld aan de begintoestand van dat gebaar
// (state.originalAnnotation), zodat een afgebroken gebaar nooit in het
// volgende doorwerkt. sessie null = er gaat niets mee.
let _stramienMee = null; // { voor, greep, sessie }

function _stramienMeeSessie() {
  const orig = state.originalAnnotation;
  if (!orig || !isStramien(orig)) return null;
  if (!_stramienMee || _stramienMee.voor !== orig || _stramienMee.greep !== state.activeHandle) {
    const doc = getActiveDocument();
    _stramienMee = {
      voor: orig,
      greep: state.activeHandle,
      sessie: startMeeslepen(
        doc?.annotations || [], orig, state.activeHandle, cloneAnnotation,
        { magMee: (a) => magMeeVeranderen(doc, a) },
      ),
    };
  }
  return _stramienMee.sessie;
}

function _sleepStramienMee(ann) {
  const sessie = _stramienMeeSessie();
  if (sessie && ann) sleepMee(sessie, state.originalAnnotation, ann);
}

/** Sleep afgebroken (Escape): meegeschoven uiteinden terug en sessie weg. */
export function herstelStramienMeeslepen() {
  if (_stramienMee?.sessie) herstelMeeslepen(_stramienMee.sessie);
  _stramienMee = null;
}

// ── Lengte intypen tijdens het slepen van een eindpunt-handvat ─────────────
// Hergebruikt de invoer van de tekengereedschappen (type-length-input.js:
// zelfde buffer, HUD bij de cursor, notatie en schaal). Het vaste eindpunt
// is het anker; de richting wordt bij het eerste getypte teken vastgezet op
// de laatst getoonde (gesnapte/orthogonale) sleeprichting, net als bij het
// tekenen van een maatlijn.
const _gripLengte = {
  actief: false,
  richting: null, // vastgezette richting (punt) zolang er invoer is
  laatste: null,  // gesleept punt van het laatste frame, vóór de invoer
};

function _enkeleSelectie() {
  const doc = getActiveDocument();
  const sel = doc ? doc.selectedAnnotations : [];
  return sel.length === 1 ? sel[0] : null;
}

// De hoekpunten die met de gepakte greep meegaan (#1381): alle aangewezen, als
// de gepakte er een van is. Een enkel hoekpunt houdt zijn gewone sleep.
function _meeKnopen(ann, h) {
  const gekozen = gekozenHoekpunten(ann);
  return gekozen.length > 1 && gekozen.includes(h) ? gekozen : null;
}

// Vast en bewegend punt van de sleep, voor de getypte lengte: een eindpunt, of
// de verschuiving van een zijde of van meer hoekpunten.
function _gripPunten(orig, ann, h) {
  if (typeof h === 'string' && (h.startsWith('edge_move_') || _meeKnopen(orig, h))) return gripVerplaatsPunten(orig, ann, h);
  return gripLengteEindpunten(ann, h);
}

/** Opent de lengte-invoer als er een eindpunt-handvat, een zijde of een groep hoekpunten gesleept wordt. */
export function startGripLengteInvoer(key) {
  if (typeLengthActive() || !isGripLengteStartToets(key)) return false;
  if (!state.isResizing || !state.originalAnnotation || !_enkeleSelectie()) return false;
  const orig = _gripPunten(state.originalAnnotation, state.originalAnnotation, state.activeHandle);
  if (!orig) return false;
  enterTypeLengthMode(orig.vast.x, orig.vast.y);
  _gripLengte.actief = true;
  _gripLengte.richting = _gripLengte.laatste || orig.beweeg;
  state._typeLengthCommit = () => _commitGripLengte();
  return true;
}

/** Sluit de lengte-invoer van het handvat-slepen (idempotent). */
export function stopGripLengteInvoer() {
  if (_gripLengte.actief) {
    exitTypeLengthMode();
    state._typeLengthCommit = null;
  }
  _gripLengte.actief = false;
  _gripLengte.richting = null;
  _gripLengte.laatste = null;
}

// Na applyResize: onthoud de sleeprichting, en leg bij getypte invoer het
// gesleepte eindpunt op de getypte lengte. Het resultaat gaat opnieuw door
// applyResize zodat maatlijn-hulplijnen, offset en maattekst meelopen.
function _pasGripLengteToe(ann) {
  const orig = state.originalAnnotation;
  const h = state.activeHandle;
  const o = _gripPunten(orig, orig, h);
  const nu = _gripPunten(orig, ann, h);
  if (!o || !nu) return;
  if (!_gripLengte.actief || !typeLengthHasBuffer()) {
    _gripLengte.laatste = nu.beweeg;
    if (_gripLengte.actief) _gripLengte.richting = nu.beweeg;
    return;
  }
  const buffer = typeLengthBuffer();
  const terPlaatse = getMeasureScale(ann.page, o.vast.x, o.vast.y);
  const px = pixelsPerEenheidVoor(orig, terPlaatse.pixelsPerUnit);
  // Met de eenheid mag de lengte ook een voet-inchmaat zijn (#1145).
  const eenheid = eenheidVoor(orig, terPlaatse.unit);
  let doel = nieuwEindpuntVoorInvoer(buffer, o.vast, _gripLengte.richting || nu.beweeg, px, o.terugval || o.beweeg, eenheid);
  if (!doel) return;
  const herhaal = parseCoordBuffer(buffer, eenheid).kind === 'length' ? 2 : 1;
  for (let i = 0; i < herhaal; i++) {
    Object.assign(ann, cloneAnnotation(orig));
    applyResize(ann, h, doel.x - o.beweeg.x, doel.y - o.beweeg.y, orig, false, false, { knopen: _meeKnopen(orig, h) });
    if (o.terugval) break;
    // Uitlijn-snap van de maatlijn kan het punt een fractie verzetten; leg
    // de lengte dan opnieuw langs de zo ontstane richting.
    const na = gripLengteEindpunten(ann, h);
    const volgende = na && nieuwEindpuntVoorInvoer(buffer, o.vast, na.beweeg, px, o.beweeg, eenheid);
    if (!volgende || (Math.abs(volgende.x - doel.x) < 1e-9 && Math.abs(volgende.y - doel.y) < 1e-9)) break;
    doel = volgende;
  }
  state.lastSnapResult = null;
}

// Enter: getypte lengte vastleggen en de sleep afronden (één undo-stap).
function _commitGripLengte() {
  flushWachtendeMove();
  const ann = _enkeleSelectie();
  if (!state.isResizing || !state.originalAnnotation || !ann) {
    stopGripLengteInvoer();
    return;
  }
  _pasGripLengteToe(ann);
  stopGripLengteInvoer();
  _finishDragResize();
}

// Tijdens een lopende sleep- of resize-gesture hoeft alleen het canvas mee te
// bewegen. De zware UI-staart van een volledige hertekening (annotatielijst
// opnieuw opbouwen + sorteren, contextuele ribbon-tabs, snelknoppen) hoort
// daar niet bij: die draaide voorheen bij ELKE muisbeweging en is de
// hoofdoorzaak van de haperende sleep. Bij het loslaten volgt sowieso nog een
// volledige hertekening, dus de panelen lopen niet achter.
function redraw() {
  // Ook tijdens het opspannen van een selectiekader en tijdens het tekenen van
  // een vorm verandert de selectie niet, dus hoeft het paneel niet mee te
  // lopen; beide eindigen met een volledige hertekening.
  const interactief = state.isDragging || state.isResizing
    || state.isRubberBanding || state.isDrawing;
  // Gehoste deuren en ramen (#1229) lopen tijdens het slepen meteen mee: een
  // kozijn blijft op zijn wand, de kozijnen van een wand volgen haar.
  if (state.isDragging || state.isResizing) hostingTijdensSleep(getActiveDocument());
  if (getActiveDocument()?.viewMode === 'continuous') redrawContinuous(interactief);
  else redrawAnnotations(interactief);
}

/**
 * Haal een annotatie uit de selectie, met de rest van haar groep: een groep
 * wordt als één geheel geselecteerd.
 */
export function haalUitSelectie(doc, ann) {
  const leden = ann.groupId && doc
    ? doc.annotations.filter(a => a.groupId === ann.groupId)
    : [ann];
  for (const a of leden) removeFromSelection(a);
}

/**
 * Main pointer-down handler (replaces handleMouseDown + handleContinuousMouseDown)
 */
// Een aanraakgebaar met twee vingers (knijpen, schuiven) neemt een lopend
// eenvingergebaar over (#1501): dat vervalt zonder iets achter te laten, en
// tot alle vingers los zijn, gaat er niets naar het gereedschap.
let _gebaarGestopt = false;

export function breekGebaarAf() {
  if (_moveRafId) cancelAnimationFrame(_moveRafId);
  _moveRafId = 0;
  _wachtendeMove = null;
  _uitgesteldeTik = null;
  _gebaarGestopt = true;
  stopGripLengteInvoer();
  _zetSleepTerug();
  getTool(state.currentTool)?.onAbort?.(state);
  state.isDrawing = false;
  state.isRubberBanding = false;
  state.currentPath = [];
  state.lastSnapResult = null;
  redraw();
}

export function hervatGebaren() {
  _gebaarGestopt = false;
}

// Verslepen of vergroten ongedaan zonder ongedaan-stap: de vorm staat weer
// zoals bij het begin van het gebaar.
function _zetSleepTerug() {
  if (!state.isDragging && !state.isResizing) return;
  const doc = getActiveDocument();
  const voor = state.originalAnnotations?.length
    ? state.originalAnnotations
    : [state.originalAnnotation].filter(Boolean);
  for (const oud of voor) {
    const ann = (doc?.annotations || []).find((a) => a.id === oud.id);
    if (ann) zetTerug(ann, cloneAnnotation(oud));
  }
  herstelStramienMeeslepen();
  hostingTijdensSleep(doc);
  state.isDragging = false;
  state.isResizing = false;
  state.activeHandle = null;
  state.originalAnnotation = null;
  state.originalAnnotations = [];
  state._ctrlDragCopy = false;
  state._ctrlCopiesCreated = false;
  state._shiftKlikOp = null;
  state._shiftKnoopOp = null;
  state._groepSleep = null;
  state.dragCursor = null;
}

// Een gereedschap dat bij het neerzetten meteen iets plaatst of een venster
// opent (`tapOnRelease`), wacht bij een vinger op het loslaten: anders zette de
// eerste vinger van een knijpgebaar al een notitie neer.
let _uitgesteldeTik = null;
const TIK_SPELING_PX = 12;

export function handlePointerDown(e) {
  if (_gebaarGestopt) return;
  flushWachtendeMove();
  _laatsteBeweging = e;
  if (!getActiveDocument()?.pdfDoc) return;
  if (isModalOpen()) return;
  // Middelknop: de pan loopt via de centrale middelmuis-pan
  // (middelmuis-pan.js, capture op window) — nooit als gereedschapsklik.
  if (e.button === 1) return;

  // Na een klik zet Ctrl+Y geen weggehaald punt meer terug (#1599).
  puntHerstel.wis();

  // Palmafwijzing (#385): een gereedschap kan een aanwijzer weigeren (de hand
  // op het scherm terwijl de pen schrijft) — dan gebeurt er helemaal niets.
  const _weiger = getTool(state.currentTool);
  if (_weiger?.rejectPointer && _weiger.rejectPointer(e, state)) return;

  // Dismiss context menu on any canvas click (left or right)
  hideMenu();
  _clearDragSnap();

  // Reclaim focus from a non-canvas text input (a properties
  // field, the OpenAEC controls, etc.) when the user clicks the page. Without
  // this the keydown lands on that input and handleKeydown's "typing in an
  // input" guard silently swallows Ctrl+Z / Ctrl+C / Ctrl+V for annotations.
  const _ae = document.activeElement;
  if (_ae && typeof _ae.matches === 'function'
      && _ae.matches('input, textarea')
      && !_ae.classList.contains('inline-text-editor')) {
    _ae.blur();
  }

  // Safety: reset stuck drag/resize state
  if (state.isDragging || state.isResizing) {
    // Een tweede vinger tijdens het verslepen: de vorm gaat eerst terug.
    if (e.pointerType === 'touch') _zetSleepTerug();
    else console.warn('[dispatcher] pointerdown with stuck state — resetting');
    stopGripLengteInvoer();
    state.isDragging = false;
    state.isResizing = false;
    state.activeHandle = null;
    state.originalAnnotation = null;
    state.originalAnnotations = [];
    state._ctrlDragCopy = false;
    state._ctrlCopiesCreated = false;
    state._shiftKlikOp = null;
    state._shiftKnoopOp = null;
    _stramienMee = null;
  }

  // Finish inline text editing. A left-click while editing is the user
  // clicking AWAY to commit the text — consume that click so the SAME gesture
  // doesn't also place a brand-new textbox/shape (the old behaviour dropped a
  // fresh textbox every time you clicked away, so editing never "ended").
  // The right button falls through so the 2D-cursor gesture keeps working
  // while a textbox is open.
  if (state.isEditingText) {
    finishTextEditing();
    if (e.button === 0) return;
  }

  const coords = resolvePointerCoords(e);
  const ctx = buildToolContext(e, coords);

  // Object snap start point, fall back to grid
  const doc = getActiveDocument();
  // Zelfde zoom als ctx.snap (in een actieve viewport de viewport-zoom), zodat
  // de vangstraal van het eerste punt in schermpixels gelijk is aan die van
  // de volgende punten.
  const scale = ctx?.scale || doc?.scale || 1.5;
  const startSnap = performSnap(coords.x, coords.y, doc?.annotations || [], coords.pageNum, scale);
  state.startX = startSnap.snapped ? startSnap.x : snapToGrid(coords.x);
  state.startY = startSnap.snapped ? startSnap.y : snapToGrid(coords.y);
  state.lastSnapResult = startSnap.snapped ? startSnap : null;
  // Polar tracking: anchor at the drag-start point so subsequent moves can
  // engage the polar pass. Cleared in _finishDrawing / Escape.
  setPolarAnchor(state.startX, state.startY, coords.pageNum);
  state.dragStartX = coords.x;
  state.dragStartY = coords.y;
  state._dragExitedDeadzone = false;

  // Set continuous mode context
  if (getActiveDocument()?.viewMode === 'continuous') {
    state.activeContinuousCanvas = coords.canvas;
    state.activeContinuousPage = coords.pageNum;
    const __doc = getActiveDocument();
    if (__doc) __doc.currentPage = coords.pageNum;
  }
  bereidBladmaatVoor();

  // Blender-style 2D cursor: Shift+RIGHT-click places (or moves) it —
  // regardless of the active tool. Hidden until first placed; drawn in the
  // overlay pass (rendering.js) and exposed as a snap point (snap-engine).
  // While the right button stays down the cursor FOLLOWS the pointer
  // (drag-to-place); release fixes it.
  if (e.button === 2 && e.shiftKey) {
    e.preventDefault();
    e.stopPropagation();
    if (doc) {
      doc.cursor2D = {
        page: coords.pageNum || doc.currentPage || 1,
        x: state.startX,   // snapped position (object snap ran above)
        y: state.startY,
      };
    }
    state._cursor2DDragging = true;
    state._suppressNextContextmenu = true;
    redraw();
    return;
  }

  // Look up current tool
  const tool = getTool(state.currentTool);
  if (!tool) {
    // Fallback: check plugin registry for non-click drawModes
    const typeHandler = getAnnotationType(state.currentTool);
    if (typeHandler?.drawMode === 'click') {
      const clickTool = getTool('_plugin_click');
      if (clickTool) clickTool.onPointerDown(ctx, e);
    } else if (typeHandler?.drawMode === 'polyline') {
      // Polyline-mode plugin: delegate to native polyline-tool;
      // plugin's typeHandler.create() is invoked from _finishPolyline (see patch in polyline-tool.js).
      const polyTool = getTool('polyline');
      if (polyTool) polyTool.onPointerDown(ctx, e);
    } else if (typeHandler) {
      // Drag-mode plugin: use shape tool behavior
      const shapeTool = getTool('box'); // shape tool handles all drag-to-create
      if (shapeTool) shapeTool.onPointerDown(ctx, e);
    }
    return;
  }

  // Block annotation tools when PDF/A read-only
  if (isPdfAReadOnly() && !['hand', 'select', 'editText'].includes(state.currentTool)) {
    return;
  }

  // Right-click: delegate to tool (for polyline/measurement finish)
  // or handle dimension/polyline/cloudPolyline cancellation
  if (e.button === 2) {
    if (tool.onPointerDown) tool.onPointerDown(ctx, e);
    return;
  }

  // Capture pointer for reliable event delivery
  if (coords.canvas && e.pointerId !== undefined) {
    try { coords.canvas.setPointerCapture(e.pointerId); } catch (_) {}
  }

  if (e.pointerType === 'touch' && tool.tapOnRelease) {
    _uitgesteldeTik = { tool, ctx, e };
    return;
  }

  if (tool.onPointerDown) tool.onPointerDown(ctx, e);
}

/**
 * Main pointer-move handler (replaces handleMouseMove + handleContinuousMouseMove)
 */
// Pointermove-coalescing. Moderne muizen en pennen vuren 120-1000 events per
// seconde; elk event deed een volledige hertekening, dus het canvas liep
// structureel achter op de cursor. Tijdens een gesture bewaren we alleen het
// laatste event en verwerken dat één keer per beeldframe.
let _wachtendeMove = null;
let _moveRafId = 0;

function _verwerkWachtendeMove() {
  _moveRafId = 0;
  const ev = _wachtendeMove;
  _wachtendeMove = null;
  // Eén reactieve update per beeldframe: verslepen schrijft x én y (en
  // vergroten tot vier velden); zonder batch liep alles wat de annotatie
  // volgt per geschreven veld opnieuw (#491).
  if (ev) batch(() => _handlePointerMoveNu(ev));
}

// Laat een uitgestelde move alsnog los vóór pointerup/pointerdown, zodat de
// eindpositie van de gesture niet één frame achterblijft.
function flushWachtendeMove() {
  if (!_moveRafId) return;
  cancelAnimationFrame(_moveRafId);
  _verwerkWachtendeMove();
}

// De laatste echte beweging, om een afgebroken gebaar mee af te ronden.
let _laatsteBeweging = null;

// In de doorlopende weergave hoort een gebaar bij de pagina waarop het begon.
// Scrolt die pagina weg, dan kan haar canvas verdwijnen of ligt er een andere
// pagina onder de aanwijzer; de coordinaten blijven dan toch die van de
// beginpagina, zodat het gesleepte object niet verspringt.
function _opGebaarPagina(e) {
  if (getActiveDocument()?.viewMode !== 'continuous' || !gebaarBezig(state)) return e;
  const pagina = state.activeContinuousPage;
  if (!pagina) return e;
  const houder = document.querySelector(
    `#continuous-container .page-wrapper[data-page="${pagina}"] .canvas-container-cont`);
  if (!houder || (e.target && houder.contains(e.target))) return e;
  return herhaalEvent(e, { target: houder });
}

/**
 * Herhaal de laatste beweging van de aanwijzer, omdat de weergave eronder
 * verschoof of zoomde (#1594) of omdat er een toets bij kwam (`wijziging`,
 * bijv. { shiftKey: true }). `direct`: meteen, anders in het komende frame.
 * Zonder lopend gebaar gebeurt er niets.
 */
export function herhaalLaatsteBeweging({ direct = false, wijziging = null } = {}) {
  if (!_laatsteBeweging) return;
  if (state.currentTool === 'pasteVectorSnippet') {
    if (!heeftPlakVoorbeeld(getActiveDocument())) return;
    // Tijdens het plaatsen kan een andere pagina onder de aanwijzer schuiven.
    const { clientX, clientY } = _laatsteBeweging;
    const target = document.elementFromPoint(clientX, clientY);
    if (!document.hasFocus() || !target?.closest('.canvas-container-cont, #annotation-canvas')) return;
    _laatsteBeweging = herhaalEvent(_laatsteBeweging, { target });
  } else if (!volgtAanwijzer(state)) return;
  if (wijziging) {
    _laatsteBeweging = herhaalEvent(_laatsteBeweging, wijziging);
    _wachtendeMove = _laatsteBeweging;
  }
  if (direct) {
    if (_moveRafId) { flushWachtendeMove(); return; }
    batch(() => _handlePointerMoveNu(_laatsteBeweging));
    return;
  }
  if (!_moveRafId) {
    _wachtendeMove = _laatsteBeweging;
    _moveRafId = requestAnimationFrame(_verwerkWachtendeMove);
  }
}

export function handlePointerMove(e) {
  if (_gebaarGestopt) return;
  // Pen in de buurt (ook zwevend): de palmafwijzing van de vrije hand (#385).
  if (e.pointerType === 'pen') noteerAanwijzer(e);
  // Een gereedschap dat elke meting wil (de vrije hand: alle coalesced
  // monsters van een pen) krijgt het ruwe event vóór de bundeling hieronder,
  // die per beeldframe alleen het laatste event verwerkt.
  if (state.isDrawing) {
    const _ruw = getTool(state.currentTool);
    if (_ruw?.onRawPointerMove) _ruw.onRawPointerMove(e, state);
  }
  _laatsteBeweging = e;
  if (gebaarBezig(state) || state.currentTool === 'pasteVectorSnippet') {
    _wachtendeMove = e;
    if (!_moveRafId) _moveRafId = requestAnimationFrame(_verwerkWachtendeMove);
    return;
  }
  _handlePointerMoveNu(e);
}

function _handlePointerMoveNu(ruw) {
  const e = _opGebaarPagina(ruw);
  if (!getActiveDocument()?.pdfDoc) return;
  if (isModalOpen()) return;
  if (state.isPanning) return;

  const coords = resolvePointerCoords(e);
  // De beginpagina is weggescrold en heeft geen canvas meer: het voorbeeld van
  // een tekengereedschap wacht tot ze terug is.
  if (state.isDrawing && !coords.canvasCtx) return;
  const ctx = buildToolContext(e, coords);

  // 2D-cursor drag: while Shift+right stays down the cursor follows the
  // pointer (object-snapped); release ends the drag.
  if (state._cursor2DDragging) {
    const doc2d = getActiveDocument();
    if (doc2d?.cursor2D) {
      const snap2d = performSnap(coords.x, coords.y, doc2d.annotations || [], coords.pageNum, doc2d.scale || 1.5);
      doc2d.cursor2D = {
        page: coords.pageNum || doc2d.currentPage || 1,
        x: snap2d.snapped ? snap2d.x : coords.x,
        y: snap2d.snapped ? snap2d.y : coords.y,
      };
      redraw();
    }
    return;
  }

  // Track screen-space cursor for the TypeLengthHUD overlay
  setTypeLengthCursorScreen(e.clientX, e.clientY);

  // Handle resizing (shared across hand/select tools)
  if (state.isResizing && state.activeHandle) {
    _handleResize(ctx, e, coords);
    return;
  }

  // Handle dragging/moving (shared across hand/select tools)
  const _dragDoc = getActiveDocument();
  if (state.isDragging && _dragDoc && _dragDoc.selectedAnnotations.length > 0) {
    _handleDrag(ctx, e, coords);
    return;
  }

  // Delegate to the active tool
  const tool = getTool(state.currentTool);
  if (tool && tool.onPointerMove) {
    tool.onPointerMove(ctx, e);
    if (tool.name === 'pasteVectorSnippet' && heeftPlakVoorbeeld(getActiveDocument())) schuifBijKnipsel(e);
  } else {
    // Plugin tool fallback: drag/polyline-mode preview
    const typeHandler = getAnnotationType(state.currentTool);
    if (typeHandler?.drawMode === 'polyline') {
      const polyTool = getTool('polyline');
      if (polyTool && polyTool.onPointerMove) polyTool.onPointerMove(ctx, e);
    } else if (typeHandler) {
      const shapeTool = getTool('box');
      if (shapeTool && shapeTool.onPointerMove) shapeTool.onPointerMove(ctx, e);
    }
  }
}

/**
 * Main pointer-up handler (replaces handleMouseUp + handleContinuousMouseUp)
 */
// Een vinger, pen of systeemgebaar breekt de aanwijzer af (pointercancel,
// #671): rond het lopende gebaar af zoals bij loslaten, op de laatste echte
// beweging. Anders bleef een streek half getekend staan tot de volgende tik.
export function handlePointerCancel(e) {
  // De browser neemt de veeg over om te scrollen: dan was het geen verslepen,
  // en blijft de aangeraakte vorm op zijn plaats.
  if (e.pointerType === 'touch' && state.currentTool === 'select' && (state.isDragging || state.isResizing)) {
    if (_moveRafId) cancelAnimationFrame(_moveRafId);
    _moveRafId = 0;
    _wachtendeMove = null;
    stopGripLengteInvoer();
    _zetSleepTerug();
    redraw();
    return;
  }
  _uitgesteldeTik = null;
  handlePointerUp(eindEventBijAfbreken(e, _laatsteBeweging));
}

export function handlePointerUp(ruw) {
  if (_gebaarGestopt) return;
  const e = _opGebaarPagina(ruw);
  if (_uitgesteldeTik) {
    const tik = _uitgesteldeTik;
    _uitgesteldeTik = null;
    if (Math.hypot(e.clientX - tik.e.clientX, e.clientY - tik.e.clientY) <= TIK_SPELING_PX) {
      tik.tool.onPointerDown(tik.ctx, tik.e);
    }
    return;
  }
  flushWachtendeMove();
  if (!getActiveDocument()?.pdfDoc) return;
  if (isModalOpen()) return;
  // End the 2D-cursor drag on right-button release.
  if (state._cursor2DDragging && (e.button === 2 || e.buttons === 0)) {
    state._cursor2DDragging = false;
    state._suppressNextContextmenu = true;
    return;
  }
  if (state.isPanning) {
    // End the pan — pointer capture may prevent document-level listeners from firing
    if (state.isMiddleButtonPanning) {
      handleMiddleButtonPanEnd(e);
    } else {
      handlePanEnd(e);
    }
    return;
  }

  const coords = resolvePointerCoords(e);
  const ctx = buildToolContext(e, coords);

  // Handle end of drag/resize (shared logic)
  if (state.isDragging || state.isResizing) {
    // Loslaten zonder Enter: getypte lengte vervalt, de sleep eindigt gewoon
    // op de cursorpositie.
    if (_gripLengte.actief) {
      const hadInvoer = typeLengthHasBuffer();
      stopGripLengteInvoer();
      if (hadInvoer && state.isResizing && state.activeHandle) _handleResize(ctx, e, coords);
    }
    _finishDragResize(ctx, e, coords);
    return;
  }

  // Delegate to the active tool
  const tool = getTool(state.currentTool);
  if (tool && tool.onPointerUp) {
    const handled = tool.onPointerUp(ctx, e);
    if (handled) return;
  } else {
    // Plugin tool fallback: shape tool up
    const typeHandler = getAnnotationType(state.currentTool);
    if (typeHandler?.drawMode === 'polyline') {
      // Polyline-mode plugin: pointer-up is a no-op (placement is click-driven,
      // finish happens on right-click / double-click in polyline-tool itself).
      return;
    }
    if (typeHandler && typeHandler.drawMode !== 'click') {
      const shapeTool = getTool('box');
      if (shapeTool && shapeTool.onPointerUp) shapeTool.onPointerUp(ctx, e);
      return;
    }
  }

  // Generic drawing tool up (for tools that set isDrawing=true and haven't handled up)
  if (state.isDrawing) {
    _finishDrawing(ctx, e, coords);
  }
}

/**
 * Double-click handler (replaces handleDblClick + handleContinuousDblClick)
 */
export function handleDblClick(e) {
  if (!getActiveDocument()?.pdfDoc) return;
  if (isModalOpen()) return;
  if (isPdfAReadOnly()) return;

  const coords = resolvePointerCoords(e);
  if (!coords.canvas) return;

  // Set correct page for continuous mode
  if (getActiveDocument()?.viewMode === 'continuous') {
    const dblClickDoc = getActiveDocument();
    if (dblClickDoc) dblClickDoc.currentPage = coords.pageNum;
  }

  // Handle selected measurement edges before the select tool's synthetic
  // pointerdown, which would otherwise leave an unfinished resize gesture.
  const areaDoc = getActiveDocument();
  const areaSelection = areaDoc?.selectedAnnotations || [];
  const area = areaSelection.length === 1 ? areaSelection[0] : null;
  if (state.currentTool === 'select' && !e.ctrlKey && !e.metaKey && !e.altKey && !e.shiftKey
      && area?.page === areaDoc?.currentPage) {
    const hit = areaVertexHit(area, coords.x, coords.y, AREA_VERTEX_HIT_PX / (getEffectiveScale() || 1));
    if (hit) {
      if (applyAreaVertexEdit(area, hit, true)) { showProperties(area); redraw(); }
      e.preventDefault();
      return;
    }
  }

  // Delegate to current tool first — multi-click tools (polyline, spline, arc,
  // measureArea, ...) listen for `e.detail === 2` to finish a shape. PointerDown
  // events have detail=0 in Chromium so without this delegation a real
  // dblclick never finalises the in-progress geometry.
  const activeTool = state.currentTool && getTool(state.currentTool);
  if (activeTool && typeof activeTool.onPointerDown === 'function') {
    const synth = { detail: 2, button: 0, shiftKey: e.shiftKey, ctrlKey: e.ctrlKey, altKey: e.altKey, metaKey: e.metaKey, clientX: e.clientX, clientY: e.clientY, target: e.target, preventDefault: ()=>e.preventDefault?.(), stopPropagation: ()=>e.stopPropagation?.() };
    const ctx = buildToolContext(synth, coords);
    if (ctx) {
      try { activeTool.onPointerDown(ctx, synth); } catch(err) { console.error('[dispatcher] tool dblclick delegation error', err); }
    }
  }

  const clicked = findAnnotationAt(coords.x, coords.y);
  if (clicked) {
    const dblDoc = getActiveDocument();
    if (['textbox', 'callout'].includes(clicked.type)) {
      state.isDrawing = false;
      if (dblDoc) { dblDoc.selectedAnnotations = [clicked]; dblDoc.selectedAnnotation = clicked; }
      showProperties(clicked);
      startTextEditing(clicked);
    } else if (clicked.type === 'stavenreeks') {
      // Aantal en diameter direct op het object invullen (compacte inline
      // invoer bij het label). showProperties() eerst: de invoer schrijft via
      // updateAnnotProp, dat op de annotatie werkt die de paneelstore kent.
      state.isDrawing = false;
      if (dblDoc) { dblDoc.selectedAnnotations = [clicked]; dblDoc.selectedAnnotation = clicked; }
      showProperties(clicked);
      import('./stavenreeks-editing.js')
        .then(m => m.startStavenreeksInput(clicked))
        .catch(err => console.error('[dispatcher] stavenreeks inline input error', err));
    } else if (clicked.type === 'parametricSymbol') {
      state.isDrawing = false;
      if (dblDoc) {
        dblDoc.selectedAnnotations = [clicked];
        dblDoc.selectedAnnotation = clicked;
      }
      showProperties(clicked);
      import('./parametric-symbol-editing.js')
        .then((module) =>
          module.startParametricSymbolInput(clicked, coords.x, coords.y))
        .catch((error) =>
          console.error('[dispatcher] parametric label input error', error));
    } else if (state.currentTool === 'select' && isBewerkbareVeelhoek(clicked)
        && (dblDoc?.selectedAnnotations || []).includes(clicked) && !clicked.locked) {
      // Dubbelklik op een zijde van een geselecteerde veelhoek (#622): daar
      // een hoekpunt bij. Op een hoekpunt of midden in de vorm gebeurt niets.
      const deel = veelhoekDeelBij(clicked, coords.x, coords.y, 6 / (getEffectiveScale() || 1));
      const nieuw = deel?.kind === 'edge' ? voegVeelhoekHoekpuntIn(clicked, deel.edgeIndex, deel.punt) : null;
      if (nieuw) {
        const voor = cloneAnnotation(clicked);
        pasVeelhoekToe(clicked, nieuw);
        clicked.modifiedAt = new Date().toISOString();
        recordModify(clicked.id, voor, cloneAnnotation(clicked));
        showProperties(clicked);
        redraw();
      }
    } else if (clicked.type === 'link' && state.currentTool === 'select') {
      // Hyperlink (#953): dubbelklik opent het venster om het doel te bewerken.
      state.isDrawing = false;
      if (dblDoc) { dblDoc.selectedAnnotations = [clicked]; dblDoc.selectedAnnotation = clicked; }
      showProperties(clicked);
      import('../annotations/link/link-maken.js')
        .then((m) => m.bewerkLink(clicked))
        .catch((err) => console.error('[dispatcher] edit link failed', err));
    } else if (clicked.type === 'fileAttachment') {
      // Bijlage-annotatie (#376): het bestand openen in het standaardprogramma.
      state.isDrawing = false;
      if (dblDoc) { dblDoc.selectedAnnotations = [clicked]; dblDoc.selectedAnnotation = clicked; }
      showProperties(clicked);
      import('../ui/bijlage-annotaties.js')
        .then((m) => m.openBijlageAnnotatie(clicked))
        .catch((err) => console.error('[dispatcher] open attachment failed', err));
    } else if (clicked.type === 'comment') {
      state.isDrawing = false;
      if (dblDoc) { dblDoc.selectedAnnotations = [clicked]; dblDoc.selectedAnnotation = clicked; }
      showProperties(clicked);
      openStickyPopup(clicked);
    } else if (clicked.type === 'stamp' && clicked.stampSvgBuilder) {
      state.isDrawing = false;
      if (dblDoc) { dblDoc.selectedAnnotations = [clicked]; dblDoc.selectedAnnotation = clicked; }
      import('../bridge.js').then(m => {
        m.openDialog('title-block-edit', {
          annotation: clicked,
          rebuildAndUpdate: async (ann) => {
            const { updateStampImage } = await import('../annotations/stamps.js');
            const fields = {};
            for (const key of Object.keys(ann)) {
              if (key.startsWith('tb')) fields[key] = ann[key];
            }
            if (typeof ann.stampSvgBuilder === 'function') {
              await updateStampImage(ann, ann.stampSvgBuilder(fields));
            }
          }
        });
      });
    }
  }
}

// --- Shared drag/resize/drawing logic ---

// Slepen aan het gezamenlijke kader om een selectie (#1384, #1632): alle leden
// krijgen dezelfde beweging, elke keer opnieuw vanuit hun origineel.
function _sleepGroep(e, coords) {
  const sleep = state._groepSleep;
  const leden = getActiveDocument()?.selectedAnnotations || [];
  if (!sleep?.vak || leden.length !== state.originalAnnotations.length) return;
  if (!state._dragExitedDeadzone) {
    const dz = 3 / (getEffectiveScale() || 1);
    if (Math.hypot(coords.x - state.dragStartX, coords.y - state.dragStartY) < dz) return;
    state._dragExitedDeadzone = true;
  }
  sleep.beweging = groepBeweging(sleep.vak, state.activeHandle,
    { x: state.dragStartX, y: state.dragStartY }, coords, {
      stap: e.shiftKey && state.preferences.enableAngleSnap ? Number(state.preferences.angleSnapDegrees) || 0 : 0,
      // Ctrl schaalt vanuit het midden, zoals bij een enkele vorm (#1323).
      vanuitMidden: !!(e.ctrlKey || e.metaKey) && state.preferences.cornerHandlesKeepRatio === true,
    });
  leden.forEach((ann, i) => {
    zetTerug(ann, cloneAnnotation(state.originalAnnotations[i]));
    if (!isTextAnchored(ann)) applyFiguur(ann, sleep.beweging);
  });
  redraw();
}

function _handleResize(ctx, e, coords) {
  if (isGroepGreep(state.activeHandle)) { _sleepGroep(e, coords); return; }
  const _resDoc = getActiveDocument();
  const _selAnns = _resDoc ? _resDoc.selectedAnnotations : [];
  const ann = _selAnns.length === 1 ? _selAnns[0] : null;
  if (!ann || !state.originalAnnotation) return;
  const canvasCtx = coords.canvasCtx;

  if (state.activeHandle === 'rotate') {
    Object.assign(ann, cloneAnnotation(state.originalAnnotation));
    state.shiftKeyPressed = e.shiftKey;
    const _orig = state.originalAnnotation;
    if (!_orig.locked && kanDraaipunt(_orig) && heeftEigenDraaipunt(_orig)) {
      // Om het eigen draaipunt (#826), relatief aan waar de greep gepakt werd.
      // Shift met hoeksnap aan: in stappen, zoals de gewone draaigreep.
      const stap = e.shiftKey && state.preferences.enableAngleSnap ? state.preferences.angleSnapDegrees : 0;
      const _uit = draaiOmDraaipunt(_orig, state.dragStartX, state.dragStartY, coords.x, coords.y, { stap });
      ann.rotation = _uit.rotation;
      // Via applyMove: een veelhoek met eigen hoekpunten schuift die mee.
      applyMove(ann, _uit.x - ann.x, _uit.y - ann.y);
    } else {
      applyRotation(ann, coords.x, coords.y, _orig);
    }
    redraw();
    return;
  }

  // Deadzone van 3 SCHERMpixels, zoals bij verplaatsen. Schalen had er geen:
  // een klik op een greep met één pixel trilling vervormde de vorm al — bij
  // een piepkleine vorm is dat meteen een zichtbare maatfout. Getypte
  // lengte-invoer gaat er langs (die is bewust, geen trilling).
  if (!state._dragExitedDeadzone) {
    const dz = 3 / (getEffectiveScale() || 1);
    const getypt = _gripLengte.actief && typeLengthHasBuffer();
    if (!getypt
        && Math.abs(coords.x - state.dragStartX) < dz
        && Math.abs(coords.y - state.dragStartY) < dz) return;
    state._dragExitedDeadzone = true;
  }

  // Snap cursor position during resize.
  // Exception: the 8 box-resize handles (corners + edges) of a text box or
  // callout must NOT object-snap. On content-dense drawings object snap
  // (enableObjectSnap + snapToPdfContent, both on by default) pins the dragged
  // edge onto nearby PDF/annotation geometry, so the height/width can't be
  // dragged freely past those points and the box appears "capped" at a certain
  // size (issue #284). Leader tip/knee handles keep snapping — a leader is
  // meant to point AT something.
  const resizeDoc = getActiveDocument();
  const resizeScale = getEffectiveScale();
  const RECT_RESIZE_HANDLES = ['tl', 'tr', 'bl', 'br', 't', 'b', 'l', 'r'];
  // Ook een stuurpunt of het buigen van een kromme (#1169) snapt niet: die
  // bepalen de vorm van de kromme, niet een punt op de tekening.
  const skipResizeSnap = ((ann.type === 'textbox' || ann.type === 'callout') &&
    RECT_RESIZE_HANDLES.includes(state.activeHandle))
    || (typeof state.activeHandle === 'string' && state.activeHandle.startsWith('curve_'));
  // Meer hoekpunten tegelijk (#1381).
  const _knopen = _meeKnopen(state.originalAnnotation, state.activeHandle);
  // Meeschuivende stramienuiteinden zijn geen snapdoel: ze bewegen zelf met
  // de sleep mee en zouden de greep op hun vorige positie vasthouden.
  const _meeSessie = _stramienMeeSessie();
  const _meeIds = _meeSessie ? new Set(_meeSessie.leden.map(l => l.ann.id)) : null;
  const snapAnnotations = _meeIds
    ? (resizeDoc?.annotations || []).filter(a => !_meeIds.has(a.id))
    : (resizeDoc?.annotations || []);
  const snap = skipResizeSnap
    ? { snapped: false }
    : performSnap(coords.x, coords.y, snapAnnotations, coords.pageNum, resizeScale, ann.id);
  const snappedX = snap.snapped ? snap.x : coords.x;
  const snappedY = snap.snapped ? snap.y : coords.y;
  state.lastSnapResult = snap.snapped ? snap : null;

  // Het draaipunt verplaatsen (#826): alleen het punt, het vak blijft staan.
  // Het snapt mee, zodat het precies op een kenmerk van de tekening kan.
  if (state.activeHandle === 'pivot') {
    Object.assign(ann, cloneAnnotation(state.originalAnnotation));
    if (ann.locked) return;
    const dp = draaipuntVoorPunt(state.originalAnnotation, snappedX, snappedY);
    if (dp) ann.draaipunt = dp;
    else delete ann.draaipunt;
    redraw();
    if (state.lastSnapResult && canvasCtx) {
      canvasCtx.save();
      applyToolTransform(canvasCtx);
      drawSnapIndicator(canvasCtx, state.lastSnapResult, resizeScale);
      canvasCtx.restore();
    }
    return;
  }

  let deltaX, deltaY;
  if (snap.snapped) {
    // Vanaf de greep zoals hij getekend is (ook bij een gedraaide vorm), zodat
    // de greep precies op het snappunt komt in plaats van te verspringen.
    // Zonder bekende greepplek: vanaf waar de sleep begon (nooit NaN).
    const o = greepOorsprong(state.originalAnnotation, state.activeHandle,
      (orig, h) => getTemplate(orig.symbolId)?.greepOorsprong?.(orig, h))
      || { x: state.dragStartX, y: state.dragStartY };
    deltaX = snappedX - o.x;
    deltaY = snappedY - o.y;
  } else {
    deltaX = coords.x - state.dragStartX;
    deltaY = coords.y - state.dragStartY;
  }
  // De verplaatsgreep in het midden volgt met Shift één as (#1634).
  if (e.shiftKey && (_knopen || verplaatstHeleVorm(state.activeHandle))) {
    ({ dx: deltaX, dy: deltaY } = _rechteSleep(deltaX, deltaY));
  }

  // Schalen met een eigen draaipunt (#826): de muis bepaalt hoe ver de
  // gesleepte greep van het draaipunt komt te staan; het vak schuift daarna
  // terug zodat het draaipunt op de pagina blijft staan.
  const _rhVooraf = state.activeHandle;
  const _omDraaipunt = ['tl', 'tr', 'bl', 'br', 't', 'b', 'l', 'r'].includes(_rhVooraf)
    && kanDraaipunt(state.originalAnnotation) && heeftEigenDraaipunt(state.originalAnnotation);
  if (_omDraaipunt) {
    ({ dx: deltaX, dy: deltaY } = schaalDeltaOmDraaipunt(state.originalAnnotation, _rhVooraf, deltaX, deltaY));
  }

  Object.assign(ann, cloneAnnotation(state.originalAnnotation));
  // De zoom gaat mee: ondergrenzen die over het scherm gaan (schaalgebied,
  // viewport, schaalbalk) rekenen in schermpixels, niet in paginapunten.
  applyResize(ann, state.activeHandle, deltaX, deltaY, state.originalAnnotation, e.shiftKey, e.ctrlKey,
    { schaal: resizeScale, alt: !!e.altKey, knopen: _knopen });
  _pasGripLengteToe(ann);
  _sleepStramienMee(ann);

  // Image "equal width/height" snapping: after the resize is applied, snap the
  // resulting width/height to another image's width/height within tolerance.
  // Only the box-style side/corner handles change size, so guard on those.
  // When the aspect ratio is locked (images do this by default), snapImageResize
  // snaps a single axis and derives the other from the ratio, so the lock is
  // preserved — hence we no longer skip locked images here. Shift is a caller
  // override that we keep respecting via lockRatio below.
  // Een gedraaide afbeelding snapt net zo (#561): snapImageResize zet het
  // vak daarna om het gedraaide midden terug, zodat de vaste greep op het
  // scherm blijft staan waar hij getekend is.
  state._imageAlignGuides = null;
  const _rh = state.activeHandle;
  const _isBoxHandle = _rh === 'tl' || _rh === 'tr' || _rh === 'bl' || _rh === 'br' ||
    _rh === 't' || _rh === 'b' || _rh === 'l' || _rh === 'r';
  const _lockRatio = e.shiftKey || ann.lockAspectRatio;
  // Niet met een eigen draaipunt: die maatsnap zet de overliggende greep vast
  // en het terugschuiven naar het draaipunt zou de hulplijnen ernaast leggen.
  if (!_omDraaipunt && state.preferences.enableImageAlignSnap && ann.type === 'image' && _isBoxHandle) {
    const excludeIds = new Set([ann.id]);
    const refs = collectImageAlignRefs(resizeDoc?.annotations || [], coords.pageNum, excludeIds);
    const tol = (state.preferences.objectSnapRadius || 12) / resizeScale;
    const box = { x: ann.x, y: ann.y, w: ann.width, h: ann.height };
    const _aspectRatio = state.originalAnnotation.originalWidth && state.originalAnnotation.originalHeight
      ? state.originalAnnotation.originalWidth / state.originalAnnotation.originalHeight
      : (state.originalAnnotation.height ? state.originalAnnotation.width / state.originalAnnotation.height : 1);
    const res = snapImageResize(box, _rh, refs, tol, {
      lockRatio: _lockRatio, aspectRatio: _aspectRatio, rotation: state.originalAnnotation.rotation || 0,
    });
    if (res.guides.length > 0) {
      ann.x = res.box.x; ann.y = res.box.y;
      ann.width = res.box.w; ann.height = res.box.h;
      state._imageAlignGuides = res.guides;
      state._imageAlignGuidesPage = coords.pageNum;
    }
  }

  // Schalen met een eigen draaipunt (#826): het draaipunt blijft op dezelfde
  // plek op de pagina; zonder eigen draaipunt blijft de overliggende greep staan.
  if (_omDraaipunt) {
    const _vast = houdDraaipuntVast(state.originalAnnotation, ann);
    // Via applyMove: een veelhoek met eigen hoekpunten schuift die mee.
    applyMove(ann, _vast.x - ann.x, _vast.y - ann.y);
  }

  redraw();
  // De pagina van het gebaar is uit beeld gescrold: niets om op te tekenen.
  if (!canvasCtx) return;

  if (state.lastSnapResult) {
    canvasCtx.save();
    applyToolTransform(canvasCtx);
    drawSnapIndicator(canvasCtx, state.lastSnapResult, resizeScale);
    canvasCtx.restore();
  }

  if (state._imageAlignGuides) {
    canvasCtx.save();
    applyToolTransform(canvasCtx);
    drawImageAlignGuides(canvasCtx, state._imageAlignGuides, resizeScale);
    canvasCtx.restore();
  }

  // ─── Grip-stretch tracking line + tooltip ──────────────────────────────
  // While dragging any grip-style handle, draw a 1 px dashed line from the
  // grip's original location (basePoint) to the current cursor position
  // (livePoint), plus a small "<length> < <angle>°" tooltip. Per the
  // grippoints design spec.
  {
    const basis = strekBasispunt(state.originalAnnotation, state.activeHandle);
    if (basis) {
      const bx = basis.x, by = basis.y;
      // Een zijde of een groep hoekpunten: tot waar die nu ligt, zodat de
      // lengte de verschuiving is; anders tot de cursor.
      const _schuif = _knopen || state.activeHandle.startsWith('edge_move_')
        ? gripVerplaatsPunten(state.originalAnnotation, ann, state.activeHandle)?.beweeg : null;
      const lx = _schuif ? _schuif.x : state.lastSnapResult ? state.lastSnapResult.x : coords.x;
      const ly = _schuif ? _schuif.y : state.lastSnapResult ? state.lastSnapResult.y : coords.y;
      const lineColor = ann.strokeColor || ann.color || ann.lineColor || '#0078d4';
      canvasCtx.save();
      applyToolTransform(canvasCtx);
      canvasCtx.strokeStyle = lineColor;
      canvasCtx.lineWidth = 1 / resizeScale;
      canvasCtx.setLineDash([4 / resizeScale, 4 / resizeScale]);
      canvasCtx.beginPath();
      canvasCtx.moveTo(bx, by);
      canvasCtx.lineTo(lx, ly);
      canvasCtx.stroke();
      canvasCtx.setLineDash([]);
      // Tooltip text "<length> < <angle>°" near cursor
      const dxT = lx - bx, dyT = ly - by;
      const len = Math.sqrt(dxT * dxT + dyT * dyT);
      const ang = Math.atan2(dyT, dxT) * 180 / Math.PI;
      // Lengte in de eenheid van de tekening, met de schaal halverwege de
      // meetlijn (zoals bij een maatlijn); zonder enige schaal in punten.
      const lenSchaal = findMeasureScale(ann.page ?? coords.pageNum, (bx + lx) / 2, (by + ly) / 2);
      const lenLabel = strekLengteTekst(len, lenSchaal, getActiveDocument());
      const label = `${lenLabel} < ${ang.toFixed(1)}°`;
      // Rechtop op het scherm, ook in een gedraaide weergave (#200).
      zetRechtopRond(canvasCtx, lx, ly);
      const fontPx = 11 / resizeScale;
      canvasCtx.font = `${fontPx}px sans-serif`;
      const textW = canvasCtx.measureText(label).width;
      const padTT = 3 / resizeScale;
      const tx = lx + 10 / resizeScale;
      const ty = ly - 10 / resizeScale - fontPx;
      canvasCtx.fillStyle = 'rgba(255, 255, 255, 0.95)';
      canvasCtx.fillRect(tx - padTT, ty - padTT, textW + padTT * 2, fontPx + padTT * 2);
      canvasCtx.strokeStyle = '#888';
      canvasCtx.lineWidth = 1 / resizeScale;
      canvasCtx.strokeRect(tx - padTT, ty - padTT, textW + padTT * 2, fontPx + padTT * 2);
      canvasCtx.fillStyle = '#000';
      canvasCtx.textBaseline = 'top';
      canvasCtx.fillText(label, tx, ty);
      canvasCtx.restore();
    }
  }

  // Draw alignment guides for polyline/polygon node dragging
  const h = state.activeHandle;
  if (typeof h === 'string' && h.startsWith('polyline_node_') && !h.includes('hole') && !_knopen && ann.points) {
    const nodeIdx = parseInt(h.split('_').pop(), 10);
    if (!isNaN(nodeIdx) && nodeIdx < ann.points.length) {
      canvasCtx.save();
      applyToolTransform(canvasCtx);
      // Een veelhoek (#622) op zijn hoekpunten zoals het scherm ze toont
      // (door het vak, gedraaid).
      const gidsVorm = isBewerkbareVeelhoek(ann) ? { points: veelhoekPuntenOpScherm(ann) } : ann;
      drawAlignmentGuides(canvasCtx, gidsVorm, nodeIdx, resizeScale);
      canvasCtx.restore();
    }
  }

  // Draw alignment guides for measureDistance leader handle dragging
  if (ann.type === 'measureDistance' && (h === 'leader_start' || h === 'leader_end')) {
    const dimPts = { points: [
      { x: ann.leaderStartX, y: ann.leaderStartY },
      { x: ann.leaderEndX, y: ann.leaderEndY },
    ]};
    const dragIdx = h === 'leader_start' ? 0 : 1;
    canvasCtx.save();
    applyToolTransform(canvasCtx);
    drawAlignmentGuides(canvasCtx, dimPts, dragIdx, resizeScale);
    canvasCtx.restore();
  }

  // Draw alignment guides for measureAngle node dragging
  if (ann.type === 'measureAngle' && typeof h === 'string' && h.startsWith('polyline_node_') && ann.point1 && ann.vertex && ann.point2) {
    const angleIdx = parseInt(h.split('_').pop(), 10);
    if (!isNaN(angleIdx) && angleIdx < 3) {
      const anglePts = { points: [ann.point1, ann.vertex, ann.point2] };
      canvasCtx.save();
      applyToolTransform(canvasCtx);
      drawAlignmentGuides(canvasCtx, anglePts, angleIdx, resizeScale);
      canvasCtx.restore();
    }
  }
}

// Shift tijdens verplaatsen: horizontaal of verticaal, gezien op het scherm.
function _rechteSleep(dx, dy) {
  return rechteVerplaatsing(dx, dy, paginaVectorNaarWeergave, weergaveVectorNaarPagina);
}

let _dragSnap = null;
function _clearDragSnap() {
  _dragSnap?.dispose();
  _dragSnap = null;
}

// Eén stap per beweging. De bestaande scroll- en viewportmeldingen herhalen
// die beweging zolang het beeld verschuift, ook bij een stilstaande muis.
function schuifBijKnipsel(e) {
  const bak = document.getElementById('pdf-container');
  if (!bak || !document.hasFocus() || e.pointerType === 'touch') return;
  const r = bak.getBoundingClientRect();
  if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) return;
  let dx = randStap(e.clientX, r.left, r.right);
  let dy = randStap(e.clientY, r.top, r.bottom);
  if (!dx && !dy) return;
  const doc = getActiveDocument();
  if (doc.viewMode === 'continuous' || !viewport.active || !doc.filePath) {
    bak.scrollBy(dx, dy);
    return;
  }
  const { w, h } = schermPaginaMaat();
  const { cssW, cssH } = viewportCanvasMaat();
  dx = begrensStap(dx, viewport.offsetX, w * viewport.zoom, cssW);
  dy = begrensStap(dy, viewport.offsetY, h * viewport.zoom, cssH);
  if (dx || dy) wielPanViewport(dx, dy, false);
}

function _handleDrag(ctx, e, coords) {
  const deltaX = coords.x - state.dragStartX;
  const deltaY = coords.y - state.dragStartY;

  // Deadzone: don't start moving until cursor exceeds 3 screen-pixels from click point
  const dragScale = getEffectiveScale();
  const deadzone = 3 / dragScale;
  if (!state._dragExitedDeadzone) {
    if (Math.abs(deltaX) < deadzone && Math.abs(deltaY) < deadzone) return;
    state._dragExitedDeadzone = true;
  }

  const _dDoc = getActiveDocument();
  const _dSel = _dDoc ? _dDoc.selectedAnnotations : [];
  if (_dSel.some(a => a.type === 'vectorSnippet')) schuifBijKnipsel(e);

  // Ctrl+drag copy: create clones on first meaningful move. Duplication
  // goes through the edit-ops primitive (cloneForInsert) — same identity
  // convention as CO and the array tool.
  // De sleep is hier de deadzone van 3 SCHERMpixels al voorbij; een extra
  // drempel van 2 paginapunten (128 px bij 6400 %) maakte het onmogelijk een
  // klein vormpje een klein stukje te kopiëren.
  if (state._ctrlDragCopy && !state._ctrlCopiesCreated) {
    _maakCtrlKopieen(_dDoc, _dSel);
  }

  // Re-read after potential copy (selectedAnnotations may have changed)
  const _dSel2 = _dDoc ? _dDoc.selectedAnnotations : [];

  // Image alignment snapping: when the moving selection is images only, nudge
  // the delta so the selection's edges/centres click onto other images'
  // edges/centres. Purely additive to the raw drag delta; falls through to the
  // unmodified delta when nothing is within tolerance.
  let adjDX = deltaX, adjDY = deltaY;
  // Shift houdt de verplaatsing horizontaal of verticaal (#1634). De andere as
  // blijft precies staan, dus daar mag ook geen snap overheen.
  if (e.shiftKey) ({ dx: adjDX, dy: adjDY } = _rechteSleep(deltaX, deltaY));
  state.lastSnapResult = null;
  publishInferenceOverlay(null);
  state._imageAlignGuides = null;
  if (state.preferences.enableImageAlignSnap && _dSel2.length > 0 &&
      _dSel2.every(a => a.type === 'image') && !e.shiftKey) {
    // Origin (pre-move) union bbox of the selection, from the captured originals.
    const origs = _dSel2.length === 1
      ? [state.originalAnnotation || state.originalAnnotations[0]]
      : state.originalAnnotations;
    const validOrigs = origs.filter(Boolean);
    if (validOrigs.length === _dSel2.length) {
      let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
      for (const o of validOrigs) {
        if (o.x < minX) minX = o.x;
        if (o.y < minY) minY = o.y;
        if (o.x + o.width > maxX) maxX = o.x + o.width;
        if (o.y + o.height > maxY) maxY = o.y + o.height;
      }
      const movingBox = { x: minX + deltaX, y: minY + deltaY, w: maxX - minX, h: maxY - minY };
      const excludeIds = new Set(_dSel2.map(a => a.id));
      const refs = collectImageAlignRefs(_dDoc?.annotations || [], coords.pageNum, excludeIds);
      const alignScale = getActiveDocument()?.scale || 1.5;
      const tol = (state.preferences.objectSnapRadius || 12) / alignScale;
      const snap = snapImageMove(movingBox, refs, tol);
      adjDX += snap.dx;
      adjDY += snap.dy;
      if (snap.guides.length > 0) {
        state._imageAlignGuides = snap.guides;
        state._imageAlignGuidesPage = coords.pageNum;
      }
    }
  } else if (!e.shiftKey && state.preferences.enableObjectSnap && _dSel2.length > 0) {
    const originals = _dSel2.length === 1
      ? [state.originalAnnotation || state.originalAnnotations[0]]
      : state.originalAnnotations;
    const page = _dSel2[0].page;
    // Do not infer across pages, including when a continuous-view drag leaves
    // the original canvas. The selection still belongs to its starting page.
    if (originals.every(Boolean) && originals.length === _dSel2.length &&
        _dSel2.every(a => a.page === page)) {
      const start = { x: state.dragStartX, y: state.dragStartY };
      _dragSnap ??= createAnnotationDragSnap({ annotations: _dDoc.annotations, originals, page, start });
      const snap = _dragSnap.snap(deltaX, deltaY, dragScale);
      adjDX = snap.dx;
      adjDY = snap.dy;
      state.lastSnapResult = snap.indicator;
      publishInferenceOverlay(buildInferenceOverlay(snap.inferred, {
        page, start, scale: dragScale, quarterTurn: isKwartslag(weergaveRotatie(_dDoc)),
      }));
    }
  }

  // Apply move to all selected annotations
  if (_dSel2.length > 1 && state.originalAnnotations.length > 0) {
    for (let i = 0; i < _dSel2.length; i++) {
      if (state.originalAnnotations[i]) {
        applyMove(_dSel2[i], adjDX, adjDY, state.originalAnnotations[i]);
      }
    }
  } else if (_dSel2.length === 1) {
    const ann = _dSel2[0];
    const orig = state.originalAnnotation || state.originalAnnotations[0];
    if (ann && orig) {
      applyMove(ann, adjDX, adjDY, orig);
    }
  }

  redraw();

  // Overlay the alignment guides after the redraw (same pattern as the resize
  // grip line — drawn straight onto the page canvas in app-space).
  if (state._imageAlignGuides && coords.canvasCtx) {
    const gScale = getEffectiveScale();
    coords.canvasCtx.save();
    applyToolTransform(coords.canvasCtx);
    drawImageAlignGuides(coords.canvasCtx, state._imageAlignGuides, gScale);
    coords.canvasCtx.restore();
  }
}

function _annotationChanged(oldState, newState) {
  const keys = new Set([...Object.keys(oldState), ...Object.keys(newState)]);
  for (const k of keys) {
    if (k === 'id') continue;
    const a = oldState[k], b = newState[k];
    if (a !== b && JSON.stringify(a) !== JSON.stringify(b)) return true;
  }
  return false;
}

// Maakt de Ctrl-kopieën van de huidige selectie: de originelen krijgen hun
// begintoestand terug, de kopieën worden de selectie (en het sleepdoel).
function _maakCtrlKopieen(doc, selected) {
  const originals = state.originalAnnotations;
  try {
    if (selected.length > 1) {
      for (let i = 0; i < selected.length; i++) {
        if (originals[i]) Object.assign(selected[i], cloneAnnotation(originals[i]));
      }
      const copies = originals.map(orig => {
        const copy = cloneForInsert(orig);
        if (doc) doc.annotations.push(copy);
        return copy;
      });
      if (doc) { doc.selectedAnnotations = copies; doc.selectedAnnotation = copies[0] || null; }
      state.originalAnnotations = copies.map(c => cloneAnnotation(c));
      state._ctrlCopiesCreated = true;
    } else if (selected.length === 1) {
      const ann = selected[0];
      const orig = state.originalAnnotation || originals[0];
      if (ann && orig) {
        Object.assign(ann, cloneAnnotation(orig));
        const copy = cloneForInsert(orig);
        if (doc) doc.annotations.push(copy);
        if (doc) { doc.selectedAnnotations = [copy]; doc.selectedAnnotation = copy; }
        state.originalAnnotation = cloneAnnotation(copy);
        state.originalAnnotations = [cloneAnnotation(copy)];
        state._ctrlCopiesCreated = true;
        showProperties(copy);
      }
    }
  } catch (err) {
    console.error('[dispatcher] copy error:', err);
  }
}

function _finishDragResize(ctx, e, coords) {
  const _fDoc = getActiveDocument();
  const _fSel = _fDoc ? _fDoc.selectedAnnotations : [];
  // Ctrl+klik op een geselecteerd object zónder te slepen: nieuwe instantie
  // op dezelfde plek, die meteen de selectie wordt. Ctrl+klik op een NIET
  // geselecteerd object blijft alleen aan de selectie toevoegen.
  let _fSelNa = _fSel;
  // Shift+klik zonder slepen op een geselecteerde annotatie haalt haar uit de
  // selectie; pas hier, zodat Shift+slepen haar kan verplaatsen (#1634).
  // Shift+klik op een hoekpunt wijst het aan of af (#1381). Gesleept aan een
  // hoekpunt dat niet aangewezen was: de aanwijzing vervalt.
  const _knoopKlik = state._shiftKnoopOp;
  state._shiftKnoopOp = null;
  if (_knoopKlik && _fSel.length === 1) {
    if (!state._dragExitedDeadzone) wisselHoekpunt(_fSel[0], _knoopKlik);
    else if (!gekozenHoekpunten(_fSel[0]).includes(_knoopKlik)) wisHoekpunten();
  }
  const _uitSelectie = state._shiftKlikOp && !state._dragExitedDeadzone ? state._shiftKlikOp : null;
  state._shiftKlikOp = null;
  if (state._ctrlDragCopy && !state._ctrlCopiesCreated && state._ctrlClickOpGeselecteerd) {
    _maakCtrlKopieen(_fDoc, _fSel);
    if (state._ctrlCopiesCreated) {
      // _maakCtrlKopieen vervangt doc.selectedAnnotations door een NIEUWE
      // array; _fSel wijst dan nog naar de originelen. Zonder deze herlezing
      // registreerde de undo-stap de originelen als "toegevoegd" en haalde
      // Ctrl+Z dus het verkeerde object weg.
      _fSelNa = _fDoc ? _fDoc.selectedAnnotations : [];
      // Klik zonder slepen: de kopie landt exact op het origineel en is dus
      // onzichtbaar — het voelt alsof er niets gebeurt. Zet hem een vaste
      // stap opzij (10 schermpixels, dus zoom-onafhankelijk).
      const _kStap = 10 / (_fDoc?.scale || 1.5);
      for (const kopie of _fSelNa) applyMove(kopie, _kStap, _kStap);
      state.originalAnnotations = _fSelNa.map(a => cloneAnnotation(a));
      state.originalAnnotation = _fSelNa.length === 1 ? cloneAnnotation(_fSelNa[0]) : null;
    }
  }
  state._ctrlClickOpGeselecteerd = false;
  if (state._ctrlDragCopy && state._ctrlCopiesCreated) {
    recordBulkAdd(_fSelNa);
    markDocumentModified();
  } else {
    const modifiedScaleBars = _fSel.filter(a => a.type === 'scaleBar');
    const hasScaleBarChange = modifiedScaleBars.length > 0;
    if (hasScaleBarChange) beginUndoTransaction();
    const upAnn = _fSel.length === 1 ? _fSel[0] : null;
    if (_fSel.length > 1 && state.originalAnnotations.length > 0) {
      // Only record if at least one annotation actually changed
      const anyChanged = _fSel.some((ann, i) =>
        state.originalAnnotations[i] && _annotationChanged(state.originalAnnotations[i], ann)
      );
      if (anyChanged) recordBulkModify(_fSel, state.originalAnnotations);
    } else if (state.originalAnnotation && upAnn) {
      // For edit-contour insert-vertex operations, the "true" before state is
      // _editContourBefore (pre-insert); originalAnnotation is post-insert and
      // is only used as the drag-math baseline.
      const beforeForUndo = state._editContourBefore || state.originalAnnotation;
      // Gekoppelde stramienuiteinden: de versleepte lijn en alle meegeschoven
      // lijnen in één ongedaan-stap. Eerst nog één keer bijwerken: een getypte
      // lengte (Enter) wijzigt de lijn na de laatste sleepbeweging.
      const meeSessie = state.isResizing ? _stramienMeeSessie() : null;
      if (meeSessie) _sleepStramienMee(upAnn);
      const meeStap = meeSessie ? meesleepWijzigingen(meeSessie, upAnn, beforeForUndo) : null;
      if (meeStap && meeStap.huidig.length > 1) {
        recordBulkModify(meeStap.huidig, meeStap.origineel);
      } else if (_annotationChanged(beforeForUndo, upAnn)) {
        recordModify(upAnn.id, beforeForUndo, upAnn);
      }
    }

    // If a scaleBar was modified, recalculate pixelsPerUnit from the new width,
    // sync doc.measureScale, and recalculate all measurement annotations.
    if (hasScaleBarChange) {
      const oldMeasureScale = _fDoc.measureScale == null
        ? _fDoc.measureScale
        : JSON.parse(JSON.stringify(_fDoc.measureScale));
      const measurements = _fDoc.annotations.filter(annotation =>
        ['measureDistance', 'measureArea', 'measurePerimeter', 'measureAngle'].includes(annotation.type)
      );
      const measurementOriginals = measurements.map(annotation => cloneAnnotation(annotation));
      for (const sb of modifiedScaleBars) {
        if (sb.totalUnits > 0) {
          sb.pixelsPerUnit = sb.width / sb.totalUnits;
        }
        syncDocScale(sb);
      }
      recalculateAllMeasurements();
      recordBulkModify(measurements, measurementOriginals);
      recordMeasureScale(oldMeasureScale, _fDoc.measureScale);
      endUndoTransaction();
    }
  }

  state.isDragging = false;
  state.isResizing = false;
  state.activeHandle = null;
  state._groepSleep = null;
  state._dragExitedDeadzone = false;
  _clearDragSnap();
  _stramienMee = null;
  state.originalAnnotation = null;
  state.originalAnnotations = [];
  state._ctrlDragCopy = false;
  state._ctrlCopiesCreated = false;
  state._editContourBefore = null;
  state.lastSnapResult = null;
  state._imageAlignGuides = null;
  state._imageAlignGuidesPage = null;
  state.dragCursor = null;
  stopGripLengteInvoer();
  // Cursor is reactive — clearing the drag flags above causes the cursor
  // module to recompute and revert to the appropriate hover/tool cursor.

  // Repaint once so any image-alignment guides that were showing during the
  // drag are cleared now that state._imageAlignGuides is null (the redraw pass
  // is what draws them, so it is also what removes them).
  redraw();

  if (_uitSelectie) {
    haalUitSelectie(_fDoc, _uitSelectie);
    _fSelNa = _fDoc ? _fDoc.selectedAnnotations : [];
    redraw();
    if (_fSelNa.length === 0) hideProperties();
  }
  if (_fSelNa.length === 1) showProperties(_fSelNa[0]);
  else if (_fSelNa.length > 1) showMultiSelectionProperties();
}

function _finishDrawing(ctx, e, coords) {
  // Generic drag-to-create finalization — used when tool doesn't handle onPointerUp
  const rawEndX = coords.x, rawEndY = coords.y;
  const drawDoc = getActiveDocument();
  const drawScale = drawDoc?.scale || 1.5;
  const endSnap = performSnap(rawEndX, rawEndY, drawDoc?.annotations || [], coords.pageNum, drawScale);
  const endX = endSnap.snapped ? endSnap.x : snapToGrid(rawEndX);
  const endY = endSnap.snapped ? endSnap.y : snapToGrid(rawEndY);
  state.lastSnapResult = null;
  state.isDrawing = false;
  clearPolarAnchor();

  const { createAnnotationFromTool } = ctx;
  const ann = createAnnotationFromTool(state.currentTool, state.startX, state.startY, endX, endY, e);
  if (ann) {
    if (drawDoc) drawDoc.annotations.push(ann);
    recordAdd(ann);
  }
  redraw();

  if (ann && ['textbox', 'callout'].includes(ann.type)) {
    // For text annotations, switch to select FIRST then start editing
    // (startTextEditing requires select tool active to receive keyboard input)
    if (drawDoc) { drawDoc.selectedAnnotations = [ann]; drawDoc.selectedAnnotation = ann; }
    showProperties(ann);
    import('./manager.js').then(m => {
      m.setTool('select');
      startTextEditing(ann, { nieuw: true });
    });
  } else {
    // Auto-reset to select tool for non-text annotations
    import('./manager.js').then(m => m.setTool('select'));
  }

  // Clear continuous mode state
  if (getActiveDocument()?.viewMode === 'continuous') {
    state.activeContinuousCanvas = null;
    state.activeContinuousPage = null;
  }
}
