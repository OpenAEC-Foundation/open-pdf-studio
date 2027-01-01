// A leaf represents a view, not a document. Two leaves can share an id.
// Keep survivor objects (including their view snapshots) intact on edits.
import { klemVerhouding } from './split-staat.js';

export function leaves(node) {
  if (!node) return [];
  return node.first ? [...leaves(node.first), ...leaves(node.second)] : [node];
}

export function replaceLeaf(node, target, replacement) {
  if (node === target) return replacement;
  if (!node.first) return node;
  const first = replaceLeaf(node.first, target, replacement);
  const second = replaceLeaf(node.second, target, replacement);
  if (!first || !second) return first || second;
  if (first === node.first && second === node.second) return node;
  return { ...node, first, second };
}

export function insertView(root, target, view, side) {
  if (side === 'center') return replaceLeaf(root, target, view);
  const before = side === 'top' || side === 'left';
  return replaceLeaf(root, target, {
    richting: side === 'top' || side === 'bottom' ? 'horizontal' : 'vertical',
    verhouding: 0.5,
    first: before ? view : target,
    second: before ? target : view,
  });
}

export function neighbour(root, target) {
  if (!root.first) return null;
  if (root.first === target) return leaves(root.second)[0];
  if (root.second === target) return leaves(root.first).at(-1);
  return neighbour(root.first, target) || neighbour(root.second, target);
}

// Resolve each ratio within its parent rectangle. Rounding just the first
// child and giving the remainder to the second avoids seams at fractional DPI.
export function layout(root, width, height) {
  const panes = [], dividers = [];
  function visit(node, x, y, w, h) {
    if (!node.first) {
      panes.push({ node, x, y, w, h });
      return;
    }
    const row = node.richting === 'horizontal';
    const available = Math.max(0, (row ? h : w) - 2);
    const size = Math.round(available * klemVerhouding(node.verhouding));
    dividers.push({ node, x: row ? x : x + size, y: row ? y + size : y,
      w: row ? w : 2, h: row ? 2 : h, start: row ? y : x, available });
    visit(node.first, x, y, row ? w : size, row ? size : h);
    visit(node.second, row ? x : x + size + 2, row ? y + size + 2 : y,
      row ? w : available - size, row ? available - size : h);
  }
  visit(root, 0, 0, width, height);
  return { panes, dividers };
}
