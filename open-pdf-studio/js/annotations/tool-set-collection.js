// Draagbare momentopname van losse markeringen (#1496). Geen PDF-objecten,
// document-identiteit, scripts of verwijzingen naar het bronbestand bewaren.
import { normalizeDynamicStamp } from './dynamic-stamp.js';
// Version 4: a collection with a dynamic stamp (date, user, …) in it (#1472).
// Other collections stay version 3, so an older app still reads those.
export const COLLECTION_VERSION = 4;
export function collectionVersion(items) {
  return items.some(i => i.members?.some(m => m.dynamicStamp)) ? COLLECTION_VERSION : 3;
}
export const COLLECTION_TYPES = new Set(['box', 'circle', 'line', 'arrow', 'polyline', 'polygon', 'cloud', 'filledArea', 'textbox', 'callout', 'comment', 'draw', 'image', 'stamp', 'signature']);
const EXTRA = new Set(['type', 'x', 'y', 'width', 'height', 'startX', 'startY', 'endX', 'endY', 'rotation', 'points', 'holes', 'curves', 'strokes', 'pressures', 'text', 'textRuns', 'leaders', 'arrowX', 'arrowY', 'kneeX', 'kneeY', 'fontWeight', 'fontStyle', 'imageData', 'imageCrop', 'cropRect', 'flipX', 'flipY', 'stampText', 'stampColor', 'stampType', 'stampName', 'cropLeft', 'cropTop', 'cropRight', 'cropBottom', 'brightness', 'contrast', 'grayscale', 'tintColor']);
export const isRasterData = value => typeof value === 'string' && /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(value);
function plain(value, depth = 0) {
  if (depth > 8) throw Error('nested value');
  if (value === null || typeof value === 'boolean') return value;
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string' && value.length <= 3 * 1024 * 1024) return value;
  if (Array.isArray(value) && value.length <= 20000) return value.map(v => plain(v, depth + 1));
  if (value && typeof value === 'object' && Object.keys(value).length <= 100) {
    const result = {};
    for (const [k,v] of Object.entries(value)) {
      if (['__proto__', 'constructor', 'prototype'].includes(k)) throw Error('invalid key');
      result[k] = plain(v, depth + 1);
    }
    return result;
  }
  throw Error('invalid value');
}
export function normalizeCollection(raw, styleKeys) {
  try {
    if (!Array.isArray(raw?.members) || raw.members.length < 2 || raw.members.length > 200) return null;
    const b = raw.bounds;
    if (!b || !['x','y','width','height'].every(k => Number.isFinite(b[k])) || b.width < 0 || b.height < 0) return null;
    const allowed = new Set([...styleKeys, ...EXTRA]);
    const members = raw.members.map(a => {
      if (!a || !COLLECTION_TYPES.has(a.type)) throw Error('unsupported markup');
      const out = {};
      for (const [k,v] of Object.entries(a)) if (allowed.has(k) && v !== undefined) out[k] = plain(v);
      if (out.imageData !== undefined && !isRasterData(out.imageData)) throw Error('invalid image');
      if (a.type === 'stamp' && a.dynamicStamp) {
        out.dynamicStamp = normalizeDynamicStamp(a.dynamicStamp);
        if (!out.dynamicStamp) throw Error('invalid dynamic stamp');
      }
      if ((['image','signature'].includes(a.type) || (a.type === 'stamp' && !out.stampText)) && !isRasterData(out.imageData)) throw Error('missing image');
      const finite = keys => keys.every(k => Number.isFinite(out[k]));
      if (['line','arrow'].includes(a.type)) { if (!finite(['startX','startY','endX','endY'])) throw Error('line geometry'); }
      else if (['polyline','polygon','cloud','filledArea','draw'].includes(a.type) && out.points) {
        if (!Array.isArray(out.points) || out.points.length < 2 || !out.points.every(p => Number.isFinite(p?.x) && Number.isFinite(p?.y))) throw Error('point geometry');
      } else if (!finite(['x','y','width','height']) || out.width < 0 || out.height < 0) throw Error('rectangle geometry');
      return out;
    });
    const result = { members, bounds: { x:b.x, y:b.y, width:b.width, height:b.height } };
    if (isRasterData(raw.thumbnail)) result.thumbnail = raw.thumbnail;
    if (JSON.stringify(result).length > 3.5 * 1024 * 1024) return null;
    return result;
  } catch { return null; }
}
