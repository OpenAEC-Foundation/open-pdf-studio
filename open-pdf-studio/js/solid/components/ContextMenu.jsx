import { canEditAreaVertex, applyAreaVertexEdit } from '../../tools/area-vertex-editing.js';
import { createEffect, createMemo, onMount, onCleanup, Show, Switch, Match, For } from 'solid-js';
import { showConfirm } from '../../ui/chrome/confirm-dialog.js';
import {
  visible, menuType, position, targetAnnotation, multiSelectCount, targetPage, hideMenu, vertexContext
} from '../stores/contextMenuStore.js';
import {
  openPopupIcon, hidePopupIcon, resetPopupIcon, cutIcon, copyIcon, pasteIcon,
  deleteIcon, flattenIcon, addReplyIcon, lockedIcon, unlockedIcon, markedIcon, printableIcon,
  statusIcon, reviewHistoryIcon, layerIcon, arrangeIcon, flipLineIcon,
  convertMeasurementIcon, convertPolylineIcon, convertPolygonIcon,
  styleToolsIcon, exportIcon, propertiesIcon, transformIcon, duplicateIcon,
  bookmarkIcon, stickyNoteIcon, imageIcon, qrCodeIcon, handToolIcon,
  snapshotIcon, selectTextPageIcon, zoomIcon, pageCutIcon, pageCopyIcon,
  pagePasteIcon, pageDeleteIcon, selectAllIcon, deselectIcon, goToIcon,
  printIcon, findIcon, searchIcon,
  bringToFrontSvg, sendToBackSvg, bringForwardSvg, sendBackwardSvg,
  rotateLeftSvg, rotateRightSvg, flipHorizontalSvg, flipVerticalSvg
} from '../data/contextMenuIcons.js';

import { state, getActiveDocument, clearSelection, isSelected } from '../../core/state.js';
import { markeerKleur } from '../../text/tekst-markeren.js';
import { showProperties, hideProperties } from '../../ui/panels/properties-panel.js';
import { selecteerRuimteVanTag } from '../../plattegrond/ruimte-selectie.js';
import { redrawAnnotations, redrawContinuous } from '../../annotations/rendering.js';
import { copyAnnotation, copyAnnotations, pasteFromClipboard, pasteAnnotationsInPlace, duplicateAnnotation } from '../../annotations/clipboard.js';
import { cloneAnnotation } from '../../annotations/factory.js';
import { voegVeelhoekHoekpuntIn } from '../../annotations/veelhoek-punten.js';
import {
  pasPadToe, isKrommeZijde, zetZijdeKrom, voegKnoopIn, verwijderKnoop, minKnopen,
} from '../../annotations/curve-shape.js';
import { commitAnnotationMutation, deleteAnnotationsWithUndo } from '../../annotations/mutations.js';
import { expandCorrectionGroups } from '../../annotations/corrections/model.js';
import { recordModify, recordBulkModify } from '../../core/undo-manager.js';
import { bringToFront, sendToBack, bringForward, sendBackward, rotateAnnotation, flipHorizontal, flipVertical } from '../../annotations/z-order.js';
import { startTextEditing } from '../../tools/text-editing.js';
import { openStickyPopup, closeStickyPopup } from '../stores/stickyNotePopupStore.js';
import { createTextMarkupAnnotation, createCalloutFromSelection } from '../../text/text-markup.js';
import { setAsDefaultStyle, applyDefaultStyle } from '../../core/preferences.js';
import { canSaveToToolSet, saveAnnotationToToolSet } from '../stores/toolSetsStore.js';
import { toolSetsIcon as toolSetsMenuIcon } from '../data/contextMenuIcons.js';
import { setTool } from '../../tools/manager.js';
import { alignAnnotations } from '../../annotations/smart-guides.js';
import { fitBoxToText, tekstkadersInSelectie } from '../../annotations/alignment.js';
import {
  resolveSysteem, paneelKey, setPaneelType, addSparing, rotToRaster,
  buildSysteemraster,
} from '../../annotations/systeemraster.js';
import { systeemrasterBuildOpts } from '../../annotations/systeemraster-scale.js';
import { joinToegestaan, zetJoin, dichtstbijzijndEind, hoekTrimPlan, pasTrimToe } from '../../annotations/wand-join.js';
import { wallHalfWidthPx } from '../../annotations/rendering/walls.js';
import { dichtstbijzijndUiteinde } from '../../annotations/stramien-koppeling.js';
import { stramienSlotStatus, schakelStramienSlot, slotLabelSleutel } from '../../annotations/stramien-slot.js';
import { createDefaultPaneelTypen } from '../../annotations/systeem-typen.js';
import { getSysteemTypeById } from '../../annotations/systeem-typen-registry.js';
import { getSelectedText, clearTextSelection } from '../../text/text-selection.js';
import { kopieerAlsTabel } from '../../text/blok-selectie-dom.js';
import { heeftTekstselectie } from '../../ui/panels/bladwijzer-plek.js';
import { isPdfAReadOnly } from '../../pdf/loader.js';
import { leiderWeigering, leiderAantal, leiderOmTeVerwijderen } from '../../annotations/leider-bewerken.js';
import { leiderZijde } from '../../annotations/callout-draaien.js';
import { leiderToevoegenOpKlik, leiderVerwijderenOpKlik, leiderZijdeKiezen } from '../../annotations/leider-menu.js';
import { showCalibrationDialog, herberekenVlakMaat } from '../../annotations/measurement.js';
import { openDialog } from '../stores/dialogStore.js';
import { getSelectedPagesArray, formatPageRangeString, selectAllPages, clearPageSelection } from '../stores/panels/thumbnailStore.js';
import { hiddenStatuses, toggleHiddenStatus } from '../stores/panels/annotationsStore.js';
import { layersVersion, moveAnnotationsToAnnotationLayer } from '../stores/annotationLayersStore.js';
import { layerRows, layerOf } from '../../annotations/annotatie-lagen.js';
import { useTranslation } from '../../i18n/useTranslation.js';
import i18next from '../../i18n/config.js';
import { tree as bookmarkTree, selectedIds as bookmarkSelectedIds, toolbarDisabled as bookmarkToolbarDisabled } from '../stores/panels/bookmarksStore.js';
import { inspringDoel, kanUitspringen } from '../../ui/panels/bladwijzer-boom.js';
import { BLADWIJZER_KLEUREN, kleurLabelSleutel, stijlVanSelectie } from '../../ui/panels/bladwijzer-stijl.js';
import { gevelPreset } from '../../gevelelement/herkenning.js';
import { paneelTypenVoor, typeNaam } from '../../gevelelement/catalogus.js';
import { indeling, veldBij, voegStijlToe, verwijderStijl, wisselPaneel } from '../../gevelelement/indeling.js';
import { pasToe, zetInWand } from '../../gevelelement/app-bewerking.js';
import { updateStatusMessage } from '../../ui/chrome/status-bar.js';
import {
  revealInFileManager,
  revealInFileManagerLabelKey,
  canRevealInFileManager,
} from '../../core/file-manager-reveal.js';
import { sneltoetsVoor } from '../stores/keybindingStore.js';
import { titleWithShortcut } from '../../core/keybindings/labels.js';
import { plaatsSubmenuVan } from './contextmenu-plaatsen.js';
import { setStatusWithHistory } from '../../review/status-history.js';
import { kiesbareStatussen, filterStatussen, statusNaam, statusLijst } from '../../review/status-sets.js';

function redraw() {
  if (getActiveDocument()?.viewMode === 'continuous') {
    redrawContinuous();
  } else {
    redrawAnnotations();
  }
}

// `cmd` is the command of the item (core/keybindings/menu-commands.js): a
// shortcut for that command clicks this item (menu-opdracht.js), and the item
// shows the shortcut.
function MenuItem(props) {
  const shortcut = () => sneltoetsVoor(props.cmd) || props.shortcut;
  const handleClick = (e) => {
    if (props.disabled) return;
    e.stopPropagation();
    hideMenu();
    if (props.onClick) props.onClick();
  };

  return (
    <div
      data-cmd={props.cmd}
      class={`context-menu-item${props.disabled ? ' disabled' : ''}${props.checkbox ? ' context-menu-checkbox' : ''}${props.checked ? ' checked' : ''}`}
      title={props.title}
      onClick={handleClick}
    >
      <span class="context-menu-icon" innerHTML={props.icon || ''} />
      <span class="context-menu-label">{props.label}</span>
      <Show when={shortcut()}>
        <span class="context-menu-shortcut">{shortcut()}</span>
      </Show>
      <Show when={props.checkbox}>
        <span class="context-menu-check">{props.checked ? '\u2713' : ''}</span>
      </Show>
    </div>
  );
}

function Separator() {
  return <div class="context-menu-separator" />;
}

function plaatsSubmenu(e) {
  plaatsSubmenuVan(e.currentTarget);
}

function Submenu(props) {
  return (
    <div class={`context-menu-item context-menu-submenu${props.disabled ? ' disabled' : ''}`} onMouseEnter={plaatsSubmenu}>
      <span class="context-menu-icon" innerHTML={props.icon || ''} />
      <span class="context-menu-label">{props.label}</span>
      <span class="context-menu-arrow">{'\u25B6'}</span>
      <div class="context-menu-submenu-content">
        {props.children}
      </div>
    </div>
  );
}

// "Laag:" met de lagen van het document (#468). Het vinkje staat bij de laag
// van de markering(en); een klik verplaatst ze daarheen (één undo-stap). Bij
// markeringen op verschillende lagen staat er geen waarde en geen vinkje.
function LayerSubmenu(props) {
  const { t } = useTranslation('context');
  const { t: tRibbon } = useTranslation('ribbon');
  const anns = () => (props.annotations() || []).filter(Boolean);
  const rijen = () => {
    layersVersion();
    return layerRows(getActiveDocument(), tRibbon('annotationLayers.defaultName'));
  };
  const gedeeldeLaag = () => {
    const doc = getActiveDocument();
    const ids = new Set(anns().map((a) => layerOf(doc, a).id));
    return ids.size === 1 ? [...ids][0] : null;
  };
  const waarde = () => rijen().find((r) => r.id === gedeeldeLaag())?.name || '';
  return (
    <Submenu icon={layerIcon} label={<>{t('annotation.layer')} <span class="context-menu-value">{waarde()}</span></>}
      disabled={anns().length === 0}>
      <For each={rijen()}>
        {(r) => (
          <MenuItem label={r.name} checkbox={true} checked={r.id === gedeeldeLaag()}
            onClick={() => moveAnnotationsToAnnotationLayer(anns(), r.id)} />
        )}
      </For>
    </Submenu>
  );
}

function ArrangeButton(props) {
  const handleClick = (e) => {
    e.stopPropagation();
    hideMenu();
    if (props.onClick) props.onClick();
  };
  return (
    <button class="arrange-icon-btn" data-cmd={props.cmd} title={titleWithShortcut(props.title, sneltoetsVoor(props.cmd))} onClick={handleClick}>
      <span innerHTML={props.svg} />
    </button>
  );
}

