import { relinkCopiedZones } from './spatial-zones.js';
import { state, getActiveDocument, imageCache } from '../core/state.js';
import { cloneAnnotation } from './factory.js';
import { cloneAnnotationsInPlace } from './paste-in-place.js';
import { relinkPastedCorrections } from './corrections/model.js';
import { generateImageId } from '../utils/helpers.js';
import { updateStatusMessage } from '../ui/chrome/status-bar.js';
import { showProperties, showMultiSelectionProperties } from '../ui/panels/properties-panel.js';
import { redrawAnnotations, redrawContinuous } from './rendering.js';
import { annotationCanvas, pdfContainer } from '../ui/dom-elements.js';
import { recordAdd, recordBulkAdd } from '../core/undo-manager.js';
import { getEffectiveScale } from '../tools/effective-scale.js';
import { plakVerschuivingPt } from './minimummaat.js';
import { paginaMaat, paginaRectNaarClient, clientNaarPagina, rechtopRotatie } from '../pdf/weergave-ruimte.js';
import { annotationBounds } from './spatial-index.js';
import { applyMoveRigid } from './transforms.js';
import { omhullendKader, centreerVerschuiving, puntOpPagina } from './plak-bij-muis.js';
import { addToClipboardHistory } from './clipboard-history.js';
import { shareAnnotationClipboard, refreshAnnotationClipboard } from './window-clipboard.js';
import { isAlleenLezen } from '../pdf/wachtwoord-pdf.js';
import { isTauri, isMobile, invoke } from '../core/platform.js';
import { haken } from '../posten/haken.js';
import {
  choosePasteSource, outOfFocusSinceCopy, writeAnnotationMarker, readClipboardImage, samePixels,
} from './paste-source.js';

// Pasted markups with an item bring it into this document (posten/app.js).
function metPosten(annotations, record) {
  if (haken.metPosten) return haken.metPosten(annotations, record);
  return record();
}

function pasteTargetUnchanged(doc) {
  return doc && getActiveDocument() === doc && !isAlleenLezen(doc);
}

// ── The most recent copy wins (#1353) ────────────────────────────────────
// Ctrl+V pastes the image on the system clipboard or the app's own annotation
// clipboard, whichever was copied last. The rule is in paste-source.js.

/** Does the app's own annotation clipboard hold something? */
function hasAnnotationCopy() {
  return !!(state.clipboardAnnotations?.length || state.clipboardAnnotation);
}

/**
 * May something else have been copied since the annotation copy? False as
 * long as the app stayed in front: the annotations are then pasted without
 * looking at the system clipboard. state._appBlurAt is the latest moment the
 * system clipboard may have changed (see noteSystemClipboardChange).
 */
function annotationCopyOutOfFocus() {
  return outOfFocusSinceCopy({ copyAt: state._internalCopyAt, leftAt: state._appBlurAt });
}

/**
 * The system clipboard may hold something newer than the annotation copy
 * from here on: the app lost focus, or the app itself put something else
 * there (a screenshot).
 */
export function noteSystemClipboardChange(at = Date.now()) {
  state._appBlurAt = Math.max(state._appBlurAt || 0, at);
}

// An annotation copy also replaces what is on the system clipboard, so that
// an image copied earlier cannot pass for a newer copy later on.
function markSystemClipboard() {
  writeAnnotationMarker({ clipboard: globalThis.navigator?.clipboard, ClipboardItem: globalThis.ClipboardItem });
}

/** The image on the system clipboard, outside a native paste event. */
export function readSystemClipboardImage() {
  return readClipboardImage({
    desktop: isTauri() && !isMobile(),
    invoke,
    clipboard: globalThis.navigator?.clipboard,
  });
}

function pixelsOf(source, width, height) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(source, 0, 0, width, height);
  return { width, height, data: ctx.getImageData(0, 0, width, height).data };
}

