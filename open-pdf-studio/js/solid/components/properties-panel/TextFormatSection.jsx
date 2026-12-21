import { active as annotationTextEditing, applyEditorFormat } from '../../stores/textEditOverlayStore.js';
import { Show, For, createMemo, createResource } from 'solid-js';
import { leesGetal } from '../../../core/getal-invoer.js';
import { annotProps, sectionVis, updateAnnotProp, cycleSelectNext, panelMode, pdfTekstBronFont } from '../../stores/propertiesStore.js';
import CollapsibleSection from './CollapsibleSection.jsx';
import ColorPalettePicker from './ColorPalettePicker.jsx';
import PrefComboBox from '../preferences/PrefComboBox.jsx';
import { systemFontList } from '../../stores/fontStore.js';
import { ensureFontInStore } from '../../../utils/fonts.js';
import { lettertypeMelding } from '../../../text/lettertype-inbedding.js';
import { wordtIngebed } from '../../../pdf/saver/systeem-fonts.js';
import { useTranslation } from '../../../i18n/useTranslation.js';

const FONT_SIZE_OPTIONS = [8, 9, 10, 11, 12, 14, 16, 18, 20, 24, 28, 32, 36, 48, 72];

export default function TextFormatSection() {
  const { t } = useTranslation('properties');
  const { t: tCommon } = useTranslation('common');
  const isLocked = () => annotProps.locked === true || annotProps.locked === 'mixed';

  const fonts = createMemo(() => {
    const currentFont = annotProps.fontFamily;
    // 'mixed' (meervoudige selectie) is geen lettertype: niet in de lijst.
    if (currentFont && currentFont !== 'mixed') {
      ensureFontInStore(currentFont);
    }
    return systemFontList();
  });

  // Het lettertype wordt niet ingebed (#765): zeg welke standaardletter een
  // lezer zonder dat lettertype toont, of (PDF-tekst bewerken) waarin de
  // tekst geschreven wordt.
  // Bij PDF-tekst in het eigen lettertype van het bestand blijft dat font.
  // Wordt het lettertype van een tekstvak of callout bij opslaan ingebed (#1020)?
  const [inbedding] = createResource(
    () => (annotProps.id !== '_pdfTextEdit' && annotProps.fontFamily && annotProps.fontFamily !== 'mixed') ? annotProps.fontFamily : null,
    (familie) => wordtIngebed(familie),
  );
  const melding = createMemo(() => {
    const pdfTekst = annotProps.id === '_pdfTextEdit';
    if (pdfTekst && annotProps.fontFamily === pdfTekstBronFont()) return null;
    if (!pdfTekst && inbedding()?.ingebed) return null;
    return lettertypeMelding(annotProps.fontFamily, pdfTekst ? 'paginatekst' : 'tekstvak');
  });
  const inbedReden = () => {
    const r = inbedding()?.reden;
    return r && r !== 'not-found' ? t(`textFormat.fontEmbedReason.${r}`) : '';
  };

  return (
    <Show when={sectionVis.textFormat}>
      <CollapsibleSection title={t('textFormat.title')} name="textFormat" id="prop-text-format-section">
        <ColorPalettePicker
          label={t('textFormat.textColor')}
          color={() => annotProps.textColor}
          showNone={false}
          disabled={isLocked()}
          onColorChange={(color) => updateAnnotProp('textColor', color)}
        />

        <div class="property-group">
          <label>{t('textFormat.font')}</label>
          <select value={annotProps.fontFamily} disabled={isLocked()}
            onDblClick={cycleSelectNext}
            onChange={(e) => updateAnnotProp('fontFamily', e.target.value)}>
            <Show when={annotProps.fontFamily === 'mixed'}>
              <option value="mixed" disabled hidden>{tCommon('mixed')}</option>
            </Show>
            <For each={fonts()}>
              {(font) => <option value={font} selected={font === annotProps.fontFamily} style={{ 'font-family': `'${font}', sans-serif` }}>{font}</option>}
            </For>
          </select>
        </div>
        <Show when={melding()}>
          <div class="font-inbedding-melding" role="note">
            {t(melding().sleutel, { font: melding().font, fallback: melding().fallback })}
            <Show when={melding().sleutel === 'textFormat.fontNotEmbedded' && inbedReden()}>{' '}{inbedReden()}</Show>
          </div>
        </Show>

        <div class="property-group">
          <label>{t('textFormat.fontSize')}</label>
          <PrefComboBox
            value={() => annotProps.textFontSize}
            setValue={(val) => updateAnnotProp('textFontSize', val)}
            options={FONT_SIZE_OPTIONS}
            min={1} max={999} fallback={14} suffix="pt"
            disabled={isLocked}
          />
        </div>

        <div class="property-group">
          <label>{t('textFormat.style')}</label>
          <div class="text-style-buttons">
            <button type="button" class={`text-style-btn${annotProps.fontBold === true ? ' active' : ''}`}
              title={t('textFormat.bold')} disabled={isLocked()}
              onClick={() => updateAnnotProp('fontBold', annotProps.fontBold === 'mixed' ? true : !annotProps.fontBold)}>
              <strong>B</strong>
            </button>
            <button type="button" class={`text-style-btn${annotProps.fontItalic === true ? ' active' : ''}`}
              title={t('textFormat.italic')} disabled={isLocked()}
              onClick={() => updateAnnotProp('fontItalic', annotProps.fontItalic === 'mixed' ? true : !annotProps.fontItalic)}>
              <em>I</em>
            </button>
            <button type="button" class={`text-style-btn${annotProps.fontUnderline === true ? ' active' : ''}`}
              title={t('textFormat.underline')} disabled={isLocked()}
              onClick={() => updateAnnotProp('fontUnderline', annotProps.fontUnderline === 'mixed' ? true : !annotProps.fontUnderline)}>
              <u>U</u>
            </button>
            <button type="button" class={`text-style-btn${annotProps.fontStrikethrough === true ? ' active' : ''}`}
              title={t('textFormat.strikethrough')} disabled={isLocked()}
              onClick={() => updateAnnotProp('fontStrikethrough', annotProps.fontStrikethrough === 'mixed' ? true : !annotProps.fontStrikethrough)}>
              <s>S</s>
            </button>
            <Show when={annotationTextEditing()}>
              <button type="button" class="text-style-btn" id="prop-text-subscript"
                title={t('textFormat.subscript')} aria-label={t('textFormat.subscript')} disabled={isLocked()}
                onPointerDown={e => e.preventDefault()} onMouseDown={e => e.preventDefault()} onClick={() => applyEditorFormat('subscript')}>x<sub>2</sub></button>
              <button type="button" class="text-style-btn" id="prop-text-superscript"
                title={t('textFormat.superscript')} aria-label={t('textFormat.superscript')} disabled={isLocked()}
                onPointerDown={e => e.preventDefault()} onMouseDown={e => e.preventDefault()} onClick={() => applyEditorFormat('superscript')}>x<sup>2</sup></button>
            </Show>
          </div>
        </div>

        <Show when={panelMode() === 'textEdit' && annotProps.textRotationAvailable}>
          <div class="property-group">
            <label for="prop-pdf-text-rotation">{t('appearance.rotation')} (°)</label>
            <input id="prop-pdf-text-rotation" type="text" inputmode="decimal" data-getal step="any"
              value={annotProps.rotation}
              onInput={(e) => {
                const value = leesGetal(e.currentTarget.value);
                if (Number.isFinite(value)) updateAnnotProp('rotation', value);
              }} />
          </div>
        </Show>

        {/* PDF text-edit mode: allow deleting the text edit that is open in the
            inline editor (inserted or existing PDF text). */}
        <Show when={panelMode() === 'textEdit'}>
          <div class="property-group">
            <button type="button" class="text-edit-delete-btn"
              onClick={() => import('../../../tools/text-edit-tool.js')
                .then(m => m.deleteActiveTextEdit && m.deleteActiveTextEdit())
                .catch(() => {})}>
              {tCommon('delete')}
            </button>
          </div>
        </Show>
      </CollapsibleSection>
    </Show>
  );
}
