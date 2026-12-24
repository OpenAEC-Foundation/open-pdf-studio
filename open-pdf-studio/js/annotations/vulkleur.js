// The fill colour of an annotation as the properties panel shows and sets it.
// A redaction mark keeps the colour of its cover in `overlayColor` (#1443);
// every other type has `fillColor`. A cover always has a colour.
export function vulKleurVan(ann) {
  if (ann?.type === 'redaction') return ann.overlayColor || '#000000';
  return ann?.fillColor || null;
}

export function zetVulKleur(ann, kleur) {
  if (ann.type === 'redaction') {
    if (/^#[0-9a-f]{6}$/i.test(String(kleur || ''))) ann.overlayColor = kleur;
  } else ann.fillColor = kleur;
}