// Copying an image annotation puts its picture on the system clipboard (for
// other applications). That picture is not a newer copy: when it comes back
// at paste time, the annotation itself is pasted, with its rotation and crop.
const OWN_IMAGE_MAX_PIXELS = 40e6;
async function clipboardImageIsOwnCopy(blob) {
  try {
    if (state.clipboardAnnotations?.length > 1) return false;
    const a = state.clipboardAnnotation;
    if (!a || !['image', 'signature', 'stamp'].includes(a.type)) return false;
    const own = imageCache.get(a.imageId);
    const width = own?.naturalWidth, height = own?.naturalHeight;
    if (!own?.complete || !width || !height || width * height > OWN_IMAGE_MAX_PIXELS) return false;
    const pasted = await createImageBitmap(blob);
    try {
      if (pasted.width !== width || pasted.height !== height) return false;
      return samePixels(pixelsOf(own, width, height), pixelsOf(pasted, width, height));
    } finally {
      pasted.close?.();
    }
  } catch {
    return false;
  }
}

/**
 * Paste whatever was copied last: the image on the system clipboard or the
 * app's own annotation clipboard. `image` is the image of a native paste
 * event (or null), or a function that reads the system clipboard; that
 * function is only called when the annotations are not certainly the newest.
 * @returns {Promise<'annotations' | 'image' | 'none'>}
 */
export async function pasteNewestCopy(image = null) {
  const doc = getActiveDocument();
  if (!doc?.pdfDoc || isAlleenLezen(doc)) return 'none';
  // A copy made in another window of the app may still be on its way.
  await refreshAnnotationClipboard();
  if (!pasteTargetUnchanged(doc)) return 'none';

  const outOfFocus = annotationCopyOutOfFocus();
  let blob = null;
  if (typeof image !== 'function') blob = image;
  else if (!hasAnnotationCopy() || outOfFocus) blob = await Promise.resolve().then(image).catch(() => null);
  const imageIsOwn = !!blob && hasAnnotationCopy() && outOfFocus && await clipboardImageIsOwnCopy(blob);
  if (!pasteTargetUnchanged(doc)) return 'none';

  const source = choosePasteSource({
    hasAnnotations: hasAnnotationCopy(),
    hasImage: !!blob,
    outOfFocusSinceCopy: outOfFocus,
    imageIsOwn,
  });
  if (source === 'image') {
    await pasteImageFromBlob(blob);
  } else if (source === 'annotations') {
    if (state.clipboardAnnotations?.length > 1) pasteAnnotations({ _synced: true });
    else pasteAnnotation({ _synced: true });
  }
  return source;
}

// ── Plakken bij de muis (#928) ───────────────────────────────────────────
// Ctrl+V legt wat geplakt wordt gecentreerd op de muis wanneer de muis boven
// een pagina in de viewer staat. Staat de muis elders (lint, paneel, een
// menu over de pagina, buiten het venster), dan blijft de oude plaatsing.
let _muis = null;
if (typeof document !== 'undefined') {
  const onthoud = (e) => { _muis = { x: e.clientX, y: e.clientY }; };
  document.addEventListener('mousemove', onthoud, { capture: true, passive: true });
  // Tijdens slepen (bv. een afbeelding vanuit een andere app) vuurt geen
  // mousemove; dragover houdt de neerzetplek bij.
  document.addEventListener('dragover', onthoud, { capture: true, passive: true });
  document.addEventListener('mouseout', (e) => { if (!e.relatedTarget) _muis = null; }, { capture: true, passive: true });
  if (typeof window !== 'undefined') window.addEventListener('blur', () => { _muis = null; });
}

/** { page, x, y } in paginaruimte onder de muis, of null. */
export function plekOnderMuis() {
  const doc = getActiveDocument();
  if (!_muis || !doc?.pdfDoc || !pdfContainer?.getBoundingClientRect) return null;
  const { x, y } = _muis;
  const vr = pdfContainer.getBoundingClientRect();
  if (x < vr.left || x > vr.right || y < vr.top || y > vr.bottom) return null;
  // Een zwevend paneel, menu of dialoog boven de viewer telt niet als pagina.
  const bovenste = document.elementFromPoint?.(x, y);
  if (!bovenste || !pdfContainer.contains(bovenste)) return null;
  let page = doc.currentPage || 1;
  if (doc.viewMode === 'continuous') {
    const wrapper = bovenste.closest?.('.page-wrapper[data-page]');
    const p = wrapper ? parseInt(wrapper.dataset.page, 10) : NaN;
    if (!Number.isInteger(p)) return null;
    page = p;
  }
  const punt = clientNaarPagina(page, x, y, doc);
  if (!puntOpPagina(punt, paginaMaat(page, doc))) return null;
  return { page, x: punt.x, y: punt.y };
}

