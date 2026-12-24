import { createEffect, createSignal, For, onCleanup, Show } from 'solid-js';
import { invoke, openFileDialog } from '../../core/platform.js';
import { useTranslation } from '../../i18n/useTranslation.js';
import {
  importPdfAppearance, previewPdfAppearance, savedPdfAppearances, savePdfAppearance, deletePdfAppearance,
} from '../../pdf/handtekeningen/pdf-appearance.js';
import SignatureImageImport from './SignatureImageImport.jsx';

// A PDF supplies the entire visible mark. Keep the original bytes for signing,
// and use only the thumbnail for display. Saving to the library is opt-in.
export default function SignatureAppearance(props) {
  const { t } = useTranslation('dialogs');
  const { t: common } = useTranslation('common');
  const label = (key, args) => t(`digitalSign.${key}`, args);
  const [saved, setSaved] = createSignal(savedPdfAppearances());
  const [error, setError] = createSignal('');
  const busy = () => props.value.loadingArt;
  const setBusy = loadingArt => props.onChange({ loadingArt });
  const current = () => props.value.pdfAppearance;
  const savedIndex = () => saved().findIndex(item => item.base64 === current()?.base64);
  let disposed = false;
  let imageSelect;
  onCleanup(() => { disposed = true; if (busy()) setBusy(false); });

  function select(afbeelding, pdfAppearance = null) {
    setError('');
    props.onChange({ afbeelding, pdfAppearance });
  }

  function failed(e) {
    setError(label('errors.imageUnreadable', { detail: e?.code && typeof e.code === 'string'
      ? t('pdfAppearance.requirements', 'Choose one unencrypted page with visible artwork and no annotations (max. 2 MiB).')
      : e?.message || String(e) }));
  }

  async function browse(savedItem) {
    if (busy() || props.disabled) return;
    setBusy(true);
    setError('');
    try {
      const path = savedItem || await openFileDialog(['pdf']);
      if (!path || disposed) return;
      const item = savedItem ? await previewPdfAppearance(savedItem) : await importPdfAppearance(Array.isArray(path) ? path[0] : path);
      if (disposed) return;
      // Unsupported resources (scans, embedded fonts) can still be printed
      // faithfully from the transparent preview. Tell the user before signing.
      const vector = await invoke('pdf_vector_appearance', { base64: item.base64 });
      if (!disposed) select(-1, { ...item, vector });
    } catch (e) {
      if (!disposed) {
        failed(e);
        if (savedItem) imageSelect.value = selection();
      }
    } finally {
      if (!disposed) setBusy(false);
    }
  }

  function toggleSaved() {
    const item = current();
    try {
      setError('');
      setSaved(savedIndex() < 0 ? savePdfAppearance(item) : deletePdfAppearance(item));
    } catch (e) {
      failed(e);
    }
  }

  const selection = () => current() ? (savedIndex() < 0 ? 'imported' : 'pdf-' + savedIndex())
    : String(props.value.afbeelding < props.images.length ? props.value.afbeelding : -1);

  // Solid updates the option list after a library edit. Select after insertion.
  createEffect(() => { imageSelect.value = selection(); });

  return <>
    <div class="crop-margins-row">
      <label class="crop-margins-label digital-sign-label" for="sign-image">{label('image')}</label>
      <select ref={imageSelect} id="sign-image" class="crop-margins-input-wide" disabled={busy() || props.disabled}
        onChange={(e) => {
          const key = e.currentTarget.value;
          if (key.startsWith('pdf-')) browse(saved()[Number(key.slice(4))]);
          else if (key !== 'imported') select(Number(key));
        }}>
        <option value="-1">{label('noImage')}</option>
        <For each={props.images}>
          {(_a, i) => <option value={String(i())}>{label('savedImage', { number: i() + 1 })}</option>}
        </For>
        <For each={saved()}>
          {(item, i) => <option value={'pdf-' + i()}>{item.name}</option>}
        </For>
        <Show when={current() && savedIndex() < 0}>
          <option value="imported">{current()?.name}</option>
        </Show>
      </select>
    </div>
    <Show when={current()} fallback={
      <Show when={props.images[props.value.afbeelding]}>
        <img class="digital-sign-voorbeeld" src={props.images[props.value.afbeelding]?.dataUrl} alt="" />
      </Show>
    }>
      <div class="sign-art-row">
        <img class="digital-sign-voorbeeld" src={current()?.preview} alt={current()?.name} />
        <button type="button" class="pref-btn pref-btn-secondary" disabled={busy() || props.disabled}
          onClick={toggleSaved}>{savedIndex() < 0 ? common('save') : common('delete')}</button>
      </div>
      <div class="protect-pdf-hint" role="status">
        {current()?.vector
          ? t('pdfAppearance.vector', 'Vector artwork replaces the visible text. Use only a dedicated signature PDF. Hidden content may be included.')
          : t('pdfAppearance.rendered', 'This PDF needs to be rendered as an image. The preview replaces the visible text.')}
      </div>
    </Show>
    <div class="sign-art-row" aria-busy={busy()}>
      <SignatureImageImport disabled={busy() || props.disabled} onImported={(images) => {
        props.onImages(images);
        select(images.length - 1);
      }} />
      <button type="button" class="pref-btn pref-btn-secondary" disabled={busy() || props.disabled}
        onClick={() => browse()}>{busy() ? common('loading') : 'PDF · ' + label('browse')}</button>
    </div>
    <Show when={error()}><div class="protect-pdf-fout" role="alert">{error()}</div></Show>
  </>;
}
