// Save the overlay as a PDF (#1362): the app side of overlay-export.js.
// Takes the settings of the compare view, finds the alignment and the changes
// of every page pair to save (the pair on screen has them already; other
// pairs are detected like the change report does), builds the PDF and writes
// it through the usual save dialog. In the web version that is a download, or
// a file on the hosting site when it offers that.
//
// The pages go in as vectors. A source the PDF library cannot read (an
// encrypted file, for instance) is saved as page images instead, composed the
// way the view composes them; the caller hears which of the two it became.
//
// Loaded on demand from the compare view, so the start-up bundle does not
// carry it.

import i18next from '../i18n/config.js';
import { saveFileDialog, writeBinaryFile } from '../core/platform.js';
import { getCachedPdfBytes } from '../pdf/loader.js';
import { embedPngSnel } from '../pdf/embed-png-rust.js';
import { compareSourceBytes } from './compare-sources.js';
import { computePairChanges, createBatchClients, getCompareDoc } from './compare-viewport.js';
import { diffAnnotationsForPair } from './compare-annotations.js';
import { getPairAlignment, applyAutoAlignment } from './compare-store.js';
import { compareDocName } from './compare-report-run.js';
import { alignmentMatrix, pixelMatrix, normalizeAlignment, IDENTITY_ALIGNMENT } from './alignment.js';
import { drawHighlights, kleurInkt } from './overlay-renderer.js';
import { cappedRenderScale } from './pane-geometry.js';
import {
  buildOverlayPdf, buildOverlayImagePdf, overlayLook, exportPairs, overlayFileName, overlayPageBox,
  showsMarkings, showsOldPage, SPLIT_LINE_RGB,
} from './overlay-export.js';

const t = (key, opts) => i18next.t(`compare.${key}`, { ns: 'ribbon', ...opts });

/** Page images: 200 dpi, lowered where a page would pass this many pixels (an A1 fits, an A0 gets about 160 dpi). */
const IMAGE_PX_PER_PT = 200 / 72;
const IMAGE_MAX_PX = 40_000_000;
/** The markings are drawn in view pixels (1.5 per point at 100 %). */
const VIEW_PX_PER_PT = 1.5;

function sourceBytes(path) {
  const bytes = getCachedPdfBytes(path) || compareSourceBytes(path);
  if (!bytes) throw new Error('Compare: no bytes for ' + path);
  return bytes;
}

/** Text differences of the Text tab as markings on the new page. */
function textMarkings(textChanges, newPage) {
  const out = [];
  for (const c of textChanges || []) {
    for (const r of c.newRects || []) {
      if (r.page === newPage) out.push({ type: c.type, x: r.x, y: r.y, width: r.w, height: r.h });
    }
  }
  return out;
}

/**
 * Alignment and markings of every pair to save.
 * @returns {Promise<Array<{oldPage:number,newPage:number,alignment:object,changes:Array}>|null>} null: cancelled
 */
async function collectPairs(o, look, pairs) {
  const markings = showsMarkings(look);
  const text = Array.isArray(o.textChanges);
  const isCurrent = (p) => p.old === o.current.old && p.new === o.current.new;
  let clients = null;
  try {
    const out = [];
    for (let i = 0; i < pairs.length; i++) {
      if (o.isCancelled?.()) return null;
      const p = pairs[i];
      o.onProgress?.(i, pairs.length);
      let alignment;
      let changes = [];
      const stored = getPairAlignment(p.old, p.new);
      if (isCurrent(p) && o.currentChanges) {
        // What is on screen: no new detection.
        alignment = o.currentAlignment;
        changes = o.currentChanges;
      } else if ((text || !markings) && (stored || !o.autoAlign || !showsOldPage(look))) {
        // Nothing to detect: no markings from the detection, and the
        // alignment is known, not asked for, or not visible.
        alignment = stored?.alignment || IDENTITY_ALIGNMENT;
      } else {
        clients = clients || createBatchClients();
        const res = await computePairChanges({
          oldPath: o.oldPath, newPath: o.newPath, oldPage: p.old, newPage: p.new,
          preset: o.preset, precision: o.precision, method: o.method,
          offset: stored?.alignment, autoAlign: !stored && !!o.autoAlign,
        }, clients);
        if (!res) return null;
        if (res.alignInfo) applyAutoAlignment(p.old, p.new, res.alignInfo);
        alignment = res.alignment;
        changes = markings ? [...res.changes, ...diffAnnotationsForPair(o.oldPath, p.old, o.newPath, p.new)] : [];
      }
      // With the Text tab open the view marks the text differences instead.
      if (text) changes = textMarkings(o.textChanges, p.new);
      out.push({ oldPage: p.old, newPage: p.new, alignment: normalizeAlignment(alignment), changes: markings ? changes : [] });
    }
    return out;
  } finally {
    clients?.dispose();
  }
}

