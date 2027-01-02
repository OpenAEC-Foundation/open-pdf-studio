import { DEFAULT_ZOOM_DPI, MIN_ZOOM_INVOER, MAX_ZOOM_INVOER, leesZoomInvoer } from '../../../core/zoom-display.js';
import { normalizeInitialZoom } from '../../../pdf/initial-zoom.js';
import { createSignal, onCleanup, Show } from 'solid-js';
import { useTranslation, localizeNumber } from '../../../i18n/useTranslation.js';
import { openDialog } from '../../stores/dialogStore.js';
import { volgSchermschaal, kalibratieVoor, zetKalibratie, wisKalibratie } from '../../../pdf/schermkalibratie.js';
import PrefSelect from './PrefSelect.jsx';
import PrefColorPicker from './PrefColorPicker.jsx';
import { STANDAARD_ACHTERGROND, normaliseerAchtergrond } from '../../../pdf/pagina-achtergrond.js';
import { PAGINA_INDELINGEN, normaliseerIndeling } from '../../../core/standaard-weergave.js';

// Page sharpening levels 0-4 (render-sharpen.js), written out so every key
// used here is findable in the locale files.
const SHARPEN_LEVELS = [
  'pageDisplay.pageSharpenLevel0',
  'pageDisplay.pageSharpenLevel1',
  'pageDisplay.pageSharpenLevel2',
  'pageDisplay.pageSharpenLevel3',
  'pageDisplay.pageSharpenLevel4',
];

// The layouts a document can open in (#1289), written out so every key used
// here is findable in the locale files.
const LAYOUT_LABELS = {
  single: 'pageDisplay.layoutSingle',
  continuous: 'pageDisplay.layoutContinuous',
  facing: 'pageDisplay.layoutFacing',
  book: 'pageDisplay.layoutBook',
};

