import { layout } from './paneel-boom.js';
import { klemVerhouding } from './split-staat.js';
import i18next from '../../i18n/config.js';

// Leave the real editor in its original DOM parent. Reuse the same elements
// while resizing so pointer capture and the editor's canvas layers survive.
let nodes = [];
function block(host, className, tag = 'div') {
  const el = document.createElement(tag);
  el.className = className;
  host.append(el);
  nodes.push(el);
  return el;
}

function position(el, { x, y, w, h }) {
  Object.assign(el.style, { left: x + 'px', top: y + 'px', width: w + 'px', height: h + 'px' });
}

function divider(host, update) {
  const el = block(host, 'nested-divider');
  el.title = document.getElementById('split-divider').title;
  el.onpointerdown = e => {
    if (e.button !== 0) return;
    e.preventDefault();
    el.setPointerCapture(e.pointerId);
  };
  el.onpointermove = e => {
    if (!el.hasPointerCapture(e.pointerId)) return;
    const { node, start, available } = el.area;
    const rect = host.getBoundingClientRect();
    const pos = node.richting === 'horizontal' ? e.clientY - rect.top : e.clientX - rect.left;
    node.verhouding = klemVerhouding((pos - start) / (available || 1));
    update();
  };
  el.ondblclick = () => { el.area.node.verhouding = 0.5; update(); };
  return el;
}

let mirrors = [], labels = [], buttons = [], dividers = [];
export function nestedLayout(host, live, st, { name, close, wheel, update }) {
  const count = st?.vakken.length || 0;
  if (labels.length !== count) {
    for (const n of nodes) n.remove();
    nodes = []; mirrors = []; labels = []; buttons = []; dividers = [];
    host.classList.toggle('split-nested', !!count);
    for (const prop of ['left', 'top', 'width', 'height']) live.style.removeProperty(prop);
    for (let i = 0; i < count; i++) {
      const pane = block(host, 'split-pane nested-mirror');
      pane.dataset.leaf = i;
      for (const layer of ['pdf', 'ann']) {
        const canvas = document.createElement('canvas');
        canvas.className = 'split-pane-' + layer;
        pane.append(canvas);
      }
      pane.addEventListener('wheel', wheel, { passive: false });
      mirrors.push(pane);
      labels.push(block(host, 'split-document-name nested-name'));
      const button = block(host, 'nested-close', 'button');
      button.type = 'button';
      button.textContent = '×';
      button.onclick = () => close(i);
      buttons.push(button);
      if (i) dividers.push(divider(host, update));
    }
  }
  if (!count) return '';
  const { panes, dividers: bars } = layout(st.boom, host.clientWidth, host.clientHeight);
  bars.forEach((bar, i) => {
    const el = dividers[i];
    el.area = bar;
    el.dataset.direction = bar.node.richting;
    position(el, bar);
  });
  panes.forEach((area, i) => {
    const { x, y, w, node } = area;
    const active = i === st.actief;
    mirrors[i].hidden = active;
    position(active ? live : mirrors[i], area);
    labels[i].textContent = name(node.id);
    Object.assign(labels[i].style, { left: x + 5 + 'px', top: y + 4 + 'px', maxWidth: Math.max(0, w - 48) + 'px' });
    buttons[i].title = i18next.t('common:close') + ' · ' + labels[i].textContent;
    buttons[i].setAttribute('aria-label', buttons[i].title);
    position(buttons[i], { x: x + w - 27, y: y + 5, w: 21, h: 21 });
  });
  const a = panes[st.actief];
  return [a.x, a.y, a.w, a.h].join('|');
}

export function mirror(index) {
  return mirrors[index];
}