async function renderPage(page, scale) {
  const viewport = page.getViewport({ scale });
  const canvas = document.createElement('canvas');
  canvas.width = Math.ceil(viewport.width);
  canvas.height = Math.ceil(viewport.height);
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  await page.render({ canvasContext: ctx, viewport, intent: 'display' }).promise;
  return canvas;
}

const release = (canvas) => { canvas.width = 0; canvas.height = 0; };

/** One pair as a page image, composed like the view. */
async function imagePage(o, look, pair) {
  const size = (page) => { const v = page.getViewport({ scale: 1 }); return { width: v.width, height: v.height }; };
  const newPage = await (await getCompareDoc(o.newPath)).getPage(pair.newPage);
  const oldPage = showsOldPage(look) ? await (await getCompareDoc(o.oldPath)).getPage(pair.oldPage) : null;
  const newSize = size(newPage);
  const oldSize = oldPage ? size(oldPage) : null;
  const box = overlayPageBox(newSize, oldSize, oldPage ? alignmentMatrix(pair.alignment, oldSize, newSize) : null, look);
  const { scale } = cappedRenderScale(IMAGE_PX_PER_PT, [box, newSize, oldSize], { maxPx: IMAGE_MAX_PX });
  const out = document.createElement('canvas');
  out.width = Math.ceil(box.width * scale);
  out.height = Math.ceil(box.height * scale);
  const ctx = out.getContext('2d');
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, out.width, out.height);
  const ox = -box.x * scale;
  const oy = -box.y * scale;

  const cn = await renderPage(newPage, scale);
  if (look.colours) kleurInkt(cn, look.newHex);
  ctx.drawImage(cn, ox, oy);
  release(cn);
  if (oldPage) {
    const co = await renderPage(oldPage, scale);
    if (look.colours) kleurInkt(co, look.oldHex);
    ctx.save();
    if (look.colours) {
      ctx.globalCompositeOperation = 'multiply';
    } else {
      // Split line: the old page left of the line, on white.
      ctx.beginPath();
      ctx.rect(ox, oy, look.split * newSize.width * scale, newSize.height * scale);
      ctx.clip();
      ctx.fillRect(0, 0, out.width, out.height);
    }
    const m = pixelMatrix(pair.alignment, oldSize, newSize, scale);
    ctx.setTransform(m[0], m[1], m[2], m[3], m[4] + ox, m[5] + oy);
    ctx.drawImage(co, 0, 0);
    ctx.restore();
    release(co);
  }
  if (pair.changes.length) {
    // In view pixels, so a contour is as wide as in the vector overlay.
    ctx.save();
    ctx.translate(ox, oy);
    ctx.scale(scale / VIEW_PX_PER_PT, scale / VIEW_PX_PER_PT);
    drawHighlights(out, pair.changes, {
      ratio: VIEW_PX_PER_PT, visibleTypes: look.visibleTypes, showBox: look.showBox, showContour: look.showContour, clear: false,
    });
    ctx.restore();
  }
  if (look.mode === 'split') {
    const x = ox + look.split * newSize.width * scale;
    ctx.strokeStyle = `rgb(${SPLIT_LINE_RGB.map((v) => Math.round(v * 255)).join(', ')})`;
    ctx.lineWidth = Math.max(1, 0.75 * scale);
    ctx.beginPath();
    ctx.moveTo(x, oy);
    ctx.lineTo(x, oy + newSize.height * scale);
    ctx.stroke();
  }
  const blob = await new Promise((resolve) => out.toBlob(resolve, 'image/png'));
  release(out);
  if (!blob) throw new Error('the page image could not be made');
  return { image: new Uint8Array(await blob.arrayBuffer()), width: box.width, height: box.height };
}

