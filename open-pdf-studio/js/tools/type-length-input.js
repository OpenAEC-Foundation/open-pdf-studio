/**
 * Coord-input capture module — CAD-style live coordinate entry.
 *
 * Supports four input formats while a tool/flow has activated capture mode:
 *
 *   length        e.g. `100`        distance in current cursor direction
 *   relative XY   e.g. `100,50`     offset @dx,dy from anchor
 *   polar         e.g. `100<45`     distance @ angle (deg) from anchor
 *   absolute      e.g. `=400,300`   absolute app-coord (top-left origin)
 *
 * Parsing rules (live, on every keystroke):
 *   - starts with `=` → absolute (must contain `,` after the `=`)
 *   - contains `<` → polar (split on `<`)
 *   - contains `,` → relative XY (split on `,`)
 *   - otherwise → length
 *
 * Numeric values:
 *   - `.` is the decimal separator (locale-agnostic, v1)
 *   - `,` is ALWAYS a field separator, never a decimal
 *   - leading `-` permitted on either field of relative/polar/absolute
 *   - a length may also be typed in feet and inches, whatever the unit of the
 *     scale: `12'`, `6"`, `12'-6 3/8"`, `12' 6"`, `6 3/8"`, `1.5'` (#1145);
 *     it is converted to the scale unit (core/voet-inch.js)
 *
 * Backward compatibility:
 *   - public API (enter/exit/setStart/clear/applyToEndpoint/consumeKey) unchanged
 *   - typing `100` keeps the original length-only behaviour
 *   - applyToEndpoint signature unchanged: returns {x, y, constrained}
 *
 * Coordinate considerations:
 *   - typed numeric values are in current scale units; converted to app pixels
 *     via getMeasureScale().pixelsPerUnit
 *   - absolute mode interprets `=X,Y` as raw app-coords (already pixels) so it
 *     bypasses the unit conversion
 *
 * A tool that reads the typed text itself (the width of a door or window,
 * with a unit: `72cm`, #1363) sets a reader after entering the mode
 * (setTypeLengthReader). The buffer is then one field of free text: the
 * reader says which keys it takes and what the text means, a comma is a
 * decimal sign, and Enter hands any typed text to the tool.
 *
 * A tool may also put a short note under the field at the pointer
 * (setTypeLengthNote): what to do next, or why a click did nothing. The
 * status bar shows one clipped line far from the pointer; the note is where
 * the user is looking.
 *
 * SolidJS signals exposed for HUD overlay:
 *   typeLengthBuffer()  — raw buffer string
 *   typeLengthCursor()  — last-seen cursor in viewport coords
 *   typeLengthFormat()  — parsed format kind: 'length'|'cartesian'|'polar'|'absolute'|'invalid'|'empty',
 *                         or 'custom' for text a reader understands
 *   typeLengthLabel()   — with a reader: what the typed text will be read as
 *   typeLengthNote()    — { text, warn } under the field, or null
 */

import { createSignal } from 'solid-js';
import { getMeasureScale } from '../annotations/measurement.js';
import { getActiveDocument } from '../core/state.js';
import { parseCoordBuffer, beperkEindpunt } from './coord-invoer.js';
import { magVoetInchTeken } from './voet-inch-toets.js';

export { parseCoordBuffer };

// ── SolidJS signals exposed to the HUD overlay ─────────────────────────────
const [_buffer, _setBuffer] = createSignal('');
const [_cursorScreen, _setCursorScreen] = createSignal({ x: 0, y: 0 });
const [_format, _setFormat] = createSignal('empty');
// Which field of a polar entry ("d<θ") receives the typed characters:
// 'end' = the field at the end of the buffer (default), 'dist' = the distance
// before '<'. Tab (cycleTypeLengthField) switches between them.
const [_focus, _setFocus] = createSignal('end');
// With a reader: the typed text as the tool will read it ("Width: 720 mm").
const [_label, _setLabel] = createSignal('');

export const typeLengthBuffer = _buffer;
export const typeLengthCursor = _cursorScreen;
export const typeLengthFormat = _format;
export const typeLengthFocus = _focus;
export const typeLengthLabel = _label;

// A note of the active tool under the field: { text, warn } or null.
const [_note, _setNote] = createSignal(null);
export const typeLengthNote = _note;

/**
 * Show a note under the field at the pointer, or take it away (empty text).
 * Entering or leaving the mode takes it away as well.
 * @param {string} [text]
 * @param {{warn?: boolean}} [options]  warn: something did not work
 */
