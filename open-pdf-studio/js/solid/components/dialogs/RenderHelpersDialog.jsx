import { Show, For } from 'solid-js';
import Dialog from '../Dialog.jsx';
import { closeDialog } from '../../stores/dialogStore.js';
import { useTranslation } from '../../../i18n/useTranslation.js';
import { DIALOOG, UITLEG_URL } from '../../../help/render-helpers-melding.js';

// Melding dat de bestanden die pagina's tekenen ontbreken (#1427). Een los,
// verplaatsbaar venster dat niet sluit bij een klik ernaast; blijft staan tot
// de gebruiker het sluit. De tekst noemt geen merk virusscanner.
export default function RenderHelpersDialog(props) {
  const { t } = useTranslation('dialogs');
  const data = () => props.data || {};
  const ontbreekt = () => data().soort === 'missing';
  const close = () => closeDialog(DIALOOG);
  const uitleg = async () => {
    const { openExtern } = await import('../../../core/extern-openen.js');
    openExtern(UITLEG_URL);
  };

  const footer = (
    <div class="message-dialog-footer">
      <button id="render-helpers-explain" class="pref-btn pref-btn-primary" onClick={uitleg}>{t('renderHelpers.explain')}</button>
      <button id="render-helpers-close" class="pref-btn pref-btn-secondary" onClick={close}>{t('renderHelpers.close')}</button>
    </div>
  );

  return (
    <Dialog
      title={ontbreekt() ? t('renderHelpers.title') : t('renderHelpers.titleCannotStart')}
      dialogClass="message-dialog render-helpers-dialog"
      onClose={close}
      footer={footer}
    >
      <div class="message-dialog-body render-helpers-body">
        <Show when={ontbreekt()} fallback={<p id="render-helpers-intro">{t('renderHelpers.introCannotStart')}</p>}>
          <p id="render-helpers-intro">{t('renderHelpers.introMissing')}</p>
          <ul id="render-helpers-files">
            <For each={data().ontbreekt || []}>{(naam) => <li>{naam}</li>}</For>
          </ul>
          <Show when={data().bibliotheekWeg}>
            <p id="render-helpers-effect">{t('renderHelpers.effectBlank')}</p>
          </Show>
          <Show when={!data().bibliotheekWeg && data().werkerWeg}>
            <p id="render-helpers-effect">{t('renderHelpers.effectSlow')}</p>
          </Show>
        </Show>
        <p id="render-helpers-cause">{t('renderHelpers.cause')}</p>
        <p id="render-helpers-fix">{t('renderHelpers.fix')}</p>
        <Show when={data().map}>
          <p>{t('renderHelpers.folder')}: <span id="render-helpers-folder" class="render-helpers-path">{data().map}</span></p>
        </Show>
      </div>
    </Dialog>
  );
}
