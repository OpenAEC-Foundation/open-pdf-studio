// Er is in het venster één selectie: die van de paginatekst óf de cursor in een
// invoerveld. removeAllRanges() haalt dus ook de cursor weg uit het veld waarin
// de gebruiker typt (#1579): het veld houdt zijn focus, maar de cursor is weg
// en verder typen kan niets meer doen. Wie paginatekst deselecteert, vraagt
// daarom eerst hier of de selectie wel van de pagina is.

const TEKSTSOORTEN = new Set(['text', 'search', 'url', 'tel', 'email', 'password', 'number']);

function isTekstinvoer(el) {
  if (!el || el.disabled) return false;
  if (el.tagName === 'TEXTAREA') return true;
  if (el.tagName === 'INPUT') return TEKSTSOORTEN.has(String(el.type || 'text').toLowerCase());
  return !!el.isContentEditable;
}

/**
 * Hoort de selectie bij het invoerveld met de focus, en niet bij de pagina?
 * @param {Selection|null} selectie
 * @param {Element|null} actief document.activeElement
 * @returns {boolean}
 */
export function selectieInInvoer(selectie, actief) {
  if (!isTekstinvoer(actief)) return false;
  const anker = selectie?.anchorNode;
  if (!anker) return false;
  // Een input en textarea melden hun ouder als anker; een bewerkbaar element
  // een knoop binnen zichzelf.
  return actief.isContentEditable ? actief.contains(anker) : anker.contains(actief);
}
