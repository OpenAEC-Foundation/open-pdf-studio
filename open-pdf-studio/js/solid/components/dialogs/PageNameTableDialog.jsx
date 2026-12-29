import { batch, createMemo, createSignal, For, Index, Show } from 'solid-js';
import Dialog from '../Dialog.jsx';
import { closeDialog } from '../../stores/dialogStore.js';
import { useTranslation } from '../../../i18n/useTranslation.js';
import { getActiveDocument } from '../../../core/state.js';
import { openFileDialog, readBinaryFile } from '../../../core/platform.js';
import { recordBookmarksChange } from '../../../core/undo-manager.js';
import { nameSourceSnapshot } from '../../../pdf/bookmark-page-labels.js';
import { isPdfAReadOnly } from '../../../pdf/loader.js';
import { updateBookmarksList } from '../../../ui/panels/bookmarks.js';
import { saveCsv } from '../../../quantities/csv-save.js';
import {
  fields, tableRows, changed, editBlock, pasteBlock, checkRows, tableResult, tableCsv, readTableCsv,
} from '../../../pdf/page-name-table.js';
import './PageNameTableDialog.css';

export default function PageNameTableDialog() {
  const { t } = useTranslation('dialogs');
  const { t: tc } = useTranslation('common');
  const { t: tp } = useTranslation('properties');
  const doc = getActiveDocument();
  const pdf = doc?.pdfDoc;
  const count = pdf?.numPages || 0;
  const source = nameSourceSnapshot(doc);
  const original = (doc?.bookmarks || []).map(b => ({ ...b }));
  const labels = doc?.pageLabels?.slice() ?? null;
  let initial = [];
  try { initial = tableRows(original, labels, count); }
  catch { /* A cyclic outline cannot safely be rebuilt from a table. */ }
  const [rows, setRows] = createSignal(initial);
  const [busy, setBusy] = createSignal(false);
  const [error, setError] = createSignal('');
  const check = createMemo(() => checkRows(rows(), count));
  const usable = () => pdf && getActiveDocument() === doc && doc.pdfDoc === pdf
    && !isPdfAReadOnly() && nameSourceSnapshot(doc) === source;
  const available = createMemo(usable);
  const canApply = () => available() && !busy() && check().valid && !error() && initial.length;
  const headings = () => ({
    page: tc('page'), label: t('pageLabels.colLabel'), title: tp('leftPanel.bookmarks'), level: t('pageLabels.level'),
  });
  const close = () => closeDialog('page-name-table');
  let body;

  function edit(index, column, value) {
    setError('');
    setRows(editBlock(rows(), index, column, [[value]]));
  }

  function paste(e, index, column) {
    const text = e.clipboardData?.getData('text/plain') || '';
    if (!/[\t\r\n]/.test(text)) return;
    e.preventDefault();
    e.stopPropagation();
    try {
      setRows(pasteBlock(rows(), index, column, text));
      setError('');
    } catch { setError(t('pageLabels.tableError')); }
  }

  function insert(index) {
    const { page, label } = rows()[index];
    const next = rows().slice();
    next.splice(index + 1, 0, { key: '', bookmarkId: null, page, label, title: '', level: '' });
    setRows(next);
    body.rows[index + 1]?.querySelector('[data-field="title"]')?.focus();
  }

  function remove(index) {
    // Keep original rows addressable when the table goes through a CSV file.
    if (rows()[index].key) edit(index, 2, '');
    else setRows(list => list.filter((_, i) => i !== index));
  }

  async function fileAction(load) {
    if (!usable() || busy()) return;
    setBusy(true);
    setError('');
    try {
      if (load) {
        const path = await openFileDialog(['csv']);
        if (!path || !usable()) return;
        const bytes = await readBinaryFile(path);
        if (!usable()) return;
        const text = new TextDecoder('utf-8', { fatal: true }).decode(new Uint8Array(bytes));
        setRows(readTableCsv(text, initial));
      } else {
        await saveCsv((doc.fileName || 'PDF').replace(/\.pdf$/i, '') + '.csv', tableCsv(rows()));
      }
    } catch { setError(t('pageLabels.tableError')); }
    finally { setBusy(false); }
  }

  function apply() {
    if (!usable() || !canApply()) return;
    const next = tableResult(rows(), original, labels, count);
    if (next.labels !== labels || next.bookmarks !== original) {
      batch(() => {
        if (next.labels !== labels) {
          doc.pageLabels = next.labels;
          doc.pageLabelsDirty = true;
        }
        doc.bookmarks = next.bookmarks;
        recordBookmarksChange(original, next.bookmarks, next.labels !== labels ? { old: labels, new: next.labels } : null);
      });
      updateBookmarksList();
    }
    close();
  }

  function message() {
    if (!available()) return t('portfolio.errors.DOCUMENT_CHANGED');
    if (!initial.length) return t('pageLabels.tableError');
    if (error()) return error();
    const [index, field] = check().errors.entries().next().value || [];
    if (field) return t('pageLabels.checkRow', { row: index + 1 }) + ' — ' + headings()[field]
      + (field === 'page' ? ' (1–' + count + ')' : '');
    if (check().missing) return tc('page') + ' ' + check().missing + ' — ' + t('pageLabels.colLabel') + ' ?';
    return '';
  }

  return (
    <Dialog title={t('pageLabels.table')} dialogClass="page-labels-dialog page-name-table" bodyClass="page-labels-body"
      onClose={close} footer={<>
        <button class="pref-btn" onClick={close}>{tc('cancel')}</button>
        <button class="pref-btn pref-btn-primary" data-action="apply" disabled={!canApply()} onClick={apply}>{tc('apply')}</button>
      </>}>
      <div class="page-labels-row">
        <button class="pref-btn" data-action="import" disabled={busy() || !available() || !initial.length}
          onClick={() => fileAction(true)}>{tc('import')} CSV…</button>
        <button class="pref-btn" data-action="export" disabled={busy() || !available() || !check().valid}
          onClick={() => fileAction(false)}>{tc('export')} CSV…</button>
        <span class="page-labels-legend">{t('pageLabels.level')} 1 → 2 → 3</span>
      </div>
      <Show when={message()}><div role="alert">{message()}</div></Show>
      <div class="page-labels-table-wrap">
        <table class="page-labels-table">
          <thead><tr><th>#</th><For each={fields}>{field => <th>{headings()[field]}</th>}</For><th /></tr></thead>
          <tbody ref={body}><Index each={rows()}>{(row, index) =>
            <tr classList={{ changed: changed(row(), initial[index]), invalid: check().errors.has(index) }}>
              <td>{index + 1}{changed(row(), initial[index]) ? ' *' : ''}</td>
              <For each={fields}>{(field, column) =>
                <td><input data-field={field} aria-label={headings()[field] + ' ' + (index + 1)}
                  disabled={busy()} value={row()[field]} aria-invalid={check().errors.get(index) === field}
                  onInput={e => edit(index, column(), e.currentTarget.value)}
                  onPaste={e => paste(e, index, column())} /></td>
              }</For>
              <td>
                <button class="pref-btn" title={tc('add')} disabled={busy()} onClick={() => insert(index)}>+</button>
                <button class="pref-btn" title={tc('delete')} disabled={busy() || (row().key && !row().title && !row().level)}
                  onClick={() => remove(index)}>−</button>
              </td>
            </tr>
          }</Index></tbody>
        </table>
      </div>
    </Dialog>
  );
}
