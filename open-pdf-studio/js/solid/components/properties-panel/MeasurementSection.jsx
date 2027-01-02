import { Show, For } from 'solid-js';
import { annotProps, sectionVis, updateAnnotProp, cycleSelectNext, getCurrentAnnotation } from '../../stores/propertiesStore.js';
import { depthQuantity, formatDepthQuantity } from '../../../annotations/measure-depth.js';
import ColorPalettePicker from './ColorPalettePicker.jsx';
import CollapsibleSection from './CollapsibleSection.jsx';
import { useTranslation } from '../../../i18n/useTranslation.js';
import { BREUK_PRECISIES, isImperialeLengte } from '../../../core/voet-inch.js';
import { maatEenheid } from '../../../core/maat-opmaak.js';
import { leesGetal } from '../../../core/getal-invoer.js';
import { OPPERVLAKTE_KEUZES } from '../../../annotations/oppervlakte-eenheid.js';
import { state, getActiveDocument } from '../../../core/state.js';
import { openDialog } from '../../stores/dialogStore.js';
import { schaalAlsVerhouding } from '../../../annotations/measure-scale-input.js';
import { userUnitVanPagina } from '../../../annotations/scale-region-scale.js';
import { documentHeeftSchaal } from '../../../annotations/schaal-op-punt.js';
import { meetZonderSchaal } from '../../../annotations/eenhedenstelsel.js';
import { ZIJDE_TEKST_MIN, ZIJDE_TEKST_MAX } from '../../../annotations/vlak-zijden.js';

// Uitloop van de maatlijn en de hulplijnen, in millimeters op papier
// (maatlijn-geometrie.js). Leeg = automatisch.
const PAPIER_MM_VELDEN = [
  ['dimLineOvershootMm', 'measurement.lineOvershoot'],
  ['dimExtGapMm', 'measurement.extGap'],
  ['dimExtOvershootMm', 'measurement.extOvershoot'],
];

// Het type van een maat (lengtemaat); de precisie kent daar drie standen.
const MAAT_TYPE = 'measureDistance';

function papierMm(waarde) {
  if (waarde === '' || waarde === null || waarde === undefined) return undefined;
  const n = parseFloat(waarde);
  return Number.isFinite(n) ? Math.max(0, n) : undefined;
}

