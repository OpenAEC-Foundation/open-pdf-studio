// The Items window (issues 1401/1589): the item list of the document with its
// own columns and components, CSV in and out, the estimate schedule and the
// copy without prices. Every edit is one undo step.

import { createSignal, createMemo, onMount, Show, For, Index } from 'solid-js';
import './items.css';
import Dialog from '../../solid/components/Dialog.jsx';
import { closeDialog, showMessage } from '../../solid/stores/dialogStore.js';
import { useTranslation } from '../../i18n/useTranslation.js';
import { getActiveDocument } from '../../core/state.js';
import { showConfirm } from '../../ui/chrome/confirm-dialog.js';
import { saveFileDialog, writeBinaryFile, openFileDialog, readBinaryFile } from '../../core/platform.js';
import { leesGetalOfNull, decimaalTekenVoor, toonGetal } from '../../core/getal-invoer.js';
import { huidigeNotatie } from '../../core/maat-notatie.js';
import { priceText, moneyText, priceInput } from '../bedrag.js';
import { naarInvoer, naarOpslag } from '../formule.js';
import {
  QUANTITY_KINDS, COLUMN_TYPES, newId, putItem, duplicateItem, addColumn, updateColumn, removeColumn,
  validateItem, isNewerList, itemLabel,
} from '../model.js';
import { kindForUnit } from '../hoeveelheid.js';
import { listToCsv, planImport } from '../csv.js';
import { ensureList, listOf, setList, usesOfItem, deleteItem, estimateSchedule, estimateOf, ready } from '../app.js';

const UNITS = ['m', 'm²', 'm³', 'ft', 'ft²', 'ft³'];

