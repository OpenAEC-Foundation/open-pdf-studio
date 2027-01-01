import test from 'node:test';
import assert from 'node:assert/strict';
import { insertView, layout, leaves, neighbour, replaceLeaf } from './paneel-boom.js';
import { dropSide } from './paneel-drop.js';

test('nested dividers resize only their own subtree and keep the full area', () => {
  const [a,b,c,d] = [1,2,3,4].map(id => ({ id }));
  const two = insertView(a, a, b, 'right');
  const three = insertView(two, b, c, 'bottom');
  assert.deepEqual(layout(three, 802, 602).panes.map(({x,y,w,h}) => [x,y,w,h]),
    [[0,0,400,602], [402,0,400,300], [402,302,400,300]]);
  const grid = insertView(three, a, d, 'top');
  const { panes, dividers } = layout(grid, 802, 602);
  assert.deepEqual(panes.map(p => p.node), [d,a,b,c]);
  assert.equal(dividers.length, 3);
  grid.first.verhouding = 0.25;
  assert.deepEqual(layout(grid, 802, 602).panes.map(p => p.h), [150,450,300,300]);
  assert.equal(neighbour(grid, b), c);
  const reduced = replaceLeaf(grid, b, null);
  assert.equal(reduced.first, grid.first);
  assert.equal(reduced.second, c);
  assert.deepEqual(leaves(reduced), [d,a,c]);
});

test('same document can appear twice and replacing one leaf keeps the other view', () => {
  const a = { id: 1, stand: { page: 4 } }, b = { id: 1, stand: { page: 9 } };
  const root = insertView(a, a, b, 'left');
  assert.equal(neighbour(root, a), b);
  assert.equal(insertView(root, a, { id: 2 }, 'center').first, b);
  assert.equal(replaceLeaf(root, b, null), a);
});

test('tab drop is relative to the selected pane, with a central replacement zone', () => {
  const rect = { left: 400, top: 300, width: 400, height: 300 };
  assert.deepEqual([[410,450],[790,450],[600,310],[600,590],[600,450],[399,450]]
    .map(([x,y]) => dropSide(rect,x,y)), ['left','right','top','bottom','center',null]);
});
