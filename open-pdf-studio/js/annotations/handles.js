import { isGroepGreep, GROEP_VOORVOEGSEL } from './groepsvak.js';
import { boogPunten } from './boog-grepen.js';
import { HANDLE_SIZE, HANDLE_TYPES } from '../core/constants.js';
import { calloutVerticaal } from './callout-draaien.js';
import { kanDraaipunt, heeftEigenDraaipunt, draaipuntLokaal } from './draaipunt.js';
import { annotationCtx } from '../ui/dom-elements.js';
import { state, getActiveDocument } from '../core/state.js';
import { isStramien, stramienAs, slotStatus, UITEINDEN } from './stramien-koppeling.js';
import { getTemplate } from '../symbols/registry.js';
import { twoPointEndpoints } from '../symbols/two-point.js';
import { handleAnchors } from './stavenreeks.js';
import { isPointPolygon } from './polygon-transform.js';
import { isPuntVorm, puntVormVak } from './punt-vorm-draaien.js';
import { betonbalkTagAnchor } from './betonbalk.js';
import { betonbalkHalfWidthPx } from './betonbalk-scale.js';
import { buildSysteemraster, segmentPoint, rotToWorld } from './systeemraster.js';
import { systeemrasterBuildOpts } from './systeemraster-scale.js';
import { spreidMaatgrepen, kiesGreep, MIN_GREEPKADER_PX } from './greep-keuze.js';
import { RECHTHOEK_VORMEN } from './minimummaat.js';
import { isBewerkbareVeelhoek, veelhoekPunten } from './veelhoek-punten.js';
import { padOngedraaid } from './curve-shape.js';
import { vakGrepen, vakGreep, vakAfstand, zijdeMidden, ZIJDE_VERPLAATS_VOORVOEGSEL } from './contour-bewerken.js';
import { vlakZijden, zijdeLabelMidden, ZIJDE_GREEP_VOORVOEGSEL } from './vlak-zijden.js';

// Het schaalkader van een vlak of veelhoek (#1383): acht grepen net buiten de
// vorm, zodat de hoekpunten te pakken blijven.
function _schaalkaderGrepen(annotation, hs, scale, handles) {
  for (const g of vakGrepen(annotation, vakAfstand(annotation, scale))) {
    handles.push({ type: g.type, x: g.x - hs / 2, y: g.y - hs / 2, isScaleBox: true });
  }
}

// Stuurpunten van de krommen van een polylijn of veelhoek (#1169): een greep
// per krom uiteinde, in de ongedraaide ruimte van de vorm (de draaiing van
// een veelhoek komt er aan het eind van getAnnotationHandles overheen).
function _stuurpuntGrepen(annotation, hs, handles) {
  const pad = padOngedraaid(annotation);
  if (!pad || !pad.curves) return;
  const n = pad.points.length;
  pad.curves.forEach((s, i) => {
    if (!s) return;
    const a = pad.points[i], b = pad.points[(i + 1) % n];
    handles.push({ type: `${HANDLE_TYPES.CURVE_HANDLE}_${i}_1`, x: a.x + s.c1x - hs / 2, y: a.y + s.c1y - hs / 2, isCurveHandle: true });
    handles.push({ type: `${HANDLE_TYPES.CURVE_HANDLE}_${i}_2`, x: b.x + s.c2x - hs / 2, y: b.y + s.c2y - hs / 2, isCurveHandle: true });
  });
}

// Het vak waar de acht maatgrepen omheen staan (lokale, ongedraaide ruimte),
// of null voor vormen zonder zo'n vak. Dient voor het uitwijken van de grepen
// bij een vorm die op het scherm maar een paar pixels groot is.
function _maatVak(annotation) {
  if (!annotation) return null;
  if (annotation.type === 'circle') {
    const w = annotation.width || annotation.radius * 2;
    const h = annotation.height || annotation.radius * 2;
    const x = annotation.x !== undefined ? annotation.x : annotation.centerX - annotation.radius;
    const y = annotation.y !== undefined ? annotation.y : annotation.centerY - annotation.radius;
    return { x, y, width: w, height: h };
  }
  if (annotation.type === 'callout') {
    return { x: annotation.x, y: annotation.y, width: annotation.width || 150, height: annotation.height || 50 };
  }
  if (RECHTHOEK_VORMEN.has(annotation.type)) {
    return { x: annotation.x, y: annotation.y, width: annotation.width, height: annotation.height };
  }
  // Plugin-vormen met {x, y, w, h}.
  if (typeof annotation.x === 'number' && typeof annotation.y === 'number'
      && typeof annotation.w === 'number' && typeof annotation.h === 'number') {
    return { x: annotation.x, y: annotation.y, width: annotation.w, height: annotation.h };
  }
  return null;
}

// Slotje bij een uiteinde van een geselecteerde stramienlijn (schermmaat in
// px). Het staat naast de hoekgreep van dat uiteinde, aan de rechterkant van
// een verticale lijn en boven een horizontale; dicht = gekoppeld met de
// uiteinden van de andere stramienlijnen, open = los of te koppelen.
export const STRAMIEN_SLOT_PX = 14;

function _stramienSlotGrepen(annotation, scale, handles) {
  const doc = getActiveDocument();
  const alle = doc?.annotations || [];
  const as = stramienAs(annotation);
  const maat = STRAMIEN_SLOT_PX / scale;
  // Loodrecht op de lijn: lokaal (1,0) bij verticaal en (0,-1) bij
  // horizontaal — beide zijn de lijnrichting 90 graden terug gedraaid.
  const px = as.richting.y, py = -as.richting.x;
  const opzij = Math.max(as.dwars / 2, 12 / scale) + (HANDLE_SIZE / 2 + 4) / scale + maat / 2;
  for (const eind of UITEINDEN) {
    const status = slotStatus(alle, annotation, eind);
    if (!status) continue;
    const tip = as[eind];
    handles.push({
      type: `stramien_slot_${eind}`,
      x: tip.x + px * opzij - maat / 2,
      y: tip.y + py * opzij - maat / 2,
      w: maat,
      h: maat,
      isSlotUI: true,
      slot: status,
      eind,
    });
  }
}

// Rotate a point around a center point
function rotatePoint(x, y, centerX, centerY, rotationDegrees) {
  if (!rotationDegrees) return { x, y };

  const radians = rotationDegrees * Math.PI / 180;
  const cos = Math.cos(radians);
  const sin = Math.sin(radians);

  // Translate to origin, rotate, translate back
  const dx = x - centerX;
  const dy = y - centerY;

  return {
    x: centerX + dx * cos - dy * sin,
    y: centerY + dx * sin + dy * cos
  };
}

