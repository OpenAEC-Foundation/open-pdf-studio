import { movePanelTab } from '../../stores/leftPanelStore.js';

// Use pointer coordinates, not native drag/drop (also used for opening files).
function targetAt(x, y, id) {
  const panel = document.getElementById('left-panel').parentElement.getBoundingClientRect();
  if (y < panel.top || y > panel.bottom || x < panel.left || x > panel.right) return null;
  const rtl = document.documentElement.dir === 'rtl';
  for (const right of [false, true]) {
    const strip = document.querySelector(right ? '#right-panel-tabs' : '#left-panel .left-panel-tabs');
    const box = strip.getBoundingClientRect();
    const end = right !== rtl;
    if (box.width && x >= box.left && x <= box.right) {
      const tabs = [...strip.querySelectorAll('[data-panel]')].filter(el => el.dataset.panel !== id);
      const before = tabs.find(el => {
        const rect = el.getBoundingClientRect();
        return y < rect.top + rect.height / 2;
      });
      const line = before?.getBoundingClientRect().top ?? tabs.at(-1)?.getBoundingClientRect().bottom ?? box.top;
      return { right, before: before?.dataset.panel, left: box.left, top: Math.min(line, box.bottom - 3), width: box.width, height: 3 };
    }
    const edge = end ? panel.right : panel.left;
    if (Math.abs(x - edge) < 40) {
      return { right, left: end ? edge - 32 : edge, top: panel.top, width: 32, height: panel.height };
    }
  }
  return null;
}

export function panelDrag(setIndicator) {
  let start, dragged = false;
  function cancel() {
    start = null;
    setIndicator(null);
    window.removeEventListener('keydown', escape);
    window.removeEventListener('blur', cancel);
  }
  function escape(e) { if (e.key === 'Escape') cancel(); }
  function down(e) {
    if (e.button !== 0 || !e.isPrimary) return;
    dragged = false;
    start = { x: e.clientX, y: e.clientY, id: e.currentTarget.dataset.panel, pointer: e.pointerId };
    e.currentTarget.setPointerCapture(e.pointerId);
    window.addEventListener('keydown', escape);
    window.addEventListener('blur', cancel);
  }
  function move(e) {
    if (start?.pointer !== e.pointerId) return;
    if (!dragged && Math.hypot(e.clientX - start.x, e.clientY - start.y) < 5) return;
    dragged = true;
    setIndicator(targetAt(e.clientX, e.clientY, start.id));
  }
  function up(e) {
    if (start?.pointer !== e.pointerId) return;
    const { id } = start;
    const target = dragged && targetAt(e.clientX, e.clientY, id);
    cancel();
    if (target) movePanelTab(id, target.right, target.before);
  }
  return { down, move, up, cancel, suppressClick: e => dragged && e.detail !== 0 };
}
