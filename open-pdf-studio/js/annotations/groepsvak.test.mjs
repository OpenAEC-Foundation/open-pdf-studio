// Het gezamenlijke kader om een selectie (#1384) of verzameling (#1632).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { register } from 'node:module';
import { figuren } from './figuren.testhulp.mjs';

register('../core/app-test-hooks.mjs', import.meta.url);
const { installeerBrowserStubs } = await import('../core/app-test-hooks.mjs');
installeerBrowserStubs();
const { groepsvak, groepGrepen, groepGreepBij, groepBeweging, isVerzameling, isGroepGreep } = await import('./groepsvak.js');

const a = { id: 'a', type: 'box', page: 1, x: 100, y: 100, width: 100, height: 50 };
const b = { id: 'b', type: 'box', page: 1, x: 300, y: 200, width: 100, height: 100 };
const vak = groepsvak([a, b]);

test('het kader omvat alle leden', () => {
  assert.deepEqual(vak, { page: 1, x: 100, y: 100, width: 300, height: 200 });
  const alles = groepsvak(Object.values(figuren()));
  assert.ok(alles.x <= 120 && alles.x + alles.width >= 490 && alles.y <= 150 && alles.y + alles.height >= 670);
  const boog = groepsvak([a, { type: 'arc', page: 1, centerX: 500, centerY: 100, radius: 20 }]);
  assert.equal(boog.x + boog.width, 520);
});

test('geen kader bij een enkele annotatie, meer pagina\'s of alleen vaste leden', () => {
  assert.equal(groepsvak([a]), null);
  assert.equal(groepsvak([a, { ...b, page: 2 }]), null);
  assert.equal(groepsvak([{ ...a, locked: true }, { ...b, locked: true }]), null);
  assert.equal(groepsvak([{ ...a, type: 'textHighlight' }, { ...b, type: 'caret' }]), null);
  // Een vergrendeld lid blijft staan en telt niet mee.
  assert.deepEqual(groepsvak([a, { ...b, locked: true }]), { page: 1, x: 100, y: 100, width: 100, height: 50 });
});

test('vier hoekgrepen en een draaigreep, op vaste schermafstand', () => {
  for (const schaal of [0.5, 1, 4]) {
    const grepen = groepGrepen(vak, schaal);
    assert.equal(grepen.length, 5);
    for (const g of grepen) {
      assert.equal(groepGreepBij(vak, g.x + 3 / schaal, g.y, schaal), g.type);
      assert.ok(isGroepGreep(g.type));
    }
  }
  assert.equal(groepGreepBij(vak, 250, 200, 1), null);
});

test('een hoek schaalt met een factor vanuit de overliggende hoek of het midden', () => {
  const t = groepBeweging(vak, 'groep_br', { x: 408, y: 308 }, { x: 558, y: 408 });
  assert.deepEqual(t, { cx: 100, cy: 100, factor: 1.5, hoek: 0 });
  // Naast de diagonaal: toch een factor voor beide richtingen.
  assert.ok(groepBeweging(vak, 'groep_br', { x: 0, y: 0 }, { x: 130, y: 0 }).factor > 1);
  const m = groepBeweging(vak, 'groep_tl', { x: 100, y: 100 }, { x: 25, y: 50 }, { vanuitMidden: true });
  assert.deepEqual([m.cx, m.cy, m.factor], [250, 200, 1.5]);
  assert.ok(groepBeweging(vak, 'groep_br', { x: 0, y: 0 }, { x: -9000, y: -9000 }).factor > 0, 'klapt niet om');
});

test('de draaigreep draait om het midden, met magneet en stappen', () => {
  const op = (graden) => ({ x: 250 + 200 * Math.sin(graden * Math.PI / 180), y: 200 - 200 * Math.cos(graden * Math.PI / 180) });
  const draai = (graden, opties) => groepBeweging(vak, 'groep_rotate', op(0), op(graden), opties);
  assert.deepEqual(draai(30), { cx: 250, cy: 200, factor: 1, hoek: 30 });
  assert.equal(draai(88).hoek, 90, 'magneet');
  assert.equal(draai(-60).hoek, -60);
  assert.equal(draai(170).hoek, 170);
  assert.equal(draai(50, { stap: 15 }).hoek, 45);
});

test('een verzameling: alle leden met hetzelfde groupId', () => {
  const g = (x) => ({ ...x, groupId: 'g' });
  assert.equal(isVerzameling([g(a), g(b)]), true);
  assert.equal(isVerzameling([g(a), b]), false);
  assert.equal(isVerzameling([g(a)]), false);
  assert.equal(isVerzameling([a, b]), false);
  // Een tekstvervanging deelt ook een groupId, maar draait niet.
  assert.equal(isVerzameling([{ ...g(a), type: 'caret' }, { ...g(b), type: 'textStrikethrough' }]), false);
});

test('beide weergaven tekenen het kader en dan geen grepen per lid', () => {
  const bron = readFileSync(new URL('./rendering.js', import.meta.url), 'utf8');
  assert.equal(bron.match(/drawSelectionHandles\([^)]*\{ grepen: !groep \}\)/g)?.length, 2);
  assert.equal(bron.match(/groep\?\.page === (curPage|pageNum)\) tekenGroepsvak\(/g)?.length, 2);
});