// Get the center point for an annotation
function getAnnotationCenter(annotation) {
  switch (annotation.type) {
    case 'box':
    case 'mask':
    case 'highlight':
    case 'polygon':
    case 'cloud':
    case 'textbox':
    case 'image':
    case 'stamp':
    case 'signature':
    case 'scaleBar':
    case 'scheduleTable':
    case 'redaction':
    case 'link':
    case 'parametricSymbol':
    case 'vectorSnippet':
      return {
        x: annotation.x + annotation.width / 2,
        y: annotation.y + annotation.height / 2
      };
    case 'circle':
      const w = annotation.width || annotation.radius * 2;
      const h = annotation.height || annotation.radius * 2;
      const cx = annotation.x !== undefined ? annotation.x : annotation.centerX - annotation.radius;
      const cy = annotation.y !== undefined ? annotation.y : annotation.centerY - annotation.radius;
      return {
        x: cx + w / 2,
        y: cy + h / 2
      };
    case 'count':
      return { x: annotation.x, y: annotation.y };
    case 'comment':
    case 'fileAttachment':
      const cw = annotation.width || 24;
      const ch = annotation.height || 24;
      return {
        x: annotation.x + cw / 2,
        y: annotation.y + ch / 2
      };
    case 'textHighlight':
    case 'textStrikethrough':
    case 'textUnderline':
    case 'caret':
      return {
        x: annotation.x + annotation.width / 2,
        y: annotation.y + annotation.height / 2
      };
    default:
      return null;
  }
}

// Waar een punt uit de lokale (ongedraaide) ruimte van de vorm op het scherm
// staat: om het midden gedraaid, precies zoals getAnnotationHandles hieronder
// de grepen draait. Zonder rotatie of zonder draaipunt (vormen die niet
// meedraaien) komt het punt ongewijzigd terug. Het slepen van een greep
// (greep-strek.js) rekent er snap en meetlijn mee vanaf de greep die je ziet.
export function greepOpScherm(annotation, x, y) {
  if (!annotation || !annotation.rotation) return { x, y };
  const center = getAnnotationCenter(annotation);
  if (!center) return { x, y };
  return rotatePoint(x, y, center.x, center.y, annotation.rotation);
}

// Eigen draaipunt (#826): een vizier op het draaipunt, standaard het midden.
// Lokaal (ongedraaid) geplaatst; draait in getAnnotationHandles mee met het
// vak. Vooraan in de lijst: ligt het draaipunt precies op een andere greep,
// dan blijft het te pakken (bij gelijke afstand wint de eerste). Staat het in
// het midden, dan vervalt de verplaatsgreep daar: die lag er precies onder en
// zou altijd winnen. De vorm blijft verplaatsbaar aan zijn lijf of rand; is
// het draaipunt verplaatst, dan staat de verplaatsgreep weer in het midden.
// Een piepkleine vorm op het scherm krijgt geen standaard-draaipunt: het vizier
// zou de hele vorm bedekken, zodat slepen aan de vorm niet meer verplaatst
// (zie greep-keuze.js). Inzoomen maakt het weer bereikbaar.
function _draaipuntGreep(annotation, hs, handles, scale) {
  // Vergrendeld: niet draaien of schalen, dus ook geen draaipunt om te zetten.
  if (!kanDraaipunt(annotation) || annotation.locked) return;
  const eigen = heeftEigenDraaipunt(annotation);
  const schermMaat = Math.max(annotation.width, annotation.height) * scale;
  if (!eigen && schermMaat < MIN_GREEPKADER_PX) return;
  if (!eigen) {
    for (let i = handles.length - 1; i >= 0; i--) {
      const t = handles[i].type;
      if (t === HANDLE_TYPES.RECT_CENTER || t === HANDLE_TYPES.CIRCLE_CENTER) handles.splice(i, 1);
    }
  }
  const dp = draaipuntLokaal(annotation);
  handles.unshift({ type: HANDLE_TYPES.PIVOT, x: dp.x - hs / 2, y: dp.y - hs / 2, isPivot: true });
}

