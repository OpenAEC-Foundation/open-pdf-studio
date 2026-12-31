import { Portal } from 'solid-js/web';
import { panelDrag } from './panel-tab-drag.js';
import { For, Show, Suspense, lazy, createMemo, createSignal, onMount, onCleanup } from 'solid-js';
import {
  isTabActive, collapsed, toggleLeftPanelCollapsed, tabsOnSide, alleTabs, isTabZichtbaar, zetTabZichtbaar,
  isRight, rightCollapsed, toggleRightPanelCollapsed,
} from '../../stores/leftPanelStore.js';
import { LEFT_PANEL_TABS } from '../../data/leftPanelTabs.js';
import { propertiesIcon, toolPaletteIcon, annotationLayersIcon } from '../../data/ribbonIcons.js';
import { openDialog } from '../../stores/dialogStore.js';
import { houdMenuInBeeld } from '../palette-grenzen.js';
import AnnotationLayersPanel from './AnnotationLayersPanel.jsx';
import PropertiesPanel from '../properties-panel/PropertiesPanel.jsx';
import { ToolList, showPaletteCtxMenu } from '../ToolPalette.jsx';
import LeftPanelTab from './LeftPanelTab.jsx';
import {
  thumbnailsIcon, bookmarksIcon, annotationsIcon, attachmentsIcon,
  signaturesIcon, layersIcon, formFieldsIcon, destinationsIcon,
  tagsIcon, linksIcon, measurementsIcon, schedulesIcon, toolSetsIcon, stampsIcon, toggleIcon
} from '../../data/leftPanelIcons.js';
import ThumbnailsPanel from './panels/ThumbnailsPanel.jsx';
import BookmarksPanel from './panels/BookmarksPanel.jsx';
import AttachmentsPanel from './panels/AttachmentsPanel.jsx';
import SignaturesPanel from './panels/SignaturesPanel.jsx';
import LayersPanel from './panels/LayersPanel.jsx';
import FormFieldsPanel from './panels/FormFieldsPanel.jsx';
import DestinationsPanel from './panels/DestinationsPanel.jsx';
import TagsPanel from './panels/TagsPanel.jsx';
import LinksPanel from './panels/LinksPanel.jsx';
import MeasurementsPanel from './panels/MeasurementsPanel.jsx';
import ToolSetsPanel from './panels/ToolSetsPanel.jsx';
import StampsPanel from './panels/StampsPanel.jsx';
import { useTranslation } from '../../../i18n/useTranslation.js';

// The schedules panel (with its wizard) and the annotations list load when
// their tab is first opened.
const SchedulesPanel = lazy(() => import('./panels/SchedulesPanel.jsx'));
const AnnotationsPanel = lazy(() => import('./panels/AnnotationsPanel.jsx'));

