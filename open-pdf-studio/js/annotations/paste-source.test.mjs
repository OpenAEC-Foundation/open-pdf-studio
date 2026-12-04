// Ctrl+V: the image on the system clipboard or the app's own annotation
// clipboard, the most recent copy wins (#1353).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  ANNOTATION_MARKER_TYPE, choosePasteSource, outOfFocusSinceCopy, annotationMarkerSupported,
  writeAnnotationMarker, imageFromPasteEvent, readClipboardImage, samePixels,
} from './paste-source.js';

const bron = (naam) => readFileSync(new URL(naam, import.meta.url), 'utf8').replace(/\r\n/g, '\n');

test('image newer than the annotation copy: the image is pasted', () => {
  assert.equal(choosePasteSource({ hasAnnotations: true, hasImage: true, outOfFocusSinceCopy: true }), 'image');
});

test('annotations copied after the image: the annotations are pasted', () => {
  // Still in front since the copy: nothing newer can be on the system clipboard.
  assert.equal(choosePasteSource({ hasAnnotations: true, hasImage: true, outOfFocusSinceCopy: false }), 'annotations');
  // The image is the picture the app wrote itself when an image annotation was copied.
  assert.equal(choosePasteSource({ hasAnnotations: true, hasImage: true, outOfFocusSinceCopy: true, imageIsOwn: true }), 'annotations');
});

test('only an image, only annotations, neither', () => {
  for (const outOfFocusSinceCopy of [true, false]) {
    assert.equal(choosePasteSource({ hasAnnotations: false, hasImage: true, outOfFocusSinceCopy }), 'image');
    assert.equal(choosePasteSource({ hasAnnotations: true, hasImage: false, outOfFocusSinceCopy }), 'annotations');
    assert.equal(choosePasteSource({ hasAnnotations: false, hasImage: false, outOfFocusSinceCopy }), 'none');
  }
});

test('out of focus since the copy: only when the app looked away after it', () => {
  assert.equal(outOfFocusSinceCopy({ copyAt: 100, leftAt: 50 }), false);
  assert.equal(outOfFocusSinceCopy({ copyAt: 100, leftAt: undefined }), false);
  assert.equal(outOfFocusSinceCopy({ copyAt: 100, leftAt: 100 }), false);
  assert.equal(outOfFocusSinceCopy({ copyAt: 100, leftAt: 101 }), true);
  // An annotation clipboard without a known copy time is never taken for the newest.
  assert.equal(outOfFocusSinceCopy({ copyAt: 0, leftAt: 0 }), true);
  assert.equal(outOfFocusSinceCopy({ copyAt: undefined, leftAt: undefined }), true);
});

function nepKlembord({ supports = true, weiger = false } = {}) {
  const geschreven = [];
  class Item {
    constructor(data) { this.data = data; }
    static supports(type) { return supports && type === ANNOTATION_MARKER_TYPE; }
  }
  const clipboard = { write: async (items) => { if (weiger) throw new Error('NotAllowedError'); geschreven.push(items); } };
  return { clipboard, ClipboardItem: Item, geschreven };
}

test('the marker replaces the system clipboard with a private format only', async () => {
  const k = nepKlembord();
  assert.equal(annotationMarkerSupported(k), true);
  assert.equal(await writeAnnotationMarker(k), true);
  assert.equal(k.geschreven.length, 1);
  const [item] = k.geschreven[0];
  assert.deepEqual(Object.keys(item.data), [ANNOTATION_MARKER_TYPE]);
  // The blob type is the format without the "web " prefix, as the Clipboard API requires.
  assert.equal(item.data[ANNOTATION_MARKER_TYPE].type, 'application/x-open-pdf-studio-annotations');
  assert.ok(ANNOTATION_MARKER_TYPE.startsWith('web '));
});

test('no marker where the engine cannot write it; a refused write never throws', async () => {
  for (const env of [{}, { clipboard: {} }, nepKlembord({ supports: false }),
    { clipboard: { write: async () => {} }, ClipboardItem: class {} }]) {
    assert.equal(annotationMarkerSupported(env), false);
    assert.equal(await writeAnnotationMarker(env), false);
  }
  const geweigerd = nepKlembord({ weiger: true });
  assert.equal(await writeAnnotationMarker(geweigerd), false);
  const gooit = nepKlembord();
  gooit.clipboard.write = () => { throw new Error('no focus'); };
  assert.equal(await writeAnnotationMarker(gooit), false);
});

test('the image is taken out of the paste event; text alone gives none', () => {
  const blob = { size: 3 };
  const metBeeld = { clipboardData: { items: [
    { type: 'text/html', getAsFile: () => null },
    { type: 'image/png', getAsFile: () => blob },
  ] } };
  assert.equal(imageFromPasteEvent(metBeeld), blob);
  assert.equal(imageFromPasteEvent({ clipboardData: { items: [{ type: 'text/plain', getAsFile: () => null }] } }), null);
  assert.equal(imageFromPasteEvent({ clipboardData: { items: [{ type: 'image/png', getAsFile: () => null }] } }), null);
  assert.equal(imageFromPasteEvent({ clipboardData: { items: [] } }), null);
  assert.equal(imageFromPasteEvent({}), null);
});