// Get handles for an annotation based on its type
// scale parameter ensures handles stay the same screen size at any zoom level
export function getAnnotationHandles(annotation, scale = 1) {
  const handles = [];
  const hs = HANDLE_SIZE / scale;

  // Veelhoek met eigen hoekpunten (#622): een greep op elk hoekpunt (slepen
  // verschuift dat hoekpunt), de verplaatsgreep in het midden en de
  // draaigreep. Geen maatgrepen op het vak: die zouden op de hoekpunten
  // vallen die op de rand van het vak liggen. Ongedraaid geplaatst; de
  // draaiing hieronder zet ze waar het scherm de hoekpunten tekent.
  if (isBewerkbareVeelhoek(annotation)) {
    veelhoekPunten(annotation).forEach((p, i) => {
      handles.push({ type: HANDLE_TYPES.POLYLINE_NODE, x: p.x - hs/2, y: p.y - hs/2, nodeIndex: i });
    });
    _stuurpuntGrepen(annotation, hs, handles);
    handles.push({
      type: HANDLE_TYPES.RECT_CENTER,
      x: annotation.x + annotation.width/2 - hs/2,
      y: annotation.y + annotation.height/2 - hs/2,
      isGrip: true,
      isCenterGrip: true,
    });
    _schaalkaderGrepen(annotation, hs, scale, handles);
    handles.push({ type: HANDLE_TYPES.ROTATE, x: annotation.x + annotation.width/2 - hs/2, y: annotation.y - 25 / scale - hs/2 });
  } else switch (annotation.type) {
    case 'box':
    case 'mask':
    case 'highlight':
    case 'polygon':
    case 'cloud':
    case 'textbox':
      // Corner handles
      handles.push({ type: HANDLE_TYPES.TOP_LEFT, x: annotation.x - hs/2, y: annotation.y - hs/2 });
      handles.push({ type: HANDLE_TYPES.TOP_RIGHT, x: annotation.x + annotation.width - hs/2, y: annotation.y - hs/2 });
      handles.push({ type: HANDLE_TYPES.BOTTOM_LEFT, x: annotation.x - hs/2, y: annotation.y + annotation.height - hs/2 });
      handles.push({ type: HANDLE_TYPES.BOTTOM_RIGHT, x: annotation.x + annotation.width - hs/2, y: annotation.y + annotation.height - hs/2 });
      // Edge handles
      handles.push({ type: HANDLE_TYPES.TOP, x: annotation.x + annotation.width/2 - hs/2, y: annotation.y - hs/2 });
      handles.push({ type: HANDLE_TYPES.BOTTOM, x: annotation.x + annotation.width/2 - hs/2, y: annotation.y + annotation.height - hs/2 });
      handles.push({ type: HANDLE_TYPES.LEFT, x: annotation.x - hs/2, y: annotation.y + annotation.height/2 - hs/2 });
      handles.push({ type: HANDLE_TYPES.RIGHT, x: annotation.x + annotation.width - hs/2, y: annotation.y + annotation.height/2 - hs/2 });
      // Center grip → move whole shape
      handles.push({
        type: HANDLE_TYPES.RECT_CENTER,
        x: annotation.x + annotation.width/2 - hs/2,
        y: annotation.y + annotation.height/2 - hs/2,
        isGrip: true,
        isCenterGrip: true,
      });
      // Rotation handle (above the shape)
      handles.push({ type: HANDLE_TYPES.ROTATE, x: annotation.x + annotation.width/2 - hs/2, y: annotation.y - 25 / scale - hs/2 });

      break;

    case 'callout':
      // Corner handles for the text box
      const coW = annotation.width || 150;
      const coH = annotation.height || 50;
      handles.push({ type: HANDLE_TYPES.TOP_LEFT, x: annotation.x - hs/2, y: annotation.y - hs/2 });
      handles.push({ type: HANDLE_TYPES.TOP_RIGHT, x: annotation.x + coW - hs/2, y: annotation.y - hs/2 });
      handles.push({ type: HANDLE_TYPES.BOTTOM_LEFT, x: annotation.x - hs/2, y: annotation.y + coH - hs/2 });
      handles.push({ type: HANDLE_TYPES.BOTTOM_RIGHT, x: annotation.x + coW - hs/2, y: annotation.y + coH - hs/2 });
      // Move-all handle at center of box
      handles.push({ type: HANDLE_TYPES.CALLOUT_MOVE, x: annotation.x + coW / 2 - hs/2, y: annotation.y + coH / 2 - hs/2 });
      // Callout arrow handle
      const arrowX = annotation.arrowX !== undefined ? annotation.arrowX : annotation.x - 60;
      const arrowY = annotation.arrowY !== undefined ? annotation.arrowY : annotation.y + coH;
      handles.push({ type: HANDLE_TYPES.CALLOUT_ARROW, x: arrowX - hs/2, y: arrowY - hs/2 });
      // Knee point handle
      const kneeX = annotation.kneeX !== undefined ? annotation.kneeX : annotation.x - 30;
      const kneeY = annotation.kneeY !== undefined ? annotation.kneeY : annotation.y + coH / 2;
      handles.push({ type: HANDLE_TYPES.CALLOUT_KNEE, x: kneeX - hs/2, y: kneeY - hs/2 });
      break;

    case 'circle':
      // Ellipse uses same handles as box (corner and edge handles)
      const circW = annotation.width || annotation.radius * 2;
      const circH = annotation.height || annotation.radius * 2;
      const circX = annotation.x !== undefined ? annotation.x : annotation.centerX - annotation.radius;
      const circY = annotation.y !== undefined ? annotation.y : annotation.centerY - annotation.radius;
      // Corner handles
      handles.push({ type: HANDLE_TYPES.TOP_LEFT, x: circX - hs/2, y: circY - hs/2 });
      handles.push({ type: HANDLE_TYPES.TOP_RIGHT, x: circX + circW - hs/2, y: circY - hs/2 });
      handles.push({ type: HANDLE_TYPES.BOTTOM_LEFT, x: circX - hs/2, y: circY + circH - hs/2 });
      handles.push({ type: HANDLE_TYPES.BOTTOM_RIGHT, x: circX + circW - hs/2, y: circY + circH - hs/2 });
      // Edge handles
      handles.push({ type: HANDLE_TYPES.TOP, x: circX + circW/2 - hs/2, y: circY - hs/2 });
      handles.push({ type: HANDLE_TYPES.BOTTOM, x: circX + circW/2 - hs/2, y: circY + circH - hs/2 });
      handles.push({ type: HANDLE_TYPES.LEFT, x: circX - hs/2, y: circY + circH/2 - hs/2 });
      handles.push({ type: HANDLE_TYPES.RIGHT, x: circX + circW - hs/2, y: circY + circH/2 - hs/2 });
      // Center grip → move whole circle
      handles.push({
        type: HANDLE_TYPES.CIRCLE_CENTER,
        x: circX + circW/2 - hs/2,
        y: circY + circH/2 - hs/2,
        isGrip: true,
        isCenterGrip: true,
      });
      // Rotation handle (above the shape)
      handles.push({ type: HANDLE_TYPES.ROTATE, x: circX + circW/2 - hs/2, y: circY - 25 / scale - hs/2 });
      break;

    case 'stavenreeks': {
      // De grijppunten zitten op de WAPENINGSPUNTEN (de staven), niet op de
      // uiteinden van de aanhaallijn: dat is wat de gebruiker ziet en wil
      // vastpakken. handleAnchors() levert het punt bij het lijn-startpunt,
      // het punt bij het lijn-eindpunt en het midden daartussen. Het slepen
      // rekent in transforms.js terug naar het bijbehorende lijn-uiteinde.
      const sr = handleAnchors(annotation);
      handles.push({ type: HANDLE_TYPES.LINE_START, x: sr.start.x - hs/2, y: sr.start.y - hs/2, isGrip: true });
      handles.push({ type: HANDLE_TYPES.LINE_END, x: sr.end.x - hs/2, y: sr.end.y - hs/2, isGrip: true });
      handles.push({
        type: HANDLE_TYPES.LINE_MID,
        x: sr.mid.x - hs/2,
        y: sr.mid.y - hs/2,
        isGrip: true,
        isCenterGrip: true,
      });
      break;
    }

    case 'wall':
    case 'betonbalk':
    case 'line':
      // Endpoint handles + midpoint grip (move whole line)
      handles.push({ type: HANDLE_TYPES.LINE_START, x: annotation.startX - hs/2, y: annotation.startY - hs/2, isGrip: true });
      handles.push({ type: HANDLE_TYPES.LINE_END, x: annotation.endX - hs/2, y: annotation.endY - hs/2, isGrip: true });
      handles.push({
        type: HANDLE_TYPES.LINE_MID,
        x: (annotation.startX + annotation.endX)/2 - hs/2,
        y: (annotation.startY + annotation.endY)/2 - hs/2,
        isGrip: true,
        isCenterGrip: true,
      });
      // Betonbalk-tag: eigen grippunt op de tag zodat die vrij te verslepen
      // is (tagOffsetX/Y) zonder de balk zelf te bewegen. Het anker komt uit
      // dezelfde helper als de tekenroutine, dus de grip ligt exact op de
      // getekende tekst.
      if (annotation.type === 'betonbalk' && annotation.tagTonen === true) {
        const bbTag = betonbalkTagAnchor(annotation, betonbalkHalfWidthPx(annotation));
        if (bbTag) {
          handles.push({ type: 'betonbalk_tag', x: bbTag.x - hs/2, y: bbTag.y - hs/2, isGrip: true });
        }
      }
      break;

    case 'arc':
    case 'spline': {
      // Vormgrepen (#1622): begin, midden en eind van een boog, de
      // stuurpunten van een spline. Verplaatsen gaat via de lijn zelf.
      const punten = annotation.type === 'arc' ? boogPunten(annotation) : (annotation.controlPoints || []);
      punten.forEach((p, i) => {
        handles.push({ type: HANDLE_TYPES.POLYLINE_NODE, x: p.x - hs/2, y: p.y - hs/2, nodeIndex: i });
      });
      break;
    }

    case 'arrow':
      // Arrow uses same endpoint handles as line + midpoint grip
      handles.push({ type: HANDLE_TYPES.LINE_START, x: annotation.startX - hs/2, y: annotation.startY - hs/2, isGrip: true });
      handles.push({ type: HANDLE_TYPES.LINE_END, x: annotation.endX - hs/2, y: annotation.endY - hs/2, isGrip: true });
      handles.push({
        type: HANDLE_TYPES.LINE_MID,
        x: (annotation.startX + annotation.endX)/2 - hs/2,
        y: (annotation.startY + annotation.endY)/2 - hs/2,
        isGrip: true,
        isCenterGrip: true,
      });
      break;

    case 'measureDistance':
      // Dimension line endpoints
      handles.push({ type: HANDLE_TYPES.LINE_START, x: annotation.startX - hs/2, y: annotation.startY - hs/2 });
      handles.push({ type: HANDLE_TYPES.LINE_END, x: annotation.endX - hs/2, y: annotation.endY - hs/2 });
      // Extension line tip handles (if extension lines exist)
      if (annotation.leaderStartX !== undefined) {
        handles.push({ type: HANDLE_TYPES.LEADER_START, x: annotation.leaderStartX - hs/2, y: annotation.leaderStartY - hs/2 });
      }
      if (annotation.leaderEndX !== undefined) {
        handles.push({ type: HANDLE_TYPES.LEADER_END, x: annotation.leaderEndX - hs/2, y: annotation.leaderEndY - hs/2 });
      }
      // Text drag handle at the label anchor (dimension-line midpoint +
      // optional textOffset) — lets the measurement text be placed off-line.
      if (annotation.measureShowLabel !== false && annotation.measureText) {
        const mdlx = (annotation.startX + annotation.endX) / 2 + (annotation.textOffsetX || 0);
        const mdly = (annotation.startY + annotation.endY) / 2 + (annotation.textOffsetY || 0);
        handles.push({ type: HANDLE_TYPES.LABEL_MOVE, x: mdlx - hs/2, y: mdly - hs/2 });
      }
      break;

    case 'measureAngle':
      if (annotation.point1 && annotation.vertex && annotation.point2) {
        handles.push({ type: HANDLE_TYPES.POLYLINE_NODE, x: annotation.point1.x - hs/2, y: annotation.point1.y - hs/2, nodeIndex: 0 });
        handles.push({ type: HANDLE_TYPES.POLYLINE_NODE, x: annotation.vertex.x - hs/2, y: annotation.vertex.y - hs/2, nodeIndex: 1 });
        handles.push({ type: HANDLE_TYPES.POLYLINE_NODE, x: annotation.point2.x - hs/2, y: annotation.point2.y - hs/2, nodeIndex: 2 });
      }
      break;

    case 'comment':
    case 'fileAttachment':
    case 'count':
      // No resize/rotation handles — fixed-size marker, move only
      break;

    case 'text':
      // Calculate text bounds
      if (annotationCtx) {
        annotationCtx.font = `${annotation.fontSize || 16}px Arial`;
        const textWidth = annotationCtx.measureText(annotation.text).width;
        const textHeight = annotation.fontSize || 16;
        handles.push({ type: HANDLE_TYPES.TOP_LEFT, x: annotation.x - hs/2, y: annotation.y - textHeight - hs/2 });
        handles.push({ type: HANDLE_TYPES.TOP_RIGHT, x: annotation.x + textWidth - hs/2, y: annotation.y - textHeight - hs/2 });
        handles.push({ type: HANDLE_TYPES.BOTTOM_LEFT, x: annotation.x - hs/2, y: annotation.y - hs/2 });
        handles.push({ type: HANDLE_TYPES.BOTTOM_RIGHT, x: annotation.x + textWidth - hs/2, y: annotation.y - hs/2 });
      }
      break;

    case 'draw':
      // For freehand, show bounding box handles
      if (annotation.path && annotation.path.length > 0) {
        const minX = Math.min(...annotation.path.map(p => p.x));
        const minY = Math.min(...annotation.path.map(p => p.y));
        const maxX = Math.max(...annotation.path.map(p => p.x));
        const maxY = Math.max(...annotation.path.map(p => p.y));
        handles.push({ type: HANDLE_TYPES.TOP_LEFT, x: minX - hs/2, y: minY - hs/2 });
        handles.push({ type: HANDLE_TYPES.TOP_RIGHT, x: maxX - hs/2, y: minY - hs/2 });
        handles.push({ type: HANDLE_TYPES.BOTTOM_LEFT, x: minX - hs/2, y: maxY - hs/2 });
        handles.push({ type: HANDLE_TYPES.BOTTOM_RIGHT, x: maxX - hs/2, y: maxY - hs/2 });
        // Rotation handle above the strokes: turns the points themselves
        if (isPuntVorm(annotation)) {
          const dv = puntVormVak(annotation);
          handles.push({ type: HANDLE_TYPES.ROTATE, x: dv.cx - hs/2, y: dv.minY - 25 / scale - hs/2 });
        }
      }
      break;

    case 'systeemraster':
      // Contour-nodes + oorsprongsgrip: de rasteroorsprong (eerste
      // rasterkruising) is een eigen grippunt waarmee je het raster binnen
      // de contour verschuift (originXMm/originYMm) zonder de contour zelf
      // te bewegen. Het anker komt uit dezelfde geometrie als de rendering.
      if (annotation.points && annotation.points.length > 0) {
        annotation.points.forEach((p, i) => {
          handles.push({ type: HANDLE_TYPES.POLYLINE_NODE, x: p.x - hs/2, y: p.y - hs/2, nodeIndex: i });
        });
      }
      {
        const srgGeom = buildSysteemraster(annotation, systeemrasterBuildOpts(annotation));
        if (srgGeom) {
          handles.push({
            type: 'systeemraster_origin',
            x: srgGeom.originGrip.x - hs/2,
            y: srgGeom.originGrip.y - hs/2,
            isGrip: true,
          });
          // Hoekgrip: op de (gedraaide) raster-x-as — slepen draait het
          // raster om het contour-midden (rasterHoek).
          if (srgGeom.hoekGrip) {
            handles.push({
              type: 'systeemraster_hoek',
              x: srgGeom.hoekGrip.x - hs/2,
              y: srgGeom.hoekGrip.y - hs/2,
              isGrip: true,
            });
          }
          // Sparing-grips: middelpunt van elke sparing (rasterruimte →
          // wereld) — slepen verplaatst de sparing (xMm/yMm).
          for (const sp of srgGeom.sparingen || []) {
            const c = rotToWorld(srgGeom.rot,
              { x: sp.x + sp.w / 2, y: sp.y + sp.h / 2 });
            handles.push({
              type: `systeemraster_sparing_${sp.id}`,
              x: c.x - hs/2,
              y: c.y - hs/2,
              isGrip: true,
            });
          }
          // Middengrip per contoursegment: verslepen buigt het segment
          // (recht ↔ boog, boogdiepte = sleepafstand loodrecht op de koorde;
          // terugslepen naar de koorde maakt het weer recht). Segment s loopt
          // van node s naar node s+1; de boogdata staat op het EINDpunt.
          // Op ann.points (niet geom.nodes) zodat de segment-index één-op-één
          // bij de node-grips en bij transforms.js past.
          const srgNodes = annotation.points || [];
          for (let s = 0; s < srgNodes.length; s++) {
            const mid = segmentPoint(srgNodes, s, 0.5);
            handles.push({
              type: `systeemraster_seg_${s}`,
              x: mid.x - hs/2,
              y: mid.y - hs/2,
              isGrip: true,
            });
          }
        }
      }
      break;

    case 'polyline':
    case 'splineArrow':
    case 'cloudPolyline':
    case 'measureArea':
    case 'measurePerimeter':
    case 'filledArea':
      // Per-node handles for polyline
      if (annotation.points && annotation.points.length > 0) {
        annotation.points.forEach((p, i) => {
          handles.push({ type: HANDLE_TYPES.POLYLINE_NODE, x: p.x - hs/2, y: p.y - hs/2, nodeIndex: i });
        });
      }
      // Stuurpunten van krommen (#1169).
      if (annotation.type === 'polyline') _stuurpuntGrepen(annotation, hs, handles);
      else _schaalkaderGrepen(annotation, hs, scale, handles);
      // Free-angle rotate handle above closed area polygons (drag to rotate)
      if (isPointPolygon(annotation) && annotation.height != null) {
        const op = Math.max(25 / scale, vakAfstand(annotation, scale) + 13 / scale);
        handles.push({ type: HANDLE_TYPES.ROTATE, x: annotation.x + annotation.width/2 - hs/2, y: annotation.y - op - hs/2 });
      }
      // Same for a polyline: the handle turns its points about the box centre
      if (annotation.type === 'polyline' && isPuntVorm(annotation)) {
        const pv = puntVormVak(annotation);
        handles.push({ type: HANDLE_TYPES.ROTATE, x: pv.cx - hs/2, y: pv.minY - 25 / scale - hs/2 });
        // Slepen aan een zijde verschuift die zijde (#1380); het midden
        // verplaatst de hele lijn.
        handles.push({ type: HANDLE_TYPES.RECT_CENTER, x: pv.cx - hs/2, y: pv.cy - hs/2, isGrip: true, isCenterGrip: true });
      }
      // Per-node handles for holes in measureArea / filledArea
      if ((annotation.type === 'measureArea' || annotation.type === 'filledArea') && annotation.holes && annotation.holes.length > 0) {
        annotation.holes.forEach((hole, holeIdx) => {
          if (!hole) return;
          hole.forEach((p, nodeIdx) => {
            handles.push({ type: `${HANDLE_TYPES.POLYLINE_NODE}_hole_${holeIdx}`, x: p.x - hs/2, y: p.y - hs/2, nodeIndex: nodeIdx, isHole: true });
          });
        });
      }
      // Edge-midpoint handles only in edit-contour mode for filledArea
      if (annotation.type === 'filledArea' && state?.editingContour === annotation.id) {
        const ehs = (HANDLE_SIZE - 2) / scale; // slightly smaller open circle visual
        if (annotation.points && annotation.points.length >= 2) {
          const n = annotation.points.length;
          // Closed polygon: include edge from last vertex back to first
          for (let i = 0; i < n; i++) {
            const a = annotation.points[i];
            const b = annotation.points[(i + 1) % n];
            const mx = (a.x + b.x) / 2;
            const my = (a.y + b.y) / 2;
            handles.push({
              type: `${HANDLE_TYPES.POLYLINE_EDGE}_${i}`,
              x: mx - ehs/2,
              y: my - ehs/2,
              w: ehs,
              h: ehs,
              edgeIndex: i,
              isEdgeMid: true,
            });
          }
        }
        if (annotation.holes && annotation.holes.length > 0) {
          annotation.holes.forEach((hole, holeIdx) => {
            if (!hole || hole.length < 2) return;
            const hn = hole.length;
            for (let i = 0; i < hn; i++) {
              const a = hole[i];
              const b = hole[(i + 1) % hn];
              const mx = (a.x + b.x) / 2;
              const my = (a.y + b.y) / 2;
              handles.push({
                type: `${HANDLE_TYPES.POLYLINE_EDGE}_hole_${holeIdx}_${i}`,
                x: mx - ehs/2,
                y: my - ehs/2,
                w: ehs,
                h: ehs,
                edgeIndex: i,
                holeIndex: holeIdx,
                isEdgeMid: true,
                isHole: true,
              });
            }
          });
        }
      }
      // Label drag handle for measureArea (at label position or centroid)
      if (annotation.type === 'measureArea' && annotation.points && annotation.points.length >= 3 && annotation.measureText
          && annotation.measureShowLabel !== false) {
        let lx, ly;
        if (annotation.labelX != null && annotation.labelY != null) {
          lx = annotation.labelX;
          ly = annotation.labelY;
        } else {
          lx = 0; ly = 0;
          for (const p of annotation.points) { lx += p.x; ly += p.y; }
          lx /= annotation.points.length;
          ly /= annotation.points.length;
        }
        handles.push({ type: HANDLE_TYPES.LABEL_MOVE, x: lx - hs/2, y: ly - hs/2 });
      }
      // Sleepgrepen van de zijdematen (#1529): een per rechte zijde, op de
      // plek van haar tekst. findHandleAt geeft elke andere greep voorrang.
      if (annotation.type === 'measureArea' && annotation.measureShowEdgeLengths === true
          && annotation.points && annotation.points.length >= 3) {
        for (const zijde of vlakZijden(annotation.points)) {
          const m = zijdeLabelMidden(zijde, annotation);
          handles.push({ type: `${ZIJDE_GREEP_VOORVOEGSEL}${zijde.index}`, x: m.x - hs/2, y: m.y - hs/2, isEdgeLabel: true });
        }
      }
      break;

    case 'viewport':
    case 'scaleRegion':
      // Viewport / scale region: corner + edge handles, no rotation
      handles.push({ type: HANDLE_TYPES.TOP_LEFT, x: annotation.x - hs/2, y: annotation.y - hs/2 });
      handles.push({ type: HANDLE_TYPES.TOP_RIGHT, x: annotation.x + annotation.width - hs/2, y: annotation.y - hs/2 });
      handles.push({ type: HANDLE_TYPES.BOTTOM_LEFT, x: annotation.x - hs/2, y: annotation.y + annotation.height - hs/2 });
      handles.push({ type: HANDLE_TYPES.BOTTOM_RIGHT, x: annotation.x + annotation.width - hs/2, y: annotation.y + annotation.height - hs/2 });
      handles.push({ type: HANDLE_TYPES.TOP, x: annotation.x + annotation.width/2 - hs/2, y: annotation.y - hs/2 });
      handles.push({ type: HANDLE_TYPES.BOTTOM, x: annotation.x + annotation.width/2 - hs/2, y: annotation.y + annotation.height - hs/2 });
      handles.push({ type: HANDLE_TYPES.LEFT, x: annotation.x - hs/2, y: annotation.y + annotation.height/2 - hs/2 });
      handles.push({ type: HANDLE_TYPES.RIGHT, x: annotation.x + annotation.width - hs/2, y: annotation.y + annotation.height/2 - hs/2 });
      break;

    case 'image':
    case 'stamp':
    case 'signature':
    case 'scaleBar':
    case 'scheduleTable':
    case 'parametricSymbol':
      // Fixed-size parametric symbols (steel profiles): size comes from the
      // 'maat' × 'schaal' params, NOT from graphic resizing — only rotation.
      // Line-form beam views (template.freeAxis → 'x') additionally get the
      // LEFT/RIGHT grips so the beam LENGTH is draggable.
      if (annotation.type === 'parametricSymbol') {
        const _tpl = getTemplate(annotation.symbolId);
        if (_tpl?.placement === 'two-point') {
          const _points = twoPointEndpoints(annotation);
          handles.push({
            type: HANDLE_TYPES.LINE_START,
            x: _points.startX - hs / 2,
            y: _points.startY - hs / 2,
            isGrip: true,
            isTwoPoint: true,
          });
          handles.push({
            type: HANDLE_TYPES.LINE_END,
            x: _points.endX - hs / 2,
            y: _points.endY - hs / 2,
            isGrip: true,
            isTwoPoint: true,
          });
          // Sjabloon-eigen grepen, bijvoorbeeld de geselecteerde stijl van
          // een gevelelement (verschuiven door te slepen). Zijn die er, dan
          // vervalt de middengreep: een stijl in het midden zou er precies
          // onder liggen en bij gelijke afstand wint de verplaatsgreep. Het
          // element zelf blijft verplaatsbaar door aan het lijf te slepen.
          const _extra = typeof _tpl.extraGrepen === 'function'
            ? (_tpl.extraGrepen(annotation) || []) : [];
          if (!_extra.length) {
            handles.push({
              type: HANDLE_TYPES.LINE_MID,
              x: (_points.startX + _points.endX) / 2 - hs / 2,
              y: (_points.startY + _points.endY) / 2 - hs / 2,
              isGrip: true,
              isCenterGrip: true,
              isTwoPoint: true,
            });
          }
          for (const g of _extra) {
            handles.push({ type: g.type, x: g.x - hs / 2, y: g.y - hs / 2, isGrip: true, isTwoPoint: true });
          }
          break;
        }
        if (_tpl?.fixedSize) {
          const _free = typeof _tpl.freeAxis === 'function'
            ? _tpl.freeAxis(annotation.params || {})
            : null;
          if (_free === 'x') {
            handles.push({ type: HANDLE_TYPES.LEFT, x: annotation.x - hs/2, y: annotation.y + annotation.height/2 - hs/2 });
            handles.push({ type: HANDLE_TYPES.RIGHT, x: annotation.x + annotation.width - hs/2, y: annotation.y + annotation.height/2 - hs/2 });
          }
          handles.push({ type: HANDLE_TYPES.ROTATE, x: annotation.x + annotation.width/2 - hs/2, y: annotation.y - 25 / scale - hs/2 });
          break;
        }
      }
      // Corner + edge + rotation handles
      handles.push({ type: HANDLE_TYPES.TOP_LEFT, x: annotation.x - hs/2, y: annotation.y - hs/2 });
      handles.push({ type: HANDLE_TYPES.TOP_RIGHT, x: annotation.x + annotation.width - hs/2, y: annotation.y - hs/2 });
      handles.push({ type: HANDLE_TYPES.BOTTOM_LEFT, x: annotation.x - hs/2, y: annotation.y + annotation.height - hs/2 });
      handles.push({ type: HANDLE_TYPES.BOTTOM_RIGHT, x: annotation.x + annotation.width - hs/2, y: annotation.y + annotation.height - hs/2 });
      handles.push({ type: HANDLE_TYPES.TOP, x: annotation.x + annotation.width/2 - hs/2, y: annotation.y - hs/2 });
      handles.push({ type: HANDLE_TYPES.BOTTOM, x: annotation.x + annotation.width/2 - hs/2, y: annotation.y + annotation.height - hs/2 });
      handles.push({ type: HANDLE_TYPES.LEFT, x: annotation.x - hs/2, y: annotation.y + annotation.height/2 - hs/2 });
      handles.push({ type: HANDLE_TYPES.RIGHT, x: annotation.x + annotation.width - hs/2, y: annotation.y + annotation.height/2 - hs/2 });
      handles.push({ type: HANDLE_TYPES.ROTATE, x: annotation.x + annotation.width/2 - hs/2, y: annotation.y - 25 / scale - hs/2 });
      // Stramienlijn: slotje per uiteinde (koppeling met de andere lijnen).
      if (isStramien(annotation)) _stramienSlotGrepen(annotation, scale, handles);
      break;

    // Vectorknipsel: schalen zoals een afbeelding. Geen draaigreep — de
    // draaiing van een los knipsel komt niet in het bestand.
    case 'vectorSnippet':
    case 'link':
      // Hyperlink (#953) op tekst: alleen verplaatsen, zoals een tekstmarkering.
      // Een getrokken vak heeft dezelfde grepen als een redactievlak.
      if (Array.isArray(annotation.rects) && annotation.rects.length > 0) break;
      // falls through
    case 'redaction':
      // Corner and edge handles for resize (no rotation)
      handles.push({ type: HANDLE_TYPES.TOP_LEFT, x: annotation.x - hs/2, y: annotation.y - hs/2 });
      handles.push({ type: HANDLE_TYPES.TOP_RIGHT, x: annotation.x + annotation.width - hs/2, y: annotation.y - hs/2 });
      handles.push({ type: HANDLE_TYPES.BOTTOM_LEFT, x: annotation.x - hs/2, y: annotation.y + annotation.height - hs/2 });
      handles.push({ type: HANDLE_TYPES.BOTTOM_RIGHT, x: annotation.x + annotation.width - hs/2, y: annotation.y + annotation.height - hs/2 });
      handles.push({ type: HANDLE_TYPES.TOP, x: annotation.x + annotation.width/2 - hs/2, y: annotation.y - hs/2 });
      handles.push({ type: HANDLE_TYPES.BOTTOM, x: annotation.x + annotation.width/2 - hs/2, y: annotation.y + annotation.height - hs/2 });
      handles.push({ type: HANDLE_TYPES.LEFT, x: annotation.x - hs/2, y: annotation.y + annotation.height/2 - hs/2 });
      handles.push({ type: HANDLE_TYPES.RIGHT, x: annotation.x + annotation.width - hs/2, y: annotation.y + annotation.height/2 - hs/2 });
      break;

    case 'textHighlight':
    case 'textStrikethrough':
    case 'textUnderline':
    case 'caret':
      // Text markup annotations use per-rect selection outlines (drawn in selection.js)
      // No bounding-box handles — they can only be moved or deleted
      break;

    default:
      // Fallback for plugin annotation types (e.g. symitech.scheur, symitech.vloer-contour,
      // symitech.doorvoer-polyline-closed, symitech.doorvoer-line-contour,
      // symitech.niet-onderzocht-polyline-closed): any annotation that exposes a
      // points: Array<{x,y}> field gets per-vertex polyline_node handles automatically.
      if (annotation.points && Array.isArray(annotation.points) && annotation.points.length > 0) {
        annotation.points.forEach((p, i) => {
          handles.push({ type: HANDLE_TYPES.POLYLINE_NODE, x: p.x - hs/2, y: p.y - hs/2, nodeIndex: i });
        });
      } else if (
        typeof annotation.x === 'number'
        && typeof annotation.y === 'number'
        && typeof annotation.w === 'number'
        && typeof annotation.h === 'number'
      ) {
        // Plugin rect/oval-area types (symitech.doorvoer.rect-area,
        // symitech.doorvoer.oval-area, symitech.niet-onderzocht.rect-area,
        // symitech.niet-onderzocht.oval-area) store geometry as
        // {x, y, w, h} (not width/height). Emit the same 4 corner + 4 edge
        // handles built-in box/circle types use, so users can resize after
        // placement by dragging any handle.
        const ax = annotation.x, ay = annotation.y, aw = annotation.w, ah = annotation.h;
        handles.push({ type: HANDLE_TYPES.TOP_LEFT, x: ax - hs/2, y: ay - hs/2 });
        handles.push({ type: HANDLE_TYPES.TOP_RIGHT, x: ax + aw - hs/2, y: ay - hs/2 });
        handles.push({ type: HANDLE_TYPES.BOTTOM_LEFT, x: ax - hs/2, y: ay + ah - hs/2 });
        handles.push({ type: HANDLE_TYPES.BOTTOM_RIGHT, x: ax + aw - hs/2, y: ay + ah - hs/2 });
        handles.push({ type: HANDLE_TYPES.TOP, x: ax + aw/2 - hs/2, y: ay - hs/2 });
        handles.push({ type: HANDLE_TYPES.BOTTOM, x: ax + aw/2 - hs/2, y: ay + ah - hs/2 });
        handles.push({ type: HANDLE_TYPES.LEFT, x: ax - hs/2, y: ay + ah/2 - hs/2 });
        handles.push({ type: HANDLE_TYPES.RIGHT, x: ax + aw - hs/2, y: ay + ah/2 - hs/2 });
      }
      break;
  }

  // Textbox leader handles + add button
  if (annotation.type === 'textbox' || annotation.type === 'callout') {
    // 16x16 button at top-right outside the box
    const btnSize = 16 / scale;
    const btnGap = 16 / scale;
    const addX = annotation.x + (annotation.width || 150) + btnGap;
    const addY = annotation.y - btnSize - 4 / scale;
    handles.push({
      type: HANDLE_TYPES.LEADER_ADD,
      x: addX,
      y: addY,
      w: btnSize,
      h: btnSize,
      isLeaderUI: true,
    });

    if (Array.isArray(annotation.leaders)) {
      for (const leader of annotation.leaders) {
        // Tip handle (square)
        handles.push({
          type: `${HANDLE_TYPES.LEADER_TIP}_${leader.id}`,
          x: leader.tipX - hs / 2,
          y: leader.tipY - hs / 2,
          isLeaderHandle: true,
          leaderId: leader.id,
        });
        // Knee handle (slightly smaller — same width but flagged)
        handles.push({
          type: `${HANDLE_TYPES.LEADER_KNEE}_${leader.id}`,
          x: leader.kneeX - hs / 2,
          y: leader.kneeY - hs / 2,
          isLeaderHandle: true,
          isLeaderKnee: true,
          leaderId: leader.id,
        });
        // Delete (×) button at tip + 14 px along (tip - knee) direction
        const dx = leader.tipX - leader.kneeX;
        const dy = leader.tipY - leader.kneeY;
        const len = Math.sqrt(dx * dx + dy * dy) || 1;
        const off = 14 / scale;
        const dxX = leader.tipX + (dx / len) * off;
        const dxY = leader.tipY + (dy / len) * off;
        const delSize = 14 / scale;
        handles.push({
          type: `${HANDLE_TYPES.LEADER_DELETE}_${leader.id}`,
          x: dxX - delSize / 2,
          y: dxY - delSize / 2,
          w: delSize,
          h: delSize,
          isLeaderUI: true,
          leaderId: leader.id,
        });
      }
    }
  }

  _draaipuntGreep(annotation, hs, handles, scale);

  // Piepkleine vorm op het scherm: laat de maatgrepen uitwijken naar een kader
  // van vaste schermmaat, zodat ze elkaar en de vorm niet bedekken en slepen
  // aan het lijf verplaatsen blijft (zie greep-keuze.js). Gebeurt hier, vóór de
  // rotatie, zodat tekenen (selection.js) en raaktest dezelfde posities zien.
  spreidMaatgrepen(handles, _maatVak(annotation), scale, HANDLE_SIZE);

  // If the annotation is rotated, rotate all handle positions around the annotation center
  if (annotation.rotation) {
    const center = getAnnotationCenter(annotation);
    if (center) {
      for (const handle of handles) {
        // Leader UI / handles live in absolute (unrotated) document space
        // Het stramienslotje is al in paginaruimte geplaatst (draaiing verwerkt).
        if (handle.isLeaderUI || handle.isLeaderHandle || handle.isTwoPoint || handle.isSlotUI) continue;
        const handleCenterX = handle.x + hs / 2;
        const handleCenterY = handle.y + hs / 2;
        const rotated = rotatePoint(handleCenterX, handleCenterY, center.x, center.y, annotation.rotation);
        handle.x = rotated.x - hs / 2;
        handle.y = rotated.y - hs / 2;
      }
    }
  }

  return handles;
}

