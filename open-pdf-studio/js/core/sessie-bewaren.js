// Bewaren van de sessie bij het afsluiten van de app (#1463).
//
// De sessie (de open bestanden) wordt tijdens het werken bewaard, een korte
// tijd na elke wijziging. Afsluiten sluit eerst alle tabbladen, een voor een:
// elk gesloten tabblad plant weer een bewaarronde, en na het laatste is de
// lijst leeg. Wie de sessie dan bewaarde (het sluitverzoek van het venster
// deed dat uitdrukkelijk, de geplande ronde deed het zodra de app nog niet
// weg was), schreef een lege lijst en de app begon bij de volgende start leeg,
// ook met "Vorige sessie herstellen" aan.
//
// De afspraak: bij het begin van het afsluiten gaat de sessie zoals ze nu is
// naar schijf, en daarna bewaart niets meer tot het afsluiten klaar is of
// wordt afgebroken (annuleren in de vraag over niet-opgeslagen wijzigingen).
// Puur: de aanroeper geeft aan hoe de sessie eruitziet en hoe ze wordt
// weggeschreven.

/**
 * @param {object} o
 * @param {() => object} o.maakSessie  de sessie zoals ze nu is
 * @param {(sessie: object) => Promise<void>|void} o.schrijf  schrijft haar weg
 */
export function maakSessieBewaarder({ maakSessie, schrijf }) {
  let bevroren = false;
  return {
    /** Bewaar de sessie, tenzij het afsluiten bezig is. @returns {Promise<boolean>} */
    async bewaar() {
      if (bevroren) return false;
      await schrijf(maakSessie());
      return true;
    },
    /**
     * Het afsluiten begint: leg de sessie nu vast en bewaar niets meer.
     * Een tweede aanroep (afsluiten dat al loopt) laat de eerste vastlegging staan.
     */
    async beginAfsluiten() {
      if (bevroren) return;
      const sessie = maakSessie();
      bevroren = true;
      await schrijf(sessie);
    },
    /** Het afsluiten is afgebroken: weer bewaren, met wat er nu open staat. */
    async annuleerAfsluiten() {
      if (!bevroren) return;
      bevroren = false;
      await this.bewaar();
    },
    get bevroren() { return bevroren; },
  };
}
