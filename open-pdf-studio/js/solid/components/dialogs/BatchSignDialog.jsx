import { batch, untrack, createSignal, createMemo, createEffect, For, onCleanup, onMount, Show } from 'solid-js';
import Dialog from '../Dialog.jsx';
import BatchSignPreview from '../BatchSignPreview.jsx';
import { closeDialog } from '../../stores/dialogStore.js';
import { useTranslation } from '../../../i18n/useTranslation.js';
import { state } from '../../../core/state.js';
import { invoke, openFileDialog, openFolderDialog } from '../../../core/platform.js';
import { pathKey, splitPath } from '../../../pdf/batch-ocr-plan.js';
import { foutMelding } from '../../../pdf/handtekeningen/ondertekenen-regels.js';
import { planBatch, runBatch, selectedPages } from '../../../pdf/handtekeningen/batch-sign.js';
import { checkJob, inspect, makeMark, openSource, signJob } from '../../../pdf/handtekeningen/batch-sign-files.js';

export default function BatchSignDialog(props) {
  const { t, language, i18n } = useTranslation('dialogs');
  const { t: common } = useTranslation('common');
  const b = (key, text) => t('batchSign.' + key, text);
  const data = props.data;
  const [rows, setRows] = createSignal([]);
  const [index, setIndex] = createSignal(0);
  const [number, setNumber] = createSignal(1);
  const [ready, setReady] = createSignal(false);
  const [page, setPage] = createSignal(null);
  const [mark, setMark] = createSignal(null);
  const [box, setBox] = createSignal(null);
  const [local, setLocal] = createSignal(false);
  const [dir, setDir] = createSignal('');
  const [busy, setBusy] = createSignal(false);
  const [phase, setPhase] = createSignal('setup');
  const [error, setError] = createSignal('');
  const [plan, setPlan] = createSignal([]);
  const [status, setStatus] = createSignal({});
  const [cancel, setCancel] = createSignal(false);
  let disposed = false;
  const row = createMemo(() => rows()[index()]);
  const source = createMemo(() => row()?.path);
  const currentBox = () => row()?.boxes[number()] || box();
  const selected = createMemo(() => {
    if (!row()) return [];
    try { return selectedPages(row().range, row().pages.length); } catch { return []; }
  });
  const active = () => selected().includes(number());
  const running = () => phase() === 'running';
  const finished = () => phase() === 'done';
  const count = () => Object.values(status()).filter(s => s === 'signed').length;
  const close = () => running() ? setCancel(true) : closeDialog('batch-sign');
  const outputLabel = () => b('output', 'Output folder');
  const messages = {
    range: b('rangeError', 'Check the page range. Use each page only once.'),
    outsidePage: b('fitError', 'The signature does not fit every selected page. Adjust its position or size.'),
    collision: b('collision', 'An output file is open, already exists or has a duplicate name. Choose another folder or remove the duplicate.'),
    modified: b('modified', 'Save changes in the editor first.'),
    changed: b('changed', 'The file changed. Remove it and add it again.'),
    signedFile: b('signedFile', 'This file is already signed. Use an unsigned copy.'),
    unsupported: b('unsupported', 'Choose an unencrypted PDF without scripts or dynamic forms.'),
    tooMany: b('tooMany', 'This folder contains too many PDFs. Select files instead.'),
    noFiles: b('noFiles', 'No saved PDF files found.'),
  };
  function message(e) {
    if (e?.code === 'afgebroken') return common('cancel');
    if (e?.code) {
      const { sleutel, opties } = foutMelding(e);
      return t(sleutel, opties);
    }
    return messages[e?.message] || e?.message || String(e);
  }

  onCleanup(() => { disposed = true; });
  onMount(async () => {
    try {
      const art = await makeMark(data, new Date(), (key, args) => t('digitalSign.' + key, args), language(), i18n.dir() === 'rtl');
      if (disposed) return;
      const scale = Math.min(1, 288 / art.width, 144 / art.height);
      setBox({ right: 36, bottom: 36, width: art.width * scale, height: art.height * scale });
      setMark(art);
    } catch (e) { setError(message(e)); }
  });

  createEffect(() => {
    const path = source(), n = number();
    setReady(false);
    setPage(null);
    if (!path || phase() !== 'setup') return;
    let stale = false, task;
    onCleanup(() => { stale = true; task?.destroy(); });
    openSource(path, untrack(row).hash).then(async file => {
      if (stale) return file.task.destroy();
      task = file.task;
      const p = await file.doc.getPage(n);
      if (!stale) setPage(p);
    }).catch(e => { if (!stale) setError(message(e)); });
  });

  function choose(i, n = 1) {
    batch(() => { setIndex(i); setNumber(n); });
    setLocal(!!rows()[i]?.boxes[n]);
    setError('');
  }
  function edit(patch) {
    setRows(old => old.map((r, i) => i === index() ? { ...r, ...patch } : r));
    setError('');
  }
  function position(next) {
    if (local()) edit({ boxes: { ...row().boxes, [number()]: next } });
    else { setBox(next); setError(''); }
  }
  function remove() {
    const i = index();
    setRows(old => old.filter((_, j) => j !== i));
    choose(Math.max(0, Math.min(i, rows().length - 1)));
  }
  async function add(kind) {
    setBusy(true);
    setError('');
    let path;
    try {
      let paths;
      if (kind === 'folder') {
        const folder = await openFolderDialog(b('folder', 'Add folder'));
        if (!folder) return;
        const result = await invoke('batch_ocr_list', { dir: folder, recursive: false, exclude: null });
        if (result.truncated) throw new Error('tooMany');
        paths = result.files;
      } else if (kind === 'open') {
        paths = state.documents.filter(d => !d.isUntitled).map(d => d.saveTargetPath || d.filePath).filter(Boolean);
      } else {
        const picked = await openFileDialog(['pdf'], { multiple: true });
        if (!picked) return;
        paths = Array.isArray(picked) ? picked : [picked];
      }
      if (!paths.length) throw new Error('noFiles');
      const seen = new Set(rows().map(r => pathKey(r.path)));
      const added = [];
      for (path of paths) {
        if (disposed) return;
        if (seen.has(pathKey(path))) continue;
        seen.add(pathKey(path));
        added.push(await inspect(path));
      }
      if (added.length && !disposed) {
        setRows(old => [...old, ...added]);
        choose(rows().length - added.length);
      }
    } catch (e) { setError((path ? path + ' · ' : '') + message(e)); }
    finally { setBusy(false); }
  }

  async function review() {
    setBusy(true);
    setError('');
    try {
      const jobs = await planBatch(rows(), dir(), box(), checkJob);
      if (disposed || !ready()) return;
      setPlan(jobs);
      setPhase('review');
    } catch (e) {
      const i = rows().findIndex(r => r.path === e.path);
      if (i >= 0) choose(i);
      setError(message(e));
    } finally { setBusy(false); }
  }
  async function sign() {
    if (phase() !== 'review' || !plan().length) return;
    setPhase('running');
    try {
      await runBatch(plan(), {
        check: checkJob, cancelled: () => disposed || cancel(),
        sign: job => signJob(job, data, mark(), language()),
        status: (job, value) => setStatus(s => ({ ...s, [job.bron]: value })),
      });
    } catch (e) { setError(message(e)); }
    finally { setPhase('done'); }
  }
  const footer = <>
    <Show when={phase() === 'setup'}>
      <button class="pref-btn pref-btn-primary" disabled={busy() || !dir() || !ready() || !page() || !mark() || !selected().length}
        onClick={review}>{b('review', 'Review batch')}</button>
    </Show>
    <Show when={phase() === 'review'}>
      <button class="pref-btn pref-btn-secondary" onClick={() => setPhase('setup')}>{common('edit')}</button>
      <button class="pref-btn pref-btn-primary" onClick={sign}>{b('sign', 'Sign PDFs')} ({plan().length})</button>
    </Show>
    <button class="pref-btn pref-btn-secondary" disabled={running() && cancel()} onClick={close}>
      {running() ? b('stop', 'Stop after current file') : finished() ? common('close') : common('cancel')}
    </button>
  </>;

  return <Dialog title={b('title', 'Batch Sign & Seal')} dialogClass="batch-sign" footer={footer} onClose={close}>
    <div class="batch-sign-identity">
      <Show when={mark()}><img alt="" src={mark().preview} /></Show>
      <div><strong>{data.certificate.naam}</strong><br />{data.certificate.uitgever}
        <Show when={data.certificate.vingerafdruk}><div dir="ltr">{data.certificate.vingerafdruk}</div></Show>
      </div>
    </div>
    <Show when={phase() === 'setup'} fallback={
      <>
        <p>{b('summary', 'One signature per PDF. The first selected page contains the signature field. Other selected pages receive the same artwork.')}</p>
        <p>{outputLabel()} · {dir()}</p>
        <div role="status">{b('signed', 'Signed')} {count()} / {plan().length}</div>
        <ol class="batch-sign-review">
          <For each={plan()}>{job => <li>
            <strong>{job.bron}</strong><br />{splitPath(job.doel).base} · {b('pages', 'Pages')} {job.fields.map(f => f.pagina).join(', ')}
            <span>{({ signing: b('signing', 'Signing…'), signed: b('signed', 'Signed'), stopped: b('stopped', 'Stopped') })[status()[job.bron]]
              || (finished() ? b('notSigned', 'Not signed') : '')}</span>
          </li>}</For>
        </ol>
      </>
    }>
      <fieldset class="batch-sign-edit" disabled={busy()} aria-busy={busy()}>
        <div class="batch-sign-buttons">
          <button class="pref-btn" onClick={() => add('files')}>{b('files', 'Add files')}</button>
          <button class="pref-btn" onClick={() => add('folder')}>{b('folder', 'Add folder')}</button>
          <button class="pref-btn" onClick={() => add('open')}>{b('open', 'Add open PDFs')}</button>
          <button class="pref-btn" disabled={!row()} onClick={remove}>{common('delete')}</button>
          <Show when={busy()}>{common('loading')}</Show>
        </div>
        <div class="batch-sign-layout">
          <div class="batch-sign-selection">
            <select size="8" aria-label={b('filesLabel', 'PDF files')} onChange={e => choose(Number(e.currentTarget.value))}>
              <For each={rows()}>{(r, i) => <option value={i()} selected={i() === index()} title={r.path}>{splitPath(r.path).base}</option>}</For>
            </select>
            <Show when={row()}>
              <div>{source()}</div>
              <label>{b('pages', 'Pages')}
                <input type="text" placeholder={b('all', 'All pages')} value={row().range}
                  onInput={e => edit({ range: e.currentTarget.value })} />
              </label>
              <small>{selected().length ? b('example', 'Blank for all pages, or enter 1, 3-5.') : messages.range}</small>
              <div class="batch-sign-buttons">
                <button class="pref-btn" aria-label={b('previous', 'Previous page')} disabled={number() <= 1} onClick={() => choose(index(), number() - 1)}>‹</button>
                <label>{b('page', 'Page')} <input type="text" inputmode="decimal" data-getal min="1" max={row().pages.length}
                  value={number()} onChange={e => {
                    const n = Number(e.currentTarget.value);
                    if (Number.isInteger(n) && n >= 1 && n <= row().pages.length) choose(index(), n);
                    else e.currentTarget.value = String(number());
                  }} /> / {row().pages.length}</label>
                <button class="pref-btn" aria-label={b('next', 'Next page')} disabled={number() >= row().pages.length} onClick={() => choose(index(), number() + 1)}>›</button>
              </div>
              <Show when={active()} fallback={<div>{b('excluded', 'Page excluded')}</div>}>
                <label><input type="checkbox" checked={local()} onChange={e => {
                  setLocal(e.currentTarget.checked);
                  const boxes = { ...row().boxes };
                  if (local()) boxes[number()] = box();
                  else delete boxes[number()];
                  edit({ boxes });
                }} /> {b('override', 'Adjust only this page')}</label>
                <small>{b('hint', 'Drag the mark or resize its corner. Other pages share the same size and offsets unless adjusted separately.')}</small>
              </Show>
            </Show>
          </div>
          <BatchSignPreview page={page()} box={currentBox()} image={active() && mark()?.preview}
            disabled={busy()} onChange={position} onReady={setReady} onError={e => setError(message(e))} />
        </div>
        <div class="batch-sign-buttons">
          <button class="pref-btn" onClick={async () => {
            const folder = await openFolderDialog(outputLabel());
            if (folder) { setDir(folder); setError(''); }
          }}>{outputLabel()}…</button>
          <span>{dir() || b('newCopies', 'Save new copies. Existing files are never replaced.')}</span>
        </div>
      </fieldset>
    </Show>
    <Show when={error()}><div role="alert" class="protect-pdf-fout">{error()}</div></Show>
  </Dialog>;
}