function AnnotationMenuContent() {
  const { t } = useTranslation('context');
  const { t: tCommon } = useTranslation('common');
  const ann = () => targetAnnotation();
  const isLocked = () => ann()?.locked || false;
  // Knippen, verwijderen en platmaken nemen bij een vervanging (#508) de andere
  // helft mee: vergrendeld als een van beide helften vergrendeld is.
  const isPaarVergrendeld = () => { const a = ann(); return !!a && expandCorrectionGroups(getActiveDocument()?.annotations, [a]).some(x => x.locked); };
  const isLineType = () => ['line', 'arrow'].includes(ann()?.type);
  const isMeasureDistance = () => ann()?.type === 'measureDistance';
  const isMeasureArea = () => ann()?.type === 'measureArea' || ann()?.type === 'filledArea';
  // "Remove Leader": the leader under the right click, or the only one.
  const kanLeiderVerwijderen = () => {
    const a = ann();
    if (!a || leiderWeigering(a, 'verwijderen')) return false;
    const v = vertexContext();
    const op = v?.kind === 'tekstkader' && v.annotationId === a.id;
    return !!leiderOmTeVerwijderen(a, op ? v.appX : NaN, op ? v.appY : NaN, op ? v.tol : 0);
  };
  // Wand (#476): het uiteinde bij de rechtsklik. Zonder klikpunt (menu via
  // een ander pad geopend) geen join-schakelaar — dan is niet duidelijk welk
  // uiteinde bedoeld is.
  const wandEind = () => {
    const a = ann();
    const v = vertexContext();
    if (a?.type !== 'wall' || v?.kind !== 'wand' || v.annotationId !== a.id) return null;
    return dichtstbijzijndEind(a, { x: v.appX, y: v.appY });
  };

  // De vaste en de eigen statussen (#1076, review/status-sets.js), opnieuw
  // opgebouwd bij elk openen van het menu.
  const statusItems = () => kiesbareStatussen(statusLijst(state.preferences)).map((s) => ({
    key: s.key, label: () => statusNaam(s.key, statusLijst(state.preferences), t),
  }));
  // Het filter kent ook wat er verder in het document staat: een andere set,
  // een verwijderde status of een status uit een ander programma.
  const statusFilterItems = () => {
    const anns = getActiveDocument()?.annotations || [];
    const labels = new Map(anns.filter((a) => a?.statusLabel).map((a) => [String(a.status).toLowerCase(), a.statusLabel]));
    return filterStatussen(statusLijst(state.preferences), anns.map((a) => a?.status)).map((key) => ({
      key, label: () => statusNaam(key, statusLijst(state.preferences), t, labels.get(key)),
    }));
  };

  // Edit-contour vertex actions — only shown when right-clicking a vertex/edge
  // handle of the annotation that's currently in edit-contour mode.
  const renderVertexActions = () => {
    const v = vertexContext();
    const a = ann();
    if (!v || !a || a.id !== v.annotationId) return null;
    if (v.kind === 'areaVertex' || v.kind === 'areaEdge') {
      return <>
        <MenuItem cmd={v.kind === 'areaVertex' ? 'menu:annotation.deleteVertex' : 'menu:annotation.insertVertex'} icon={v.kind === 'areaVertex' ? deleteIcon : undefined}
          label={t(v.kind === 'areaVertex' ? 'contextMenu.deleteVertex' : 'contextMenu.insertVertex')}
          disabled={!canEditAreaVertex(a, v)} onClick={() => {
            if (applyAreaVertexEdit(a, v)) { redraw(); showProperties(a); }
            hideMenu();
          }} />
        <Separator />
      </>;
    }
    // Wand-context draagt alleen het klikpunt (zie wandEind hieronder).
    if (v.kind === 'wand' || v.kind === 'tekstkader') return null;
    // Veelhoek (#622): rechtsklik op een hoekpunt haalt het weg (er blijven
    // er minstens drie), op een zijde komt er een hoekpunt bij, op de plek
    // van de klik.
    if (v.kind === 'veelhoekHoek' || v.kind === 'veelhoekZijde') {
      // Ook de polylijn (#1169); een zijde kan daarnaast een kromme worden
      // (en terug). De bewerkingen staan in curve-shape.js.
      const pasToe = (nieuw, hint = false) => {
        if (nieuw) {
          const before = cloneAnnotation(a);
          pasPadToe(a, nieuw);
          a.modifiedAt = new Date().toISOString();
          recordModify(a.id, before, cloneAnnotation(a));
          redraw();
          showProperties(a);
          if (hint) updateStatusMessage(t('contextMenu.curveHint'), 8000);
        }
        hideMenu();
      };
      const krom = v.kind === 'veelhoekZijde' && isKrommeZijde(a, v.edgeIndex);
      return (
        <>
          <Show when={v.kind === 'veelhoekHoek'}>
            <MenuItem cmd="menu:annotation.deleteVertex" icon={deleteIcon} label={t('contextMenu.deleteVertex') || 'Delete vertex'}
              disabled={isLocked() || !((a.points?.length || 0) > minKnopen(a))}
              onClick={() => pasToe(verwijderKnoop(a, v.nodeIndex))} />
          </Show>
          <Show when={v.kind === 'veelhoekZijde'}>
            <MenuItem cmd="menu:annotation.insertVertex" label={t('contextMenu.insertVertex') || 'Insert vertex here'}
              disabled={isLocked()}
              onClick={() => pasToe(a.type === 'polygon'
                ? voegVeelhoekHoekpuntIn(a, v.edgeIndex, v.punt)
                : voegKnoopIn(a, v.edgeIndex, v.t))} />
            <MenuItem cmd="menu:annotation.toggleCurve" label={t(krom ? 'contextMenu.convertToStraight' : 'contextMenu.convertToCurve')}
              disabled={isLocked()}
              onClick={() => pasToe(zetZijdeKrom(a, v.edgeIndex, !krom), !krom)} />
          </Show>
          <Separator />
        </>
      );
    }
    // Systeem-paneel (rechtsklik op een cel van een systeemraster/-plafond):
    // paneeltype direct wisselen — het ASSORTIMENT komt als data van het
    // systeemtype (typeDef.paneelTypen) — of het paneel vervangen door een
    // COMPONENT uit de symbolenbibliotheek. Zelfde kern-helpers als het
    // eigenschappenpaneel.
    // "Sparing toevoegen" — voor elke klik binnen een systeem (paneel- of
    // systeem-context): rechthoekige sparing van 600×600 mm gecentreerd op
    // de klikpositie; regime volgt de sparingsregels van het type.
    const sparingToevoegen = (v.kind === 'paneel' || v.kind === 'systeem')
      && Number.isFinite(v.appX) ? () => {
        try {
          const before = cloneAnnotation(a);
          const geom = buildSysteemraster(a, systeemrasterBuildOpts(a));
          if (!geom) { hideMenu(); return; }
          const q = rotToRaster(geom.rot, { x: v.appX, y: v.appY });
          const k = geom.pxPerMm;
          const sp = addSparing(a, {
            xMm: (q.x - geom.rasterAabb.x) / k - 300,
            yMm: (q.y - geom.rasterAabb.y) / k - 300,
            bMm: 600, hMm: 600,
          });
          a.modifiedAt = new Date().toISOString();
          recordModify(a.id, before, cloneAnnotation(a));
          const d = getActiveDocument();
          if (d) { d.selectedAnnotations = [a]; d.selectedAnnotation = a; }
          if (sp) {
            a.selectedSub = { kind: 'sparing', id: sp.id, xMm: sp.xMm, yMm: sp.yMm,
              bMm: sp.bMm, hMm: sp.hMm };
          }
          showProperties(a);
          redraw();
        } catch (err) { console.error('[contextmenu] sparing toevoegen', err); }
        hideMenu();
      } : null;
    // Gevelelement (vliesgevel/kozijn): stijl hier toevoegen, dichtstbijzijnde
    // stijl verwijderen, paneel van het aangeklikte veld wisselen, en een los
    // getekend element in de wand eronder zetten. Elke keuze is één
    // ongedaan-stap (app-bewerking.js).
    if (v.kind === 'gevelelement') {
      const presetId = gevelPreset(a);
      if (!presetId) return null;
      const lay = indeling(a.params, presetId);
      const u = Number.isFinite(v.uMm) ? v.uMm : null;
      const sub = v.onderdeel;
      const laatste = lay.stijlen.length - 1;
      const veldIndex = sub?.soort === 'paneel' ? sub.index : (u !== null ? veldBij(lay, u) : -1);
      let stijlIndex = sub?.soort === 'stijl' && sub.index > 0 && sub.index < laatste ? sub.index : -1;
      if (stijlIndex < 0 && u !== null) {
        let beste = Infinity;
        for (const st of lay.stijlen.slice(1, laatste)) {
          const d = Math.abs(st.posMm - u);
          if (d < beste) { beste = d; stijlIndex = st.index; }
        }
      }
      const huidig = lay.velden[veldIndex]?.paneel?.type;
      const meld = (r) => {
        if (r && !r.ok) {
          try { updateStatusMessage(`${t('gevelelement.editRefused')}: ${r.error}`); } catch (_) { /* optioneel */ }
        }
        hideMenu();
      };
      return (
        <>
          <MenuItem cmd="menu:annotation.addMullion" label={t('gevelelement.addMullionHere')} disabled={isLocked() || u === null}
            onClick={() => meld(pasToe(a, (p, id) => voegStijlToe(p, id, u),
              { onderdeel: (r) => ({ soort: 'stijl', index: r.index }) }))} />
          <MenuItem cmd="menu:annotation.removeMullion" label={t('gevelelement.removeMullion')} disabled={isLocked() || stijlIndex < 0}
            onClick={() => meld(pasToe(a, (p, id) => verwijderStijl(p, id, stijlIndex),
              { onderdeel: { soort: 'paneel', index: stijlIndex - 1 } }))} />
          <Show when={veldIndex >= 0}>
            <For each={paneelTypenVoor(presetId)}>{(pt) => (
              <MenuItem label={t('gevelelement.panelItem', { name: typeNaam(pt, i18next.language) })}
                checkbox checked={huidig === pt.id} disabled={isLocked()}
                onClick={() => meld(pasToe(a, (p, id) => wisselPaneel(p, id, veldIndex, pt.id),
                  { onderdeel: { soort: 'paneel', index: veldIndex } }))} />
            )}</For>
          </Show>
          <Show when={!a.params?.host}>
            <MenuItem cmd="menu:annotation.placeInWall" label={t('gevelelement.placeInWall')} disabled={isLocked()}
              onClick={() => {
                const r = zetInWand(a);
                if (!r.ok && r.error === 'no wall under the element') {
                  try { updateStatusMessage(t('gevelelement.noHostWall')); } catch (_) { /* optioneel */ }
                  hideMenu();
                  return;
                }
                meld(r);
              }} />
          </Show>
          <Separator />
        </>
      );
    }
    // Stramienlijn: koppeling van het uiteinde het dichtst bij de klik los
    // zetten of weer vastzetten (zelfde schakelaar als het slotje).
    if (v.kind === 'stramien') {
      if (!Number.isFinite(v.appX)) return null;
      const eind = dichtstbijzijndUiteinde(a, { x: v.appX, y: v.appY });
      const status = stramienSlotStatus(a, eind);
      if (!status) return null;
      return (
        <>
          <MenuItem cmd="menu:annotation.toggleGridEndLock" icon={status === 'dicht' ? unlockedIcon : lockedIcon}
            label={t(slotLabelSleutel(status))}
            disabled={isLocked()}
            onClick={() => schakelStramienSlot(a, eind, status !== 'dicht')} />
          <Separator />
        </>
      );
    }
    if (v.kind === 'systeem') {
      return (
        <>
          <MenuItem cmd="menu:annotation.addOpening" label="Sparing toevoegen" onClick={sparingToevoegen} />
          <Separator />
        </>
      );
    }
    if (v.kind === 'paneel') {
      const rawOv = resolveSysteem(a).layers[0].panels[paneelKey(v.ix, v.iy)];
      const huidig = !rawOv ? 'tegel' : (typeof rawOv === 'string' ? rawOv : 'component');
      const zet = (type) => {
        const before = cloneAnnotation(a);
        setPaneelType(a, v.ix, v.iy, type);
        a.selectedSub = { kind: 'paneel', ix: v.ix, iy: v.iy };
        a.modifiedAt = new Date().toISOString();
        recordModify(a.id, before, cloneAnnotation(a));
        redraw();
        hideMenu();
      };
      const assortiment = getSysteemTypeById(a.systeemTypeId)?.paneelTypen
        || createDefaultPaneelTypen();
      const anderComponent = () => {
        // Paneel selecteren zodat de kiezer (via updateAnnotProp) op het
        // juiste sub-element schrijft, dan de kiezer openen.
        const d = getActiveDocument();
        if (d) { d.selectedAnnotations = [a]; d.selectedAnnotation = a; }
        a.selectedSub = { kind: 'paneel', ix: v.ix, iy: v.iy };
        showProperties(a);
        openDialog('systeem-paneel-component');
        hideMenu();
      };
      return (
        <>
          {assortiment.map((pt) => (
            <MenuItem label={`Paneel: ${pt.naam}`} checkbox checked={huidig === pt.id}
              onClick={() => zet(pt.id)} />
          ))}
          <MenuItem cmd="menu:annotation.otherPanelComponent" label={huidig === 'component'
            ? `Ander component… (nu: ${rawOv?.naam || rawOv?.symbolId})`
            : 'Ander component…'}
            checkbox checked={huidig === 'component'}
            onClick={anderComponent} />
          <Show when={sparingToevoegen}>
            <MenuItem cmd="menu:annotation.addOpening" label="Sparing toevoegen" onClick={sparingToevoegen} />
          </Show>
          <Separator />
        </>
      );
    }
    const isVertex = v.kind === 'vertex';
    const isEdge = v.kind === 'edge';
    const deleteLabel = t('contextMenu.deleteVertex') || 'Delete vertex';
    const insertLabel = t('contextMenu.insertVertex') || 'Insert vertex here';
    const toArcLabel = t('contextMenu.convertToArc') || 'Convert to arc';
    const toLineLabel = t('contextMenu.convertToLine') || 'Convert to line';
    // The vertex's `arc` flag determines the segment ENDING at this vertex
    // (i.e. previous vertex -> this vertex). See arcControlPoint() in
    // js/annotations/measurement.js.
    let clickedVertex = null;
    if (isVertex) {
      if (v.holeIndex != null && Array.isArray(a.holes) && a.holes[v.holeIndex]) {
        clickedVertex = a.holes[v.holeIndex][v.nodeIndex];
      } else if (Array.isArray(a.points)) {
        clickedVertex = a.points[v.nodeIndex];
      }
    }
    const isArcVertex = !!(clickedVertex && clickedVertex.arc);
    const handleDelete = () => {
      const before = cloneAnnotation(a);
      let ok = false;
      if (v.holeIndex != null && Array.isArray(a.holes) && a.holes[v.holeIndex]) {
        const hole = a.holes[v.holeIndex];
        if (hole.length > 3) { hole.splice(v.nodeIndex, 1); ok = true; }
      } else if (Array.isArray(a.points) && a.points.length > 3) {
        a.points.splice(v.nodeIndex, 1);
        ok = true;
      }
      if (ok) {
        a.modifiedAt = new Date().toISOString();
        recordModify(a.id, before, cloneAnnotation(a));
        redraw();
      }
      hideMenu();
    };
    const handleInsert = () => {
      const before = cloneAnnotation(a);
      const ei = v.edgeIndex;
      if (v.holeIndex != null && Array.isArray(a.holes) && a.holes[v.holeIndex]) {
        const hole = a.holes[v.holeIndex];
        if (ei >= 0 && ei < hole.length) {
          const p1 = hole[ei], p2 = hole[(ei + 1) % hole.length];
          hole.splice(ei + 1, 0, { x: (p1.x + p2.x) / 2, y: (p1.y + p2.y) / 2 });
        }
      } else if (Array.isArray(a.points) && ei >= 0 && ei < a.points.length) {
        const p1 = a.points[ei], p2 = a.points[(ei + 1) % a.points.length];
        a.points.splice(ei + 1, 0, { x: (p1.x + p2.x) / 2, y: (p1.y + p2.y) / 2 });
      }
      a.modifiedAt = new Date().toISOString();
      recordModify(a.id, before, cloneAnnotation(a));
      redraw();
      hideMenu();
    };
    const handleConvert = () => {
      if (!clickedVertex) { hideMenu(); return; }
      const before = cloneAnnotation(a);
      if (clickedVertex.arc) {
        clickedVertex.arc = false;
        delete clickedVertex.bulge;
      } else {
        clickedVertex.arc = true;
        clickedVertex.bulge = 0.5;
      }
      a.modifiedAt = new Date().toISOString();
      recordModify(a.id, before, cloneAnnotation(a));
      redraw();
      hideMenu();
    };
    return (
      <>
        <Show when={isVertex}>
          <MenuItem cmd="menu:annotation.deleteVertex" icon={deleteIcon} label={deleteLabel} onClick={handleDelete} />
          <MenuItem cmd="menu:annotation.toggleArc" label={isArcVertex ? toLineLabel : toArcLabel} onClick={handleConvert} />
        </Show>
        <Show when={isEdge}>
          <MenuItem cmd="menu:annotation.insertVertex" label={insertLabel} onClick={handleInsert} />
        </Show>
        <Separator />
      </>
    );
  };

  return (
    <>
      {renderVertexActions()}
      <MenuItem cmd="menu:annotation.openPopUpNote" icon={openPopupIcon} label={t('annotation.openPopUpNote')} onClick={() => {
        const a = ann();
        if (a) openStickyPopup(a);
      }} />
      <MenuItem cmd="menu:annotation.hidePopUpNote" icon={hidePopupIcon} label={t('annotation.hidePopUpNote')} onClick={() => {
        const a = ann();
        if (a) closeStickyPopup(a.id);
      }} />
      <MenuItem cmd="menu:annotation.resetPopUpLocation" icon={resetPopupIcon} label={t('annotation.resetPopUpLocation')} onClick={() => {
        const a = ann();
        if (a) {
          commitAnnotationMutation(a, annotation => {
            annotation.popupX = undefined;
            annotation.popupY = undefined;
          });
          // Re-open if currently open
          closeStickyPopup(a.id);
          openStickyPopup(a);
        }
      }} />

      <Separator />

      <Show when={['textbox', 'callout'].includes(ann()?.type)}>
        <MenuItem cmd="menu:annotation.editText" label={t('annotation.editText')} disabled={isLocked()} onClick={() => startTextEditing(ann())} />
        <MenuItem cmd="ribbon:#arr-fit-text-box" label={t('annotation.fitBoxToText')} disabled={isLocked()} onClick={() => {
          const a = ann();
          if (!a) return;
          if (fitBoxToText([a]) && getActiveDocument()?.selectedAnnotation === a) showProperties(a);
        }} />
        <Separator />
      </Show>

      <Show when={['textbox', 'callout'].includes(ann()?.type)}>
        {/* The click point (vertexContext) tells the side of "Add Leader" and
            the leader of "Remove Leader"; locked or rotated boxes: disabled. */}
        <MenuItem cmd="menu:annotation.addLeader" label={t('annotation.addLeader')}
          disabled={!!leiderWeigering(ann(), 'toevoegen')}
          onClick={async () => {
            const a = ann();
            const v = vertexContext();
            const klik = v?.kind === 'tekstkader' && v.annotationId === a?.id ? { x: v.appX, y: v.appY } : null;
            if (!a || await leiderToevoegenOpKlik(a, klik) === null) return;
            const d = getActiveDocument();
            if (d) { d.selectedAnnotations = [a]; d.selectedAnnotation = a; }
            showProperties(a);
            redraw();
          }} />
        <Show when={leiderAantal(ann()) > 0}>
          <MenuItem cmd="menu:annotation.removeLeader" label={t('annotation.removeLeader')}
            disabled={!kanLeiderVerwijderen()}
            onClick={() => {
              const a = ann();
              const v = vertexContext();
              if (!a || v?.kind !== 'tekstkader') return;
              if (leiderVerwijderenOpKlik(a, { x: v.appX, y: v.appY }, v.tol) === null) return;
              const d = getActiveDocument();
              if (d) { d.selectedAnnotations = [a]; d.selectedAnnotation = a; }
              showProperties(a);
              redraw();
            }} />
        </Show>
        <Show when={ann()?.type === 'callout'}>
          <Submenu label={t('annotation.leaderSide')} disabled={isLocked()}>
            <For each={['auto', 'left', 'right', 'top', 'bottom']}>
              {(z) => (
                <MenuItem cmd={`menu:annotation.leaderSide.${z}`} label={t('annotation.leaderSide' + z[0].toUpperCase() + z.slice(1))}
                  checkbox checked={leiderZijde(ann()) === z}
                  onClick={() => {
                    const a = ann();
                    if (!a) return;
                    leiderZijdeKiezen(a, z);
                    if (getActiveDocument()?.selectedAnnotation === a) showProperties(a);
                    redraw();
                  }} />
              )}
            </For>
          </Submenu>
        </Show>
        <Separator />
      </Show>

      <Show when={wandEind()}>
        {/* wandEind() leest het klikpunt (vertexContext, bij elke
            rechtsklik nieuw), zodat het label na een wissel klopt. */}
        <MenuItem cmd="menu:annotation.toggleWallJoin"
          label={joinToegestaan(ann(), wandEind())
            ? t('annotation.wallJoinDisallow')
            : t('annotation.wallJoinAllow')}
          disabled={isLocked()}
          onClick={() => {
            const a = ann();
            const eind = wandEind();
            if (!a || !eind) return;
            const nu = joinToegestaan(a, eind);
            // Eén ongedaan-stap; de partnerwand leest de vlag bij het
            // hertekenen, dus hij hoeft zelf niet te veranderen.
            commitAnnotationMutation(a, (w) => zetJoin(w, eind, !nu));
            if (getActiveDocument()?.selectedAnnotation === a) showProperties(a);
            redraw();
          }}
        />
        <Separator />
      </Show>

      <MenuItem cmd="edit.cut" icon={cutIcon} label={tCommon('cut')} shortcut={sneltoetsVoor('edit.cut')} disabled={isPaarVergrendeld()} onClick={() => {
        const a = ann();
        const doc = getActiveDocument();
        // Een vervanging (#508) wordt in haar geheel geknipt.
        const weg = expandCorrectionGroups(doc?.annotations, [a]);
        if (weg.length > 1) copyAnnotations(weg);
        else copyAnnotation(a);
        deleteAnnotationsWithUndo(doc, weg);
        hideProperties();
        redraw();
      }} />
      <MenuItem cmd="edit.copy" icon={copyIcon} label={tCommon('copy')} shortcut={sneltoetsVoor('edit.copy')} onClick={() => copyAnnotation(ann())} />
      <MenuItem cmd="edit.paste" icon={pasteIcon} label={tCommon('paste')} shortcut={sneltoetsVoor('edit.paste')} onClick={() => pasteFromClipboard()} />
      <MenuItem cmd="edit.pasteInPlace" icon={pasteIcon} label={tCommon('pasteInPlace')} shortcut={sneltoetsVoor('edit.pasteInPlace')} onClick={() => pasteAnnotationsInPlace()} />
      <MenuItem cmd="menu:annotation.applyToPages" label={t('annotation.applyToPages')} disabled={(getActiveDocument()?.pdfDoc?.numPages || 1) < 2} onClick={() => openApplyToPages()} />

      <Separator />

      <Show when={ann()?.type === 'viewport'}>
        <Separator />
        <MenuItem cmd="menu:annotation.editViewportScale" label={t('annotation.editViewportScale') || 'Edit Viewport Scale'} onClick={() => {
          const a = ann();
          if (a) {
            import('../stores/dialogStore.js').then(m => m.openDialog('viewport-scale', {
              annotationId: a.id,
              pageNum: a.page,
            }));
          }
        }} />
        <Separator />
      </Show>

      <MenuItem cmd="edit.delete" icon={deleteIcon} label={tCommon('delete')} shortcut={sneltoetsVoor('edit.delete')} disabled={isPaarVergrendeld()} onClick={async () => {
        const a = ann();
        const confirmed = await showConfirm({
          title: t('deleteAnnotation.title'),
          message: t('deleteAnnotation.confirmSingle'),
          preferenceKey: 'confirmBeforeDelete'
        });
        if (confirmed) {
          // Een vervanging (#508) gaat in haar geheel, met één ongedaan-stap.
          deleteAnnotationsWithUndo(getActiveDocument(), [a]);
          hideProperties();
          redraw();
        }
      }} />
      <MenuItem cmd="menu:annotation.flatten" icon={flattenIcon} label={tCommon('flatten')} disabled={isPaarVergrendeld()} onClick={() => {
        const a = ann();
        if (a) {
          commitAnnotationMutation(a, annotation => { annotation.flattened = true; });
          redraw();
        }
      }} />

      <Separator />

      <MenuItem cmd="menu:annotation.addReply" icon={addReplyIcon} label={t('annotation.addReply')} onClick={() => {
        const a = ann();
        if (a) {
          commitAnnotationMutation(a, annotation => {
            if (!annotation.replies) annotation.replies = [];
            annotation.replies.push({ author: state.preferences?.author || 'User', date: new Date().toISOString(), text: '' });
            annotation.popupOpen = true;
          });
          redraw();
        }
      }} />

      <Separator />

      <MenuItem cmd="edit.toggleLock" icon={isLocked() ? lockedIcon : unlockedIcon} label={t('annotation.locked')} checkbox={true} checked={isLocked()} onClick={() => {
        const a = ann();
        if (a) {
          commitAnnotationMutation(a, annotation => { annotation.locked = !annotation.locked; });
          if (getActiveDocument()?.selectedAnnotation === a) showProperties(a);
        }
      }} />
      <MenuItem cmd="menu:annotation.toggleMarked" icon={markedIcon} label={t('annotation.marked')} checkbox={true} checked={ann()?.marked || false} onClick={() => {
        const a = ann();
        if (a) commitAnnotationMutation(a, annotation => { annotation.marked = !annotation.marked; });
      }} />
      <MenuItem cmd="menu:annotation.togglePrintable" icon={printableIcon} label={t('annotation.printable')} checkbox={true} checked={ann()?.printable !== false} onClick={() => {
        const a = ann();
        if (a) commitAnnotationMutation(a, annotation => { annotation.printable = annotation.printable === false; });
      }} />

      <Separator />

      <Submenu icon={statusIcon} label={t('annotation.status')}>
        <For each={statusItems()}>
          {(s) => (
            <MenuItem cmd={`menu:annotation.status.${s.key}`} label={s.label()} checkbox={true} checked={String(ann()?.status || 'none').toLowerCase() === s.key.toLowerCase()} onClick={() => {
              const a = ann();
              // Zoals het eigenschappenpaneel: kleine letters, wie en wanneer,
              // en een stap in de reviewgeschiedenis (#629).
              if (a) commitAnnotationMutation(a, annotation => {
                setStatusWithHistory(annotation, s.key, { door: state.defaultAuthor || annotation.author || 'User' });
              });
            }} />
          )}
        </For>
      </Submenu>
      {/* Statusfilter (Tonen > Status, #333): dezelfde zichtbaarheids-
          toggles als het lijstmenu, bereikbaar vanaf het canvas. Vinkje =
          zichtbaar; de store hertekent het canvas, de lijst gaat mee via
          updateAnnotationsList. Sleutels zijn kleine letters — zelfde
          afspraak als het paneelmenu (#236). */}
      <Submenu icon={statusIcon} label={t('annotation.showByStatus')}>
        <For each={statusFilterItems()}>
          {(s) => (
            <MenuItem cmd={`menu:annotation.showStatus.${s.key}`} label={s.label()} checkbox={true} checked={!hiddenStatuses().has(s.key.toLowerCase())} onClick={() => {
              toggleHiddenStatus(s.key.toLowerCase());
              import('../../ui/panels/annotations-list.js').then(m => m.updateAnnotationsList());
            }} />
          )}
        </For>
      </Submenu>
      <MenuItem cmd="menu:annotation.reviewHistory" icon={reviewHistoryIcon} label={t('annotation.reviewHistory')} onClick={() => {
        const a = ann();
        if (a) showProperties(a);
      }} />

      <Separator />

      <LayerSubmenu annotations={() => (ann() ? [ann()] : [])} />

      <Submenu icon={arrangeIcon} label={t('annotation.arrange')}>
        <div class="arrange-icon-grid">
          <ArrangeButton cmd="ribbon:#arr-bring-front" svg={bringToFrontSvg} title={t('annotation.bringToFront')} onClick={() => bringToFront(ann())} />
          <ArrangeButton cmd="ribbon:#arr-send-back" svg={sendToBackSvg} title={t('annotation.sendToBack')} onClick={() => sendToBack(ann())} />
          <ArrangeButton cmd="ribbon:#arr-bring-forward" svg={bringForwardSvg} title={t('annotation.bringForward')} onClick={() => bringForward(ann())} />
          <ArrangeButton cmd="ribbon:#arr-send-backward" svg={sendBackwardSvg} title={t('annotation.sendBackward')} onClick={() => sendBackward(ann())} />
        </div>
        <div class="arrange-icon-grid">
          <ArrangeButton cmd="menu:annotation.rotateLeft90" svg={rotateLeftSvg} title={t('annotation.rotateLeft90')} onClick={() => {
            const a = ann(); if (!a) return;
            const old = cloneAnnotation(a);
            rotateAnnotation(a, -90);
            recordModify(a.id, old, a);
          }} />
          <ArrangeButton cmd="menu:annotation.rotateRight90" svg={rotateRightSvg} title={t('annotation.rotateRight90')} onClick={() => {
            const a = ann(); if (!a) return;
            const old = cloneAnnotation(a);
            rotateAnnotation(a, 90);
            recordModify(a.id, old, a);
          }} />
          <ArrangeButton cmd="menu:annotation.flipHorizontal" svg={flipHorizontalSvg} title={t('annotation.flipHorizontal')} onClick={() => {
            const a = ann(); if (!a) return;
            const old = cloneAnnotation(a);
            flipHorizontal(a);
            recordModify(a.id, old, a);
          }} />
          <ArrangeButton cmd="menu:annotation.flipVertical" svg={flipVerticalSvg} title={t('annotation.flipVertical')} onClick={() => {
            const a = ann(); if (!a) return;
            const old = cloneAnnotation(a);
            flipVertical(a);
            recordModify(a.id, old, a);
          }} />
        </div>
        <Separator />
        <MenuItem cmd="menu:annotation.transform" icon={transformIcon} label={t('annotation.transform')} onClick={() => showProperties(ann())} />
        <MenuItem cmd="menu:annotation.duplicate" icon={duplicateIcon} label={tCommon('duplicate')} onClick={() => {
          const _d = getActiveDocument();
          const _a = ann();
          if (_d && _a) { _d.selectedAnnotation = _a; _d.selectedAnnotations = [_a]; }
          duplicateAnnotation();
        }} />
      </Submenu>

      <Separator />

      <Show when={isLineType()}>
        <MenuItem cmd="menu:annotation.flipLine" icon={flipLineIcon} label={t('annotation.flipLine')} onClick={() => {
          const a = ann();
          if (a) {
            commitAnnotationMutation(a, annotation => {
              const startX = annotation.startX;
              const startY = annotation.startY;
              annotation.startX = annotation.endX;
              annotation.startY = annotation.endY;
              annotation.endX = startX;
              annotation.endY = startY;
            });
            redraw();
          }
        }} />
        <Separator />
        <MenuItem cmd="menu:annotation.convertToMeasurement" icon={convertMeasurementIcon} label={t('annotation.convertToMeasurement')} onClick={() => {
          const a = ann();
          if (a) {
            commitAnnotationMutation(a, annotation => { annotation.type = 'measureDistance'; });
            redraw();
          }
        }} />
        <MenuItem cmd="menu:annotation.convertToPolyline" icon={convertPolylineIcon} label={t('annotation.convertToPolyline')} onClick={() => {
          const a = ann();
          if (a) {
            commitAnnotationMutation(a, annotation => {
              annotation.type = 'polyline';
              annotation.points = [
                { x: annotation.startX, y: annotation.startY },
                { x: annotation.endX, y: annotation.endY },
              ];
            });
            redraw();
          }
        }} />
        <MenuItem cmd="menu:annotation.convertToPolygon" icon={convertPolygonIcon} label={t('annotation.convertToPolygon')} onClick={() => {
          const a = ann();
          if (a) {
            commitAnnotationMutation(a, annotation => {
              annotation.type = 'polygon';
              annotation.points = [
                { x: annotation.startX, y: annotation.startY },
                { x: annotation.endX, y: annotation.endY },
              ];
            });
            redraw();
          }
        }} />
        <Separator />
      </Show>

      <Show when={isMeasureDistance()}>
        <MenuItem cmd="menu:annotation.calibrateFromLine" icon={convertMeasurementIcon} label={t('annotation.calibrateFromLine')} onClick={() => {
          const a = ann();
          if (a) {
            const px = a.measurePixels || Math.sqrt(
              (a.endX - a.startX) ** 2 + (a.endY - a.startY) ** 2
            );
            showCalibrationDialog(px);
          }
        }} />
        {/* Schaalcontrole (#629): deze maatlijn als tweede bekende maat. */}
        <MenuItem cmd="menu:annotation.checkScale" icon={convertMeasurementIcon} label={t('annotation.checkScale')} onClick={() => {
          const a = ann();
          if (a) openDialog('scale-check', { annotationId: a.id });
        }} />
        <MenuItem cmd="menu:annotation.setScale" icon={convertMeasurementIcon} label={t('annotation.setScale')} onClick={() => {
          const a = ann();
          if (a) {
            const px = a.measurePixels || Math.sqrt(
              (a.endX - a.startX) ** 2 + (a.endY - a.startY) ** 2
            );
            const annUnit = a.measureUnit || 'mm';
            const currentText = a.measureText || '';
            openDialog('scale', { pixelLength: px, currentText, currentUnit: annUnit, annotation: a });
          }
        }} />
        <Separator />
        {/* Maatketting verlengen of inkorten (#477): dimension-chain-tool.js. */}
        <MenuItem cmd="menu:annotation.dimChainAdd" icon={convertMeasurementIcon} label={t('annotation.dimChainAdd')} disabled={isLocked()} onClick={() => {
          const a = ann();
          if (a) {
            setTool('dimChainAdd');
            // Pas na het kiezen: het wisselen ruimt het vorige doel op, en een
            // geweigerde wissel (alleen-lezen PDF/A) laat geen doel achter.
            if (state.currentTool === 'dimChainAdd') state.dimChainTargetId = a.id;
          }
        }} />
        <MenuItem cmd="menu:annotation.dimChainRemove" icon={convertMeasurementIcon} label={t('annotation.dimChainRemove')} disabled={isLocked()} onClick={() => {
          const a = ann();
          if (a) {
            setTool('dimChainRemove');
            // Pas na het kiezen: het wisselen ruimt het vorige doel op, en een
            // geweigerde wissel (alleen-lezen PDF/A) laat geen doel achter.
            if (state.currentTool === 'dimChainRemove') state.dimChainTargetId = a.id;
          }
        }} />
        <Separator />
      </Show>

      {/* Ruimtetag: de ruimte zelf is met een klik niet te pakken (#477). */}
      <Show when={ann()?.type === 'parametricSymbol' && ann()?.symbolId === 'room-tag'}>
        <MenuItem cmd="menu:annotation.selectRoom" icon={convertMeasurementIcon} label={t('annotation.selectRoom')} shortcut="Tab" onClick={() => {
          const a = ann();
          if (a) selecteerRuimteVanTag(a);
        }} />
        <Separator />
      </Show>

      <Show when={isMeasureArea()}>
        <MenuItem cmd="menu:annotation.addHole" icon={convertMeasurementIcon} label={t('annotation.addHole')} disabled={isLocked()} onClick={() => {
          const a = ann();
          if (a) {
            state.addHoleTargetId = a.id;
            state.addHolePoints = [];
            setTool('addHole');
          }
        }} />
        <Separator />
      </Show>

      {/* Tool Sets: one annotation saves a style; a selection saves an editable collection (#1496). */}
      {/* A type that cannot be saved yet shows the item disabled, with the reason (#1435). */}
      <Show when={ann()}>
        <MenuItem cmd="menu:annotation.saveToToolSet" icon={toolSetsMenuIcon} label={t('annotation.saveToToolSet')}
          disabled={!canSaveToToolSet(ann())}
          title={canSaveToToolSet(ann()) ? undefined : t('annotation.saveToToolSetUnavailable')}
          onClick={() => {
            const a = ann();
            if (a) saveAnnotationToToolSet(a);
          }} />
      </Show>

      <Submenu icon={styleToolsIcon} label={t('annotation.styleTools')}>
        <MenuItem cmd="edit.setDefaultStyle" label={t('annotation.setAsDefaultStyle')} onClick={() => setAsDefaultStyle(ann())} />
        <MenuItem cmd="menu:annotation.applyDefaultStyle" label={t('annotation.applyDefaultStyle')} onClick={() => {
          const a = ann();
          if (a) {
            commitAnnotationMutation(a, annotation => {
              applyDefaultStyle(annotation);
              // De weergave-eenheid van de oppervlakte hoort bij de stijl
              // (#1129): het label volgt hem meteen.
              if (annotation.type === 'measureArea') herberekenVlakMaat(annotation);
            });
            redraw();
          }
        }} />
      </Submenu>

      <Submenu icon={exportIcon} label={t('annotation.exportSubmenu')}>
        <MenuItem cmd="menu:annotation.exportAsImage" label={t('annotation.exportAsImage')} onClick={async () => {
          const a = ann();
          if (a) {
            const { exportAnnotationAsImage } = await import('../../pdf/exporter.js');
            await exportAnnotationAsImage(a);
          }
        }} />
      </Submenu>

      <Separator />

      <MenuItem cmd="menu:annotation.properties" icon={propertiesIcon} label={t('annotation.properties')} onClick={() => showProperties(ann())} />
    </>
  );
}

