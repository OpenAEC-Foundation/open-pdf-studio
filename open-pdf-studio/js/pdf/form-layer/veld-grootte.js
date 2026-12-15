// Grootte en regelafbreking van een tekstveld op het scherm (#1442).
//
// PDF.js zet bij een veld met automatische lettergrootte (/DA met grootte 0)
// de standaardgrootte van 9 punten, ook in een hoog veld, en een invoervak met
// meerdere regels breekt een tekst die in het lettertype van het scherm breder
// uitvalt dan in het bestand onderaan af. Een veld dat één regel hoog is, hoort
// op één regel te blijven.

// Dezelfde regelfactor en randen als PDF.js (annotation_layer.js, _setTextStyle).
const REGELFACTOR = 1.35;
const RAND = 2;
const MIN_GROOTTE = 4;

const rond = (x) => Math.round(10 * x) / 10;

/** Past een veld met deze hoogte (punten) maar één regel? Zoals PDF.js het telt. */
export function isEenRegelHoog(hoogte, lettergrootte = 9) {
  const h = Math.abs(hoogte - RAND);
  return (Math.round(h / (REGELFACTOR * (lettergrootte || 9))) || 1) <= 1;
}

/**
 * De lettergrootte (punten) voor een veld met automatische grootte op één
 * regel: de grootte die in de hoogte past, kleiner als de tekst anders niet in
 * de breedte past.
 * @param {{ hoogte: number, breedte: number, tekstBreedte?: number }} p
 *   `tekstBreedte`: breedte van de huidige tekst bij lettergrootte 1 (0 of weglaten bij een lege tekst)
 */
export function autoGrootteEenRegel({ hoogte, breedte, tekstBreedte = 0 }) {
  const naarHoogte = Math.abs(hoogte - RAND) / REGELFACTOR;
  const beschikbaar = Math.abs(breedte) - 2 * RAND;
  const naarBreedte = tekstBreedte > 0 && beschikbaar > 0 ? beschikbaar / tekstBreedte : Infinity;
  const grootte = Math.min(naarHoogte, naarBreedte);
  return Math.max(MIN_GROOTTE, rond(Number.isFinite(grootte) ? grootte : naarHoogte));
}
