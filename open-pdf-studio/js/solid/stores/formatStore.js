import { effectiveBlendMode } from '../../annotations/blend-modes.js';
import { createSignal, createRoot, createEffect } from 'solid-js';
import { state, getActiveDocument } from '../../core/state.js';
import { recordPropertyChange, recordBulkModify } from '../../core/undo-manager.js';
import { cloneAnnotation } from '../../annotations/factory.js';
import { zetLijnkoppen, koppenVan, maatKoppen, maatKoppenVan } from '../../pdf/lijnkoppen.js';
import { getStyleMapping } from '../../core/stijl-mapping.js';
import { redrawAnnotations, redrawContinuous } from '../../annotations/rendering.js';
import { showProperties, showMultiSelectionProperties } from '../../ui/panels/properties-panel.js';
import { applyStampLineWidth, applyStampColor } from '../../annotations/stamp-line-width.js';
import { stampAppearanceSnapshot, syncStampAppearance } from '../../annotations/stamp-appearance-sync.js';
import {
  symbolInsertActive, symbolInsertDisplay, setSymbolInsertFormat, symbolInsertSupports,
} from '../../symbols/symbol-insert-format-store.js';
import {
  gereedschapMetOpmaak, gereedschapOndersteunt, leesGereedschapOpmaak,
  zetGereedschapOpmaak, stijlTypeVanGereedschap, gereedschapKanZonderRand, geldigeLettergrootte,
} from '../../tools/gereedschap-opmaak.js';
import { heeftVulDekking, vulDekking } from '../../annotations/vul-dekking.js';
import { kanZonderRand, hasStroke } from '../../annotations/fill-utils.js';
import { GEEN_RAND, herstelRand } from '../../annotations/randstijl.js';
import { canApplyLineStyle } from '../../annotations/geometric-line-styles.js';

// Een symbool (SVG-stempel) wordt als raster getekend: kleur en lijndikte
// moeten na de wijziging de SVG in, anders heeft de werkbalk geen effect (#398).
const STAMP_HOOKS = { applyStampLineWidth, applyStampColor };

function applyFnToAnnotation(ann, applyFn) {
  const before = stampAppearanceSnapshot(ann);
  applyFn(ann);
  syncStampAppearance(ann, before, STAMP_HOOKS);
}

// Format property signals
const [textColor, setTextColor] = createSignal('#000000');
const [hasTextColor, setHasTextColor] = createSignal(false);
// Lettergrootte (pt) van een tekstvak of callout (#1370): de selectie, of het
// volgende object van het tekstgereedschap. Alleen in gebruik als
// hasTextColor() (dezelfde doelen).
const [fontSize, setFontSize] = createSignal(14);
// Kan de omtrek van het doel weg ("geen rand", #1370)? Tekstvak, callout,
// rechthoek, ellips ... wel; een lijn of pijl niet (fill-utils.js).
const [kanGeenRand, setKanGeenRand] = createSignal(false);
const [fillColor, setFillColor] = createSignal('#ffffff');
const [strokeColor, setStrokeColor] = createSignal('#000000');
const [fmtLineWidth, setFmtLineWidth] = createSignal(1);
const [opacity, setOpacity] = createSignal(100);
// Aparte dekking voor de vulling (#685), in procenten, en of het doel die
// kent (rechthoek, ellips, veelhoek, wolk).
const [fillOpacity, setFillOpacity] = createSignal(100);
const [aparteVulDekking, setAparteVulDekking] = createSignal(false);
const [borderStyle, setBorderStyle] = createSignal('solid');
const [blendMode, setBlendMode] = createSignal('normal');
const [arrowStart, setArrowStart] = createSignal('none');
const [arrowEnd, setArrowEnd] = createSignal('open');
const [hasFill, setHasFill] = createSignal(false);
const [hasSelection, setHasSelection] = createSignal(false);
const [isLocked, setIsLocked] = createSignal(false);
const [annotationType, setAnnotationType] = createSignal('');
// True when exactly one editable symbol-stamp (carries stampSvg) is selected —
// drives the contextual "Edit Type" affordance in the Format tab.
const [isSingleSymbolStamp, setIsSingleSymbolStamp] = createSignal(false);

