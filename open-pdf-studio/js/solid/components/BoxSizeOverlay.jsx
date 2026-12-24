import { For, Show, createSignal, createEffect, onCleanup, onMount } from 'solid-js';
import { annotProps, updateAnnotProp } from '../stores/propertiesStore.js';
import { state, getActiveDocument } from '../../core/state.js';
import { getMeasureScale } from '../../annotations/measurement.js';
import { useTranslation, language } from '../../i18n/useTranslation.js';
import { klemMaat } from '../../annotations/minimummaat.js';
import { beginUndoTransaction, endUndoTransaction } from '../../core/undo-manager.js';
import { paginaRectNaarClient } from '../../pdf/weergave-ruimte.js';
import { isImperialeLengte } from '../../core/voet-inch.js';
import { savePreferences } from '../../core/preferences.js';
import {
  MAATVAK_EENHEDEN, volgendeHoek, leesPlaats, maatvakPlek, maatvakEenheid, maatvakTekst, leesMaatvak,
} from '../../annotations/maatvak.js';

// Floating width/height "dimensions" for a selected shape — two small
// editable fields floating next to the selection. Values are in measured
// units (scale-region aware); typing a new value and pressing Enter OR
// leaving the field (Tab, clicking the canvas/ribbon) applies the resize
// through the normal property pipeline (undo + redraw included).
//
// The box can be dragged by its top strip or sent to the next corner; that
// place, the unit and the number of decimals are preferences (#1614). The
// numbers are rounded for reading only: a field that is not edited never
// writes its text back to the shape.
//
// Vormen: box (rechthoek), circle (cirkel/ellips) en polygon. Een polylijn
// (L-vorm) zit er bewust níét in: daar is x/y/width/height alleen een
// afgeleide bounding box en zou alleen de maat wijzigen de punten
// desynchroniseren.
const MAAT_VORMEN = new Set(['box', 'circle', 'polygon']);

