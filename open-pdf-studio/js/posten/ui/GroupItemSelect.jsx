// The item of the active count group, in the ribbon (issues 1401/1589).

import { createSignal, onMount, Show, For } from 'solid-js';
import './items.css';
import { useTranslation } from '../../i18n/useTranslation.js';
import { getActiveDocument } from '../../core/state.js';
import { activeCountCategory } from '../../solid/stores/countStore.js';
import { itemLabel } from '../model.js';
import { groupItemId, setGroupItem, ready } from '../app.js';

export default function GroupItemSelect() {
  const { t } = useTranslation('posten');
  const [loaded, setLoaded] = createSignal(false);
  onMount(async () => { await ready(); setLoaded(true); });
  const items = () => getActiveDocument()?.postenlijst?.items || [];
  const value = () => groupItemId(activeCountCategory()?.id) || '';

  return (
    <Show when={loaded() && items().length}>
      <div class="ribbon-input-row">
        <label class="ribbon-input-label">{t('item')}</label>
        <select id="count-group-item" class="ribbon-input" style={{ width: '128px' }} disabled={!activeCountCategory()}
          onChange={(e) => { const g = activeCountCategory(); if (g) setGroupItem(g.id, e.currentTarget.value || null); }}>
          <option value="" selected={value() === ''}>{t('noItem')}</option>
          <For each={items()}>{(i) => <option value={i.id} selected={value() === i.id}>{itemLabel(i)}</option>}</For>
        </select>
      </div>
    </Show>
  );
}