// Find which handle is at the given coordinates
// Uses an expanded hit area (larger than visual handle) so handles are easy to grab.
// When multiple handles overlap in the expanded zone, the nearest one wins.
export function findHandleAt(x, y, annotation, scale = 1, { vinger = false } = {}) {
  if (!annotation) return null;
  const handles = getAnnotationHandles(annotation, scale);
  const hs = HANDLE_SIZE / scale;
  // Hit tolerance: expand clickable area by this much on each side of the handle
  // Een vinger is veel breder dan de cursor (#1502).
  const hitPad = (vinger ? 16 : 4) / scale;

  // Dichtstbijzijnde greepmidden wint; bij gelijke afstand de verplaatsgreep
  // (verplaatsen vervormt niets). De regel staat in greep-keuze.js en is daar
  // getest.
  // De sleepgrepen van de zijdematen (#1529) gaan na alle andere: een hoekpunt
  // of een andere greep onder de cursor wint altijd van een maat ernaast.
  const bestHandle = kiesGreep(handles.filter(h => !h.isEdgeLabel), x, y, hs, hitPad)
    || kiesGreep(handles.filter(h => h.isEdgeLabel), x, y, hs, hitPad);

  if (!bestHandle) return null;
  return _greepNaam(bestHandle);
}

// Naam van een greep zoals findHandleAt hem teruggeeft en het slepen hem
// kent (state.activeHandle).
function _greepNaam(handle) {
  // For polyline nodes, encode the index in the type string
  if (handle.type === HANDLE_TYPES.POLYLINE_NODE) {
    return `${handle.type}_${handle.nodeIndex}`;
  }
  // For hole node handles (type = "polyline_node_hole_<holeIdx>"), append the nodeIndex
  if (typeof handle.type === 'string' && handle.type.startsWith(HANDLE_TYPES.POLYLINE_NODE + '_hole_')) {
    return `${handle.type}_${handle.nodeIndex}`;
  }
  // Edge-midpoint handles already encode the index in the type string at build time
  return handle.type;
}

