// Which text of a release the "What's new" window shows.
//
// A release can be published without notes. The window then showed only the
// version and an empty area, which looks broken. An empty result here lets the
// window say that this version has no notes.
//
// Pure: no DOM, no app state.

const tekst = (s) => (typeof s === 'string' && s.trim() ? s : '');

/**
 * The notes in the asked language, the other language as fallback, and ''
 * when the release has no text at all.
 * @param {{nl?: string, en?: string}|null} sections
 * @param {'nl'|'en'} lang
 */
export function notesVoorTaal(sections, lang) {
  const s = sections || {};
  return lang === 'nl' ? tekst(s.nl) || tekst(s.en) : tekst(s.en) || tekst(s.nl);
}
