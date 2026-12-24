// Shortcuts for the items of the context menus (#1593): which menu, for what,
// and at which point. The click itself is in menu-opdracht.js.

import { state, getActiveDocument } from '../../core/state.js';
import {
  showAnnotationMenu, showMultiAnnotationMenu, showPageMenu, showTextSelectionMenu,
  showBookmarkMenu, showThumbnailMenu, hideMenu,
} from '../stores/contextMenuStore.js';
import { isPageSelected, selectPage } from '../stores/panels/thumbnailStore.js';
import { resolvePointerCoords } from '../../tools/tool-context.js';
import { typeLengthCursor } from '../../tools/type-length-input.js';
import { isProofreadingActive, voerTekstopdrachtUit } from '../../tools/proofreading-mode.js';
import { menuDoelBij } from '../../ui/chrome/context-menus.js';
import { updateStatusMessage } from '../../ui/chrome/status-bar.js';
import { heeftTekstselectie } from '../../ui/panels/bladwijzer-plek.js';
import { kiesbareStatussen, statusLijst, statusNaam } from '../../review/status-sets.js';
import { sneltoetsVersie, laadToolSetOpdrachten } from '../stores/keybindingStore.js';
import { sneltoetsen, zetStatusBron, toolSetSneltoetsenNodig } from '../../core/keybindings/app-shortcuts.js';
import i18next from '../../i18n/config.js';
import { createEffect, untrack } from 'solid-js';
import { zetMenuUitvoerder, zetMenuOmgeving, klikMenuItem, opdrachtNaam } from './menu-opdracht.js';

/** The selected annotations: the list, or the single one. */
function selectie() {
  const doc = getActiveDocument();
  if (doc?.selectedAnnotations?.length) return [...doc.selectedAnnotations];
  return doc?.selectedAnnotation ? [doc.selectedAnnotation] : [];
}

/** The part of the annotation under the cursor, as a right click there would give; null when it is elsewhere. */
async function deelOnderCursor(annotatie) {
  const doc = getActiveDocument();
  // The cursor is not on it: "Add Leader" then chooses the side itself.
  const geen = annotatie.type === 'textbox' || annotatie.type === 'callout'
    ? { kind: 'tekstkader', annotationId: annotatie.id, appX: NaN, appY: NaN, tol: 0 } : null;
  const pos = typeLengthCursor();
  const canvas = pos && document.elementFromPoint(pos.x, pos.y)?.closest?.('#annotation-canvas, .annotation-canvas');
  if (!canvas) return geen;
  const { x, y, pageNum } = resolvePointerCoords({ target: canvas, clientX: pos.x, clientY: pos.y });
  if (doc.viewMode === 'continuous' && pageNum) {
    if (pageNum !== annotatie.page) return geen;
    doc.currentPage = pageNum; // as the right click does
  }
  const doel = await menuDoelBij(x, y, doc);
  return doel.annotation?.id === annotatie.id ? doel.vertex : geen;
}

/** Put the menu up, click the item, and take the menu away; one task, so it is never drawn. */
export async function voerContextmenuOpdrachtUit(id, menu, menuEl) {
  // Not while something is being typed or drawn.
  if (state.isEditingText || state.pdfTextEditState || state.isDrawing) return { ok: false };
  // The proofreading mode (F2) has a text cursor and a selection of its own (#1416).
  if (menu === 'textSelection' && isProofreadingActive()) return { ok: voerTekstopdrachtUit(id.split('.').pop()) };
  if (menu === 'annotation') {
    const [annotatie] = selectie();
    const deel = await deelOnderCursor(annotatie);
    if (selectie()[0]?.id !== annotatie.id) return { ok: false };
    showAnnotationMenu(0, 0, annotatie, deel);
  } else if (menu === 'annotationMulti') {
    showMultiAnnotationMenu(0, 0, selectie().length);
  } else if (menu === 'thumbnail') {
    // The selected pages; without the current page among them, the current page.
    const pagina = getActiveDocument().currentPage;
    if (!isPageSelected(pagina)) selectPage(pagina);
    showThumbnailMenu(0, 0, pagina);
  } else {
    ({ page: showPageMenu, textSelection: showTextSelectionMenu, bookmark: showBookmarkMenu })[menu](0, 0);
  }
  try {
    return klikMenuItem(menuEl(), id);
  } finally {
    hideMenu();
  }
}

let _toolSets = null;
const laadToolSets = () => { _toolSets ??= laadToolSetOpdrachten(); };

/** ContextMenuHost (always mounted): connect the menus to the shortcuts. */
export function koppelMenuOpdrachten(voer) {
  for (const menu of ['annotation', 'annotationMulti', 'page', 'textSelection', 'bookmark', 'thumbnail']) {
    zetMenuUitvoerder(menu, voer);
  }
  const t = i18next.t.bind(i18next);
  zetMenuOmgeving({
    toestand: () => ({
      document: !!getActiveDocument()?.pdfDoc,
      aantal: selectie().length,
      tekst: isProofreadingActive() || !!state.textSelection?.blok || heeftTekstselectie(),
    }),
    meld: ({ command, reden }) => updateStatusMessage(
      reden || t('context:commandUnavailable', { command: opdrachtNaam(command, t, i18next.language), interpolation: { escapeValue: false } })),
  });
  // The status commands follow the statuses in the preferences.
  zetStatusBron(() => untrack(() => {
    const lijst = statusLijst(state.preferences);
    return kiesbareStatussen(lijst).map((s) => ({ key: s.key, naam: statusNaam(s.key, lijst, (k) => t(k, { ns: 'context' })) }));
  }));
  // A shortcut for a tool set item works before the panel was ever open (#1592).
  createEffect(() => { sneltoetsVersie(); if (untrack(toolSetSneltoetsenNodig)) laadToolSets(); });
  let vorige = null;
  createEffect(() => {
    const nu = JSON.stringify(statusLijst(state.preferences));
    if (vorige !== null && nu !== vorige) untrack(() => sneltoetsen.refresh());
    vorige = nu;
  });
}
