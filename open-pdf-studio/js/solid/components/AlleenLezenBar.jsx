import { Show } from 'solid-js';
import { state } from '../../core/state.js';
import { savePreferences } from '../../core/preferences.js';
import { useTranslation } from '../../i18n/useTranslation.js';
import { alleenLezenBalkTekst, toonAlleenLezenMelding, ALLEEN_LEZEN_VOORKEUR } from '../../pdf/bestand-openen.js';

/**
 * Infobalk voor een bestand dat alleen-lezen is geopend (#1005, #1346): het
 * bestand heeft het kenmerk alleen-lezen, staat open in een ander programma of
 * kon niet worden vastgezet. Een balk boven het document in plaats van een
 * venster dat bij elk bestand weggeklikt moest worden. Het kruisje verbergt
 * hem voor dit tabblad; "Niet meer tonen" zet de voorkeur uit (#1317, ook bij
 * Voorkeuren > Gedrag). Na Opslaan als is het bestand niet meer alleen-lezen
 * en verdwijnt de balk vanzelf.
 */
export default function AlleenLezenBar() {
  const { t } = useTranslation('common');
  const doc = () => state.documents[state.activeDocumentIndex];
  const zichtbaar = () => {
    const d = doc();
    if (!d || !d.bestandAlleenLezen || d._alleenLezenBalkVerborgen) return false;
    return toonAlleenLezenMelding(state.preferences);
  };
  const tekst = () => {
    const d = doc();
    return d?.bestandAlleenLezen ? alleenLezenBalkTekst(d.bestandAlleenLezen.reden, d.fileName, t) : '';
  };
  const nietMeerTonen = () => {
    state.preferences[ALLEEN_LEZEN_VOORKEUR] = false;
    savePreferences();
  };

  return (
    <Show when={zichtbaar()}>
      <div class="pdfa-bar alleen-lezen-bar" role="status">
        <svg width="16" height="16" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg">
          <path d="M5 7V5a3 3 0 0 1 6 0v2h1v7H4V7h1zm1 0h4V5a2 2 0 0 0-4 0v2z" fill="currentColor"/>
        </svg>
        <span>{tekst()}</span>
        <button class="pdfa-bar-action" onClick={nietMeerTonen}>{t('dontShowAgain')}</button>
        <button
          class="pdfa-bar-close"
          title={t('close')}
          onClick={() => { const d = doc(); if (d) d._alleenLezenBalkVerborgen = true; }}
        >&times;</button>
      </div>
    </Show>
  );
}
