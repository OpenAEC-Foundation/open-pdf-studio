// Apply only to zoom gestures; scrolling and tool wheel actions keep their direction.
export function wheelZoomDelta(deltaY, preferences) {
  const delta = Number.isFinite(deltaY) ? deltaY : 0;
  return preferences?.reverseWheelZoom === true ? -delta : delta;
}

// Zero keeps each view's existing zoom steps. Percentages are relative to the
// current zoom; dividing on zoom-out makes a pair of opposite steps reversible.
export const WHEEL_ZOOM_STEPS = [0, 1, 2, 5, 10, 15, 25, 50];

export function wheelZoomStep(preferences) {
  const step = preferences?.wheelZoomStep;
  return WHEEL_ZOOM_STEPS.includes(step) ? step : 0;
}

export function wheelZoomFactor(direction, preferences) {
  const step = wheelZoomStep(preferences);
  if (!step) return null;
  const factor = 1 + step / 100;
  return direction > 0 ? factor : 1 / factor;
}