/**
 * Waar de greep met deze naam (zoals findHandleAt hem noemt) op de pagina
 * staat: het midden van de greep zoals getAnnotationHandles hem tekent, met
 * de draaiing van de vorm. Uit dezelfde geometrie als het tekenen, dus ook
 * voor vormen die hun vak niet als x/width/height voeren: plugin-vormen met
 * {x, y, w, h}, een tekst (basislijn en gemeten tekstbreedte) en een
 * vrijehandlijn (omhullende van het pad). Het punt op de vorm zelf, los van
 * de zoom en zonder het uitwijken van de grepen van een piepkleine vorm
 * (greep-keuze.js). Null als de vorm zo'n greep niet heeft.
 * Het slepen van een greep (greep-strek.js) rekent er snap en meetlijn mee.
 */
export function greepPunt(annotation, naam) {
  if (!annotation || typeof naam !== 'string') return null;
  // Oneindige schaal: de greepmaat en alle schermvaste afstanden worden 0 en
  // spreidMaatgrepen doet niets, dus x/y is precies het greepmidden.
  const greep = getAnnotationHandles(annotation, Infinity).find((g) => _greepNaam(g) === naam);
  if (!greep || !Number.isFinite(greep.x) || !Number.isFinite(greep.y)) return null;
  return { x: greep.x, y: greep.y };
}

