/**
 * Auto-Update Module
 * Uses Tauri Plugin Updater to check for and install updates.
 */

import { invoke, isTauri } from '../../core/platform.js';
import { Update } from '@tauri-apps/plugin-updater';
import { openDialog } from '../../bridge.js';
import { leesOpslag, schrijfOpslag } from '../../core/opslag.js';
import { magMelden } from '../../core/beheerd.js';
import { isDraagbaar, RELEASES_URL, zipNaam } from '../../core/draagbaar.js';
import { updateRoute } from './update-route.js';
import { zoekUpdateBijStart } from './update-bij-start.js';
import { setUpdateNotice } from '../../solid/stores/updateBarStore.js';
import { isOnbekendeSleutel, versieUitFout, meldOnbekendeSleutel } from './update-sleutel.js';

let checking = false;

/**
 * Check for updates with the Tauri updater plugin. Managed mode and a portable
 * copy only show a message (see updateRoute in update-route.js).
 * @param {boolean} silent - If true, don't show "no update" or error messages
 */
export async function checkForUpdates(silent = true) {
  if (!isTauri() || checking) return;
  // Beheerde modus (OPENAEC_BEHEERD=1): de omgeving regelt de versie. Geen
  // controle en geen updatevenster; wie zelf zoekt, krijgt dat te horen.
  if (!(await magMelden('update-controle'))) {
    if (!silent) await showUpdatesManagedMessage();
    return;
  }
  checking = true;

  try {
    // A Flatpak gets its updates from Flathub; the backend does not register
    // the updater plugin there.
    if (await updatesManagedExternally()) {
      if (!silent) showManagedExternallyMessage();
      return;
    }

    const draagbaar = await isDraagbaar();
    const route = updateRoute({ draagbaar });
    const update = await controleerVertrouwd();

    if (update && route === 'draagbaar') {
      // Draagbaar (#881): de updater zou een installer starten. Alleen melden
      // dat er een nieuwe zip is en desgewenst de releasepagina openen.
      const skipVersion = leesOpslag('openpdfstudio-skip-version');
      if (silent && skipVersion === update.version) return;
      await showPortableUpdateMessage(update.version);
    } else if (update) {
      const skipVersion = leesOpslag('openpdfstudio-skip-version');
      if (silent && skipVersion === update.version) {
        return;
      }
      openDialog('update', { update });
    } else {
      if (!silent) showNoUpdateMessage();
    }
  } catch (e) {
    console.warn('Update check failed:', e);
    if (isOnbekendeSleutel(e)) await showUnknownKeyMessage(e, silent);
    else if (!silent) showUpdateError(e);
  } finally {
    checking = false;
  }
}

/**
 * The check at startup (#1276, preference, off by default). It shows a bar when
 * there is a newer version and nothing in any other case.
 */
export async function checkForUpdatesAtStartup() {
  if (!isTauri() || checking) return;
  checking = true;
  try {
    setUpdateNotice(await zoekUpdateBijStart({
      mag: () => magMelden('update-controle'),
      vanBuiten: updatesManagedExternally,
      draagbaar: isDraagbaar,
      controleer: controleerVertrouwd,
      onbekendeSleutel: (e) => (isOnbekendeSleutel(e) ? versieUitFout(e) : null),
      overgeslagen: () => leesOpslag('openpdfstudio-skip-version'),
    }));
  } finally {
    checking = false;
  }
}

/** The user opens the update from the bar: the same follow-up as Help > Updates. */
export async function openUpdateNotice(notice) {
  setUpdateNotice(null);
  if (notice.soort === 'eigen') openDialog('update', { update: notice.update });
  else if (notice.soort === 'draagbaar') await showPortableUpdateMessage(notice.versie);
  else {
    const { openExtern } = await import('../../core/extern-openen.js');
    await openExtern(RELEASES_URL);
  }
}

/** Not this version again, neither in the bar nor after a silent check. */
export function skipUpdateNotice(notice) {
  setUpdateNotice(null);
  if (notice.versie) schrijfOpslag('openpdfstudio-skip-version', notice.versie);
}

/**
 * The update check that accepts either of the trusted updater keys (see
 * src-tauri/src/updater_controle.rs). The backend returns the update bound to
 * the key that signed it; the plugin's own Update object then downloads,
 * verifies and installs it as before.
 */
async function controleerVertrouwd() {
  const gegevens = await invoke('check_update_trusted');
  return gegevens ? new Update(gegevens) : null;
}

/**
 * The newest version is signed with a key this version does not know, so it
 * cannot update itself. Say so, also after a silent check (once per version),
 * and offer the download page.
 */
async function showUnknownKeyMessage(error, silent) {
  const versie = versieUitFout(error);
  const sleutel = 'openpdfstudio-unknown-key-version';
  if (!meldOnbekendeSleutel({ silent, versie, alGemeld: leesOpslag(sleutel) })) return;
  if (versie) schrijfOpslag(sleutel, versie);
  const ask = window.__TAURI__?.dialog?.ask;
  if (!ask) return;
  const open = await ask(
    `A newer version${versie ? ` (${versie})` : ''} is available, but this version cannot install it by itself: `
    + 'the update is signed with a key this version does not know.\n\n'
    + 'Download the installer from the releases page to update. Open that page now?',
    { title: 'Update', kind: 'warning' }
  );
  if (open) {
    const { openExtern } = await import('../../core/extern-openen.js');
    await openExtern(RELEASES_URL);
  }
}

async function showUpdatesManagedMessage() {
  const i18next = (await import('i18next')).default;
  window.__TAURI__?.dialog?.message?.(
    i18next.t('ribbon:help.updatesManaged'),
    { title: i18next.t('ribbon:help.updatesLabel'), kind: 'info' });
}

async function showPortableUpdateMessage(version) {
  const ask = window.__TAURI__?.dialog?.ask;
  if (!ask) return;
  const i18next = (await import('i18next')).default;
  const open = await ask(
    i18next.t('common:portable.updateAvailable', { version, file: zipNaam(version) }),
    { title: i18next.t('common:portable.updateTitle'), kind: 'info' }
  );
  if (open) {
    const { openExtern } = await import('../../core/extern-openen.js');
    await openExtern(RELEASES_URL);
  }
}

async function updatesManagedExternally() {
  try {
    return (await invoke('updates_managed_externally')) === true;
  } catch {
    return false; // older backend without the command
  }
}

function showManagedExternallyMessage() {
  if (window.__TAURI__?.dialog?.message) {
    window.__TAURI__.dialog.message(
      'This copy of Open PDF Studio is installed as a Flatpak. Updates are installed through your software center or with "flatpak update".',
      { title: 'Software Update', kind: 'info' }
    );
  }
}

function showNoUpdateMessage() {
  if (window.__TAURI__?.dialog?.message) {
    window.__TAURI__.dialog.message(
      'You are running the latest version of Open PDF Studio.',
      { title: 'Software Update', kind: 'info' }
    );
  }
}

function showUpdateError(error) {
  if (window.__TAURI__?.dialog?.message) {
    window.__TAURI__.dialog.message(
      'Could not check for updates. Please try again later.\n\n' + (error.message || error),
      { title: 'Update Error', kind: 'error' }
    );
  }
}