// Style gallery definitions
export const STYLE_DEFS = {
  'red':            { strokeColor: '#ff0000', color: '#ff0000', fillColor: null, borderStyle: 'solid' },
  'purple':         { strokeColor: '#800080', color: '#800080', fillColor: null, borderStyle: 'solid' },
  'indigo':         { strokeColor: '#4b0082', color: '#4b0082', fillColor: null, borderStyle: 'solid' },
  'blue':           { strokeColor: '#0066cc', color: '#0066cc', fillColor: null, borderStyle: 'solid' },
  'green':          { strokeColor: '#008000', color: '#008000', fillColor: null, borderStyle: 'solid' },
  'yellow':         { strokeColor: '#e6a817', color: '#e6a817', fillColor: null, borderStyle: 'solid' },
  'black':          { strokeColor: '#000000', color: '#000000', fillColor: null, borderStyle: 'solid' },
  'red-cloudy':     { strokeColor: '#ff0000', color: '#ff0000', fillColor: 'rgba(255,0,0,0.08)', borderStyle: 'solid' },
  'purple-cloudy':  { strokeColor: '#800080', color: '#800080', fillColor: 'rgba(128,0,128,0.08)', borderStyle: 'solid' },
  'indigo-cloudy':  { strokeColor: '#7b68ee', color: '#7b68ee', fillColor: 'rgba(123,104,238,0.15)', borderStyle: 'solid' },
};

function redraw() {
  if (getActiveDocument()?.viewMode === 'continuous') {
    redrawContinuous();
  } else {
    redrawAnnotations();
  }
}

// Apply a property change to all selected annotations with single undo
export function applyToSelected(applyFn) {
  const _fmtDoc = getActiveDocument();
  const selected = _fmtDoc ? _fmtDoc.selectedAnnotations : [];
  if (!selected || selected.length === 0) return;

  if (selected.length === 1) {
    const ann = selected[0];
    if (ann.locked) return;
    recordPropertyChange(ann);
    applyFnToAnnotation(ann, applyFn);
    ann.modifiedAt = new Date().toISOString();
    showProperties(ann);
  } else {
    const originals = selected.map(a => cloneAnnotation(a));
    for (const ann of selected) {
      if (ann.locked) continue;
      applyFnToAnnotation(ann, applyFn);
      ann.modifiedAt = new Date().toISOString();
    }
    recordBulkModify(selected, originals);
    showMultiSelectionProperties();
  }
  redraw();
}

// Invoegmodus voor symbolen (#587): de werkbalk toont de opmaak voor de
// VOLGENDE plaatsingen — de gekozen waarde, anders de eigen opmaak van het
// gekozen symbool. Een automatisch geselecteerd, net geplaatst symbool telt
// hier niet; dat behoudt zijn eigen opmaak.
function syncFromSymbolInsert(selectedAnnotations) {
  const d = symbolInsertDisplay();
  setHasSelection(!!selectedAnnotations && selectedAnnotations.length > 0);
  setIsSingleSymbolStamp(false);
  setIsLocked(false);
  setAnnotationType('symbolInsert');
  setHasTextColor(false);
  setKanGeenRand(false);
  setFillColor('#ffffff');
  setHasFill(false);
  setStrokeColor(d.strokeColor);
  setFmtLineWidth(d.lineWidth);
  setOpacity(d.opacity);
  setAparteVulDekking(false);
  setBorderStyle('solid');
  setBlendMode(d.blendMode);
}

/**
 * Een optie van de werkbalk instellen voor de volgende plaatsingen tijdens
 * het invoegen van symbolen. Raakt geen enkel bestaand symbool.
 */
export function setSymbolInsertOption(patch) {
  setSymbolInsertFormat(patch);
  syncFromSymbolInsert(getActiveDocument()?.selectedAnnotations || []);
}

// ── Opmaak van het actieve tekengereedschap (#668) ─────────────────────────
// Zonder selectie en buiten de invoegmodus voor symbolen werkt de werkbalk
// (en kleur/breedte in het lint) op de VOLGENDE annotatie van het actieve
// tekengereedschap: de stijlvoorkeuren van dat gereedschap. Die blijven
// staan voor het volgende object van hetzelfde gereedschap.

