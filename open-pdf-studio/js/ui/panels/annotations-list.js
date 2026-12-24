import { annotatieOnderwerp } from '../../annotations/onderwerp.js';
import { state, getActiveDocument, isSelected, getAnnotationBounds, addToSelection, removeFromSelection } from '../../core/state.js';
import i18next from '../../i18n/config.js';
import { statusKleur, statusNaam, statusLijst, vergelijkStatus, statusSleutelVan } from '../../review/status-sets.js';
import { getTypeDisplayName, getAnnotationDisplayName, createDateFormatter } from '../../utils/helpers.js';
import {
  withoutFoldedChildren, listPreview, expandCorrectionGroups, replaceParentOf,
} from '../../annotations/corrections/model.js';
import { showProperties, showMultiSelectionProperties } from './properties-panel.js';
import { goToPage } from '../../pdf/renderer.js';
import { viewport, markAnchored } from '../../pdf/pdf-viewport.js';
import { stopAlleWielScrollers } from '../../pdf/wiel-scroll.js';
import { scrollGedrag } from '../../core/vloeiend-scrollen.js';
import { redrawAnnotations } from '../../annotations/rendering.js';
import { paginaNaarWeergave } from '../../pdf/weergave-ruimte.js';
import { switchLeftPanelTab } from './left-panel.js';
import { lijstBereik } from './lijst-bereik.js';
import {
  filterOpmerkingen, sorteerOpmerkingen, auteursIn, typesIn, laatsteStatusAuteur,
} from '../../annotations/opmerkingen-overzicht.js';
import { listFilter, setFilterOptions } from '../../solid/stores/panels/annotationsStore.js';
import {
  leftPanelCollapsed, leftPanelActiveTab as activeTab,
  setAnnotationItems as setItems, setAnnotationCountText as setCountText,
  setAnnotationEmptyMessage as setEmptyMessage, annotationSortMode as sortMode,
  annotationFilterMode as filterMode, setAnnotationFilterMode as setFilterMode,
  isAnnotationStatusHidden,
  refreshAnnotationLayers,
} from '../../bridge.js';

// Statuskleur en -naam, ook voor eigen statussen (#1076, review/status-sets.js).
const eigenStatusLijst = () => statusLijst(state.preferences);
const tStatus = (sleutel) => i18next.t(sleutel, { ns: 'context' });
const statusTitel = (status, label) => statusNaam(status, eigenStatusLijst(), tStatus, label);

// Toggle annotations list panel visibility
export function toggleAnnotationsListPanel() {
  const isAnnotationsActive = activeTab() === 'annotations';

  if (isAnnotationsActive && !leftPanelCollapsed()) {
    // Already showing annotations and panel is expanded - switch to thumbnails
    switchLeftPanelTab('thumbnails');
  } else {
    // Switch to annotations tab (also expands if collapsed)
    switchLeftPanelTab('annotations');
  }
}

// Show annotations list panel
export function showAnnotationsListPanel() {
  switchLeftPanelTab('annotations');
}

// Hide annotations list panel
export function hideAnnotationsListPanel() {
  switchLeftPanelTab('thumbnails');
}

// The list is only built while it can be seen (#491). Every full redraw calls
// updateAnnotationsList; with the panel hidden that sorted, grouped and
// formatted every annotation and made the (always mounted) panel recreate all
// its rows, for nothing. A hidden list is marked stale instead and rebuilt as
// soon as it is shown (AnnotationsPanel calls refreshAnnotationsListIfStale).
let listStale = false;

function listVisible() {
  return activeTab() === 'annotations' && !leftPanelCollapsed();
}

/** Rebuild the list if an update came in while it was hidden. */
export function refreshAnnotationsListIfStale() {
  if (listStale && listVisible()) updateAnnotationsList();
}

// The rows of the previous build by key. A row whose content did not change
// is handed back as the same object, so the list component keeps its DOM row
// instead of recreating every row on each update (#491).
let previousItems = new Map();

function sameItem(a, b) {
  const keys = Object.keys(a);
  if (keys.length !== Object.keys(b).length) return false;
  for (const key of keys) if (a[key] !== b[key]) return false;
  return true;
}