export default function MeasurementSection() {
  const { t } = useTranslation('properties');
  const { t: tCommon } = useTranslation('common');
  const mixed = (key) => annotProps[key] === 'mixed';
  const inputValue = (key) => mixed(key) ? '' : (annotProps[key] ?? '');
  const isLocked = () => annotProps.locked === true || annotProps.locked === 'mixed';

  // Geen schaal op het document (#1158): de maat is dan de maat op papier.
  // Het paneel zegt dat en biedt Kalibreren aan. Een maat met een eigen
  // schaal heeft de documentschaal niet nodig.
  const zonderSchaal = () => {
    if (annotProps.multiCount > 0) return false;
    void annotProps.measureText; void annotProps.measureUnit; void annotProps.measureScale;
    const ann = getCurrentAnnotation();
    const standaarden = !ann || ann.id === '__tool-defaults__';
    if (!standaarden && Number(ann.measureScale) > 0) return false;
    return meetZonderSchaal({
      heeftSchaalbron: documentHeeftSchaal(getActiveDocument()),
      legacySchaal: state.preferences?.measureScale,
    });
  };

  // Oppervlak (lengte × diepte) of inhoud (vlak × diepte), #311. Leest de
  // velden van het paneel zodat het meerekent bij een andere diepte/eenheid.
  const depthResult = () => {
    void annotProps.measureDepth; void annotProps.measureUnit;
    void annotProps.measureScale; void annotProps.measurePrecision;
    if (annotProps.multiCount > 0) return null;
    const ann = getCurrentAnnotation();
    if (!ann || ann.id === '__tool-defaults__') return null;
    return depthQuantity(ann);
  };
  const depthUnit = () => String(mixed('measureUnit') ? '' : (annotProps.measureUnit || '')).replace(/²$/, '');

  // De schaal als tekenverhouding (#1583); een eenheid zonder vaste lengte
  // toont het getal. Bij een meervoudige selectie staat de tekst al klaar, of
  // 'mixed'.
  const schaalVeld = () => {
    const waarde = annotProps.measureScale;
    if (waarde === 'mixed') return { tekst: '', exact: true, gemengd: true };
    if (typeof waarde === 'string' && waarde.includes(':')) return { tekst: waarde, exact: true };
    if (!(Number(waarde) > 0)) return { tekst: '', exact: true };
    const pagina = getCurrentAnnotation()?.page || getActiveDocument()?.currentPage || 1;
    const v = schaalAlsVerhouding(waarde, annotProps.measureUnit || 'mm', userUnitVanPagina(getActiveDocument(), pagina));
    return v || { tekst: String(waarde), exact: true };
  };
  const schaalTitel = () => {
    const uit = t('measurement.scaleTooltip');
    return schaalVeld().exact ? uit : `${uit} (${t('measurement.scaleExact', { value: annotProps.measureScale })})`;
  };

  // Precisie: bij een maat drie standen (automatisch, breuk, decimalen); bij
  // een meetvlak of omtrek alleen decimalen, zoals voorheen.
  const isMaat = () => annotProps.type === MAAT_TYPE;
  const precisieWaarde = () => {
    if (!isMaat()) return String(annotProps.measurePrecision);
    const f = Number(annotProps.measureFraction);
    if (annotProps.measureFraction === '' || annotProps.measureFraction === 'auto' || annotProps.measureFraction == null) return 'auto';
    if (!(f > 0)) return String(annotProps.measurePrecision);
    // Alleen inches: uitdrukkelijk gekozen, of een maat in inches.
    return annotProps.measureInchOnly || maatEenheid(annotProps.measureUnit) === 'in' ? `i${f}` : `f${f}`;
  };
  const inVoet = () => maatEenheid(annotProps.measureUnit) === 'ft';

  // Weergave-eenheid van de oppervlakte (#1129). Een eenheid buiten de lijst
  // (via MCP of een bestand gezet, zoals yd²) blijft kiesbaar.
  const vlakEenheden = () => {
    const huidig = annotProps.measureAreaUnit;
    return huidig && huidig !== 'mixed' && !OPPERVLAKTE_KEUZES.includes(huidig) ? [...OPPERVLAKTE_KEUZES, huidig] : OPPERVLAKTE_KEUZES;
  };

  return (
    <Show when={sectionVis.measurement}>
      <CollapsibleSection title={t('measurement.title')} name="measurement" id="prop-measurement-section">
        <div class="property-group">
          <label for="prop-measure-show-label">{t('measurement.showLabel')}</label>
          <input id="prop-measure-show-label" type="checkbox"
            checked={annotProps.measureShowLabel !== false}
            indeterminate={annotProps.measureShowLabel === 'mixed'}
            disabled={isLocked()}
            onChange={(e) => updateAnnotProp('measureShowLabel', e.target.checked)}
          />
        </div>
        <Show when={annotProps.placedMeasurement}>
          <div class="property-group">
            <label for="prop-measure-font-size">{t('content.fontSize')} (pt)</label>
            <input id="prop-measure-font-size" type="text" inputmode="decimal" data-getal
              value={inputValue('measureFontSize')}
              placeholder={mixed('measureFontSize') ? tCommon('mixed') : ''}
              disabled={isLocked()}
              onChange={(e) => {
                const n = leesGetal(e.target.value);
                if (Number.isFinite(n) && n > 0) updateAnnotProp('measureFontSize', Math.min(ZIJDE_TEKST_MAX, Math.max(ZIJDE_TEKST_MIN, n)));
                e.target.value = inputValue('measureFontSize');
              }}
            />
          </div>
          <Show when={annotProps.type === MAAT_TYPE}>
            <ColorPalettePicker label={t('styleType.backgroundColor', { ns: 'dialogs' })}
              color={() => annotProps.dimLabelMask} showNone={true} disabled={isLocked()}
              onColorChange={(color) => updateAnnotProp('dimLabelMask', color)}
              onNone={() => updateAnnotProp('dimLabelMask', null)}
            />
          </Show>
        </Show>
        <Show when={annotProps.multiCount === 0 || annotProps.type === 'measureArea'}>
        <Show when={annotProps.type === 'measureArea'}>
          <Show when={annotProps.multiCount === 0}>
          <div class="property-group">
            <label>{t('measurement.name')}</label>
            <input type="text" value={annotProps.measureName}
              placeholder={t('measurement.namePlaceholder')}
              disabled={isLocked()}
              onInput={(e) => updateAnnotProp('measureName', e.target.value)}
            />
          </div>
          {/* Ruimte uit de plattegrond: naam (hierboven), nummer en netto
              oppervlakte horen bij de ruimte; haar ruimtetag toont ze. */}
          <Show when={annotProps.isRuimte}>
            <div class="property-group">
              <label>{t('measurement.roomNumber')}</label>
              <input type="text" value={annotProps.opsRuimteNummer || ''}
                disabled={isLocked()}
                onInput={(e) => updateAnnotProp('opsRuimteNummer', e.target.value)}
              />
            </div>
            <div class="property-group">
              <label>{t('measurement.netArea')}</label>
              <input type="text" readonly value={annotProps.ruimteOppervlakte || ''} />
            </div>
          </Show>
          </Show>
          {/* Lengte van elke rechte zijde (#536), standaard uit. Bij de
              gereedschapsstandaarden wordt dit de standaard voor nieuwe vlakken. */}
          <div class="property-group">
            <label>{t('measurement.showEdgeLengths')}</label>
            <input type="checkbox"
              checked={annotProps.measureShowEdgeLengths === true}
              indeterminate={mixed('measureShowEdgeLengths')}
              disabled={isLocked()}
              onChange={(e) => updateAnnotProp('measureShowEdgeLengths', e.target.checked)}
            />
          </div>
          {/* Tekstgrootte van de zijdematen en terugzetten van verschoven maten
              (#1529); alleen zinvol als de zijdematen aanstaan. */}
          <div class="property-group">
            <label>{t('measurement.edgeFontSize')}</label>
            <input type="text" inputmode="decimal" data-getal
              id="prop-measure-edge-font-size"
              value={inputValue('measureEdgeFontSize')}
              placeholder={mixed('measureEdgeFontSize') ? tCommon('mixed') : ''}
              disabled={isLocked() || annotProps.measureShowEdgeLengths === false}
              onChange={(e) => {
                const n = leesGetal(e.target.value);
                if (Number.isFinite(n) && n > 0) updateAnnotProp('measureEdgeFontSize', Math.min(ZIJDE_TEKST_MAX, Math.max(ZIJDE_TEKST_MIN, n)));
                else e.target.value = inputValue('measureEdgeFontSize');
              }}
            />
          </div>
          <Show when={annotProps.multiCount === 0}>
          <div class="property-group">
            <button type="button" id="prop-measure-edge-reset"
              disabled={isLocked() || annotProps.measureShowEdgeLengths !== true}
              onClick={() => updateAnnotProp('measureEdgeLabelOffsets', undefined)}
            >{t('measurement.resetEdgeLabels')}</button>
          </div>
          {/* Omtrek (#1464): het veld is alleen-lezen; het vinkje zet de omtrek
              achter de oppervlakte in het label. */}
          <div class="property-group">
            <label>{t('measurement.perimeter')}</label>
            <input type="text" readonly value={annotProps.measurePerimeterText || ''} />
          </div>
          </Show>
          <div class="property-group">
            <label class="measure-perimeter-option">
              <input id="prop-measure-show-perimeter" type="checkbox"
                checked={annotProps.measureShowPerimeter === true}
                indeterminate={mixed('measureShowPerimeter')}
                disabled={isLocked()}
                onChange={(e) => updateAnnotProp('measureShowPerimeter', e.target.checked)}
              />
              <span>{t('measurement.showPerimeter')}</span>
            </label>
          </div>
        </Show>

        <Show when={annotProps.type === 'measureDistance'}>
          <div class="property-group">
            <label>{t('measurement.extension') || 'Extensie'}</label>
            <input type="checkbox"
              checked={!!annotProps.dimExtension}
              disabled={isLocked()}
              onChange={(e) => updateAnnotProp('dimExtension', e.target.checked)}
            />
          </div>
          <div class="property-group">
            <label>{t('measurement.showUnit')}</label>
            <input type="checkbox"
              checked={annotProps.dimShowUnit !== false}
              disabled={isLocked()}
              onChange={(e) => updateAnnotProp('dimShowUnit', e.target.checked)}
            />
          </div>
          <For each={PAPIER_MM_VELDEN}>{([veld, sleutel]) => (
            <div class="property-group">
              <label>{t(sleutel)}</label>
              <input type="text" inputmode="decimal" data-getal step="0.5" min="0"
                value={annotProps[veld] ?? ''}
                placeholder={t('measurement.auto')}
                disabled={isLocked()}
                onChange={(e) => updateAnnotProp(veld, papierMm(e.target.value))}
              />
            </div>
          )}</For>
        </Show>

        <div class="property-group">
          <label>{t('measurement.scale')}</label>
          <input type="text" inputmode="text"
            value={schaalVeld().tekst}
            placeholder={schaalVeld().gemengd ? tCommon('mixed') : `${t('measurement.scaleAuto')} / 1:500`}
            title={schaalTitel()}
            disabled={isLocked()}
            onChange={(e) => {
              updateAnnotProp('measureScale', e.target.value);
              e.target.value = schaalVeld().tekst;
            }}
          />
        </div>

        <div class="property-group">
          <label>{t('measurement.unit')}</label>
          <select value={annotProps.measureUnit} disabled={isLocked()}
            onDblClick={cycleSelectNext}
            onChange={(e) => updateAnnotProp('measureUnit', e.target.value)}>
            <Show when={mixed('measureUnit')}>
              <option value="mixed" disabled hidden>{tCommon('mixed')}</option>
            </Show>
            <option value="mm">mm</option>
            <option value="cm">cm</option>
            <option value="m">m</option>
            <option value="in">in</option>
            <option value="ft">ft</option>
            <option value="pt">pt</option>
            <option value="px">px</option>
          </select>
        </div>

        <Show when={zonderSchaal()}>
          <div class="property-group">
            <span class="prop-hint-text">{t('measurement.noScaleHint')}</span>
          </div>
          <div class="property-group">
            <button type="button" class="prop-action-btn"
              onClick={() => openDialog('calibration', { referencePixelLength: null })}>
              {t('measurement.noScaleCalibrate')}
            </button>
          </div>
        </Show>

        {/* Oppervlakte in acres, hectares, ... (#1129): alleen de weergave van
            de oppervlakte; lengtes en zijdematen houden de eenheid hierboven. */}
        <Show when={annotProps.type === 'measureArea'}>
          <div class="property-group">
            <label>{t('measurement.areaUnit')}</label>
            <select value={annotProps.measureAreaUnit || ''} disabled={isLocked()}
              title={t('measurement.areaUnitTooltip')}
              onDblClick={cycleSelectNext}
              onChange={(e) => updateAnnotProp('measureAreaUnit', e.target.value)}>
              <Show when={mixed('measureAreaUnit')}>
                <option value="mixed" disabled hidden>{tCommon('mixed')}</option>
              </Show>
              <option value="">{t('measurement.areaUnitAuto')}</option>
              <For each={vlakEenheden()}>{(u) => <option value={u}>{u}</option>}</For>
            </select>
          </div>
        </Show>

        {/* Diepte (#311): hoogte van een wand, dikte van een vloer, … in de
            eenheid van de meting. Maakt van een lengte een oppervlak en van
            een vlak een inhoud. */}
        <div class="property-group">
          <label>{depthUnit() ? t('measurement.depthUnit', { unit: depthUnit() }) : t('measurement.depth')}</label>
          <input type="text" inputmode="decimal" data-getal step="1" min="0"
            value={inputValue('measureDepth')}
            placeholder={mixed('measureDepth') ? tCommon('mixed') : t('measurement.depthNone')}
            title={t('measurement.depthTooltip')}
            disabled={isLocked()}
            onChange={(e) => updateAnnotProp('measureDepth', e.target.value)}
          />
        </div>
        <Show when={depthResult()}>
          <div class="property-group">
            <label>{depthResult().kind === 'volume' ? t('measurement.volume') : t('measurement.surface')}</label>
            <input type="text" readonly value={formatDepthQuantity(depthResult())} />
          </div>
        </Show>

        <div class="property-group">
          <label>{t('measurement.precision')}</label>
          {/* Getalopmaak van een maat (core/maat-opmaak.js): "auto" volgt de
              viewport van de pagina of de voorkeur, "f16" = 1/16" (voet en
              inch), een getal = uitdrukkelijk zoveel decimalen. */}
          <select value={precisieWaarde()}
            disabled={isLocked()}
            onDblClick={cycleSelectNext}
            onChange={(e) => {
              const v = e.target.value;
              if (v === 'auto') updateAnnotProp('measureFraction', 'auto');
              else if (v.startsWith('f') || v.startsWith('i')) updateAnnotProp('measureFraction', v);
              else updateAnnotProp('measurePrecision', v);
            }}>
            <Show when={mixed('measurePrecision')}>
              <option value="mixed" disabled hidden>{tCommon('mixed')}</option>
            </Show>
            <Show when={isMaat()}>
              <option value="auto">{t('measurement.auto')}</option>
            </Show>
            {/* Voet-inch (alleen bij een maat in voet) en alleen inches; het
                label toont de kleinste stap: 0'-0 1/16" of 1/16". */}
            <Show when={isMaat() && inVoet()}>
              <For each={BREUK_PRECISIES}>
                {(n) => <option value={`f${n}`}>{n === 1 ? `0'-1"` : `0'-0 1/${n}"`}</option>}
              </For>
            </Show>
            <Show when={isMaat() && isImperialeLengte(maatEenheid(annotProps.measureUnit))}>
              <For each={BREUK_PRECISIES}>
                {(n) => <option value={`i${n}`}>{n === 1 ? `1"` : `1/${n}"`}</option>}
              </For>
            </Show>
            <option value="0">1</option>
            <option value="1">0.1</option>
            <option value="2">0.01</option>
            <option value="3">0.001</option>
            <option value="4">0.0001</option>
            <option value="5">0.00001</option>
            <option value="6">0.000001</option>
            <option value="7">0.0000001</option>
            <option value="8">0.00000001</option>
            <option value="9">0.000000001</option>
          </select>
        </div>
        </Show>
      </CollapsibleSection>
    </Show>
  );
}
