import { createSignal, For, Show } from 'solid-js';
import { useTranslation } from '../../../i18n/useTranslation.js';
import { WALL_MATERIALS, ISOLATIE_MATERIALEN, normalizeWallTypes, wallTypeSettings } from '../../../plattegrond/wall-type-preferences.js';
import PrefColorPicker from './PrefColorPicker.jsx';

export default function WallTypesTab(props) {
  const { t } = useTranslation('preferences');
  const { t: materialText } = useTranslation('properties');
  const [selected, setSelected] = createSignal('nen47-beton-prefab');
  const [error, setError] = createSignal(false);
  const value = () => normalizeWallTypes(props.prefs.wallTypes[0]());
  const settings = () => wallTypeSettings(selected(), { wallTypes: value() });
  const materials = [...WALL_MATERIALS.filter(m => m.id !== 'isolatie'), ...ISOLATIE_MATERIALEN.map(m => ({ ...m, id: `iso-${m.id}`, insulation: m.id }))];
  const label = m => m.insulation ? materialText('wall.materials.isolatie') + ' — ' + materialText(`wall.insulation.${m.insulation}`, m.label) : materialText(`wall.materials.${m.id}`, m.label);
  function update(key, val) {
    const current = value();
    props.prefs.wallTypes[1]({ ...current, [selected()]: { ...current[selected()], [key]: val } });
  }
  function thicknesses(e) {
    const list = e.currentTarget.value.trim().split(/[;\s]+/).map(Number);
    if (!list.length || list.length > 20 || list.some(n => !Number.isFinite(n) || n < 10 || n > 1000)) {
      setError(true);
      e.currentTarget.value = settings().thicknesses.join('; ');
      return;
    }
    update('thicknesses', [...new Set(list)]);
    setError(false);
  }
  return <div class="pref-tab-content active" id="pref-wall-types" style={{ 'font-size': '11px', 'line-height': '1.4', color: 'var(--theme-text, #333)' }}>
    <h3 style={{ 'font-size': '12px', margin: '0 0 8px' }}>{t('tabs.wallTypes')}</h3>
    <p>{t('wallTypes.description')}</p>
    <div class="pref-row">
      <label for="pref-wall-type">{materialText('wall.material')}</label>
      <select id="pref-wall-type" style={{ font: 'inherit', color: 'var(--theme-text, #333)', background: 'var(--theme-surface, #fff)', border: '1px solid var(--theme-border, #d4d4d4)', width: '180px' }} value={selected()} onChange={e => { setSelected(e.currentTarget.value); setError(false); }}>
        <For each={materials}>{m => <option value={m.id}>{label(m)}</option>}</For>
      </select>
    </div>
    <Show when={selected() !== 'none'}>
      <div class="pref-row"><label>{t('wallTypes.background')}</label>
        <div id="pref-wall-background"><PrefColorPicker value={() => settings().bg} setValue={v => update('bg', v)} /></div>
      </div>
      <div class="pref-row"><label>{t('wallTypes.lines')}</label>
        <div id="pref-wall-lines"><PrefColorPicker value={() => settings().fg} setValue={v => update('fg', v)} /></div>
      </div>
    </Show>
    <div class="pref-row">
      <label for="pref-wall-thicknesses">{t('wallTypes.thicknesses')}</label>
      <input id="pref-wall-thicknesses" type="text" maxLength="200" value={settings().thicknesses.join('; ')} onChange={thicknesses} />
    </div>
    <p>{t('wallTypes.thicknessHint')}</p>
    <Show when={error()}><p role="alert">{t('wallTypes.invalidThickness')}</p></Show>
    <button type="button" class="pref-btn pref-btn-secondary" onClick={() => {
      const current = value(); delete current[selected()]; props.prefs.wallTypes[1](current); setError(false);
    }}>{t('wallTypes.reset')}</button>
    <p>{t('wallTypes.sharing')}</p>
  </div>;
}
