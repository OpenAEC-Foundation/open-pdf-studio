import { createSignal } from 'solid-js';
import { openDialog, closeDialog } from './dialogStore.js';

const [releases, setReleasesSig] = createSignal([]);
const [activeLang, setActiveLangSig] = createSignal('en');
const [loading, setLoadingSig] = createSignal(false);
const [error, setErrorSig] = createSignal(null);
// The list grows a page at a time (help/whats-new-trigger.js).
const [moreToLoad, setMoreToLoadSig] = createSignal(false);
const [loadingOlder, setLoadingOlderSig] = createSignal(false);
const [olderUnavailable, setOlderUnavailableSig] = createSignal(false);
// The version the user came from (for the "new" marker) and the running one.
const [sinceVersion, setSinceVersionSig] = createSignal('');
const [currentVersion, setCurrentVersionSig] = createSignal('');

export function getReleases() { return releases(); }
export function getActiveLang() { return activeLang(); }
export function isLoading() { return loading(); }
export function getError() { return error(); }
export function hasMoreToLoad() { return moreToLoad(); }
export function isLoadingOlder() { return loadingOlder(); }
export function isOlderUnavailable() { return olderUnavailable(); }
export function getSinceVersion() { return sinceVersion(); }
export function getCurrentVersion() { return currentVersion(); }

export function setReleases(list) { setReleasesSig(list || []); }
export function setActiveLang(lang) { setActiveLangSig(lang === 'nl' ? 'nl' : 'en'); }
export function setLoading(v) { setLoadingSig(!!v); }
export function setError(e) { setErrorSig(e || null); }
export function setMoreToLoad(v) { setMoreToLoadSig(!!v); }
export function setLoadingOlder(v) { setLoadingOlderSig(!!v); }
export function setOlderUnavailable(v) { setOlderUnavailableSig(!!v); }
export function setVersions({ since = '', current = '' } = {}) {
  setSinceVersionSig(since || '');
  setCurrentVersionSig(current || '');
}

/**
 * Open the dialog. If `data` contains releases / activeLang they override the
 * current store values. Triggered both automatically (after detecting a newer
 * version on startup) and manually (Help → "What's new").
 */
export function openWhatsNew(data = {}) {
  if (Array.isArray(data.releases)) {
    // A list that is handed over is the whole list: nothing older to load.
    setReleasesSig(data.releases);
    setMoreToLoadSig(false);
    setLoadingOlderSig(false);
    setOlderUnavailableSig(false);
  }
  if (data.activeLang) setActiveLangSig(data.activeLang === 'nl' ? 'nl' : 'en');
  if (typeof data.loading === 'boolean') setLoadingSig(data.loading);
  if (data.error !== undefined) setErrorSig(data.error);
  openDialog('whats-new', data);
}

export function closeWhatsNew() {
  closeDialog('whats-new');
}
