import { For, Show, onMount, onCleanup, createSignal, createEffect, untrack } from 'solid-js';
import { notitieVan } from '../../pdf/loader/annotatie-opmerking.js';
import { getOpenPopups, closeStickyPopup, updatePopupText, updatePopupPosition, pruneStickyPopups } from '../stores/stickyNotePopupStore.js';
import { showAnnotationMenu } from '../stores/contextMenuStore.js';
import { storeShowProperties, updateAnnotProp } from '../stores/propertiesStore.js';
import { state, getActiveDocument } from '../../core/state.js';
import { annotationCanvas } from '../../ui/dom-elements.js';
import { redrawAnnotations, redrawContinuous } from '../../annotations/rendering.js';
import { cloneAnnotation } from '../../annotations/factory.js';
import { recordModify } from '../../core/undo-manager.js';
import { paginaNaarClient, clientNaarPagina } from '../../pdf/weergave-ruimte.js';
import { isMobile } from '../../core/platform.js';
import { klemInVak } from '../../mobile/gebaar-regels.js';
import { volgViewport } from '../../pdf/pdf-viewport.js';
import { WEERGAVE_GEDRAAID } from '../../pdf/weergave-draaien.js';

// Icon name to label mapping
const ICON_LABELS = {
  comment: 'Comment', note: 'Note', help: 'Help',
  insert: 'Insert Text', key: 'Key', newparagraph: 'New Paragraph',
  paragraph: 'Paragraph', check: 'Check', circle: 'Circle',
  cross: 'Cross', star: 'Star'
};

function lighten(hex, amount = 0.85) {
  const r = parseInt(hex.slice(1, 3), 16);
  const g = parseInt(hex.slice(3, 5), 16);
  const b = parseInt(hex.slice(5, 7), 16);
  return `rgb(${Math.round(r + (255 - r) * amount)},${Math.round(g + (255 - g) * amount)},${Math.round(b + (255 - b) * amount)})`;
}

function darken(hex, amount = 0.15) {
  const r = parseInt(hex.slice(1, 3), 16);
  const g = parseInt(hex.slice(3, 5), 16);
  const b = parseInt(hex.slice(5, 7), 16);
  const f = 1 - amount;
  return `rgb(${Math.round(r * f)},${Math.round(g * f)},${Math.round(b * f)})`;
}

// Canvas waartegen popup-posities gerekend worden. In de doorlopende
// weergave is het enkelpagina-#annotation-canvas 0×0 op de vensteroorsprong;
// dan moet het canvas van de PAGINA van de notitie gebruikt worden, anders
// verschijnt de popup linksboven in het venster en schrijft slepen verkeerde
// popupX/popupY terug.
function popupCanvas(a) {
  const doc = getActiveDocument();
  if (doc?.viewMode === 'continuous' && a?.page != null) {
    const c = document.querySelector(`.page-wrapper[data-page="${a.page}"] .canvas-container-cont`);
    return c;
  }
  return annotationCanvas || document.getElementById('annotation-canvas');
}

