// The leader of a callout on a rotated box (#1240).
//
// A callout is a text box (x, y, width, height, rotation about its centre)
// with a leader: from the box edge (armOrigin) through a knee to the arrow
// tip. The leader was worked out for the unrotated box and drawn unrotated, so
// after rotating the box its start hung in the air, and the arrow stayed
// where it was.
//
// Here the leader is worked out in the frame of the box: the arrow tip is
// taken into that frame, the edge and the knee are chosen there the way they
// always were, and both are turned back onto the page. So the leader starts on
// the edge of the box at every angle. Rotating the callout turns the arrow tip
// with it; the tip stays a point of its own that can be dragged afterwards.
//
// Pure: no DOM, no app state.

const RAD = Math.PI / 180;

/** Point (x, y) turned about (cx, cy), in the direction the canvas turns a box. */
export function draaiPunt(x, y, cx, cy, graden) {
  const h = graden * RAD;
  const cos = Math.cos(h);
  const sin = Math.sin(h);
  const dx = x - cx;
  const dy = y - cy;
  return { x: cx + dx * cos - dy * sin, y: cy + dx * sin + dy * cos };
}

const maat = (ann) => ({ w: ann.width || 150, h: ann.height || 50 });
const draaiing = (ann) => (Number.isFinite(Number(ann?.rotation)) ? Number(ann.rotation) : 0);

/** The arrow tip of a callout, with the place it has when none is stored. */
export function calloutPunt(ann) {
  const { h } = maat(ann);
  return {
    x: ann.arrowX !== undefined ? ann.arrowX : ann.x - 60,
    y: ann.arrowY !== undefined ? ann.arrowY : ann.y + h,
  };
}

/** The sides a callout leader can be told to leave from; 'auto' follows the arrow tip. */
export const LEIDER_ZIJDEN = ['auto', 'left', 'right', 'top', 'bottom'];

/** The chosen side of a callout (`leaderSide`); anything unknown or absent is 'auto'. */
export function leiderZijde(ann) {
  const z = ann?.leaderSide;
  return z !== 'auto' && LEIDER_ZIJDEN.includes(z) ? z : 'auto';
}

/** True when the arm of the callout runs up or down (the elbow then moves along Y). */
export function calloutVerticaal(ann) {
  const z = leiderZijde(ann);
  if (z === 'top' || z === 'bottom') return true;
  if (z === 'left' || z === 'right') return false;
  return !!ann?._leaderVertical;
}

/**
 * Where the leader leaves the box and where its knee is, for the box as it
 * lies on the page (rotated or not) and the arrow tip where it is.
 * `wasVertical` keeps the side from flipping while the tip is dragged past a
 * corner (the same hysteresis as before). With a chosen side (`leaderSide`
 * left, right, top or bottom) the leader leaves the middle of that side
 * wherever the tip is; 'auto' (or no value) is the choice by the tip.
 * @returns {{armOriginX:number, armOriginY:number, kneeX:number, kneeY:number, vertical:boolean}}
 */
export function calloutLeider(ann, wasVertical = false) {
  const { w, h } = maat(ann);
  const cx = ann.x + w / 2;
  const cy = ann.y + h / 2;
  const hoek = draaiing(ann);
  const tip = calloutPunt(ann);
  // The tip in the frame of the box.
  const t = hoek ? draaiPunt(tip.x, tip.y, cx, cy, -hoek) : tip;
  const zijde = leiderZijde(ann);

  let vertical;
  if (zijde === 'auto') {
    const hDist = t.x < ann.x ? ann.x - t.x : t.x > ann.x + w ? t.x - (ann.x + w) : 0;
    const vDist = t.y < ann.y ? ann.y - t.y : t.y > ann.y + h ? t.y - (ann.y + h) : 0;
    // No previous side on placement. Even a tip just above the box faces up.
    const drempel = wasVertical === null ? 0 : 20;
    vertical = wasVertical ? !(hDist > vDist + drempel) : vDist > hDist + drempel;
  } else {
    vertical = zijde === 'top' || zijde === 'bottom';
  }

  let arm;
  let knie;
  if (!vertical) {
    const links = zijde === 'auto' ? t.x < cx : zijde === 'left';
    arm = { x: links ? ann.x : ann.x + w, y: cy };
    const buiten = links ? arm.x - t.x : t.x - arm.x;
    const lengte = zijde === 'auto' ? Math.min(30, Math.abs(t.x - arm.x) * 0.4)
      : buiten > 0 ? Math.min(30, buiten * 0.4) : 30;
    knie = { x: links ? arm.x - lengte : arm.x + lengte, y: arm.y };
  } else {
    const boven = zijde === 'auto' ? t.y < cy : zijde === 'top';
    arm = { x: cx, y: boven ? ann.y : ann.y + h };
    const buiten = boven ? arm.y - t.y : t.y - arm.y;
    const lengte = zijde === 'auto' ? Math.min(30, Math.abs(t.y - arm.y) * 0.4)
      : buiten > 0 ? Math.min(30, buiten * 0.4) : 30;
    knie = { x: arm.x, y: boven ? arm.y - lengte : arm.y + lengte };
  }
  // Back onto the page.
  if (hoek) {
    arm = draaiPunt(arm.x, arm.y, cx, cy, hoek);
    knie = draaiPunt(knie.x, knie.y, cx, cy, hoek);
  }
  return { armOriginX: arm.x, armOriginY: arm.y, kneeX: knie.x, kneeY: knie.y, vertical };
}