test('reading outside a paste event: desktop asks the Rust side and nothing else', async () => {
  const aanroepen = [];
  const clipboard = { read: async () => { aanroepen.push('web'); return []; } };
  const beeld = await readClipboardImage({
    desktop: true, clipboard,
    invoke: async (cmd) => { aanroepen.push(cmd); return new Uint8Array([1, 2, 3]); },
  });
  assert.equal(beeld.type, 'image/png');
  assert.equal(beeld.size, 3);
  // No image there: no fallback to the WebView's own clipboard (permission prompt).
  const geen = await readClipboardImage({
    desktop: true, clipboard,
    invoke: async (cmd) => { aanroepen.push(cmd); throw new Error('no image on clipboard'); },
  });
  assert.equal(geen, null);
  assert.deepEqual(aanroepen, ['read_clipboard_image_png', 'read_clipboard_image_png']);
});

test('reading outside a paste event: the browser uses the asynchronous Clipboard API', async () => {
  const png = new Blob([new Uint8Array([9])], { type: 'image/png' });
  const clipboard = { read: async () => [
    { types: ['text/plain'], getType: async () => new Blob(['x']) },
    { types: ['text/html', 'image/png'], getType: async (t) => (t === 'image/png' ? png : null) },
  ] };
  assert.equal(await readClipboardImage({ desktop: false, clipboard, invoke: () => { throw new Error('not used'); } }), png);
  assert.equal(await readClipboardImage({ desktop: false, clipboard: { read: async () => [{ types: ['text/plain'] }] } }), null);
  assert.equal(await readClipboardImage({ desktop: false, clipboard: { read: async () => { throw new Error('denied'); } } }), null);
  assert.equal(await readClipboardImage({ desktop: false }), null);
});

test('same picture: equal size and pixels, compared premultiplied', () => {
  const px = (width, height, bytes) => ({ width, height, data: Uint8ClampedArray.from(bytes) });
  const rood = px(2, 1, [255, 0, 0, 255, 255, 0, 0, 255]);
  assert.equal(samePixels(rood, px(2, 1, [255, 0, 0, 255, 255, 0, 0, 255])), true);
  // A step or two after a round trip is the same picture.
  assert.equal(samePixels(rood, px(2, 1, [253, 2, 0, 255, 255, 0, 1, 254])), true);
  // Another picture of the same size is not.
  assert.equal(samePixels(rood, px(2, 1, [255, 0, 0, 255, 0, 0, 255, 255])), false);
  // Another size is not.
  assert.equal(samePixels(rood, px(1, 2, [255, 0, 0, 255, 255, 0, 0, 255])), false);
  // The colour of a fully transparent pixel is free.
  assert.equal(samePixels(px(1, 1, [255, 255, 255, 0]), px(1, 1, [0, 0, 0, 0])), true);
  // A difference in opacity is a difference.
  assert.equal(samePixels(px(1, 1, [10, 10, 10, 255]), px(1, 1, [10, 10, 10, 128])), false);
  assert.equal(samePixels(null, rood), false);
});

// ── Wiring ────────────────────────────────────────────────────────────────

test('the paste handler takes the image out of the event before anything asynchronous', () => {
  const tekst = bron('../tools/keyboard-handlers.js');
  const start = tekst.indexOf('function handlePaste(e)');
  assert.ok(start >= 0, 'handlePaste exists');
  // Not async: an await before reading the event finds its clipboard data emptied.
  assert.ok(!/async\s+function handlePaste\b/.test(tekst), 'handlePaste is not async');
  const eind = tekst.indexOf('\n}\n', start);
  const body = tekst.slice(start, eind).replace(/^\s*\/\/.*$/gm, '');
  assert.ok(!/\bawait\b/.test(body), 'no await in handlePaste');
  const lees = body.indexOf('imageFromPasteEvent(e)');
  const plak = body.indexOf('pasteNewestCopy(');
  assert.ok(lees > 0 && plak > lees, 'the image is read before the paste is chosen');
});

test('every paste route makes the same choice', () => {
  const toetsen = bron('../tools/keyboard-handlers.js');
  // Ctrl+V without a native paste event reads the system clipboard and chooses too.
  assert.match(toetsen, /pasteNewestCopy\(readSystemClipboardImage\)/);
  const klembord = bron('./clipboard.js');
  const menu = klembord.slice(klembord.indexOf('export function pasteFromClipboard('));
  assert.match(menu.slice(0, menu.indexOf('\n}\n')), /pasteNewestCopy\(readSystemClipboardImage\)/);
  // The ribbon button and both context menus go through pasteFromClipboard.
  const lint = bron('../solid/components/ribbon/DrawingTab.jsx');
  assert.match(lint, /id="dr-paste"[\s\S]{0,200}onClick=\{\(\) => pasteFromClipboard\(\)\}/);
  assert.ok(!/function pasteFromClipboard\(/.test(lint), 'the ribbon has no paste route of its own');
  const menus = bron('../solid/components/ContextMenu.jsx');
  assert.equal((menus.match(/sneltoetsVoor\('edit\.paste'\)\} onClick=\{\(\) => pasteFromClipboard\(\)\}/g) || []).length, 2);
});

test('every annotation copy replaces the content of the system clipboard', () => {
  const klembord = bron('./clipboard.js');
  const stuk = (van, tot) => klembord.slice(klembord.indexOf(van), klembord.indexOf(tot, klembord.indexOf(van)));
  assert.match(stuk('export function copyAnnotation(', '\n}\n'), /markSystemClipboard\(\)/);
  assert.match(stuk('export function copyAnnotations(', '\n}\n'), /markSystemClipboard\(\)/);
  assert.match(bron('./clipboard-history.js'), /writeAnnotationMarker\(/);
  // A copy that arrives from another window is not taken for the newest unseen.
  assert.match(bron('./window-clipboard.js'), /annotationMarkerSupported\([\s\S]*?state\._appBlurAt=Math\.max\(state\._appBlurAt\|\|0,at\+1\)/);
});
