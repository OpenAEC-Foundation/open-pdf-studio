// Schermhulpen (#1517): papiermaten vanaf de linkerbovenhoek van het
// getoonde blad. Alleen CSS-pixels; geen devicePixelRatio of tekenschaal.
import { ptPerEenheid } from '../annotations/papiermaat-eenheid.js';

export const RULER_SIZE = 24;

export function rulerTicks({ origin, pixelsPerPoint, pagePoints, extent, unit }) {
  if (![origin, pixelsPerPoint, pagePoints, extent].every(Number.isFinite)
      || pixelsPerPoint <= 0 || pagePoints <= 0 || extent <= RULER_SIZE) return [];
  const pixelsPerUnit = pixelsPerPoint * ptPerEenheid(unit);
  const desired = 80 / pixelsPerUnit;
  const power = 10 ** Math.floor(Math.log10(desired));
  const major = [1, 2, 5, 10].find(n => n * power >= desired) * power;
  const minor = major / 5;
  const spacing = minor * pixelsPerUnit;
  const start = Math.max(0, Math.ceil((RULER_SIZE - origin) / spacing));
  const end = Math.min(Math.floor(pagePoints / ptPerEenheid(unit) / minor), Math.floor((extent - origin) / spacing));
  if (![start, end, spacing].every(Number.isFinite) || spacing <= 0) return [];
  const ticks = [];
  for (let i = start; i <= end && ticks.length < 1000; i++) {
    const value = Number((i * minor).toPrecision(10));
    ticks.push({ position: origin + i * spacing, value, major: i % 5 === 0 });
  }
  return ticks;
}

export function crosshairPoint(pointer, bounds) {
  if (!pointer || !bounds) return null;
  const x = pointer.x - bounds.left, y = pointer.y - bounds.top;
  return x >= 0 && y >= 0 && x < bounds.width && y < bounds.height ? { x, y } : null;
}
