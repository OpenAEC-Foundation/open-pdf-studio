// Panning by dragging in a scroll pane of the compare view (#1361).
//
// The compare view scrolls its own panes: one in overlay and split line mode
// (.compare-body), two side by side (.compare-pane). A drag moves the scroll
// position of the pane it started in; the scroll handler of the view mirrors
// that to the other pane, so both sides keep showing the same part.
//
// The left and the middle button start a drag from the view itself. The right
// button does so through tools/rechtermuis-pan.js when the preference
// `rightButtonDrag` asks for it: the same decision, the same threshold between
// a click and a drag and the same handling of the context menu as in the
// normal view.
//
// No app imports besides the button check, so it can be tested without a page
// (compare-pan.test.mjs).

import { geenPanKnopMeer } from '../tools/pan-vangnet.js';

// Ends the drag that is running, or null.
let _end = null;

/** Is a pane of the compare view being dragged? */
export function comparePanActive() {
  return !!_end;
}

/** Is this point on a scrollbar of the pane instead of on its content? */
export function onPaneScrollbar(pane, clientX, clientY) {
  const rect = pane.getBoundingClientRect();
  return clientX - rect.left > pane.clientWidth || clientY - rect.top > pane.clientHeight;
}

/**
 * The scroll pane of the compare view that a press at this place would drag,
 * or null: outside the panes (toolbar, change list) and on a scrollbar.
 * @param {{closest?: (sel: string) => any} | null} target
 */
export function comparePaneAt(target, clientX, clientY) {
  if (!target || typeof target.closest !== 'function') return null;
  const pane = target.closest('.compare-pane') || target.closest('.compare-body');
  if (!pane || onPaneScrollbar(pane, clientX, clientY)) return null;
  return pane;
}

/**
 * Drag `pane` along with the pointer, from the pointer position of `e`, until
 * the button is released.
 * @param {{clientX:number, clientY:number, pointerId?:number, preventDefault?:() => void}} e
 * @param {HTMLElement} pane
 * @param {{right?: boolean, win?: EventTarget}} [o]
 *   right: the right button holds this drag (it then counts as a pan button)
 * @returns {boolean} whether a drag started
 */
export function startComparePan(e, pane, { right = false, win = window } = {}) {
  // A press on the scrollbar itself is not taken over.
  if (!pane || onPaneScrollbar(pane, e.clientX, e.clientY)) return false;
  _end?.();
  e.preventDefault?.();
  // Pointer capture keeps a fast drag that leaves the pane.
  try { pane.setPointerCapture?.(e.pointerId); } catch {}
  let lastX = e.clientX;
  let lastY = e.clientY;
  let moved = false;
  const cursor = pane.style.cursor;
  const move = (ev) => {
    // A move without the button down: the release was missed.
    if (geenPanKnopMeer(ev, { rechts: right })) { end(); return; }
    pane.scrollLeft -= ev.clientX - lastX;
    pane.scrollTop -= ev.clientY - lastY;
    lastX = ev.clientX;
    lastY = ev.clientY;
    // The page area shows that it is being dragged, as in the normal view;
    // a click without a move changes nothing.
    if (!moved) { moved = true; pane.style.cursor = 'grabbing'; }
  };
  const end = () => {
    try { pane.releasePointerCapture?.(e.pointerId); } catch {}
    if (moved) pane.style.cursor = cursor;
    win.removeEventListener('pointermove', move);
    win.removeEventListener('pointerup', end);
    win.removeEventListener('pointercancel', end);
    win.removeEventListener('blur', end);
    if (_end === end) _end = null;
  };
  win.addEventListener('pointermove', move);
  win.addEventListener('pointerup', end);
  win.addEventListener('pointercancel', end);
  win.addEventListener('blur', end);
  _end = end;
  return true;
}
