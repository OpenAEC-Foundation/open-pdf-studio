import { createEffect, createSignal, For, Show, onMount, onCleanup, untrack } from 'solid-js';
import { state, getActiveDocument } from '../../core/state.js';
import { viewport, schermPaginaMaat, volgViewport } from '../../pdf/pdf-viewport.js';
import { normaliseerPapierEenheid } from '../../annotations/papiermaat-eenheid.js';
import { compareFocused } from '../../compare/compare-store.js';
import { RULER_SIZE as S, rulerTicks, crosshairPoint } from '../../pdf/viewport-guides.js';

// Een aparte schermlaag: nooit onderdeel van een pagina, annotatie of export.
// Volg render/layout/scroll, zonder permanente animatielus of invoer af te vangen.
export default function ViewportGuides() {
  const [model, setModel] = createSignal(null);
  let host, frame = 0, pointer = null, lastDocument = null;
  const enabled = () => state.preferences.showRulers || state.preferences.showCrosshairs;
  const unit = () => normaliseerPapierEenheid(state.preferences.paperSizeUnit);
  function update() {
    frame = 0;
    const doc = getActiveDocument();
    if (!host || !enabled() || !doc?.pdfDoc || compareFocused() || !host.clientWidth || !host.clientHeight) {
      setModel(null); return;
    }
    const box = host.getBoundingClientRect();
    const bounds = { left: box.left + host.clientLeft, top: box.top + host.clientTop, width: host.clientWidth, height: host.clientHeight };
    let page;
    if (viewport.active) {
      const canvas = host.querySelector('#pdf-canvas');
      const rect = canvas?.getBoundingClientRect();
      const size = schermPaginaMaat();
      if (rect?.width > 0) page = { x: rect.left - bounds.left + viewport.offsetX, y: rect.top - bounds.top + viewport.offsetY, w: size.w, h: size.h, zoom: viewport.zoom };
    } else if (doc.viewMode === 'single') {
      // PDF.js/web en nieuwe lege documenten gebruiken het gewone paginacanvas.
      const rect = host.querySelector('#canvas-container')?.getBoundingClientRect();
      if (rect?.width > 0) page = { x: rect.left - bounds.left, y: rect.top - bounds.top, w: rect.width / doc.scale, h: rect.height / doc.scale, zoom: doc.scale };
    } else if (doc.viewMode === 'continuous') {
      // Bij boek/doorlopend hoort de liniaal bij het blad onder de aanwijzer,
      // anders bij de huidige pagina. De DOM-maten zijn al na weergaverotatie.
      const hovered = pointer && document.elementFromPoint(pointer.x, pointer.y)?.closest('.page-wrapper');
      const wrapper = hovered && host.contains(hovered) ? hovered : host.querySelector(`.page-wrapper[data-page="${doc.currentPage}"]`);
      const rect = wrapper?.querySelector('.canvas-container-cont')?.getBoundingClientRect();
      if (rect?.width > 0) page = { x: rect.left - bounds.left, y: rect.top - bounds.top, w: Number(wrapper.dataset.baseW), h: Number(wrapper.dataset.baseH), zoom: doc.scale };
    }
    if (!page || !(page.w > 0 && page.h > 0 && page.zoom > 0)) { setModel(null); return; }
    setModel({ width: bounds.width, height: bounds.height, left: host.scrollLeft, top: host.scrollTop,
      pointer: state.preferences.showCrosshairs ? crosshairPoint(pointer, bounds) : null,
      x: state.preferences.showRulers ? rulerTicks({ origin: page.x, pixelsPerPoint: page.zoom, pagePoints: page.w, extent: bounds.width, unit: unit() }) : [],
      y: state.preferences.showRulers ? rulerTicks({ origin: page.y, pixelsPerPoint: page.zoom, pagePoints: page.h, extent: bounds.height, unit: unit() }) : [],
    });
  }
  function schedule() { if (host && !frame) frame = requestAnimationFrame(update); }
  function move(e) {
    pointer = host?.contains(e.target) && !e.target.closest('button,input,textarea,select,[contenteditable="true"]')
      ? { x: e.clientX, y: e.clientY } : null;
    if (enabled()) schedule();
  }
  function leave() { pointer = null; schedule(); }
  createEffect(() => {
    state.preferences.showRulers; state.preferences.showCrosshairs; unit(); compareFocused();
    const doc = getActiveDocument(); doc?.pdfDoc; doc?.currentPage; doc?.scale; doc?.viewMode; doc?.viewRotation;
    // Een tabwissel laat geen oude kruislijnen op het volgende document staan.
    if (doc !== lastDocument) { pointer = null; lastDocument = doc; }
    untrack(schedule);
  });
  onMount(() => {
    host = document.getElementById('pdf-container');
    const stop = volgViewport(() => { if (enabled()) schedule(); });
    const resize = new ResizeObserver(schedule); resize.observe(host);
    const mutation = new MutationObserver(() => { if (enabled()) schedule(); });
    mutation.observe(host.querySelector('#canvas-wrapper'), { subtree: true, childList: true, attributes: true, attributeFilter: ['style', 'data-base-w', 'data-base-h'] });
    host.addEventListener('scroll', schedule, { passive: true });
    host.addEventListener('pointerleave', leave);
    document.addEventListener('pointermove', move, true);
    window.addEventListener('blur', leave);
    schedule();
    onCleanup(() => {
      stop(); resize.disconnect(); mutation.disconnect(); cancelAnimationFrame(frame);
      host.removeEventListener('scroll', schedule); host.removeEventListener('pointerleave', leave);
      document.removeEventListener('pointermove', move, true); window.removeEventListener('blur', leave);
    });
  });
  return <Show when={model()}>{m =>
    <svg class="viewport-guides" aria-hidden="true" width={m().width} height={m().height}
      style={{ position: 'absolute', left: `${m().left}px`, top: `${m().top}px`, 'pointer-events': 'none', 'z-index': 6, overflow: 'hidden', direction: 'ltr' }}>
      <Show when={m().pointer}>{p => <g class="viewport-crosshairs" fill="none">
        <path d={`M0 ${p().y}H${m().width} M${p().x} 0V${m().height}`} stroke="white" stroke-width="3" opacity="0.85" />
        <path d={`M0 ${p().y}H${m().width} M${p().x} 0V${m().height}`} stroke="#175a9c" stroke-width="1" />
      </g>}</Show>
      <Show when={state.preferences.showRulers}>
        <g class="viewport-rulers" fill="#f5f5f5" stroke="#aaa" stroke-width="1">
          <rect x="0" y="0" width={m().width} height={S} /><rect x="0" y="0" width={S} height={m().height} />
        </g>
        <g fill="#222" stroke="#444" stroke-width="1" font-family="sans-serif" font-size="10">
          <For each={m().x}>{tick => <g class="ruler-x-tick" data-value={tick.value} transform={`translate(${tick.position} 0)`}>
            <line y1={tick.major ? 14 : 19} y2={S} /><Show when={tick.major}><text x="2" y="11" stroke="none">{tick.value}</text></Show>
          </g>}</For>
          <For each={m().y}>{tick => <g class="ruler-y-tick" data-value={tick.value} transform={`translate(0 ${tick.position})`}>
            <line x1={tick.major ? 14 : 19} x2={S} /><Show when={tick.major}><text transform="translate(11 -2) rotate(-90)" stroke="none">{tick.value}</text></Show>
          </g>}</For>
        </g>
        <rect width={S} height={S} fill="#f5f5f5" stroke="#aaa" />
        <text class="ruler-unit" x={S / 2} y="15" text-anchor="middle" fill="#222" font-family="sans-serif" font-size="10">{unit()}</text>
      </Show>
    </svg>
  }</Show>;
}
