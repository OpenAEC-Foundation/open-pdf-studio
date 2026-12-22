// Items travelling between documents: with pages, markups and tool set items.
// Merged on code; an item the target already has under that code wins.
//
// Pure: no DOM, no app state.

import { newId, itemByCode, itemById, emptyList, isNewerList, copyOf } from './model.js';

/** The list with only these items, their components and all columns. */
export function subsetFor(list, itemIds) {
  if (!list) return null;
  const wanted = new Set();
  const stack = [...itemIds];
  while (stack.length) {
    const id = stack.pop();
    const item = itemById(list, id);
    if (!item || wanted.has(id)) continue;
    wanted.add(id);
    for (const c of item.components) stack.push(c.itemId);
  }
  if (!wanted.size) return null;
  return {
    version: list.version, currency: list.currency,
    columns: copyOf(list.columns),
    items: copyOf(list.items.filter((i) => wanted.has(i.id))),
  };
}

const content = ({ id: _id, components: _c, ...rest }) => JSON.stringify(rest);

/**
 * Put the items of `source` into `target`.
 * @returns {{list: object, idMap: Map<string,string>, added: object[]}} idMap:
 *   source id to the id in the merged list
 */
export function mergeItems(target, source) {
  const list = target || emptyList(source?.currency);
  const idMap = new Map();
  if (!source?.items?.length || isNewerList(list) || isNewerList(source)) {
    return { list: target, idMap, added: [] };
  }
  const columns = [...list.columns];
  for (const c of source.columns || []) {
    if (!columns.some((x) => x.key === c.key)) columns.push(copyOf(c));
  }
  const items = [...list.items];
  const added = [];
  for (const src of source.items) {
    const sameCode = itemByCode({ items }, src.code);
    if (sameCode) { idMap.set(src.id, sameCode.id); continue; }
    const sameId = items.find((i) => i.id === src.id);
    if (sameId && !src.code && content(sameId) === content(src)) { idMap.set(src.id, sameId.id); continue; }
    const copy = copyOf(src);
    if (sameId) copy.id = newId();
    idMap.set(src.id, copy.id);
    items.push(copy);
    added.push(copy);
  }
  for (const item of added) {
    item.components = item.components
      .map((c) => ({ ...c, itemId: idMap.get(c.itemId) || c.itemId }))
      .filter((c) => items.some((i) => i.id === c.itemId));
  }
  return { list: { ...list, columns, items }, idMap, added };
}
