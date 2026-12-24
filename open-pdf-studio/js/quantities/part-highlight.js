// Marks on the page for the parts chosen in the table (#1341). Screen only:
// drawn over the annotations, never saved, printed or exported.
let shown = null;   // { documentId, places: [{ page, bounds }], focus }

export function setPartHighlight(value) { shown = value; }

/** The smallest part under a point: { row, index }, or null. */
export function partAt(rows, page, x, y, margin = 3) {
  let best = null, area = Infinity;
  for (const row of rows) {
    row.places.forEach((place, index) => {
      const b = place.bounds;
      if (place.page !== page || x < b.x - margin || y < b.y - margin || x > b.x + b.width + margin || y > b.y + b.height + margin) return;
      const a = b.width * b.height;
      if (a < area) { area = a; best = { row, index }; }
    });
  }
  return best;
}

/** Draw in app page space; `scale` = canvas pixels per point. */
export function drawPartHighlight(ctx, documentId, page, scale) {
  if (!shown || shown.documentId !== documentId) return;
  const px = 1 / (scale || 1), pad = 3 * px;
  ctx.save();
  ctx.setLineDash([]);
  shown.places.forEach((place, i) => {
    if (place.page !== page) return;
    const { x, y, width, height } = place.bounds, focus = i === shown.focus;
    const box = [x - pad, y - pad, width + 2 * pad, height + 2 * pad];
    ctx.fillStyle = focus ? 'rgba(255, 133, 0, 0.3)' : 'rgba(255, 133, 0, 0.12)';
    ctx.fillRect(...box);
    ctx.strokeStyle = focus ? '#d13400' : '#ff8500';
    ctx.lineWidth = (focus ? 3 : 1.5) * px;
    ctx.strokeRect(...box);
  });
  ctx.restore();
}