export default function LeftPanel() {
  const schedulesOpened = createMemo((seen) => seen || isTabActive('schedules'), false);
  const annotationsOpened = createMemo((seen) => seen || isTabActive('annotations'), false);
  const { t } = useTranslation('properties');

  const ICONS = {
    thumbnails: thumbnailsIcon, bookmarks: bookmarksIcon, annotations: annotationsIcon, attachments: attachmentsIcon,
    signatures: signaturesIcon, layers: layersIcon, 'annotation-layers': annotationLayersIcon, 'form-fields': formFieldsIcon,
    destinations: destinationsIcon, tags: tagsIcon, links: linksIcon, measurements: measurementsIcon, schedules: schedulesIcon,
    'tool-sets': toolSetsIcon, stamps: stampsIcon, properties: propertiesIcon, 'drawing-tools': toolPaletteIcon,
  };
  const info = (id) => LEFT_PANEL_TABS.find((tab) => tab.id === id);
  const naam = (id) => t(info(id).title);

  // Rechtsklikken op de tabstrook (#1616): elk tabblad tonen of verbergen.
  // De volgorde staat in het venster Interface aanpassen.
  const [menu, setMenu] = createSignal(null);
  const openMenu = (e) => { e.preventDefault(); setMenu({ x: e.clientX, y: e.clientY }); };
  onMount(() => {
    const sluit = (e) => { if (menu() && !e.target.closest?.('.left-panel-menu')) setMenu(null); };
    const esc = (e) => { if (e.key === 'Escape') setMenu(null); };
    document.addEventListener('mousedown', sluit, true);
    document.addEventListener('keydown', esc);
    onCleanup(() => {
      document.removeEventListener('mousedown', sluit, true);
      document.removeEventListener('keydown', esc);
    });
  });

  const [indicator, setIndicator] = createSignal(null);
  const drag = panelDrag(setIndicator);
  onCleanup(drag.cancel);
  let leftBody, rightBody;
  // Portal keeps each panel instance and its document bindings alive on moves.
  const Dock = props => {
    const body = createMemo(() => isRight(props.id) ? rightBody : leftBody);
    return (
      <Portal mount={body()} ref={el => { el.style.display = 'contents'; }}>
        {props.children}
      </Portal>
    );
  };
  const Strip = props => (
    <div class="left-panel-tabs" id={props.right ? "right-panel-tabs" : undefined} onContextMenu={openMenu}>
      <For each={tabsOnSide(props.right)}>
        {(id) => (
          <LeftPanelTab
            panelId={id} drag={drag}
            title={naam(id)}
            label={t(info(id).label || info(id).title)}
            icon={ICONS[id]}
          />
        )}
      </For>
    </div>
  );

  return (
    <>
      <Show when={menu()}>
        <div class="tp-ctx-menu left-panel-menu" role="menu"
          style={{ left: `${menu().x}px`, top: `${menu().y}px` }}
          ref={(el) => requestAnimationFrame(() => houdMenuInBeeld(el))}
          onContextMenu={(e) => e.preventDefault()}>
          <For each={alleTabs()}>
            {(id) => (
              <div class="tp-ctx-menu-item" role="menuitemcheckbox" data-panel-toggle={id}
                aria-checked={isTabZichtbaar(id) ? 'true' : 'false'}
                onClick={() => zetTabZichtbaar(id, !isTabZichtbaar(id))}>
                <span class="tp-ctx-check">{isTabZichtbaar(id) ? '\u2713' : ''}</span>
                <span>{naam(id)}</span>
              </div>
            )}
          </For>
          <div class="tp-ctx-menu-sep" role="separator" />
          <div class="tp-ctx-menu-item" role="menuitem" data-customize="panels"
            onClick={() => { setMenu(null); openDialog('customize-interface', { tab: 'panels' }); }}>
            <span class="tp-ctx-check" />
            <span>{t('preferences:keyboardShortcuts.customize')}</span>
          </div>
        </div>
      </Show>
    <div id="left-panel" class="left-panel"
      classList={{ collapsed: collapsed(), 'panel-empty': !tabsOnSide(false).length }}>
      <Strip right={false} />
      <div class="left-panel-body" ref={leftBody} />

      <button class="left-panel-toggle" id="left-panel-toggle" title={t('leftPanel.togglePanel')} onClick={toggleLeftPanelCollapsed}>
        <span innerHTML={toggleIcon}></span>
      </button>
    </div>
    <div class="panel-resize-handle" id="left-panel-resize"></div>
    <div id="right-panel" class="left-panel"
      classList={{ collapsed: rightCollapsed(), 'panel-empty': !tabsOnSide(true).length }}>
      <Strip right={true} />
      <div class="left-panel-body" ref={rightBody} />
      <button class="left-panel-toggle" title={t('leftPanel.togglePanel')} onClick={toggleRightPanelCollapsed}>
        <span innerHTML={toggleIcon}></span>
      </button>
    </div>
    <Show when={indicator()}>{pos => (
      <div class="panel-drop-indicator" style={{
        left: pos().left + 'px', top: pos().top + 'px', width: pos().width + 'px', height: pos().height + 'px',
      }} />
    )}</Show>
      <Dock id="thumbnails"><ThumbnailsPanel /></Dock>
      <Dock id="bookmarks"><BookmarksPanel /></Dock>
      <Dock id="annotations">
        <Show when={annotationsOpened()}>
          <Suspense><AnnotationsPanel /></Suspense>
        </Show>
      </Dock>
      <Dock id="attachments"><AttachmentsPanel /></Dock>
      <Dock id="signatures"><SignaturesPanel /></Dock>
      <Dock id="layers"><LayersPanel /></Dock>
      <Dock id="form-fields"><FormFieldsPanel /></Dock>
      <Dock id="destinations"><DestinationsPanel /></Dock>
      <Dock id="tags"><TagsPanel /></Dock>
      <Dock id="links"><LinksPanel /></Dock>
      <Dock id="measurements"><MeasurementsPanel /></Dock>
      <Dock id="schedules">
        <Show when={schedulesOpened()}>
          <Suspense><SchedulesPanel /></Suspense>
        </Show>
      </Dock>
      <Dock id="tool-sets"><ToolSetsPanel /></Dock>
      <Dock id="stamps"><StampsPanel /></Dock>
      <Dock id="annotation-layers">
        <Show when={isTabActive('annotation-layers')}>
          <div class="left-panel-content active"><AnnotationLayersPanel inTab /></div>
        </Show>
      </Dock>
      <Dock id="properties">
        <Show when={isTabActive('properties')}>
          <div class="left-panel-content active" onMouseDown={(e) => e.stopPropagation()} onClick={(e) => e.stopPropagation()}>
            <PropertiesPanel inTab />
          </div>
        </Show>
      </Dock>
      <Dock id="drawing-tools">
        <Show when={isTabActive('drawing-tools')}>
          <div class="left-panel-content active left-panel-tools" onContextMenu={showPaletteCtxMenu}><ToolList inTab /></div>
        </Show>
      </Dock>
    </>
  );
}
