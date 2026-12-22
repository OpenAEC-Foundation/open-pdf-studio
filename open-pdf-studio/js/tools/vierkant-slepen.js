// Shift (en Ctrl, als de voorkeur "Hoekgrepen behouden de verhouding" aan
// staat) maakt van een gesleept vak een vierkant, van een ellips een cirkel
// (#1604). De cirkeltool is altijd al rond. Puur.

const VAK_TOOLS = new Set(['box', 'ellipse', 'cloud', 'mask', 'redaction', 'highlight']);

export function sleeptVierkant(tool, e, voorkeuren) {
  if (tool === 'circle') return true;
  if (!VAK_TOOLS.has(tool)) return false;
  return !!e?.shiftKey || (!!e?.ctrlKey && voorkeuren?.cornerHandlesKeepRatio === true);
}

/** Eindpunt met |dx| == |dy| vanaf (sx, sy), in de richting van de sleep. */
export function vierkantEindpunt(sx, sy, ex, ey) {
  const dx = ex - sx;
  const dy = ey - sy;
  const s = Math.max(Math.abs(dx), Math.abs(dy));
  return { x: sx + (dx < 0 ? -s : s), y: sy + (dy < 0 ? -s : s) };
}
