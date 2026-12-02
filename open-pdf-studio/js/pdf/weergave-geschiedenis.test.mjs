// Previous and next view (#1326): the list of settled views of a document.
import test from 'node:test';
import assert from 'node:assert/strict';
import { maakGeschiedenis, neemOp, wijktAf, terug, vooruit, kanTerug, kanVooruit, MAX_WEERGAVEN } from './weergave-geschiedenis.js';

const w = (pagina, zoom = 1, x = 0, y = 0) => ({ pagina, zoom, x, y, schermB: 900, schermH: 600 });

test('only a clearly different view is a new one', () => {
  assert.equal(wijktAf(w(1), w(2)), true, 'another page');
  assert.equal(wijktAf(w(1, 1), w(1, 1.5)), true, 'another zoom');
  assert.equal(wijktAf(w(1, 1), w(1, 1.02)), false, 'a slight zoom');
  assert.equal(wijktAf(w(1, 1, 0, 0), w(1, 1, 0, 250)), true, 'more than a third of the screen');
  assert.equal(wijktAf(w(1, 1, 0, 0), w(1, 1, 40, 80)), false, 'a small correction');
});

test('back and forward through the views, as in a web browser', () => {
  const g = maakGeschiedenis();
  assert.equal(kanTerug(g), false);
  neemOp(g, w(1));
  neemOp(g, w(5, 2));        // the detail
  neemOp(g, w(5, 2, 10, 20)); // a small correction: the same view
  assert.equal(g.weergaven.length, 2);
  assert.deepEqual(g.weergaven[1], w(5, 2, 10, 20), 'the latest position of the view is kept');
  assert.equal(kanTerug(g), true);
  assert.deepEqual(terug(g), w(1), 'back to the plan');
  assert.equal(kanVooruit(g), true);
  assert.deepEqual(vooruit(g), w(5, 2, 10, 20), 'forward to the detail');
  assert.equal(vooruit(g), null, 'nothing further');
  terug(g);
  neemOp(g, w(9));
  assert.equal(kanVooruit(g), false, 'a new view after going back drops the views ahead');
  assert.deepEqual(g.weergaven.map((v) => v.pagina), [1, 9]);
});

test('the list keeps at most the last views', () => {
  const g = maakGeschiedenis();
  for (let i = 1; i <= MAX_WEERGAVEN + 10; i++) neemOp(g, w(i));
  assert.equal(g.weergaven.length, MAX_WEERGAVEN);
  assert.equal(g.weergaven[0].pagina, 11);
  assert.equal(g.index, MAX_WEERGAVEN - 1);
});