/**
 * Whether the user (or another program) placed the bend of this leader: the
 * stored knee is not where the automatic leader puts it for the side the arm
 * leaves from and the arrow tip it has (#1601). Such a leader keeps its bend
 * when only the arrow tip is dragged. Read from the stored geometry, so it
 * holds after saving and reopening without a flag of its own.
 * @returns {{vertical: boolean}|null} the direction of the arm, or null for an automatic leader
 */
export function leiderAangepast(ann) {
  const nodig = [ann?.kneeX, ann?.kneeY, ann?.armOriginX, ann?.armOriginY];
  if (!nodig.every(Number.isFinite)) return null;
  const { w, h } = maat(ann);
  const cx = ann.x + w / 2;
  const cy = ann.y + h / 2;
  const hoek = draaiing(ann);
  const inDoos = (x, y) => (hoek ? draaiPunt(x, y, cx, cy, -hoek) : { x, y });
  const marge = 0.5;
  const tip = calloutPunt(ann);
  // A leader of two points (another program) has no bend of its own.
  if (Math.hypot(ann.kneeX - tip.x, ann.kneeY - tip.y) <= marge) return null;
  const t = inDoos(tip.x, tip.y);
  const arm = inDoos(ann.armOriginX, ann.armOriginY);
  const knie = inDoos(ann.kneeX, ann.kneeY);
  // The edge of the box the arm leaves from.
  const afstanden = [
    ['left', Math.abs(arm.x - ann.x)], ['right', Math.abs(arm.x - (ann.x + w))],
    ['top', Math.abs(arm.y - ann.y)], ['bottom', Math.abs(arm.y - (ann.y + h))],
  ];
  const [rand] = afstanden.reduce((a, b) => (b[1] < a[1] ? b : a));
  const vertical = rand === 'top' || rand === 'bottom';
  const naarBuiten = rand === 'left' || rand === 'top' ? -1 : 1;
  const lengte = (vertical ? knie.y - arm.y : knie.x - arm.x) * naarBuiten;
  const dwars = Math.abs(vertical ? knie.x - arm.x : knie.y - arm.y);
  const buiten = (vertical ? t.y - arm.y : t.x - arm.x) * naarBuiten;
  const gekozen = leiderZijde(ann) !== 'auto';
  const verwacht = !gekozen ? Math.min(30, Math.abs(buiten) * 0.4) : buiten > 0 ? Math.min(30, buiten * 0.4) : 30;
  // An automatic arm also points at the side the tip is on.
  const zijdeKlopt = gekozen
    || (vertical ? (t.y < cy) === (rand === 'top') : (t.x < cx) === (rand === 'left'));
  const automatisch = zijdeKlopt && dwars <= marge && Math.abs(lengte - verwacht) <= marge;
  return automatisch ? null : { vertical };
}

/** Put the leader of the callout on its box (after a move, a resize or a turn). */
export function zetCalloutLeider(ann, wasVertical = ann._leaderVertical) {
  const l = calloutLeider(ann, wasVertical);
  ann._leaderVertical = l.vertical;
  ann.armOriginX = l.armOriginX;
  ann.armOriginY = l.armOriginY;
  ann.kneeX = l.kneeX;
  ann.kneeY = l.kneeY;
  return ann;
}

/**
 * Give the callout a new rotation: the box turns about its centre and the
 * arrow tip turns with it over the same angle, so box, knee and arrow stay
 * one figure.
 * @param {object} ann  the callout
 * @param {number} nieuw  the new rotation in degrees
 */
export function zetCalloutRotatie(ann, nieuw) {
  const oud = draaiing(ann);
  const doel = Number.isFinite(Number(nieuw)) ? Number(nieuw) : 0;
  const delta = doel - oud;
  if (delta) {
    const { w, h } = maat(ann);
    const tip = calloutPunt(ann);
    const gedraaid = draaiPunt(tip.x, tip.y, ann.x + w / 2, ann.y + h / 2, delta);
    if (ann.leaders?.length) {
      ann.leaders = ann.leaders.map(l => {
        const tip = draaiPunt(l.tipX, l.tipY, ann.x + w / 2, ann.y + h / 2, delta);
        const knee = draaiPunt(l.kneeX, l.kneeY, ann.x + w / 2, ann.y + h / 2, delta);
        return { ...l, tipX: tip.x, tipY: tip.y, kneeX: knee.x, kneeY: knee.y };
      });
    }
    ann.arrowX = gedraaid.x;
    ann.arrowY = gedraaid.y;
  }
  ann.rotation = doel;
  return zetCalloutLeider(ann);
}
