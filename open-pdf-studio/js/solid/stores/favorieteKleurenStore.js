// De favoriete kleuren (#1433), gedeeld door alle kleurkeuzelijsten. Ze staan
// in de voorkeur `favoriteColors` ({ color, name? }[]) en worden bij elke
// wijziging direct bewaard; een beschadigde opgeslagen waarde wordt bij het
// lezen opgeschoond (favoriete-kleuren.js) en breekt dus nooit een lijst.
// Een wijziging raakt geen annotatie: de kleur wordt bij het kiezen gekopieerd.
import { createSignal } from 'solid-js';
import { state } from '../../core/state.js';
import { savePreferences } from '../../core/preferences.js';
import {
  schoonLijst, voegToe, verwijderOp, verplaats, hernoemOp, vervangKleurOp,
} from '../../core/favoriete-kleuren.js';

const lees = () => schoonLijst(state.preferences?.favoriteColors);

const [lijst, zetLijst] = createSignal(lees());

/** De favorieten (reactief). */
export const favorites = lijst;

/** Opnieuw uit de voorkeuren lezen (na laden, profiel of herstel). */
export function herlaadFavorieten() {
  zetLijst(lees());
}

function bewaar(nieuw) {
  if (!state.preferences) return;
  state.preferences.favoriteColors = nieuw;
  zetLijst(nieuw);
  savePreferences();
}

// De lijst waarop een wijziging rust: altijd vers uit de voorkeuren.
const huidig = () => lees();

/** Kleur toevoegen; geeft 'toegevoegd', 'dubbel', 'ongeldig' of 'vol'. */
export function addFavorite(kleur, naam = '') {
  const r = voegToe(huidig(), kleur, naam);
  if (r.resultaat === 'toegevoegd') bewaar(r.lijst);
  return r.resultaat;
}

export function removeFavoriteAt(index) {
  const oud = huidig();
  const nieuw = verwijderOp(oud, index);
  if (nieuw !== oud) bewaar(nieuw);
}

export function moveFavorite(van, naar) {
  const oud = huidig();
  const nieuw = verplaats(oud, van, naar);
  if (nieuw !== oud) bewaar(nieuw);
}

export function renameFavorite(index, naam) {
  const oud = huidig();
  const nieuw = hernoemOp(oud, index, naam);
  if (nieuw !== oud && JSON.stringify(nieuw) !== JSON.stringify(oud)) bewaar(nieuw);
}

/** De kleur van een favoriet vervangen; geeft 'vervangen', 'dubbel' of 'ongeldig'. */
export function replaceFavoriteColor(index, kleur) {
  const r = vervangKleurOp(huidig(), index, kleur);
  if (r.resultaat === 'vervangen') bewaar(r.lijst);
  return r.resultaat;
}
