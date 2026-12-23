// Grepen om een boog of spline van vorm te veranderen (#1622). Een boog heeft
// drie punten op zijn lijn (begin, midden, eind), zoals hij getekend wordt;
// een spline zijn stuurpunten. Puur.

const TAU = 2 * Math.PI;
const norm = (a) => ((a % TAU) + TAU) % TAU;

/** De cirkelboog door drie punten (van p1 via p2 naar p3), of null. */
export function boogDoorDriePunten(p1, p2, p3) {
  const d = 2 * (p1.x * (p2.y - p3.y) + p2.x * (p3.y - p1.y) + p3.x * (p1.y - p2.y));
  if (Math.abs(d) < 1e-9) return null;
  const k1 = p1.x * p1.x + p1.y * p1.y;
  const k2 = p2.x * p2.x + p2.y * p2.y;
  const k3 = p3.x * p3.x + p3.y * p3.y;
  const centerX = (k1 * (p2.y - p3.y) + k2 * (p3.y - p1.y) + k3 * (p1.y - p2.y)) / d;
  const centerY = (k1 * (p3.x - p2.x) + k2 * (p1.x - p3.x) + k3 * (p2.x - p1.x)) / d;
  const radius = Math.hypot(p1.x - centerX, p1.y - centerY);
  if (!Number.isFinite(radius)) return null;
  const a1 = Math.atan2(p1.y - centerY, p1.x - centerX);
  const a2 = Math.atan2(p2.y - centerY, p2.x - centerX);
  const a3 = Math.atan2(p3.y - centerY, p3.x - centerX);
  // Een boog loopt van startAngle met oplopende hoek naar endAngle.
  const vooruit = norm(a2 - a1) <= norm(a3 - a1);
  return { centerX, centerY, radius, startAngle: vooruit ? a1 : a3, endAngle: vooruit ? a3 : a1 };
}

/** Begin, midden en eind van een boog, op de lijn zelf. */
export function boogPunten(boog) {
  const { centerX, centerY, radius, startAngle, endAngle } = boog;
  const bereik = norm(endAngle - startAngle) || TAU;
  return [0, 0.5, 1].map((t) => {
    const a = startAngle + bereik * t;
    return { x: centerX + radius * Math.cos(a), y: centerY + radius * Math.sin(a) };
  });
}

/**
 * De vorm na het verslepen van punt `index` (0..n-1) over (dx, dy), als de
 * velden die op de annotatie horen. null als dat geen geldige vorm geeft (de
 * drie boogpunten op één lijn) of het type geen eigen punten heeft.
 */
export function versleepKromPunt(bron, index, dx, dy) {
  if (bron?.type === 'arc') {
    const punten = boogPunten(bron);
    if (!punten[index]) return null;
    punten[index] = { x: punten[index].x + dx, y: punten[index].y + dy };
    return boogDoorDriePunten(...punten);
  }
  if (bron?.type === 'spline') {
    if (!bron.controlPoints?.[index]) return null;
    return { controlPoints: bron.controlPoints.map((p, i) => (i === index ? { ...p, x: p.x + dx, y: p.y + dy } : { ...p })) };
  }
  return null;
}
