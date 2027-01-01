import TitleBar from './components/TitleBar.jsx';
import Ribbon from './components/ribbon/Ribbon.jsx';
import DocumentTabs from './components/DocumentTabs.jsx';
import CanvasScrollbars from './components/CanvasScrollbars.jsx';
import ViewportGuides from './components/ViewportGuides.jsx';
import LeftPanel from './components/left-panel/LeftPanel.jsx';
import ElementVisibilityPanel from './components/left-panel/ElementVisibilityPanel.jsx';
import AnnotationLayersPanel from './components/left-panel/AnnotationLayersPanel.jsx';
import FindBar from './components/FindBar.jsx';
import ReadAloudBar from './components/ReadAloudBar.jsx';
import FormFieldsBar from './components/FormFieldsBar.jsx';
import PdfABar from './components/PdfABar.jsx';
import ThreeDView, { ThreeDSnapshotBar } from './components/ThreeDLazy.jsx';
import BeveiligdBar from './components/BeveiligdBar.jsx';
import AlleenLezenBar from './components/AlleenLezenBar.jsx';
import RecoverySizeBar from './components/RecoverySizeBar.jsx';
import HandtekeningBar from './components/HandtekeningBar.jsx';
import NotificationBar from './components/NotificationBar.jsx';
import PropertiesPanel from './components/properties-panel/PropertiesPanel.jsx';
import StatusBar from './components/StatusBar.jsx';
import AppMenu from './components/app-menu/AppMenu.jsx';
import DialogHost from './components/DialogHost.jsx';
import ContextMenu from './components/ContextMenuHost.jsx';
import LoadingOverlay from './components/LoadingOverlay.jsx';
import TypeLengthHUD from './components/TypeLengthHUD.jsx';
import KeystrokeOverlay from './components/KeystrokeOverlay.jsx';
import BoxSizeOverlay from './components/BoxSizeOverlay.jsx';
import SketchModeBar from './components/SketchModeBar.jsx';
import CompareView from './components/compare/CompareViewLazy.jsx';
import SplitPane from './components/SplitPane.jsx';
import { DockedToolPalette, FloatingToolPalette, DockTargets, PaletteContextMenu } from './components/ToolPalette.jsx';
import { DockedExtPalette, FloatingExtPalette, ExtDockTargets } from './components/ExtensionToolPalette.jsx';
import { DockedSymbolPalette, FloatingSymbolPalette, SymbolSettingsDialog } from './components/SymbolPaletteLazy.jsx';
import SchedulePanel from './components/SchedulePanel.jsx';
import { editorOpen } from './stores/symbolEditStore.js';
const SymbolTypeEditor = lazy(() => import('./components/symbol-edit/SymbolTypeEditor.jsx'));
import MiniLog from './components/MiniLog.jsx';
import { getRegisteredPalettes } from '../plugins/palette-registry.js';
import { leftOrder, rightOrder, topOrder, bottomOrder } from './stores/paletteOrder.js';
import { useTranslation } from '../i18n/useTranslation.js';
import { isTauri } from '../core/platform.js';
import { meldLegeStart, WEB_SESSIE_SLEUTEL } from '../core/sessie-herstel.js';
import { lazy, createMemo, For, ErrorBoundary, Show, createEffect, onCleanup } from 'solid-js';
import { state, getActiveDocument } from '../core/state.js';
import { contentViewFilter } from '../pdf/content-view.js';
import { pasUiSchaalToe, haalUiSchaalWeg } from '../core/ui-scale.js';

function OrderedDockedPalettes(props) {
  const order = () => ({ left: leftOrder, right: rightOrder, top: topOrder, bottom: bottomOrder }[props.side] || rightOrder)();
  const extPalettes = () => getRegisteredPalettes();

  // Build list of all palette ids: 'tool' (built-in) + extension palette ids
  const allIds = () => {
    const o = order();
    const extIds = extPalettes().map(p => p.id);
    const all = ['tool', 'symbols', ...extIds];
    // Ordered ones first, then any remaining (for palettes not yet in the order list)
    const ordered = [...o.filter(id => all.includes(id)), ...all.filter(id => !o.includes(id))];
    // Right side: first docked should be closest to the edge (rightmost in DOM), so reverse
    return props.side === 'right' ? ordered.slice().reverse() : ordered;
  };

  return (
    <For each={allIds()}>
      {(id) => {
        if (id === 'tool') {
          return <DockedToolPalette side={props.side} />;
        }
        if (id === 'symbols') {
          return <DockedSymbolPalette side={props.side} />;
        }
        const descriptor = extPalettes().find(p => p.id === id);
        return descriptor ? <DockedExtPalette side={props.side} descriptor={descriptor} /> : null;
      }}
    </For>
  );
}

