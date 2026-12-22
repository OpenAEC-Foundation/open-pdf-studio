// The item a tool set item carries (issues 1401/1589): code plus definition,
// chosen from the items of the active document.

import { createSignal, onMount, Show, For } from 'solid-js';
import './items.css';
import { useTranslation } from '../../i18n/useTranslation.js';
import { getActiveDocument } from '../../core/state.js';
import { catalog, selectedItemId, setToolSetItemPost } from '../../solid/stores/toolSetsStore.js';
import { findItem } from '../../annotations/tool-sets.js';
import { itemLabel } from '../model.js';
import { toolDefinition, ensureList } from '../app.js';

export default function ToolItemSelect() {
  const { t } = useTranslation('posten');
  const [loaded, setLoaded] = createSignal(false);
  onMount(async () => { await ensureList(); setLoaded(true); });
  const items = () => getActiveDocument()?.postenlijst?.items || [];
  const post = () => findItem(catalog(), selectedItemId())?.item.post || null;
  const inList = () => items().find((i) => i.code && i.code.toLowerCase() === post()?.code.toLowerCase());

  function choose(value) {
    if (value === '__keep__') return;
    setToolSetItemPost(selectedItemId(), value ? toolDefinition(value) : null);
  }

  return (
    <Show when={loaded() && selectedItemId() && (items().length || post())}>
      <div class="item-section">
        <div class="item-row">
          <label>{t('item')}</label>
          <select id="toolset-item-post" onChange={(e) => choose(e.currentTarget.value)}>
            <option value="" selected={!post()}>{t('noItem')}</option>
            <Show when={post() && !inList()}><option value="__keep__" selected>{itemLabel(post())}</option></Show>
            <For each={items()}>{(i) => <option value={i.id} selected={inList()?.id === i.id}>{itemLabel(i)}</option>}</For>
          </select>
        </div>
      </div>
    </Show>
  );
}