/**
 * Reactief: het tekengereedschap waarvan de werkbalk nu de opmaak instelt,
 * of null (er is iets geselecteerd, er worden symbolen ingevoegd, of het
 * gereedschap heeft geen instelbare stijl).
 */
export function gereedschapOpmaakDoel() {
  if (symbolInsertActive()) return null;
  const doc = getActiveDocument();
  if (!doc) return null;
  return gereedschapMetOpmaak(state.currentTool, doc.selectedAnnotations?.length || 0);
}

/**
 * Reactief: waar de werkbalk nu op werkt: 'symbool' (de invoegsessie),
 * 'selectie', 'gereedschap' (het volgende object van het actieve
 * tekengereedschap) of null (nergens op).
 */
export function opmaakDoel() {
  if (symbolInsertActive()) return 'symbool';
  if ((getActiveDocument()?.selectedAnnotations?.length || 0) > 0) return 'selectie';
  return gereedschapOpmaakDoel() ? 'gereedschap' : null;
}

/** Reactief: stelt de werkbalk de opmaak in van wat nog geplaatst wordt? */
export function opmaakVoorNieuw() {
  const doel = opmaakDoel();
  return doel === 'symbool' || doel === 'gereedschap';
}

/** Reactief: kan de werkbalk deze optie nu instellen? */
export function opmaakOndersteunt(key) {
  switch (opmaakDoel()) {
    case 'symbool': return symbolInsertSupports(key);
    case 'gereedschap': return gereedschapOndersteunt(state.currentTool, key);
    case 'selectie': return true;
    default: return false;
  }
}

function syncFromGereedschap(tool) {
  const o = leesGereedschapOpmaak(state.preferences, tool);
  if (!o) return;
  setHasSelection(false);
  setIsSingleSymbolStamp(false);
  setIsLocked(false);
  setAnnotationType(stijlTypeVanGereedschap(tool) || '');
  setHasTextColor(gereedschapOndersteunt(tool, 'textColor'));
  setTextColor(o.textColor);
  setFontSize(o.fontSize);
  setKanGeenRand(gereedschapKanZonderRand(tool));
  setFillColor(o.fillColor || '#ffffff');
  setHasFill(!!o.fillColor);
  setStrokeColor(o.strokeColor);
  setFmtLineWidth(o.lineWidth);
  setOpacity(o.opacity);
  setFillOpacity(o.fillOpacity);
  setAparteVulDekking(gereedschapOndersteunt(tool, 'fillOpacity'));
  setBorderStyle(o.borderStyle);
  setBlendMode('normal');
  setArrowStart(o.startHead);
  setArrowEnd(o.endHead);
}

// Voorkeuren één keer bewaren na een reeks wijzigingen (een schuif of een
// kleurkiezer geeft er veel achter elkaar); de waarde zelf geldt meteen.
let _bewaarTimer = null;
function bewaarVoorkeurenStraks() {
  if (_bewaarTimer) clearTimeout(_bewaarTimer);
  _bewaarTimer = setTimeout(() => {
    _bewaarTimer = null;
    import('../../core/preferences.js')
      .then((m) => m.savePreferences())
      .catch(() => { /* de waarde staat al in state.preferences */ });
  }, 300);
}

// Het eigenschappenpaneel toont bij een actief gereedschap een kopie van zijn
// standaardstijl ('__tool-defaults__') en schrijft die bij een wijziging
// helemaal terug. Na een wijziging via de werkbalk moet die kopie dus mee,
// anders zet de volgende paneelwijziging de oude waarde terug.
function vernieuwPaneelStandaarden(tool) {
  import('./propertiesStore.js').then((m) => {
    if (m.getCurrentAnnotation?.()?.id !== '__tool-defaults__') return;
    m.showToolDefaults(tool, {}, () => state.currentTool === tool);
  }).catch(() => { /* paneel nog niet geladen */ });
}

function zetGereedschapOpmaakEnBewaar(tool, patch) {
  if (!zetGereedschapOpmaak(state.preferences, tool, patch)) return;
  syncFromGereedschap(tool);
  bewaarVoorkeurenStraks();
  vernieuwPaneelStandaarden(tool);
}