// Cache for generated cursor SVG data URIs
const cursorCache = new Map();

// Generate an SVG resize cursor matching the native Windows double-headed arrow style
function createRotatedResizeCursor(angleDeg) {
  // Normalize to 0-180 range (resize arrows are bidirectional)
  const norm = ((angleDeg % 180) + 180) % 180;
  const key = Math.round(norm);
  if (cursorCache.has(key)) return cursorCache.get(key);

  const size = 32;
  const cx = size / 2;
  const cy = size / 2;
  const rad = -key * Math.PI / 180;
  const c = Math.cos(rad);
  const s = Math.sin(rad);

  // Direction vectors: along the arrow axis and perpendicular
  // dx,dy = axis direction, px,py = perpendicular
  const dx = -s, dy = -c;
  const px = c, py = -s;

  // Native Windows style: wide triangular arrowheads connected by a narrow shaft
  // Total length tip-to-tip
  const tipLen = 11;
  // Arrowhead dimensions
  const headLen = 5;
  const headW = 5;
  // Shaft half-width
  const shaftW = 1.5;

  // Build the outline as a single polygon (like the native cursor)
  // Tip 1 (top/left end)
  const t1x = cx - tipLen * dx, t1y = cy - tipLen * dy;
  // Base of arrowhead 1
  const b1x = cx - (tipLen - headLen) * dx, b1y = cy - (tipLen - headLen) * dy;
  // Tip 2 (bottom/right end)
  const t2x = cx + tipLen * dx, t2y = cy + tipLen * dy;
  // Base of arrowhead 2
  const b2x = cx + (tipLen - headLen) * dx, b2y = cy + (tipLen - headLen) * dy;

  // Points forming the full arrow shape (clockwise)
  const pts = [
    // Arrowhead 1 tip
    [t1x, t1y],
    // Arrowhead 1 left wing
    [b1x - headW * px, b1y - headW * py],
    // Shaft left side at head 1 base
    [b1x - shaftW * px, b1y - shaftW * py],
    // Shaft left side at head 2 base
    [b2x - shaftW * px, b2y - shaftW * py],
    // Arrowhead 2 left wing
    [b2x - headW * px, b2y - headW * py],
    // Arrowhead 2 tip
    [t2x, t2y],
    // Arrowhead 2 right wing
    [b2x + headW * px, b2y + headW * py],
    // Shaft right side at head 2 base
    [b2x + shaftW * px, b2y + shaftW * py],
    // Shaft right side at head 1 base
    [b1x + shaftW * px, b1y + shaftW * py],
    // Arrowhead 1 right wing
    [b1x + headW * px, b1y + headW * py],
  ];

  const pointsStr = pts.map(p => `${p[0].toFixed(1)},${p[1].toFixed(1)}`).join(' ');

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}">` +
    `<polygon points="${pointsStr}" fill="black" stroke="white" stroke-width="2" stroke-linejoin="round"/>` +
    `</svg>`;

  const dataUri = `url("data:image/svg+xml,${encodeURIComponent(svg)}") ${cx} ${cy}, auto`;
  cursorCache.set(key, dataUri);
  return dataUri;
}

