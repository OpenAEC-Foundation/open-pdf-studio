// The view frame on the page thumbnails: the rekenwerk of zichtkader.js and
// the wiring in the thumbnails panel.

import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { snijRect, kaderFracties, paginasInBeeld, kadersVerschillen, isDeelInBeeld, middenNaSlepen, middenBijKlik } from './zichtkader.js';

const bron = (pad) => readFileSync(new URL(pad, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const r = (left, top, width, height) => ({ left, top, width, height });

test('snijRect gives the overlap, or null when the rectangles only touch or miss', () => {
  assert.deepEqual(snijRect(r(0, 0, 100, 100), r(50, 60, 100, 100)), r(50, 60, 50, 40));
  assert.equal(snijRect(r(0, 0, 100, 100), r(100, 0, 50, 50)), null);
  assert.equal(snijRect(r(0, 0, 10, 10), r(20, 20, 5, 5)), null);
  assert.equal(snijRect(null, r(0, 0, 1, 1)), null);
});

test('kaderFracties: the visible part as fractions of the page, clipped to the page', () => {
  const maat = { breedte: 600, hoogte: 800 };
  assert.deepEqual(kaderFracties({ x: 150, y: 200, width: 300, height: 400 }, maat), { x: 0.25, y: 0.25, w: 0.5, h: 0.5 });
  // A window larger than the page (fit page with margins): the whole page.
  assert.deepEqual(kaderFracties({ x: -50, y: -20, width: 700, height: 900 }, maat), { x: 0, y: 0, w: 1, h: 1 });
  // Only the lower edge of the page in view.
  assert.deepEqual(kaderFracties({ x: -10, y: 600, width: 620, height: 400 }, maat), { x: 0, y: 0.75, w: 1, h: 0.25 });
  assert.equal(kaderFracties({ x: 0, y: 900, width: 100, height: 100 }, maat), null);
  assert.equal(kaderFracties({ x: 0, y: 0, width: 10, height: 10 }, { breedte: 0, hoogte: 800 }), null);
  assert.equal(kaderFracties(null, maat), null);
});

test('paginasInBeeld: the two pages a view straddles, each once', () => {
  // Pages of 1000 px high with a gap of 10 px, one column.
  const vak = (p) => r(0, (p - 1) * 1010 - 1500, 700, 1000);
  const venster = r(0, 0, 800, 600);
  // Page 2 runs from -490 to 510, page 3 from 520 to 1520.
  assert.deepEqual(paginasInBeeld(10, 2, vak, venster), [2, 3]);
  // The same from a stale current page on either side.
  assert.deepEqual(paginasInBeeld(10, 1, vak, venster), [2, 3]);
  assert.deepEqual(paginasInBeeld(10, 7, vak, venster), [2, 3]);
});

test('paginasInBeeld: a row of pages in a book layout, and pages not laid out', () => {
  const vak = (p) => (p === 4 ? null : r(((p - 1) % 2) * 610, Math.floor((p - 1) / 2) * 810 - 700, 600, 800));
  const venster = r(0, 0, 1300, 500);
  assert.deepEqual(paginasInBeeld(8, 3, vak, venster), [1, 2, 3]);
  assert.deepEqual(paginasInBeeld(0, 1, vak, venster), []);
});

test('paginasInBeeld reads only the pages near the view, not the whole document', () => {
  let gelezen = 0;
  const vak = (p) => { gelezen++; return r(0, (p - 500) * 1000, 700, 990); };
  assert.deepEqual(paginasInBeeld(5000, 500, vak, r(0, 100, 800, 600)), [500]);
  assert.ok(gelezen <= 3, `read ${gelezen} pages`);
});

test('kadersVerschillen ignores rounding noise and sees a page come or go', () => {
  const a = new Map([[2, { x: 0, y: 0.5, w: 1, h: 0.5 }]]);
  assert.equal(kadersVerschillen(a, new Map([[2, { x: 0, y: 0.50001, w: 1, h: 0.49999 }]])), false);
  assert.equal(kadersVerschillen(a, new Map([[2, { x: 0, y: 0.51, w: 1, h: 0.49 }]])), true);
  assert.equal(kadersVerschillen(a, new Map([[3, { x: 0, y: 0.5, w: 1, h: 0.5 }]])), true);
  assert.equal(kadersVerschillen(a, new Map()), true);
});

test('the thumbnails panel draws a frame per thumbnail and follows the view while it is open', () => {
  const item = bron('../../solid/components/left-panel/ThumbnailItem.jsx');
  assert.match(item, /<div class="thumbnail-beeld">[\s\S]*<img class="thumbnail-canvas"[\s\S]*<div class="thumbnail-zichtkader" aria-hidden="true" \/>\s*<\/div>/);
  const paneel = bron('../../solid/components/left-panel/panels/ThumbnailsPanel.jsx');
  assert.match(paneel, /onMount\(\(\) => onCleanup\(startZichtkader\(\)\)\);/);
  const live = bron('./zichtkader-live.js');
  // No loop while the view stands still: a burst of frames after an event.
  assert.match(live, /if \(stil < STIL_FRAMES\) frame = requestAnimationFrame\(stap\);/);
  assert.doesNotMatch(live, /setInterval/);
  const css = bron('../../../styles/layout.css');
  assert.match(css, /\.thumbnail-beeld \{\s*position: relative;/);
  assert.match(css, /\.thumbnail-zichtkader \{\s*display: none;\s*position: absolute;[\s\S]*?pointer-events: none;/);
});

// ── Moving the view with the frame (#1591) ───────────────────────────────

test('dragging the frame moves the view and keeps it on the page', () => {
  const maat = { breedte: 1000, hoogte: 800 };
  const zicht = { x: 0, y: 0, width: 200, height: 200 };
  assert.deepEqual(middenNaSlepen(zicht, maat, 0.1, 0.25), { x: 200, y: 300 });
  assert.deepEqual(middenNaSlepen(zicht, maat, 5, 5), { x: 900, y: 700 }, 'the bottom right corner');
  assert.deepEqual(middenNaSlepen(zicht, maat, -1, -1), { x: 100, y: 100 });
  // The view is wider than the page: only up and down.
  assert.deepEqual(middenNaSlepen({ x: -100, y: 0, width: 1200, height: 200 }, maat, 0.3, 0.25), { x: 500, y: 300 });
  // The view hangs over the edge: no jump at the start of the drag.
  assert.deepEqual(middenNaSlepen({ x: -50, y: 0, width: 200, height: 200 }, maat, 0, 0), { x: 50, y: 100 });
});

test('a click puts that point in the middle, as far as the page goes', () => {
  const maat = { breedte: 1000, hoogte: 800 };
  const zicht = { x: 0, y: 0, width: 200, height: 200 };
  const m = middenBijKlik(zicht, maat, 0.5, 0.5);
  assert.ok(Math.abs(m.x - 500) < 1e-6 && Math.abs(m.y - 400) < 1e-6);
  assert.deepEqual(middenBijKlik(zicht, maat, 0, 1), { x: 100, y: 700 });
  assert.equal(isDeelInBeeld({ x: 0, y: 0, w: 1, h: 1 }), false);
  assert.equal(isDeelInBeeld({ x: 0, y: 0, w: 1, h: 0.5 }), true);
});

test('a drag that starts on the frame does not move the page itself', () => {
  assert.match(bron('../../solid/components/left-panel/panels/ThumbnailsPanel.jsx'), /select, a, \.thumbnail-zichtkader'\)\) return null/);
});
