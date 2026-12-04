/**
 * Wires the What's New dialog into app startup and the Help menu.
 *
 *  - `checkForNewReleaseOnStartup()` is called once after preferences load.
 *    If the running app version is newer than `state.preferences.lastSeenReleaseVersion`
 *    we fetch GitHub releases (cached for 1h) and pop the dialog; the versions
 *    newer than the last-seen version are marked as new.
 *
 *  - `openWhatsNewManual()` is the Help-menu / About entry — always opens
 *    the dialog with everything we can fetch, regardless of last-seen.
 *
 *  - `loadOlderReleases()` adds the next page of earlier releases while the
 *    dialog is open (the user scrolls to the end, or asks for it).
 *
 * Network errors are swallowed so app startup never fails because of this.
 */

import { getAppVersion } from '../core/platform.js';
import { state } from '../core/state.js';
import { fetchReleasePage, compareVersions } from './release-notes.js';
import { shownReleases, mergeReleases, compareTags } from './release-notes-overzicht.js';
import { externeDienstenAan, meldAlleenBureaublad } from '../core/webfuncties.js';
import { magMelden } from '../core/beheerd.js';
import {
  openWhatsNew, getReleases, setReleases, setLoading, setError,
  hasMoreToLoad, setMoreToLoad, isLoadingOlder, setLoadingOlder, setOlderUnavailable, setVersions
} from '../solid/stores/whatsNewStore.js';
import i18next from 'i18next';

function pickLang() {
  const raw = (i18next.language || 'en').toLowerCase();
  return raw.startsWith('nl') ? 'nl' : 'en';
}

function isPrerelease(version) {
  return /[-+]/.test(String(version || ''));
}

// The list of the open window: how far it is loaded, and for whom.
let opened = 0;
let loadedPage = 0;
let showPrereleases = false;

function startList(currentVersion) {
  opened += 1;
  loadedPage = 0;
  showPrereleases = isPrerelease(currentVersion);
  setReleases([]);
  setMoreToLoad(false);
  setLoadingOlder(false);
  setOlderUnavailable(false);
  return opened;
}

/** The newest page, as the releases the window shows. Never throws. */
async function firstPage(currentVersion) {
  const page = await fetchReleasePage(1);
  const currentIsPrerelease = isPrerelease(currentVersion);
  return { ...page, releases: mergeReleases([], shownReleases(page.raw, { currentIsPrerelease })) };
}

function showFirstPage(page, { since, current }) {
  loadedPage = 1;
  setReleases(page.releases);
  setMoreToLoad(page.more);
  setVersions({ since, current });
}

/** The version the user came from, when the running one is newer. */
function previousVersion(currentVersion) {
  const lastSeen = state.preferences.lastSeenReleaseVersion || '';
  return lastSeen && currentVersion && compareTags(currentVersion, lastSeen) > 0 ? lastSeen : '';
}

export async function checkForNewReleaseOnStartup() {
  // Beheerde modus (OPENAEC_BEHEERD=1): geen venster bij het opstarten en
  // geen verzoek naar GitHub (core/beheerd.js). Via Help blijft het te openen.
  if (!(await magMelden('wat-is-nieuw'))) return;
  // De release-notes staan op GitHub; als gast geen verzoek naar een andere
  // host (#548).
  if (!externeDienstenAan()) return;
  let currentVersion;
  try {
    currentVersion = await getAppVersion();
  } catch {
    return;
  }
  if (!currentVersion) return;

  const lastSeen = state.preferences.lastSeenReleaseVersion || '';

  // First run after install: don't nag — silently mark current as seen.
  if (!lastSeen) {
    state.preferences.lastSeenReleaseVersion = currentVersion;
    try {
      const { savePreferences } = await import('../core/preferences.js');
      savePreferences();
    } catch { /* ignore */ }
    return;
  }

  if (compareVersions(currentVersion, lastSeen) <= 0) return;

  const page = await firstPage(currentVersion);
  // Only when there is something the user has not seen yet.
  if (!page.releases.some((r) => compareTags(r.tag, lastSeen) > 0)) return;

  startList(currentVersion);
  showFirstPage(page, { since: lastSeen, current: currentVersion });
  setError(null);
  setLoading(false);
  openWhatsNew({ activeLang: pickLang() });
}

export async function openWhatsNewManual() {
  let currentVersion = '';
  try { currentVersion = await getAppVersion(); } catch { /* ignore */ }
  const versions = { since: previousVersion(currentVersion), current: currentVersion };

  // Als gast geen verzoek naar GitHub (#548): alleen wat er nog in de cache
  // staat, en anders de ene melding.
  if (!externeDienstenAan()) {
    const page = await firstPage(currentVersion);
    if (page.releases.length === 0) {
      await meldAlleenBureaublad(i18next.t('appMenu:whatsNew.title'));
      return;
    }
    startList(currentVersion);
    showFirstPage(page, versions);
    openWhatsNew({ activeLang: pickLang(), loading: false, error: null });
    return;
  }

  const mine = startList(currentVersion);
  setLoading(true);
  setError(null);
  openWhatsNew({ activeLang: pickLang(), loading: true });

  const page = await firstPage(currentVersion);
  if (mine !== opened) return;
  showFirstPage(page, versions);
  setLoading(false);
  if (page.releases.length === 0) setError(page.offline ? 'offline' : 'empty');
}

/**
 * Add the next page of earlier releases to the open window. One request at
 * most per call; a page that cannot be had (no connection and not in the
 * cache) leaves the list as it is and says so.
 */
export async function loadOlderReleases() {
  if (!hasMoreToLoad() || isLoadingOlder()) return;
  const mine = opened;
  setLoadingOlder(true);
  const page = await fetchReleasePage(loadedPage + 1);
  if (mine !== opened) return;
  setLoadingOlder(false);
  if (page.offline && page.raw.length === 0) {
    setOlderUnavailable(true);
    return;
  }
  loadedPage += 1;
  setOlderUnavailable(false);
  setReleases(mergeReleases(getReleases(), shownReleases(page.raw, { currentIsPrerelease: showPrereleases })));
  setMoreToLoad(page.more);
}
