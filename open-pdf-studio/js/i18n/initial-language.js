// Kies eerst een ondersteunde regio, daarna pas de basistaal (#1493).
export function supportedLanguage(candidate, supported) {
  if (typeof candidate !== 'string') return undefined;
  const code = candidate.trim().replaceAll('_', '-').toLowerCase();
  if (code === 'auto') return undefined;
  return supported.find(lng => lng.toLowerCase() === code)
    || supported.find(lng => lng.toLowerCase() === code.split('-')[0]);
}

// Resolve once so startup loads the same locale that i18next will activate.
export function initialLanguage(stored, browser, supported) {
  const candidates = [stored, ...(browser?.languages || []), browser?.userLanguage, browser?.language];
  for (const candidate of candidates) {
    const language = supportedLanguage(candidate, supported);
    if (language) return language;
  }
  return 'en';
}
