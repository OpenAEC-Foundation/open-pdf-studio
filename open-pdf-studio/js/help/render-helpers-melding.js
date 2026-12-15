// Melding als de bestanden die pagina's tekenen ontbreken naast de app (#1427).
// Een virusscanner kan `pdfium-worker` en de PDFium-bibliotheek uit de
// installatiemap in quarantaine zetten; elke pagina blijft dan leeg en de
// statusbalk zegt alleen "RENDER_FAILED". Deze melding zegt het zelf.
//
// Wat er gebeurt (src-tauri/src/lib.rs):
//  - alleen de worker weg: de app tekent in het eigen proces met PDFium. De
//    pagina's verschijnen, maar trager en zonder de afscherming van de worker.
//  - alleen de bibliotheek weg: ook de worker vindt haar niet, dus geen enkele
//    tekenroute werkt. Pagina's blijven leeg; tekst, annotaties en opslaan via
//    pdf.js en pdf-lib blijven werken.
//  - beide weg: idem.
//  - bestanden aanwezig maar de worker start niet: aparte stand "cannotStart".
//
// De beslissing is een pure functie; Rust levert alleen de feiten
// (render_helpers_status, src-tauri/src/render_helpers.rs). Hoogstens één
// melding per sessie. Geen merknaam van een scanner.

import { onRenderFailed } from '../pdf/render-diagnostics.js';

export const DIALOOG = 'render-helpers-notice';
export const UITLEG_URL = 'https://github.com/OpenAEC-Foundation/open-pdf-studio/issues/1418';
/** Minimale tijd tussen twee vragen aan Rust na een mislukte render. */
export const HERVRAAG_MS = 10000;

const isWorker = (naam) => /^pdfium-worker/i.test(String(naam));

/**
 * Wat moet de gebruiker zien? null = niets.
 * @param {{inTauri:boolean, gehost?:boolean, status:object|null|undefined}} o
 */
export function beslis({ inTauri, gehost = false, status }) {
  if (!inTauri || gehost || !status || typeof status !== 'object') return null;
  const ontbreekt = Array.isArray(status.missing) ? status.missing.map(String) : [];
  const map = String(status.folder || '');
  if (ontbreekt.length) {
    const werkerWeg = ontbreekt.some(isWorker);
    const bibliotheekWeg = ontbreekt.some((n) => !isWorker(n));
    return { soort: 'missing', ontbreekt, map, werkerWeg, bibliotheekWeg };
  }
  if (status.cannotStart === true) {
    return { soort: 'cannot-start', ontbreekt: [], map, werkerWeg: false, bibliotheekWeg: false };
  }
  return null;
}

/**
 * Eén controle-object per sessie. Alles wat buiten de pure beslissing valt
 * wordt ingespoten, zodat het zonder app te testen is.
 * @param {{inTauri:()=>boolean, gehost:()=>boolean, haalStatus:()=>Promise<object>,
 *   toon:(melding:object)=>void, nu?:()=>number}} deps
 */
export function maakControle({ inTauri, gehost, haalStatus, toon, nu = Date.now }) {
  let getoond = false;
  let bezig = false;
  let laatste = -Infinity;
  return {
    /** @param {'start'|'render-fout'} reden */
    async controleer(reden = 'start') {
      if (getoond || bezig) return false;
      if (!inTauri() || gehost()) return false;
      if (reden === 'render-fout' && nu() - laatste < HERVRAAG_MS) return false;
      bezig = true;
      laatste = nu();
      try {
        const melding = beslis({ inTauri: true, gehost: false, status: await haalStatus() });
        if (!melding) return false;
        getoond = true;
        toon(melding);
        return true;
      } catch {
        return false; // een oudere app zonder het commando, of Rust niet bereikbaar
      } finally {
        bezig = false;
      }
    },
    get getoond() { return getoond; },
  };
}

let sessie = null;
async function standaardControle() {
  if (sessie) return sessie;
  const [{ isTauri, invoke }, { isGehost }, { openDialog }] = await Promise.all([
    import('../core/platform.js'),
    import('../core/gehost.js'),
    import('../solid/stores/dialogStore.js'),
  ]);
  sessie = maakControle({
    inTauri: isTauri,
    gehost: isGehost,
    haalStatus: () => invoke('render_helpers_status'),
    toon: (melding) => openDialog(DIALOOG, melding),
  });
  return sessie;
}

/** Na het opstarten: één keer vragen, zonder het opstarten op te houden. */
export function startRenderHelpersControle() {
  standaardControle().then((c) => c.controleer('start')).catch(() => {});
}

/** Vraag opnieuw als een pagina niet getekend kon worden. */
export function koppelAanRenderFouten() {
  return onRenderFailed(() => {
    standaardControle().then((c) => c.controleer('render-fout')).catch(() => {});
  });
}
