import { Show, createEffect, createSignal, untrack } from 'solid-js';
import {
  active, editorStyle, text, setText, setLineRuns, initialLines, initRevision,
  keyDownHandler, blurHandler, selectOnFocus, setSelectOnFocus, dragHandlers,
} from '../stores/pdfTextEditStore.js';
import { normalizeRuns, runsPlainText } from '../../text/text-edit-appearance.js';
import { parseEditorDom } from '../../text/editor-dom-parse.js';
import { runsNaarHtml, tabSpacerHtml } from '../../text/run-opmaak.js';

// Contenteditable overlay voor het bewerken van bestaande PDF-tekst.
// Contenteditable (i.p.v. textarea) zodat inline opmaak — losse woorden vet of
// cursief via Ctrl+B / Ctrl+I — zichtbaar en uitleesbaar is. De DOM is tijdens
// het bewerken de bron van waarheid; elke invoer wordt geparseerd naar runs
// per regel ({ text, bold, italic }) in de store.

// Draaiing (graden rechtsom) van de editor, uit zijn transform-stijl: een
// gedraaide pagina of een gedraaide weergave (#200) draait de editor mee.
function editorHoek(st) {
  const m = /rotate\((-?\d+(?:\.\d+)?)deg\)/.exec(String(st?.transform || ''));
  const hoek = m ? Number(m[1]) : 0;
  return ((Math.round(hoek) % 360) + 360) % 360;
}

// Afstand langs de regel (de x-as van de editor) tussen het begin van de
// regel en een element, uit hun schermrechthoeken. Staat de editor een
// kwartslag gedraaid, dan loopt die as op het scherm verticaal of terug.
function xLangsRegel(elRect, lijnRect, hoek) {
  switch (hoek) {
    case 90: return elRect.top - lijnRect.top;
    case 180: return lijnRect.right - elRect.right;
    case 270: return lijnRect.bottom - elRect.bottom;
    default: return elRect.left - lijnRect.left;
  }
}

// Bouw de initiële DOM: één <div> per regel; runs volgens run-opmaak.js; lege
// regel <br>. Een rechts-naar-links regel (#1607) krijgt dir="rtl".
function buildInitialHtml(lines, plainText) {
  const rows = lines || String(plainText ?? '').split('\n').map(t => [{ text: t, bold: false, italic: false }]);
  return rows.map(row => {
    const runs = Array.isArray(row) ? row : (row?.runs || []);
    const style = Array.isArray(row) ? null : (row?.style || null);
    const stops = (!Array.isArray(row) && Array.isArray(row?.tabStops)) ? row.tabStops : null;
    const inner = runsNaarHtml(runs, { stops, pxPerPt: Number(style?.pxPerPt) || 1 });
    let st = '';
    if (style) {
      const parts = [];
      const scaleX = Number.isFinite(style.scaleX) && style.scaleX > 0 ? style.scaleX : 1;
      if (scaleX !== 1) {
        parts.push(`transform: scaleX(${scaleX})`, 'transform-origin: left center', `--line-scale: ${scaleX}`);
      }
      if (Number.isFinite(style.spacingPx)) parts.push(`letter-spacing: ${style.spacingPx / scaleX}px`);
      if (style.fontFamily) parts.push(`font-family: ${String(style.fontFamily).replace(/"/g, '&quot;')}`);
      if (Number(style.fontSizePx) > 0) parts.push(`font-size: ${Number(style.fontSizePx)}px`);
      if (style.color) parts.push(`color: ${style.color}`);
      if (parts.length) st = ` style="${parts.join('; ')}"`;
    }
    const dir = !Array.isArray(row) && row?.dir ? ` dir="${row.dir}"` : '';
    return `<div${st}${dir}>${inner || '<br>'}</div>`;
  }).join('');
}

