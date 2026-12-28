// Een annotatie met een mengmodus (#614) mengen met de PAGINA, niet met niets.
//
// Annotaties staan op een doorzichtige overlay boven het paginacanvas
// (#annotation-canvas, en .annotation-canvas per pagina in de doorlopende
// weergave). globalCompositeOperation mengt alleen met wat op hetzelfde canvas
// staat, en daar staat onder de annotatie niets: elke mengmodus zag er dus uit
// als 'normaal'. (In de miniaturen staan pagina en annotaties wél op één
// canvas; daar werkte het al.)
//
// Werkwijze, per gemengde annotatie en alleen binnen haar omhullende:
//   1. achter   = pagina + tussenlagen + wat de overlay al heeft (ondoorzichtig);
//   2. gemengd  = de annotatie met haar mengmodus over `achter` getekend;
//   3. vorm     = de annotatie gewoon (source-over) op leeg, voor haar dekking α;
//   4. bijdrage = (gemengd − (1−α)·achter) / α met dekking α.
// Die bijdrage met gewoon 'source-over' op de overlay levert boven de pagina
// precies `gemengd` op (zie mengBijdrage). Waar de annotatie niets tekent
// (α = 0) blijft de overlay ongemoeid; de pagina zelf wordt dus nooit op de
// overlay gekopieerd en een latere paginarender kan niet "achterlopen" buiten
// de annotatie.

/** Grens op het aantal pixels per uitlezing (ruim een 4K-scherm). */
const MAX_PIXELS = 3840 * 2400;

/**
 * De bijdrage van een gemengde annotatie aan een doorzichtige overlay.
 * Alle arrays zijn RGBA, 8 bit, niet-voorvermenigvuldigd (zoals ImageData).
 * `uit` mag dezelfde array zijn als `vorm`.
 *
 * @param {Uint8ClampedArray} achter  wat het scherm zonder de annotatie toont (α 255)
 * @param {Uint8ClampedArray} gemengd hetzelfde met de annotatie erover gemengd (α 255)
 * @param {Uint8ClampedArray} vorm    de annotatie gewoon getekend op leeg (alleen α telt)
 * @param {Uint8ClampedArray} uit
 */
export function mengBijdrage(achter, gemengd, vorm, uit) {
  for (let i = 0; i < vorm.length; i += 4) {
    const a = vorm[i + 3];
    if (a === 0) {
      uit[i] = 0; uit[i + 1] = 0; uit[i + 2] = 0; uit[i + 3] = 0;
      continue;
    }
    const rest = 1 - a / 255;
    const k = 255 / a;
    for (let c = 0; c < 3; c++) {
      // Voorvermenigvuldigde bijdrage (schaal 0..255): F − (1−α)·achter ∈ [0, a].
      let p = gemengd[i + c] - rest * achter[i + c];
      if (p < 0) p = 0;
      else if (p > a) p = a;
      uit[i + c] = p * k;
    }
    uit[i + 3] = a;
  }
}

const _klad = [null, null, null];
function kladCtx(nr, w, h) {
  let c = _klad[nr];
  if (!c) {
    const canvas = document.createElement('canvas');
    c = canvas.getContext('2d', { willReadFrequently: true });
    if (!c) return null;
    _klad[nr] = c;
  }
  if (c.canvas.width !== w || c.canvas.height !== h) {
    c.canvas.width = w;
    c.canvas.height = h;
  } else {
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.clearRect(0, 0, w, h);
  }
  c.globalAlpha = 1;
  c.globalCompositeOperation = 'source-over';
  return c;
}

/** De omhullende (device-pixels van het canvas) van een rechthoek onder matrix m. */
function deviceOmhullende(m, r, marge) {
  const hoeken = [
    [r.x - marge, r.y - marge], [r.x + r.width + marge, r.y - marge],
    [r.x - marge, r.y + r.height + marge], [r.x + r.width + marge, r.y + r.height + marge],
  ].map(([x, y]) => [m.a * x + m.c * y + m.e, m.b * x + m.d * y + m.f]);
  const xs = hoeken.map((h) => h[0]);
  const ys = hoeken.map((h) => h[1]);
  return { x0: Math.min(...xs), y0: Math.min(...ys), x1: Math.max(...xs), y1: Math.max(...ys) };
}

// Reading back a page canvas waits for the GPU: about 7 ms a time, whatever the
// size of the piece. A page with thirty highlights did that thirty times on
// every redraw. A pass (one redraw of one page) reads the background once and
// lets each blended annotation carry its result on in that copy.
const MAX_LEZINGEN = 3;

/**
 * One redraw of one overlay with its blended annotations.
 * @param {() => Array<{x:number,y:number,width:number,height:number}|null>} grenzen
 *   bounds (user space) of the blended annotations of this pass; a null means
 *   unknown bounds and makes the copy cover the whole overlay
 */
export function maakMengDoorloop(grenzen) {
  return { grenzen, ctx: null, x: 0, y: 0, w: 0, h: 0, vers: false, lezingen: 0, uit: false };
}