// Apply to Pages (#1471): open the dialog for the current selection.
function openApplyToPages() {
  const doc = getActiveDocument();
  const sel = doc?.selectedAnnotations?.length ? doc.selectedAnnotations : (doc?.selectedAnnotation ? [doc.selectedAnnotation] : []);
  import('../stores/dialogStore.js').then(m => m.openDialog('apply-to-pages', {
    totalPages: doc?.pdfDoc?.numPages, currentPage: sel[0]?.page || doc?.currentPage || 1, ids: sel.map(a => a.id),
  }));
}

function MultiAnnotationMenuContent() {
  const { t } = useTranslation('context');
  const count = () => multiSelectCount();
  // Hoek trimmen (#476): de geselecteerde wanden. count() en position()
  // (bij elke rechtsklik een nieuw object) maken dit reactief op elke nieuwe
  // multiselectie; de selectie zelf is geen signaal.
  const geselecteerdeWanden = () => {
    count(); position();
    return (getActiveDocument()?.selectedAnnotations || [])
      .filter(a => a?.type === 'wall' && !a.locked);
  };
  // Kader passend maken (#1144): de tekstvakken en aanhaalvakken in de selectie.
  const geselecteerdeTekstkaders = () => {
    count(); position();
    return tekstkadersInSelectie();
  };

  return (
    <>
      <MenuItem cmd="edit.copy" icon={copyIcon} label={t('multiSelect.copyAnnotations', { count: count() })} onClick={() => {
        const _d = getActiveDocument();
        copyAnnotations(_d ? _d.selectedAnnotations : []);
      }} />
      <MenuItem cmd="edit.cut" icon={cutIcon} label={t('multiSelect.cutAnnotations', { count: count() })} onClick={() => {
        const _d = getActiveDocument();
        const _sel = _d ? expandCorrectionGroups(_d.annotations, _d.selectedAnnotations) : [];
        // Geen vergrendelde helft van een vervanging ongevraagd meenemen.
        if (_sel.some(a => a.locked && !_d.selectedAnnotations.includes(a))) return;
        copyAnnotations(_sel);
        deleteAnnotationsWithUndo(_d, _sel);
        clearSelection();
        hideProperties();
        redraw();
      }} />

      <MenuItem cmd="menu:annotation.saveToToolSet" icon={toolSetsMenuIcon} label={t('annotation.saveToToolSet')}
        disabled={!canSaveToToolSet(getActiveDocument()?.selectedAnnotations?.[0])}
        onClick={() => saveAnnotationToToolSet(getActiveDocument()?.selectedAnnotations?.[0])} />

      <MenuItem cmd="menu:annotation.applyToPages" label={t('annotation.applyToPages')} disabled={(getActiveDocument()?.pdfDoc?.numPages || 1) < 2} onClick={() => openApplyToPages()} />

      <Separator />

      <MenuItem cmd="ribbon:#arr-bring-front" label={t('multiSelect.bringAllToFront')} onClick={() => {
        const _d = getActiveDocument();
        bringToFront(_d ? _d.selectedAnnotations : []);
      }} />
      <MenuItem cmd="ribbon:#arr-send-back" label={t('multiSelect.sendAllToBack')} onClick={() => {
        const _d = getActiveDocument();
        sendToBack(_d ? _d.selectedAnnotations : []);
      }} />

      <Separator />

      <LayerSubmenu annotations={() => [...(getActiveDocument()?.selectedAnnotations || [])]} />

      <Separator />

      <MenuItem cmd="menu:annotation.alignLeft" label={t('multiSelect.alignLeft')} onClick={() => { alignAnnotations('left'); redraw(); }} />
      <MenuItem cmd="menu:annotation.alignRight" label={t('multiSelect.alignRight')} onClick={() => { alignAnnotations('right'); redraw(); }} />
      <MenuItem cmd="menu:annotation.alignTop" label={t('multiSelect.alignTop')} onClick={() => { alignAnnotations('top'); redraw(); }} />
      <MenuItem cmd="menu:annotation.alignBottom" label={t('multiSelect.alignBottom')} onClick={() => { alignAnnotations('bottom'); redraw(); }} />
      <MenuItem cmd="menu:annotation.centerHorizontally" label={t('multiSelect.centerHorizontally')} onClick={() => { alignAnnotations('center'); redraw(); }} />
      <MenuItem cmd="menu:annotation.centerVertically" label={t('multiSelect.centerVertically')} onClick={() => { alignAnnotations('middle'); redraw(); }} />

      <Show when={count() >= 3}>
        <MenuItem cmd="menu:annotation.distributeHorizontally" label={t('multiSelect.distributeHorizontally')} onClick={() => { alignAnnotations('distribute-h'); redraw(); }} />
        <MenuItem cmd="menu:annotation.distributeVertically" label={t('multiSelect.distributeVertically')} onClick={() => { alignAnnotations('distribute-v'); redraw(); }} />
      </Show>

      <Show when={geselecteerdeTekstkaders().length >= 1}>
        <Separator />
        <MenuItem cmd="ribbon:#arr-fit-text-box" label={t('multiSelect.fitBoxesToText')} onClick={() => { fitBoxToText(); }} />
      </Show>

      <Show when={geselecteerdeWanden().length >= 2}>
        <Separator />
        <MenuItem cmd="menu:annotation.trimWallCorners" label={t('multiSelect.trimWallCorners')} onClick={() => {
          const wanden = geselecteerdeWanden();
          const plan = hoekTrimPlan(wanden, wallHalfWidthPx);
          const geraakt = wanden.filter(w => plan.some(z => z.id === w.id));
          if (!geraakt.length) return;
          // Alles in één ongedaan-stap.
          const voor = geraakt.map(w => cloneAnnotation(w));
          const nu = new Date().toISOString();
          for (const w of geraakt) {
            pasTrimToe(w, plan);
            w.modifiedAt = nu;
          }
          recordBulkModify(geraakt, voor);
          redraw();
        }} />
      </Show>

      <Separator />

      <MenuItem cmd="edit.delete" icon={deleteIcon} label={t('multiSelect.deleteAnnotations', { count: count() })} onClick={async () => {
        const confirmed = await showConfirm({
          title: t('multiSelect.deleteTitle'),
          message: t('multiSelect.deleteConfirm', { count: count() }),
          preferenceKey: 'confirmBeforeDelete'
        });
        if (confirmed) {
          const _d = getActiveDocument();
          deleteAnnotationsWithUndo(_d, _d ? [..._d.selectedAnnotations] : []);
          clearSelection();
          hideProperties();
          redraw();
        }
      }} />
    </>
  );
}

