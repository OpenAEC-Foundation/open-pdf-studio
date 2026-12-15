// Een boog spiegelen (#1423). Een boog heeft geen omhullend kader dat de
// tekenroutine kan omklappen: hij is vastgelegd als middelpunt, straal en twee
// hoeken, en wordt van startAngle naar endAngle getekend met oplopende hoek.
// Spiegelen keert de draairichting om, dus begin en eind wisselen.
//
// Gespiegeld wordt om het midden van het omhullende kader van de boog zelf,
// niet om het middelpunt van de cirkel: zo blijft de boog op zijn plaats staan.

const TAU = Math.PI * 2;

/** Het omhullende kader van de boog, in dezelfde eenheden als het middelpunt. */
export function boogKader(boog) {
  const { centerX: cx, centerY: cy, radius: r } = boog;
  const start = boog.startAngle;
  let eind = boog.endAngle;
  while (eind < start) eind += TAU;
  if (eind - start > TAU) eind = start + TAU;
  const hoeken = [start, eind];
  for (let k = Math.ceil(start / (Math.PI / 2)); k * (Math.PI / 2) <= eind; k++) hoeken.push(k * (Math.PI / 2));
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const a of hoeken) {
    const x = cx + r * Math.cos(a), y = cy + r * Math.sin(a);
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
  }
  return { minX, minY, maxX, maxY };
}

/**
 * De velden van de gespiegelde boog. as 'x' spiegelt links-rechts
 * (horizontaal spiegelen), as 'y' boven-onder (verticaal spiegelen).
 */
export function spiegelBoog(boog, as) {
  const k = boogKader(boog);
  if (as === 'x') {
    return {
      centerX: (k.minX + k.maxX) - boog.centerX,
      centerY: boog.centerY,
      startAngle: Math.PI - boog.endAngle,
      endAngle: Math.PI - boog.startAngle,
    };
  }
  return {
    centerX: boog.centerX,
    centerY: (k.minY + k.maxY) - boog.centerY,
    startAngle: -boog.endAngle,
    endAngle: -boog.startAngle,
  };
}

export function isBoog(annotation) {
  return !!annotation && annotation.type === 'arc'
    && typeof annotation.startAngle === 'number' && typeof annotation.endAngle === 'number'
    && typeof annotation.radius === 'number';
}
