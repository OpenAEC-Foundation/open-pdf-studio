// Properties section for wall annotations: real-world thickness (mm), the
// material hatch and, per end, whether the automatic corner join is allowed
// (#476). Writes go through updateAnnotProp so undo/redo and redraw behave
// exactly like every other property edit.
import { Show, For } from 'solid-js';
import { annotProps, updateAnnotProp, getCurrentAnnotation } from '../../stores/propertiesStore.js';
import CollapsibleSection from './CollapsibleSection.jsx';
import { useTranslation } from '../../../i18n/useTranslation.js';
// Single source of truth for wall materials (NEN hatches + insulation with
// bg colour + thickness-scaled 60° zigzag) — see rendering/walls.js.
import { WALL_MATERIALS, ISOLATIE_MATERIALEN } from '../../../plattegrond/wall-type-preferences.js';
// Standard thicknesses follow the sheet the wall is on (#1230): US sizes on a
// sheet in feet or inches, metric sizes otherwise.
import { state } from '../../../core/state.js';
import { wallThicknessPresets } from '../../../plattegrond/wall-type-preferences.js';
import { wanddikteKeuzes } from '../../../plattegrond/blad-conventie.js';
import { isImperiaalBladOpPunt } from '../../../plattegrond/blad-conventie-op-punt.js';

export default function WallSection() {
  const { t } = useTranslation('properties');
  const locked = () => annotProps.locked === true || annotProps.locked === 'mixed';
  // Checked = join allowed (the default). The model only carries the
  // exception: noJoinStart / noJoinEnd === true; switching back removes it.
  const zetJoin = (sleutel, toegestaan) => updateAnnotProp(sleutel, toegestaan ? undefined : true);
  // Display name of a material in the app language; the stored value stays
  // the id. Without a translation (PIR, EPS, PUR and trade names are proper
  // names) the name from the material table is used.
  const naam = (groep, m) => t(`wall.${groep}.${m.id}`, m.label);
  // The convention at the wall's start point; reading the id from annotProps
  // makes it follow the selection.
  const imperiaal = () => {
    void annotProps.id;
    if (annotProps.annotationType !== 'wall') return false;
    const w = getCurrentAnnotation();
    return !!w && isImperiaalBladOpPunt(w.page, w.startX, w.startY);
  };
  const soortNaam = (soort, standaard) => t(`wall.kinds.${soort}`, standaard);
  const dikteKeuzes = () => wallThicknessPresets(annotProps, state.preferences, imperiaal(), wanddikteKeuzes(imperiaal(), soortNaam));
  return (
    <Show when={annotProps.annotationType === 'wall'}>
      <CollapsibleSection title={t('wall.title')} name="wall" id="prop-wall-section">
        <div class="property-group">
          <label>{t('wall.thickness')}</label>
          <input type="text" inputmode="decimal" data-getal min="10" max="1000" step="5"
            disabled={locked()}
            value={annotProps.dikteMm ?? 100}
            onChange={(e) => updateAnnotProp('dikteMm', Math.max(10, parseFloat(e.target.value) || 100))}
          />
        </div>
        <div class="property-group">
          <label>{t('wall.thicknessPreset')}</label>
          <div id="prop-wall-thickness-preset" role="group" aria-label={t('wall.thicknessPreset')}
            style={{ display: 'flex', 'flex-wrap': 'wrap', gap: '3px' }}>
            <For each={dikteKeuzes()}>{(k) => (
              <button type="button" class="pref-btn pref-btn-secondary" disabled={locked()}
                style={{ padding: '2px 5px', 'min-width': '0' }}
                aria-pressed={Math.abs(Number(annotProps.dikteMm) - k.dikteMm) < 1e-6}
                onClick={() => updateAnnotProp('dikteMm', k.dikteMm)}>{k.label}</button>
            )}</For>
          </div>
        </div>
        <div class="property-group">
          <label>{t('wall.material')}</label>
          <select
            value={(annotProps.hatchPattern || '').startsWith('iso-') ? 'isolatie' : (annotProps.hatchPattern || 'nen47-metselwerk-baksteen')}
            onChange={(e) => updateAnnotProp('hatchPattern', e.target.value)}
          >
            <For each={WALL_MATERIALS}>{(m) => (
              <option value={m.id}>{naam('materials', m)}</option>
            )}</For>
          </select>
        </div>
        <Show when={annotProps.hatchPattern === 'isolatie' || (annotProps.hatchPattern || '').startsWith('iso-')}>
          <div class="property-group">
            <label>{t('wall.insulationMaterial')}</label>
            <select
              value={annotProps.isolatieType || ((annotProps.hatchPattern || '').startsWith('iso-') ? annotProps.hatchPattern.slice(4) : 'steenwol')}
              onChange={(e) => updateAnnotProp('isolatieType', e.target.value)}
            >
              <For each={ISOLATIE_MATERIALEN}>{(m) => (
                <option value={m.id}>{naam('insulation', m)}</option>
              )}</For>
            </select>
          </div>
        </Show>
        <div class="property-group" title={t('wall.joinHint')}>
          <label class="wall-join-option">
            <input type="checkbox" id="prop-wall-join-start"
              checked={annotProps.noJoinStart !== true}
              disabled={locked()}
              onChange={(e) => zetJoin('noJoinStart', e.target.checked)}
            /> <span>{t('wall.joinAtStart')}</span>
          </label>
        </div>
        <div class="property-group" title={t('wall.joinHint')}>
          <label class="wall-join-option">
            <input type="checkbox" id="prop-wall-join-end"
              checked={annotProps.noJoinEnd !== true}
              disabled={locked()}
              onChange={(e) => zetJoin('noJoinEnd', e.target.checked)}
            /> <span>{t('wall.joinAtEnd')}</span>
          </label>
        </div>
      </CollapsibleSection>
    </Show>
  );
}
