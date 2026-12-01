// The OpenAEC account in the interface: what the title bar button, the status
// bar and the account window show. The sign-in itself is on the Rust side
// (src-tauri/src/account.rs); see js/account/account-model.js.
import { createSignal } from 'solid-js';
import i18next from 'i18next';
import { invoke, isTauri, isMobile } from '../../core/platform.js';
import { isGehost } from '../../core/gehost.js';
import { openDialog, closeDialog } from './dialogStore.js';
import { UITGELOGD, accountVan, toontAccount } from '../../account/account-model.js';

const [account, setAccount] = createSignal({ ...UITGELOGD });
// 'idle' | 'waiting' (the browser is open) | 'busy' (signing out)
const [fase, setFase] = createSignal('idle');
const [fout, setFout] = createSignal(null);

export { account, fase, fout };

/** Does this build have the account button? */
export function heeftAccount() {
  return toontAccount({ inTauri: isTauri(), mobiel: isMobile(), gehost: isGehost() });
}

/** Read the sign-in state again: another OpenAEC tool may have signed in or out. */
export async function ververs() {
  if (!heeftAccount() || fase() !== 'idle') return;
  try {
    setAccount(accountVan(await invoke('account_status')));
  } catch {
    setAccount({ ...UITGELOGD });
  }
}

export async function logIn() {
  if (!heeftAccount() || fase() !== 'idle') return;
  setFase('waiting');
  setFout(null);
  try {
    setAccount(accountVan(await invoke('account_sign_in', { language: i18next.language })));
  } catch (e) {
    setFout(String(e?.message ?? e));
  } finally {
    setFase('idle');
  }
}

export async function annuleer() {
  try { await invoke('account_cancel'); } catch { /* nothing to cancel */ }
}

export async function logUit() {
  if (fase() !== 'idle') return;
  setFase('busy');
  setFout(null);
  try {
    setAccount(accountVan(await invoke('account_sign_out')));
  } catch (e) {
    setFout(String(e?.message ?? e));
  } finally {
    setFase('idle');
  }
}

export function openAccountVenster() {
  setFout(null);
  openDialog('account');
  ververs();
}

export function sluitAccountVenster() {
  if (fase() === 'waiting') annuleer();
  closeDialog('account');
}

let gestart = false;
/** Once at start: read the state, and again whenever the window gets focus. */
export function startAccount() {
  if (gestart || !heeftAccount()) return;
  gestart = true;
  ververs();
  window.addEventListener('focus', ververs);
}