// Update annotations list - pushes data to the Solid.js store
export function updateAnnotationsList(filterValue) {
  // Houd het "Zichtbaarheid Elementen"-paneel synchroon: dit is de canonieke
  // "annotatie-set gewijzigd"-aanroep (add/delete/doc-wissel), niet per frame.
  import('../../solid/stores/elementVisibilityStore.js')
    .then(m => m.refreshElementTypes())
    .catch(() => { /* store nog niet geladen */ });
  // Het lagenpaneel telt markeringen per laag (#468): zelfde aanleiding.
  refreshAnnotationLayers();

  // Use provided filter or fall back to stored filter mode
  if (filterValue !== undefined) {
    setFilterMode(filterValue);
  }
  if (!listVisible()) {
    listStale = true;
    return;
  }
  listStale = false;
  const activeFilter = filterValue !== undefined ? filterValue : filterMode();

  // Read annotations from the active document directly (bypass proxy getter caching)
  const doc = state.documents[state.activeDocumentIndex];
  const annotations = doc ? doc.annotations : [];

  // Filter annotations
  let filteredAnnotations = [...annotations];

  if (activeFilter === 'current') {
    filteredAnnotations = filteredAnnotations.filter(a => a.page === (doc ? doc.currentPage : 1));
  } else if (activeFilter !== 'all') {
    filteredAnnotations = filteredAnnotations.filter(a => a.type === activeFilter);
  }

  // Statusfilter (Tonen > Status): verberg annotaties waarvan de
  // review-status door de gebruiker is uitgevinkt. De berekening leeft op
  // ÉÉN plek (annotationsStore.isStatusHidden) zodat lijst en canvas (#333)
  // gegarandeerd hetzelfde filteren.
  filteredAnnotations = filteredAnnotations.filter(a => !isAnnotationStatusHidden(a));

  // Filterbalk van het overzicht (#383): auteur, soort, paginabereik en
  // datumbereik, over alle pagina's. De keuzes komen uit het hele document,
  // zodat een gekozen auteur in de lijst blijft staan als hij wegvalt.
  setFilterOptions({
    authors: auteursIn(annotations),
    types: typesIn(annotations, getTypeDisplayName),
  });
  filteredAnnotations = filterOpmerkingen(filteredAnnotations, listFilter());

  // Proefleescorrecties (#508): de doorhaling van een vervanging staat in de
  // regel van haar invoegteken, met de naam en voorvertoning van de correctie.
  const byId = new Map(annotations.map(a => [a.id, a]));
  filteredAnnotations = withoutFoldedChildren(filteredAnnotations, byId);

  // Update count text
  setCountText(`${filteredAnnotations.length} annotation${filteredAnnotations.length !== 1 ? 's' : ''}`);

  // Sort and group based on current sort mode
  const currentSort = sortMode();

  // De volgorde rekent op één plek (opmerkingen-overzicht.js), zodat lijst,
  // CSV en rapport dezelfde volgorde hebben.
  // Op status: de volgorde van de statussets, niet het alfabet (#1076).
  const statussen = eigenStatusLijst();
  const opStatus = (a, b) => vergelijkStatus(a, b, statussen);
  filteredAnnotations = sorteerOpmerkingen(filteredAnnotations, currentSort, { typeNaam: getTypeDisplayName, vergelijkStatus: opStatus });

  if (filteredAnnotations.length === 0) {
    setEmptyMessage('No annotations found');
    setItems([]);
    return;
  }

  // Clear empty message so the list renders
  setEmptyMessage('');

  // One date formatter and one selection set for the whole list, instead of
  // new locale formatters and a scan of the selection per annotation.
  const formatDate = createDateFormatter();
  const selected = new Set(doc ? doc.selectedAnnotations : []);
  const nextItems = new Map();
  const reuse = (key, item) => {
    if (nextItems.has(key)) return item; // a second row with the same id keeps its own object
    const previous = previousItems.get(key);
    const row = previous && sameItem(previous, item) ? previous : item;
    nextItems.set(key, row);
    return row;
  };

  const getLastStatusAuthor = laatsteStatusAuteur;


  // Group annotations based on sort mode
  const groups = {};
  filteredAnnotations.forEach(ann => {
    let groupKey;
    if (currentSort === 'type') {
      groupKey = ann.type;
    } else if (currentSort === 'author') {
      groupKey = ann.author || 'User';
    } else if (currentSort === 'modifiedDate') {
      const d = new Date(ann.modifiedAt);
      groupKey = isNaN(d.getTime()) ? 'Unknown' : d.toLocaleDateString();
    } else if (currentSort === 'creationDate') {
      const d = new Date(ann.createdAt);
      groupKey = isNaN(d.getTime()) ? 'Unknown' : d.toLocaleDateString();
    } else if (currentSort === 'color') {
      groupKey = ann.color || ann.strokeColor || '#000';
    } else if (currentSort === 'subject') {
      groupKey = annotatieOnderwerp(ann) || '(No Subject)';
    } else if (currentSort === 'status') {
      groupKey = statusSleutelVan(ann.status);
    } else if (currentSort === 'statusAndAuthor') {
      const s = statusSleutelVan(ann.status);
      const a = ann.author || 'User';
      groupKey = `${s}|${a}`;
    } else if (currentSort === 'lastStatusAuthor') {
      groupKey = getLastStatusAuthor(ann);
    } else {
      groupKey = ann.page;
    }
    if (!groups[groupKey]) groups[groupKey] = [];
    groups[groupKey].push(ann);
  });

  // Build flat items array for the store
  const flatItems = [];
  const groupKeys = Object.keys(groups);

  // Sort group keys
  if (currentSort === 'page') {
    groupKeys.sort((a, b) => a - b);
  } else if (currentSort === 'modifiedDate' || currentSort === 'creationDate') {
    // Keep insertion order (already sorted by date)
  } else if (currentSort === 'status') {
    groupKeys.sort(opStatus);
  } else if (currentSort === 'statusAndAuthor') {
    groupKeys.sort((a, b) => {
      const [sa, aa] = a.split('|');
      const [sb, ab] = b.split('|');
      return opStatus(sa, sb) || String(aa).localeCompare(String(ab));
    });
  } else {
    groupKeys.sort((a, b) => String(a).localeCompare(String(b)));
  }

  groupKeys.forEach(key => {
    // Header entry
    let headerLabel, headerColor;
    if (currentSort === 'type') {
      headerLabel = getTypeDisplayName(key);
    } else if (currentSort === 'color') {
      headerColor = key;
    } else if (currentSort === 'status') {
      headerLabel = statusTitel(key, groups[key][0]?.statusLabel);
    } else if (currentSort === 'statusAndAuthor') {
      const [s, a] = key.split('|');
      headerLabel = `${statusTitel(s, groups[key][0]?.statusLabel)} — ${a}`;
    } else if (currentSort === 'page') {
      // page number stored in item.page
    } else {
      headerLabel = key;
    }

    flatItems.push(reuse(`header:${key}`, {
      isHeader: true,
      groupKey: key,
      page: currentSort === 'page' ? parseInt(key) : null,
      headerLabel,
      headerColor,
      sortMode: currentSort
    }));

    // Annotation item entries
    groups[key].forEach(ann => {
      const hasStatus = statusSleutelVan(ann.status) !== 'none';
      const replyCount = (ann.replies && ann.replies.length) || 0;
      const preview = listPreview(ann, byId) || ann.text;

      flatItems.push(reuse(`annotation:${ann.id}`, {
        isHeader: false,
        groupKey: key,
        id: ann.id,
        page: ann.page,
        type: ann.type,
        typeLabel: getAnnotationDisplayName(ann, byId),
        color: ann.color || ann.strokeColor || '#000',
        text: preview ? preview.substring(0, 50) + (preview.length > 50 ? '...' : '') : null,
        meta: `[${ann.author || 'User'}] - ${formatDate(ann.modifiedAt)}`,
        statusColor: hasStatus ? statusKleur(ann.status, eigenStatusLijst()) : null,
        statusTitle: hasStatus ? statusTitel(ann.status, ann.statusLabel) : null,
        replyCount,
        selected: selected.has(ann)
      }));
    });
  });

  previousItems = nextItems;
  setItems(flatItems);
}