function PageMenuContent() {
  const { t } = useTranslation('context');
  const { t: tCommon } = useTranslation('common');
  const isCurrentTool = (tool) => state.currentTool === tool;
  const revealInFolderIcon = '<svg viewBox="0 0 16 16" fill="currentColor"><path d="M.54 3.87.5 3a2 2 0 0 1 2-2h3.672a2 2 0 0 1 1.414.586l.828.828A2 2 0 0 0 9.828 3h3.982a2 2 0 0 1 1.992 2.181l-.637 7A2 2 0 0 1 13.174 14H2.826a2 2 0 0 1-1.991-1.819l-.637-7a1.99 1.99 0 0 1 .342-1.31zM2.19 4a1 1 0 0 0-.996 1.09l.637 7a1 1 0 0 0 .995.91h10.348a1 1 0 0 0 .995-.91l.637-7A1 1 0 0 0 13.81 4H2.19zm4.69-1.707A1 1 0 0 0 6.172 2H2.5a1 1 0 0 0-1 .981l.006.139C1.72 3.042 1.95 3 2.19 3h5.396l-.707-.707z"/></svg>';

  return (
    <>
      <MenuItem cmd="menu:page.addBookmark" icon={bookmarkIcon} label={t('page.addBookmark')} onClick={() => {
        import('../../ui/panels/bookmarks.js').then(m => {
          if (m.addBookmarkAtCurrentPage) m.addBookmarkAtCurrentPage();
        });
      }} />
      <MenuItem cmd="menu:page.addStickyNote" icon={stickyNoteIcon} label={t('page.addStickyNote')} onClick={() => setTool('stickyNote')} />

      <Separator />

      <MenuItem cmd="menu:page.addImage" icon={imageIcon} label={t('page.addImage')} onClick={() => import('../../annotations/image-drop.js').then((m) => m.kiesEnPlaatsAfbeelding())} />
      <MenuItem cmd="menu:page.addQrCode" icon={qrCodeIcon} label={t('page.addQrCode')} onClick={() => setTool('qrCode')} />

      <Separator />

      <MenuItem cmd="tool.hand" icon={handToolIcon} label={t('page.handTool')} checkbox={true} checked={isCurrentTool('hand')} onClick={() => setTool('hand')} />
      <MenuItem cmd="menu:page.snapshotTool" icon={snapshotIcon} label={t('page.snapshotTool')} onClick={() => import('../../tools/screenshot.js').then((m) => m.startRegionScreenshot())} />
      <MenuItem cmd="menu:page.selectText" icon={selectTextPageIcon} label={t('page.selectText')} checkbox={true} checked={isCurrentTool('selectText')} onClick={() => setTool('selectText')} />
      <MenuItem cmd="menu:page.zoomInOutTool" icon={zoomIcon} label={t('page.zoomInOutTool')} checkbox={true} checked={isCurrentTool('zoom')} onClick={() => setTool('zoom')} />

      <Separator />

      <MenuItem cmd="edit.cut" icon={pageCutIcon} label={tCommon('cut')} disabled={true} />
      <MenuItem cmd="edit.copy" icon={pageCopyIcon} label={tCommon('copy')} disabled={true} />
      <MenuItem cmd="edit.paste" icon={pagePasteIcon} label={tCommon('paste')} shortcut={sneltoetsVoor('edit.paste')} onClick={() => pasteFromClipboard()} />
      <MenuItem cmd="edit.pasteInPlace" icon={pagePasteIcon} label={tCommon('pasteInPlace')} shortcut={sneltoetsVoor('edit.pasteInPlace')} onClick={() => pasteAnnotationsInPlace()} />

      <Separator />

      <MenuItem cmd="edit.delete" icon={pageDeleteIcon} label={tCommon('delete')} disabled={true} />

      <Separator />

      <MenuItem cmd="tool.select" icon={selectAllIcon} label={tCommon('select')} onClick={() => setTool('select')} />
      <MenuItem cmd="ribbon:#dr-deselect" icon={deselectIcon} label={tCommon('deselect')} onClick={() => clearSelection()} />

      <Separator />

      <Submenu icon={goToIcon} label={t('page.goTo')}>
        <MenuItem cmd="ribbon:#first-page" label={t('page.firstPage')} onClick={() => {
          import('../../pdf/renderer.js').then(m => m.renderPage && m.renderPage(1));
        }} />
        <MenuItem cmd="ribbon:#last-page" label={t('page.lastPage')} onClick={() => {
          import('../../pdf/renderer.js').then(m => {
            const doc = getActiveDocument();
            if (doc?.pdfDoc && m.renderPage) m.renderPage(doc.pdfDoc.numPages);
          });
        }} />
        <MenuItem cmd="view.previousPage" label={t('page.previousPage')} onClick={() => {
          import('../../pdf/renderer.js').then(m => {
            const doc = getActiveDocument();
            if (doc && doc.currentPage > 1 && m.renderPage) m.renderPage(doc.currentPage - 1);
          });
        }} />
        <MenuItem cmd="view.nextPage" label={t('page.nextPage')} onClick={() => {
          import('../../pdf/renderer.js').then(m => {
            const doc = getActiveDocument();
            if (doc?.pdfDoc && doc.currentPage < doc.pdfDoc.numPages && m.renderPage) m.renderPage(doc.currentPage + 1);
          });
        }} />
      </Submenu>

      <Separator />

      <MenuItem cmd="file.print" icon={printIcon} label={t('page.printMenu')} shortcut={sneltoetsVoor('file.print')} onClick={() => {
        // Via showPrintDialog: de webversie en de rechten van een beveiligd document.
        import('../../ui/chrome/dialogs.js').then(m => m.showPrintDialog());
      }} />
      <MenuItem cmd="search.find" icon={findIcon} label={t('page.findMenu')} shortcut={sneltoetsVoor('search.find')} onClick={() => {
        const findBar = document.getElementById('find-bar');
        const findInput = document.getElementById('find-input');
        if (findBar) { findBar.style.display = 'flex'; if (findInput) findInput.focus(); }
      }} />
      <MenuItem cmd="search.find" icon={searchIcon} label={t('page.searchMenu')} onClick={() => {
        const findBar = document.getElementById('find-bar');
        const findInput = document.getElementById('find-input');
        if (findBar) { findBar.style.display = 'flex'; if (findInput) findInput.focus(); }
      }} />

      <Separator />

      <MenuItem cmd="file.properties" icon={propertiesIcon} label={t('page.propertiesMenu')} onClick={() => {
        import('../stores/dialogStore.js').then(m => m.openDialog('doc-properties'));
      }} />

      {/* Toon het geopende bestand in de bestandsbeheerder van het OS —
          alleen voor documenten met een echt bestandspad (dus niet voor
          naamloze/nieuwe documenten in een temp-bestand). */}
      <Show when={canRevealInFileManager(getActiveDocument())}>
        <Separator />
        <MenuItem cmd="menu:page.revealInFileManager"
          icon={revealInFolderIcon}
          label={t(revealInFileManagerLabelKey())}
          onClick={() => {
            const doc = getActiveDocument();
            if (doc?.filePath) revealInFileManager(doc.filePath);
          }} />
      </Show>
    </>
  );
}

