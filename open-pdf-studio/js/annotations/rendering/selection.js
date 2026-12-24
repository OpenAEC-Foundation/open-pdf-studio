import { telSchaal } from '../telling.js';
import { tekenDocument as getActiveDocument } from './document-context.js';
import { HANDLE_SIZE, HANDLE_TYPES } from '../../core/constants.js';
import { heeftEigenDraaipunt } from '../draaipunt.js';
import { state, getAnnotationBounds } from '../../core/state.js';
import { getAnnotationHandles } from '../handles.js';
import { schermSchaal } from '../../pdf/split-view/paneel-weergave.js';
import { getTemplate } from '../../symbols/registry.js';
import { hasCurves, tracePath } from '../curve-path.js';
import { gekozenHoekpunten } from '../../tools/hoekpunt-selectie.js';
import { schaalVak, vakAfstand } from '../contour-bewerken.js';
import { stuurpunten } from '../curve-shape.js';

// Soorten waarvan de schakelaar hieronder alleen het lijntje naar de eigen
// draaigreep tekent.
const DRAAILIJN = new Set(['circle', 'box', 'mask', 'polygon', 'cloud', 'highlight', 'redaction', 'textbox',
  'image', 'stamp', 'signature', 'scaleBar', 'scheduleTable', 'parametricSymbol']);