function StickyNotePopup(props) {
  let headerRef;
  let textareaRef;
  let popupRef;
  const [dragging, setDragging] = createSignal(false);
  const [resizing, setResizing] = createSignal(false);
  const [pageVisible, setPageVisible] = createSignal(false);
  const [viewRect, setViewRect] = createSignal(null);
  const [dragOffset, setDragOffset] = createSignal({ x: 0, y: 0 });
  const [localPos, setLocalPos] = createSignal({ x: 0, y: 0 });
  const initW = props.entry.annotation?.popupWidth || 230;
  const initH = props.entry.annotation?.popupHeight || 150;
  const [size, setSize] = createSignal({ w: initW, h: initH });
  const [hovered, setHovered] = createSignal(false);
  const [focused, setFocused] = createSignal(true); // starts focused on mount
  const [locked, setLocked] = createSignal(props.entry.annotation?.locked || false);

  const ann = () => props.entry.annotation;
  const isActive = () => hovered() || focused() || dragging();

  // Weergave draaien (#200): de notitie staat daarna ergens anders op het
  // scherm. De popup gaat mee zodra het beeld in de nieuwe stand staat, en
  // beweegt daarna nog mee tot het beeld stilstaat: in de doorlopende
  // weergave verschuift de pagina nog even, bv. als de formulierbalk boven de
  // pagina's na het opnieuw opbouwen terugkomt.
  const [weergaveTik, setWeergaveTik] = createSignal(0);
  let volgen = true;
  const naWeergaveGedraaid = () => {
    setWeergaveTik((n) => n + 1);
    let stil = 0;
    let frames = 0;
    let vorige = '';
    const volg = () => {
      if (!volgen || dragging()) return;
      setWeergaveTik((n) => n + 1);
      const p = localPos();
      const nu = `${Math.round(p.x)},${Math.round(p.y)}`;
      stil = nu === vorige ? stil + 1 : 0;
      vorige = nu;
      if (stil < 45 && ++frames < 240) requestAnimationFrame(volg);
    };
    requestAnimationFrame(volg);
  };
  window.addEventListener(WEERGAVE_GEDRAAID, naWeergaveGedraaid);
  onCleanup(() => {
    volgen = false;
    window.removeEventListener(WEERGAVE_GEDRAAID, naWeergaveGedraaid);
  });

  // Scrollen verandert DOM-rechthoeken zonder een store-write; de enkele
  // viewport verplaatst zijn pagina zelfs zonder DOM-scroll. Volg beide op
  // aanvraag, hooguit één herberekening per frame, zolang deze editor bestaat.
  onMount(() => {
    let frame = 0;
    const schedule = () => {
      if (!frame) frame = requestAnimationFrame(() => {
        frame = 0;
        setWeergaveTik(n => n + 1);
      });
    };
    const stopViewport = volgViewport(schedule);
    window.addEventListener('scroll', schedule, { capture: true, passive: true });
    window.addEventListener('resize', schedule);
    const container = document.getElementById('pdf-container');
    const resize = new ResizeObserver(schedule);
    const pages = new MutationObserver(schedule);
    if (container) {
      resize.observe(container);
      pages.observe(container, { childList: true, subtree: true });
    }
    schedule();
    onCleanup(() => {
      stopViewport(); resize.disconnect(); pages.disconnect();
      window.removeEventListener('scroll', schedule, true);
      window.removeEventListener('resize', schedule);
      if (frame) cancelAnimationFrame(frame);
    });
  });

  // Calculate the page-anchored position
  createEffect(() => {
    weergaveTik();
    const a = ann();
    const doc = getActiveDocument();
    const container = document.getElementById('pdf-container');
    const bounds = container?.getBoundingClientRect();
    setViewRect(bounds);
    const canvas = popupCanvas(a);
    const onPage = a && doc && canvas && bounds?.width > 0 && bounds?.height > 0
      && (doc.viewMode === 'continuous' || (a.page ?? doc.currentPage) === doc.currentPage);
    const rect = canvas?.getBoundingClientRect();
    setPageVisible(!!onPage && (doc.viewMode !== 'continuous'
      || (rect.bottom > bounds.top && rect.top < bounds.bottom
        && rect.right > bounds.left && rect.left < bounds.right)));
    if (!onPage || dragging() || resizing()) return;
    const canvasRect = canvas.getBoundingClientRect();
    const scale = state.documents?.[state.activeDocumentIndex]?.scale || 1.5;

    const px = a.popupX !== undefined ? a.popupX : a.x + 30;
    const py = a.popupY !== undefined ? a.popupY : a.y;

    // Centrale omrekening: neemt de verschuiving van de viewport en een
    // gedraaide weergave (#200) mee. De stand van het beeld zelf niet volgen
    // (untrack): midden in het draaien klopt die nog niet; weergaveTik komt
    // als het beeld klaar is.
    const pagina = a.page ?? getActiveDocument()?.currentPage ?? 1;
    const opScherm = untrack(() => paginaNaarClient(pagina, px, py));
    if (opScherm) {
      // Een telefoon is smaller dan notitie plus popup: daar schuift de popup
      // het beeld in (#1503). De plek in het document blijft gelijk.
      setLocalPos(isMobile() ? klemInVak(opScherm, size(), bounds) : opScherm);
      return;
    }
    // De pagina staat (nog) niet in de doorlopende weergave, bv. tijdens het
    // opnieuw opbouwen: de popup laten staan in plaats van naar de
    // vensteroorsprong te springen.
    if (untrack(() => getActiveDocument()?.viewMode) === 'continuous') return;
    setLocalPos({
      x: canvasRect.left + px * scale,
      y: canvasRect.top + py * scale
    });
  });

  // Een fixed editor mag bij het wegscrollen niet over de werkbalk of een
  // zijpaneel blijven liggen. De schermpositie blijft ongewijzigd; alleen
  // het deel binnen de documentweergave is zichtbaar en aanklikbaar.
  const clip = () => {
    const r = viewRect(), p = localPos(), s = size();
    if (!r) return 'inset(100%)';
    return `inset(${Math.max(0, r.top - p.y)}px ${Math.max(0, p.x + s.w - r.right)}px ${Math.max(0, p.y + s.h - r.bottom)}px ${Math.max(0, r.left - p.x)}px)`;
  };

  // Sync active state to annotation for canvas leader rendering
  createEffect(() => {
    const active = isActive();
    const a = ann();
    if (a) {
      a._popupFocused = active;
      if (getActiveDocument()?.viewMode === 'continuous') redrawContinuous();
      else redrawAnnotations(true);
    }
  });

  const handleOutsideClick = (e) => {
    if (popupRef && !popupRef.contains(e.target)) {
      setFocused(false);
      if (textareaRef) textareaRef.blur();
    }
  };

  onMount(() => {
    if (textareaRef) {
      textareaRef.focus();
    }
    document.addEventListener('mousedown', handleOutsideClick);
  });

  onCleanup(() => {
    document.removeEventListener('mousedown', handleOutsideClick);
    const a = ann();
    if (a) a._popupFocused = false;
  });

  const handleMouseDown = (e) => {
    if (e.button !== 0) return;
    e.preventDefault();
    const before = cloneAnnotation(ann());
    setDragging(true);
    const pos = localPos();
    setDragOffset({ x: e.clientX - pos.x, y: e.clientY - pos.y });

    const handleMouseMove = (e) => {
      if (!dragging()) return;
      const newPos = {
        x: e.clientX - dragOffset().x,
        y: e.clientY - dragOffset().y
      };
      setLocalPos(newPos);

      // Update annotation position live so leader line follows during drag
      const canvas = popupCanvas(ann());
      if (canvas) {
        const canvasRect = canvas.getBoundingClientRect();
        const scale = state.documents?.[state.activeDocumentIndex]?.scale || 1.5;
        // Terug naar de paginaruimte, ook bij een gedraaide weergave (#200).
        const opPagina = clientNaarPagina(ann().page ?? getActiveDocument()?.currentPage ?? 1, newPos.x, newPos.y)
          || { x: (newPos.x - canvasRect.left) / scale, y: (newPos.y - canvasRect.top) / scale };
        updatePopupPosition(ann().id, opPagina.x, opPagina.y);
        if (getActiveDocument()?.viewMode === 'continuous') redrawContinuous();
        else redrawAnnotations(true);
      }
    };

    const handleMouseUp = () => {
      setDragging(false);
      document.removeEventListener('mousemove', handleMouseMove);
      document.removeEventListener('mouseup', handleMouseUp);
      const a = ann();
      if (a && (a.popupX !== before.popupX || a.popupY !== before.popupY)) {
        a.modifiedAt = new Date().toISOString();
        recordModify(a.id, before, a);
      }

      // Final redraw (non-lightweight)
      if (getActiveDocument()?.viewMode === 'continuous') redrawContinuous();
      else redrawAnnotations();
    };

    document.addEventListener('mousemove', handleMouseMove);
    document.addEventListener('mouseup', handleMouseUp);
  };

  // Resize from any edge or corner
  const handleEdgeResize = (edge, e) => {
    if (e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    setResizing(true);
    const startX = e.clientX;
    const startY = e.clientY;
    const startSize = size();
    const startPos = localPos();
    const before = cloneAnnotation(ann());
    let resized = false;

    const handleMouseMove = (e) => {
      const dx = e.clientX - startX;
      const dy = e.clientY - startY;
      let newW = startSize.w, newH = startSize.h;
      let newX = startPos.x, newY = startPos.y;

      if (edge.includes('r')) newW = Math.max(160, startSize.w + dx);
      if (edge.includes('b')) newH = Math.max(100, startSize.h + dy);
      if (edge.includes('l')) {
        newW = Math.max(160, startSize.w - dx);
        if (newW > 160) newX = startPos.x + dx;
      }
      if (edge.includes('t')) {
        newH = Math.max(100, startSize.h - dy);
        if (newH > 100) newY = startPos.y + dy;
      }

      setSize({ w: newW, h: newH });
      setLocalPos({ x: newX, y: newY });
      resized = newW !== startSize.w || newH !== startSize.h ||
        newX !== startPos.x || newY !== startPos.y;
    };

    const handleMouseUp = () => {
      document.removeEventListener('mousemove', handleMouseMove);
      document.removeEventListener('mouseup', handleMouseUp);
      // Save dimensions to annotation for next open
      const s = size();
      const a = ann();
      if (a && resized) {
        a.popupWidth = s.w;
        a.popupHeight = s.h;
        // Boven/links vergroten verschuift ook het paginapunt. Bewaar dat,
        // anders springt de editor bij de volgende scroll terug.
        const p = localPos();
        const point = clientNaarPagina(a.page ?? getActiveDocument()?.currentPage ?? 1, p.x, p.y);
        if (point) updatePopupPosition(a.id, point.x, point.y);
        a.modifiedAt = new Date().toISOString();
        recordModify(a.id, before, a);
      }
      setResizing(false);
    };

    document.addEventListener('mousemove', handleMouseMove);
    document.addEventListener('mouseup', handleMouseUp);
  };

  const handleKeyDown = (e) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      closeStickyPopup(ann().id);
    }
    // Prevent keyboard shortcuts while typing
    e.stopPropagation();
  };

  const handleInput = (e) => {
    updatePopupText(ann().id, e.target.value);
  };

  const handleClose = () => {
    closeStickyPopup(ann().id);
    if (getActiveDocument()?.viewMode === 'continuous') redrawContinuous();
    else redrawAnnotations();
  };

  const accentColor = () => ann()?.color || ann()?.fillColor || '#FFFF00';
  const bgColor = () => lighten(accentColor(), 0.85);
  const headerBg = () => accentColor();
  const borderColor = () => darken(accentColor(), 0.3);

  const iconLabel = () => ICON_LABELS[(ann()?.icon || 'comment').toLowerCase()] || 'Note';

  const formatDate = (isoStr) => {
    if (!isoStr) return '';
    try {
      const d = new Date(isoStr);
      const day = String(d.getDate()).padStart(2, '0');
      const months = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
      const mon = months[d.getMonth()];
      const yr = String(d.getFullYear()).slice(-2);
      const h = String(d.getHours()).padStart(2, '0');
      const m = String(d.getMinutes()).padStart(2, '0');
      const s = String(d.getSeconds()).padStart(2, '0');
      return `${day}-${mon}-${yr}, ${h}:${m}:${s}`;
    } catch {
      return '';
    }
  };

  return (
    <div
      ref={popupRef}
      class="sticky-popup"
      style={{
        visibility: pageVisible() ? 'visible' : 'hidden',
        'clip-path': clip(),
        left: `${localPos().x}px`,
        top: `${localPos().y}px`,
        width: `${size().w}px`,
        height: `${size().h}px`,
        'border-color': borderColor(),
        background: headerBg(),
        opacity: isActive() ? 1 : 0.75
      }}
      onMouseDown={(e) => {
        e.stopPropagation();
        const a = ann();
        if (a) {
          const _d = getActiveDocument();
          if (_d) { _d.selectedAnnotations = [a]; _d.selectedAnnotation = a; }
          storeShowProperties(a);
        }
      }}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      onFocusIn={() => setFocused(true)}
      onFocusOut={() => setFocused(false)}
    >
      <div
        class="sticky-popup-header"
        ref={headerRef}
        style={{ background: headerBg(), 'border-color': borderColor() }}
        onMouseDown={handleMouseDown}
      >
        <div class="sticky-popup-title-row">
          <span class="sticky-popup-label">
            <b>{iconLabel()}</b> - [{ann()?.author || 'User'}]
          </span>
          <span class="sticky-popup-date">
            {formatDate(ann()?.modifiedAt || ann()?.createdAt)}
          </span>
        </div>
        <button class="sticky-popup-close" onClick={handleClose}>&times;</button>
      </div>
      <textarea
        ref={textareaRef}
        class="sticky-popup-textarea"
        dir="auto"
        style={{ background: bgColor() }}
        value={notitieVan(ann())}
        onInput={handleInput}
        onKeyDown={handleKeyDown}
      />
      <div class="sticky-popup-footer" style={{ background: headerBg(), 'border-color': borderColor() }}>
        <div class="sticky-popup-footer-left">
          <button
            class="sticky-popup-menu-btn"
            title="Options"
            onClick={(e) => {
              e.stopPropagation();
              const rect = e.currentTarget.getBoundingClientRect();
              const _d2 = getActiveDocument();
              if (_d2) { _d2.selectedAnnotations = [ann()]; _d2.selectedAnnotation = ann(); }
              showAnnotationMenu(rect.left, rect.top - 4, ann());
            }}
          >&#8230;</button>
          <button
            class="sticky-popup-lock-btn"
            title={locked() ? 'Locked' : 'Unlocked'}
            onClick={(e) => {
              e.stopPropagation();
              const a = ann();
              if (!a) return;
              const newVal = !a.locked;
              // Update via properties store for undo support + panel sync
              const _d3 = getActiveDocument();
              if (_d3) { _d3.selectedAnnotations = [a]; _d3.selectedAnnotation = a; }
              storeShowProperties(a);
              updateAnnotProp('locked', newVal);
              setLocked(newVal);
            }}
          >{locked() ? '\u{1F512}' : '\u{1F513}'}</button>
        </div>
        <button class="sticky-popup-reply-btn" style={{ 'border-color': borderColor() }}>Reply</button>
      </div>
      {/* Edge resize handles */}
      <div class="sticky-popup-edge edge-t" onMouseDown={(e) => handleEdgeResize('t', e)} />
      <div class="sticky-popup-edge edge-b" onMouseDown={(e) => handleEdgeResize('b', e)} />
      <div class="sticky-popup-edge edge-l" onMouseDown={(e) => handleEdgeResize('l', e)} />
      <div class="sticky-popup-edge edge-r" onMouseDown={(e) => handleEdgeResize('r', e)} />
      <div class="sticky-popup-edge edge-tl" onMouseDown={(e) => handleEdgeResize('tl', e)} />
      <div class="sticky-popup-edge edge-tr" onMouseDown={(e) => handleEdgeResize('tr', e)} />
      <div class="sticky-popup-edge edge-bl" onMouseDown={(e) => handleEdgeResize('bl', e)} />
      <div class="sticky-popup-edge edge-br" onMouseDown={(e) => handleEdgeResize('br', e)} />
    </div>
  );
}

export default function StickyNotePopupHost() {
  createEffect(() => {
    // Also check newly opened editors, including after undo/redo.
    if (getOpenPopups().length === 0) return;
    const annotations = [...(getActiveDocument()?.annotations || [])];
    untrack(() => pruneStickyPopups(annotations));
  });
  return (
    <For each={getOpenPopups()}>
      {(entry) => <StickyNotePopup entry={entry} />}
    </For>
  );
}
