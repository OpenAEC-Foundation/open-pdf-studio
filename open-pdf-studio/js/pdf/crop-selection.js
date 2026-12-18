import { getActiveDocument } from '../core/state.js';
import { getCachedPdfBytes, laadAnnotatiesVoorPaginas, isPdfAReadOnly } from './loader.js';
import { getCacheKey, reloadFromBytes } from './page-manager.js';
import { parsePageRange } from './exporter.js';
import { recordPageStructure } from '../core/undo-manager.js';
import { showLoading, hideLoading } from '../ui/chrome/dialogs.js';
import { PDFDocument } from 'pdf-lib';
import { cropBoxFromSelection, intersectCrop } from './crop-selection-geometry.js';
import { paginaViewport } from './pagina-viewport.js';
import { cropOriginShift } from './crop-margins-geometrie.js';
import { cloneAnnotation } from '../annotations/factory.js';
import { applyMoveRigid } from '../annotations/transforms.js';
import { schrijfFormulierWaarden } from './saver.js';
import i18next from '../i18n/config.js';

// De dialoog bewaart een functie, niet een PDF.js-object in een reactieve store.
// Bij wisselen/herladen van het brondocument is de selectie niet meer geldig.
export function selectionIsCurrent(selection) {
  return !!selection?.isCurrent?.() && !isPdfAReadOnly();
}

export async function cropSelection(selection, applyTo, rangeStr = '') {
  const empty = { cropped: 0, skipped: 0, stale: true };
  if (!selectionIsCurrent(selection)) return empty;
  const doc = getActiveDocument(), source = doc.pdfDoc;
  const key = getCacheKey(), bytes = getCachedPdfBytes(key);
  if (!bytes) return empty;
  const valid = () => selectionIsCurrent(selection) && getActiveDocument() === doc && doc.pdfDoc === source
    && getCachedPdfBytes(key) === bytes;
  const allPages = Array.from({ length: source.numPages }, (_, i) => i + 1);
  const numbers = applyTo === 'current' ? [selection.pageNum] : applyTo === 'all' ? allPages
    : parsePageRange(rangeStr, source.numPages);
  if (!numbers.length) return { cropped: 0, skipped: 0, invalidRange: true };
  showLoading(i18next.t('dialogs:cropSelection.applying'));
  try {
    const sourcePage = await source.getPage(selection.pageNum);
    if (!valid()) return empty;
    const viewport = (p, n) => paginaViewport(p, { scale: 1,
      rotation: (p.rotate + (doc.pageRotations[n] || 0)) % 360 });
    const crop = cropBoxFromSelection(selection.rect, viewport(sourcePage, selection.pageNum), sourcePage.view);
    if (!crop) return { cropped: 0, skipped: numbers.length };
    const changes = [];
    for (const n of numbers) {
      const p = await source.getPage(n);
      if (!valid()) return empty;
      const clipped = intersectCrop(crop, p.view);
      if (clipped) changes.push({ n, crop: clipped, viewport: viewport(p, n) });
    }
    if (!changes.length) return { cropped: 0, skipped: numbers.length };
    // Ook annotaties van nog niet bezochte pagina's bewaren bij herladen/undo.
    for (const n of allPages) {
      await laadAnnotatiesVoorPaginas(doc, [n]);
      if (!valid()) return empty;
    }
    const lib = await PDFDocument.load(bytes.slice(), { ignoreEncryption: true });
    if (!valid()) return empty;
    schrijfFormulierWaarden(lib, doc);
    const oldBytes = new Uint8Array(await lib.save());
    if (!valid()) return empty;
    const oldAnnotations = doc.annotations.map(cloneAnnotation);
    const annotations = oldAnnotations.map(cloneAnnotation);
    const rotations = { ...doc.pageRotations }, pageNum = doc.currentPage;
    for (const change of changes) {
      const c = change.crop;
      lib.getPage(change.n - 1).setCropBox(c.x, c.y, c.width, c.height);
      const { dx, dy } = cropOriginShift(c, change.viewport);
      for (const a of annotations) if (a.page === change.n) applyMoveRigid(a, dx, dy);
    }
    const newBytes = new Uint8Array(await lib.save());
    if (!valid()) return empty;
    await reloadFromBytes(newBytes, annotations, rotations, pageNum, null, doc);
    recordPageStructure(oldBytes, oldAnnotations, rotations, pageNum,
      newBytes, annotations, rotations, pageNum, { doc });
    return { cropped: changes.length, skipped: numbers.length - changes.length };
  } finally { hideLoading(); }
}
