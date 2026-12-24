import { createSignal, createMemo, onMount, onCleanup, For, Show } from 'solid-js';
import Dialog from '../Dialog.jsx';
import { closeDialog } from '../../stores/dialogStore.js';
import { useTranslation } from '../../../i18n/useTranslation.js';
import { state, getActiveDocument } from '../../../core/state.js';
import { resolvePointerCoords } from '../../../tools/tool-context.js';
import { partAt } from '../../../quantities/part-highlight.js';
import { openDrawingParts } from '../../../quantities/drawing-parts-service.js';
import { csvCell } from '../../../quantities/schedule-csv.js';
import { saveCsv } from '../../../quantities/csv-save.js';
import { countCategories, activeCountCategoryId } from '../../stores/countStore.js';

// The blocks and repeated shapes in the drawing, per layer, with their number
// (#1341). Not modal: choosing a row marks the parts on the page behind it.
export default function DrawingPartsDialog() {
  const { t, language } = useTranslation('dialogs');
  let session = null, controller = null, closed = false;
  const [allPages, setAllPages] = createSignal(false),
    [result, setResult] = createSignal(null),
    [layer, setLayer] = createSignal(''),
    [selected, setSelected] = createSignal(null),
    [focus, setFocus] = createSignal(0),
    [category, setCategory] = createSignal(activeCountCategoryId()),
    [busy, setBusy] = createSignal(false),
    [status, setStatus] = createSignal('');

  const close = () => closeDialog('drawing-parts');
  onCleanup(() => {
    closed = true;
    controller?.abort();
    session?.clear();
  });

  const run = async (fn) => {
    setBusy(true);
    try {
      await fn();
    } catch (e) {
      if (!closed) setStatus(e?.name === 'AbortError' ? '' : t(`symbolSearch.errors.${e.message}`, { defaultValue: e.message }));
    } finally {
      if (!closed) setBusy(false);
    }
  };
  const count = () => run(async () => {
    session?.clear();
    setSelected(null);
    setResult(null);
    setStatus('');
    session = openDrawingParts();
    controller = new AbortController();
    const pages = allPages() ? Array.from({ length: session.pageCount }, (_, i) => i + 1) : [getActiveDocument().currentPage];
    const r = await session.count(pages, { signal: controller.signal, onProgress: (f) => !closed && setStatus(`${Math.round(f * 100)}%`) });
    if (closed) return;
    setLayer('');
    setResult(r);
    setStatus(r.rows.length ? '' : t('drawingParts.none'));
  });

  const layers = createMemo(() => [...new Set((result()?.rows || []).map((r) => r.layer).filter((l) => l !== null))].sort((a, b) => a.localeCompare(b)));
  const rows = createMemo(() => (result()?.rows || []).filter((r) => !layer() || r.layer === layer()));
  const mm = (pt) => (pt * 25.4 / 72).toLocaleString(language(), { minimumFractionDigits: 1, maximumFractionDigits: 1 });
  const size = (r) => `${mm(r.width)} × ${mm(r.height)} mm`;
  const show = (row, i = 0, options) => run(async () => {
    setSelected(row);
    setFocus(i);
    setStatus('');
    await session.show(row, i, options);
  });
  // The other way round: a click on a part on the page chooses its row.
  let list;
  const onPageClick = (e) => {
    if (busy() || !rows().length || !/^select/.test(state.currentTool || '') || !e.target.closest?.('#pdf-container')) return;
    const p = resolvePointerCoords(e), hit = partAt(rows(), p.pageNum, p.x, p.y);
    if (!hit) return;
    show(hit.row, hit.index, { scroll: false });
    list?.querySelector('tr.is-selected')?.scrollIntoView({ block: 'nearest' });
  };
  onMount(() => document.addEventListener('click', onPageClick));
  onCleanup(() => document.removeEventListener('click', onPageClick));
  const step = (d) => show(selected(), (focus() + d + selected().places.length) % selected().places.length);
  const place = () => run(async () => {
    const r = await session.placeCounts(selected(), category());
    setStatus(t('symbolSearch.created', { count: r.created, skipped: r.skipped }));
  });
  const exportCsv = () => run(async () => {
    const lines = [[t('drawingParts.part'), t('cadExport.colLayer'), t('screenshot.size'), t('drawingParts.number')],
      ...rows().map((r) => [t(`drawingParts.${r.kind}`), r.layer ?? '', size(r), String(r.count)])];
    await saveCsv('parts.csv', lines.map((l) => l.map(csvCell).join(',')).join('\n'));
  });
  const onKeyDown = (e, row) => {
    if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); show(row); return; }
    const next = e.key === 'ArrowDown' ? e.currentTarget.nextElementSibling : e.key === 'ArrowUp' ? e.currentTarget.previousElementSibling : null;
    if (next) { e.preventDefault(); next.focus(); }
  };

  return <Dialog
    title={t('drawingParts.title')}
    dialogClass="drawing-parts-dialog"
    modal={false}
    passThrough
    onClose={close}
    footer={<>
      <button class="pref-btn" disabled={busy() || !rows().length} onClick={exportCsv}>CSV</button>
      <button class="pref-btn" onClick={close}>{t('symbolSearch.close')}</button>
    </>}
  >
    <p>{t('drawingParts.info')}</p>
    <div class="symbol-search-controls">
      <select aria-label={t('symbolSearch.pages')} value={allPages() ? 'all' : 'current'} disabled={busy()} onChange={(e) => setAllPages(e.currentTarget.value === 'all')}>
        <option value="current">{t('cropMargins.currentPage')}</option>
        <option value="all">{t('cropMargins.allPages')}</option>
      </select>
      <button class="pref-btn" disabled={busy()} onClick={count}>{t('symbolSearch.search')}</button>
      <Show when={busy() && !result()}>
        <button class="pref-btn" onClick={() => controller?.abort()}>{t('symbolSearch.cancel')}</button>
      </Show>
      <Show when={layers().length}>
        <select aria-label={t('cadExport.colLayer')} value={layer()} onChange={(e) => setLayer(e.currentTarget.value)}>
          <option value="">{t('drawingParts.allLayers')}</option>
          <For each={layers()}>{(l) => <option value={l}>{l}</option>}</For>
        </select>
      </Show>
    </div>
    <Show when={result()?.rows.length}>
      <div class="drawing-parts-list" ref={list}>
        <table class="schedule-table">
          <thead><tr>
            <th>{t('drawingParts.part')}</th>
            <th>{t('cadExport.colLayer')}</th>
            <th class="schedule-val">{t('screenshot.size')}</th>
            <th class="schedule-val">{t('drawingParts.number')}</th>
          </tr></thead>
          <tbody>
            <For each={rows()}>
              {(row) => <tr
                tabIndex={0}
                aria-selected={selected() === row}
                classList={{ 'is-selected': selected() === row }}
                onClick={() => show(row)}
                onKeyDown={(e) => onKeyDown(e, row)}
              >
                <td>{t(`drawingParts.${row.kind}`)}</td>
                <td>{row.layer ?? ''}</td>
                <td class="schedule-val">{size(row)}</td>
                <td class="schedule-val">{row.count}{result().truncated && row === rows()[rows().length - 1] ? ' …' : ''}</td>
              </tr>}
            </For>
          </tbody>
        </table>
      </div>
    </Show>
    <Show when={selected()}>
      <div class="symbol-search-controls">
        <button class="pref-btn" disabled={busy()} onClick={() => step(-1)}>{t('ocrReview.previous')}</button>
        <button class="pref-btn" disabled={busy()} onClick={() => step(1)}>{t('ocrReview.next')}</button>
        <span>{focus() + 1} / {selected().count}</span>
        <select aria-label={t('symbolSearch.category')} value={category()} onChange={(e) => setCategory(e.currentTarget.value)}>
          <For each={countCategories()}>{(c) => <option value={c.id}>{c.name}</option>}</For>
        </select>
        <button class="pref-btn" disabled={busy()} onClick={place}>{t('drawingParts.place')}</button>
      </div>
    </Show>
    <p role="status">{status()}</p>
  </Dialog>;
}
