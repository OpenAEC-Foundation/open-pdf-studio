// One leader of a text box, or one branch of a callout, on the canvas (#1349).
//
// The line runs from the box (anchor) through the knee to the tip and carries
// the line endings of its box: End on the tip, Start where the line leaves
// the box, both at headSize. Line and heads are those of a callout leader
// (calloutLeiderKoppen, drawArrowheadOnCanvas), so a text box offers the same
// endings as an arrow, and the saved appearance draws the same.
//
// Pure apart from the canvas context: no app state.

import { calloutLeiderKoppen } from '../callout-koppen.js';
import { drawArrowheadOnCanvas } from './decorations.js';

/** Radius of the round end of a leader from before a box had endings of its own. */
export const OUD_RONDJE_STRAAL = 4;

/**
 * @param {CanvasRenderingContext2D} ctx
 * @param {{anker:{x:number,y:number}, knie:{x:number,y:number}, tip:{x:number,y:number},
 *   koppen:{startHead:string, endHead:string, headSize:number, hol?:boolean, oudRondje?:boolean},
 *   strokeColor:string, lineWidth:number}} o  koppen: leiderKoppen (pdf/lijnkoppen.js)
 */
export function tekenLeider(ctx, { anker, knie, tip, koppen, strokeColor, lineWidth }) {
  const leider = calloutLeiderKoppen({
    arm: anker, knie, tip,
    startHead: koppen.startHead, endHead: koppen.endHead, headSize: koppen.headSize,
    lineWidth, hol: !!koppen.hol,
  });

  ctx.save();
  ctx.strokeStyle = strokeColor;
  ctx.fillStyle = strokeColor;
  ctx.lineWidth = lineWidth;
  ctx.setLineDash([]);
  ctx.beginPath();
  ctx.moveTo(leider.lijn[0].x, leider.lijn[0].y);
  ctx.lineTo(leider.lijn[1].x, leider.lijn[1].y);
  ctx.lineTo(leider.lijn[2].x, leider.lijn[2].y);
  ctx.stroke();

  if (koppen.oudRondje) {
    ctx.beginPath();
    ctx.arc(tip.x, tip.y, OUD_RONDJE_STRAAL, 0, Math.PI * 2);
    ctx.fill();
  }
  for (const kop of [leider.eind, leider.begin]) {
    if (kop) drawArrowheadOnCanvas(ctx, kop.x, kop.y, kop.hoek, koppen.headSize, kop.stijl, { hol: !!koppen.hol });
  }
  ctx.restore();
}