function DesktopApp() {
  const editorGebruikt = createMemo(eerder => eerder || editorOpen(), false);
  // Interface size for low vision (#883): stylesheet sizes follow --ui-scale.
  createEffect(() => pasUiSchaalToe(state.preferences.uiScale));
  onCleanup(() => haalUiSchaalWeg());
  const { t } = useTranslation('common');
  const extPalettes = () => getRegisteredPalettes();

  return (
    <>
      <TitleBar />

      <div class="ribbon-container">
        <Ribbon />
      </div>

      <NotificationBar />
      <DocumentTabs />

      <div class="content">
        <LeftPanel />
        <ElementVisibilityPanel />
        <AnnotationLayersPanel />
        <OrderedDockedPalettes side="left" />

        <div class="main-view">
          <DockTargets />
          <For each={extPalettes()}>
            {(p) => <ExtDockTargets descriptor={p} />}
          </For>
          {/* Top dock: palettes as a horizontal strip above the page view. */}
          <div class="palette-dock-row palette-dock-top">
            <OrderedDockedPalettes side="top" />
          </div>
          <FindBar />
          <ReadAloudBar />

          <div id="placeholder">
            <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M7 21h10a2 2 0 002-2V9.414a1 1 0 00-.293-.707l-5.414-5.414A1 1 0 0012.586 3H7a2 2 0 00-2 2v14a2 2 0 002 2z" />
            </svg>
            <h2>{t('noDocuments')}</h2>
            <p>{t('noDocumentsHint')}</p>
            {/* De webversie bewaart geen sessie. Dat zeggen is eerlijker dan
                een voorkeur die daar nooit iets doet (#456). */}
            <Show when={meldLegeStart({ inTauri: isTauri() })}>
              <p class="placeholder-note">{t(WEB_SESSIE_SLEUTEL)}</p>
            </Show>
          </div>

          <FormFieldsBar />

          <PdfABar />
          <ThreeDSnapshotBar />
          <BeveiligdBar />
          <AlleenLezenBar />
          <RecoverySizeBar />

          <HandtekeningBar />

          {/* Gesplitste weergave (#715): zonder splitsing is #split-host
              `display: contents` en staat #pdf-container gewoon in .main-view. */}
          <div id="split-host" class="split-host">
            <div id="pdf-container">
              <div id="canvas-wrapper" style={{ '--pdf-content-filter': contentViewFilter(getActiveDocument()?.pdfContentView) }}>
                <div id="canvas-container" class="single-page-container">
                  <canvas id="pdf-canvas"></canvas>
                  <canvas id="text-highlight-canvas"></canvas>
                  <canvas id="annotation-canvas"></canvas>
                </div>
                <div id="continuous-container" class="continuous-container"></div>
              </div>
              <CanvasScrollbars />
              <ViewportGuides />
              <CompareView />
            </div>
            <SplitPane />
          </div>
          <ThreeDView />
          {/* Bottom dock: a horizontal strip below the page view. */}
          <div class="palette-dock-row palette-dock-bottom">
            <OrderedDockedPalettes side="bottom" />
          </div>
        </div>

        <OrderedDockedPalettes side="right" />
        <PropertiesPanel />
      </div>

      <StatusBar />

      <AppMenu />
      <DialogHost />
      <ContextMenu />
      <FloatingToolPalette />
      <FloatingSymbolPalette />
      <For each={extPalettes()}>
        {(p) => <FloatingExtPalette descriptor={p} />}
      </For>
      <PaletteContextMenu />
      <SymbolSettingsDialog />
      <Show when={editorGebruikt()}><SymbolTypeEditor /></Show>
      <SchedulePanel />
      {/* MiniLog floating engine-log overlay removed per user request. */}
      <LoadingOverlay />
      <TypeLengthHUD />
      <KeystrokeOverlay />
      <BoxSizeOverlay />
      <SketchModeBar />
    </>
  );
}

// De mobiele weergave (MobileApp.jsx) is een eigen chunk (#454): main.js
// laadt hem vóór render() als isMobile() waar is en tekent hem dan in plaats
// van dit bureaubladvenster.
export default function App() {
  return <DesktopApp />;
}
