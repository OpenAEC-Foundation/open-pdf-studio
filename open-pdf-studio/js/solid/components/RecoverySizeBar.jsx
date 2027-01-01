import { Show } from 'solid-js';
import { state } from '../../core/state.js';
import { useTranslation } from '../../i18n/useTranslation.js';

export default function RecoverySizeBar() {
  const { t } = useTranslation('dialogs');
  const { t: menu } = useTranslation('appMenu');
  const doc = () => state.documents[state.activeDocumentIndex];

  return (
    <Show when={doc()?.modified && doc()?._recoverySizeLimit}>
      <div class="pdfa-bar recovery-size-bar" role="status">
        <span>{t('recovery.sizeLimit', { save: menu('file') + ' → ' + menu('save') })}</span>
      </div>
    </Show>
  );
}