// Een gekleurd vierkantje als menu-icoon; zonder kleur (Standaard) een leeg vak.
function kleurIcoon(hex) {
  return hex
    ? `<svg viewBox="0 0 16 16"><rect x="2" y="2" width="12" height="12" fill="${hex}" stroke="#808080"/></svg>`
    : '<svg viewBox="0 0 16 16"><rect x="2.5" y="2.5" width="11" height="11" fill="none" stroke="#808080"/></svg>';
}

// Eigen kleur (#689): de kleurkiezer van het systeem. Synchroon in de klik
// openen, anders staat de webview hem niet toe.
function kiesEigenBladwijzerKleur(huidig) {
  const invoer = document.createElement('input');
  invoer.type = 'color';
  invoer.value = huidig || '#000000';
  invoer.style.cssText = 'position:fixed;left:-100px;top:0;width:1px;height:1px;opacity:0;';
  document.body.appendChild(invoer);
  const opruimen = () => invoer.remove();
  invoer.addEventListener('change', () => {
    const waarde = invoer.value;
    opruimen();
    import('../../ui/panels/bookmarks.js').then(m => m.setBookmarkStyle({ color: waarde }));
  }, { once: true });
  invoer.addEventListener('blur', () => setTimeout(opruimen, 0), { once: true });
  invoer.click();
}