export default function PageDisplayTab(props) {
  const { t } = useTranslation('preferences');
  const p = props.prefs;
  const initialZoom = () => normalizeInitialZoom(p.initialZoom[0]());

  // Schermkalibratie voor Werkelijke grootte (#520), per schermschaal. De
  // wijziging gaat in het voorkeurensignaal; pas Opslaan legt hem vast.
  const [dpr, setDpr] = createSignal(window.devicePixelRatio || 1);
  onCleanup(volgSchermschaal(window, setDpr));
  const schaalProcent = () => Math.round(dpr() * 100);
  const huidig = () => kalibratieVoor(p.screenCalibration[0](), dpr());

  function kalibreer() {
    // De dialoog toont de schaal bij openen. Schrijf ook naar die sleutel
    // als het venster vóór het bevestigen naar een ander scherm verhuist.
    const schaal = dpr();
    openDialog('screen-calibration', {
      pxPerInch: huidig(),
      dpr: schaal,
      onApply: (pxPerInch) => p.screenCalibration[1](zetKalibratie(p.screenCalibration[0](), schaal, pxPerInch)),
    });
  }

  function verwijder() {
    p.screenCalibration[1](wisKalibratie(p.screenCalibration[0](), dpr()));
  }

  return (
    <>
      {/* The layout a document opens in (#1289). Open documents keep theirs. */}
      <fieldset class="pref-fieldset">
        <legend>{t('pageDisplay.pageLayout')}</legend>
        <div class="pref-row">
          <label>{t('pageDisplay.defaultLayout')}</label>
          <PrefSelect
            id="pref-default-page-layout"
            value={() => normaliseerIndeling(p.defaultViewMode[0]())}
            setValue={p.defaultViewMode[1]}
            options={PAGINA_INDELINGEN.map((naam) => ({ value: naam, label: t(LAYOUT_LABELS[naam]) }))}
            style={{ width: '200px' }}
          />
        </div>
        <div class="pref-row">
          <span class="pref-hint">{t('pageDisplay.defaultLayoutHint')}</span>
        </div>
      </fieldset>
      <fieldset class="pref-fieldset">
        <legend>{t('pageDisplay.rendering')}</legend>
        <div class="pref-row">
          <label for="pref-initial-zoom">{t('pageDisplay.initialZoom')}</label>
          <select id="pref-initial-zoom" value={typeof initialZoom() === 'number' ? 'percent' : initialZoom()}
            onChange={e => p.initialZoom[1](e.target.value === 'percent' ? 100 : e.target.value)}>
            <option value="page">{t('ribbon:home.fitPageLabel')}</option>
            <option value="width">{t('ribbon:home.fitWidth')}</option>
            <option value="percent">{t('common:custom')} (%)</option>
          </select>
          <Show when={typeof initialZoom() === 'number'}>
            <input id="pref-initial-zoom-percent" type="text" inputmode="decimal" data-getal
              aria-label={`${t('pageDisplay.initialZoom')} (%)`}
              min={MIN_ZOOM_INVOER} max={MAX_ZOOM_INVOER} value={initialZoom()}
              onChange={e => {
                const percent = leesZoomInvoer(e.target.value) ?? initialZoom();
                p.initialZoom[1](percent);
                e.target.value = String(percent);
              }} />
          </Show>
        </div>
        <div class="pref-row pref-checkbox-row">
          <label class="pref-checkbox-label">
            <input type="checkbox" checked={p.thinLines[0]()} onChange={e => p.thinLines[1](e.target.checked)} />
            <span>{t('pageDisplay.thinLines')}</span>
          </label>
        </div>
        <div class="pref-row pref-checkbox-row">
          <label class="pref-checkbox-label">
            <input type="checkbox" checked={p.showScrollbars[0]()} onChange={e => p.showScrollbars[1](e.target.checked)} />
            <span>{t('pageDisplay.showScrollbars')}</span>
          </label>
        </div>
        <div class="pref-row pref-checkbox-row">
          <label class="pref-checkbox-label">
            <input type="checkbox" checked={p.progressiveRender[0]()} onChange={e => p.progressiveRender[1](e.target.checked)} />
            <span>{t('pageDisplay.progressiveRender')}</span>
          </label>
        </div>
        <div class="pref-row">
          <label>{t('pageDisplay.pageSharpen')}</label>
          <PrefSelect
            value={p.pageSharpen[0]}
            setValue={p.pageSharpen[1]}
            options={SHARPEN_LEVELS.map((key, v) => ({ value: v, label: t(key) }))}
          />
        </div>
        {/* Background color around and between the pages (#859). */}
        <div class="pref-row">
          <label>{t('pageDisplay.backgroundColor')}</label>
          <span class="pref-inline-buttons" id="pref-page-background">
            <PrefColorPicker value={() => p.pageBackgroundColor[0]() || STANDAARD_ACHTERGROND} setValue={(v) => p.pageBackgroundColor[1](normaliseerAchtergrond(v))} />
            <button class="pref-btn pref-btn-secondary" id="pref-page-background-default" disabled={!p.pageBackgroundColor[0]()} onClick={() => p.pageBackgroundColor[1]('')}>{t('pageDisplay.backgroundColorDefault')}</button>
          </span>
        </div>
        <div class="pref-row">
          <span class="pref-hint">{t('pageDisplay.backgroundColorHint')}</span>
        </div>
      </fieldset>
      <fieldset class="pref-fieldset">
        <legend>{t('pageDisplay.actualSize')}</legend>
        {/* Without a calibration for this screen the dpi below defines 100%;
            a calibration (#520) takes precedence for every screen at that scale. */}
        <div class="pref-row">
          <label for="pref-zoom-dpi">{t('pageDisplay.zoomDpi')}</label>
          <input id="pref-zoom-dpi" aria-describedby="pref-zoom-dpi-hint pref-calibration-displays"
            type="text" inputmode="decimal" data-getal min="50" max="300" value={p.zoomDpi[0]()} onInput={e => p.zoomDpi[1](parseInt(e.target.value) || 96)} />
        </div>
        <div class="pref-row">
          <span class="pref-hint" id="pref-zoom-dpi-hint">{t('pageDisplay.zoomDpiHint', { dpi: DEFAULT_ZOOM_DPI })}</span>
        </div>
        <div class="pref-row">
          <span class="pref-status-text" role="status">
            <Show when={huidig() != null} fallback={t('pageDisplay.calibrationNone', { scale: schaalProcent() })}>
              {t('pageDisplay.calibrationActive', { scale: schaalProcent(), ppi: localizeNumber(huidig()) })}
            </Show>
          </span>
          <span class="pref-inline-buttons">
            <button class="pref-btn pref-btn-secondary" onClick={kalibreer}>{t('pageDisplay.calibrate')}</button>
            <button class="pref-btn pref-btn-secondary" disabled={huidig() == null} onClick={verwijder}>{t('pageDisplay.removeCalibration')}</button>
          </span>
        </div>
        <div class="pref-row">
          <span class="pref-hint" id="pref-calibration-displays">{t('pageDisplay.calibrationDisplays')}</span>
        </div>
        <div class="pref-row">
          <span class="pref-hint">{t('pageDisplay.calibrationHint')}</span>
        </div>
      </fieldset>
      <fieldset class="pref-fieldset">
        <legend>{t('pageDisplay.panels')}</legend>
        <div class="pref-row pref-checkbox-row">
          <label class="pref-checkbox-label">
            <input type="checkbox" checked={p.propertiesPanelVisible[0]()} onChange={e => p.propertiesPanelVisible[1](e.target.checked)} />
            <span>{t('pageDisplay.showPropertiesPanel')}</span>
          </label>
        </div>
        <div class="pref-row pref-checkbox-row">
          <label class="pref-checkbox-label">
            <input type="checkbox" checked={p.toolPaletteVisible[0]()} onChange={e => p.toolPaletteVisible[1](e.target.checked)} />
            <span>{t('pageDisplay.showToolPalette')}</span>
          </label>
        </div>
      </fieldset>
    </>
  );
}