/** Something else was drawn on the overlay or a layer: the copy is out of date. */
export function mengDoorloopVerouderd(doorloop) {
  if (doorloop) doorloop.vers = false;
}

// Bring the copy up to date. False when this annotation has to read for itself.
function leesAchtergrond(d, m, W, H, marge, vak, tekenAchter, grens) {
  const past = () => vak.x0 >= d.x && vak.y0 >= d.y && vak.x1 <= d.x + d.w && vak.y1 <= d.y + d.h;
  if (d.vers && past()) return true;
  if (d.uit || d.lezingen >= MAX_LEZINGEN) return false;
  let x0 = vak.x0, y0 = vak.y0, x1 = vak.x1, y1 = vak.y1;
  for (const g of d.grenzen?.() || []) {
    if (!g || ![g.x, g.y, g.width, g.height].every(Number.isFinite)) { x0 = 0; y0 = 0; x1 = W; y1 = H; break; }
    const o = deviceOmhullende(m, g, marge);
    if (o.x1 < 0 || o.y1 < 0 || o.x0 > W || o.y0 > H) continue;
    x0 = Math.min(x0, Math.floor(o.x0) - 2); y0 = Math.min(y0, Math.floor(o.y0) - 2);
    x1 = Math.max(x1, Math.ceil(o.x1) + 2); y1 = Math.max(y1, Math.ceil(o.y1) + 2);
  }
  x0 = Math.max(0, x0); y0 = Math.max(0, y0); x1 = Math.min(W, x1); y1 = Math.min(H, y1);
  const w = x1 - x0, h = y1 - y0;
  if (!(w > 0 && h > 0) || w * h > grens) { d.uit = true; return false; }
  const c = kladCtx(2, w, h);
  if (!c) { d.uit = true; return false; }
  tekenAchter(c, x0, y0, w, h);
  d.lezingen++;
  Object.assign(d, { ctx: c, x: x0, y: y0, w, h, vers: true });
  return past();
}

/**
 * Teken een annotatie met mengmodus op een overlay, gemengd met de pagina
 * eronder. Geeft false terug als dat hier niet kan (geen paginacanvas, niet in
 * beeld gemeten, te groot of een canvas dat niet uitgelezen mag worden); de
 * aanroeper tekent dan zelf gewoon.
 *
 * @param {CanvasRenderingContext2D} ctx overlay, met de transform van de annotatie
 * @param {HTMLCanvasElement|null} paginaCanvas het canvas met de pagina onder ctx.canvas
 * @param {(c: CanvasRenderingContext2D, normaal: boolean) => void} teken tekent
 *   de annotatie op c in de huidige transform; `normaal` = zonder mengmodus
 * @param {{x:number,y:number,width:number,height:number}|null} omhullende in
 *   de gebruikersruimte van ctx (de paginaruimte), of null voor het hele canvas
 * @param {object} [opties]
 * @param {number} [opties.viewportDpr] schermschaal van de enkelpagina-overlay
 * @param {number} [opties.marge] extra rand (gebruikersruimte) rond de omhullende
 * @param {Array<{canvas: HTMLCanvasElement, op: string}>} [opties.tussenlagen]
 *   lagen tussen pagina en overlay met dezelfde maat en plek als de overlay
 *   (de tekstmarkeerlaag, CSS-multiply)
 * @param {object|null} [opties.doorloop] de hertekening waar dit bij hoort
 *   (maakMengDoorloop): leest de achtergrond één keer voor alle annotaties
 */