/**
 * Save the overlay of the compare view as a PDF.
 *
 * @param {object} o
 * @param {'current'|'all'} o.scope  the pair on screen, or every compared pair
 * @param {string} o.oldPath
 * @param {string} o.newPath
 * @param {{old:number,new:number}} o.current  the pair on screen
 * @param {Array<{old:number|null,new:number|null}>} o.pairs  the pairing list
 * @param {string} o.mode  'overlay' | 'split'
 * @param {boolean} o.colours  both sides in their own colour (overlay)
 * @param {string} o.oldColour  '#rrggbb'
 * @param {string} o.newColour
 * @param {number} o.split  place of the split line, 0..1 of the new page
 * @param {boolean} o.showBox
 * @param {boolean} o.showContour
 * @param {{added:boolean,removed:boolean,modified:boolean}} o.visibleTypes
 * @param {object} o.currentAlignment  alignment of the pair on screen
 * @param {Array|null} o.currentChanges  its changes, or null while they are still being detected
 * @param {Array|null} [o.textChanges]  the text differences when the Text tab marks the page
 * @param {string} [o.preset]
 * @param {number} [o.precision]
 * @param {string} [o.method]
 * @param {boolean} [o.autoAlign]  align pairs that have no alignment yet
 * @param {boolean} [o.images]  page images instead of vectors
 * @param {(done:number,total:number) => void} [o.onProgress]
 * @param {() => boolean} [o.isCancelled]
 * @returns {Promise<{saved:boolean, images?:boolean, pages?:number}>}
 */
export async function saveOverlayPdf(o) {
  const view = overlayLook(o);
  if (!view) throw new Error('this view has no overlay');
  // With the Text tab open the text differences are marked: filled, all kinds.
  const look = Array.isArray(o.textChanges)
    ? { ...view, showBox: true, showContour: false, visibleTypes: { added: true, removed: true, modified: true } }
    : view;
  const pairs = exportPairs(o.scope, o.pairs, o.current);
  const oldName = compareDocName(o.oldPath);
  const newName = compareDocName(o.newPath);
  const path = await saveFileDialog(overlayFileName(oldName, newName, t('overlayExport.fileSuffix')), [{ name: 'PDF', extensions: ['pdf'] }]);
  if (!path) return { saved: false };

  const collected = await collectPairs(o, look, pairs);
  if (!collected || o.isCancelled?.()) return { saved: false };
  const colour = (hex) => (look.colours ? ` (${hex})` : '');
  const meta = {
    title: `${newName.replace(/\.pdf$/i, '')} - ${t('overlayExport.fileSuffix')}`,
    subject: `${t('oldDoc')}: ${oldName}${colour(look.oldHex)} / ${t('newDoc')}: ${newName}${colour(look.newHex)}`,
  };

  let bytes = null;
  let images = !!o.images;
  if (!images) {
    try {
      ({ bytes } = await buildOverlayPdf({
        oldSource: { key: o.oldPath, bytes: sourceBytes(o.oldPath) },
        newSource: { key: o.newPath, bytes: sourceBytes(o.newPath) },
        pairs: collected, look, meta,
      }));
    } catch (err) {
      // eslint-disable-next-line no-console
      console.warn('[compare] overlay as vectors failed, using page images', err);
      images = true;
    }
  }
  if (images) {
    const pages = [];
    for (let i = 0; i < collected.length; i++) {
      if (o.isCancelled?.()) return { saved: false };
      o.onProgress?.(i, collected.length);
      pages.push(await imagePage(o, look, collected[i]));
    }
    bytes = await buildOverlayImagePdf({ pages, meta, embed: embedPngSnel });
  }
  o.onProgress?.(collected.length, collected.length);
  await writeBinaryFile(path, bytes);
  return { saved: true, images, pages: collected.length };
}
