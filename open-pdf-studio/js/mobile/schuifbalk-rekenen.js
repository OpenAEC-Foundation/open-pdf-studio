// Rekenwerk van de snelle schuifbalk in de doorlopende weergave (#1499),
// zonder DOM. Posities in pixels langs het spoor, `top` 0 = bovenkant.

export const MIN_GREEP = 48;

/** Hoogte en plaats van de greep: evenredig met het zichtbare deel van het document. */
export function greepMaat({ spoor, zichtbaar, totaal, scrollTop }) {
  const bereik = Math.max(0, totaal - zichtbaar);
  if (!(spoor > 0) || bereik <= 0) return { hoogte: 0, top: 0 };
  const hoogte = Math.min(spoor, Math.max(MIN_GREEP, (spoor * zichtbaar) / totaal));
  const deel = Math.min(1, Math.max(0, scrollTop / bereik));
  return { hoogte, top: deel * (spoor - hoogte) };
}

/**
 * Hoeveel van een sleepbeweging telt: langzaam slepen verschuift het document
 * fijn (ook op 600 pagina's is een losse pagina te raken), snel slepen loopt
 * voor op de vinger. `snelheid` in px per ms.
 */
export function sleepFactor(snelheid) {
  const v = Math.abs(snelheid);
  if (!(v > 0.05)) return 0.2;
  if (v >= 0.6) return 1.5;
  return 0.2 + ((v - 0.05) / 0.55) * 1.3;
}

/**
 * De nieuwe scrollstand na een sleepstap van `dy` px in `dt` ms. Is de vinger
 * aan het eind van het spoor (`aanRand` -1 of 1), dan het eind van het document.
 */
export function sleepStap({ scrollTop, dy, dt, spoor, greep, bereik, aanRand = 0 }) {
  if (aanRand < 0) return 0;
  if (aanRand > 0) return bereik;
  const vrij = spoor - greep;
  if (!(vrij > 0)) return scrollTop;
  const delta = (dy / vrij) * bereik * sleepFactor(dy / Math.max(1, dt));
  return Math.min(bereik, Math.max(0, scrollTop + delta));
}

/**
 * Bladwijzers als inhoudsopgave: in de volgorde van de boom, met het niveau.
 * @returns {{id: string, titel: string, pagina: number, niveau: number}[]}
 */
export function inhoudsopgave(bookmarks) {
  const kinderen = new Map();
  const bekend = new Set((bookmarks || []).map((b) => b.id));
  for (const b of bookmarks || []) {
    const ouder = b.parentId != null && bekend.has(b.parentId) ? b.parentId : null;
    if (!kinderen.has(ouder)) kinderen.set(ouder, []);
    kinderen.get(ouder).push(b);
  }
  const uit = [];
  const gezien = new Set();
  const loop = (ouder, niveau) => {
    const lijst = [...(kinderen.get(ouder) || [])].sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0));
    for (const b of lijst) {
      if (gezien.has(b.id)) continue;
      gezien.add(b.id);
      uit.push({ id: b.id, titel: b.title || '', pagina: Number(b.page) || 1, niveau });
      loop(b.id, niveau + 1);
    }
  };
  loop(null, 0);
  return uit;
}

/**
 * Streepjes op het spoor: één per pagina met een bladwijzer (de hoogste in de
 * boom wint), op het deel van het document waar die pagina begint.
 * `begin(pagina)` geeft de scrollstand van een pagina.
 */
export function spoorMerken(items, { begin, bereik, spoor, greep }) {
  if (!(bereik > 0) || !(spoor > greep)) return [];
  const perPagina = new Map();
  for (const it of items) {
    const er = perPagina.get(it.pagina);
    if (!er || it.niveau < er.niveau) perPagina.set(it.pagina, it);
  }
  const uit = [];
  for (const it of perPagina.values()) {
    const y = begin(it.pagina);
    if (!Number.isFinite(y)) continue;
    const deel = Math.min(1, Math.max(0, y / bereik));
    uit.push({ ...it, top: greep / 2 + deel * (spoor - greep) });
  }
  return uit.sort((a, b) => a.top - b.top);
}

/** Het streepje bij een tik op hoogte `y`, of null als er geen dichtbij staat. */
export function merkBij(merken, y, marge = 14) {
  let beste = null;
  for (const m of merken) {
    const d = Math.abs(m.top - y);
    if (d <= marge && (!beste || d < Math.abs(beste.top - y))) beste = m;
  }
  return beste;
}

/** Het hoofdstuk waarin een pagina valt: de laatste ingang op of vóór die pagina. */
export function hoofdstukVan(items, pagina) {
  let beste = null;
  for (const it of items) {
    if (it.pagina <= pagina && (!beste || it.pagina >= beste.pagina)) beste = it;
  }
  return beste;
}