function BookmarkMenuContent() {
  const { t } = useTranslation('context');
  const { t: td } = useTranslation('dialogs');
  const { t: tp } = useTranslation('properties');
  // Kleur, stijl en verplaatsen werken op de hele selectie (#689, #690); uit
  // zonder selectie of in PDF/A. Bewerken en subbladwijzer: precies één.
  const uit = () => bookmarkToolbarDisabled();
  const stijlUit = () => uit().style;
  const lijst = () => { bookmarkTree(); return getActiveDocument()?.bookmarks || []; };
  const aantal = () => bookmarkSelectedIds().length;
  // Vinkjes uit het model; de boom verandert na elke stijlwijziging mee.
  const stijl = () => stijlVanSelectie(lijst(), bookmarkSelectedIds());
  const zet = (wijziging) => import('../../ui/panels/bookmarks.js').then(m => m.setBookmarkStyle(wijziging));
  // Tekst geselecteerd in het document: bij het openen van het menu gelezen.
  const tekstGeselecteerd = () => heeftTekstselectie();

  return (
    <>
      <MenuItem cmd="menu:bookmark.addBookmark" label={t('bookmark.addBookmark')} onClick={() => {
        import('../../ui/panels/bookmarks.js').then(m => m.addBookmark());
      }} />
      <MenuItem cmd="menu:bookmark.addChildBookmark" label={t('bookmark.addChildBookmark')} disabled={uit().addChild} onClick={() => {
        import('../../ui/panels/bookmarks.js').then(m => m.addChildBookmark());
      }} />
      <Separator />
      <MenuItem cmd="menu:bookmark.editBookmark" label={t('bookmark.editBookmark')} disabled={uit().edit} onClick={() => {
        import('../../ui/panels/bookmarks.js').then(m => m.editBookmark());
      }} />
      {/* Bestemming opnieuw zetten (#1157): wat nu in beeld is, of de geselecteerde tekst. */}
      <MenuItem cmd="menu:bookmark.setDestView" label={t('bookmark.setDestView')} disabled={uit().edit} onClick={() => {
        import('../../ui/panels/bookmarks.js').then(m => m.setBookmarkDestination('beeld'));
      }} />
      <MenuItem cmd="menu:bookmark.setDestSelection" label={t('bookmark.setDestSelection')} disabled={uit().edit || !tekstGeselecteerd()} onClick={() => {
        import('../../ui/panels/bookmarks.js').then(m => m.setBookmarkDestination('selectie'));
      }} />
      <MenuItem cmd="menu:bookmark.deleteBookmark" label={aantal() > 1 ? t('bookmark.deleteBookmarks', { count: aantal() }) : t('bookmark.deleteBookmark')}
        disabled={uit().delete} onClick={() => {
          import('../../ui/panels/bookmarks.js').then(m => m.deleteBookmark());
        }} />
      <Separator />
      <MenuItem cmd="menu:bookmark.nestUnderNew" label={t('bookmark.nestUnderNew')} disabled={stijlUit()} onClick={() => {
        import('../../ui/panels/bookmarks.js').then(m => m.nestBookmarksUnderNew());
      }} />
      <MenuItem cmd="menu:bookmark.indent" label={t('bookmark.indent')} disabled={stijlUit() || inspringDoel(lijst(), bookmarkSelectedIds()) == null} onClick={() => {
        import('../../ui/panels/bookmarks.js').then(m => m.indentBookmarks());
      }} />
      <MenuItem cmd="menu:bookmark.outdent" label={t('bookmark.outdent')} disabled={stijlUit() || !kanUitspringen(lijst(), bookmarkSelectedIds())} onClick={() => {
        import('../../ui/panels/bookmarks.js').then(m => m.outdentBookmarks());
      }} />
      <Separator />
      <Submenu icon={kleurIcoon(stijl().color || null)} label={t('bookmark.color')} disabled={stijlUit()}>
        <MenuItem cmd="menu:bookmark.color.default" icon={kleurIcoon(null)} label={t('bookmark.colorDefault')} checkbox={true}
          checked={stijl().color === null} disabled={stijlUit()} onClick={() => zet({ color: null })} />
        <For each={BLADWIJZER_KLEUREN}>
          {(k) => (
            <MenuItem cmd={`menu:bookmark.color.${k.sleutel}`} icon={kleurIcoon(k.hex)} label={t(kleurLabelSleutel(k.sleutel))} checkbox={true}
              checked={stijl().color === k.hex} disabled={stijlUit()} onClick={() => zet({ color: k.hex })} />
          )}
        </For>
        <Separator />
        <MenuItem cmd="menu:bookmark.color.custom" label={t('bookmark.colorCustom')} disabled={stijlUit()}
          onClick={() => kiesEigenBladwijzerKleur(stijl().color)} />
      </Submenu>
      <MenuItem cmd="menu:bookmark.bold" label={t('bookmark.bold')} checkbox={true} checked={stijl().bold} disabled={stijlUit()} onClick={() => {
        import('../../ui/panels/bookmarks.js').then(m => m.toggleBookmarkBold());
      }} />
      <MenuItem cmd="menu:bookmark.italic" label={t('bookmark.italic')} checkbox={true} checked={stijl().italic} disabled={stijlUit()} onClick={() => {
        import('../../ui/panels/bookmarks.js').then(m => m.toggleBookmarkItalic());
      }} />
      <Separator />
      <MenuItem cmd="menu:bookmark.pageNameTable" label={`${td('pageLabels.table')}…`}
        disabled={isPdfAReadOnly()} onClick={() => openDialog('page-name-table')} />
      <MenuItem cmd="menu:bookmark.fromText" label={`${td('pageLabels.bookmarksFromText')}…`} disabled={uit().add}
        onClick={() => openDialog('page-labels', { voor: 'bookmarks' })} />
      <MenuItem cmd="menu:bookmark.fromPageLabels" label={`${td('pageLabels.title')} → ${tp('leftPanel.bookmarks')}…`} disabled={uit().add}
        onClick={() => openDialog('bookmark-names', { direction: 'bookmarks' })} />
      <MenuItem cmd="menu:bookmark.toPageLabels" label={`${tp('leftPanel.bookmarks')} → ${td('pageLabels.title')}…`} disabled={uit().add}
        onClick={() => openDialog('bookmark-names', { direction: 'labels' })} />
      <Separator />
      <MenuItem cmd="menu:bookmark.expandAll" label={t('bookmark.expandAll')} onClick={() => {
        import('../../ui/panels/bookmarks.js').then(m => m.expandAll());
      }} />
      <MenuItem cmd="menu:bookmark.collapseAll" label={t('bookmark.collapseAll')} onClick={() => {
        import('../../ui/panels/bookmarks.js').then(m => m.collapseAll());
      }} />
    </>
  );
}

