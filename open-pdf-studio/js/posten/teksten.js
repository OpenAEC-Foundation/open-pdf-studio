// The texts of the item list, in their own namespace that loads with the
// feature, not at start-up. Other languages fall back to English.

import i18next from '../i18n/config.js';

const modules = import.meta.glob('../i18n/locales/*/posten.json');
const loading = new Map();

function load(lng) {
  if (!loading.has(lng)) {
    const importer = modules[`../i18n/locales/${lng}/posten.json`];
    loading.set(lng, importer
      ? importer().then((m) => i18next.addResourceBundle(lng, 'posten', m.default || m, true, true))
      : Promise.resolve());
  }
  return loading.get(lng);
}

let listening = false;

/** Load English and the current language; follows later language changes. */
export async function laadPostenTeksten() {
  const current = i18next.language || 'en';
  await Promise.all([load('en'), load(current.split('-')[0])]);
  if (listening) return;
  listening = true;
  i18next.on('languageChanged', async (lng) => {
    const code = String(lng).split('-')[0];
    if (loading.has(code)) return;
    await load(code);
    // Views rendered before the texts arrived follow this.
    i18next.emit('languageChanged', lng);
  });
}

export const tp = (key, options) => i18next.t(key, { ns: 'posten', ...options });