// Verschuif de geplakte kopieen zodat hun omhullende kader op `plek` ligt.
// applyMoveRigid verplaatst ook leiders, puntenlijsten en de pijl van een
// aanhaalvak star mee.
function centreerOp(kopieen, plek) {
  const kader = omhullendKader(kopieen.map(a => annotationBounds(a)));
  if (!kader) return false;
  const { dx, dy } = centreerVerschuiving(kader, plek);
  for (const a of kopieen) { applyMoveRigid(a, dx, dy); a.page = plek.page; }
  return true;
}

// Copy annotation to internal clipboard
export function copyAnnotation(annotation, { geschiedenis = true } = {}) {
  // Voor de plak-voorrangsregel: intern klembord is alleen 'verser' dan het
  // systeemklembord zolang de app sindsdien niet uit focus is geweest.
  state._internalCopyAt = Date.now();
  state.clipboardAnnotation = cloneAnnotation(annotation);
  state.clipboardAnnotations = null;
  haken.bijKopie?.([state.clipboardAnnotation]);
  if (geschiedenis) {
    addToClipboardHistory([state.clipboardAnnotation]);
    shareAnnotationClipboard([state.clipboardAnnotation]);
  }
  // Reset the paste cascade so the first paste lands one step from the source
  // and each subsequent paste steps a further step (instead of every paste
  // stacking on the exact same spot, which made repeated Ctrl+V look like it
  // did nothing). De stap staat in schermpixels (plakVerschuivingPt).
  state._pasteSeq = 0;

  // Also copy image data to system clipboard so other apps can paste it
  let imageOnSystemClipboard = false;
  if ((annotation.type === 'image' || annotation.type === 'signature' || annotation.type === 'stamp') && annotation.imageData) {
    try {
      const img = imageCache.get(annotation.imageId);
      if (img && img.complete) {
        const canvas = document.createElement('canvas');
        canvas.width = img.naturalWidth || annotation.width;
        canvas.height = img.naturalHeight || annotation.height;
        const ctx = canvas.getContext('2d');
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        canvas.toBlob((blob) => {
          if (blob) {
            navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]).catch(() => {});
          } else if (geschiedenis) {
            markSystemClipboard();
          }
        }, 'image/png');
        imageOnSystemClipboard = true;
      }
    } catch (_) {}
  }
  // Every other copy by the user replaces the system clipboard too (#1353).
  if (geschiedenis && !imageOnSystemClipboard) markSystemClipboard();

  updateStatusMessage('Annotation copied');
}

// Paste from the ribbon and the context menus (handles both images and
// annotations): the same choice as Ctrl+V, see pasteNewestCopy.
export function pasteFromClipboard() {
  if (!getActiveDocument()?.pdfDoc) return;

  // Annotations copied while the app stayed in front are the newest copy;
  // otherwise the system clipboard has to be looked at.
  if (!hasAnnotationCopy() || annotationCopyOutOfFocus()) {
    // Try triggering a native paste event which the handlePaste listener
    // (keyboard-handlers.js) will pick up. This avoids
    // navigator.clipboard.read(), which requires explicit browser permission.
    let didPaste = false;
    try { didPaste = document.execCommand('paste'); } catch (_) {}
    if (didPaste) return;
  }
  // execCommand('paste') not supported (most WebViews): read the image here.
  return pasteNewestCopy(readSystemClipboardImage);
}