/**
 * Start- of eindkop (`kant`: 'startHead' | 'endHead') uit het lint. Op een
 * pijl, callout of tekstvak met aanhaallijnen, en op een geselecteerde maat
 * of omtrek (#1443): dezelfde toewijzing als het eigenschappenpaneel, in één
 * ongedaan-stap. Bij een maat of omtrek wordt de kop ook de standaard voor de
 * volgende van dat soort (voorkeuren measureDistStartHead enz.).
 */
export function zetLijnkop(kant, kop) {
  const geselecteerd = opmaakDoel() === 'selectie'
    ? [...(getActiveDocument()?.selectedAnnotations || [])] : [];
  zetOpmaak({ [kant]: kop }, ann => { if (zetLijnkoppen(ann) || maatKoppen(ann)) ann[kant] = kop; });
  const typen = new Set(geselecteerd.filter(a => maatKoppen(a) && !a.locked).map(a => a.type));
  let veranderd = false;
  for (const type of typen) {
    const m = getStyleMapping(type);
    if (!m || !m[kant]) continue;
    const sleutel = m.prefix + m[kant];
    if (state.preferences[sleutel] !== kop) { state.preferences[sleutel] = kop; veranderd = true; }
  }
  if (veranderd) bewaarVoorkeurenStraks();
}

/**
 * Eén optie van de werkbalk (of van kleur/breedte in het lint) instellen op
 * wat er nu het doel is: de invoegsessie van symbolen, het volgende object
 * van het actieve tekengereedschap, of de selectie (`applyFn`, met undo).
 * `patch` gebruikt de namen van de werkbalk: strokeColor, lineWidth, opacity
 * (0..1), fillOpacity (0..1), blendMode, borderStyle, fillColor (null = geen),
 * startHead, endHead, textColor, fontSize (pt); strokeColor 'none' = geen rand.
 */
export function zetOpmaak(patch, applyFn) {
  switch (opmaakDoel()) {
    case 'symbool':
      setSymbolInsertOption(patch);
      return;
    case 'gereedschap':
      zetGereedschapOpmaakEnBewaar(state.currentTool, patch);
      return;
    case 'selectie':
      applyToSelected(applyFn);
      syncFormatStore(getActiveDocument()?.selectedAnnotations || []);
      return;
    default:
      // Geen doel: niets geselecteerd en geen gereedschap met een stijl.
      break;
  }
}

// De werkbalk volgt de voorkeuren van het gereedschap ook als ze elders
// veranderen (eigenschappenpaneel, voorkeurenvenster). Pas na het laden van
// alle modules, zodat de import-kringloop via bridge.ts geen rol speelt.
queueMicrotask(() => createRoot(() => {
  createEffect(() => {
    const tool = gereedschapOpmaakDoel();
    if (tool) syncFromGereedschap(tool);
  });
}));

export function setFormatTextColor(color) {
  if (!hasTextColor()) return;
  zetOpmaak({ textColor: color }, ann => {
    ann.textColor = color;
    import('../../tools/text-editing.js').then(m => m.werkEditorStijlBij(ann));
  });
}

/**
 * Lettergrootte in punten (#1370) voor de selectie (tekstvakken en callouts)
 * of het volgende object van het tekstgereedschap. Hele punten, zoals het
 * eigenschappenpaneel; een open editor neemt de grootte meteen over.
 */
export function setFormatFontSize(waarde) {
  if (!hasTextColor()) return;
  const grootte = geldigeLettergrootte(waarde);
  if (grootte === null) return;
  zetOpmaak({ fontSize: grootte }, ann => {
    if (ann.type !== 'textbox' && ann.type !== 'callout') return;
    ann.fontSize = grootte;
    import('../../tools/text-editing.js').then(m => m.werkEditorStijlBij(ann));
  });
}

/**
 * "Geen rand" (#1370): de omtrek van de selectie of van het volgende object
 * van het gereedschap weg, zoals "Geen" bij de randkleur in het
 * eigenschappenpaneel. De eigen kleur (.color) blijft: daarin tekenen
 * aanhaallijn, kruis en maatlabel. De saver schrijft zo'n vorm met /BS /W 0
 * en zonder randkleur.
 */
