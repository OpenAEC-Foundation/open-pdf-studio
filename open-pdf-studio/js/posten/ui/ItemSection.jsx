// Item of the selected markups in the properties panel (issues 1401/1589):
// the choice of item and the values that deviate from it.

import { createMemo, createSignal, onMount, Show, For, Index } from 'solid-js';
import './items.css';
import CollapsibleSection from '../../solid/components/properties-panel/CollapsibleSection.jsx';
import { useTranslation } from '../../i18n/useTranslation.js';
import { getActiveDocument } from '../../core/state.js';
import { redrawAnnotations, redrawContinuous } from '../../annotations/rendering.js';
import { leesGetalOfNull, toonGetal } from '../../core/getal-invoer.js';
import { formatGetal } from '../../core/maat-notatie.js';
import { priceText, moneyText, priceInput } from '../bedrag.js';
import { effectiveItem, itemLabel } from '../model.js';
import { problemText } from '../staat.js';
import { ITEM_TYPES, assignItem, setOverride, estimateOf, ready } from '../app.js';

const MIXED = '__mixed__';

export default function ItemSection() {
  const { t } = useTranslation('posten');
  const [loaded, setLoaded] = createSignal(false);
  onMount(async () => { await ready(); setLoaded(true); });

  const doc = () => getActiveDocument();
  const list = () => doc()?.postenlijst;
  const markups = createMemo(() => {
    const d = doc();
    const selected = d?.selectedAnnotations?.length ? d.selectedAnnotations : d?.selectedAnnotation ? [d.selectedAnnotation] : [];
    return selected.filter((a) => ITEM_TYPES.has(a.type));
  });
  const common = (values) => (values.every((v) => v === values[0]) ? values[0] : MIXED);
  const itemId = createMemo(() => common(markups().map((a) => a.itemId || '')));
  const linked = createMemo(() => markups().filter((a) => list()?.items.some((i) => i.id === a.itemId)));
  const locked = () => markups().some((a) => a.locked || a.readOnly);

  const fields = createMemo(() => {
    if (!linked().length) return [];
    const names = [
      { name: 'code', label: t('field.itemCode') },
      { name: 'description', label: t('field.itemDescription') },
      { name: 'unit', label: t('field.itemUnit') },
      { name: 'price', label: `${t('field.itemPrice')} (${list().currency})`, number: true, price: true },
      ...list().columns.filter((c) => c.type !== 'formula')
        .map((c) => ({ name: `col_${c.key}`, label: c.name, number: c.type === 'number', choices: c.type === 'choice' ? c.choices : null })),
    ];
    return names.map((f) => {
      const values = linked().map((a) => {
        const item = list().items.find((i) => i.id === a.itemId);
        const eff = effectiveItem(item, a.itemOverrides);
        return (f.name.startsWith('col_') ? eff.fields[f.name.slice(4)] : eff[f.name]) ?? '';
      });
      const value = common(values);
      const deviates = linked().some((a) => (f.name.startsWith('col_')
        ? a.itemOverrides?.fields?.[f.name.slice(4)] : a.itemOverrides?.[f.name]) !== undefined);
      return { ...f, deviates, mixed: value === MIXED, value: value === MIXED ? '' : f.price ? priceText(value) : f.number ? toonGetal(value) : value };
    });
  });

  // Quantity and amount of one selected markup, or why there is none.
  const result = createMemo(() => {
    if (!loaded() || markups().length !== 1 || !linked().length) return null;
    return estimateOf(doc(), [...markups()]).perElement.get(markups()[0].id) || null;
  });

  function redraw() {
    if (doc()?.viewMode === 'continuous') redrawContinuous();
    else redrawAnnotations();
  }

  function set(field, raw, input) {
    let value = raw;
    if (field.number && raw.trim() !== '') {
      value = leesGetalOfNull(priceInput(raw));
      if (value === null) { input.value = field.value; return; }
    }
    if (setOverride(linked(), field.name, value)) redraw();
    else input.value = field.value;
  }

  return (
    <Show when={loaded() && markups().length > 0 && list()?.items.length}>
      <CollapsibleSection title={t('item')} name="item" id="prop-item-section">
        <div class="item-section">
          <div class="item-row">
            <label>{t('item')}</label>
            <select id="prop-item" disabled={locked()}
              onChange={(e) => { if (e.currentTarget.value !== MIXED) { assignItem(markups(), e.currentTarget.value || null); redraw(); } }}>
              <Show when={itemId() === MIXED}><option value={MIXED} selected>{t('various')}</option></Show>
              <option value="" selected={itemId() === ''}>{t('noItem')}</option>
              <For each={list().items}>{(i) => <option value={i.id} selected={itemId() === i.id}>{itemLabel(i)}</option>}</For>
            </select>
          </div>
          <Index each={fields()}>{(f) => (
            <div class="item-row" classList={{ deviates: f().deviates }} data-item-field={f().name}>
              <label>{f().label}<span class="item-mark">{f().deviates ? '*' : ''}</span></label>
              <Show when={f().choices} fallback={
                <input type="text" disabled={locked()} value={f().value} placeholder={f().mixed ? t('various') : ''}
                  onChange={(e) => set(f(), e.currentTarget.value, e.currentTarget)} />
              }>
                <select disabled={locked()} onChange={(e) => set(f(), e.currentTarget.value, e.currentTarget)}>
                  <option value=""></option>
                  <For each={f().choices}>{(v) => <option value={v} selected={f().value === v}>{v}</option>}</For>
                </select>
              </Show>
              <button type="button" class="item-clear" title={t('clearDeviation')} disabled={locked()}
                onClick={() => { if (setOverride(linked(), f().name, undefined)) redraw(); }}>↺</button>
            </div>
          )}</Index>
          <Show when={result()}>
            <Show when={result().error} fallback={
              <div class="item-row" id="prop-item-result">
                <label>{t('field.itemQuantity')}</label>
                <span>{formatGetal(result().value, 2)} {result().unit}{result().amount != null ? ` = ${moneyText(result().amount, list().currency)}` : ''}</span>
              </div>
            }>
              <div class="item-note" id="prop-item-result">{problemText([result().error], (k, o) => t(k, o))}</div>
            </Show>
          </Show>
        </div>
      </CollapsibleSection>
    </Show>
  );
}
