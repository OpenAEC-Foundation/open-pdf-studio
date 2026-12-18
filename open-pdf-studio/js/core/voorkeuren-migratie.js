// The migrations that stored preferences get when they are read: renamed
// values and old defaults that were replaced. They run on the preferences
// file at start-up (core/preferences.js) and on the preferences of an
// imported profile (profile/profile-model.js), so a value means the same
// wherever it comes from.
//
// Pure: no app state. Changes and returns `geladen`.

import { migreerStelselStandaard, toolDefaultsForSystem } from '../annotations/eenhedenstelsel.js';
import { migreerStandaardWeergave } from './standaard-weergave.js';

/**
 * The one-time migration flags. A set flag says "the values next to it were
 * migrated"; stored preferences always have them set after the first load.
 */
export const MIGRATIE_VLAGGEN = Object.freeze(['unitsDefaultMetric', 'viewModeDefaultSingle', 'highlightOpacityLive']);

/** @param {Record<string, unknown>} geladen  the stored preferences */
export function migreerGeladenVoorkeuren(geladen) {
  if (!geladen || typeof geladen !== 'object') return geladen;
  // Migrate renamed themes
  if (geladen.theme === 'deep-forge') geladen.theme = 'warm-ember';
  // Standards migration: dimension ticks are open circles, not closed
  // arrows — rewrite stale saved defaults once.
  if (geladen.measureDistStartHead === 'closed') geladen.measureDistStartHead = 'openCircle';
  if (geladen.measureDistEndHead === 'closed') geladen.measureDistEndHead = 'openCircle';
  // Angle snap: old default 30° → 45° (Shift snapt dan ook diagonaal).
  // Only the stale default is rewritten; a custom value stays.
  if (geladen.angleSnapDegrees === 30) geladen.angleSnapDegrees = 45;
  // Tekstvak: oude default was géén vulling (crèmekleur ongebruikt) —
  // nieuwe default is wit. Alleen de onaangeroerde oude default-combinatie
  // wordt herschreven; wie zelf een kleur of vulling koos, behoudt die.
  if (geladen.textboxFillNone === true && geladen.textboxFillColor === '#FFFBEB') {
    geladen.textboxFillNone = false;
    geladen.textboxFillColor = '#FFFFFF';
  }
  // Tekstvak: oude standaard-tekstgrootte 14 → 8 (alleen de onaangeroerde
  // oude default; een zelfgekozen grootte blijft staan).
  if (geladen.textboxFontSize === 14) geladen.textboxFontSize = 8;
  // Enkele pagina is de standaard-weergavemodus (doorlopend was dat kort,
  // in 2026.47.1, toen de voorkeur nog nergens instelbaar was). Een
  // opgeslagen waarde van voor de instelling (#1289) gaat eenmalig terug
  // naar enkele pagina; wat de gebruiker daarna in Voorkeuren kiest
  // blijft staan.
  migreerStandaardWeergave(geladen);
  // Dekking van de vlakmarkering: de voorkeur werd niet gelezen en stond op 50
  // terwijl een markering altijd 30 was. Nu hij werkt, wordt de oude
  // onaangeroerde 50 eenmalig 30, zodat bestaande markeringen er hetzelfde
  // uitzien; een daarna gekozen waarde blijft staan.
  if (geladen.highlightOpacityLive !== true) {
    if (geladen.highlightOpacity === 50) geladen.highlightOpacity = 30;
    geladen.highlightOpacityLive = true;
  }
  // Eenheden: de oude standaard 'both' wordt eenmalig 'metric'.
  migreerStelselStandaard(geladen);
  Object.assign(geladen, toolDefaultsForSystem(geladen.scaleUnitSystem, geladen, { legacyOnly: true }));
  return geladen;
}
