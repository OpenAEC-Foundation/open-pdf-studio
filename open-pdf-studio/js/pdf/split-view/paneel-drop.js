// Hit-test the actual pane, even when the pointer is over a PDF canvas.
export function dropSide({ left, top, width, height }, x, y) {
  if (!width || !height) return null;
  const u = (x - left) / width, v = (y - top) / height;
  if (u < 0 || u >= 1 || v < 0 || v >= 1) return null;
  const distance = Math.min(u, 1 - u, v, 1 - v);
  if (distance > 0.2) return 'center';
  return distance === u ? 'left' : distance === 1 - u ? 'right' : distance === v ? 'top' : 'bottom';
}

let hint;
export function clearDropHint() {
  hint?.remove();
  hint = null;
}

export function paneDropTarget(x, y, preview = false) {
  const pane = document.elementFromPoint(x, y)?.closest('#pdf-container.visible, .split-pane');
  if (!pane) { clearDropHint(); return null; }
  const rect = pane.getBoundingClientRect();
  const side = dropSide(rect, x, y);
  const host = pane.parentElement;
  const split = host.classList.contains('split-aan');
  // Keep the normal tear-off gesture in the middle of an unsplit viewer.
  if (!side || (!split && side === 'center')) { clearDropHint(); return null; }
  if (preview) {
    if (!hint) {
      hint = document.createElement('div');
      hint.className = 'split-drop-hint';
      document.body.append(hint);
    }
    Object.assign(hint.style, {
      left: rect.left + (side === 'right' ? rect.width / 2 : 0) + 'px',
      top: rect.top + (side === 'bottom' ? rect.height / 2 : 0) + 'px',
      width: rect.width / (side === 'left' || side === 'right' ? 2 : 1) + 'px',
      height: rect.height / (side === 'top' || side === 'bottom' ? 2 : 1) + 'px',
    });
  }
  const active = Number(host.dataset.actief || 0);
  return { index: Number(pane.dataset.leaf ?? (pane.id === 'split-pane' ? 1 - active : active)), side };
}
