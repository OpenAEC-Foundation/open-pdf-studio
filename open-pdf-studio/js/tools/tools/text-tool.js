import { applyToolTransform } from '../tool-context.js';
import { overrideStampMaat } from '../../annotations/svg-real-size.js';
import { huidigeSymboolSchaal } from '../../symbols/symbol-scale-store.js';
import { symbolInsertPreviewStyle } from '../../symbols/symbol-insert-format-store.js';
import { stampPxPerMm, stampPtPerPapierMm } from '../../annotations/stamp-scale.js';
import { getActiveDocument } from '../../core/state.js';
import { isMobile } from '../../core/platform.js';
import { zetRechtopRond } from '../../pdf/weergave-ruimte.js';
import { blendCanvasWaarde } from '../../annotations/blend-modes.js';
import { paletZichtbaar } from '../../annotations/stamp-palet-status.js';
import { stempelKeuze, wisStempelKeuze, stempelKeuzeMaat, stempelKeuzeNaam } from '../../annotations/stamp-keuze.js';
import { naturalStampSize } from '../../annotations/dynamic-stamp-layout.js';

/**
 * Text tools — comment, text, stamp, signature, editText
 * These are single-click placement tools that delegate to existing modules
 */
export const commentTool = {
  name: 'comment',
  cursor: 'crosshair',
  tapOnRelease: true,

  onPointerDown(ctx) {
    ctx.addComment(ctx.x, ctx.y);
    // Auto-reset to select tool
    import("../../tools/manager.js").then(m => m.maybeRevertToSelect && m.maybeRevertToSelect());
  },
};

// Bijlage-annotatie (#376): klik, kies een bestand, het pictogram staat er.
export const fileAttachmentTool = {
  name: 'fileAttachment',
  cursor: 'crosshair',
  tapOnRelease: true,

  onPointerDown(ctx, e) {
    if (e && (e.button === 2 || e.detail === 2)) return;
    const { x, y, pageNum } = ctx;
    import('../../ui/bijlage-annotaties.js')
      .then((m) => m.plaatsBijlageAnnotatie(x, y, pageNum))
      .catch((err) => console.error('[fileAttachment] place failed', err))
      .finally(() => import('../../tools/manager.js').then((m) => m.maybeRevertToSelect && m.maybeRevertToSelect()));
  },
};

export const textTool = {
  name: 'text',
  cursor: 'text',
  tapOnRelease: true,

  onPointerDown(ctx) {
    const { state, pageNum, canvas } = ctx;
    if (ctx.viewMode === 'continuous') {
      ctx.addTextAnnotation(ctx.x, ctx.y, pageNum, canvas);
    } else {
      // Ook hier de aangeklikte pagina mee: het tekstvenster komt ertussen
      // (#1006).
      ctx.addTextAnnotation(ctx.x, ctx.y, pageNum);
    }
    if (isMobile()) import('../../tools/manager.js').then((m) => m.maybeRevertToSelect());
  },
};

// Preview of the stamp chosen in the picker, under the cursor: the size and
// place it gets with a click.
function tekenStempelKeuze(ctx, keuze) {
  const maat = stempelKeuzeMaat(keuze, (template) => naturalStampSize(template, {}));
  if (!maat) return;
  const { width: w, height: h } = maat;
  ctx.redraw();
  const c = ctx.canvasCtx;
  c.save();
  applyToolTransform(c);
  zetRechtopRond(c, ctx.x, ctx.y);
  c.globalAlpha = 0.6;
  if (keuze.soort === 'afbeelding' && keuze.img) {
    c.drawImage(keuze.img, ctx.x - w / 2, ctx.y - h / 2, w, h);
  } else {
    const kleur = keuze.stamp?.color || '#3b82f6';
    c.strokeStyle = kleur;
    c.fillStyle = kleur;
    // Same frame and text size as the placed text stamp (rendering.js).
    c.lineWidth = 2;
    c.beginPath();
    c.roundRect(ctx.x - w / 2, ctx.y - h / 2, w, h, Math.min(w, h) * 0.15);
    c.stroke();
    const naam = stempelKeuzeNaam(keuze);
    if (naam) {
      c.font = `bold ${Math.min(h * 0.5, 24)}px Arial`;
      c.textAlign = 'center';
      c.textBaseline = 'middle';
      c.fillText(naam, ctx.x, ctx.y, w * 0.9);
    }
  }
  c.restore();
}