// Draw selection highlight and handles. Met `grepen: false` alleen de omtrek:
// het gezamenlijke kader om de selectie (#1384) heeft dan de grepen.
export function drawSelectionHandles(ctx, annotation, { grepen = true } = {}) {
  const doc = getActiveDocument();
  const sc = schermSchaal(doc) || 1;
  const isEditingContour = annotation && annotation.type === 'filledArea' &&
    state.editingContour === annotation.id;

  // Draw rotation indicator lines (no dashed outlines)
  ctx.strokeStyle = '#22c55e';
  ctx.setLineDash([]);
  ctx.lineWidth = 1 / sc;

  switch (grepen || !DRAAILIJN.has(annotation.type) ? annotation.type : null) {
    case 'textHighlight':
    case 'textStrikethrough':
    case 'textUnderline':
    case 'textSquiggly':
    case 'caret': {
      // Draw per-rect outlines instead of bounding-box indicator
      // (a caret, #508, has no rects: its own box)
      ctx.strokeStyle = '#0066cc';
      ctx.lineWidth = 1 / sc;
      ctx.setLineDash([3 / sc, 3 / sc]);
      if (annotation.rects && annotation.rects.length > 0) {
        for (const rect of annotation.rects) {
          ctx.strokeRect(rect.x, rect.y, rect.width, rect.height);
        }
      } else {
        ctx.strokeRect(annotation.x, annotation.y, annotation.width, annotation.height);
      }
      ctx.setLineDash([]);
      return; // Skip handle drawing — text markups have no handles
    }
    case 'circle': {
      const selCircW = annotation.width || annotation.radius * 2;
      const selCircH = annotation.height || annotation.radius * 2;
      const selCircX = annotation.x !== undefined ? annotation.x : annotation.centerX - annotation.radius;
      const selCircY = annotation.y !== undefined ? annotation.y : annotation.centerY - annotation.radius;
      ctx.save();
      if (annotation.rotation) {
        const circCenterX = selCircX + selCircW / 2;
        const circCenterY = selCircY + selCircH / 2;
        ctx.translate(circCenterX, circCenterY);
        ctx.rotate(annotation.rotation * Math.PI / 180);
        ctx.translate(-circCenterX, -circCenterY);
      }
      ctx.beginPath();
      ctx.moveTo(selCircX + selCircW/2, selCircY - 2);
      ctx.lineTo(selCircX + selCircW/2, selCircY - 25 / sc);
      ctx.stroke();
      ctx.restore();
      break;
    }
    case 'box':
    case 'mask':
    case 'polygon':
    case 'cloud':
    case 'highlight':
    case 'redaction':
      ctx.save();
      if (annotation.rotation) {
        const boxSelCenterX = annotation.x + annotation.width / 2;
        const boxSelCenterY = annotation.y + annotation.height / 2;
        ctx.translate(boxSelCenterX, boxSelCenterY);
        ctx.rotate(annotation.rotation * Math.PI / 180);
        ctx.translate(-boxSelCenterX, -boxSelCenterY);
      }
      ctx.beginPath();
      ctx.moveTo(annotation.x + annotation.width / 2, annotation.y - 2);
      ctx.lineTo(annotation.x + annotation.width / 2, annotation.y - 25 / sc);
      ctx.stroke();
      ctx.restore();
      break;
    case 'link': {
      // Hyperlink (#953): gestippeld kader om elk vak. Op tekst zonder grepen
      // (alleen verplaatsen), een getrokken vak houdt zijn grepen.
      ctx.save();
      ctx.strokeStyle = '#0066cc';
      ctx.lineWidth = 1 / sc;
      ctx.setLineDash([3 / sc, 3 / sc]);
      const regels = Array.isArray(annotation.rects) && annotation.rects.length > 0;
      for (const r of (regels ? annotation.rects : [annotation])) {
        ctx.strokeRect(r.x, r.y, r.width, r.height);
      }
      ctx.restore();
      if (regels) return;
      break;
    }
    case 'comment':
      // No selection indicators — fixed-size icon, move only
      break;
    case 'fileAttachment':
      // Bijlage-annotatie (#376): gestippeld kader om het pictogram.
      ctx.save();
      ctx.setLineDash([3 / sc, 3 / sc]);
      ctx.lineWidth = 1 / sc;
      ctx.strokeRect(annotation.x - 2 / sc, annotation.y - 2 / sc,
        (annotation.width || 24) + 4 / sc, (annotation.height || 24) + 4 / sc);
      ctx.restore();
      break;
    case 'count':
      // Telelement: gestippelde ring om de marker zodat de selectie zichtbaar is.
      ctx.save();
      ctx.setLineDash([3 / sc, 3 / sc]);
      ctx.lineWidth = 1 / sc;
      ctx.beginPath();
      ctx.arc(annotation.x, annotation.y, 14 * telSchaal(annotation), 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
      break;
    case 'textbox': {
      const selTbWidth = annotation.width || 150;
      const selTbHeight = annotation.height || 50;
      ctx.save();
      if (annotation.rotation) {
        const tbSelCenterX = annotation.x + selTbWidth / 2;
        const tbSelCenterY = annotation.y + selTbHeight / 2;
        ctx.translate(tbSelCenterX, tbSelCenterY);
        ctx.rotate(annotation.rotation * Math.PI / 180);
        ctx.translate(-tbSelCenterX, -tbSelCenterY);
      }
      ctx.beginPath();
      ctx.moveTo(annotation.x + selTbWidth / 2, annotation.y - 2);
      ctx.lineTo(annotation.x + selTbWidth / 2, annotation.y - 25 / sc);
      ctx.stroke();
      ctx.restore();
      break;
    }
    case 'image':
    case 'stamp':
    case 'signature':
    case 'scaleBar':
    case 'scheduleTable':
    case 'parametricSymbol':
      ctx.save();
      if (annotation.rotation) {
        const imgCenterX = annotation.x + annotation.width / 2;
        const imgCenterY = annotation.y + annotation.height / 2;
        ctx.translate(imgCenterX, imgCenterY);
        ctx.rotate(annotation.rotation * Math.PI / 180);
        ctx.translate(-imgCenterX, -imgCenterY);
      }
      ctx.beginPath();
      ctx.moveTo(annotation.x + annotation.width/2, annotation.y - 2);
      ctx.lineTo(annotation.x + annotation.width/2, annotation.y - 25 / sc);
      ctx.stroke();
      ctx.restore();
      break;
  }

  // Draw selection border (dashed outline around the annotation)
  // For measureAngle, draw the two rays and arc
  const isMeasureAngle = annotation.type === 'measureAngle' && annotation.point1 && annotation.vertex && annotation.point2;
  // For measureDistance, draw the dimension line shape instead of bounding rect
  const isMeasureDist = annotation.type === 'measureDistance';
  // For point-based annotations, draw the polygon/polyline outline instead of bounding rect
  const isPointBased = ((annotation.type === 'measureArea' || annotation.type === 'measurePerimeter' ||
    annotation.type === 'polyline' || annotation.type === 'cloudPolyline' || annotation.type === 'splineArrow') ||
    (annotation.type === 'filledArea' && isEditingContour)) && annotation.points && annotation.points.length >= 2;
  // Een telmarkering tekent hierboven al haar eigen ring; sinds ze een kader
  // heeft (#934) kwam er anders een vierkantje binnen die ring bij.
  const usesGripOnlySelection = annotation.type === 'line' || annotation.type === 'arrow' || annotation.type === 'wall'
    || annotation.type === 'stavenreeks' || annotation.type === 'count';
  if (isMeasureAngle) {
    ctx.save();
    ctx.strokeStyle = '#0066cc';
    ctx.lineWidth = 1 / sc;
    ctx.setLineDash([3 / sc, 3 / sc]);
    ctx.beginPath();
    ctx.moveTo(annotation.point1.x, annotation.point1.y);
    ctx.lineTo(annotation.vertex.x, annotation.vertex.y);
    ctx.lineTo(annotation.point2.x, annotation.point2.y);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.restore();
  } else if (isMeasureDist) {
    ctx.save();
    ctx.strokeStyle = '#0066cc';
    ctx.lineWidth = 1 / sc;
    ctx.setLineDash([3 / sc, 3 / sc]);
    ctx.beginPath();
    // Leader lines (base points to dimension line)
    const hasLeaders = annotation.leaderStartX !== undefined;
    if (hasLeaders) {
      ctx.moveTo(annotation.leaderStartX, annotation.leaderStartY);
      ctx.lineTo(annotation.startX, annotation.startY);
      ctx.moveTo(annotation.leaderEndX, annotation.leaderEndY);
      ctx.lineTo(annotation.endX, annotation.endY);
    }
    // Dimension line
    ctx.moveTo(annotation.startX, annotation.startY);
    ctx.lineTo(annotation.endX, annotation.endY);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.restore();
  } else if (isPointBased) {
    ctx.save();
    ctx.strokeStyle = isEditingContour ? '#06b6d4' : '#0066cc';
    ctx.lineWidth = (isEditingContour ? 1.5 : 1) / sc;
    ctx.setLineDash([3 / sc, 3 / sc]);
    ctx.beginPath();
    if (annotation.type === 'polyline' && hasCurves(annotation.curves)) {
      // Het selectiekader volgt de krommen (#1169).
      tracePath(ctx, annotation.points, annotation.curves, false);
    } else {
      ctx.moveTo(annotation.points[0].x, annotation.points[0].y);
      for (let i = 1; i < annotation.points.length; i++) {
        ctx.lineTo(annotation.points[i].x, annotation.points[i].y);
      }
    }
    if (annotation.type === 'measureArea' || annotation.type === 'filledArea') ctx.closePath();
    ctx.stroke();
    // Draw hole outlines
    if ((annotation.type === 'measureArea' || annotation.type === 'filledArea') && annotation.holes) {
      for (const hole of annotation.holes) {
        if (hole && hole.length >= 3) {
          ctx.beginPath();
          ctx.moveTo(hole[0].x, hole[0].y);
          for (let i = 1; i < hole.length; i++) {
            ctx.lineTo(hole[i].x, hole[i].y);
          }
          ctx.closePath();
          ctx.stroke();
        }
      }
    }
    ctx.setLineDash([]);
    ctx.restore();
  } else if (!grepen && usesGripOnlySelection && Number.isFinite(annotation.startX) && Number.isFinite(annotation.endX)) {
    // Zonder grepen is aan een lijn niet te zien dat hij geselecteerd is.
    ctx.save();
    ctx.strokeStyle = '#0066cc';
    ctx.lineWidth = 1 / sc;
    ctx.setLineDash([3 / sc, 3 / sc]);
    ctx.beginPath();
    ctx.moveTo(annotation.startX, annotation.startY);
    ctx.lineTo(annotation.endX, annotation.endY);
    ctx.stroke();
    ctx.restore();
  } else if (!usesGripOnlySelection) {
    const bounds = getAnnotationBounds(annotation);
    if (bounds) {
      ctx.save();
      if (annotation.rotation) {
        const bcx = bounds.x + bounds.width / 2;
        const bcy = bounds.y + bounds.height / 2;
        ctx.translate(bcx, bcy);
        ctx.rotate(annotation.rotation * Math.PI / 180);
        ctx.translate(-bcx, -bcy);
      }
      ctx.strokeStyle = '#0066cc';
      ctx.lineWidth = 1 / sc;
      ctx.setLineDash([3 / sc, 3 / sc]);
      ctx.strokeRect(bounds.x, bounds.y, bounds.width, bounds.height);
      ctx.setLineDash([]);
      ctx.restore();
    }
  }

  // Onderdeel van een parametrisch symbool oplichten (gevelelement: de met
  // Tab of een tweede klik geselecteerde stijl of het paneel; lichter het
  // onderdeel onder de aanwijzer). Alleen hier, op het interactieve canvas:
  // de opgeslagen weergave (/AP) tekent geen selectie.
  if (annotation.type === 'parametricSymbol') {
    const _ondTpl = getTemplate(annotation.symbolId);
    if (typeof _ondTpl?.onderdeelVlakken === 'function') {
      let vlakken = [];
      try { vlakken = _ondTpl.onderdeelVlakken(annotation) || []; } catch (_) { vlakken = []; }
      for (const vlak of vlakken) {
        if (!Array.isArray(vlak.punten) || vlak.punten.length < 3) continue;
        const selectie = vlak.soort === 'selectie';
        ctx.save();
        ctx.beginPath();
        ctx.moveTo(vlak.punten[0].x, vlak.punten[0].y);
        for (let i = 1; i < vlak.punten.length; i++) ctx.lineTo(vlak.punten[i].x, vlak.punten[i].y);
        ctx.closePath();
        ctx.fillStyle = selectie ? 'rgba(0, 102, 204, 0.30)' : 'rgba(0, 102, 204, 0.12)';
        ctx.fill();
        ctx.strokeStyle = '#0066cc';
        ctx.lineWidth = (selectie ? 2 : 1) / sc;
        ctx.setLineDash(selectie ? [] : [3 / sc, 2 / sc]);
        ctx.stroke();
        ctx.restore();
      }
    }
  }

  if (!grepen) return;

  // Draw resize/move handles (scale-independent size)
  const scale = schermSchaal(doc) || 1;
  const alleGrepen = getAnnotationHandles(annotation, scale);
  const hs = HANDLE_SIZE / scale;
  const lw = 1 / scale;
  // Het draaipunt als laatste, zodat het vizier zichtbaar blijft als het op
  // een andere greep ligt. Bij een meervoudige selectie geen draaipunt: dat
  // geldt alleen voor het slepen van één vorm, niet voor de groep.
  const enkel = (doc?.selectedAnnotations?.length || 0) <= 1;
  const handles = [
    ...alleGrepen.filter(h => h.type !== HANDLE_TYPES.PIVOT),
    ...(enkel ? alleGrepen.filter(h => h.type === HANDLE_TYPES.PIVOT) : []),
  ];

  // Krommen (#1169): een dunne lijn van elke knoop naar zijn stuurpunten.
  const stuur = stuurpunten(annotation);
  if (stuur.length) {
    ctx.save();
    ctx.strokeStyle = '#0066cc';
    ctx.lineWidth = lw;
    ctx.setLineDash([]);
    ctx.beginPath();
    for (const s of stuur) {
      ctx.moveTo(s.nodeX, s.nodeY);
      ctx.lineTo(s.x, s.y);
    }
    ctx.stroke();
    ctx.restore();
  }

  // Schaalkader (#1383): een dun kader door de grepen buiten de vorm.
  const kader = handles.some(h => h.isScaleBox) ? schaalVak(annotation) : null;
  if (kader) {
    const uit = vakAfstand(annotation, scale);
    ctx.save();
    ctx.translate(kader.x + kader.width / 2, kader.y + kader.height / 2);
    ctx.rotate(kader.rotation * Math.PI / 180);
    ctx.strokeStyle = 'rgba(0, 102, 204, 0.55)';
    ctx.lineWidth = lw;
    ctx.setLineDash([3 * lw, 3 * lw]);
    ctx.strokeRect(-kader.width / 2 - uit, -kader.height / 2 - uit, kader.width + 2 * uit, kader.height + 2 * uit);
    ctx.restore();
  }

  // Aangewezen hoekpunten (#1381): een gevuld blauw blok met witte rand.
  const gekozen = new Set(enkel ? gekozenHoekpunten(annotation) : []);

  handles.forEach(handle => {
    const cx = handle.x + hs / 2;
    const cy = handle.y + hs / 2;

    if (gekozen.size && handle.nodeIndex !== undefined && gekozen.has(`${handle.type}_${handle.nodeIndex}`)) {
      const m = hs * 1.4;
      ctx.save();
      ctx.setLineDash([]);
      ctx.fillStyle = '#0066cc';
      ctx.fillRect(cx - m / 2, cy - m / 2, m, m);
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = lw;
      ctx.strokeRect(cx - m / 2, cy - m / 2, m, m);
      ctx.restore();
      return;
    }

    // Stuurpunt van een kromme (#1169): een rondje, kleiner dan een knoop.
    if (handle.isCurveHandle) {
      ctx.save();
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.arc(cx, cy, hs * 0.38, 0, 2 * Math.PI);
      ctx.fill();
      ctx.strokeStyle = '#0066cc';
      ctx.lineWidth = lw;
      ctx.setLineDash([]);
      ctx.stroke();
      ctx.restore();
      return;
    }

    // Eigen draaipunt (#826): een vizier. Blauw op het midden, oranje als
    // het verplaatst is, rood tijdens het slepen. Wit eronder voor contrast.
    if (handle.type === HANDLE_TYPES.PIVOT) {
      const r = hs * 0.8;
      const arm = r * 1.7;
      const actief = state.isResizing && state.activeHandle === HANDLE_TYPES.PIVOT;
      const kleur = actief ? '#e81123' : (heeftEigenDraaipunt(annotation) ? '#e8590c' : '#0066cc');
      ctx.save();
      for (const [stroke, breedte] of [['#ffffff', 3 * lw], [kleur, 1.5 * lw]]) {
        ctx.strokeStyle = stroke;
        ctx.lineWidth = breedte;
        ctx.beginPath();
        ctx.arc(cx, cy, r, 0, 2 * Math.PI);
        ctx.moveTo(cx - arm, cy); ctx.lineTo(cx + arm, cy);
        ctx.moveTo(cx, cy - arm); ctx.lineTo(cx, cy + arm);
        ctx.stroke();
      }
      ctx.restore();
      return;
    }

    // Draw rotation handle as a circle with rotation icon (green color)
    if (handle.type === HANDLE_TYPES.ROTATE) {
      // Outer circle
      ctx.fillStyle = '#22c55e';
      ctx.beginPath();
      ctx.arc(cx, cy, hs / 2 + lw, 0, 2 * Math.PI);
      ctx.fill();
      // Inner rotation arrow icon
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = lw;
      ctx.beginPath();
      ctx.arc(cx, cy, 3 / scale, -Math.PI * 0.7, Math.PI * 0.5);
      ctx.stroke();
      // Small arrow head
      const as = 2 / scale;
      ctx.beginPath();
      ctx.moveTo(cx - as, cy + as);
      ctx.lineTo(cx - as, cy + as * 2);
      ctx.lineTo(cx - as * 2, cy + as * 1.5);
      ctx.closePath();
      ctx.fillStyle = '#ffffff';
      ctx.fill();
      return;
    }

    // Callout move handle - four-arrow cross shape
    if (handle.type === HANDLE_TYPES.CALLOUT_MOVE) {
      const r = hs * 0.8;
      const a = hs * 0.35;
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, 2 * Math.PI);
      ctx.fill();
      ctx.strokeStyle = '#0066cc';
      ctx.lineWidth = lw;
      ctx.stroke();
      // Draw cross arrows
      ctx.strokeStyle = '#0066cc';
      ctx.lineWidth = lw * 1.2;
      ctx.beginPath();
      ctx.moveTo(cx - a, cy); ctx.lineTo(cx + a, cy);
      ctx.moveTo(cx, cy - a); ctx.lineTo(cx, cy + a);
      ctx.stroke();
      return;
    }

    // Sleepgreep van een zijdemaat (#1529): een open ring om het midden van de
    // tekst, zodat de maat zelf leesbaar blijft.
    if (handle.isEdgeLabel) {
      ctx.strokeStyle = '#f59e0b';
      ctx.lineWidth = lw;
      ctx.setLineDash([2 * lw, 2 * lw]);
      ctx.beginPath();
      ctx.arc(cx, cy, hs * 0.8, 0, 2 * Math.PI);
      ctx.stroke();
      ctx.setLineDash([]);
      return;
    }

    // Label move handle — four-arrow cross shape (orange)
    if (handle.type === HANDLE_TYPES.LABEL_MOVE) {
      const r = hs * 0.8;
      const a = hs * 0.35;
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, 2 * Math.PI);
      ctx.fill();
      ctx.strokeStyle = '#f59e0b';
      ctx.lineWidth = lw;
      ctx.stroke();
      // Draw cross arrows
      ctx.strokeStyle = '#f59e0b';
      ctx.lineWidth = lw * 1.2;
      ctx.beginPath();
      ctx.moveTo(cx - a, cy); ctx.lineTo(cx + a, cy);
      ctx.moveTo(cx, cy - a); ctx.lineTo(cx, cy + a);
      ctx.stroke();
      return;
    }

    // Edge-midpoint handles (only emitted in edit-contour mode) — open circle
    if (handle.isEdgeMid) {
      const r = (handle.w || hs) / 2;
      ctx.save();
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, 2 * Math.PI);
      ctx.fill();
      ctx.strokeStyle = handle.isHole ? '#f59e0b' : '#06b6d4';
      ctx.lineWidth = lw;
      ctx.stroke();
      ctx.restore();
      return;
    }

    // In edit-contour mode, draw vertex handles as filled circles to differentiate
    if (isEditingContour && typeof handle.type === 'string' &&
        (handle.type === HANDLE_TYPES.POLYLINE_NODE ||
         handle.type.startsWith(HANDLE_TYPES.POLYLINE_NODE + '_hole_'))) {
      const r = hs / 2;
      ctx.save();
      ctx.fillStyle = handle.isHole ? '#f59e0b' : '#06b6d4';
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, 2 * Math.PI);
      ctx.fill();
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = lw;
      ctx.stroke();
      ctx.restore();
      return;
    }

    // Hole vertex handles — diamond shape with orange border
    if (handle.isHole) {
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(Math.PI / 4);
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(-hs / 2, -hs / 2, hs, hs);
      ctx.strokeStyle = '#f59e0b';
      ctx.lineWidth = lw;
      ctx.strokeRect(-hs / 2, -hs / 2, hs, hs);
      ctx.restore();
      return;
    }

    // Stramienslotje: vierkante knop met een hangslot. Dicht = het uiteinde
    // schuift mee met de gekoppelde uiteinden; open = los. Rechte hoeken en
    // een hoekige beugel (huisstijl), geen animatie.
    if (handle.isSlotUI) {
      const w = handle.w || hs;
      const h = handle.h || hs;
      const dicht = handle.slot === 'dicht';
      const hover = state.hoverHandle === handle.type;
      ctx.save();
      ctx.fillStyle = hover ? '#cce4f7' : '#ffffff';
      ctx.fillRect(handle.x, handle.y, w, h);
      ctx.strokeStyle = '#0066cc';
      ctx.lineWidth = lw;
      ctx.strokeRect(handle.x, handle.y, w, h);
      // Slotlichaam onder, beugel erboven.
      const bw = w * 0.5, bh = h * 0.32;
      const bx = handle.x + (w - bw) / 2;
      const by = handle.y + h * 0.5;
      ctx.fillStyle = '#0066cc';
      if (dicht) ctx.fillRect(bx, by, bw, bh);
      else ctx.strokeRect(bx, by, bw, bh);
      const sw = bw * 0.64;
      const sx = handle.x + (w - sw) / 2;
      const top = handle.y + h * 0.2;
      ctx.lineWidth = lw * 1.4;
      ctx.beginPath();
      if (dicht) {
        ctx.moveTo(sx, by);
        ctx.lineTo(sx, top);
        ctx.lineTo(sx + sw, top);
        ctx.lineTo(sx + sw, by);
      } else {
        // Open: de beugel staat omhoog, het rechterbeen hangt los.
        const lift = h * 0.12;
        ctx.moveTo(sx, by);
        ctx.lineTo(sx, top - lift);
        ctx.lineTo(sx + sw, top - lift);
        ctx.lineTo(sx + sw, top + h * 0.06);
      }
      ctx.stroke();
      ctx.restore();
      return;
    }

    // Textbox leader UI: + add button (top-right) and × delete button per leader
    if (handle.isLeaderUI) {
      const w = handle.w || hs;
      const h = handle.h || hs;
      ctx.save();
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(handle.x, handle.y, w, h);
      ctx.strokeStyle = '#0066cc';
      ctx.lineWidth = lw;
      ctx.strokeRect(handle.x, handle.y, w, h);
      // Glyph: + for add, × for delete
      const glyphCx = handle.x + w / 2;
      const glyphCy = handle.y + h / 2;
      const r = Math.min(w, h) * 0.3;
      ctx.strokeStyle = handle.type === HANDLE_TYPES.LEADER_ADD ? '#0066cc' : '#c81123';
      ctx.lineWidth = lw * 1.4;
      ctx.beginPath();
      if (handle.type === HANDLE_TYPES.LEADER_ADD) {
        // plus
        ctx.moveTo(glyphCx - r, glyphCy);
        ctx.lineTo(glyphCx + r, glyphCy);
        ctx.moveTo(glyphCx, glyphCy - r);
        ctx.lineTo(glyphCx, glyphCy + r);
      } else {
        // ×
        ctx.moveTo(glyphCx - r, glyphCy - r);
        ctx.lineTo(glyphCx + r, glyphCy + r);
        ctx.moveTo(glyphCx + r, glyphCy - r);
        ctx.lineTo(glyphCx - r, glyphCy + r);
      }
      ctx.stroke();
      ctx.restore();
      return;
    }

    // Textbox leader tip/knee: draw as small square (knee slightly smaller)
    if (handle.isLeaderHandle) {
      const sz = handle.isLeaderKnee ? hs * 0.85 : hs;
      ctx.save();
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(cx - sz / 2, cy - sz / 2, sz, sz);
      ctx.strokeStyle = handle.isLeaderKnee ? '#22c55e' : '#0066cc';
      ctx.lineWidth = lw;
      ctx.strokeRect(cx - sz / 2, cy - sz / 2, sz, sz);
      ctx.restore();
      return;
    }

    // Yellow grip squares (CAD-style grippoints).
    // Hover state: blue. Active (during stretch): red. Default: yellow.
    // Rotated to match annotation orientation. Spec: 6×6 px filled square,
    // #ffd400 default, #3399ff on hover, #e81123 while stretching.
    ctx.save();
    if (annotation.type === 'measureDistance') {
      const mdAngle = Math.atan2(annotation.endY - annotation.startY, annotation.endX - annotation.startX);
      ctx.translate(cx, cy);
      ctx.rotate(mdAngle);
      ctx.translate(-cx, -cy);
    } else if (annotation.rotation) {
      ctx.translate(cx, cy);
      ctx.rotate(annotation.rotation * Math.PI / 180);
      ctx.translate(-cx, -cy);
    }

    const isActive = state.isResizing && state.activeHandle === handle.type;
    const isHover = !isActive && state.hoverHandle === handle.type;
    let fill = '#ffd400';
    if (isActive) fill = '#e81123';
    else if (isHover) fill = '#3399ff';
    ctx.fillStyle = fill;
    ctx.fillRect(cx - hs / 2, cy - hs / 2, hs, hs);
    ctx.strokeStyle = '#000000';
    ctx.lineWidth = lw;
    ctx.strokeRect(cx - hs / 2, cy - hs / 2, hs, hs);
    ctx.restore();
  });
}