export default function PdfTextEditOverlay() {
  let editorRef;
  // Linkerkant van een meegegroeide rechts-naar-links editor, voor de grip.
  const [rtlLinks, setRtlLinks] = createSignal(null);

  const syncFromDom = () => {
    if (!editorRef) return;
    const lines = parseEditorDom(editorRef);
    setLineRuns(lines);
    setText(lines.map(runsPlainText).join('\n'));
  };

  // Per-spacer-breedtes leggen: elke tab krijgt precies de breedte die het
  // volgende segment op zijn doel-x (data-stop) brengt. Spacers zonder
  // doel-x (nieuw getypte tab) springen naar de eerstvolgende raster-stop en
  // leggen die vast. Volgorde links-naar-rechts: latere spacers meten de
  // positie inclusief eerdere breedtes. Minimum 4px zodat hij klikbaar
  // blijft; loopt een segment over zijn kolom heen, dan schuift de volgende
  // kolom op (zelfde gedrag als de saver met de kolom-overloop-warn).
  const layoutTabSpacers = () => {
    if (!editorRef) return;
    const spacers = editorRef.querySelectorAll('.pdf-tab-spacer');
    if (!spacers.length) return;
    const st = editorStyle() || {};
    const grid = parseFloat(st['tab-size']) || 0;
    const hoek = editorHoek(st);
    for (const sp of spacers) {
      const lijn = sp.closest('div') || editorRef;
      sp.style.width = '0px';
      const x = xLangsRegel(sp.getBoundingClientRect(), lijn.getBoundingClientRect(), hoek);
      let doel = Number(sp.dataset.stop);
      if (!Number.isFinite(doel)) {
        doel = grid > 1 ? (Math.floor(x / grid) + 1) * grid : x + 24;
        sp.dataset.stop = String(Math.round(doel * 100) / 100);
      }
      const scaleX = Number(lijn.style.getPropertyValue('--line-scale')) || 1;
      sp.style.width = `${Math.max(4, doel - x) / scaleX}px`;
    }
  };

  // Rechts-naar-links (#1607): de rechterkant van de editor blijft op zijn
  // plek wanneer hij met de tekst meegroeit.
  const houdRechterkant = (breedte, basis) => {
    if (editorRef.firstElementChild?.getAttribute('dir') !== 'rtl' || editorHoek(basis)) return;
    const links = parseFloat(basis.left);
    const eerste = parseFloat(basis.width);
    if (!Number.isFinite(links) || !Number.isFinite(eerste)) return;
    editorRef.style.left = `${links + eerste - breedte}px`;
    setRtlLinks(links + eerste - breedte);
  };

  const resizeToContent = () => {
    if (!editorRef) return;
    const base = editorStyle() || {};
    const minWidth = parseFloat(base.width) || 80;
    const minHeight = parseFloat(base.height) || 24;

    // white-space: pre keeps the live layout identical to the saved PDF: only
    // an explicit Enter creates a new line. Grow instead of introducing a
    // visual wrap that would disappear after saving.
    editorRef.style.width = `${minWidth}px`;
    editorRef.style.height = '0px';
    editorRef.style.height = `${Math.max(minHeight, editorRef.scrollHeight)}px`;
    const breedte = Math.max(minWidth, editorRef.scrollWidth + 2);
    editorRef.style.width = `${breedte}px`;
    houdRechterkant(breedte, base);
  };

  // (Her)opbouwen van de inhoud bij elke nieuwe editsessie.
  createEffect(() => {
    initRevision();
    if (!active() || !editorRef) return;
    try { document.execCommand('styleWithCSS', false, false); } catch (_) { /* optioneel */ }
    // untrack: de store-tekst wordt hier alleen als beginwaarde gelezen; de
    // eigen sync mag dit effect niet opnieuw laten draaien.
    editorRef.innerHTML = buildInitialHtml(initialLines(), untrack(text));
    // Ook het vak zelf rechts-naar-links (#1607): dan loopt de tekst naar
    // links over en telt scrollWidth die overloop mee.
    editorRef.dir = editorRef.firstElementChild?.getAttribute('dir') || 'auto';
    setRtlLinks(null);
    syncFromDom();
    queueMicrotask(() => { layoutTabSpacers(); resizeToContent(); });
    editorRef.focus();
    if (selectOnFocus()) {
      try { document.execCommand('selectAll', false, null); } catch (_) { /* selectie is best effort */ }
      setSelectOnFocus(false);
    }
  });

  const handleKeyDown = (e) => {
    // Inline opmaak: Ctrl/Cmd+B en Ctrl/Cmd+I op de huidige selectie.
    if ((e.ctrlKey || e.metaKey) && !e.altKey && (e.key === 'b' || e.key === 'B')) {
      e.preventDefault();
      e.stopPropagation();
      document.execCommand('bold');
      syncFromDom();
      return;
    }
    if ((e.ctrlKey || e.metaKey) && !e.altKey && (e.key === 'i' || e.key === 'I')) {
      e.preventDefault();
      e.stopPropagation();
      document.execCommand('italic');
      syncFromDom();
      return;
    }
    // Ctrl+S tijdens het typen: bewust negeren (geen native save-dialoog,
    // geen half-gesloten editor). Opslaan kan na commit (Ctrl+Enter) gewoon.
    if ((e.ctrlKey || e.metaKey) && !e.altKey && (e.key === 's' || e.key === 'S')) {
      e.preventDefault();
      e.stopPropagation();
      return;
    }
    // Ctrl+U: onderdrukken — native contenteditable-onderstreping zou een
    // <u>-run maken die het runs-model niet kent; onderstrepen gaat via het
    // eigenschappenpaneel (record-breed).
    if ((e.ctrlKey || e.metaKey) && !e.altKey && (e.key === 'u' || e.key === 'U')) {
      e.preventDefault();
      e.stopPropagation();
      return;
    }
    // Tab-teken typen i.p.v. focus verplaatsen (kolomstructuur bewerkbaar).
    if (e.key === 'Tab' && !e.ctrlKey && !e.metaKey && !e.altKey && !e.shiftKey) {
      e.preventDefault();
      e.stopPropagation();
      document.execCommand('insertHTML', false, tabSpacerHtml(null));
      layoutTabSpacers();
      syncFromDom();
      return;
    }
    // Verse sync voor de externe handler: die kan committen (Ctrl+Enter/
    // Escape) en moet de actuele runs zien, ook als een programmatische
    // mutatie geen input-event opleverde.
    syncFromDom();
    const handler = keyDownHandler();
    if (handler) handler(e);
  };

  const handleBlur = () => {
    syncFromDom(); // zelfde reden als bij keydown: blur kan committen
    const handler = blurHandler();
    if (handler) handler();
  };

  // ── Versleep-grip ──
  // Klein handvat linksboven naast de editor: slepen verplaatst het hele
  // tekstblok (live, via de tool-nudge die record én editor meebeweegt);
  // Escape tijdens het slepen breekt af en zet alles terug. Het handvat telt
  // als opmaak-UI (data-keep-text-editor) zodat pointerdown erop de editor
  // niet commit.
  const startGripDrag = (e) => {
    const h = dragHandlers();
    if (!h) return;
    e.preventDefault();
    e.stopPropagation();
    let lastX = e.clientX;
    let lastY = e.clientY;
    const move = (ev) => {
      const dx = ev.clientX - lastX;
      const dy = ev.clientY - lastY;
      if (!dx && !dy) return;
      lastX = ev.clientX;
      lastY = ev.clientY;
      try { h.onDragBy?.(dx, dy); } catch (_) { /* verplaatsing is best effort */ }
    };
    const cleanup = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', stop);
      window.removeEventListener('keydown', key, true);
    };
    const stop = () => {
      cleanup();
      try { h.onDragEnd?.(); } catch (_) { /* best effort */ }
    };
    const key = (ev) => {
      if (ev.key !== 'Escape') return;
      ev.preventDefault();
      ev.stopImmediatePropagation();
      cleanup();
      try { h.onDragCancel?.(); } catch (_) { /* best effort */ }
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', stop);
    window.addEventListener('keydown', key, true);
  };

  const gripStyle = () => {
    const st = editorStyle() || {};
    // Het handvat staat 16 px links en 2 px boven de linkerbovenhoek van de
    // editor, langs de assen van de editor: draait die (gedraaide pagina of
    // weergave, #200), dan draait het handvat mee.
    const hoek = editorHoek(st);
    const rad = (hoek * Math.PI) / 180;
    const left = (rtlLinks() ?? (parseFloat(st.left) || 0)) - 16 * Math.cos(rad) + 2 * Math.sin(rad);
    const top = (parseFloat(st.top) || 0) - 16 * Math.sin(rad) - 2 * Math.cos(rad);
    return {
      ...(hoek ? { transform: `rotate(${hoek}deg)`, 'transform-origin': '0 0' } : {}),
      position: st.position || 'fixed',
      left: `${left}px`,
      top: `${top}px`,
      width: '12px',
      height: '20px',
      cursor: 'move',
      background: '#e8e8e8',
      border: '1px solid #999999',
      'box-sizing': 'border-box',
      'z-index': st['z-index'] || '1000',
      // drie streepjes als grip-indicatie
      'background-image': 'repeating-linear-gradient(to bottom, #999 0 1px, transparent 1px 4px)',
      'background-clip': 'content-box',
      padding: '3px 2px',
    };
  };

  return (
    <Show when={active()}>
      <div
        ref={editorRef}
        class="pdf-text-editor"
        dir="auto"
        contenteditable="true"
        spellcheck={false}
        style={{ 'white-space': 'pre', ...editorStyle() }}
        onInput={() => {
          syncFromDom();
          queueMicrotask(() => { layoutTabSpacers(); resizeToContent(); });
        }}
        onKeyDown={handleKeyDown}
        onBlur={handleBlur}
      />
      <Show when={dragHandlers()}>
        <div
          class="pdf-text-editor-grip"
          data-keep-text-editor="1"
          title="Sleep om het tekstblok te verplaatsen (Esc annuleert)"
          style={gripStyle()}
          onPointerDown={startGripDrag}
        />
      </Show>
    </Show>
  );
}