export const stampTool = {
  name: 'stamp',
  cursor: 'crosshair',

  // Choosing the tool opens the picker straight away: first choose a stamp,
  // then place it with a click. A symbol from the library already is a choice.
  onActivate(ctx) {
    wisStempelKeuze();
    const ov = ctx?.state?.toolOverrides;
    if (ov?.stampSvg || ov?.stampImage) return;
    // The palette is open: the stamp is chosen there, no dialog.
    if (paletZichtbaar()) return;
    import('../../annotations/stamps.js')
      .then((m) => m.kiesStempelVooraf())
      .catch((err) => console.error('[stamp] picker failed', err));
  },

  onPointerDown(ctx, e) {
    if (e && e.button === 2) return;
    const { state } = ctx;
    if (state.toolOverrides?.stampSvg || state.toolOverrides?.stampImage) {
      ctx.placeOverrideStamp(ctx.x, ctx.y, ctx.pageNum);
      // Auto-reset to select tool
      import("../../tools/manager.js").then(m => m.maybeRevertToSelect && m.maybeRevertToSelect());
    } else if (stempelKeuze()) {
      // De aangeklikte pagina reist mee (#1006).
      ctx.plaatsGekozenStempel(ctx.x, ctx.y, ctx.pageNum);
      import("../../tools/manager.js").then(m => m.maybeRevertToSelect && m.maybeRevertToSelect());
    } else if (paletZichtbaar()) {
      // Nothing chosen yet: the palette shows the stamps.
      return;
    } else {
      // Nothing chosen (the picker was closed): choose at the clicked point.
      // De aangeklikte pagina reist mee met het keuzevenster (#1006).
      ctx.showStampPicker(ctx.x, ctx.y, ctx.pageNum);
    }
  },

  onPointerMove(ctx) {
    const { state } = ctx;
    const previewImg = state.toolOverrides?._previewImg;
    if (!previewImg && ctx.canvasCtx && stempelKeuze()) {
      tekenStempelKeuze(ctx, stempelKeuze());
      return;
    }
    if (!previewImg || !ctx.canvasCtx) return;

    // Zelfde maatbepaling als placeOverrideStamp, zodat de spookafbeelding
    // onder de cursor precies dekt wat er straks geplaatst wordt — ook met
    // de gekozen symboolschaal uit het palet (issue #357).
    const ov = state.toolOverrides;
    const page = ctx.pageNum || getActiveDocument()?.currentPage || 1;
    const { width: w, height: h } = overrideStampMaat(ov, {
      pxPerMm: stampPxPerMm(page, ctx.x, ctx.y),
      ptPerMmPapier: stampPtPerPapierMm(page),
      aspect: previewImg.naturalWidth / previewImg.naturalHeight,
      schaal: huidigeSymboolSchaal(),
    });

    // Redraw existing annotations then overlay the preview
    ctx.redraw();

    const canvasCtx = ctx.canvasCtx;
    canvasCtx.save();
    applyToolTransform(canvasCtx);
    // Zoals hij geplaatst wordt: rechtop op het scherm, ook gedraaid (#200).
    zetRechtopRond(canvasCtx, ctx.x, ctx.y);
    // Gekozen dekking en mengmodus uit de invoegsessie (#587) tellen mee;
    // kleur en lijndikte zitten al in het voorbeeldraster.
    const stijl = symbolInsertPreviewStyle();
    canvasCtx.globalAlpha = 0.6 * stijl.opacity;
    canvasCtx.globalCompositeOperation = blendCanvasWaarde(stijl.blendMode);
    canvasCtx.drawImage(previewImg, ctx.x - w / 2, ctx.y - h / 2, w, h);
    canvasCtx.restore();
  },

  onDeactivate(ctx) {
    wisStempelKeuze();
    // Clear preview when switching away from stamp tool
    ctx.redraw();
  },
};

export const signatureTool = {
  name: 'signature',
  cursor: 'crosshair',
  tapOnRelease: true,

  onPointerDown(ctx) {
    // De pagina onder de klik, niet de huidige: in de weergave met twee
    // pagina's is dat de linker (#1006).
    ctx.showSignatureDialog(ctx.x, ctx.y, ctx.pageNum);
    // Auto-reset to select tool
    import("../../tools/manager.js").then(m => m.maybeRevertToSelect && m.maybeRevertToSelect());
  },
};

export const editTextTool = {
  name: 'editText',
  cursor: 'text',

  onPointerDown(ctx) {
    const { x, y, pageNum, canvas } = ctx;
    const hitEdit = ctx.findTextEditAtPosition(x, y, pageNum, canvas);
    if (hitEdit) {
      ctx.startTextEditEditing(hitEdit, pageNum, canvas);
    }
  },
};
