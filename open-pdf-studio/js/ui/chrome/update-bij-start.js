// Checking for updates when the app starts (#1276): only with the preference
// `checkUpdatesOnStartup` (off by default), and never with a window of its
// own. The answer is a bar below the title bar; the update window opens only
// when the user asks for it there. Finding nothing, being offline or any other
// failure stays silent.
//
// The questions come in as functions, so the rules can be tested without the
// app shell.

/**
 * @param {object} v
 * @param {() => Promise<boolean>} v.mag          may this installation look? (managed mode)
 * @param {() => Promise<boolean>} v.vanBuiten    does something else install the updates? (Flatpak)
 * @param {() => Promise<boolean>} v.draagbaar    is this a portable copy?
 * @param {() => Promise<object|null>} v.controleer the update check itself
 * @param {(fout) => string|null} v.onbekendeSleutel the version of an update this
 *   version cannot verify ('' when it names none), or null for another error
 * @param {() => string|null} v.overgeslagen      the version the user skipped
 * @returns {Promise<{versie:string, soort:'eigen'|'draagbaar'|'download', update:object|null}|null>}
 */
export async function zoekUpdateBijStart({ mag, vanBuiten, draagbaar, controleer, onbekendeSleutel, overgeslagen }) {
  let melding = null;
  try {
    if (!(await mag()) || (await vanBuiten())) return null;
    const los = await draagbaar();
    const update = await controleer();
    if (update) melding = { versie: update.version, soort: los ? 'draagbaar' : 'eigen', update };
  } catch (fout) {
    const versie = onbekendeSleutel(fout);
    if (versie === null) return null;
    melding = { versie, soort: 'download', update: null };
  }
  if (!melding || (melding.versie && melding.versie === overgeslagen())) return null;
  return melding;
}
