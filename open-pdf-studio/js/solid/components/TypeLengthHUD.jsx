import { Show } from 'solid-js';
import {
  typeLengthBuffer,
  typeLengthCursor,
  typeLengthFormat,
  typeLengthActive,
  typeLengthFocus,
  typeLengthLabel,
  typeLengthNote,
  getTypeLengthStart,
  typeLengthUnit,
} from '../../tools/type-length-input.js';
import { isImperialeLengte, VOET_INCH_VOORBEELD } from '../../core/voet-inch.js';
import { state, getActiveDocument } from '../../core/state.js';
import { paginaRectNaarClient } from '../../pdf/weergave-ruimte.js';

/**
 * Overlay HUD for the live coord-input buffer. Visible for the WHOLE time a
 * tool has coord-input capture active — not only after the first keystroke —
 * so the user can see WHERE to type a measurement/factor/displacement.
 * Shows a colored format hint next to the typed text:
 *   length    → blue   "len"
 *   cartesian → green  "@dx,dy"
 *   polar     → orange "@d<θ"
 *   absolute  → purple "abs"
 *   invalid   → red    "?"
 * A tool that reads the typed text itself (the width of a door or window in a
 * wall, #1363) gives its own text: what the entry will be read as, with the
 * unit ("Width: 720 mm" for a typed 72cm).
 *   custom    → blue   the text of the tool
 */
function _hintFor(kind) {
  switch (kind) {
    case 'length':    return { text: 'len',    color: '#1c6dd0' };
    case 'custom':    return { text: typeLengthLabel(), color: '#1c6dd0' };
    case 'cartesian': return { text: '@dx,dy', color: '#2e8b3d' };
    case 'polar':     return { text: '@d<θ',  color: '#d97706' };
    case 'absolute': return { text: 'abs',    color: '#7c3aed' };
    case 'invalid':  return { text: '?',      color: '#c0382c' };
    default:          return { text: '',       color: '#666666' };
  }
}

/**
 * Wat er in het lege veld staat, afhankelijk van het actieve gereedschap. Bij
 * een schaal in voet of inch staat het voorbeeld van een voet-inchmaat erbij
 * (#1145): zo is te zien dat 12'-6 3/8" hier getypt kan worden.
 */
function _placeholder() {
  const basis = _basisPlaceholder();
  if (state.currentTool === 'enlarge' || !isImperialeLengte(typeLengthUnit())) return basis;
  return `${basis}  (${VOET_INCH_VOORBEELD})`;
}

function _basisPlaceholder() {
  switch (state.currentTool) {
    case 'enlarge': return 'type factor e.g. 1.5 + Enter';
    case 'stretch': return 'type dx,dy e.g. 50,0 + Enter';
    case 'offset':  return 'type distance + Enter';
    case 'wallDoor':
    case 'wallWindow':
      return 'type width + Enter';
    case 'line':
    case 'arrow':
    case 'polyline':
    case 'spline':
    case 'measureDistance':
    case 'measureArea':
    case 'measurePerimeter':
      return 'type length + Enter';
    default: return 'type value + Enter';
  }
}

/**
 * Boven de cursor wanneer die boven het paginavlak staat; anders (bv. direct
 * na een ribbon-klik, of nog nooit over het canvas bewogen) aan het invoeranker
 * — de startpositie die het gereedschap heeft vastgelegd — zodat het veld
 * nooit in een hoek van het scherm verdwijnt.
 */
function _pos() {
  const cur = typeLengthCursor();
  const c = document.getElementById('annotation-canvas');
  const r = c && c.getBoundingClientRect ? c.getBoundingClientRect() : null;
  if (r && cur && cur.x >= r.left && cur.x <= r.right && cur.y >= r.top && cur.y <= r.bottom) {
    return { x: cur.x + 15, y: cur.y + 10 };
  }
  try {
    const doc = getActiveDocument();
    const start = getTypeLengthStart();
    const rect = paginaRectNaarClient(doc?.currentPage ?? 1,
      { x: start.x, y: start.y, width: 0, height: 0 }, doc);
    if (rect) return { x: rect.left + 15, y: rect.top + 10 };
  } catch (_) { /* paginarect niet beschikbaar — val terug op het canvas */ }
  if (r) return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  return { x: 120, y: 120 };
}

/** The widest a note of the tool gets before it wraps (px). */
const NOTE_WIDTH = 300;

/**
 * Where the box hangs: right of the pointer, as always. With a note of the
 * tool the box is wide, so close to the right edge of the window it hangs to
 * the left of the pointer instead of running off the screen.
 */
function _side() {
  const p = _pos();
  const w = typeof window !== 'undefined' ? window.innerWidth : 0;
  if (typeLengthNote() && w && p.x + NOTE_WIDTH + 20 > w) {
    return { left: 'auto', right: `${Math.max(0, w - p.x + 30)}px` };
  }
  return { left: `${p.x}px`, right: 'auto' };
}

export default function TypeLengthHUD() {
  return (
    <Show when={typeLengthActive()}>
      <div
        style={{
          position: 'fixed',
          ..._side(),
          top: `${_pos().y}px`,
          background: '#ffffff',
          border: '1px solid #000000',
          padding: '2px 6px',
          'font-family': 'var(--ui-font-mono)',
          'font-size': '12px',
          color: '#000000',
          'pointer-events': 'none',
          'z-index': 9999,
          'box-shadow': '1px 1px 2px rgba(0,0,0,0.2)',
          display: 'flex',
          'flex-direction': 'column',
        }}
      >
        <div
          style={{
            display: 'flex',
            gap: '6px',
            'align-items': 'baseline',
            'white-space': 'nowrap',
          }}
        >
          <Show
            when={typeLengthBuffer().length > 0}
            fallback={<span style={{ color: '#888888' }}>{_placeholder()}</span>}
          >
            <Show
              when={typeLengthFormat() === 'polar' && typeLengthBuffer().includes('<')}
              fallback={<span>{typeLengthBuffer()}</span>}
            >
              {/* Polar entry: the field Tab focused is underlined. */}
              <span>
                <span style={{ 'text-decoration': typeLengthFocus() === 'dist' ? 'underline' : 'none' }}>
                  {typeLengthBuffer().slice(0, typeLengthBuffer().indexOf('<'))}
                </span>
                <span>&lt;</span>
                <span style={{ 'text-decoration': typeLengthFocus() === 'dist' ? 'none' : 'underline' }}>
                  {typeLengthBuffer().slice(typeLengthBuffer().indexOf('<') + 1)}
                </span>
              </span>
            </Show>
            <Show when={_hintFor(typeLengthFormat()).text}>
              <span style={{ color: _hintFor(typeLengthFormat()).color, 'font-size': '10px' }}>
                {_hintFor(typeLengthFormat()).text}
              </span>
            </Show>
          </Show>
        </div>
        {/* What the tool says about the next step, or why a click did
            nothing (#1363). Wraps, so a sentence fits next to the pointer. */}
        <Show when={typeLengthNote()}>
          <div
            class="type-length-note"
            style={{
              'max-width': `${NOTE_WIDTH}px`,
              'white-space': 'normal',
              'font-size': '11px',
              'line-height': '1.3',
              'padding-bottom': '1px',
              color: typeLengthNote()?.warn ? '#c0382c' : '#444444',
            }}
          >
            {typeLengthNote()?.text}
          </div>
        </Show>
      </div>
    </Show>
  );
}
