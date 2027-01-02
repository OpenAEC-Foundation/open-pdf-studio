import { Show, Index, createMemo, createSignal, onMount, onCleanup } from 'solid-js';
import { getActiveDocument } from '../../core/state.js';
import { createAnnotation } from '../../annotations/factory.js';
import { recordAdd } from '../../core/undo-manager.js';
import { useTranslation } from '../../i18n/useTranslation.js';
import { scheduleResultToCsv } from '../../quantities/schedule-csv.js';
import { saveCsv } from '../../quantities/csv-save.js';
import { rowAnnotationId } from '../../quantities/takeoff-tags.js';
import { showMessage } from '../stores/dialogStore.js';
import {
  scheduleVisible, setScheduleVisible,
  scheduleResult, grandTotals, appearance, quantitiesConfig, selectedCategories, watchLinkedQuantities,
  setPropertiesVisible,
} from '../stores/quantitiesStore.js';
import QuantitiesProperties from './QuantitiesProperties.jsx';

// Dezelfde celopmaak als de geplaatste staat en de CSV (schedule-templates.js),
// met het decimaalteken van de taal (#629).
import { formatRowCell, fmtTotal, scheduleResultToTable } from '../../quantities/schedule-templates.js';
import { isKleurCel } from '../../quantities/kleur-cel.js';

