// Zoeken in een boek: een patroon dat in tekst én in de getoonde pagina
// dezelfde treffers telt, een zoektocht door alle hoofdstukken, en het
// "n-de treffer" waarmee de weergave een treffer terugvindt.

const MIN_LENGTE = 2;

/**
 * Het zoekpatroon: hoofdletterongevoelig, witruimte in de vraag past op elke
 * reeks witruimte. Null bij een te korte vraag.
 */
export function zoekPatroon(vraag) {
  const v = String(vraag ?? '').trim();
  if (v.length < MIN_LENGTE) return null;
  const bron = v.split(/\s+/).map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('\\s+');
  return new RegExp(bron, 'giu');
}

/** Alle treffers (positie en lengte) in een tekst. */
export function vindTreffers(tekst, vraag) {
  const re = zoekPatroon(vraag);
  if (!re) return [];
  const uit = [];
  let m;
  while ((m = re.exec(tekst))) {
    if (m[0].length === 0) { re.lastIndex++; continue; }
    uit.push({ start: m.index, lengte: m[0].length });
  }
  return uit;
}

/**
 * Zoekt in de platte tekst van alle hoofdstukken.
 * @param {string[]} teksten  per spine-index de platte tekst
 * @param {string} vraag
 * @param {{ max?: number, context?: number }} [opties]
 * @returns {Array<{ spine: number, nummer: number, voor: string, treffer: string, na: string }>}
 */
export function zoekInBoek(teksten, vraag, { max = 300, context = 40 } = {}) {
  const uit = [];
  for (let spine = 0; spine < teksten.length; spine++) {
    const tekst = teksten[spine] || '';
    const treffers = vindTreffers(tekst, vraag);
    for (let nummer = 0; nummer < treffers.length; nummer++) {
      const { start, lengte } = treffers[nummer];
      const schoon = (s) => s.replace(/\s+/g, ' ');
      uit.push({
        spine, nummer,
        voor: schoon(tekst.slice(Math.max(0, start - context), start)),
        treffer: schoon(tekst.slice(start, start + lengte)),
        na: schoon(tekst.slice(start + lengte, start + lengte + context)),
      });
      if (uit.length >= max) return uit;
    }
  }
  return uit;
}
