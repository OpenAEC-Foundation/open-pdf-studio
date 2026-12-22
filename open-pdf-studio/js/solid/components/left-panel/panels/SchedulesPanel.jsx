import { For, Show, onMount, onCleanup, createSignal, createMemo } from 'solid-js';
import { openDialog, showMessage } from '../../../stores/dialogStore.js';
import { activeTab } from '../../../stores/leftPanelStore.js';
import { useTranslation } from '../../../../i18n/useTranslation.js';
import {
  schedules, addScheduleFromTemplate, addBlankSchedule, renameSchedule, removeSchedule,
  buildResultForSchedule, setConfiguringId, applyScheduleTagUpdates,
  STANDARD_SCHEDULE_TEMPLATES,
} from '../../../stores/schedulesStore.js';
import { formatRowCell, fmtTotal, isImageCell } from '../../../../quantities/schedule-templates.js';
import { scheduleResultToCsv } from '../../../../quantities/schedule-csv.js';
import { saveFileDialog, writeBinaryFile, openFileDialog, readBinaryFile } from '../../../../core/platform.js';
import { readTagUpdates } from '../../../../quantities/takeoff-tags.js';
import ScheduleWizard from '../../ScheduleWizard.jsx';
import { laadPostenApp } from '../../../../posten/haken.js';
import { getActiveDocument } from '../../../../core/state.js';

