import { createSignal, For, Show } from 'solid-js';
import { useTranslation } from '../../i18n/useTranslation.js';
import { favorites, addFavorite, removeFavoriteAt } from '../stores/favorieteKleurenStore.js';
import { parseHex, favorietTitel } from '../../core/favoriete-kleuren.js';

// Het Favorieten-gebied onder het standaardpalet van elke kleurkeuzelijst
// (eigenschappenpaneel, lint en Voorkeuren; #1433). Eén component, dezelfde
// lijst overal.
//   current  () => de kleur van het geselecteerde object (of de zojuist met
//            "Meer kleuren" gekozen kleur); iets anders dan een kleur zet de
//            knop uit
//   onPick   (hex) => de kleur toepassen (de ouder sluit de lijst)
export default function FavorieteKleuren(props) {
  const { t } = useTranslation('common');
  const [melding, setMelding] = createSignal('');

  const huidigeHex = () => parseHex(props.current?.());

  function voegHuidigeToe(e) {
    e.stopPropagation();
    const hex = huidigeHex();
    if (!hex) return;
    const r = addFavorite(hex);
    setMelding(r === 'dubbel' ? t('favorites.duplicate') : r === 'vol' ? t('favorites.full') : '');
  }

  return (
    <div class="favorite-colors">
      <div class="favorite-colors-title">{t('favorites.title')}</div>
      <Show when={favorites().length}>
        <div class="favorite-colors-swatches">
          <For each={favorites()}>
            {(fav, i) => (
              <div
                class="color-swatch favorite-swatch"
                style={{ 'background-color': fav.color }}
                title={`${favorietTitel(fav)} - ${t('favorites.deleteHint')}`}
                onClick={(e) => { e.stopPropagation(); props.onPick?.(fav.color); }}
                onContextMenu={(e) => { e.preventDefault(); e.stopPropagation(); removeFavoriteAt(i()); setMelding(''); }}
              />
            )}
          </For>
        </div>
      </Show>
      <button type="button" class="favorite-colors-add" tabIndex={-1}
        disabled={!huidigeHex()}
        onClick={voegHuidigeToe}>
        {t('favorites.addCurrent')}
      </button>
      <Show when={melding()}>
        <div class="favorite-colors-message" role="status">{melding()}</div>
      </Show>
    </div>
  );
}