// Middelpunt van het ZICHTBARE deel van een pagina, in app-annotatie-
// coördinaten (scale = 1, oorsprong linksboven op die pagina).
//
// Plakken rekende voorheen met `pdfContainer.scrollTop/scrollLeft` opgeteld bij
// de canvas-rect. In de doorlopende weergave is die scroll document-breed: op
// pagina 5 leverde dat een y van duizenden punten op, ver buiten een pagina van
// ~842 pt — de geplakte afbeelding landde onzichtbaar naast het papier. Ook in
// enkelpagina-weergave klopte het niet bij zoom ≠ 100%, omdat CSS-pixels niet
// door de schaal werden gedeeld. Positioneren t.o.v. de pagina zelf lost beide
// op en houdt het plakken per pagina correct.
export function visibleCenterOnPage(pageNum) {
  const doc = getActiveDocument();
  // Via de centrale scherm↔pagina-omrekening: klopt ook met de verschuiving
  // van de enkelpagina-viewport en met een gedraaide weergave (#200).
  const maat = paginaMaat(pageNum, doc);
  const paginaOpScherm = maat
    ? paginaRectNaarClient(pageNum, { x: 0, y: 0, width: maat.breedte, height: maat.hoogte }, doc)
    : null;
  if (paginaOpScherm && pdfContainer?.getBoundingClientRect) {
    const vr = pdfContainer.getBoundingClientRect();
    const cr = {
      left: paginaOpScherm.left, top: paginaOpScherm.top,
      right: paginaOpScherm.left + paginaOpScherm.width, bottom: paginaOpScherm.top + paginaOpScherm.height,
    };
    const left = Math.max(cr.left, vr.left);
    const right = Math.min(cr.right, vr.right);
    const top = Math.max(cr.top, vr.top);
    const bottom = Math.min(cr.bottom, vr.bottom);
    const cx = right > left ? (left + right) / 2 : (cr.left + cr.right) / 2;
    const cy = bottom > top ? (top + bottom) / 2 : (cr.top + cr.bottom) / 2;
    const p = clientNaarPagina(pageNum, cx, cy, doc);
    if (p) return p;
  }
  const scale = doc?.scale || 1;
  let canvas = annotationCanvas;
  if (doc?.viewMode === 'continuous') {
    // Paginamaat/-oorsprong = de canvas-container (het annotatiecanvas zelf
    // is een viewport-uitsnede).
    canvas = document.querySelector(`.page-wrapper[data-page="${pageNum}"] .canvas-container-cont`) || canvas;
  }
  if (!canvas?.getBoundingClientRect || !pdfContainer?.getBoundingClientRect) return null;
  const cr = canvas.getBoundingClientRect();
  const vr = pdfContainer.getBoundingClientRect();
  // Doorsnede van pagina en kijkvenster; valt de pagina buiten beeld, dan het
  // midden van de pagina zelf.
  const left = Math.max(cr.left, vr.left);
  const right = Math.min(cr.right, vr.right);
  const top = Math.max(cr.top, vr.top);
  const bottom = Math.min(cr.bottom, vr.bottom);
  const cx = right > left ? (left + right) / 2 : (cr.left + cr.right) / 2;
  const cy = bottom > top ? (top + bottom) / 2 : (cr.top + cr.bottom) / 2;
  return { x: (cx - cr.left) / scale, y: (cy - cr.top) / scale };
}

// Paste image from blob
/**
 * Place an image on the page the user is looking at (under the mouse, else the
 * centre of the view). `maat` {width, height} gives the size in page units;
 * without it the image's own pixel size counts, capped for huge images.
 */