export default function ItemsDialog() {
  const { t: translate } = useTranslation('posten');
  const close = () => closeDialog('items');
  const [loaded, setLoaded] = createSignal(false);
  // The texts load with the window: title and buttons follow when they arrive.
  const t = (key, options) => { loaded(); return translate(key, options); };
  const [selected, setSelected] = createSignal(null);
  const [note, setNote] = createSignal('');
  const [plan, setPlan] = createSignal(null);
  const [columnName, setColumnName] = createSignal('');
  const [busy, setBusy] = createSignal(false);

  onMount(async () => {
    await ready();
    await ensureList();
    setLoaded(true);
  });

  const doc = () => getActiveDocument();
  const list = createMemo(() => listOf(doc()));
  const readOnly = () => isNewerList(list());
  const decimal = () => huidigeNotatie().decimaal || decimaalTekenVoor();
  const own = () => list().columns.filter((c) => c.type !== 'formula');
  const current = () => list().items.find((i) => i.id === selected()) || null;
  const total = createMemo(() => (loaded() ? estimateOf(doc()) : null));
  const money = (v) => moneyText(v, list().currency);

  function change(next) {
    setNote('');
    setList(doc(), next);
  }

  function problems(errors) {
    return errors.map((e) => t(`problem.${e.code}`, { detail: e.detail })).join('; ');
  }

  function saveItem(item) {
    const r = putItem(list(), item);
    if (r.errors.length) { setNote(problems(r.errors)); return false; }
    change(r.list);
    const rest = validateItem(r.list, r.item);
    if (rest.length) setNote(problems(rest));
    return true;
  }

  /** One field of an item from a typed value; an unusable value is put back. */
  function edit(item, key, raw, input) {
    let value = raw;
    if (key === 'price') {
      value = raw.trim() === '' ? null : leesGetalOfNull(priceInput(raw));
      if (raw.trim() !== '' && value === null) {
        setNote(t('badNumber', { value: raw }));
        input.value = priceText(item.price);
        return;
      }
    }
    if (key === 'formula') value = naarOpslag(raw, decimal());
    const next = { ...item, [key]: value };
    // A unit that is a measure says where the quantity comes from.
    if (key === 'unit' && item.quantity === 'count' && kindForUnit(value) !== 'count') next.quantity = kindForUnit(value);
    if (!saveItem(next)) input.value = key === 'price' ? priceText(item.price) : item[key] ?? '';
    // Also when the number did not change: show it in its usual form.
    else if (key === 'price') input.value = priceText(value);
  }

  function editField(item, column, raw, input) {
    const fields = { ...item.fields };
    if (raw.trim() === '') delete fields[column.key];
    else if (column.type === 'number') {
      const v = leesGetalOfNull(raw);
      if (v === null) {
        setNote(t('badNumber', { value: raw }));
        input.value = toonGetal(item.fields[column.key]);
        return;
      }
      fields[column.key] = v;
    } else fields[column.key] = raw;
    saveItem({ ...item, fields });
  }

  function add() {
    let n = list().items.length + 1;
    const used = new Set(list().items.map((i) => i.code.toLowerCase()));
    while (used.has(`item-${n}`)) n++;
    const item = { id: newId(), code: `ITEM-${n}`, quantity: 'count', unit: t('pieces') };
    if (saveItem(item)) setSelected(item.id);
  }

  function copy(item) {
    const r = duplicateItem(list(), item.id);
    if (r.item) { change(r.list); setSelected(r.item.id); }
  }

  async function remove(item) {
    const uses = usesOfItem(item.id, doc());
    if (uses.markups.length || uses.parents.length) {
      const yes = await showConfirm({
        title: t('delete'),
        message: t('deleteUsed', { code: itemLabel(item), markups: uses.markups.length, items: uses.parents.length }),
      });
      if (!yes) return;
    }
    deleteItem(item.id, doc());
    if (selected() === item.id) setSelected(null);
  }

  // ── Components of the selected item ──
  const others = () => list().items.filter((i) => i.id !== selected());
  function setComponent(index, patch) {
    const item = current();
    const components = item.components.map((c, i) => (i === index ? { ...c, ...patch } : c));
    saveItem({ ...item, components });
  }
  function addComponent() {
    const item = current();
    const free = others().find((o) => !item.components.some((c) => c.itemId === o.id));
    if (!free) { setNote(t('noComponentLeft')); return; }
    const formula = free.quantity === 'length' || free.quantity === 'area' || free.quantity === 'volume' ? free.quantity : 'count';
    saveItem({ ...item, components: [...item.components, { itemId: free.id, formula }] });
  }

  // ── Columns ──
  function newColumn() {
    const name = columnName().trim();
    if (!name) return;
    const r = addColumn(list(), { name, type: 'text' });
    if (r.column) { change(r.list); setColumnName(''); }
  }
  const patchColumn = (key, patch) => change(updateColumn(list(), key, patch));
  async function deleteColumn(column) {
    const filled = list().items.some((i) => column.key in i.fields);
    if (filled && !(await showConfirm({ title: t('delete'), message: t('deleteColumn', { name: column.name }) }))) return;
    change(removeColumn(list(), column.key));
  }

  // ── Files ──
  async function exportCsv() {
    const bytes = new TextEncoder().encode(`\uFEFF${listToCsv(list())}`);
    const path = await saveFileDialog('items.csv', [{ name: 'CSV', extensions: ['csv'] }]);
    if (path) await writeBinaryFile(path, bytes);
  }

  async function importCsv() {
    const path = await openFileDialog(['csv', 'txt']);
    if (!path || Array.isArray(path)) return;
    const bytes = await readBinaryFile(path);
    const text = new TextDecoder('utf-8').decode(bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes));
    const r = planImport(list(), text, { decimal: decimal() });
    if (!r.ok) { setNote(t(`import.${r.error}`)); return; }
    setNote('');
    setPlan(r);
  }

  function applyImport() {
    change(plan().list);
    setPlan(null);
  }

  async function saveWithoutPrices() {
    setBusy(true);
    try {
      const { saveCopyWithoutPrices, pagesShowingAmounts } = await import('../copy.js');
      // A flattened schedule is page content: its amounts stay in the copy.
      const pages = await pagesShowingAmounts(doc());
      if (pages.length && !(await showConfirm({
        title: t('copyTitle'), message: t('copyPageAmounts', { pages: pages.join(', ') }),
      }))) return;
      const r = await saveCopyWithoutPrices(doc());
      if (r.ok) showMessage(t('copySaved', { path: r.path }), t('copyTitle'));
      else if (r.error !== 'cancelled') showMessage(t(`copyError.${r.error}`), t('copyTitle'));
    } catch (e) {
      console.error('Copy without prices failed:', e);
      showMessage(t('copyError.failed', { error: e?.message || String(e) }), t('copyTitle'));
    } finally {
      setBusy(false);
    }
  }

  async function addEstimate() {
    await estimateSchedule(t('estimate'));
    setNote('');
    showMessage(t('estimateAdded'), t('estimate'));
  }

  const number = (v) => (v == null ? '' : toonGetal(v));

  return (
    <Dialog
      title={t('title')}
      onClose={close}
      dialogClass="items-dialog"
      footer={<>
        <button class="pref-btn" id="items-without-prices" disabled={!loaded() || readOnly() || busy()} onClick={saveWithoutPrices}>{t('saveWithoutPrices')}</button>
        <span class="items-spacer" style={{ flex: 1 }}></span>
        <button class="pref-btn" onClick={close}>{t('close')}</button>
      </>}
    >
      <Show when={loaded()}>
        <Show when={readOnly()}><div class="items-note">{t('problem.newer-version')}</div></Show>
        <div class="items-bar">
          <button class="pref-btn" id="items-add" disabled={readOnly()} onClick={add}>{t('add')}</button>
          <button class="pref-btn" id="items-import" disabled={readOnly()} onClick={importCsv}>{t('importCsv')}</button>
          <button class="pref-btn" id="items-export" disabled={!list().items.length} onClick={exportCsv}>{t('exportCsv')}</button>
          <button class="pref-btn" id="items-estimate" disabled={!list().items.length} onClick={addEstimate}>{t('addEstimate')}</button>
          <span class="items-spacer"></span>
          <Show when={total()}>
            <span id="items-total">{t('total', { amount: money(total().total) })}{total().incomplete ? ` (${t('incomplete')})` : ''}</span>
          </Show>
          <label>{t('currency')}
            <input type="text" id="items-currency" style={{ width: '48px', 'margin-left': '4px' }} disabled={readOnly()}
              value={list().currency} onChange={(e) => change({ ...list(), currency: e.currentTarget.value.trim().slice(0, 8) || 'EUR' })} />
          </label>
        </div>
        <Show when={note()}><div class="items-note" id="items-note">{note()}</div></Show>

        <Show when={plan()}>
          <div class="items-preview" id="items-import-preview">
            <div>{t('import.summary', { added: plan().added.length, changed: plan().changed.length, unchanged: plan().unchanged })}</div>
            <For each={plan().added}>{(i) => <div>+ {itemLabel(i)}</div>}</For>
            <For each={plan().changed}>{(c) => (
              <div>{c.code}: {c.fields.map((f) => t(`fieldName.${f}`)).join(', ')}
                <Show when={c.fields.includes('price')}> ({money(c.oldPrice) || '-'} → {money(c.newPrice) || '-'})</Show>
              </div>
            )}</For>
            <Show when={plan().newColumns.length}><div>{t('import.newColumns', { names: plan().newColumns.join(', ') })}</div></Show>
            <For each={plan().skipped}>{(s) => <div class="items-note">{t('import.skipped', { row: s.row, reason: t(`import.reason.${s.reason}`) })}</div>}</For>
            <div class="items-bar">
              <button class="pref-btn" id="items-import-apply" onClick={applyImport}>{t('import.apply')}</button>
              <button class="pref-btn" onClick={() => setPlan(null)}>{t('import.cancel')}</button>
            </div>
          </div>
        </Show>

        <datalist id="items-units"><For each={[t('pieces'), ...UNITS]}>{(u) => <option value={u} />}</For></datalist>
        <table class="items-table" id="items-table">
          <thead><tr>
            <th class="col-code">{t('field.itemCode')}</th>
            <th>{t('field.itemDescription')}</th>
            <th class="col-unit">{t('field.itemUnit')}</th>
            <th class="col-kind">{t('quantityFrom')}</th>
            <th class="col-price">{t('field.itemPrice')} ({list().currency})</th>
            <Index each={own()}>{(c) => <th>{c().name}</th>}</Index>
            <th class="col-actions"></th>
          </tr></thead>
          <tbody>
            <Index each={list().items}>{(item) => (
              <tr classList={{ sel: selected() === item().id }} data-code={item().code} onFocusIn={() => setSelected(item().id)} onClick={() => setSelected(item().id)}>
                <td><input type="text" data-field="code" value={item().code} disabled={readOnly()} onChange={(e) => edit(item(), 'code', e.currentTarget.value, e.currentTarget)} /></td>
                <td><input type="text" data-field="description" value={item().description} disabled={readOnly()} onChange={(e) => edit(item(), 'description', e.currentTarget.value, e.currentTarget)} /></td>
                <td><input type="text" data-field="unit" list="items-units" value={item().unit} disabled={readOnly()} onChange={(e) => edit(item(), 'unit', e.currentTarget.value, e.currentTarget)} /></td>
                <td>
                  <select data-field="quantity" disabled={readOnly()} onChange={(e) => edit(item(), 'quantity', e.currentTarget.value, e.currentTarget)}>
                    <For each={QUANTITY_KINDS}>{(k) => <option value={k} selected={item().quantity === k}>{t(`kind.${k}`)}</option>}</For>
                  </select>
                </td>
                <td><input type="text" data-field="price" class="items-num" value={priceText(item().price)} disabled={readOnly()} onChange={(e) => edit(item(), 'price', e.currentTarget.value, e.currentTarget)} /></td>
                <Index each={own()}>{(c) => (
                  <td>
                    <Show when={c().type === 'choice'} fallback={
                      <input type="text" data-field={`col_${c().key}`} classList={{ 'items-num': c().type === 'number' }} disabled={readOnly()}
                        value={c().type === 'number' ? number(item().fields[c().key]) : item().fields[c().key] ?? ''}
                        onChange={(e) => editField(item(), c(), e.currentTarget.value, e.currentTarget)} />
                    }>
                      <select data-field={`col_${c().key}`} disabled={readOnly()} onChange={(e) => editField(item(), c(), e.currentTarget.value, e.currentTarget)}>
                        <option value=""></option>
                        <For each={c().choices}>{(v) => <option value={v} selected={item().fields[c().key] === v}>{v}</option>}</For>
                      </select>
                    </Show>
                  </td>
                )}</Index>
                <td class="col-actions">
                  <button class="pref-btn" data-action="copy" title={t('copy')} disabled={readOnly()} onClick={() => copy(item())}>⧉</button>
                  <button class="pref-btn" data-action="delete" title={t('delete')} disabled={readOnly()} onClick={(e) => { e.stopPropagation(); remove(item()); }}>×</button>
                </td>
              </tr>
            )}</Index>
          </tbody>
        </table>
        <Show when={!list().items.length}><div class="items-empty">{t('empty')}</div></Show>

        <Show when={current()}>
          <div class="items-heading">{t('componentsOf', { item: itemLabel(current()) })}</div>
          <Show when={current().quantity === 'formula'}>
            <div class="items-bar">
              <label for="items-formula">{t('formula')}</label>
              <input type="text" id="items-formula" style={{ flex: 1 }} disabled={readOnly()}
                value={naarInvoer(current().formula, decimal())}
                classList={{ invalid: validateItem(list(), current()).some((e) => e.field === 'formula') }}
                onChange={(e) => edit(current(), 'formula', e.currentTarget.value, e.currentTarget)} />
            </div>
          </Show>
          <table class="items-table" id="items-components">
            <tbody>
              <Index each={current().components}>{(c, index) => (
                <tr>
                  <td style={{ width: '40%' }}>
                    <select disabled={readOnly()} onChange={(e) => setComponent(index, { itemId: e.currentTarget.value })}>
                      <For each={others()}>{(o) => <option value={o.id} selected={c().itemId === o.id}>{itemLabel(o)}</option>}</For>
                    </select>
                  </td>
                  <td><input type="text" data-field="component" disabled={readOnly()} value={naarInvoer(c().formula, decimal())}
                    classList={{ invalid: validateItem(list(), current()).some((e) => e.field === 'components') }}
                    onChange={(e) => setComponent(index, { formula: naarOpslag(e.currentTarget.value, decimal()) })} /></td>
                  <td class="col-actions"><button class="pref-btn" title={t('delete')} disabled={readOnly()}
                    onClick={() => saveItem({ ...current(), components: current().components.filter((_x, i) => i !== index) })}>×</button></td>
                </tr>
              )}</Index>
            </tbody>
          </table>
          <div class="items-bar">
            <button class="pref-btn" id="items-add-component" disabled={readOnly()} onClick={addComponent}>{t('addComponent')}</button>
            <span>{t('formulaHelp', { separator: decimal() === ',' ? ';' : ',' })}</span>
          </div>
        </Show>

        <div class="items-heading">{t('columns')}</div>
        <table class="items-table" id="items-columns">
          <Show when={list().columns.length}>
            <thead><tr>
              <th>{t('columnName')}</th><th class="col-kind">{t('columnType')}</th><th>{t('columnDetail')}</th>
              <th class="col-unit">{t('decimals')}</th><th class="col-unit">{t('sum')}</th><th class="col-price">{t('confidential')}</th><th class="col-actions"></th>
            </tr></thead>
          </Show>
          <tbody>
            <Index each={list().columns}>{(c) => (
              <tr data-column={c().key}>
                <td><input type="text" value={c().name} disabled={readOnly()} onChange={(e) => patchColumn(c().key, { name: e.currentTarget.value.trim() || c().name })} /></td>
                <td><select data-field="type" disabled={readOnly()} onChange={(e) => patchColumn(c().key, { type: e.currentTarget.value })}>
                  <For each={COLUMN_TYPES}>{(k) => <option value={k} selected={c().type === k}>{t(`columnKind.${k}`)}</option>}</For>
                </select></td>
                <td>
                  <Show when={c().type === 'choice'}>
                    <input type="text" data-field="choices" placeholder={t('choicesHint')} disabled={readOnly()} value={c().choices.join('; ')}
                      onChange={(e) => patchColumn(c().key, { choices: e.currentTarget.value.split(';').map((v) => v.trim()).filter(Boolean) })} />
                  </Show>
                  <Show when={c().type === 'formula'}>
                    <input type="text" data-field="formula" placeholder="quantity * price" disabled={readOnly()} value={naarInvoer(c().formula, decimal())}
                      onChange={(e) => patchColumn(c().key, { formula: naarOpslag(e.currentTarget.value, decimal()) })} />
                  </Show>
                </td>
                <td><Show when={c().type === 'number' || c().type === 'formula'}>
                  <input type="text" class="items-num" disabled={readOnly()} value={c().decimals}
                    onChange={(e) => patchColumn(c().key, { decimals: leesGetalOfNull(e.currentTarget.value) ?? 2 })} />
                </Show></td>
                <td><Show when={c().type === 'number' || c().type === 'formula'}>
                  <input type="checkbox" data-field="total" checked={c().total} disabled={readOnly()} onChange={(e) => patchColumn(c().key, { total: e.currentTarget.checked })} />
                </Show></td>
                <td><input type="checkbox" data-field="confidential" checked={c().confidential} disabled={readOnly()} onChange={(e) => patchColumn(c().key, { confidential: e.currentTarget.checked })} /></td>
                <td class="col-actions"><button class="pref-btn" title={t('delete')} disabled={readOnly()} onClick={() => deleteColumn(c())}>×</button></td>
              </tr>
            )}</Index>
          </tbody>
        </table>
        <div class="items-bar">
          <input type="text" id="items-column-name" placeholder={t('columnName')} value={columnName()} disabled={readOnly()}
            onInput={(e) => setColumnName(e.currentTarget.value)}
            onKeyDown={(e) => { if (e.key === 'Enter') newColumn(); }} />
          <button class="pref-btn" id="items-add-column" disabled={readOnly() || !columnName().trim()} onClick={newColumn}>{t('addColumn')}</button>
        </div>
      </Show>
    </Dialog>
  );
}