export function setTypeLengthNote(text, { warn = false } = {}) {
  const t = typeof text === 'string' ? text.trim() : '';
  _setNote(t ? { text: t, warn: warn === true } : null);
}

// ── Internal mode state ────────────────────────────────────────────────────
// `active` is een signal zodat de HUD-knop ook zichtbaar wordt zodra een
// gereedschap de invoer ACTIVEERT (nog vóór de eerste toetsaanslag) — de
// gebruiker ziet dan meteen wáár hij de maat moet typen.
const [_active, _setActive] = createSignal(false);
const _mode = {
  startX: 0,
  startY: 0,
  // { acceptsKey(buffer, key) -> boolean, read(buffer) -> { valid, label } }
  reader: null,
  // Tab typed after a plain length starts the second field (`5400` Tab `3600`
  // = `5400,3600`); set by a tool that takes width and depth (rectangle area).
  tabScheidt: false,
};

/** Returns true if a tool has called enterTypeLengthMode and not yet exited. */
export function typeLengthActive() {
  return _active();
}

/** Returns true if the user has typed at least one char (so endpoint should be constrained). */
export function typeLengthHasBuffer() {
  return _active() && _buffer().length > 0;
}

export function getTypeLengthStart() {
  return { x: _mode.startX, y: _mode.startY };
}

/** Activate coord-input capture for a tool that just committed its start point. */
export function enterTypeLengthMode(startX, startY) {
  _setActive(true);
  _mode.startX = startX;
  _mode.startY = startY;
  _mode.reader = null;
  _mode.tabScheidt = false;
  _setBuffer('');
  _setFormat('empty');
  _setFocus('end');
  _setLabel('');
  _setNote(null);
}

/**
 * Tab as field separator: a tool that takes width and depth lets Tab turn a
 * typed length into `width,` so the depth follows. Call it after
 * enterTypeLengthMode; entering or leaving the mode resets it.
 */
export function setTypeLengthTabSeparator(aan) {
  _mode.tabScheidt = aan === true;
}

/**
 * Let the active tool read the typed text itself (see the top of this file).
 * Call it after enterTypeLengthMode; entering or leaving the mode drops the
 * reader again, so no other tool inherits it.
 * @param {{acceptsKey: (buffer: string, key: string) => boolean,
 *   read: (buffer: string) => {valid: boolean, label?: string}} | null} reader
 */
export function setTypeLengthReader(reader) {
  _mode.reader = reader && typeof reader.acceptsKey === 'function' && typeof reader.read === 'function'
    ? reader : null;
  _reparse();
}

/** Deactivate (called from tool onDeactivate or after final commit). */
export function exitTypeLengthMode() {
  _setActive(false);
  _mode.startX = 0;
  _mode.startY = 0;
  _mode.reader = null;
  _mode.tabScheidt = false;
  _setBuffer('');
  _setFormat('empty');
  _setFocus('end');
  _setLabel('');
  _setNote(null);
}

/** Clear only the buffer but keep the mode active. */
export function clearTypeLengthBuffer() {
  _setBuffer('');
  _setFormat('empty');
  _setFocus('end');
  _setLabel('');
}

/** Update startX/Y for tools that move along (e.g. polyline next segment). */
export function setTypeLengthStart(x, y) {
  _mode.startX = x;
  _mode.startY = y;
  _setBuffer('');
  _setFormat('empty');
  _setFocus('end');
  _setLabel('');
}

/** Called from the canvas pointermove so the HUD can follow the cursor. */
export function setTypeLengthCursorScreen(clientX, clientY) {
  _setCursorScreen({ x: clientX, y: clientY });
}

// ── Parsing ────────────────────────────────────────────────────────────────
// parseCoordBuffer woont in coord-invoer.js (pure, getest).

/** The measure scale at the anchor: { pixelsPerUnit, unit }. */
function _schaal() {
  return getMeasureScale(getActiveDocument()?.currentPage, _mode.startX, _mode.startY);
}

/** The unit typed lengths are in (the scale at the anchor point). */
export function typeLengthUnit() {
  try { return _schaal().unit || 'mm'; } catch { return 'mm'; }
}

/** The typed buffer, parsed; feet-inch lengths converted to the scale unit. */
export function parseTypeLengthBuffer() {
  return parseCoordBuffer(_buffer(), typeLengthUnit());
}