export async function pasteImageFromBlob(blob, { maat = null } = {}) {
  const imageId = generateImageId();
  const url = URL.createObjectURL(blob);

  // Create image element and wait for it to load
  const img = new Image();
  img.src = url;

  await new Promise((resolve, reject) => {
    img.onload = resolve;
    img.onerror = reject;
  });

  // Convert blob URL to data URL for serialization/saving
  const dataUrl = await new Promise((resolve) => {
    const reader = new FileReader();
    reader.onloadend = () => resolve(reader.result);
    reader.readAsDataURL(blob);
  });

  // Store in cache
  imageCache.set(imageId, img);

  // Default annotation size — only cap when the image is REALLY huge so
  // the user isn't surprised by a paste covering the entire page. The old
  // 400px cap aggressively downscaled even modest screenshots (e.g. a
  // Revit detail at 1200×900 → 400×300), which combined with canvas
  // image-smoothing made every paste look blurry. Use 1500px instead and
  // rely on `image-smoothing-quality: 'high'` (set in rendering.js) for
  // the remaining downscale.
  let width = img.naturalWidth;
  let height = img.naturalHeight;
  const maxSize = 1500;

  if (maat && maat.width > 0 && maat.height > 0) {
    // A screenshot keeps the size of the area it was taken from.
    width = maat.width;
    height = maat.height;
  } else if (width > maxSize || height > maxSize) {
    const ratio = Math.min(maxSize / width, maxSize / height);
    width *= ratio;
    height *= ratio;
  }

  // Plaats op de pagina die de gebruiker op dat moment bekijkt, of, met de
  // muis boven een pagina, gecentreerd op de muis (#928).
  const plek = plekOnderMuis();
  const targetPage = plek ? plek.page : (getActiveDocument()?.currentPage || 1);
  const center = plek || visibleCenterOnPage(targetPage);
  const x = center ? center.x - (width / 2) : 10;
  const y = center ? center.y - (height / 2) : 10;

  // Create image annotation
  const annotation = {
    id: Date.now().toString(36) + Math.random().toString(36).substr(2, 9),
    type: 'image',
    page: targetPage,
    x: Math.max(10, x),
    y: Math.max(10, y),
    width: width,
    height: height,
    // Rechtop op het scherm, ook in een gedraaide weergave (#200).
    rotation: rechtopRotatie(),
    imageId: imageId,
    imageData: dataUrl, // data:image/... URL for PDF embedding
    originalWidth: img.naturalWidth,
    originalHeight: img.naturalHeight,
    lockAspectRatio: true, // images keep their original w:h on resize by default
    // Crop (bijsnijden) fractions per side, 0 = no crop. Present from the
    // start so property-change undo snapshots always contain the keys.
    cropLeft: 0, cropTop: 0, cropRight: 0, cropBottom: 0,
    opacity: 1,
    locked: false,
    printable: true,
    author: state.defaultAuthor,
    subject: '',
    createdAt: new Date().toISOString(),
    modifiedAt: new Date().toISOString()
  };

  const _pasteDoc1 = getActiveDocument();
  if (_pasteDoc1) _pasteDoc1.annotations.push(annotation);
  recordAdd(annotation, { copy: true });
  if (_pasteDoc1) { _pasteDoc1.selectedAnnotation = annotation; _pasteDoc1.selectedAnnotations = [annotation]; }
  showProperties(annotation);

  if (getActiveDocument()?.viewMode === 'continuous') {
    redrawContinuous();
  } else {
    redrawAnnotations();
  }

  updateStatusMessage('Image pasted');
}

// Paste annotation from internal clipboard
export function pasteAnnotation({ bijMuis = true, _synced = false } = {}) {
  if (!_synced) {
    const doc=getActiveDocument(), pending=refreshAnnotationClipboard();
    if (pending) return pending.then(()=>{
      if (!pasteTargetUnchanged(doc)) return;
      return state.clipboardAnnotations?.length>1 ? pasteAnnotations({_synced:true}) : pasteAnnotation({bijMuis,_synced:true});
    });
  }
  if (!state.clipboardAnnotation || !getActiveDocument()?.pdfDoc) return;

  const newAnnotation = cloneAnnotation(state.clipboardAnnotation);

  // Cascade each paste by an extra step so repeated Ctrl+V steps down-right
  // instead of stacking every copy on the same spot. De stap staat in
  // SCHERMpixels (px / zoom): bij klein werken op hoge zoom viel de kopie
  // met 20 pt (1280 px bij 6400 %) buiten beeld.
  state._pasteSeq = (state._pasteSeq || 0) + 1;
  const off = plakVerschuivingPt(state._pasteSeq, getEffectiveScale());
  applyMoveRigid(newAnnotation, off, off);

  // Update page, id, and timestamps
  newAnnotation.id = Date.now().toString(36) + Math.random().toString(36).substr(2, 9);
  newAnnotation.page = getActiveDocument()?.currentPage || 1;
  newAnnotation.createdAt = new Date().toISOString();
  newAnnotation.modifiedAt = new Date().toISOString();
  // Muis boven een pagina: de kopie op de muis centreren (#928).
  const plek = bijMuis ? plekOnderMuis() : null;
  if (plek) centreerOp([newAnnotation], plek);
  // Een losse helft van een vervanging (#508) hoort niet bij het origineel;
  // de kopie krijgt bij opslaan een eigen /NM.
  relinkPastedCorrections([state.clipboardAnnotation], [newAnnotation]);
  relinkCopiedZones([state.clipboardAnnotation], [newAnnotation]);

  // For images/signatures, need to copy the cached image
  if (newAnnotation.type === 'image' || newAnnotation.type === 'signature') {
    const newImageId = generateImageId();
    const originalImg = imageCache.get(state.clipboardAnnotation.imageId);
    if (originalImg) {
      imageCache.set(newImageId, originalImg);
    }
    newAnnotation.imageId = newImageId;
  }

  const _pasteDoc2 = getActiveDocument();
  metPosten([newAnnotation], () => {
    if (_pasteDoc2) _pasteDoc2.annotations.push(newAnnotation);
    recordAdd(newAnnotation, { copy: true });
  });
  if (_pasteDoc2) { _pasteDoc2.selectedAnnotation = newAnnotation; _pasteDoc2.selectedAnnotations = [newAnnotation]; }
  showProperties(newAnnotation);

  if (getActiveDocument()?.viewMode === 'continuous') {
    redrawContinuous();
  } else {
    redrawAnnotations();
  }

  updateStatusMessage('Annotation pasted');
}

