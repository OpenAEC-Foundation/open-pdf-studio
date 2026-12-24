import { For, Show, createMemo } from 'solid-js';
import { useTranslation, localizeNumber } from '../../../i18n/useTranslation.js';
import { state } from '../../../core/state.js';
import { hoofdstukVan, inhoudsopgave } from '../../../mobile/schuifbalk-rekenen.js';
import MobielIcoon from './MobielIcoon.jsx';

// De bladwijzers van het document als lijst over het hele scherm (#1499).
export default function MobieleInhoud(props) {
  const { t } = useTranslation('common');
  const doc = () => state.documents[state.activeDocumentIndex];
  const items = createMemo(() => inhoudsopgave(doc()?.bookmarks));
  const huidig = createMemo(() => hoofdstukVan(items(), doc()?.currentPage || 1)?.id);

  return (
    <div class="mobile-page">
      <div class="mobile-topbar">
        <button class="mobile-topbar-btn" onClick={props.onClose} aria-label={t('close')}>
          <MobielIcoon naam="terug" />
        </button>
        <span class="mobile-page-title">{t('leftPanel.bookmarks', { ns: 'properties' })}</span>
      </div>
      <div class="mobile-page-body">
        <Show when={items().length > 0} fallback={<p class="mobile-page-empty">{t('leftPanel.noBookmarks')}</p>}>
          <For each={items()}>
            {(it) => (
              <button
                class="mobile-outline-item"
                classList={{ active: it.id === huidig() }}
                style={{ 'padding-inline-start': `${16 + Math.min(it.niveau, 6) * 16}px` }}
                onClick={() => { props.onClose(); props.onBladwijzer(it.id); }}
              >
                <span class="mobile-outline-title">{it.titel}</span>
                <span class="mobile-outline-page">{localizeNumber(it.pagina)}</span>
              </button>
            )}
          </For>
        </Show>
      </div>
    </div>
  );
}