export default function BoxSizeOverlay() {
  const { t } = useTranslation('statusbar');
  const { t: tDialogs } = useTranslation('dialogs');
  const { t: tProperties } = useTranslation('properties');
  let badgeRef;
  // Drag in progress: the place that is not stored yet.
  const [sleep, setSleep] = createSignal(null);
  const [pos, setPos] = createSignal(null); // { x, y } screen px
  const [wVal, setWVal] = createSignal('');
  const [hVal, setHVal] = createSignal('');
  const [unit, setUnit] = createSignal('mm');
  const [schaal, setSchaal] = createSignal('mm');
  // Wat er in een veld staat is gewijzigd t.o.v. het model: pas bij Enter,
  // focuswissel of klik buitenuit wordt het doorgerekend. Zo voorkomt een
  // blur zonder wijziging een onnodige undo-stap.
  const [wDirty, setWDirty] = createSignal(false);
  const [hDirty, setHDirty] = createSignal(false);
  // The unit and decimals only show while the box is pointed at or typed in:
  // the box lies over the drawing and takes the clicks meant for what is below.
  const [aangewezen, setAangewezen] = createSignal(false);
  const [inFocus, setInFocus] = createSignal(false);

  const selectedBox = () => {
    if (annotProps.multiCount > 0) return null;
    if (!MAAT_VORMEN.has(annotProps.type)) return null;
    if (annotProps.id === '__tool-defaults__') return null;
    const doc = getActiveDocument();
    const sel = doc?.selectedAnnotations || [];
    return sel.length === 1 && MAAT_VORMEN.has(sel[0].type) ? sel[0] : null;
  };

  const ppu = (ann) => {
    const ms = getMeasureScale(ann.page, ann.x + ann.width / 2, ann.y + ann.height / 2);
    return { ppu: ms.pixelsPerUnit || 1, unit: ms.unit || 'mm' };
  };

  function refreshValues() {
    const ann = selectedBox();
    if (!ann) return;
    const { ppu: k, unit: schaalEenheid } = ppu(ann);
    const u = maatvakEenheid(state.preferences.boxSizeUnit, schaalEenheid);
    setSchaal(schaalEenheid);
    setUnit(u);
    // In de notatie van de taal ("0,1" in het Nederlands); invoer leest
    // komma en punt allebei (core/getal-invoer.js).
    const toon = (n) => maatvakTekst(n, schaalEenheid, u, {
      decimalen: state.preferences.boxSizeDecimals ?? null, afronding: state.preferences.measureRounding, taal: language(),
    });
    setWVal(toon(ann.width / k));
    setHVal(toon(ann.height / k));
    // Model is weer leidend: geen openstaande wijziging meer.
    setWDirty(false);
    setHDirty(false);
  }

  function reposition() {
    const ann = selectedBox();
    if (!ann) { setPos(null); return; }
    const doc = getActiveDocument();
    if (doc?.viewMode === 'continuous') { setPos(null); return; } // v1: single-page only
    // Naast het vak zoals het op het scherm staat: via de centrale
    // omrekening, zodat ook een gedraaide weergave (#200) klopt.
    const opScherm = paginaRectNaarClient(ann.page ?? doc?.currentPage ?? 1,
      { x: ann.x, y: ann.y, width: ann.width, height: ann.height }, doc);
    if (!opScherm) { setPos(null); return; }
    setPos(maatvakPlek(opScherm,
      { width: badgeRef?.offsetWidth || 130, height: badgeRef?.offsetHeight || 78 },
      sleep() || leesPlaats(state.preferences.boxSizePlace),
      { width: window.innerWidth, height: window.innerHeight }));
  }

  // Track selection + viewport: light polling keeps the badge glued to the
  // box across zoom/pan/move without threading through every render path.
  createEffect(() => {
    void annotProps.id; void annotProps.type; void annotProps.multiCount;
    void state.preferences.boxSizePlace; void state.preferences.boxSizeUnit; void state.preferences.boxSizeDecimals;
    refreshValues();
    reposition();
  });
  // A box that disappears reports no pointer or focus leaving it.
  createEffect(() => {
    void annotProps.id;
    if (!selectedBox()) { setAangewezen(false); setInFocus(false); }
  });
  const timer = setInterval(() => {
    if (!selectedBox()) return;
    reposition();
    // Resized with a handle or by undo: show the new size, but never touch a
    // field the user is in.
    if (!wDirty() && !hDirty() && !badgeRef?.contains(document.activeElement)) refreshValues();
  }, 250);
  onCleanup(() => clearInterval(timer));

  function commit(which, raw) {
    const ann = selectedBox();
    if (!ann || ann.locked) { setWDirty(false); setHDirty(false); return; }
    // Enter without a change: the rounded number must not replace the size.
    if (!(which === 'width' ? wDirty() : hDirty())) return;
    const { ppu: k, unit: eenheid } = ppu(ann);
    // Een getal in de eenheid van de schaal, of een voet-inchmaat
    // (12'-6 3/8", 6"; #1145) die naar die eenheid wordt omgerekend. Een kaal
    // getal staat in de eenheid die het vak toont.
    const v = leesMaatvak(raw, unit(), eenheid);
    if (!Number.isFinite(v)) { refreshValues(); return; }
    // Elke positieve waarde mag; alleen de technische ondergrens geldt.
    const px = klemMaat(v * k);
    if (ann.type === 'box') {
      updateAnnotProp(which, px);
    } else if (ann.type === 'circle') {
      // Cirkel (w ≈ h) blijft rond: beide maten gelijk. Een ellips (w ≠ h)
      // beweegt alleen de bewerkte as.
      const rond = Math.abs(ann.width - ann.height)
        <= Math.max(1e-6, 0.01 * Math.min(ann.width, ann.height));
      if (rond) {
        // Eén undo-stap voor beide maten.
        beginUndoTransaction();
        updateAnnotProp('width', px);
        updateAnnotProp('height', px);
        endUndoTransaction();
      } else {
        updateAnnotProp(which, px);
      }
    } else if (ann.type === 'polygon') {
      // Reguliere veelhoek: pas beide assen met dezelfde factor aan, zodat
      // de verhouding (en dus de vorm) bewaard blijft.
      const oude = which === 'width' ? ann.width : ann.height;
      const ander = which === 'width' ? ann.height : ann.width;
      const factor = oude > 0 ? px / oude : 1;
      beginUndoTransaction();
      updateAnnotProp(which, px);
      updateAnnotProp(which === 'width' ? 'height' : 'width', klemMaat(ander * factor));
      endUndoTransaction();
    } else {
      updateAnnotProp(which, px); // undo + redraw via the standard pipeline
    }
    setWDirty(false);
    setHDirty(false);
    refreshValues();
    reposition();
  }

  // Klik buiten het badge (canvas, ribbon, paneel) terwijl er een
  // openstaande wijziging is: DAN toepassen — vóór de deselectie die de
  // pointerdown op het canvas veroorzaakt, want daarna is de selectie weg
  // en zou de ingetypte maat verdwijnen. Capture-fase draait vóór elke
  // andere pointerdown-handler.
  const buitenPointer = (e) => {
    if (e.target && typeof e.target.closest === 'function'
        && e.target.closest('[data-maat-badge]')) return;
    if (wDirty()) commit('width', wVal());
    else if (hDirty()) commit('height', hVal());
  };
  onMount(() => document.addEventListener('pointerdown', buitenPointer, true));
  onCleanup(() => document.removeEventListener('pointerdown', buitenPointer, true));

  // ── Place, unit and decimals ─────────────────────────────────────────────
  function bewaar(patch) {
    Object.assign(state.preferences, patch);
    savePreferences();
  }
  function startSlepen(e) {
    if (e.button !== 0) return;
    e.preventDefault();
    const strook = e.currentTarget;
    const begin = leesPlaats(state.preferences.boxSizePlace);
    // Where the box really stands: the window may have held it back.
    const vrij = { x: pos().x, y: pos().y };
    setSleep({ ...begin, dx: 0, dy: 0 });
    reposition();
    begin.dx = vrij.x - pos().x;
    begin.dy = vrij.y - pos().y;
    const van = { x: e.clientX, y: e.clientY };
    const beweeg = (m) => {
      setSleep({ ...begin, dx: begin.dx + m.clientX - van.x, dy: begin.dy + m.clientY - van.y });
      reposition();
    };
    beweeg(e);
    const klaar = () => {
      strook.removeEventListener('pointermove', beweeg);
      strook.removeEventListener('pointerup', klaar);
      strook.removeEventListener('pointercancel', klaar);
      const plaats = sleep();
      setSleep(null);
      if (plaats) bewaar({ boxSizePlace: plaats });
    };
    strook.addEventListener('pointermove', beweeg);
    strook.addEventListener('pointerup', klaar);
    strook.addEventListener('pointercancel', klaar);
    strook.setPointerCapture(e.pointerId);
  }
  const naarVolgendeHoek = () => bewaar({
    boxSizePlace: { hoek: volgendeHoek(leesPlaats(state.preferences.boxSizePlace).hoek), dx: 0, dy: 0 },
  });

  // Select the field's text on the focusing click so a new value can be typed
  // immediately. WebView2/Chromium otherwise collapses the selection on mouseup;
  // guard the first click, while later clicks still place the caret normally.
  let _selectOnClick = false;
  const onDimFocus = (e) => { _selectOnClick = true; e.currentTarget.select(); };
  const onDimMouseUp = (e) => { if (_selectOnClick) { e.preventDefault(); _selectOnClick = false; } };

  const inputStyle = {
    width: '64px',
    'font-size': '12px',
    padding: '2px 4px',
    border: '1px solid #888',
    background: 'var(--theme-bg, #fff)',
    color: 'var(--theme-text, #000)',
  };
  const keuzeStijl = {
    flex: '1 1 0', width: 0, 'font-size': '11px', height: '20px', padding: '0 1px',
    border: '1px solid #888', background: 'var(--theme-bg, #fff)', color: 'var(--theme-text, #000)',
  };
  // Bij een imperiale schaal staat erbij dat voet en inch ook mogen.
  const hint = () => {
    const basis = t('boxSizeHint', 'Type a value + Enter — or click away to apply');
    return isImperialeLengte(unit()) ? `${basis}\n${tDialogs('calibration.feetInchHint')}` : basis;
  };

  return (
    <Show when={selectedBox() && pos()}>
      <div data-maat-badge ref={badgeRef}
        onPointerEnter={() => setAangewezen(true)} onPointerLeave={() => setAangewezen(false)}
        onFocusIn={() => setInFocus(true)}
        onFocusOut={(e) => { if (!e.currentTarget.contains(e.relatedTarget)) setInFocus(false); }}
        style={{
        position: 'fixed',
        left: `${pos().x}px`,
        top: `${pos().y}px`,
        'z-index': 1500,
        background: 'var(--theme-panel-bg, #f5f5f5)',
        border: '1px solid #7a7a7a',
        'box-shadow': '2px 2px 6px rgba(0,0,0,0.25)',
        padding: '0 8px 6px',
        display: 'flex',
        'flex-direction': 'column',
        gap: '4px',
        'font-size': '12px',
      }}>
        <div style={{ display: 'flex', 'align-items': 'stretch', height: '16px', margin: '0 -8px' }}>
          <div data-maat-sleep title={t('boxSizeDrag')} onPointerDown={startSlepen}
            style={{ flex: 1, 'touch-action': 'none', display: 'flex', 'align-items': 'center', 'justify-content': 'center' }}>
            <svg width="24" height="6" viewBox="0 0 24 6" fill="currentColor" opacity="0.6" aria-hidden="true">
              <path d="M0 0h24v1H0zM0 3h24v1H0z" />
            </svg>
          </div>
          <button type="button" data-maat-hoek title={t('boxSizeCorner')} aria-label={t('boxSizeCorner')} onClick={naarVolgendeHoek}
            style={{ width: '20px', padding: 0, border: 'none', background: 'transparent', color: 'inherit', cursor: 'default' }}>
            <svg width="12" height="12" viewBox="0 0 12 12" fill="none" stroke="currentColor" aria-hidden="true">
              <path d="M1.5 3.5h9v7h-9z" stroke-dasharray="1.5 1.5" />
              <path d={{ tr: 'M8 1h3v3', br: 'M11 8v3H8', bl: 'M4 11H1V8', tl: 'M1 4V1h3' }[leesPlaats(state.preferences.boxSizePlace).hoek]} stroke-width="2" />
            </svg>
          </button>
        </div>
        <div style={{ display: 'flex', 'align-items': 'center', gap: '4px' }}>
          <span style={{ width: '14px', 'font-weight': 600 }}>{t('boxWidthAbbr')}</span>
          <input style={inputStyle} value={wVal()} title={hint()}
            onFocus={onDimFocus} onMouseUp={onDimMouseUp}
            onInput={(e) => { setWVal(e.target.value); setWDirty(true); }}
            onKeyDown={(e) => {
              if (e.key === 'Enter') commit('width', wVal());
              else if (e.key === 'Escape') { refreshValues(); e.currentTarget.blur(); }
              e.stopPropagation();
            }}
            onBlur={() => { if (wDirty()) commit('width', wVal()); }} />
          <span>{unit()}</span>
        </div>
        <div style={{ display: 'flex', 'align-items': 'center', gap: '4px' }}>
          <span style={{ width: '14px', 'font-weight': 600 }}>{t('boxHeightAbbr')}</span>
          <input style={inputStyle} value={hVal()} title={hint()}
            onFocus={onDimFocus} onMouseUp={onDimMouseUp}
            onInput={(e) => { setHVal(e.target.value); setHDirty(true); }}
            onKeyDown={(e) => {
              if (e.key === 'Enter') commit('height', hVal());
              else if (e.key === 'Escape') { refreshValues(); e.currentTarget.blur(); }
              e.stopPropagation();
            }}
            onBlur={() => { if (hDirty()) commit('height', hVal()); }} />
          <span>{unit()}</span>
        </div>
        <div data-maat-keuzes style={{
          display: aangewezen() || inFocus() ? 'flex' : 'none', gap: '4px', position: 'absolute', left: '-1px', right: '-1px',
          // Below the box, or above it when the window ends there.
          ...(pos().y + (badgeRef?.offsetHeight || 78) + 30 > window.innerHeight ? { bottom: '100%', top: 'auto' } : { top: '100%', bottom: 'auto' }),
          background: 'var(--theme-panel-bg, #f5f5f5)', border: '1px solid #7a7a7a', padding: '3px 8px',
        }}>
          <select data-maat-eenheid style={keuzeStijl} title={tProperties('measurement.unit')}
            value={state.preferences.boxSizeUnit || ''} onChange={(e) => bewaar({ boxSizeUnit: e.target.value })}>
            <option value="">{`${tProperties('measurement.scaleAuto')} (${schaal()})`}</option>
            <For each={MAATVAK_EENHEDEN}>{(u) => <option value={u}>{u}</option>}</For>
          </select>
          <select data-maat-decimalen style={keuzeStijl} title={tProperties('measurement.precision')}
            value={state.preferences.boxSizeDecimals ?? ''}
            onChange={(e) => bewaar({ boxSizeDecimals: e.target.value === '' ? null : Number(e.target.value) })}>
            <option value="">{tProperties('measurement.auto')}</option>
            <For each={[0, 1, 2, 3]}>{(n) => <option value={n}>{n}</option>}</For>
          </select>
        </div>
      </div>
    </Show>
  );
}
