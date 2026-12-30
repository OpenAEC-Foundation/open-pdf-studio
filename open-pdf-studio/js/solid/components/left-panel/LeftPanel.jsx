import { For, Show, Suspense, lazy, createMemo, createSignal, onMount, onCleanup } from 'solid-js';
import {
  activeTab, collapsed, toggleLeftPanelCollapsed, getoondeTabs, alleTabs, isTabZichtbaar, zetTabZichtbaar,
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
import LinksPanel from './panels/LinksPanel.jsx';
import ToolSetsPanel from './panels/ToolSetsPanel.jsx';
import StampsPanel from './panels/StampsPanel.jsx';
import { useTranslation } from '../../../i18n/useTranslation.js';

// The schedules panel (with its wizard), the annotations list, the measurements
// and the tags load when their tab is first opened.
const SchedulesPanel = lazy(() => import('./panels/SchedulesPanel.jsx'));
const AnnotationsPanel = lazy(() => import('./panels/AnnotationsPanel.jsx'));
const TagsPanel = lazy(() => import('./panels/TagsPanel.jsx'));
const MeasurementsPanel = lazy(() => import('./panels/MeasurementsPanel.jsx'));

export default function LeftPanel() {
  const schedulesOpened = createMemo((seen) => seen || activeTab() === 'schedules', false);
  const annotationsOpened = createMemo((seen) => seen || activeTab() === 'annotations', false);
  const measurementsOpened = createMemo((seen) => seen || activeTab() === 'measurements', false);
  const tagsOpened = createMemo((seen) => seen || activeTab() === 'tags', false);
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

  return (
    <>
    <div class={`left-panel${collapsed() ? ' collapsed' : ''}`} id="left-panel">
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
      <div class="left-panel-tabs" onContextMenu={openMenu}>
        <For each={getoondeTabs()}>
          {(id) => (
            <LeftPanelTab
              panelId={id}
              title={naam(id)}
              label={t(info(id).label || info(id).title)}
              icon={ICONS[id]}
            />
          )}
        </For>
      </div>

      <div class="left-panel-body">
        <ThumbnailsPanel />

        <BookmarksPanel />
        <Show when={annotationsOpened()}>
          <Suspense><AnnotationsPanel /></Suspense>
        </Show>
        <AttachmentsPanel />
        <SignaturesPanel />
        <LayersPanel />
        <FormFieldsPanel />
        <DestinationsPanel />
        <Show when={tagsOpened()}>
          <Suspense><TagsPanel /></Suspense>
        </Show>
        <LinksPanel />
        <Show when={measurementsOpened()}>
          <Suspense><MeasurementsPanel /></Suspense>
        </Show>
        <Show when={schedulesOpened()}>
          <Suspense><SchedulesPanel /></Suspense>
        </Show>
        <ToolSetsPanel />
        <StampsPanel />
        <Show when={activeTab() === 'annotation-layers'}>
          <div class="left-panel-content active"><AnnotationLayersPanel inTab /></div>
        </Show>
        {/* Standaard uit (#1395): de eigenschappen en de tekengereedschappen
            ook als tabblad, zodat alles aan één kant kan staan. */}
        <Show when={activeTab() === 'properties'}>
          <div class="left-panel-content active" onMouseDown={(e) => e.stopPropagation()} onClick={(e) => e.stopPropagation()}>
            <PropertiesPanel inTab />
          </div>
        </Show>
        <Show when={activeTab() === 'drawing-tools'}>
          <div class="left-panel-content active left-panel-tools" onContextMenu={showPaletteCtxMenu}><ToolList inTab /></div>
        </Show>
      </div>

      <button class="left-panel-toggle" id="left-panel-toggle" title={t('leftPanel.togglePanel')} onClick={toggleLeftPanelCollapsed}>
        <span innerHTML={toggleIcon}></span>
      </button>
    </div>
    <div class="panel-resize-handle" id="left-panel-resize"></div>
    </>
  );
}