function ThumbnailMenuContent() {
  const { t: td } = useTranslation('dialogs');
  const { t } = useTranslation('context');
  const { t: tCommon } = useTranslation('common');
  const pageNum = () => targetPage();

  const pages = () => getSelectedPagesArray();
  const count = () => pages().length;
  const isMulti = () => count() > 1;
  const numPages = () => state.documents[state.activeDocumentIndex]?.pdfDoc?.numPages || 1;
  // Build a reorderPages() permutation that swaps the target page with its
  // neighbour (dir -1 = up, +1 = down). Returns null at the ends.
  const swapOrder = (p, dir) => {
    const N = numPages();
    const a = p - 1, b = a + dir;
    if (b < 0 || b >= N) return null;
    const order = Array.from({ length: N }, (_, i) => i + 1);
    [order[a], order[b]] = [order[b], order[a]];
    return order;
  };
  const moveUpIcon = '<svg viewBox="0 0 16 16" fill="currentColor"><path d="M7.5 13a.5.5 0 0 0 1 0V4.707l3.146 3.147a.5.5 0 0 0 .708-.708l-4-4a.5.5 0 0 0-.708 0l-4 4a.5.5 0 1 0 .708.708L7.5 4.707V13z"/></svg>';
  const moveDownIcon = '<svg viewBox="0 0 16 16" fill="currentColor"><path d="M8.5 3a.5.5 0 0 0-1 0v8.293L4.354 8.146a.5.5 0 1 0-.708.708l4 4a.5.5 0 0 0 .708 0l4-4a.5.5 0 0 0-.708-.708L8.5 11.293V3z"/></svg>';

  const thumbnailCutIcon = '<svg viewBox="0 0 16 16" fill="currentColor"><path d="M4 2.5a2.5 2.5 0 1 1 3.164 2.414L8.5 7.25l1.336-2.336a2.5 2.5 0 1 1 1.414 0L9.914 7.25 13 12.5V14H3v-1.5L6.086 7.25 4.75 4.914A2.5 2.5 0 0 1 4 2.5zm2.5 1a1 1 0 1 0-2 0 1 1 0 0 0 2 0zm5 0a1 1 0 1 0-2 0 1 1 0 0 0 2 0z"/></svg>';
  const thumbnailCopyIcon = '<svg viewBox="0 0 16 16" fill="currentColor"><path d="M4 2a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V2zm2-1a1 1 0 0 0-1 1v8a1 1 0 0 0 1 1h8a1 1 0 0 0 1-1V2a1 1 0 0 0-1-1H6z"/><path d="M2 5a1 1 0 0 0-1 1v8a1 1 0 0 0 1 1h8a1 1 0 0 0 1-1v-1h1v1a2 2 0 0 1-2 2H2a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h1v1H2z"/></svg>';
  const thumbnailPasteIcon = '<svg viewBox="0 0 16 16" fill="currentColor"><path d="M10 1.5a.5.5 0 0 0-.5-.5h-3a.5.5 0 0 0-.5.5v1a.5.5 0 0 0 .5.5h3a.5.5 0 0 0 .5-.5v-1zm-5 0A1.5 1.5 0 0 1 6.5 0h3A1.5 1.5 0 0 1 11 1.5v1A1.5 1.5 0 0 1 9.5 4h-3A1.5 1.5 0 0 1 5 2.5v-1zm-2 0h1v1A2.5 2.5 0 0 0 6.5 5h3A2.5 2.5 0 0 0 12 2.5v-1h1a2 2 0 0 1 2 2V14a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V3.5a2 2 0 0 1 2-2z"/></svg>';
  const thumbnailInsertIcon = '<svg viewBox="0 0 16 16" fill="currentColor"><path d="M4 0h5.5L14 4.5V14a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V2a2 2 0 0 1 2-2zm5.5 1H4a1 1 0 0 0-1 1v12a1 1 0 0 0 1 1h8a1 1 0 0 0 1-1V4.5H9.5V1z"/><path d="M8 6.5a.5.5 0 0 1 .5.5v1.5H10a.5.5 0 0 1 0 1H8.5V11a.5.5 0 0 1-1 0V9.5H6a.5.5 0 0 1 0-1h1.5V7a.5.5 0 0 1 .5-.5z"/></svg>';
  const thumbnailExtractIcon = '<svg viewBox="0 0 16 16" fill="currentColor"><path d="M4 0h5.5L14 4.5V14a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V2a2 2 0 0 1 2-2zm5.5 1H4a1 1 0 0 0-1 1v12a1 1 0 0 0 1 1h8a1 1 0 0 0 1-1V4.5H9.5V1z"/><path d="M8 12a.5.5 0 0 0 .5-.5V8.207l1.146 1.147a.5.5 0 0 0 .708-.708l-2-2a.5.5 0 0 0-.708 0l-2 2a.5.5 0 1 0 .708.708L7.5 8.207V11.5a.5.5 0 0 0 .5.5z"/></svg>';
  const thumbnailReplaceIcon = '<svg viewBox="0 0 16 16" fill="currentColor"><path fill-rule="evenodd" d="M1 11.5a.5.5 0 0 0 .5.5h11.793l-3.147 3.146a.5.5 0 0 0 .708.708l4-4a.5.5 0 0 0 0-.708l-4-4a.5.5 0 0 0-.708.708L13.293 11H1.5a.5.5 0 0 0-.5.5zm14-7a.5.5 0 0 1-.5.5H2.707l3.147 3.146a.5.5 0 1 1-.708.708l-4-4a.5.5 0 0 1 0-.708l4-4a.5.5 0 1 1 .708.708L2.707 4H14.5a.5.5 0 0 1 .5.5z"/></svg>';
  const thumbnailDeleteIcon = '<svg viewBox="0 0 16 16" fill="currentColor"><path d="M5.5 5.5A.5.5 0 0 1 6 6v6a.5.5 0 0 1-1 0V6a.5.5 0 0 1 .5-.5zm2.5 0a.5.5 0 0 1 .5.5v6a.5.5 0 0 1-1 0V6a.5.5 0 0 1 .5-.5zm3 .5a.5.5 0 0 0-1 0v6a.5.5 0 0 0 1 0V6z"/><path d="M14.5 3a1 1 0 0 1-1 1H13v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V4h-.5a1 1 0 0 1-1-1V2a1 1 0 0 1 1-1H6a1 1 0 0 1 1-1h2a1 1 0 0 1 1 1h3.5a1 1 0 0 1 1 1v1z"/></svg>';
  const thumbnailRotateLeftIcon = '<svg viewBox="0 0 16 16" fill="currentColor"><path fill-rule="evenodd" d="M8 3a5 5 0 1 1-4.546 2.914.5.5 0 0 0-.908-.417A6 6 0 1 0 8 2v1z"/><path d="M8 4.466V.534a.25.25 0 0 0-.41-.192L5.23 2.308a.25.25 0 0 0 0 .384l2.36 1.966A.25.25 0 0 0 8 4.466z"/></svg>';
  const thumbnailRotateRightIcon = '<svg viewBox="0 0 16 16" fill="currentColor"><path fill-rule="evenodd" d="M8 3a5 5 0 1 0 4.546 2.914.5.5 0 0 1 .908-.417A6 6 0 1 1 8 2v1z"/><path d="M8 4.466V.534a.25.25 0 0 1 .41-.192l2.36 1.966a.25.25 0 0 1 0 .384L8.41 4.658A.25.25 0 0 1 8 4.466z"/></svg>';
  const thumbnailPropertiesIcon = '<svg viewBox="0 0 16 16" fill="currentColor"><path d="M8 15A7 7 0 1 1 8 1a7 7 0 0 1 0 14zm0 1A8 8 0 1 0 8 0a8 8 0 0 0 0 16z"/><path d="m8.93 6.588-2.29.287-.082.38.45.083c.294.07.352.176.288.469l-.738 3.468c-.194.897.105 1.319.808 1.319.545 0 1.178-.252 1.465-.598l.088-.416c-.2.176-.492.246-.686.246-.275 0-.375-.193-.304-.533L8.93 6.588zM9 4.5a1 1 0 1 1-2 0 1 1 0 0 1 2 0z"/></svg>';
  const selectAllIcon = '<svg viewBox="0 0 16 16" fill="currentColor"><path d="M2 0a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V2a2 2 0 0 0-2-2H2zm10.03 4.97a.75.75 0 0 1 .011 1.05l-4.5 4.75a.75.75 0 0 1-1.072.014L4.22 8.53a.75.75 0 1 1 1.06-1.06l1.705 1.705L10.97 4.98a.75.75 0 0 1 1.06-.01z"/></svg>';

  return (
    <>
      <MenuItem cmd="menu:thumbnail.cut" icon={thumbnailCutIcon}
        label={isMulti() ? t('thumbnail.cutPages', { count: count() }) : tCommon('cut')}
        disabled={isPdfAReadOnly() || state.documents[state.activeDocumentIndex]?.pdfDoc?.numPages <= count()}
        onClick={async () => {
          const pm = await import('../../pdf/page-manager.js');
          if (isMulti()) {
            await pm.cutPages(pages());
          } else {
            await pm.cutPage(pages()[0]);
          }
        }} />
      <MenuItem cmd="menu:thumbnail.copy" icon={thumbnailCopyIcon}
        label={isMulti() ? t('thumbnail.copyPages', { count: count() }) : tCommon('copy')}
        onClick={async () => {
          const pm = await import('../../pdf/page-manager.js');
          if (isMulti()) {
            await pm.copyPages(pages());
          } else {
            await pm.copyPage(pages()[0]);
          }
        }} />
      <MenuItem cmd="menu:thumbnail.paste" disabled={isPdfAReadOnly()} icon={thumbnailPasteIcon} label={tCommon('paste')} onClick={async () => {
        const { pastePage } = await import('../../pdf/page-manager.js');
        await pastePage(pageNum());
      }} />

      <Separator />

      <MenuItem cmd="menu:thumbnail.rotateLeft" icon={thumbnailRotateLeftIcon}
        label={isMulti() ? t('thumbnail.rotateLeftPages', { count: count() }) : t('thumbnail.rotateLeft')}
        onClick={async () => {
          const { draaiPaginas } = await import('../../pdf/pagina-draaien.js');
          await draaiPaginas(-90, pages());
        }} />
      <MenuItem cmd="menu:thumbnail.rotateRight" icon={thumbnailRotateRightIcon}
        label={isMulti() ? t('thumbnail.rotateRightPages', { count: count() }) : t('thumbnail.rotateRight')}
        onClick={async () => {
          const { draaiPaginas } = await import('../../pdf/pagina-draaien.js');
          await draaiPaginas(90, pages());
        }} />

      <Separator />

      <MenuItem cmd="menu:thumbnail.moveUp" icon={moveUpIcon}
        label={t('thumbnail.moveUp')}
        disabled={isMulti() || pageNum() <= 1}
        onClick={async () => {
          const { reorderPages } = await import('../../pdf/page-manager.js');
          const order = swapOrder(pageNum(), -1);
          if (order) await reorderPages(order);
        }} />
      <MenuItem cmd="menu:thumbnail.moveDown" icon={moveDownIcon}
        label={t('thumbnail.moveDown')}
        disabled={isMulti() || pageNum() >= numPages()}
        onClick={async () => {
          const { reorderPages } = await import('../../pdf/page-manager.js');
          const order = swapOrder(pageNum(), 1);
          if (order) await reorderPages(order);
        }} />

      <Separator />

      <MenuItem cmd="menu:thumbnail.insertPages" icon={thumbnailInsertIcon} label={t('thumbnail.insertPages')} onClick={() => {
        import('../../ui/chrome/dialogs.js').then(m => m.showInsertPageDialog());
      }} />
      <Submenu icon={thumbnailInsertIcon} label={t('thumbnail.insertFromFile')}>
        <MenuItem cmd="menu:thumbnail.insertFromFileBefore" label={t('thumbnail.insertFromFileBefore')} onClick={async () => {
          const { insertPagesFromFile } = await import('../../pdf/page-manager.js');
          await insertPagesFromFile(pageNum(), 'before');
        }} />
        <MenuItem cmd="menu:thumbnail.insertFromFileAfter" label={t('thumbnail.insertFromFileAfter')} onClick={async () => {
          const { insertPagesFromFile } = await import('../../pdf/page-manager.js');
          await insertPagesFromFile(pageNum(), 'after');
        }} />
      </Submenu>
      <MenuItem cmd="menu:thumbnail.extractPages" icon={thumbnailExtractIcon} label={t('thumbnail.extractPages')} onClick={() => {
        const rangeStr = formatPageRangeString(pages());
        import('../stores/dialogStore.js').then(m => m.openDialog('extract-pages', {
          totalPages: state.documents[state.activeDocumentIndex]?.pdfDoc?.numPages, currentPage: pageNum(), pageRange: rangeStr
        }));
      }} />
      <MenuItem cmd="menu:thumbnail.replacePages" icon={thumbnailReplaceIcon} label={t('thumbnail.replacePages')} disabled={isMulti()} onClick={async () => {
        const { replacePages } = await import('../../pdf/page-manager.js');
        replacePages(pageNum());
      }} />
      <MenuItem cmd="menu:thumbnail.deletePages" icon={thumbnailDeleteIcon}
        label={isMulti() ? t('thumbnail.deletePagesMulti', { count: count() }) : t('thumbnail.deletePages')}
        disabled={state.documents[state.activeDocumentIndex]?.pdfDoc?.numPages <= count()}
        onClick={() => {
          const rangeStr = formatPageRangeString(pages());
          import('../stores/dialogStore.js').then(m => m.openDialog('delete-pages', {
            totalPages: state.documents[state.activeDocumentIndex]?.pdfDoc?.numPages, currentPage: pageNum(), pageRange: rangeStr
          }));
        }} />

      <Separator />

      <MenuItem cmd="menu:thumbnail.selectAll" icon={selectAllIcon} label={t('thumbnail.selectAll')} onClick={() => selectAllPages()} />
      <MenuItem cmd="menu:thumbnail.deselectAll" label={t('thumbnail.deselectAll')} onClick={() => clearPageSelection()} />

      <Separator />

      <MenuItem cmd="menu:thumbnail.pageNameTable" label={`${td('pageLabels.table')}…`}
        disabled={isPdfAReadOnly()} onClick={() => openDialog('page-name-table')} />
      <MenuItem cmd="menu:thumbnail.pageLabels" label={t('thumbnail.pageLabels')} onClick={() => openDialog('page-labels', { voor: 'labels' })} />
      {/* Bladwijzers voor de geselecteerde pagina's, met de paginanaam als titel (#1243). */}
      <MenuItem cmd="menu:thumbnail.addBookmarks"
        label={isMulti() ? t('thumbnail.addBookmarksMulti', { count: count() }) : t('thumbnail.addBookmarks')}
        disabled={isPdfAReadOnly()}
        onClick={async () => {
          const kies = isMulti() ? pages() : [pageNum()];
          const { voegBladwijzersVanPaginasToe } = await import('../../pdf/bladwijzers-van-paginas.js');
          await voegBladwijzersVanPaginasToe(kies);
        }} />
      <MenuItem cmd="menu:thumbnail.setPageScale"
        label={isMulti() ? t('thumbnail.setPageScaleMulti', { count: count() }) : t('thumbnail.setPageScale')}
        onClick={() => window.dispatchEvent(new CustomEvent('ops-paginaschaal-bewerk', { detail: { pageNum: pageNum() } }))} />
      <MenuItem cmd="menu:thumbnail.detectPageScales"
        label={isMulti() ? t('thumbnail.detectPageScalesMulti', { count: count() }) : t('thumbnail.detectPageScales')}
        onClick={async () => {
          const { detecteerMetVoortgang } = await import('../../pdf/pagina-schalen-app.js');
          const d = state.documents[state.activeDocumentIndex];
          const alle = Array.from({ length: d?.pdfDoc?.numPages || 0 }, (_, i) => i + 1);
          await detecteerMetVoortgang(d, isMulti() ? pages() : alle);
        }} />
      <MenuItem cmd="menu:thumbnail.detectPageScalesArea"
        label={t('thumbnail.detectPageScalesArea')}
        onClick={async () => {
          const { detecteerUitGebiedMetVoortgang } = await import('../../pdf/pagina-schalen-app.js');
          await detecteerUitGebiedMetVoortgang(state.documents[state.activeDocumentIndex], t('thumbnail.pickScaleArea'));
        }} />
      <MenuItem cmd="menu:thumbnail.clearPageScale"
        label={t('thumbnail.clearPageScale')}
        disabled={!pages().some((p) => state.documents[state.activeDocumentIndex]?.pageScales?.[p])}
        onClick={async () => {
          const { zetPaginaSchalen } = await import('../../pdf/pagina-schalen-app.js');
          zetPaginaSchalen(state.documents[state.activeDocumentIndex], pages(), null);
        }} />
      <MenuItem cmd="menu:thumbnail.properties" icon={thumbnailPropertiesIcon} label={t('thumbnail.properties')} disabled={isMulti()} onClick={() => {
        import('../stores/dialogStore.js').then(m => m.openDialog('page-properties', { pageNum: pageNum() }));
      }} />
    </>
  );
}

