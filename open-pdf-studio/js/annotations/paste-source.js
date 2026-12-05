// Which clipboard does Ctrl+V paste: the image on the system clipboard or the
// app's own annotation clipboard? The most recent copy wins (#1353).
//
// The system clipboard carries no time stamp, so the app keeps it comparable
// with its own annotation clipboard in two ways:
//  - every annotation copy also replaces the content of the system clipboard
//    (with the picture of an image annotation, otherwise with a private
//    marker). An image that was copied earlier is then gone, so an image found
//    at paste time was put there after the annotation copy;
//  - as long as the app has not lost focus since the annotation copy, nothing
//    else can have been copied, and the system clipboard is not read at all.
//
// Pure: the environment comes in as arguments, so this runs in Node.

/**
 * Private clipboard format written at every annotation copy. A "web custom
 * format" is invisible to other applications and to text fields; engines
 * without it keep the focus rule only.
 */
export const ANNOTATION_MARKER_TYPE = 'web application/x-open-pdf-studio-annotations';

/**
 * @param {{ hasAnnotations: boolean, hasImage: boolean,
 *           outOfFocusSinceCopy: boolean, imageIsOwn?: boolean }} situation
 * @returns {'annotations' | 'image' | 'none'}
 */
export function choosePasteSource({ hasAnnotations, hasImage, outOfFocusSinceCopy, imageIsOwn = false }) {
  if (!hasImage) return hasAnnotations ? 'annotations' : 'none';
  if (!hasAnnotations) return 'image';
  // Still in focus since the annotation copy: nothing newer can be there.
  if (!outOfFocusSinceCopy) return 'annotations';
  // The picture the app itself put there when an image annotation was copied.
  if (imageIsOwn) return 'annotations';
  return 'image';
}

/**
 * May something else have been copied since the annotation copy?
 * `copyAt`  time of the annotation copy (0/undefined: unknown),
 * `leftAt`  the latest moment after which the system clipboard may have
 *           changed: the app lost focus, the app itself put something else
 *           there (a screenshot), or the annotation copy arrived from another
 *           window of the app while this one was not in front.
 */
export function outOfFocusSinceCopy({ copyAt, leftAt }) {
  if (!copyAt) return true;
  return Number(leftAt) > Number(copyAt);
}

/** Can this engine write the private marker? */
export function annotationMarkerSupported({ clipboard, ClipboardItem: Item } = {}) {
  if (typeof Item !== 'function' || typeof clipboard?.write !== 'function') return false;
  if (typeof Item.supports !== 'function') return false;
  try { return Item.supports(ANNOTATION_MARKER_TYPE) === true; } catch { return false; }
}

/**
 * Replace the content of the system clipboard with the private marker.
 * Resolves to true when it was written; never rejects.
 */
export function writeAnnotationMarker({ clipboard, ClipboardItem: Item, Blob: B = globalThis.Blob } = {}) {
  if (!annotationMarkerSupported({ clipboard, ClipboardItem: Item })) return Promise.resolve(false);
  try {
    const blob = new B(['1'], { type: ANNOTATION_MARKER_TYPE.slice('web '.length) });
    return Promise.resolve(clipboard.write([new Item({ [ANNOTATION_MARKER_TYPE]: blob })]))
      .then(() => true, () => false);
  } catch {
    return Promise.resolve(false);
  }
}

/** The image in a native paste event, or null. Must be called synchronously. */
export function imageFromPasteEvent(e) {
  const items = e?.clipboardData?.items;
  if (!items) return null;
  for (const item of items) {
    if (typeof item?.type === 'string' && item.type.startsWith('image/')) {
      const blob = item.getAsFile?.();
      if (blob) return blob;
    }
  }
  return null;
}

/**
 * Read the image on the system clipboard outside a paste event. Desktop asks
 * the Rust side and nothing else: the asynchronous Clipboard API of a WebView
 * may put a permission prompt in front of the paste. The browser (and mobile)
 * use that API.
 * @returns {Promise<Blob | null>}
 */
export async function readClipboardImage({ desktop, invoke, clipboard, Blob: B = globalThis.Blob } = {}) {
  if (desktop && typeof invoke === 'function') {
    try {
      const bytes = await invoke('read_clipboard_image_png');
      const u8 = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes || []);
      if (u8.length > 0) return new B([u8], { type: 'image/png' });
    } catch { /* the command fails when the clipboard holds no image */ }
    return null;
  }
  try {
    if (typeof clipboard?.read === 'function') {
      for (const item of await clipboard.read()) {
        const type = item.types.find(t => t.startsWith('image/'));
        if (type) return await item.getType(type);
      }
    }
  } catch { /* permission denied or no focus */ }
  return null;
}

/**
 * Are two bitmaps the same picture? `a` and `b` are { width, height, data }
 * with RGBA bytes. The colours are compared premultiplied by alpha, because
 * that is what survives a round trip over the system clipboard: the colour of
 * a transparent pixel is free, and a channel may shift by a step or two.
 */
export function samePixels(a, b, tolerance = 3) {
  if (!a || !b || a.width !== b.width || a.height !== b.height) return false;
  const p = a.data, q = b.data;
  if (!p || !q || p.length !== q.length) return false;
  const limit = tolerance * 255;
  for (let i = 0; i < p.length; i += 4) {
    const pa = p[i + 3], qa = q[i + 3];
    if (Math.abs(pa - qa) > tolerance) return false;
    if (Math.abs(p[i] * pa - q[i] * qa) > limit
      || Math.abs(p[i + 1] * pa - q[i + 1] * qa) > limit
      || Math.abs(p[i + 2] * pa - q[i + 2] * qa) > limit) return false;
  }
  return true;
}
