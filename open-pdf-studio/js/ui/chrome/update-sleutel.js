// An update signed with a key this version does not trust.
//
// The app trusts the updater key in tauri.conf.json and the extra keys in
// src-tauri/updater-trusted-keys.json. The backend check
// (src-tauri/src/updater_controle.rs) refuses an update signed with any other
// key before downloading it, with an error that starts with this marker. The
// only way forward for the user is then to install the latest version by
// hand, so this is told even after a silent check, once per version.

export const ONBEKENDE_SLEUTEL = 'update-unknown-signing-key';

const tekstVan = (fout) => String(fout?.message ?? fout ?? '');

/** Is this the error of an update signed with an unknown key? */
export function isOnbekendeSleutel(fout) {
  return tekstVan(fout).includes(ONBEKENDE_SLEUTEL);
}

/** The version the error names, or '' when it names none. */
export function versieUitFout(fout) {
  const m = /version (\d+(?:\.\d+)+[\w.+-]*) is signed/.exec(tekstVan(fout));
  return m ? m[1] : '';
}

/**
 * Should the user be told? Always when they asked for the check themselves;
 * after a silent check only once per announced version.
 */
export function meldOnbekendeSleutel({ silent, versie, alGemeld }) {
  if (!silent) return true;
  return !versie || versie !== alGemeld;
}
