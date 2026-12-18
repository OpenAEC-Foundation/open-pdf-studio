import { createSignal, For, Show, onCleanup, onMount } from 'solid-js';
import { useTranslation } from '../../i18n/useTranslation.js';

// Alleen het zichtbare papier vangt aanwijzergebeurtenissen af.
export default function CropSelectOverlay(props) {
  const { t } = useTranslation('dialogs');
  const [rect, setRect] = createSignal(null);
  let overlay, drag;
  const point = e => {
    const b = overlay.getBoundingClientRect();
    return { x: Math.max(0, Math.min(b.width, e.clientX - b.left)),
      y: Math.max(0, Math.min(b.height, e.clientY - b.top)) };
  };
  const confirm = () => {
    const r = rect();
    if (!drag && r?.width > 5 && r.height > 5) props.onConfirm(r);
  };
  const down = e => {
    if (e.button !== 0 || !e.isPrimary) return;
    e.preventDefault(); e.stopPropagation();
    const p = point(e), r = rect(), handle = e.target.dataset.handle;
    const inside = r && p.x >= r.left && p.x <= r.left + r.width && p.y >= r.top && p.y <= r.top + r.height;
    drag = { start: p, rect: r, handle: handle || (inside ? 'move' : 'draw'), id: e.pointerId };
    if (!inside && !handle) setRect({ left: p.x, top: p.y, width: 0, height: 0 });
    overlay.setPointerCapture(e.pointerId);
  };
  const move = e => {
    if (!drag || e.pointerId !== drag.id) return;
    e.preventDefault(); e.stopPropagation();
    const p = point(e), d = drag, r = d.rect;
    if (d.handle === 'move') {
      setRect({ ...r, left: Math.max(0, Math.min(overlay.clientWidth - r.width, r.left + p.x - d.start.x)),
        top: Math.max(0, Math.min(overlay.clientHeight - r.height, r.top + p.y - d.start.y)) });
      return;
    }
    let x = d.start.x, y = d.start.y, x2 = p.x, y2 = p.y;
    if (d.handle !== 'draw') {
      x = d.handle.includes('w') ? p.x : r.left;
      y = d.handle.includes('n') ? p.y : r.top;
      x2 = d.handle.includes('e') ? p.x : r.left + r.width;
      y2 = d.handle.includes('s') ? p.y : r.top + r.height;
    }
    setRect({ left: Math.min(x, x2), top: Math.min(y, y2), width: Math.abs(x2 - x), height: Math.abs(y2 - y) });
  };
  const up = e => {
    if (!drag || e.pointerId !== drag.id) return;
    move(e); drag = null;
    if (overlay.hasPointerCapture(e.pointerId)) overlay.releasePointerCapture(e.pointerId);
    e.stopPropagation();
  };
  const key = e => {
    if (!['Escape', 'Enter'].includes(e.key)) return;
    e.preventDefault(); e.stopImmediatePropagation();
    if (e.key === 'Escape') props.onCancel(); else confirm();
  };
  onMount(() => overlay.focus());
  document.addEventListener('keydown', key, true);
  onCleanup(() => document.removeEventListener('keydown', key, true));
  const positions = { nw: [0,0], n: [50,0], ne: [100,0], e: [100,50], se: [100,100], s: [50,100], sw: [0,100], w: [0,50] };
  return <div ref={overlay} class="crop-select-overlay" tabIndex="-1"
    style={{ position: 'absolute', inset: '0', 'pointer-events': 'auto', cursor: 'crosshair', 'touch-action': 'none', 'user-select': 'none', outline: 'none' }}
    onPointerDown={down} onPointerMove={move} onPointerUp={up}
    onPointerCancel={() => { drag = null; props.onCancel(); }}
    onDblClick={e => { e.preventDefault(); e.stopPropagation(); confirm(); }}
    onContextMenu={e => { e.preventDefault(); props.onCancel(); }}>
    <div style={{ position: 'absolute', top: '8px', left: '8px', padding: '4px 8px', background: '#ffffffee', color: '#222', border: '1px solid #aaa', 'pointer-events': 'none' }}>{t('cropSelection.hint')}</div>
    <Show when={rect()}>
      <div class="crop-select-rect" style={{ position: 'absolute', left: `${rect().left}px`, top: `${rect().top}px`, width: `${rect().width}px`, height: `${rect().height}px`, border: '1px dashed #0078d4', background: '#0078d422', 'box-sizing': 'border-box' }}>
        <For each={Object.keys(positions)}>{h => <span data-handle={h} style={{ position: 'absolute', left: `${positions[h][0]}%`, top: `${positions[h][1]}%`, transform: 'translate(-50%, -50%)', width: '10px', height: '10px', background: 'white', border: '1px solid #0078d4', 'box-sizing': 'border-box', cursor: `${h}-resize` }} />}</For>
      </div>
    </Show>
  </div>;
}
