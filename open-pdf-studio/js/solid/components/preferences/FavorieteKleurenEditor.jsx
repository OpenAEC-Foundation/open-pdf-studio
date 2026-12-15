import { createSignal, For, Show } from 'solid-js';
import { useTranslation } from '../../../i18n/useTranslation.js';
import {
  favorites, addFavorite, removeFavoriteAt, moveFavorite, renameFavorite, replaceFavoriteColor,
} from '../../stores/favorieteKleurenStore.js';
import { kleurUitInvoer, toonRgb, toonHsv, favorietTitel } from '../../../core/favoriete-kleuren.js';

// Voorkeuren > Favoriete kleuren (#1433): kleur invoeren als hex, RGB of HSV
// (de drie velden blijven gelijk), eventueel een naam geven, en de lijst
// ordenen of leegmaken. Wijzigingen gelden direct, ook voor de lijsten.
export default function FavorieteKleurenEditor() {
  const { t } = useTranslation('preferences');
  const [hex, setHex] = createSignal('');
  const [rgb, setRgb] = createSignal('');
  const [hsv, setHsv] = createSignal('');
  const [naam, setNaam] = createSignal('');
  const [laatste, setLaatste] = createSignal('hex');
  // De gekozen favoriet gaat op kleur, niet op plaats: de lijst kan ook vanuit
  // een kleurkeuzelijst veranderen.
  const [gekozenKleur, setGekozenKleur] = createSignal('');
  const gekozen = () => (gekozenKleur() ? favorites().findIndex((f) => f.color === gekozenKleur()) : -1);
  const [fout, setFout] = createSignal('');

  const velden = { hex: [hex, setHex], rgb: [rgb, setRgb], hsv: [hsv, setHsv] };
  const foutTekst = (soort) => t(`favoriteColors.error${soort[0].toUpperCase()}${soort.slice(1)}`);

  // Een veld getypt: de andere twee volgen zodra de invoer geldig is.
  function typ(soort, tekst) {
    velden[soort][1](tekst);
    setLaatste(soort);
    if (!tekst.trim()) { setFout(''); return; }
    const r = kleurUitInvoer(soort, tekst);
    if (!r.ok) { setFout(foutTekst(soort)); return; }
    setFout('');
    if (soort !== 'hex') setHex(r.hex);
    if (soort !== 'rgb') setRgb(toonRgb(r.hex));
    if (soort !== 'hsv') setHsv(toonHsv(r.hex));
  }

  function zetKleur(kleur) {
    setHex(kleur); setRgb(toonRgb(kleur)); setHsv(toonHsv(kleur)); setLaatste('hex'); setFout('');
  }

  // De ingevoerde kleur, of null met een melding.
  function invoer() {
    const soort = laatste();
    const r = kleurUitInvoer(soort, velden[soort][0]());
    if (!r.ok) { setFout(foutTekst(soort)); return null; }
    return r.hex;
  }

  function voegToe() {
    const kleur = invoer();
    if (!kleur) return;
    const r = addFavorite(kleur, naam());
    if (r === 'dubbel') setFout(t('favoriteColors.duplicate'));
    else if (r === 'vol') setFout(t('favoriteColors.full'));
    else { setFout(''); setNaam(''); setGekozenKleur(''); }
  }

  function werkBij() {
    const i = gekozen();
    const kleur = invoer();
    if (!kleur || i < 0) return;
    const r = replaceFavoriteColor(i, kleur);
    if (r === 'dubbel') setFout(t('favoriteColors.duplicate'));
    else { setFout(''); setGekozenKleur(kleur); }
  }

  function kies(i) {
    const f = favorites()[i];
    if (!f) return;
    setGekozenKleur(f.color);
    zetKleur(f.color);
    setNaam(f.name || '');
  }

  function verwijder(i) {
    removeFavoriteAt(i);
    setGekozenKleur('');
  }

  function verplaats(van, naar) {
    moveFavorite(van, naar);
  }

  const kleurVoorbeeld = () => {
    const soort = laatste();
    const r = kleurUitInvoer(soort, velden[soort][0]());
    return r.ok ? r.hex : 'transparent';
  };

  return (
    <fieldset class="pref-fieldset" id="pref-favorite-colors">
      <legend>{t('favoriteColors.title')}</legend>
      <div class="pref-row">
        <span class="pref-hint">{t('favoriteColors.hint')}</span>
      </div>
      <div class="fav-pref-list" id="pref-favorite-colors-list">
        <Show when={favorites().length} fallback={<div class="pref-hint">{t('favoriteColors.empty')}</div>}>
          <For each={favorites()}>
            {(fav, i) => (
              <div class="fav-pref-item" classList={{ selected: gekozen() === i() }}>
                <span class="fav-pref-swatch" style={{ 'background-color': fav.color }}
                  title={favorietTitel(fav)} onClick={() => kies(i())} />
                <input type="text" class="fav-pref-name" value={fav.name || ''} maxlength="60"
                  placeholder={t('favoriteColors.name')}
                  onChange={(e) => renameFavorite(i(), e.target.value)} />
                <span class="fav-pref-hex">{fav.color.toUpperCase()}</span>
                <button type="button" class="pref-btn pref-btn-secondary fav-pref-small" title={t('favoriteColors.moveUp')}
                  disabled={i() === 0} onClick={() => verplaats(i(), i() - 1)}>&#8593;</button>
                <button type="button" class="pref-btn pref-btn-secondary fav-pref-small" title={t('favoriteColors.moveDown')}
                  disabled={i() === favorites().length - 1} onClick={() => verplaats(i(), i() + 1)}>&#8595;</button>
                <button type="button" class="pref-btn pref-btn-secondary fav-pref-small fav-pref-delete" title={t('favoriteColors.delete')}
                  onClick={() => verwijder(i())}>&#215;</button>
              </div>
            )}
          </For>
        </Show>
      </div>
      <div class="fav-pref-form">
        <label>{t('favoriteColors.hex')}
          <input type="text" id="pref-fav-hex" placeholder="#RRGGBB" value={hex()} onInput={(e) => typ('hex', e.target.value)} />
        </label>
        <label>{t('favoriteColors.rgb')}
          <input type="text" id="pref-fav-rgb" placeholder="R, G, B" value={rgb()} onInput={(e) => typ('rgb', e.target.value)} />
        </label>
        <label>{t('favoriteColors.hsv')}
          <input type="text" id="pref-fav-hsv" placeholder="H, S, V" value={hsv()} onInput={(e) => typ('hsv', e.target.value)} />
        </label>
        <label>{t('favoriteColors.name')}
          <input type="text" id="pref-fav-name" maxlength="60" value={naam()} onInput={(e) => setNaam(e.target.value)} />
        </label>
        <span class="fav-pref-swatch fav-pref-preview" style={{ 'background-color': kleurVoorbeeld() }} />
      </div>
      <div class="pref-row fav-pref-actions">
        <span class="pref-inline-buttons">
          <button type="button" class="pref-btn pref-btn-secondary" id="pref-fav-add" onClick={voegToe}>{t('favoriteColors.add')}</button>
          <button type="button" class="pref-btn pref-btn-secondary" id="pref-fav-update" disabled={gekozen() < 0} onClick={werkBij}>{t('favoriteColors.update')}</button>
        </span>
      </div>
      <Show when={fout()}>
        <div class="pref-row"><span class="fav-pref-error" id="pref-fav-error" role="alert">{fout()}</span></div>
      </Show>
    </fieldset>
  );
}
