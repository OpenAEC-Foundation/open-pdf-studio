// The transform is local to the preview. Offsets are fractions of the fitted
// sheet, so resizing the dialog or switching to a compact poster keeps bounds.
export function createPreviewZoom(canvas, redraw) {
  let scale = 1, x = 0, y = 0;
  let drag, timer;

  function move(dx, dy) {
    // Keep the entire original fit rectangle covered by the enlarged sheet.
    const limit = (scale - 1) / 2;
    x = Math.max(-limit, Math.min(limit, x + dx));
    y = Math.max(-limit, Math.min(limit, y + dy));
    canvas().style.transform = scale === 1 ? '' : `translate(${x * 100}%, ${y * 100}%) scale(${scale})`;
  }

  function reset() {
    clearTimeout(timer);
    drag = null;
    scale = 1;
    move(0, 0);
  }

  function wheel(e) {
    if (!e.deltaY || !canvas().style.width) return;
    e.preventDefault();
    e.stopPropagation();
    const rect = canvas().getBoundingClientRect();
    const unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? rect.height : 1;
    const next = Math.max(1, Math.min(8, scale * 2 ** (-e.deltaY * unit / 500)));
    if (next === scale) return;
    // Keep the sheet coordinate under the pointer fixed as the scale changes.
    const delta = scale - next;
    scale = next;
    move(((e.clientX - rect.left) / rect.width - 0.5) * delta,
      ((e.clientY - rect.top) / rect.height - 0.5) * delta);
    // Transform immediately, then render the PDF once the wheel settles.
    clearTimeout(timer);
    timer = setTimeout(redraw, 100);
  }

  function start(e) {
    if (e.button !== 0 && e.button !== 1) return;
    e.preventDefault();
    if (scale === 1 || drag) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    drag = { id: e.pointerId, x: e.clientX, y: e.clientY };
  }

  function pan(e) {
    if (drag?.id !== e.pointerId) return;
    const rect = canvas().getBoundingClientRect();
    move((e.clientX - drag.x) * scale / rect.width, (e.clientY - drag.y) * scale / rect.height);
    drag.x = e.clientX;
    drag.y = e.clientY;
  }

  return {
    wheel, start, pan, reset,
    stop(e) { if (drag?.id === e.pointerId) drag = null; },
    fit() { reset(); redraw(); },
    // Limit the backing store on high-DPI screens (at most 300 x 340 CSS px).
    density(dpr) { return Math.min(10, dpr * scale); },
  };
}
