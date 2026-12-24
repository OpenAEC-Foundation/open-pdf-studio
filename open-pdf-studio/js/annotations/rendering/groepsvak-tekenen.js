// Tekent het gezamenlijke kader om een selectie van meer annotaties (#1384).
import { HANDLE_SIZE } from '../../core/constants.js';
import { groepGrepen, groepMidden, GROEP_MARGE_PX, GROEP_DRAAI_PX } from '../groepsvak.js';

const BLAUW = '#0066cc';
const GROEN = '#22c55e';

/**
 * @param {CanvasRenderingContext2D} ctx  in paginaruimte
 * @param {object} vak     het kader (groepsvak.js)
 * @param {number} schaal  schermpixels per punt
 * @param {object|null} t  de lopende beweging: het kader schaalt en draait mee
 */
export function tekenGroepsvak(ctx, vak, schaal = 1, t = null) {
  if (!vak) return;
  const lw = 1 / schaal;
  let v = vak;
  if (t) {
    v = { ...vak, x: t.cx + (vak.x - t.cx) * t.factor, y: t.cy + (vak.y - t.cy) * t.factor,
      width: vak.width * t.factor, height: vak.height * t.factor };
  }
  const { cx, cy } = groepMidden(v);
  const m = GROEP_MARGE_PX / schaal;
  ctx.save();
  if (t?.hoek) {
    ctx.translate(cx, cy);
    ctx.rotate(t.hoek * Math.PI / 180);
    ctx.translate(-cx, -cy);
  }
  ctx.globalAlpha = 1;
  ctx.lineWidth = lw;
  ctx.strokeStyle = BLAUW;
  ctx.setLineDash([4 * lw, 3 * lw]);
  ctx.strokeRect(v.x - m, v.y - m, v.width + 2 * m, v.height + 2 * m);
  ctx.setLineDash([]);
  ctx.strokeStyle = GROEN;
  ctx.beginPath();
  ctx.moveTo(cx, v.y - m);
  ctx.lineTo(cx, v.y - m - GROEP_DRAAI_PX / schaal);
  ctx.stroke();
  const hs = HANDLE_SIZE / schaal;
  for (const g of groepGrepen(v, schaal)) {
    const draai = g.type === 'groep_rotate';
    ctx.beginPath();
    if (draai) ctx.arc(g.x, g.y, hs * 0.7, 0, 2 * Math.PI);
    else ctx.rect(g.x - hs / 2, g.y - hs / 2, hs, hs);
    ctx.fillStyle = draai ? GROEN : '#ffffff';
    ctx.fill();
    ctx.strokeStyle = draai ? '#ffffff' : BLAUW;
    ctx.stroke();
  }
  ctx.restore();
}