export function setFormatNoStroke() {
  if (!kanGeenRand()) return;
  zetOpmaak({ strokeColor: 'none' }, ann => {
    if (kanZonderRand(ann.type)) ann.strokeColor = 'none';
  });
}

/**
 * A choice from the border style list: a line type, or 'none' (#1626), which
 * is the same as "no border" at the stroke colour. Choosing a line type for a
 * shape without a border brings the border back in the same undo step.
 */
export function setFormatBorderStyle(stijl) {
  if (stijl === GEEN_RAND) { setFormatNoStroke(); return; }
  const patch = { borderStyle: stijl };
  if (kanGeenRand() && !hasStroke(strokeColor())) patch.strokeColor = '#000000';
  zetOpmaak(patch, ann => {
    if (!canApplyLineStyle(ann.type, stijl)) return;
    ann.borderStyle = stijl;
    herstelRand(ann);
  });
}

// Sync format store from selected annotations
export function syncFormatStore(selectedAnnotations) {
  if (symbolInsertActive()) {
    syncFromSymbolInsert(selectedAnnotations);
    return;
  }
  if (!selectedAnnotations || selectedAnnotations.length === 0) {
    const tool = gereedschapOpmaakDoel();
    if (tool) {
      syncFromGereedschap(tool);
      return;
    }
    setHasSelection(false);
    setHasTextColor(false);
    setKanGeenRand(false);
    setIsSingleSymbolStamp(false);
    setAparteVulDekking(false);
    return;
  }

  setHasSelection(true);
  const ann = selectedAnnotations[0];
  setIsSingleSymbolStamp(
    selectedAnnotations.length === 1 &&
    ann.type === 'stamp' &&
    !!(ann.stampSvg || ann.stampBaseSvg)
  );
  const locked = selectedAnnotations.some(a => a.locked);
  setIsLocked(locked);
  setAnnotationType(ann.type || '');
  setHasTextColor(selectedAnnotations.every(a => a.type === 'textbox' || a.type === 'callout'));
  setTextColor(ann.textColor || '#000000');
  setFontSize(geldigeLettergrootte(ann.fontSize) ?? 14);
  setKanGeenRand(selectedAnnotations.every(a => kanZonderRand(a.type)));

  const fc = ann.fillColor || '#ffffff';
  setFillColor(fc);
  setHasFill(!!ann.fillColor);

  const sc = ann.strokeColor || ann.color || '#000000';
  setStrokeColor(sc);

  const lw = ann.lineWidth !== undefined ? ann.lineWidth : 1;
  setFmtLineWidth(lw);

  const op = ann.opacity !== undefined ? Math.round(ann.opacity * 100) : 100;
  setOpacity(op);
  setFillOpacity(Math.round(vulDekking(ann) * 100));
  setAparteVulDekking(selectedAnnotations.every(a => heeftVulDekking(a.type)));

  setBorderStyle(ann.borderStyle || 'solid');
  setBlendMode(effectiveBlendMode(ann));

  // Pijl, gebogen pijl, callout (#612) en tekstvak met aanhaallijnen (#1349):
  // de koppen zoals het scherm ze tekent.
  if (zetLijnkoppen(ann)) {
    const koppen = koppenVan(ann);
    setArrowStart(koppen.startHead);
    setArrowEnd(koppen.endHead);
  } else if (maatKoppen(ann)) {
    // Maatlijn en omtrek (#1443): hun eigen koppen.
    const koppen = maatKoppenVan(ann);
    setArrowStart(koppen.startHead);
    setArrowEnd(koppen.endHead);
  }
}

export {
  textColor, hasTextColor,
  fontSize, kanGeenRand,
  fillColor, setFillColor,
  strokeColor, setStrokeColor,
  fmtLineWidth, setFmtLineWidth,
  opacity, setOpacity,
  fillOpacity, setFillOpacity,
  aparteVulDekking, setAparteVulDekking,
  borderStyle, setBorderStyle,
  blendMode, setBlendMode,
  arrowStart, setArrowStart,
  arrowEnd, setArrowEnd,
  hasFill, setHasFill,
  hasSelection, setHasSelection,
  isLocked, setIsLocked,
  annotationType, setAnnotationType,
  isSingleSymbolStamp, setIsSingleSymbolStamp
};