function _reparse() {
  if (_mode.reader) {
    const buf = _buffer();
    const r = buf.length ? _mode.reader.read(buf) : null;
    _setFormat(!r ? 'empty' : (r.valid ? 'custom' : 'invalid'));
    _setLabel(r?.valid ? String(r.label ?? '') : '');
    return;
  }
  _setLabel('');
  _setFormat(parseTypeLengthBuffer().kind);
}

/** The field being typed: the text after the last separator. */
function _laatsteVeld(buf) {
  return buf.slice(Math.max(buf.lastIndexOf(','), buf.lastIndexOf('<'), buf.lastIndexOf('=')) + 1);
}

// ── Key consumption ────────────────────────────────────────────────────────

/**
 * Consume a key while in coord-input mode.
 * Returns:
 *   { handled: false }                          — key not relevant
 *   { handled: true, committed: true,
 *     length: number|null }                     — Enter pressed with valid buffer
 *   { handled: true, committed: false }         — buffer edited
 *   { handled: true, aborted: true }            — Esc pressed
 */
export function consumeKey(key) {
  if (!_active()) return { handled: false };

  // The tool reads the text itself: one field, no coordinate formats.
  if (_mode.reader) return _consumeWithReader(key);

  // Editing the DISTANCE of a polar entry after Tab moved the focus there.
  if (_focus() === 'dist' && _buffer().includes('<')) {
    const r = _consumeInDistanceField(key);
    if (r) return r;
  }

  // Allow chars that participate in any of the four formats: digits, '.', ',',
  // '<', '=', '-' plus the editing keys.
  if (/^[0-9]$/.test(key)) {
    _setBuffer(_buffer() + key);
    _reparse();
    return { handled: true, committed: false };
  }
  if (key === '.') {
    // Append a literal decimal point. Multiple dots are allowed in different
    // fields (e.g. "12.5,3.7"); we let the parser reject malformed numbers.
    _setBuffer(_buffer() + '.');
    _reparse();
    return { handled: true, committed: false };
  }
  if (key === ',') {
    // Comma is ALWAYS a field separator (spec). Don't add a second comma in
    // formats that only support one field separator.
    const buf = _buffer();
    if (buf.includes(',')) return { handled: true, committed: false };
    if (buf.includes('<')) return { handled: true, committed: false };
    _setBuffer(buf + ',');
    _reparse();
    return { handled: true, committed: false };
  }
  if (key === '<') {
    const buf = _buffer();
    // '<' valid only if no '<' already and no ',' (would mix formats)
    if (buf.includes('<') || buf.includes(',')) return { handled: true, committed: false };
    if (buf.length === 0 || buf === '=' || buf === '-') return { handled: true, committed: false };
    _setBuffer(buf + '<');
    _reparse();
    return { handled: true, committed: false };
  }
  if (key === '=') {
    // Only meaningful as the very first character.
    if (_buffer().length !== 0) return { handled: true, committed: false };
    _setBuffer('=');
    _reparse();
    return { handled: true, committed: false };
  }
  // Feet and inches: ' " / and a space, and the '-' of 12'-6" (#1145). Not
  // in the angle of a polar entry or in an absolute coordinate.
  if (!_buffer().includes('<') && !_buffer().startsWith('=')
      && magVoetInchTeken(_laatsteVeld(_buffer()), key)) {
    _setBuffer(_buffer() + key);
    _reparse();
    return { handled: true, committed: false };
  }
  if (key === '-') {
    // Allow '-' at start of buffer or right after a separator (',' '<' '=')
    const buf = _buffer();
    const last = buf.length > 0 ? buf[buf.length - 1] : '';
    const ok = buf.length === 0 || last === ',' || last === '<' || last === '=';
    if (!ok) return { handled: true, committed: false };
    _setBuffer(buf + '-');
    _reparse();
    return { handled: true, committed: false };
  }
  if (key === 'Backspace') {
    if (_buffer().length === 0) return { handled: false };
    _setBuffer(_buffer().slice(0, -1));
    _reparse();
    return { handled: true, committed: false };
  }
  if (key === 'Tab') {
    // Tab is consumed while active (spec mentions field cycling for v2).
    // For v1 just swallow it so it doesn't break tool focus, no buffer change.
    if (_buffer().length === 0) return { handled: false };
    const buf = _buffer();
    if (_mode.tabScheidt && !/[,<=]/.test(buf) && parseTypeLengthBuffer().kind === 'length') {
      _setBuffer(buf + ',');
      _reparse();
    }
    return { handled: true, committed: false };
  }
  if (key === 'Enter') {
    const r = parseTypeLengthBuffer();
    if (r.kind === 'invalid' || r.kind === 'empty') return { handled: false };
    // Length-only must have a > 0 to be meaningful (kept from original behaviour)
    if (r.kind === 'length' && (r.a == null || r.a <= 0)) return { handled: false };
    return { handled: true, committed: true, length: r.kind === 'length' ? r.a : null };
  }
  if (key === 'Escape') {
    if (_buffer().length === 0) return { handled: false };
    _setBuffer('');
    _setFormat('empty');
    _setFocus('end');
    return { handled: true, aborted: true };
  }
  return { handled: false };
}

