// Ctrl+Z / Ctrl+Y op de punten van een tekening in aanbouw (#1599): het laatste
// punt gaat eraf en de gebruiker tekent verder vanaf het vorige. Puur (geen
// app-imports), zodat het met `node --test` te toetsen is.
//
// Een stand is { points, phase?, outer?, holes? }: de punten van de ring of
// reeks in aanbouw, en bij een vlak met gaten de fase, de gesloten buitenrand
// en de al gesloten gaten. Elk gereedschap levert zijn stand (puntStand) en
// zet er een terug (zetPuntStand).

function kopie(stand) {
  return JSON.parse(JSON.stringify({
    points: stand?.points || [],
    phase: stand?.phase === 'holes' ? 'holes' : 'outer',
    outer: stand?.phase === 'holes' ? (stand.outer || null) : null,
    holes: stand?.phase === 'holes' ? (stand.holes || []) : [],
  }));
}

/**
 * De stand van één stap terug, of null als er niets (meer) getekend wordt.
 * Zonder punten in de gatenfase komt de laatst gesloten ring weer open (de
 * sluitklik plaatste geen punt).
 */
export function vorigeStand(stand) {
  if (!stand) return null;
  const s = kopie(stand);
  if (s.points.length > 0) {
    s.points.pop();
    return s;
  }
  if (s.phase !== 'holes') return null;
  if (s.holes.length > 0) {
    s.points = s.holes.pop();
    return s;
  }
  if (!s.outer?.length) return null;
  return { points: s.outer, phase: 'outer', outer: null, holes: [] };
}

/**
 * Onthoudt wat Ctrl+Z weghaalde, zodat Ctrl+Y het terugzet. Terugzetten kan
 * alleen zolang de tekening nog precies is zoals Ctrl+Z haar achterliet en de
 * sleutel (gereedschap en document) dezelfde is.
 */
export function maakPuntHerstel() {
  let stapel = [];
  const past = (sleutel, stand) => {
    const boven = stapel[stapel.length - 1];
    return !!boven && boven.sleutel === sleutel && boven.na === JSON.stringify(kopie(stand));
  };
  return {
    terug(sleutel, stand) {
      const nieuw = vorigeStand(stand);
      if (!nieuw) return null;
      if (!past(sleutel, stand)) stapel = [];
      stapel.push({ sleutel, voor: kopie(stand), na: JSON.stringify(kopie(nieuw)) });
      return nieuw;
    },
    vooruit(sleutel, stand) {
      if (!stand || !past(sleutel, stand)) return null;
      return stapel.pop().voor;
    },
    wis() { stapel = []; },
  };
}

// Die van de app. Een klik op de pagina of een ander gereedschap wist hem.
export const puntHerstel = maakPuntHerstel();