function TextSelectionMenuContent() {
  const { t } = useTranslation('context');
  const { t: tCommon } = useTranslation('common');
  // Een blokselectie (#1448) staat niet in de selectie van de browser: de
  // opmaak- en koppelopdrachten daaronder lezen die selectie, dus alleen
  // kopiëren en kopiëren als tabel.
  const blok = () => !!state.textSelection.blok;

  return (
    <>
      {!blok() && (<>
      <MenuItem cmd="menu:textSelection.curvedLeaderSelection" label={t('textSelection.curvedLeaderSelection')} onClick={() => {
        createCalloutFromSelection();
        clearTextSelection();
      }} />

      <Separator />
      </>)}

      <MenuItem cmd="edit.copy" icon={copyIcon} label={tCommon('copy')} onClick={async () => {
        const selectedText = getSelectedText();
        if (!selectedText) return;
        try {
          await navigator.clipboard.writeText(selectedText);
        } catch {
          const textarea = document.createElement('textarea');
          textarea.value = selectedText;
          textarea.style.position = 'fixed';
          textarea.style.opacity = '0';
          document.body.appendChild(textarea);
          textarea.select();
          document.execCommand('copy');
          document.body.removeChild(textarea);
        }
      }} />
      {/* Tab-gescheiden tekst en een HTML-tabel in één keer op het klembord (#1448). */}
      <MenuItem cmd="menu:textSelection.copyAsTable" label={t('textSelection.copyAsTable')} onClick={() => { void kopieerAlsTabel(); }} />

      {!blok() && (<>
      <Separator />

      <MenuItem cmd="menu:textSelection.highlightSelection" label={t('textSelection.highlightSelection')} onClick={() => {
        createTextMarkupAnnotation('textHighlight', markeerKleur(state.preferences), 0.3);
        clearTextSelection();
      }} />
      <MenuItem cmd="menu:textSelection.commentSelection" label={t('textSelection.commentSelection')} onClick={() => {
        const markering = createTextMarkupAnnotation('textHighlight', markeerKleur(state.preferences), 0.3);
        clearTextSelection();
        if (markering) openStickyPopup(getActiveDocument().annotations.find((a) => a.id === markering.id) || markering);
      }} />
      <MenuItem cmd="menu:textSelection.strikethroughSelection" label={t('textSelection.strikethroughSelection')} onClick={() => {
        createTextMarkupAnnotation('textStrikethrough', '#FF0000', 1.0);
        clearTextSelection();
      }} />
      <MenuItem cmd="menu:textSelection.underlineSelection" label={t('textSelection.underlineSelection')} onClick={() => {
        createTextMarkupAnnotation('textUnderline', '#0000FF', 1.0);
        clearTextSelection();
      }} />

      <Separator />

      {/* Hyperlink op de geselecteerde tekst (#953): de regels worden /QuadPoints. */}
      <MenuItem cmd="menu:textSelection.linkSelection" label={t('textSelection.linkSelection')} disabled={isPdfAReadOnly()} onClick={() => {
        import('../../annotations/link/link-maken.js').then((m) => m.linkUitSelectie());
      }} />
      {/* Bladwijzer naar de geselecteerde tekst (#1157): de tekst wordt de titel. */}
      <MenuItem cmd="menu:textSelection.bookmarkSelection" icon={bookmarkIcon} label={t('textSelection.bookmarkSelection')} disabled={isPdfAReadOnly()} onClick={() => {
        import('../../ui/panels/bookmarks.js').then(m => m.addBookmark());
      }} />
      </>)}

    </>
  );
}

// De inhoud van het contextmenu (#454): een eigen chunk, die
// ContextMenuHost.jsx laadt na de start of bij het eerste openen. De host
// (altijd gemonteerd) houdt de luisteraars voor Escape en klik-buiten en
// plaatst het menu.
export default function ContextMenuInhoud() {
  return (
    <Switch>
      <Match when={menuType() === 'annotation'}>
        <AnnotationMenuContent />
      </Match>
      <Match when={menuType() === 'annotationMulti'}>
        <MultiAnnotationMenuContent />
      </Match>
      <Match when={menuType() === 'page'}>
        <PageMenuContent />
      </Match>
      <Match when={menuType() === 'textSelection'}>
        <TextSelectionMenuContent />
      </Match>
      <Match when={menuType() === 'bookmark'}>
        <BookmarkMenuContent />
      </Match>
      <Match when={menuType() === 'thumbnail'}>
        <ThumbnailMenuContent />
      </Match>
    </Switch>
  );
}