export default function SchedulePanel() {
  const { t } = useTranslation('properties');
  const [linked, setLinked] = createSignal(false);
  // Native page text is a temporary extraction, not a document measurement.
  const canLink = () => !selectedCategories().includes('text-built-in');
  watchLinkedQuantities(async (doc, pages) => {
    const rendering = await import('../../annotations/rendering.js');
    const { invalidateThumbnails } = await import('../../ui/panels/left-panel.js');
    if (getActiveDocument() !== doc) return;
    invalidateThumbnails(pages);
    if (doc.viewMode === 'continuous') rendering.redrawContinuous();
    else if (pages.has(doc.currentPage)) rendering.redrawAnnotations();
  });
  let dialogRef;
  let isDragging = false;
  let dragOffsetX = 0;
  let dragOffsetY = 0;

  function onHeaderMouseDown(e) {
    if (e.target.closest('.modal-close-btn') || e.target.closest('.schedule-header-btn')) return;
    isDragging = true;
    const rect = dialogRef.getBoundingClientRect();
    dragOffsetX = e.clientX - rect.left;
    dragOffsetY = e.clientY - rect.top;
    e.preventDefault();
  }
  function onMouseMove(e) {
    if (!isDragging) return;
    let newX = e.clientX - dragOffsetX;
    let newY = e.clientY - dragOffsetY;
    const dialogRect = dialogRef.getBoundingClientRect();
    newX = Math.max(0, Math.min(newX, window.innerWidth - dialogRect.width));
    newY = Math.max(0, Math.min(newY, window.innerHeight - dialogRect.height));
    dialogRef.style.left = newX + 'px';
    dialogRef.style.top = newY + 'px';
    dialogRef.style.transform = 'none';
  }
  function onMouseUp() { isDragging = false; }

  onMount(() => {
    document.addEventListener('mousemove', onMouseMove);
    document.addEventListener('mouseup', onMouseUp);
  });
  onCleanup(() => {
    document.removeEventListener('mousemove', onMouseMove);
    document.removeEventListener('mouseup', onMouseUp);
  });

  // Lege staat → duidelijke melding in plaats van stilte. Retourneert het
  // resultaat als er iets te exporteren valt, anders null.
  function exportableResult() {
    const r = scheduleResult();
    if (!r.columns.length) { showMessage(t('quantities.noFields'), t('quantities.title')); return null; }
    if (!r.count) { showMessage(t('quantities.noElements'), t('quantities.title')); return null; }
    return r;
  }

  async function exportCSV() {
    const r = exportableResult();
    if (!r) return;
    await saveCsv(t('quantities.csvFileName'), scheduleResultToCsv(r));
  }

  // A row stands for a markup: choosing it selects the markup and brings it
  // into view; the row of a selected markup is marked (#1341).
  function selectRow(row, e) {
    const id = rowAnnotationId(row);
    const ann = id && getActiveDocument()?.annotations.find((a) => String(a.id) === id);
    if (ann) import('../../ui/panels/annotations-list.js').then((m) => m.selectAnnotationItem(ann.id, ann.page, e.ctrlKey || e.metaKey));
  }
  const selectedIds = createMemo(() => new Set((getActiveDocument()?.selectedAnnotations || []).map((a) => String(a.id))));

  function placeOnPdf() {
    const doc = getActiveDocument();
    if (!doc) return;
    const r = exportableResult();
    if (!r) return;
    const config = canLink() && linked() ? quantitiesConfig() : null;
    const ann = createAnnotation({
      type: 'scheduleTable', page: doc.currentPage, x: 50, y: 50,
      ...scheduleResultToTable(r, t('quantities.title'), config?.grandTotals ?? false),
      ...(config ? { linkedQuantities: config } : {}),
      color: '#000000', lineWidth: 0.5, opacity: 1,
    });
    doc.annotations.push(ann);
    recordAdd(ann);
    import('../../annotations/rendering.js').then(m => m.redrawAnnotations());
  }

  return (
    <Show when={scheduleVisible()}>
      <div ref={dialogRef} class="modal-dialog schedule-modeless" role="dialog" aria-label={t('quantities.title')}>
        {/* Header */}
        <div class="modal-header" onMouseDown={onHeaderMouseDown}>
          <h2>{t('quantities.title')}</h2>
          <div style={{ display: 'flex', gap: '0', 'align-items': 'center', height: '100%' }}>
            <button class="schedule-header-btn" title={t('quantities.properties')} onClick={() => setPropertiesVisible(true)}>⚙ {t('quantities.properties')}</button>
            <button class="schedule-header-btn" title={t('quantities.placeOnPdf')} onClick={placeOnPdf}>{t('quantities.placeOnPdf')}</button>
            <button class="schedule-header-btn" title={t('quantities.exportCsv')} onClick={exportCSV}>CSV</button>
            <button class="modal-close-btn" title={t('quantities.close')} onClick={() => setScheduleVisible(false)}>
              <svg width="10" height="10" viewBox="0 0 10 10"><line x1="0" y1="0" x2="10" y2="10" stroke="currentColor" stroke-width="1.2" /><line x1="10" y1="0" x2="0" y2="10" stroke="currentColor" stroke-width="1.2" /></svg>
            </button>
          </div>
        </div>

        <Show when={canLink()}>
          <label class="schedule-link-option">
            <input type="checkbox" checked={linked()} onChange={e => setLinked(e.currentTarget.checked)} />
            {t('quantities.linkOnPdf')}
          </label>
        </Show>
        {/* Schedule */}
        <div class="schedule-body">
          <Show when={appearance().showTitle}>
            <div class="q-title">{t('quantities.title')}</div>
          </Show>
          <Show when={scheduleResult().columns.length > 0}
            fallback={<div class="schedule-empty">{t('quantities.noFields')}</div>}>
            <Show when={scheduleResult().count > 0}
              fallback={<div class="schedule-empty">{t('quantities.noElements')}</div>}>
              <table class="schedule-table q-table"
                classList={{ 'q-gridlines': appearance().gridlines, 'q-outline': appearance().outline }}>
                {/* Index, not For: the schedule is rebuilt as new objects on every
                    change, and For would recreate every row. Index keeps the rows
                    and only rewrites the cells whose text changed (#491). */}
                <Show when={appearance().showHeaders}>
                  <thead><tr>
                    <Index each={scheduleResult().columns}>
                      {(col) => <th class={col().align === 'right' ? 'schedule-val' : ''}>{col().label}{col().unit ? ` (${col().unit})` : ''}</th>}
                    </Index>
                  </tr></thead>
                </Show>
                <Index each={scheduleResult().groups}>
                  {(group) => (
                    <tbody>
                      <Show when={group().key !== null}>
                        <tr class="q-group-row">
                          <td colspan={scheduleResult().columns.length}>{group().key} <span class="schedule-group-count">({group().rows.length})</span></td>
                        </tr>
                      </Show>
                      <Show when={scheduleResult().itemize}>
                        <Index each={group().rows}>
                          {(row, i) => (
                            <tr classList={{ 'q-stripe': appearance().stripe && i % 2 === 1, 'is-selected': selectedIds().has(rowAnnotationId(row())) }}
                              onClick={(e) => selectRow(row(), e)}>
                              <Index each={scheduleResult().columns}>
                                {(col) => {
                                  const tekst = () => formatRowCell(row(), col());
                                  return (
                                    <td class={col().align === 'right' ? 'schedule-val' : ''}>
                                      {/* Een kleur als vlakje, de code als tooltip (#1242). */}
                                      <Show when={isKleurCel(tekst())} fallback={tekst()}>
                                        <span class="schedule-color-swatch" title={tekst()} style={{ background: tekst().trim() }}></span>
                                      </Show>
                                    </td>
                                  );
                                }}
                              </Index>
                            </tr>
                          )}
                        </Index>
                      </Show>
                      <Show when={!(scheduleResult().noSubtotal && grandTotals())}>
                      <tr class="schedule-total-row">
                        <Index each={scheduleResult().columns}>
                          {(col, i) => (
                            <td class={col().align === 'right' ? 'schedule-val' : ''}>
                              {i === 0 ? (group().key !== null ? `Σ ${group().key}` : t('quantities.subtotal')) : fmtTotal(group().subtotals[col().key], col())}
                            </td>
                          )}
                        </Index>
                      </tr>
                      </Show>
                    </tbody>
                  )}
                </Index>
                <Show when={grandTotals()}>
                  <tbody>
                    <tr class="schedule-total-row q-grand">
                      <Index each={scheduleResult().columns}>
                        {(col, i) => (
                          <td class={col().align === 'right' ? 'schedule-val' : ''}>
                            {i === 0 ? t('quantities.grandTotal') : fmtTotal(scheduleResult().grandTotals[col().key], col())}
                          </td>
                        )}
                      </Index>
                    </tr>
                  </tbody>
                </Show>
              </table>
            </Show>
          </Show>
        </div>

        {/* Footer */}
        <div class="schedule-footer">
          <span>{scheduleResult().count} {t('quantities.elements')}</span>
        </div>
      </div>

      <QuantitiesProperties />
    </Show>
  );
}
