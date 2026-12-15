// Apply to Pages (#1471): the pure rules.
import test from 'node:test';
import assert from 'node:assert/strict';
import { isKopieerbaar, splitsSelectie, kiesDoelpaginas, zelfdeFormaat, schuifBinnenPagina, bouwKopieen } from './toepassen-op-paginas.js';

const box = (id, x, y, w, h, extra = {}) => ({ id, type: 'box', page: 1, x, y, width: w, height: h, ...extra });
const grens = (a) => ({ x: a.x, y: a.y, width: a.width, height: a.height });
const verplaats = (a, dx, dy) => { a.x += dx; a.y += dy; };
const maten = { 1: { breedte: 842, hoogte: 595 }, 2: { breedte: 842, hoogte: 595 }, 3: { breedte: 300, hoogte: 200 }, 4: { breedte: 842, hoogte: 595 } };
const maatVan = (p) => maten[p] ?? null;
let n = 0;
const makeId = () => `n${++n}`;
const makeGroepId = () => `g${++n}`;
const bouw = (o) => bouwKopieen({ bronPagina: 1, maatVan, grens, verplaats, makeId, makeGroepId, ...o });

test('what cannot go to another page', () => {
  assert.equal(isKopieerbaar(box('a', 0, 0, 1, 1)), true);
  assert.equal(isKopieerbaar({ type: 'link', page: 1 }), false);
  assert.equal(isKopieerbaar({ type: 'formField', page: 1 }), false);
  assert.equal(isKopieerbaar({ type: 'textbox', inReplyTo: 'x' }), false);
  assert.equal(isKopieerbaar({ type: 'textHighlight' }), false);
  assert.equal(isKopieerbaar({ type: 'caret' }), false);
  const r = splitsSelectie([box('a', 0, 0, 1, 1), { type: 'link' }, null]);
  assert.equal(r.toepasbaar.length, 1);
  assert.equal(r.weggelaten, 1);
});

test('target pages: all or a range, never the source page, inside the document', () => {
  assert.deepEqual(kiesDoelpaginas({ alles: true, totaal: 4, bron: 1 }), [2, 3, 4]);
  assert.deepEqual(kiesDoelpaginas({ alles: false, paginas: [1, 3, 3, 9, 2], totaal: 4, bron: 1 }), [2, 3]);
});

test('same-size test has a tolerance and treats unknown as equal', () => {
  assert.equal(zelfdeFormaat({ breedte: 842, hoogte: 595 }, { breedte: 842.2, hoogte: 595 }), true);
  assert.equal(zelfdeFormaat({ breedte: 842, hoogte: 595 }, { breedte: 595, hoogte: 842 }), false);
  assert.equal(zelfdeFormaat(null, { breedte: 1, hoogte: 1 }), true);
});

test('shifting inside a smaller page', () => {
  assert.deepEqual(schuifBinnenPagina({ x: 100, y: 100, width: 50, height: 50 }, { breedte: 842, hoogte: 595 }), { dx: 0, dy: 0 });
  assert.deepEqual(schuifBinnenPagina({ x: 400, y: 300, width: 100, height: 50 }, { breedte: 300, hoogte: 200 }), { dx: -200, dy: -150 });
  assert.deepEqual(schuifBinnenPagina({ x: 10, y: 10, width: 500, height: 50 }, { breedte: 300, hoogte: 200 }), { dx: -10, dy: 0 });
});

test('copies: new ids, right page, same place, sources untouched, order kept per page', () => {
  const a = box('a', 100, 50, 40, 20, { locked: true });
  const b = box('b', 200, 80, 30, 30);
  const r = bouw({ bronnen: [a, b], doelpaginas: [2, 4] });
  assert.deepEqual(r.paginas, [2, 4]);
  assert.equal(r.kopieen.length, 4);
  assert.deepEqual(r.kopieen.map((k) => k.page), [2, 2, 4, 4]);
  assert.equal(new Set(r.kopieen.map((k) => k.id)).size, 4);
  assert.ok(r.kopieen.every((k) => !['a', 'b'].includes(k.id)));
  assert.deepEqual([r.kopieen[0].x, r.kopieen[0].y, r.kopieen[1].x, r.kopieen[1].y], [100, 50, 200, 80]);
  assert.equal(r.kopieen[0].locked, true);
  assert.deepEqual([a.page, a.x, a.id], [1, 100, 'a']);
});

test('a group gets its own new group id per page, members stay together', () => {
  const r = bouw({ bronnen: [box('a', 1, 1, 5, 5, { groupId: 'old' }), box('b', 9, 9, 5, 5, { groupId: 'old' }), box('c', 20, 20, 5, 5)], doelpaginas: [2, 4] });
  const p2 = r.kopieen.filter((k) => k.page === 2), p4 = r.kopieen.filter((k) => k.page === 4);
  assert.equal(p2[0].groupId, p2[1].groupId);
  assert.equal(p4[0].groupId, p4[1].groupId);
  assert.notEqual(p2[0].groupId, p4[0].groupId);
  assert.notEqual(p2[0].groupId, 'old');
  assert.equal(p2[2].groupId, undefined);
});

test('a smaller page shifts the whole group inside, keeping the relative places', () => {
  const r = bouw({ bronnen: [box('a', 400, 300, 100, 50), box('b', 450, 320, 100, 50)], doelpaginas: [3] });
  const [a, b] = r.kopieen;
  assert.ok(a.x >= 0 && b.x + b.width <= 300 && b.y + b.height <= 200 && a.y >= 0);
  assert.equal(b.x - a.x, 50);
  assert.equal(b.y - a.y, 20);
});

test('different size can be skipped', () => {
  const r = bouw({ bronnen: [box('a', 10, 10, 5, 5)], doelpaginas: [2, 3, 4], alleenZelfdeFormaat: true });
  assert.deepEqual(r.paginas, [2, 4]);
  assert.deepEqual(r.overgeslagen, [3]);
});

test('naKloon hook sees clone and its source', () => {
  const gezien = [];
  bouw({ bronnen: [box('a', 1, 1, 5, 5)], doelpaginas: [2], naKloon: (k, s) => gezien.push([k.id, s.id]) });
  assert.equal(gezien.length, 1);
  assert.equal(gezien[0][1], 'a');
});