export default function SchedulesPanel() {
  const { t } = useTranslation('properties');
  const [tpl, setTpl] = createSignal(STANDARD_SCHEDULE_TEMPLATES[0].id);
  const [editingId, setEditingId] = createSignal(null);
  const [expandedId, setExpandedId] = createSignal(null);

  // Apart geladen: het slepen en plaatsen hoort niet in de opstartbundel.
  let lijstEl;
  let losmaken = null;
  let weg = false;
  onMount(async () => {
    const { koppelStaatSlepen } = await import('../../../../quantities/schedule-pointer-drag.js');
    if (weg) return;
    losmaken = koppelStaatSlepen(lijstEl, {
      naam: (id) => schedules().find(x => x.id === id)?.name,
      plaats: async (id, x, y) => {
        const { placeScheduleAtPoint } = await import('../../../../quantities/schedule-drop.js');
        placeScheduleAtPoint(id, x, y);
      },
    });
  });
  onCleanup(() => { weg = true; losmaken?.(); });

  // Reactief resultaat van de uitgeklapte staat: leest de (mutable) annotaties
  // en telcategorieën, dus werkt live bij toevoegen/wijzigen/verwijderen.
  const previewResult = createMemo(() => {
    const id = expandedId();
    if (!id) return null;
    const s = schedules().find(x => x.id === id);
    return s ? buildResultForSchedule(s) : null;
  });

  // The estimate reads the item list (issues 1401/1589), which loads on use.
  async function addSelected() {
    if (tpl() === 'estimate') {
      const app = await laadPostenApp();
      await app.ensureList();
      await app.estimateSchedule(t('schedules.tpl.estimate'));
      return;
    }
    const def = STANDARD_SCHEDULE_TEMPLATES.find(x => x.id === tpl());
    if (!def) return;
    addScheduleFromTemplate(def.id, t(def.nameKey));
  }

  function addBlankAndConfigure() {
    const item = addBlankSchedule(t('schedules.newName'));
    if (item) { setExpandedId(item.id); setConfiguringId(item.id); }
  }

  function commitRename(s, value) {
    const name = (value || '').trim();
    if (name) renameSchedule(s.id, name);
    setEditingId(null);
  }

  function toggleExpand(id) {
    setExpandedId(expandedId() === id ? null : id);
  }

  async function exportCsv(s) {
    const r = buildResultForSchedule(s);
    if (!r || !r.columns.length) return;
    // BOM voor Excel/UTF-8; de ID-kolom maakt het terugzetten van bewerkte
    // kenmerken mogelijk (importTags).
    const csv = '﻿' + scheduleResultToCsv(r, { ids: true });
    const safe = (s.name || t('schedules.newName')).replace(/[\\/:*?"<>|]/g, '_');
    const path = await saveFileDialog(`${safe}.csv`, [{ name: 'CSV', extensions: ['csv'] }]);
    if (!path) return;
    await writeBinaryFile(path, new TextEncoder().encode(csv));
  }

  // Kenmerken (label, IFC-categorie, locatie, telcategorie) uit een bewerkte
  // export terugzetten op de markeringen (#629).
  const TAG_FOUTEN = { 'empty': 'importTagsEmpty', 'no-id-column': 'importTagsNoId', 'no-tag-columns': 'importTagsNoColumns' };
  async function importTags(s) {
    const r = buildResultForSchedule(s);
    if (!r) return;
    const titel = t('schedules.importTagsTitle');
    const path = await openFileDialog(['csv', 'txt']);
    if (!path || Array.isArray(path)) return;
    let tekst;
    try {
      const bytes = await readBinaryFile(path);
      tekst = new TextDecoder('utf-8').decode(bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes));
    } catch (e) {
      console.error('Tag file not read:', e);
      showMessage(t('schedules.importTagsRead'), titel);
      return;
    }
    const gelezen = readTagUpdates(tekst, r.columns);
    if (!gelezen.ok) {
      showMessage(t(`schedules.${TAG_FOUTEN[gelezen.error] || 'importTagsRead'}`), titel);
      return;
    }
    const uit = applyScheduleTagUpdates(gelezen.updates);
    if (!uit) return;
    const regels = [uit.changed ? t('schedules.importTagsDone', { count: uit.changed }) : t('schedules.importTagsNone')];
    if (uit.notFound) regels.push(t('schedules.importTagsNotFound', { count: uit.notFound }));
    if (uit.locked) regels.push(t('schedules.importTagsLocked', { count: uit.locked }));
    if (uit.unknownCountCategories.length) {
      regels.push(t('schedules.importTagsUnknownCount', { names: uit.unknownCountCategories.join(', ') }));
    }
    if (uit.unknownItemCodes?.length) {
      regels.push(t('schedules.importTagsUnknownItems', { names: uit.unknownItemCodes.join(', ') }));
    }
    showMessage(regels.join('\n'), titel);
  }

  return (
    <div class={`left-panel-content${activeTab() === 'schedules' ? ' active' : ''}`} id="panel-schedules">
      <div class="left-panel-header">
        <span>{t('schedules.title')}</span>
      </div>

      {/* The item list (issues 1401/1589). */}
      <div class="schedules-add">
        <button class="schedules-add-btn schedules-items-btn" id="schedules-items"
          disabled={!getActiveDocument()} onClick={() => openDialog('items')}>{t('schedules.items')}</button>
      </div>

      {/* Toevoegen vanaf standaard-sjabloon + nieuwe (blanco) wizard */}
      <div class="schedules-add">
        <select class="schedules-tpl-select" value={tpl()} onChange={(e) => setTpl(e.currentTarget.value)}>
          <For each={STANDARD_SCHEDULE_TEMPLATES}>
            {(def) => <option value={def.id}>{t(def.nameKey)}</option>}
          </For>
          <option value="estimate">{t('schedules.tpl.estimate')}</option>
        </select>
        <button class="schedules-add-btn" title={t('schedules.add')} onClick={addSelected}>+</button>
        <button class="schedules-add-btn" title={t('wizard.newSchedule')} onClick={addBlankAndConfigure}>⚙</button>
        <button class="schedules-add-btn" title={t('schedules.workbookBindings')} onClick={() => openDialog('workbook-bindings')}>
          <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="4" width="18" height="16"/><line x1="3" y1="10" x2="21" y2="10"/><line x1="3" y1="15" x2="21" y2="15"/><line x1="10" y1="4" x2="10" y2="20"/></svg>
        </button>
      </div>

      {/* De lijst schuift als geheel; kop en toevoegbalk blijven staan (#1155). */}
      <div class="schedules-container" ref={lijstEl}>
        {/* Lijst van staten */}
        <Show when={schedules().length > 0}
          fallback={<div class="measurements-empty">{t('schedules.empty')}</div>}>
          <div class="schedules-hint">{t('schedules.dragHint')}</div>
          <For each={schedules()}>
            {(s) => (
              <div class="schedules-entry">
                <div class="schedules-item" classList={{ 'schedules-editing': editingId() === s.id }} data-schedule-id={s.id} title={t('schedules.dragHint')}>
                  <span class="schedules-grip" innerHTML={gripIcon}></span>
                  <button class="schedules-item-btn schedules-expand" title={t('schedules.preview')}
                    onClick={() => toggleExpand(s.id)}>{expandedId() === s.id ? '▾' : '▸'}</button>
                  <Show when={editingId() === s.id}
                    fallback={
                      <span class="schedules-name" onDblClick={() => setEditingId(s.id)}>{s.name}</span>
                    }>
                    <input
                      class="schedules-rename-input"
                      value={s.name}
                      autofocus
                      onBlur={(e) => commitRename(s, e.currentTarget.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') commitRename(s, e.currentTarget.value);
                        else if (e.key === 'Escape') setEditingId(null);
                      }}
                    />
                  </Show>
                  {/* Op een eigen regel: over de naam heen verborgen ze hem. */}
                  <span class="schedules-actions">
                  <button class="schedules-item-btn" title={t('wizard.configure')}
                    onClick={() => setConfiguringId(s.id)}>⚙</button>
                  <button class="schedules-item-btn" title={t('schedules.exportCsv')}
                    onClick={() => exportCsv(s)}>⭳</button>
                  <button class="schedules-item-btn" title={t('schedules.importTags')}
                    onClick={() => importTags(s)}>⭱</button>
                  <button class="schedules-item-btn" title={t('schedules.rename')}
                    onClick={() => setEditingId(s.id)}>{renameIcon}</button>
                  <button class="schedules-item-btn schedules-item-del" title={t('schedules.delete')}
                    onClick={() => { if (expandedId() === s.id) setExpandedId(null); removeSchedule(s.id); }}>&times;</button>
                  </span>
                </div>

                {/* Inline voorbeeld-tabel met thumbnails, live bijgewerkt */}
                <Show when={expandedId() === s.id && previewResult()}>
                  {(r) => (
                    <div class="schedules-preview">
                      <Show when={r().columns.length > 0}
                        fallback={<div class="schedule-empty">{t('wizard.noColumns')}</div>}>
                        <Show when={r().count > 0}
                          fallback={<div class="schedule-empty">{t('wizard.noElements')}</div>}>
                          <table class="schedules-preview-table">
                            <thead><tr>
                              <For each={r().columns}>
                                {(col) => <th class={col.align === 'right' ? 'sp-num' : ''}>{col.label}{col.unit ? ` (${col.unit})` : ''}</th>}
                              </For>
                            </tr></thead>
                            <For each={r().groups}>
                              {(group) => (
                                <tbody>
                                  <Show when={group.key !== null}>
                                    <tr class="sp-group"><td colspan={r().columns.length}>{group.key} <span class="sp-count">({group.rows.length})</span></td></tr>
                                  </Show>
                                  <Show when={r().itemize}>
                                    <For each={group.rows}>
                                      {(row) => (
                                        <tr>
                                          <For each={r().columns}>
                                            {(col) => (
                                              <td class={col.align === 'right' ? 'sp-num' : ''}>
                                                <Show when={col.kind === 'image' && isImageCell(row.vals[col.key])}
                                                  fallback={formatRowCell(row, col)}>
                                                  <img class="sp-thumb" src={row.vals[col.key]} alt="" loading="lazy" />
                                                </Show>
                                              </td>
                                            )}
                                          </For>
                                        </tr>
                                      )}
                                    </For>
                                  </Show>
                                  <Show when={!r().noSubtotal}>
                                  <tr class="sp-total">
                                    <For each={r().columns}>
                                      {(col, i) => (
                                        <td class={col.align === 'right' ? 'sp-num' : ''}>
                                          {i() === 0 ? (group.key !== null ? `Σ ${group.key}` : t('wizard.subtotal')) : fmtTotal(group.subtotals[col.key], col)}
                                        </td>
                                      )}
                                    </For>
                                  </tr>
                                  </Show>
                                </tbody>
                              )}
                            </For>
                            <tbody>
                              <tr class="sp-total sp-grand">
                                <For each={r().columns}>
                                  {(col, i) => (
                                    <td class={col.align === 'right' ? 'sp-num' : ''}>
                                      {i() === 0 ? t('wizard.grandTotal') : fmtTotal(r().grandTotals[col.key], col)}
                                    </td>
                                  )}
                                </For>
                              </tr>
                            </tbody>
                          </table>
                          <div class="schedules-preview-foot">{r().count} {t('wizard.elements')}</div>
                        </Show>
                      </Show>
                    </div>
                  )}
                </Show>
              </div>
            )}
          </For>
        </Show>
      </div>

      <ScheduleWizard />
    </div>
  );
}

const gripIcon = `<svg width="10" height="14" viewBox="0 0 10 14" fill="currentColor"><circle cx="2.5" cy="2.5" r="1.2"/><circle cx="7.5" cy="2.5" r="1.2"/><circle cx="2.5" cy="7" r="1.2"/><circle cx="7.5" cy="7" r="1.2"/><circle cx="2.5" cy="11.5" r="1.2"/><circle cx="7.5" cy="11.5" r="1.2"/></svg>`;
const renameIcon = '✎';
