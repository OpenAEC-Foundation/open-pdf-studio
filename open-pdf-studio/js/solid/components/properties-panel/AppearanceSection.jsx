import { BLEND_MODES } from '../../../annotations/blend-modes.js';
import { LIJNTYPEN, importedDashPattern } from '../../../annotations/line-types.js';
import { GEOMETRIC_LINE_STYLES, supportsGeometricLineStyle } from '../../../annotations/geometric-line-styles.js';
import { getActiveDocument } from '../../../core/state.js';
import { Show, For, createSignal, createEffect } from 'solid-js';
import { annotProps, sectionVis, updateAnnotProp, getLineWidthLabel, cycleSelectNext } from '../../stores/propertiesStore.js';
import CollapsibleSection from './CollapsibleSection.jsx';
import ColorPalettePicker from './ColorPalettePicker.jsx';
import PrefComboBox from '../preferences/PrefComboBox.jsx';
import Dialog from '../Dialog.jsx';
import LineStyleSelect from '../LineStyleSelect.jsx';
import { VLAKKEN_MET_VULDEKKING } from '../../../annotations/vul-dekking.js';
import { GEEN_RAND, randstijlKeuze } from '../../../annotations/randstijl.js';
import { useTranslation } from '../../../i18n/useTranslation.js';
import { state } from '../../../core/state.js';
import { savePreferences } from '../../../core/preferences.js';
import {
  getStylePresets, createStylePreset, deleteStylePreset, renameStylePreset,
  applyStylePresetById, copyStyleFromSelection, pasteStyleToSelection, copiedStyle,
} from '../../stores/stylePresetsStore.js';