// Scroll the pdf-container viewport to center on the given annotation.
// Ook gebruikt door de plugin-API (focusAnnotation, #557).
export function scrollToAnnotation(annotation) {
  const bounds = getAnnotationBounds(annotation);
  if (!bounds) return;

  const doc = getActiveDocument();
  const scale = doc?.scale || 1.5;
  const pdfContainer = document.getElementById('pdf-container');
  if (!pdfContainer) return;

  // Het midden zoals het op het scherm ligt: bij een gedraaide weergave (#200)
  // staat het elders dan in de paginaruimte. Viewport en scrollcontainer
  // rekenen in de weergaveruimte.
  const midden = paginaNaarWeergave(annotation.page ?? doc?.currentPage ?? 1,
    bounds.x + bounds.width / 2, bounds.y + bounds.height / 2, doc);
  const centerX = midden.x * scale;
  const centerY = midden.y * scale;

  // Enkelpagina met de vector-viewport (issue #318): daar scrollt de
  // container NIET — het canvas staat vast en pannen/zoomen gebeurt via
  // viewport.offsetX/Y in de RAF-render. `pdfContainer.scrollTo()` verschoof
  // dan het vaste canvas-element zelf, waardoor de hele pagina uit beeld
  // verdween zodra een opmerking buiten het zichtbare deel lag. Centreer in
  // plaats daarvan de viewport op de annotatie.
  if (viewport.active && doc?.viewMode !== 'continuous') {
    const canvas = document.getElementById('pdf-canvas');
    if (!canvas) return;
    const dpr = window.devicePixelRatio || 1;
    const vpW = canvas.width / dpr;   // CSS-px
    const vpH = canvas.height / dpr;
    // De viewport rekent in de weergaveruimte (punten, oorsprong linksboven
    // van de getoonde, eventueel gedraaide pagina).
    const cx = midden.x;
    const cy = midden.y;
    stopAlleWielScrollers();
    viewport.offsetX = vpW / 2 - cx * viewport.zoom;
    viewport.offsetY = vpH / 2 - cy * viewport.zoom;
    // Door de gebruiker (indirect) gepositioneerd → niet automatisch her-fitten.
    markAnchored();
    viewport.dirty = true;
    return;
  }

  if (getActiveDocument()?.viewMode === 'continuous') {
    const pageWrapper = document.querySelector(`.page-wrapper[data-page="${annotation.page}"]`);
    if (!pageWrapper) return;
    const canvasContainer = pageWrapper.querySelector('.canvas-container-cont');
    if (!canvasContainer) return;

    const wrapperOffset = pageWrapper.offsetTop;
    const canvasOffset = canvasContainer.offsetTop;
    const scrollX = centerX - pdfContainer.clientWidth / 2;
    const scrollY = wrapperOffset + canvasOffset + centerY - pdfContainer.clientHeight / 2;
    // Een lopende wieluitloop zou deze vloeiende sprong afbreken (#522).
    stopAlleWielScrollers();
    pdfContainer.scrollTo({ left: Math.max(0, scrollX), top: Math.max(0, scrollY), behavior: scrollGedrag() });
  } else {
    const scrollX = centerX - pdfContainer.clientWidth / 2;
    const scrollY = centerY - pdfContainer.clientHeight / 2;
    stopAlleWielScrollers();
    pdfContainer.scrollTo({ left: Math.max(0, scrollX), top: Math.max(0, scrollY), behavior: scrollGedrag() });
  }
}