// Duplicate selected annotation
export function duplicateAnnotation() {
  const _dupDoc = getActiveDocument();
  if (!_dupDoc?.selectedAnnotation) return;

  // Dupliceren is geen kopieeractie van de gebruiker: niet in de
  // klembordgeschiedenis, en de kopie volgt de cascade, niet de muis.
  copyAnnotation(_dupDoc.selectedAnnotation, { geschiedenis: false });
  pasteAnnotation({ bijMuis: false, _synced: true });
}

// Copy multiple annotations to internal clipboard
export function copyAnnotations(annotations) {
  // Voor de plak-voorrangsregel: intern klembord is alleen 'verser' dan het
  // systeemklembord zolang de app sindsdien niet uit focus is geweest.
  state._internalCopyAt = Date.now();
  if (!annotations || annotations.length === 0) return;
  // De selectie volgt de klikvolgorde; de documentlijst volgt de tekenvolgorde.
  // Bewaar die laatste ook in de geschiedenis en het gedeelde klembord (#1473).
  const order = new Map((getActiveDocument()?.annotations || []).map((a, i) => [a.id, i]));
  const ordered = [...annotations].sort((a, b) =>
    (order.get(a.id) ?? Infinity) - (order.get(b.id) ?? Infinity));
  state.clipboardAnnotations = ordered.map(a => cloneAnnotation(a));
  state.clipboardAnnotation = state.clipboardAnnotations[0]; // backward compat
  haken.bijKopie?.(state.clipboardAnnotations);
  addToClipboardHistory(state.clipboardAnnotations);
  shareAnnotationClipboard(state.clipboardAnnotations);
  markSystemClipboard();
  state._pasteSeq = 0; // reset paste cascade (see copyAnnotation)
  updateStatusMessage(`${annotations.length} annotations copied`);
}

