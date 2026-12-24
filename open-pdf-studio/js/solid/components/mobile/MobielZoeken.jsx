import { onMount, onCleanup, Show } from 'solid-js';
import { useTranslation, localizeNumber } from '../../../i18n/useTranslation.js';
import { state } from '../../../core/state.js';
import {
  openFindBar, closeFindBar, handleSearchInput, onFindNext, onFindPrevious, applySourcePreferences,
} from '../../../search/find-bar.js';
import { notFound, searching } from '../../stores/findBarStore.js';
import MobielIcoon from './MobielIcoon.jsx';

// Zoeken in het document (#1499). De zoekmachine, de markering van treffers en
// de navigatie zijn die van de zoekbalk op het bureaublad; dit is alleen de
// balk die op een telefoon de bovenbalk vervangt.
export default function MobielZoeken(props) {
  const { t } = useTranslation('common');
  let veld;

  onMount(() => {
    applySourcePreferences();
    openFindBar();
    veld.focus();
    veld.select();
  });
  onCleanup(() => closeFindBar());

  // Volg totalMatches, niet results.length: de zoekmachine vult die lijst
  // buiten de store om, en een gevolgde lengte blijft dan op nul staan.
  const stand = () => {
    const s = state.search;
    if (!s.query) return '';
    if (s.totalMatches > 0) return localizeNumber(`${s.currentIndex + 1} / ${s.totalMatches}`);
    if (searching()) return '…';
    return notFound() ? t('mobileMore.noMatches') : '';
  };
  const geen = () => state.search.totalMatches === 0;

  function opToets(e) {
    if (e.key === 'Enter') {
      e.preventDefault();
      if (e.shiftKey) onFindPrevious(); else onFindNext();
      // Het toetsenbord bedekt anders de helft van de treffers.
      veld.blur();
    } else if (e.key === 'Escape') {
      e.preventDefault();
      props.onClose();
    }
    e.stopPropagation();
  }

  return (
    <div class="mobile-topbar mobile-search" role="search">
      <button class="mobile-topbar-btn" onClick={props.onClose} aria-label={t('close')}>
        <MobielIcoon naam="terug" />
      </button>
      <input
        ref={veld}
        class="mobile-search-input"
        type="text"
        inputmode="search"
        enterkeyhint="search"
        autocomplete="off"
        value={state.search.query || ''}
        placeholder={t('findPlaceholder', { ns: 'statusbar' })}
        aria-label={t('find')}
        onInput={(e) => handleSearchInput(e.currentTarget.value)}
        onKeyDown={opToets}
      />
      <Show when={stand()}>
        <span class="mobile-search-count" aria-live="polite">{stand()}</span>
      </Show>
      <button class="mobile-topbar-btn" disabled={geen()} onClick={() => onFindPrevious()} aria-label={t('previousShiftEnter', { ns: 'statusbar' })}>
        <MobielIcoon naam="omhoog" />
      </button>
      <button class="mobile-topbar-btn" disabled={geen()} onClick={() => onFindNext()} aria-label={t('nextEnter', { ns: 'statusbar' })}>
        <MobielIcoon naam="omlaag" />
      </button>
    </div>
  );
}