// Select an annotation item - navigates to its page and selects it
// When ctrlKey is true, toggles the annotation in/out of multi-selection.
// With `bereik` ({ items, collapsed }: Shift+click, #1603) the rows from the
// last clicked one up to this one are selected; with Ctrl as well they are
// added to the selection.
const bereikAnker = new WeakMap(); // document -> id of the last row clicked without Shift
export async function selectAnnotationItem(id, page, ctrlKey = false, bereik = null) {
  const selDoc = getActiveDocument();
  const annotation = (selDoc?.annotations || []).find(a => a.id === id);
  if (!annotation) return;
  const selDocPage = selDoc ? selDoc.currentPage : 1;
  // Een vervanging (#508) is één regel en één selectie: beide helften.
  let leden = expandCorrectionGroups(selDoc?.annotations, [annotation]);
  if (bereik) {
    const anker = bereikAnker.get(selDoc) ?? selDoc.selectedAnnotation?.id;
    const ids = new Set(lijstBereik(bereik.items, bereik.collapsed, anker, id));
    leden = expandCorrectionGroups(selDoc.annotations, selDoc.annotations.filter(a => ids.has(a.id)));
    if (!bereikAnker.has(selDoc)) bereikAnker.set(selDoc, anker ?? id);
  } else {
    bereikAnker.set(selDoc, id);
  }
  if (bereik && ctrlKey) {
    if (annotation.page !== selDocPage) await goToPage(annotation.page);
    for (const lid of leden) if (!isSelected(lid)) addToSelection(lid);
  } else if (ctrlKey) {
    if (isSelected(annotation)) {
      for (const lid of leden) removeFromSelection(lid);
    } else {
      if (annotation.page !== selDocPage) {
        await goToPage(annotation.page);
      }
      for (const lid of leden) addToSelection(lid);
    }
  } else {
    if (annotation.page !== selDocPage) {
      await goToPage(annotation.page);
    }
    const _selListDoc = getActiveDocument();
    const ouder = leden.length > 1 ? replaceParentOf(leden, _selListDoc?.annotations) : null;
    if (_selListDoc) { _selListDoc.selectedAnnotation = ouder || annotation; _selListDoc.selectedAnnotations = leden; }
  }

  redrawAnnotations();
  const _listDoc2 = getActiveDocument();
  const _listSel = _listDoc2 ? _listDoc2.selectedAnnotations : [];
  const _listOuder = _listSel.length > 1 ? replaceParentOf(_listSel, _listDoc2?.annotations) : null;
  if (_listOuder) {
    showProperties(_listOuder);
  } else if (_listSel.length > 1) {
    showMultiSelectionProperties();
  } else if (_listDoc2?.selectedAnnotation) {
    showProperties(_listDoc2.selectedAnnotation);
  }
  updateAnnotationsList();

  // Scroll to the annotation when selecting (not when Ctrl+deselecting)
  if (isSelected(annotation)) {
    setTimeout(() => scrollToAnnotation(annotation), 50);
  }
}

// Initialize annotations list panel (no-op, filter is handled by the component)
export function initAnnotationsList() {
}