// Get cursor style for handle type, accounting for annotation rotation
export function getCursorForHandle(handleType, rotation, annotation) {
  // Schaalkader van een vlak (#1383): als de gewone maatgreep.
  // Zo ook een hoek van het gezamenlijke kader (#1384), dat zelf recht staat.
  if (isGroepGreep(handleType)) return getCursorForHandle(handleType.slice(GROEP_VOORVOEGSEL.length), rotation, null);
  const kaderGreep = vakGreep(handleType);
  if (kaderGreep) return getCursorForHandle(kaderGreep, rotation, annotation);
  // Een zijde evenwijdig verschuiven (#1380): loodrecht op de zijde.
  if (typeof handleType === 'string' && handleType.startsWith(ZIJDE_VERPLAATS_VOORVOEGSEL)) {
    const m = zijdeMidden(annotation, handleType);
    if (!m) return 'default';
    // De normaal ligt al op de pagina; alleen de weergaverotatie telt nog.
    const hoek = Math.atan2(m.nx, -m.ny) * 180 / Math.PI + (rotation || 0) - (Number(annotation.rotation) || 0);
    const achtste = Math.round(hoek / 45);
    if (Math.abs(hoek - achtste * 45) < 1) {
      return ['ns-resize', 'nesw-resize', 'ew-resize', 'nwse-resize'][((achtste % 4) + 4) % 4];
    }
    return createRotatedResizeCursor(hoek);
  }
  // Polyline node handles
  if (typeof handleType === 'string' && handleType.startsWith(HANDLE_TYPES.POLYLINE_NODE + '_')) {
    return 'crosshair';
  }
  // Een zijdemaat van een meetvlak verslepen (#1529).
  if (typeof handleType === 'string' && handleType.startsWith(ZIJDE_GREEP_VOORVOEGSEL)) return 'move';
  // Stuurpunt van een kromme of het buigen van een segment (#1169).
  if (typeof handleType === 'string'
      && (handleType.startsWith(HANDLE_TYPES.CURVE_HANDLE + '_') || handleType.startsWith(HANDLE_TYPES.CURVE_BEND + '_'))) {
    return 'crosshair';
  }

  // Non-directional cursors - rotation doesn't affect these
  switch (handleType) {
    case HANDLE_TYPES.LINE_START:
    case HANDLE_TYPES.LINE_END:
    case HANDLE_TYPES.LEADER_START:
    case HANDLE_TYPES.LEADER_END:
      return 'crosshair';
    case HANDLE_TYPES.LINE_MID:
    case HANDLE_TYPES.RECT_CENTER:
    case HANDLE_TYPES.CIRCLE_CENTER:
      return 'move';
    case HANDLE_TYPES.MOVE:
      return 'move';
    case HANDLE_TYPES.ROTATE:
      return 'grab';
    case HANDLE_TYPES.PIVOT:
      return 'move';
    case HANDLE_TYPES.CALLOUT_MOVE:
    case HANDLE_TYPES.LABEL_MOVE:
      return 'move';
    case HANDLE_TYPES.CALLOUT_ARROW:
      return 'crosshair';
    case HANDLE_TYPES.CALLOUT_KNEE:
      return annotation && calloutVerticaal(annotation) ? 'ns-resize' : 'ew-resize';
  }

  // Map each handle to its base angle (0° = vertical/N-S)
  let baseAngle;
  switch (handleType) {
    case HANDLE_TYPES.TOP:
    case HANDLE_TYPES.BOTTOM:
      baseAngle = 0;
      break;
    case HANDLE_TYPES.TOP_RIGHT:
    case HANDLE_TYPES.BOTTOM_LEFT:
      baseAngle = 45;
      break;
    case HANDLE_TYPES.LEFT:
    case HANDLE_TYPES.RIGHT:
      baseAngle = 90;
      break;
    case HANDLE_TYPES.TOP_LEFT:
    case HANDLE_TYPES.BOTTOM_RIGHT:
      baseAngle = 135;
      break;
    default:
      return 'default';
  }

  const totalAngle = baseAngle + (rotation || 0);

  // For no rotation or near-zero, use standard CSS cursors (crisper)
  if (!rotation || Math.abs(rotation) < 1) {
    const cursorAngles = ['ns-resize', 'nesw-resize', 'ew-resize', 'nwse-resize'];
    const index = Math.round(((baseAngle % 360 + 360) % 360) / 45) % 4;
    return cursorAngles[index];
  }

  // Use custom SVG cursor rotated to the exact angle
  return createRotatedResizeCursor(totalAngle);
}
