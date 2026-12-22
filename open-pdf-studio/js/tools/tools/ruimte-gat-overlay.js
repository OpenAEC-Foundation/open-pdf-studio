// Where the Room tool found the walls open (#1610): a screen-only mark that
// stays until the walls change, so it is still there while the user fixes
// them with another tool.

let melding = null;

const wandenSleutel = (doc, page) => (doc?.annotations || [])
  .filter((a) => a.type === 'wall' && (a.page ?? 1) === page)
  .map((a) => `${a.id}:${a.startX},${a.startY},${a.endX},${a.endY},${a.dikteMm}`)
  .join(';');

/** @param gaten [{x1,y1,x2,y2,tekst}] in page points */
export function toonRuimteGaten(doc, page, gaten) {
  melding = gaten?.length ? { docId: doc.id, page, gaten, sleutel: wandenSleutel(doc, page) } : null;
}

export function wisRuimteGaten() { melding = null; }

export function ruimteGaten(doc, page) {
  if (!melding || melding.docId !== doc?.id || melding.page !== page) return [];
  if (melding.sleutel !== wandenSleutel(doc, page)) { melding = null; return []; }
  return melding.gaten;
}

export function tekenRuimteGaten(ctx, doc, page, scale = 1) {
  const gaten = ruimteGaten(doc, page);
  if (!gaten.length) return;
  const s = scale || 1;
  ctx.save();
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = 'source-over';
  ctx.strokeStyle = '#e81123';
  ctx.fillStyle = '#e81123';
  ctx.lineWidth = 2 / s;
  ctx.font = `bold ${12 / s}px sans-serif`;
  ctx.textBaseline = 'bottom';
  for (const g of gaten) {
    const mx = (g.x1 + g.x2) / 2, my = (g.y1 + g.y2) / 2;
    const r = Math.max(14 / s, Math.hypot(g.x2 - g.x1, g.y2 - g.y1) / 2 + 6 / s);
    ctx.setLineDash([]);
    ctx.beginPath();
    ctx.moveTo(g.x1, g.y1);
    ctx.lineTo(g.x2, g.y2);
    ctx.stroke();
    ctx.setLineDash([5 / s, 3 / s]);
    ctx.beginPath();
    ctx.arc(mx, my, r, 0, Math.PI * 2);
    ctx.stroke();
    if (g.tekst) ctx.fillText(g.tekst, mx + r * 0.75, my - r * 0.75);
  }
  ctx.restore();
}
