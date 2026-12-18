// Een sleepvak heeft doorlopende randen, geen inclusieve laatste pixel.
export function intersectCrop(crop, view) {
  const x = Math.max(crop.x, view[0]);
  const y = Math.max(crop.y, view[1]);
  const right = Math.min(crop.x + crop.width, view[2]);
  const top = Math.min(crop.y + crop.height, view[3]);
  if (![x, y, right, top].every(Number.isFinite) || right <= x || top <= y) return null;
  return { x, y, width: right - x, height: top - y };
}

export function cropBoxFromSelection(rect, viewport, view) {
  if (![rect.x, rect.y, rect.w, rect.h].every(Number.isFinite) || rect.w <= 0 || rect.h <= 0) return null;
  const a = viewport.convertToPdfPoint(rect.x, rect.y);
  const b = viewport.convertToPdfPoint(rect.x + rect.w, rect.y + rect.h);
  return intersectCrop({ x: Math.min(a[0], b[0]), y: Math.min(a[1], b[1]),
    width: Math.abs(b[0] - a[0]), height: Math.abs(b[1] - a[1]) }, view);
}
