// Veilige paden binnen een EPUB-archief. Alles wat een boek zelf opgeeft
// (hrefs in de OPF, de nav, de hoofdstukken) loopt hierdoor: nooit een pad
// dat uit het archief ontsnapt, altijd met procent-decodering en met een
// slash als scheidingsteken.

/**
 * Lost `href` op ten opzichte van de map van het bestand `basisPad` en geeft
 * een genormaliseerd pad binnen het archief, of null als dat niet veilig of
 * niet intern is (extern schema, ontsnappend `..`, leeg).
 * @param {string} basisPad  bv. 'OEBPS/tekst/hfd1.xhtml' (of een map met slash erachter)
 * @param {string} href
 * @returns {string|null}
 */
export function losOp(basisPad, href) {
  let h = String(href ?? '').trim();
  if (!h) return null;
  if (/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(h) || h.startsWith('//')) return null;
  const hash = h.indexOf('#');
  if (hash >= 0) h = h.slice(0, hash);
  const vraag = h.indexOf('?');
  if (vraag >= 0) h = h.slice(0, vraag);
  if (!h) return null;
  try { h = decodeURIComponent(h); } catch { return null; }
  if (h.includes('\0') || h.includes('\\')) return null;
  const basisMap = String(basisPad || '').endsWith('/')
    ? String(basisPad)
    : String(basisPad || '').replace(/[^/]*$/, '');
  const delen = (h.startsWith('/') ? h.slice(1) : basisMap + h).split('/');
  const uit = [];
  for (const d of delen) {
    if (d === '' || d === '.') continue;
    if (d === '..') {
      if (uit.length === 0) return null;
      uit.pop();
      continue;
    }
    uit.push(d);
  }
  return uit.length ? uit.join('/') : null;
}

/** Het deel na '#' (procent-gedecodeerd), of ''. */
export function fragmentVan(href) {
  const s = String(href ?? '');
  const i = s.indexOf('#');
  if (i < 0) return '';
  try { return decodeURIComponent(s.slice(i + 1)); } catch { return s.slice(i + 1); }
}

/** Is dit een verwijzing naar buiten het boek (http, https, mailto)? */
export function isExterneLink(href) {
  return /^(https?:|mailto:)/i.test(String(href ?? '').trim());
}
