// What the mouse wheel does over the page: scroll or zoom (#1313, #1337, #1338).
//
// The preference "Mouse wheel" has three settings:
//   scroll     the wheel scrolls, Ctrl+wheel zooms (the default)
//   zoom       the wheel zooms, Ctrl+wheel scrolls
//   automatic  zoom on a drawing, scroll in a text document; Ctrl turns it round
//
// Ctrl always does the opposite of the plain wheel. Before, Ctrl+wheel zoomed
// in both settings, so with "zoom" on there was no way left to scroll through
// a text document.
//
// A touchpad pinch reaches the page as a wheel event with Ctrl set, without the
// Ctrl key being held. A pinch always zooms, whatever the setting.
//
// A drawing, for "automatic": the page lies in landscape, or it is clearly
// larger than A4. A text document is portrait A4 or smaller.
//
// Pure, apart from noting whether Ctrl (Cmd on macOS) is held.

export const WIEL_MODI = Object.freeze(['scroll', 'zoom', 'auto']);

/**
 * The setting, from two preferences: `wheelAutoZoom` (automatic) and the older
 * `wheelZoomWithoutCtrl` (zoom). Neither: scroll.
 */
export function wielModus(voorkeuren) {
  if (voorkeuren?.wheelAutoZoom === true) return 'auto';
  return voorkeuren?.wheelZoomWithoutCtrl === true ? 'zoom' : 'scroll';
}

/** The two preferences for a setting. */
export function wielVoorkeuren(modus) {
  return { wheelAutoZoom: modus === 'auto', wheelZoomWithoutCtrl: modus === 'zoom' };
}

// A4 in points.
const A4_KORT = 595;
const A4_LANG = 842;

/** Is a page of this size (points) a drawing? Landscape, or more than 1.3 times the area of A4. */
export function isTekening(maat) {
  const b = Number(maat?.breedte);
  const h = Number(maat?.hoogte);
  if (!(b > 0 && h > 0)) return false;
  if (b > h * 1.05) return true;
  return b * h > A4_KORT * A4_LANG * 1.3;
}

/**
 * Does this wheel event zoom (true) or scroll (false)?
 * @param {{ ctrl: boolean, ctrlIngedrukt: boolean, modus: string, tekening: boolean }} g
 *   ctrl: ctrlKey or metaKey of the event; ctrlIngedrukt: the key is really held
 *   (false for a touchpad pinch); tekening: the current page is a drawing.
 */
export function wielZoomt({ ctrl, ctrlIngedrukt = true, modus, tekening = false }) {
  if (ctrl && !ctrlIngedrukt) return true;
  const zoomtZonderCtrl = modus === 'zoom' || (modus === 'auto' && !!tekening);
  return ctrl ? !zoomtZonderCtrl : zoomtZonderCtrl;
}

// Whether Ctrl/Cmd is really held, to tell Ctrl+wheel from a pinch.
let _ctrlIngedrukt = false;
let _gevolgd = false;

function zet(e) {
  _ctrlIngedrukt = !!(e.ctrlKey || e.metaKey);
}

/** Start noting the Ctrl key (once). Without it every Ctrl counts as held. */
export function volgCtrlToets(doel = typeof window !== 'undefined' ? window : null) {
  if (_gevolgd || !doel?.addEventListener) return;
  _gevolgd = true;
  doel.addEventListener('keydown', zet, true);
  doel.addEventListener('keyup', zet, true);
  doel.addEventListener('blur', () => { _ctrlIngedrukt = false; });
}

/** Is Ctrl/Cmd held? True when the key is not being followed (no information). */
export function ctrlIngedrukt() {
  return _gevolgd ? _ctrlIngedrukt : true;
}

/** The decision for a wheel event, with the preferences and the size of the current page. */
export function wielZoomtBij(e, voorkeuren, paginaMaat) {
  // A horizontal wheel (thumb wheel, deltaX dominant) pans sideways in every
  // setting; only a pinch (Ctrl set without the key held) still zooms (#1405).
  const knijp = !!(e.ctrlKey || e.metaKey) && !ctrlIngedrukt();
  if (!knijp && Math.abs(e.deltaX || 0) > Math.abs(e.deltaY || 0)) return false;
  return wielZoomt({
    ctrl: !!(e.ctrlKey || e.metaKey),
    ctrlIngedrukt: ctrlIngedrukt(),
    modus: wielModus(voorkeuren),
    tekening: isTekening(paginaMaat),
  });
}
