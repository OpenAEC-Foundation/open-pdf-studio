// Leesstand en leesinstellingen per boek, in de eigen opslag van de app
// (core/opslag.js). Puur op de opslaghelper na: draait in Node met de
// geheugenopslag.

import { leesOpslagJson, schrijfOpslagJson } from '../core/opslag.js';

export const STAND_NAAM = 'epubStand';
export const INSTELLINGEN_NAAM = 'epubInstellingen';
const MAX_BOEKEN = 200;

export const TEKST_STAPPEN = [70, 80, 90, 100, 110, 125, 150, 175, 200];
export const BREEDTES = { smal: 520, normaal: 680, breed: 880 };
export const THEMAS = ['licht', 'sepia', 'donker'];
export const STANDAARD_INSTELLINGEN = Object.freeze({ tekst: 100, breedte: 'normaal', thema: 'licht' });

/** Maakt van willekeurige invoer geldige instellingen. */
export function normaliseerInstellingen(i) {
  const uit = { ...STANDAARD_INSTELLINGEN };
  if (i && typeof i === 'object') {
    const t = Number(i.tekst);
    if (TEKST_STAPPEN.includes(t)) uit.tekst = t;
    if (Object.prototype.hasOwnProperty.call(BREEDTES, i.breedte)) uit.breedte = i.breedte;
    if (THEMAS.includes(i.thema)) uit.thema = i.thema;
  }
  return uit;
}

/** De volgende stap in de tekstgrootte; richting +1 of -1. Blijft binnen het bereik. */
export function stapTekst(huidig, richting) {
  let i = TEKST_STAPPEN.indexOf(huidig);
  if (i < 0) i = TEKST_STAPPEN.indexOf(STANDAARD_INSTELLINGEN.tekst);
  i = Math.min(TEKST_STAPPEN.length - 1, Math.max(0, i + (richting > 0 ? 1 : -1)));
  return TEKST_STAPPEN[i];
}

const klem = (n, lo, hi) => Math.min(hi, Math.max(lo, n));

/** Een geldige stand: hoofdstuk >= 0 en fractie in [0, 1]. */
export function normaliseerStand(s, aantalHoofdstukken = Infinity) {
  const h = Number.isInteger(s?.hoofdstuk) ? s.hoofdstuk : 0;
  const f = Number.isFinite(s?.fractie) ? s.fractie : 0;
  return { hoofdstuk: klem(h, 0, Math.max(0, aantalHoofdstukken - 1)), fractie: klem(f, 0, 1) };
}

function leesAlles() {
  const v = leesOpslagJson(STAND_NAAM, {});
  return v && typeof v === 'object' && !Array.isArray(v) ? v : {};
}

/** Leest de bewaarde stand van een boek: { hoofdstuk, fractie, instellingen } of null. */
export function leesStand(sleutel) {
  if (!sleutel) return null;
  const e = leesAlles()[sleutel];
  if (!e || typeof e !== 'object') return null;
  return { ...normaliseerStand({ hoofdstuk: e.h, fractie: e.f }), instellingen: normaliseerInstellingen(e.i) };
}

/** Bewaart de stand van een boek en onthoudt de instellingen als nieuwe standaard. */
export function bewaarStand(sleutel, { hoofdstuk, fractie, instellingen }, nu = Date.now()) {
  if (!sleutel) return false;
  const alles = leesAlles();
  const inst = normaliseerInstellingen(instellingen);
  const stand = normaliseerStand({ hoofdstuk, fractie });
  alles[sleutel] = { h: stand.hoofdstuk, f: Math.round(stand.fractie * 10000) / 10000, i: inst, t: nu };
  const sleutels = Object.keys(alles);
  if (sleutels.length > MAX_BOEKEN) {
    sleutels.sort((a, b) => (alles[a].t || 0) - (alles[b].t || 0));
    for (const k of sleutels.slice(0, sleutels.length - MAX_BOEKEN)) delete alles[k];
  }
  try {
    schrijfOpslagJson(STAND_NAAM, alles);
    schrijfOpslagJson(INSTELLINGEN_NAAM, inst);
    return true;
  } catch {
    return false; // vol quotum: de lezer werkt gewoon door
  }
}

/** De instellingen die een boek zonder eigen stand krijgt: die van het laatst gelezen boek. */
export function standaardInstellingen() {
  return normaliseerInstellingen(leesOpslagJson(INSTELLINGEN_NAAM, null));
}