// Keys while a reader is set. Enter hands any typed text to the tool, which
// reports what it cannot read; a key the reader does not take is left to the
// app, as with the coordinate formats.
function _consumeWithReader(key) {
  const buf = _buffer();
  if (key === 'Backspace') {
    if (buf.length === 0) return { handled: false };
    _setBuffer(buf.slice(0, -1));
    _reparse();
    return { handled: true, committed: false };
  }
  if (key === 'Enter') {
    if (buf.length === 0) return { handled: false };
    return { handled: true, committed: true, length: null };
  }
  if (key === 'Escape') {
    if (buf.length === 0) return { handled: false };
    clearTypeLengthBuffer();
    return { handled: true, aborted: true };
  }
  if (key === 'Tab') {
    return buf.length === 0 ? { handled: false } : { handled: true, committed: false };
  }
  if (typeof key === 'string' && key.length === 1 && _mode.reader.acceptsKey(buf, key)) {
    _setBuffer(buf + key);
    _reparse();
    return { handled: true, committed: false };
  }
  return { handled: false };
}

// Keys typed while the distance field of "d<θ" has the focus. Returns null
// for keys that behave as usual (Enter, Escape, Tab, unrelated keys).
function _consumeInDistanceField(key) {
  const buf = _buffer();
  const i = buf.indexOf('<');
  const left = buf.slice(0, i), right = buf.slice(i);
  const set = (l) => { _setBuffer(l + right); _reparse(); return { handled: true, committed: false }; };
  if (/^[0-9]$/.test(key) || key === '.') return set(left + key);
  if (magVoetInchTeken(left, key)) return set(left + key);
  if (key === '-') return left.length === 0 ? set('-') : { handled: true, committed: false };
  if (key === 'Backspace') return set(left.slice(0, -1));
  if (key === ',' || key === '<' || key === '=') return { handled: true, committed: false };
  return null;
}

/**
 * Tab while typing: switch between distance and angle. A plain length
 * ("100") becomes a polar entry ("100<") with the angle field focused; in a
 * polar entry Tab toggles the focus between distance and angle.
 * Returns true when the key was used.
 */
export function cycleTypeLengthField() {
  if (!_active() || _mode.reader) return false;
  const r = parseTypeLengthBuffer();
  if (r.kind === 'length' && r.a != null) {
    _setBuffer(_buffer() + '<');
    _reparse();
    _setFocus('end');
    return true;
  }
  if (r.kind === 'polar') {
    _setFocus(_focus() === 'dist' ? 'end' : 'dist');
    return true;
  }
  return false;
}

// ── Endpoint constraint ────────────────────────────────────────────────────

/**
 * Constrain a cursor-driven endpoint to the parsed buffer when one is active.
 * Returns { x, y, constrained: bool }.  If buffer empty or unparseable, the
 * unchanged cursor coords are returned.
 */
export function applyToEndpoint(startX, startY, cursorX, cursorY) {
  if (!_active() || _buffer().length === 0) {
    return { x: cursorX, y: cursorY, constrained: false };
  }
  // Resolve the scale AT THE ANCHOR POINT: when drawing inside a scale region
  // (schaalgebied) the typed value must be interpreted in THAT region's
  // scale/unit, not the document/global scale. getMeasureScale prioritises
  // the innermost region containing the point.
  const _page = getActiveDocument()?.currentPage;
  const schaal = getMeasureScale(_page, startX, startY);
  const pxPerUnit = schaal.pixelsPerUnit || 1;
  return beperkEindpunt(parseCoordBuffer(_buffer(), schaal.unit), startX, startY, cursorX, cursorY, pxPerUnit);
}
