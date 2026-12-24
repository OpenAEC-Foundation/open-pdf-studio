// Een pagina als bladwijzer merken (#1500).
import assert from 'node:assert/strict';
import test from 'node:test';
import { MERK_KLEUR, gemerktePaginas, isGemerkt, wisselPaginaMerk } from './pagina-merken.js';

const merk = (id, page, extra = {}) => ({ id, page, title: `p${page}`, parentId: null, color: MERK_KLEUR, ...extra });

test('alleen eigen merken tellen, hoofdstukken van het document niet', () => {
  const doc = { bookmarks: [
    merk('a', 7), merk('b', 2),
    { id: 'h', page: 3, title: 'Hoofdstuk', parentId: null, color: null },
    merk('ouder', 4), { id: 'kind', page: 5, title: 'Onder', parentId: 'ouder', color: MERK_KLEUR },
  ] };
  assert.deepEqual(gemerktePaginas(doc), [2, 7]);
  assert.equal(isGemerkt(doc, 7), true);
  assert.equal(isGemerkt(doc, 3), false);
  assert.deepEqual(gemerktePaginas(null), []);
});

test('de afronding van de kleur in het bestand maakt geen verschil', () => {
  // Opgeslagen als drie getallen van 0 tot 1 en weer teruggelezen.
  assert.equal(isGemerkt({ bookmarks: [merk('a', 1, { color: '#0079d5' })] }, 1), true);
  assert.equal(isGemerkt({ bookmarks: [merk('a', 1, { color: '#ff0000' })] }, 1), false);
});

test('wisselen voegt één bladwijzer toe en haalt alleen het merk weg', async () => {
  const doc = { bookmarks: [{ id: 'h', page: 2, title: 'Hoofdstuk', parentId: null }] };
  const o = {
    voegBladwijzerToe: async (d, b) => { d.bookmarks = [...d.bookmarks, { id: 'nieuw', parentId: null, ...b }]; },
    verwijderBladwijzersUit: async (d, ids) => { d.bookmarks = d.bookmarks.filter((b) => !ids.includes(b.id)); },
  };
  assert.equal(await wisselPaginaMerk(doc, 2, 'Pagina 2', o), true);
  assert.deepEqual(doc.bookmarks[1], { id: 'nieuw', parentId: null, title: 'Pagina 2', page: 2, color: MERK_KLEUR });
  assert.equal(await wisselPaginaMerk(doc, 2, 'Pagina 2', o), false);
  assert.deepEqual(doc.bookmarks.map((b) => b.id), ['h']);
});
