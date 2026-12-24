// Testhulp voor bewerkingen op een selectie als een figuur (#1384, #1632):
// een voorbeeld van elke soort annotatie, en per annotatie de punten zoals ze
// op de pagina liggen. Geen *.test.mjs: hier staan geen tests.

import { veelhoekUitPunten, veelhoekPuntenOpScherm } from './veelhoek-punten.js';

const basis = {
  page: 1, color: '#cc0000', strokeColor: '#cc0000', fillColor: '#ffeeaa',
  lineWidth: 2, borderStyle: 'solid', opacity: 1, author: 'User',
};

/** Verse voorbeelden, naam -> annotatie. */
export function figuren() {
  const f = {
    rechthoek: { type: 'box', x: 120, y: 150, width: 90, height: 50 },
    gedraaideRechthoek: { type: 'box', x: 240, y: 150, width: 90, height: 50, rotation: 30 },
    ellips: { type: 'circle', x: 120, y: 230, width: 80, height: 40, rotation: 15 },
    wolk: { type: 'cloud', x: 220, y: 230, width: 80, height: 50 },
    tekstvak: { type: 'textbox', x: 320, y: 230, width: 110, height: 40, text: 'Tekst', fontSize: 12, fontFamily: 'Arial', textColor: '#000000',
      leaders: [{ id: 'l1', tipX: 460, tipY: 300, kneeX: 445, kneeY: 260 }] },
    aanhaalvak: { type: 'callout', x: 120, y: 330, width: 110, height: 40, text: 'Uitleg', fontSize: 12, fontFamily: 'Arial', textColor: '#000000',
      arrowX: 260, arrowY: 400, kneeX: 250, kneeY: 350, armOriginX: 230, armOriginY: 350 },
    stempel: { type: 'stamp', x: 300, y: 330, width: 100, height: 40, stampName: 'Approved', stampText: 'APPROVED', stampColor: '#22c55e', rotation: 10 },
    afbeelding: { type: 'image', x: 420, y: 330, width: 60, height: 40, originalWidth: 60, originalHeight: 40, rotation: 0 },
    lijn: { type: 'line', startX: 120, startY: 420, endX: 220, endY: 440 },
    pijl: { type: 'arrow', startX: 240, startY: 420, endX: 320, endY: 460, endHead: 'open' },
    maatlijn: { type: 'measureDistance', startX: 340, startY: 440, endX: 460, endY: 440, leaderStartX: 340, leaderStartY: 470, leaderEndX: 460, leaderEndY: 470, measureText: '120 pt', textOffsetX: 6, textOffsetY: -8 },
    hoekmaat: { type: 'measureAngle', point1: { x: 180, y: 480 }, vertex: { x: 120, y: 480 }, point2: { x: 160, y: 520 }, arcRadius: 20, measureText: '45' },
    vrijeHand: { type: 'draw', path: [{ x: 200, y: 480 }, { x: 230, y: 500 }, { x: 260, y: 485 }, { x: 280, y: 520 }] },
    kromme: { type: 'polyline', points: [{ x: 300, y: 490 }, { x: 350, y: 490 }, { x: 390, y: 530 }], curves: [{ c1x: 10, c1y: -30, c2x: -10, c2y: -30 }, null] },
    veelhoek: { type: 'polygon', rotation: 20, ...veelhoekUitPunten([{ x: 420, y: 490 }, { x: 480, y: 500 }, { x: 470, y: 540 }, { x: 430, y: 550 }]) },
    vlak: { type: 'filledArea', x: 120, y: 560, width: 100, height: 60, points: [{ x: 120, y: 560 }, { x: 220, y: 560 }, { x: 220, y: 620, arc: true, bulge: 0.2 }, { x: 120, y: 620 }],
      holes: [[{ x: 140, y: 575 }, { x: 170, y: 575 }, { x: 170, y: 600 }]] },
    meetvlak: { type: 'measureArea', x: 250, y: 560, width: 80, height: 60, points: [{ x: 250, y: 560 }, { x: 330, y: 560 }, { x: 330, y: 620 }, { x: 250, y: 620 }], measureText: '' },
    omtrek: { type: 'measurePerimeter', points: [{ x: 350, y: 560 }, { x: 400, y: 560 }, { x: 420, y: 600 }], measureText: '' },
    boog: { type: 'arc', centerX: 460, centerY: 600, radius: 30, startAngle: 0.3, endAngle: 2 },
    kromLijn: { type: 'spline', controlPoints: [{ x: 120, y: 650 }, { x: 150, y: 670 }, { x: 190, y: 640 }, { x: 220, y: 660 }] },
  };
  for (const [naam, a] of Object.entries(f)) f[naam] = { ...basis, id: naam, ...a };
  return f;
}

const draai = (p, c, graden) => {
  const r = graden * Math.PI / 180, x = p.x - c.x, y = p.y - c.y;
  return { x: c.x + x * Math.cos(r) - y * Math.sin(r), y: c.y + x * Math.sin(r) + y * Math.cos(r) };
};

/** De punten van een annotatie zoals ze op de pagina liggen, in vaste volgorde. */
export function merkpunten(a) {
  const uit = [];
  if (a.type === 'polygon' && a.points) uit.push(...veelhoekPuntenOpScherm(a));
  else if (['box', 'circle', 'cloud', 'textbox', 'callout', 'stamp', 'image'].includes(a.type)) {
    const c = { x: a.x + a.width / 2, y: a.y + a.height / 2 };
    for (const [u, v] of [[0, 0], [1, 0], [1, 1], [0, 1]]) {
      uit.push(draai({ x: a.x + u * a.width, y: a.y + v * a.height }, c, a.rotation || 0));
    }
  } else if (a.points) uit.push(...a.points);
  for (const ring of a.holes || []) uit.push(...ring);
  if (a.type !== 'polygon') {
    (a.curves || []).forEach((k, i) => {
      if (!k) return;
      uit.push({ x: a.points[i].x + k.c1x, y: a.points[i].y + k.c1y }, { x: a.points[i + 1].x + k.c2x, y: a.points[i + 1].y + k.c2y });
    });
  }
  uit.push(...(a.path || []), ...(a.controlPoints || []));
  for (const k of ['point1', 'vertex', 'point2']) if (a[k]) uit.push(a[k]);
  for (const k of ['start', 'end', 'leaderStart', 'leaderEnd', 'arrow']) {
    if (Number.isFinite(a[`${k}X`])) uit.push({ x: a[`${k}X`], y: a[`${k}Y`] });
  }
  for (const l of a.leaders || []) uit.push({ x: l.tipX, y: l.tipY }, { x: l.kneeX, y: l.kneeY });
  if (a.type === 'arc') {
    for (const h of [a.startAngle, a.endAngle]) uit.push({ x: a.centerX + a.radius * Math.cos(h), y: a.centerY + a.radius * Math.sin(h) });
  }
  return uit.map((p) => ({ x: p.x, y: p.y }));
}

/** Waar een punt terechtkomt bij draaien en schalen om (cx, cy). */
export function beeldVan(p, { cx, cy, factor = 1, hoek = 0 }) {
  const q = draai(p, { x: cx, y: cy }, hoek);
  return { x: cx + (q.x - cx) * factor, y: cy + (q.y - cy) * factor };
}

/** De grootste afstand tussen twee even lange puntenlijsten. */
export function afwijking(a, b) {
  if (a.length !== b.length) return Infinity;
  return a.reduce((m, p, i) => Math.max(m, Math.hypot(p.x - b[i].x, p.y - b[i].y)), 0);
}