// Paste multiple annotations from internal clipboard
export function pasteAnnotations({ _synced = false } = {}) {
  if (!_synced) {
    const doc=getActiveDocument(), pending=refreshAnnotationClipboard();
    if (pending) return pending.then(()=>{ if (pasteTargetUnchanged(doc)) return pasteAnnotations({_synced:true}); });
  }
  if (!state.clipboardAnnotations || state.clipboardAnnotations.length === 0) {
    if (state.clipboardAnnotation) {
      pasteAnnotation();
      return;
    }
    return;
  }

  // Cascade each paste batch by an extra step (see pasteAnnotation).
  state._pasteSeq = (state._pasteSeq || 0) + 1;
  const off = plakVerschuivingPt(state._pasteSeq, getEffectiveScale());
  const newAnnotations = [];
  for (const source of state.clipboardAnnotations) {
    const newAnn = cloneAnnotation(source);

    applyMoveRigid(newAnn, off, off);

    newAnn.id = Date.now().toString(36) + Math.random().toString(36).substr(2, 9);
    newAnn.page = getActiveDocument()?.currentPage || 1;
    newAnn.createdAt = new Date().toISOString();
    newAnn.modifiedAt = new Date().toISOString();

    if (newAnn.type === 'image' || newAnn.type === 'signature') {
      const newImageId = generateImageId();
      const originalImg = imageCache.get(source.imageId);
      if (originalImg) imageCache.set(newImageId, originalImg);
      newAnn.imageId = newImageId;
    }

    newAnnotations.push(newAnn);
  }
  // Muis boven een pagina: de hele groep op de muis centreren (#928).
  const plek = plekOnderMuis();
  if (plek) centreerOp(newAnnotations, plek);
  // Vervangingen (#508) koppelen aan hun eigen kopie, niet aan het origineel.
  relinkPastedCorrections(state.clipboardAnnotations, newAnnotations);
  relinkCopiedZones(state.clipboardAnnotations, newAnnotations);
  const _pasteDocAdd = getActiveDocument();
  metPosten(newAnnotations, () => {
    if (_pasteDocAdd) _pasteDocAdd.annotations.push(...newAnnotations);
    recordBulkAdd(newAnnotations);
  });
  const _pasteDoc3 = getActiveDocument();
  if (_pasteDoc3) {
    _pasteDoc3.selectedAnnotations = newAnnotations;
    _pasteDoc3.selectedAnnotation = newAnnotations.length > 0 ? newAnnotations[0] : null;
  }

  if (newAnnotations.length === 1) {
    showProperties(newAnnotations[0]);
  } else {
    showMultiSelectionProperties();
  }

  if (getActiveDocument()?.viewMode === 'continuous') {
    redrawContinuous();
  } else {
    redrawAnnotations();
  }

  updateStatusMessage(`${newAnnotations.length} annotations pasted`);
}

// "Plakken op plaats" (paste in place) — GitHub issue #269.
// Plakt het interne clipboard op de HUIDIGE pagina op exact dezelfde
// coördinaten (positie, afmetingen, rotatie) als het origineel — handig om
// markeringen van de ene verdiepings-pagina op de volgende te stempelen.
// Herhaalbaar: navigeer naar de volgende pagina en plak opnieuw. De gewone
// Plakken (Ctrl+V, met stap-cascade) blijft onaangetast.
export function pasteAnnotationsInPlace({ _synced = false } = {}) {
  if (!_synced) {
    const doc=getActiveDocument(), pending=refreshAnnotationClipboard();
    if (pending) return pending.then(()=>{ if (pasteTargetUnchanged(doc)) return pasteAnnotationsInPlace({_synced:true}); });
  }
  const doc = getActiveDocument();
  if (!doc?.pdfDoc) return;

  const sources = (state.clipboardAnnotations && state.clipboardAnnotations.length > 0)
    ? state.clipboardAnnotations
    : (state.clipboardAnnotation ? [state.clipboardAnnotation] : []);
  if (sources.length === 0) return;

  // Pure kloon-logica (testbaar in Node): nieuwe id's + huidige pagina,
  // posities exact behouden.
  const newAnnotations = cloneAnnotationsInPlace(sources, doc.currentPage || 1);

  for (let i = 0; i < newAnnotations.length; i++) {
    const newAnn = newAnnotations[i];
    // Afbeeldingen/handtekeningen refereren de gedeelde image-cache —
    // registreer per kloon een vers image-id (zelfde patroon als
    // pasteAnnotation/pasteAnnotations hierboven).
    if (newAnn.type === 'image' || newAnn.type === 'signature') {
      const newImageId = generateImageId();
      const originalImg = imageCache.get(sources[i].imageId);
      if (originalImg) imageCache.set(newImageId, originalImg);
      newAnn.imageId = newImageId;
    }
  }

  // Ongedaan maken via het bestaande undo-command-pad.
  metPosten(newAnnotations, () => {
    doc.annotations.push(...newAnnotations);
    if (newAnnotations.length === 1) recordAdd(newAnnotations[0], { copy: true });
    else recordBulkAdd(newAnnotations);
  });

  doc.selectedAnnotations = newAnnotations;
  doc.selectedAnnotation = newAnnotations[0];
  if (newAnnotations.length === 1) {
    showProperties(newAnnotations[0]);
  } else {
    showMultiSelectionProperties();
  }

  if (doc.viewMode === 'continuous') {
    redrawContinuous();
  } else {
    redrawAnnotations();
  }

  updateStatusMessage(newAnnotations.length === 1
    ? 'Annotation pasted in place'
    : `${newAnnotations.length} annotations pasted in place`);
}