export function tekenGemengdTegenPagina(ctx, paginaCanvas, teken, omhullende, { marge = 0, tussenlagen = [], viewportDpr = 1, doorloop = null } = {}) {
  const doel = ctx?.canvas;
  if (!doel || !paginaCanvas || typeof doel.getBoundingClientRect !== 'function') return false;
  const W = doel.width;
  const H = doel.height;
  if (!(W > 0 && H > 0 && paginaCanvas.width > 0 && paginaCanvas.height > 0)) return false;
  const or = doel.getBoundingClientRect();
  const pr = paginaCanvas.getBoundingClientRect();
  if (!(or.width > 0 && or.height > 0 && pr.width > 0 && pr.height > 0)) return false;

  const m = ctx.getTransform();
  let bx0 = 0, by0 = 0, bx1 = W, by1 = H;
  if (omhullende && [omhullende.x, omhullende.y, omhullende.width, omhullende.height].every(Number.isFinite)) {
    const d = deviceOmhullende(m, omhullende, marge);
    // Twee pixels extra voor de anti-aliasing aan de rand.
    bx0 = Math.max(0, Math.floor(d.x0) - 2);
    by0 = Math.max(0, Math.floor(d.y0) - 2);
    bx1 = Math.min(W, Math.ceil(d.x1) + 2);
    by1 = Math.min(H, Math.ceil(d.y1) + 2);
  }
  const bw = bx1 - bx0;
  const hoogte = by1 - by0;
  const heelCanvas = bx0 === 0 && by0 === 0 && bx1 === W && by1 === H;

  // Houd de bestaande grens in CSS-pixels voor de viewport. Verwerk de
  // extra apparaatpixels in stroken, zonder een grotere uitleesbuffer.
  if (bw * hoogte > MAX_PIXELS * viewportDpr * viewportDpr) return false;
  // De achtergrond van een vak van de overlay: pagina (via schermpositie, de
  // resoluties verschillen), tussenlagen en wat de overlay al heeft.
  const tekenAchter = (t, x, y, w, h) => {
    t.fillStyle = '#ffffff';
    t.fillRect(0, 0, w, h);
    const kx = or.width / W;
    const ky = or.height / H;
    const px = paginaCanvas.width / pr.width;
    const py = paginaCanvas.height / pr.height;
    t.drawImage(paginaCanvas,
      (or.left + x * kx - pr.left) * px, (or.top + y * ky - pr.top) * py,
      w * kx * px, h * ky * py, 0, 0, w, h);
    for (const laag of tussenlagen) {
      if (!laag?.canvas || laag.canvas.width !== W || laag.canvas.height !== H) continue;
      t.globalCompositeOperation = laag.op || 'source-over';
      t.drawImage(laag.canvas, x, y, w, h, 0, 0, w, h);
    }
    t.globalCompositeOperation = 'source-over';
    t.drawImage(doel, x, y, w, h, 0, 0, w, h);
  };
  let kopie = null;
  try {
    if (doorloop && bw > 0 && hoogte > 0 && leesAchtergrond(doorloop, m, W, H, marge,
      { x0: bx0, y0: by0, x1: bx1, y1: by1 }, tekenAchter, MAX_PIXELS * viewportDpr * viewportDpr)) kopie = doorloop;
  } catch (_) {
    doorloop.uit = true;
    doorloop.vers = false;
  }
  const stap = Math.max(1, Math.floor(MAX_PIXELS / bw));
  let verwerktTot = by0;
  for (let y = by0; bw > 0 && y < by1; y += stap) {
    const bh = Math.min(stap, by1 - y);
    try {
      // 1. Achter: uit de kopie van deze hertekening, of zelf gelezen.
      const t = kladCtx(0, bw, bh);
      const s = kladCtx(1, bw, bh);
      if (!t || !s) break;
      if (kopie) t.drawImage(kopie.ctx.canvas, bx0 - kopie.x, y - kopie.y, bw, bh, 0, 0, bw, bh);
      else tekenAchter(t, bx0, y, bw, bh);
      const achter = t.getImageData(0, 0, bw, bh).data;

      // 2. Gemengd: de annotatie met haar mengmodus over `achter`.
      t.setTransform(m.a, m.b, m.c, m.d, m.e - bx0, m.f - y);
      teken(t, false);
      const beeld = t.getImageData(0, 0, bw, bh);
      const gemengd = beeld.data;

      // 3. Vorm: de dekking van de annotatie.
      s.setTransform(m.a, m.b, m.c, m.d, m.e - bx0, m.f - y);
      teken(s, true);
      const vorm = s.getImageData(0, 0, bw, bh);

      // 4. De bijdrage, met gewoon source-over op de overlay.
      mengBijdrage(achter, gemengd, vorm.data, vorm.data);
      s.setTransform(1, 0, 0, 1, 0, 0);
      s.putImageData(vorm, 0, 0);
      ctx.save();
      try {
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.globalAlpha = 1;
        ctx.globalCompositeOperation = 'source-over';
        ctx.drawImage(s.canvas, 0, 0, bw, bh, bx0, y, bw, bh);
      } finally {
        ctx.restore();
      }
      // De kopie toont nu ook deze annotatie, voor de volgende eroverheen.
      if (kopie) kopie.ctx.putImageData(beeld, bx0 - kopie.x, y - kopie.y);
      else mengDoorloopVerouderd(doorloop);
      verwerktTot = y + bh;
    } catch (_) {
      mengDoorloopVerouderd(doorloop);
      // Bv. een canvas dat niet uitgelezen mag worden: gewoon tekenen.
      break;
    }
  }
  if (bw > 0 && hoogte > 0 && verwerktTot === by0) return false;

  // Wat buiten de (geschatte) omhullende valt — een label, een pijlpunt —
  // gewoon tekenen in plaats van het weg te laten.
  if (!heelCanvas || verwerktTot < by1) {
    const rest = (c, dx, dy, normaal) => {
      c.save();
      try {
        c.setTransform(1, 0, 0, 1, 0, 0);
        c.beginPath();
        c.rect(-dx, -dy, W, H);
        if (bw > 0 && verwerktTot > by0) c.rect(bx0 - dx, by0 - dy, bw, verwerktTot - by0);
        c.clip('evenodd');
        c.setTransform(m.a, m.b, m.c, m.d, m.e - dx, m.f - dy);
        teken(c, normaal);
      } finally {
        c.restore();
      }
    };
    rest(ctx, 0, 0, false);
    // Op de overlay staat hier niets om mee te mengen: in de kopie dus gewoon.
    if (kopie?.vers) rest(kopie.ctx, kopie.x, kopie.y, true);
  }
  return true;
}