export default function AppearanceSection() {
  const { t } = useTranslation('properties');
  const { t: tRibbon } = useTranslation('ribbon');
  const { t: tCommon } = useTranslation('common');
  const geometricStylesAvailable = () => annotProps.multiCount > 0
    ? (getActiveDocument()?.selectedAnnotations || []).every(a => supportsGeometricLineStyle(a.type))
    : supportsGeometricLineStyle(annotProps.type);
  const isLocked = () => annotProps.locked === true || annotProps.locked === 'mixed';
  // Aparte dekking voor lijn en vulling (#685): zonder vulling of zonder rand
  // heeft die dekking niets om op te werken; het veld blijft zichtbaar maar
  // staat uit.
  const geenVulling = () => {
    const fc = annotProps.fillColor;
    return !fc || fc === 'none' || fc === 'transparent';
  };
  const geenRand = () => annotProps.strokeColor === 'none' || annotProps.strokeColor === 'transparent';
  // Bij een meetvlak of gevuld vlak werkt de lijndekking ook op label en
  // arcering (#1603); daar blijft het veld dus bruikbaar zonder rand.
  const lijnDekkingUit = () => isLocked() || (sectionVis.aparteDekking && geenRand()
    && !VLAKKEN_MET_VULDEKKING.has(annotProps.type));
  const vulDekkingUit = () => isLocked() || (sectionVis.aparteDekking && geenVulling());

  // ── Benoemde lijnstijl-presets (issue #268) ──────────────────────────────
  const [createOpen, setCreateOpen] = createSignal(false);
  const [manageOpen, setManageOpen] = createSignal(false);
  const [presetName, setPresetName] = createSignal('');
  let nameInputRef;

  const presets = () => getStylePresets();
  // Preset-UI alleen tonen wanneer de sectie echte stijl-controls bevat.
  const showsStyleControls = () =>
    sectionVis.fillColorGroup || sectionVis.strokeColorGroup || sectionVis.colorGroup ||
    sectionVis.opacityGroup || sectionVis.lineWidthGroup || sectionVis.borderStyleGroup || sectionVis.boxShapeGroup;

  const handleApplyPreset = (e) => {
    const id = e.target.value;
    if (id) applyStylePresetById(id);
    // Terug naar de placeholder zodat dezelfde preset opnieuw gekozen kan worden.
    e.target.selectedIndex = 0;
  };

  const openCreateDialog = () => {
    setPresetName(`${t('stylePresets.defaultName')} ${presets().length + 1}`);
    setCreateOpen(true);
    requestAnimationFrame(() => { nameInputRef?.focus(); nameInputRef?.select(); });
  };

  const confirmCreate = () => {
    if (createStylePreset(presetName())) setCreateOpen(false);
  };

  return (
    <Show when={sectionVis.appearance}>
      <CollapsibleSection title={t('appearance.title')} name="appearance" id="prop-appearance-section">
        <Show when={showsStyleControls()}>
          <div class="property-group">
            <label>{t('stylePresets.label')}</label>
            <div class="style-preset-row">
              <select
                id="prop-style-preset-select"
                disabled={isLocked() || presets().length === 0}
                onChange={handleApplyPreset}
              >
                <option value="">
                  {presets().length > 0 ? t('stylePresets.applyPlaceholder') : t('stylePresets.noPresets')}
                </option>
                <For each={presets()}>
                  {(p) => <option value={p.id}>{p.name}</option>}
                </For>
              </select>
              <button
                class="prop-action-btn style-preset-manage-btn"
                title={t('stylePresets.manage')}
                disabled={presets().length === 0}
                onClick={() => setManageOpen(true)}
              >{'⋯'}</button>
            </div>
          </div>
        </Show>

        <Show when={sectionVis.iconGroup}>
          <div class="property-group">
            <label>{t('appearance.icon')}</label>
            <select value={annotProps.icon} disabled={isLocked()}
              onDblClick={cycleSelectNext}
              onChange={(e) => updateAnnotProp('icon', e.target.value)}>
              <Show when={annotProps.icon === 'mixed'}>
                <option value="mixed" disabled hidden>{tCommon('mixed')}</option>
              </Show>
              <Show when={sectionVis.attachmentGroup} fallback={<>
                <option value="comment">{t('appearance.iconComment')}</option>
                <option value="note">{t('appearance.iconNote')}</option>
                <option value="help">{t('appearance.iconHelp')}</option>
                <option value="insert">{t('appearance.iconInsert')}</option>
                <option value="key">{t('appearance.iconKey')}</option>
                <option value="newparagraph">{t('appearance.iconNewParagraph')}</option>
                <option value="paragraph">{t('appearance.iconParagraph')}</option>
                <option value="check">{t('appearance.iconCheck')}</option>
                <option value="circle">{t('appearance.iconCircle')}</option>
                <option value="cross">{t('appearance.iconCross')}</option>
                <option value="star">{t('appearance.iconStar')}</option>
              </>}>
                {/* Bijlage-annotatie (#376): de vier /Name-waarden van de specificatie. */}
                <option value="paperclip">{t('appearance.iconPaperclip')}</option>
                <option value="pushpin">{t('appearance.iconPushPin')}</option>
                <option value="graph">{t('appearance.iconGraph')}</option>
                <option value="tag">{t('appearance.iconTag')}</option>
              </Show>
            </select>
          </div>
        </Show>

        <Show when={sectionVis.fillColorGroup}>
          <ColorPalettePicker
            label={t('appearance.fillColor')}
            color={() => annotProps.fillColor}
            showNone={sectionVis.fillNoneAllowed !== false}
            disabled={isLocked()}
            onColorChange={(color) => updateAnnotProp('fillColor', color)}
            onNone={() => updateAnnotProp('fillColor', null)}
          />
        </Show>

        <Show when={sectionVis.strokeColorGroup}>
          <ColorPalettePicker
            label={t('appearance.strokeColor')}
            color={() => {
              const sc = annotProps.strokeColor;
              if (sc === 'none' || sc === 'transparent') return null;
              // Unset strokeColor still draws a border, falling back to
              // .color (see rendering.js) — show that in the swatch instead
              // of a misleading "None".
              return sc || annotProps.color || null;
            }}
            showNone={sectionVis.strokeNoneAllowed}
            disabled={isLocked()}
            onColorChange={(color) => updateAnnotProp('strokeColor', color)}
            onNone={() => updateAnnotProp('strokeColor', 'none')}
          />
        </Show>

        <Show when={sectionVis.colorGroup}>
          <ColorPalettePicker
            label={t('appearance.color')}
            color={() => annotProps.color}
            showNone={false}
            disabled={isLocked()}
            onColorChange={(color) => updateAnnotProp('color', color)}
          />
        </Show>

        {/* Vectorknipsel (#1024): alle lijnen in één kleur, of de eigen kleuren. */}
        <Show when={sectionVis.lijnKleurGroup}>
          <ColorPalettePicker
            label={t('appearance.lineworkColor')}
            color={() => annotProps.lijnKleur}
            showNone={true}
            disabled={isLocked()}
            onColorChange={(color) => updateAnnotProp('lijnKleur', color || null)}
          />
        </Show>

        <Show when={sectionVis.opacityGroup}>
          <div class="property-group">
            <label for="prop-blend-mode">{tRibbon('format.blendLabel')}</label>
            <select id="prop-blend-mode" value={annotProps.blendMode} disabled={isLocked()}
              title={tRibbon('format.blendHint')} onDblClick={cycleSelectNext}
              onChange={(e) => updateAnnotProp('blendMode', e.target.value)}>
              <Show when={annotProps.blendMode === 'mixed'}>
                <option value="mixed" disabled hidden>{tCommon('mixed')}</option>
              </Show>
              <For each={BLEND_MODES}>{mode =>
                <option value={mode}>{tRibbon(`format.blend.${mode}`, mode)}</option>
              }</For>
            </select>
          </div>
        </Show>

        <Show when={sectionVis.opacityGroup}>
          <div class="property-group">
            <label>{sectionVis.aparteDekking ? t('appearance.strokeOpacity') : t('appearance.opacity')}</label>
            <PrefComboBox
              value={() => annotProps.opacity}
              setValue={(val) => updateAnnotProp('opacity', val)}
              options={[100, 90, 80, 70, 60, 50, 40, 30, 20, 10]}
              min={0} max={100} fallback={100} suffix="%"
              disabled={lijnDekkingUit}
            />
          </div>
        </Show>

        {/* Vul-doorzichtigheid: waar de vulling een eigen alfa heeft
            (schaalgebied #611; rechthoek, ellips, veelhoek en wolk #685); de
            doorzichtigheid hierboven geldt dan voor de rand. */}
        <Show when={sectionVis.fillOpacityGroup}>
          <div class="property-group">
            <label>{t('appearance.fillOpacity')}</label>
            <PrefComboBox
              value={() => annotProps.fillOpacity}
              setValue={(val) => updateAnnotProp('fillOpacity', val)}
              options={[100, 75, 50, 25, 10, 5, 0]}
              min={0} max={100} fallback={10} suffix="%"
              disabled={vulDekkingUit}
            />
          </div>
        </Show>

        <Show when={sectionVis.lineWidthGroup}>
          <div class="property-group">
            <label>{getLineWidthLabel()}</label>
            <PrefComboBox
              value={() => annotProps.lineWidth}
              setValue={(val) => updateAnnotProp('lineWidth', val)}
              options={[0, 0.5, 1, 2, 3, 4, 6, 8, 10, 12]}
              min={0} max={20} fallback={1} suffix="pt" dragStep={0.1}
              disabled={isLocked}
            />
          </div>
        </Show>

        <Show when={sectionVis.boxShapeGroup}>
          <div class="property-group">
            <label>{t('appearance.boxShape')}</label>
            <select value={annotProps.boxShape} disabled={isLocked()}
              onDblClick={cycleSelectNext}
              onChange={(e) => updateAnnotProp('boxShape', e.target.value)}>
              <Show when={annotProps.boxShape === 'mixed'}>
                <option value="mixed" disabled hidden>{tCommon('mixed')}</option>
              </Show>
              <option value="rect">{t('appearance.boxShapeRect')}</option>
              <option value="rounded">{t('appearance.boxShapeRounded')}</option>
              <option value="ellipse">{t('appearance.boxShapeEllipse')}</option>
            </select>
          </div>
        </Show>

        <Show when={sectionVis.borderStyleGroup}>
          <div class="property-group">
            <label>{t('appearance.borderStyle')}</label>
            <LineStyleSelect id="prop-border-style" disabled={isLocked()}
              value={randstijlKeuze(annotProps.borderStyle, annotProps.strokeColor, sectionVis.strokeNoneAllowed)}
              onDblClick={cycleSelectNext}
              onChange={(e) => updateAnnotProp('borderStyle', e.target.value)}>
              <Show when={annotProps.borderStyle === 'mixed'}>
                <option value="mixed" disabled hidden>{tCommon('mixed')}</option>
              </Show>
              <Show when={sectionVis.strokeNoneAllowed}><option value={GEEN_RAND}>{tCommon('none')}</option></Show>
              <Show when={importedDashPattern(annotProps.borderStyle)}><option value={annotProps.borderStyle}>{tCommon('custom')}</option></Show>
              <For each={LIJNTYPEN}>{(lt) => <option value={lt.id}>{tCommon(lt.i18n)}</option>}</For>
                <Show when={geometricStylesAvailable()}><For each={GEOMETRIC_LINE_STYLES}>{style =>
                  <option value={style}>{t(`linePatterns.${style}`)}</option>
                }</For></Show>
            </LineStyleSelect>
          </div>
        </Show>

        {/* Wolkrand van een veelhoek en de booggrootte van een wolk (#1334). */}
        <Show when={sectionVis.cloudBorderGroup}>
          <div class="property-group">
            <label for="prop-border-effect">{t('appearance.borderEffect')}</label>
            <select id="prop-border-effect" value={annotProps.borderEffect} disabled={isLocked()}
              onChange={(e) => updateAnnotProp('borderEffect', e.target.value)}>
              <Show when={annotProps.borderEffect === 'mixed'}>
                <option value="mixed" disabled hidden>{tCommon('mixed')}</option>
              </Show>
              <option value="none">{t('appearance.borderEffectNone')}</option>
              <option value="cloudy">{t('appearance.borderEffectCloud')}</option>
            </select>
          </div>
        </Show>
        <Show when={(sectionVis.cloudArcGroup && !sectionVis.cloudBorderGroup) || annotProps.borderEffect === 'cloudy'}>
          <div class="property-group">
            <label for="prop-cloud-arc">{t('appearance.cloudArcSize')}</label>
            <input id="prop-cloud-arc" type="text" inputmode="decimal" data-getal
              value={annotProps.cloudArcSize} disabled={isLocked()}
              onChange={(e) => updateAnnotProp('cloudArcSize', e.target.value)} />
          </div>
        </Show>

        {/* 'Continue': aaneengesloten lijnen tekenen. Alleen tonen terwijl het
            lijn-gereedschap actief is (dus niet bij een geselecteerde lijn). */}
        <Show when={state.currentTool === 'line'}>
          <div class="property-group">
            <label style={{ display: 'flex', 'align-items': 'center', gap: '6px', cursor: 'pointer' }}
              title={t('appearance.lineContinueHint')}>
              <input type="checkbox"
                checked={state.preferences?.lineContinue === true}
                onChange={(e) => { state.preferences.lineContinue = e.target.checked; savePreferences(); }} />
              {t('appearance.lineContinue')}
            </label>
          </div>
        </Show>

        {/* Kruis: in een rechthoek of cirkel/ellips (bijv. 'vervalt' of
            'sparing' op een tekening). Round-tript via OPS_Cross. */}
        <Show when={sectionVis.crossGroup}>
          <div class="property-group" title={t('appearance.crossHint')}>
            <label for="prop-cross">{t('appearance.cross')}</label>
            <input type="checkbox" id="prop-cross"
              checked={annotProps.cross === true}
              ref={(el) => createEffect(() => { el.indeterminate = annotProps.cross === 'mixed'; })}
              disabled={isLocked()}
              onChange={(e) => updateAnnotProp('cross', e.target.checked)} />
          </div>
        </Show>

        <Show when={sectionVis.rotationGroup}>
          <div class="property-group">
            <label>{t('appearance.rotation')}</label>
            <PrefComboBox
              value={() => annotProps.rotation}
              setValue={(val) => updateAnnotProp('rotation', val)}
              options={[0, 45, 90, 135, 180, 225, 270, 315]}
              min={-360} max={360} fallback={0} suffix="°"
              commitOnly={sectionVis.rotationRelative}
              disabled={isLocked}
            />
          </div>
        </Show>

        <Show when={showsStyleControls()}>
          <div class="style-preset-actions">
            <button class="prop-action-btn style-preset-btn" id="prop-style-preset-create"
              disabled={isLocked()} onClick={openCreateDialog}>
              {t('stylePresets.create')}
            </button>
          </div>
          <div class="style-preset-actions">
            <button class="prop-action-btn style-preset-btn" onClick={() => copyStyleFromSelection()}>
              {t('stylePresets.copyStyle')}
            </button>
            <button class="prop-action-btn style-preset-btn"
              disabled={!copiedStyle() || isLocked()} onClick={() => pasteStyleToSelection()}>
              {t('stylePresets.pasteStyle')}
            </button>
          </div>
        </Show>
      </CollapsibleSection>

      {/* Naam-dialoog voor "Lijnstijl maken" — Windows-stijl, verplaatsbaar,
          sluit niet bij klik buiten het venster (Dialog.jsx-gedrag). */}
      <Show when={createOpen()}>
        <Dialog
          title={t('stylePresets.createTitle')}
          dialogClass="style-preset-dialog"
          onClose={() => setCreateOpen(false)}
          footer={
            <>
              <button class="pref-btn pref-btn-secondary" onClick={() => setCreateOpen(false)}>
                {tCommon('cancel')}
              </button>
              <button class="pref-btn pref-btn-primary" disabled={!presetName().trim()} onClick={confirmCreate}>
                {tCommon('ok')}
              </button>
            </>
          }
        >
          <div class="style-preset-name-row">
            <label for="style-preset-name-input">{t('stylePresets.nameLabel')}</label>
            <input
              id="style-preset-name-input"
              ref={nameInputRef}
              type="text"
              value={presetName()}
              onInput={(e) => setPresetName(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter' && presetName().trim()) confirmCreate(); }}
            />
          </div>
        </Dialog>
      </Show>

      {/* Beheer-dialoog: hernoemen (inline) en verwijderen. */}
      <Show when={manageOpen()}>
        <Dialog
          title={t('stylePresets.manageTitle')}
          dialogClass="style-preset-dialog"
          onClose={() => setManageOpen(false)}
          footer={
            <button class="pref-btn pref-btn-primary" onClick={() => setManageOpen(false)}>
              {tCommon('close')}
            </button>
          }
        >
          <div class="style-preset-list">
            <For each={presets()}>
              {(p) => (
                <div class="style-preset-list-row">
                  <input
                    type="text"
                    value={p.name}
                    onChange={(e) => renameStylePreset(p.id, e.target.value)}
                  />
                  <button class="pref-btn" onClick={() => deleteStylePreset(p.id)}>
                    {tCommon('delete')}
                  </button>
                </div>
              )}
            </For>
            <Show when={presets().length === 0}>
              <div class="style-preset-empty">{t('stylePresets.noPresets')}</div>
            </Show>
          </div>
        </Dialog>
      </Show>
    </Show>
  );
}
