// The OpenAEC account as the screen shows it: the standard of every OpenAEC
// tool. The Rust side (src-tauri/src/account.rs) signs in through the system
// browser and keeps the tokens in the credential store of the operating
// system, shared by all OpenAEC tools. The frontend only gets what it shows:
// name, e-mail address and environments.
//
// Pure: no DOM, no app state.

/** The cloud every OpenAEC tool signs in at. */
export const DEFAULT_CLOUD = 'https://cloud.open-aec.eu';

/** Nobody signed in. */
export const UITGELOGD = Object.freeze({ signedIn: false, name: null, email: null, environments: [], cloud: DEFAULT_CLOUD });

/** What the Rust side reported, made safe to show. */
export function accountVan(antwoord) {
  if (!antwoord || antwoord.signedIn !== true) {
    return { ...UITGELOGD, cloud: (antwoord && typeof antwoord.cloud === 'string' && antwoord.cloud) || DEFAULT_CLOUD };
  }
  return {
    signedIn: true,
    name: typeof antwoord.name === 'string' && antwoord.name.trim() ? antwoord.name.trim() : null,
    email: typeof antwoord.email === 'string' && antwoord.email.trim() ? antwoord.email.trim() : null,
    environments: Array.isArray(antwoord.environments)
      ? antwoord.environments.filter((e) => e && typeof e.host === 'string' && e.host)
        .map((e) => ({ host: e.host, soort: typeof e.soort === 'string' && e.soort ? e.soort : null }))
      : [],
    cloud: typeof antwoord.cloud === 'string' && antwoord.cloud ? antwoord.cloud : DEFAULT_CLOUD,
  };
}

/** Initials for the avatar: "Maarten de Vries" gives "MV"; without a name the first letter of the address. */
export function initialen(account) {
  const woorden = String(account?.name || '').trim().split(/\s+/).filter(Boolean);
  if (woorden.length >= 2) return (woorden[0][0] + woorden[woorden.length - 1][0]).toUpperCase();
  if (woorden.length === 1) return woorden[0].slice(0, 2).toUpperCase();
  return String(account?.email || '?')[0].toUpperCase();
}

/** The name on the title bar button: the first name, or the address. */
export function korteNaam(account) {
  return String(account?.name || account?.email || '').trim().split(/\s+/)[0] || '';
}

/** The public address of an environment: a host such as `3bm` becomes a subdomain of the cloud. */
export function omgevingUrl(account, host) {
  if (String(host).includes('.')) return `https://${host}`;
  try {
    const cloud = new URL(account?.cloud || DEFAULT_CLOUD);
    return `${cloud.protocol}//${host}.${cloud.host}`;
  } catch {
    return `https://${host}.cloud.open-aec.eu`;
  }
}

/** Where a new account is made: the sign-up page of the cloud, in the browser. */
export function aanmeldUrl(account) {
  return `${String(account?.cloud || DEFAULT_CLOUD).replace(/\/+$/, '')}/aanmelden`;
}

/** Error code of the Rust side to the key of its sentence. */
export function foutSleutel(fout) {
  const f = String(fout || '');
  if (f === 'cancelled') return 'errorCancelled';
  if (f === 'timeout') return 'errorTimeout';
  if (f === 'port_in_use') return 'errorPort';
  if (f === 'access_denied') return 'errorDenied';
  if (f.startsWith('offline')) return 'errorOffline';
  if (f.startsWith('credential store')) return 'errorStore';
  return 'errorGeneric';
}

/**
 * Does this build show the account button? Only the desktop app signs in: not
 * the browser version, not the mobile app, and not inside a host (the
 * SuperCloud workplace is signed in itself).
 */
export function toontAccount({ inTauri, mobiel, gehost }) {
  return !!inTauri && !mobiel && !gehost;
}

/**
 * Storage in the SuperCloud (Save in the SuperCloud in the File menu). Off for now: the first step is that people
 * make an account. The item is there, greyed out with "Coming soon", and does nothing.
 */
export const SUPERCLOUD_OPSLAG_AAN = false;
