// The items of the Tool Sets as commands (#1592): id `toolset:<item id>`, in
// a category per tool set. The item id stays the same when the item is
// renamed or moved to another set, and it travels with a profile, so a
// shortcut stays with its item.
//
// Pure: solid/stores/toolSetsStore.js passes the catalog.

const T = 'toolset:';

export const toolSetOpdrachtId = (itemId) => `${T}${itemId}`;
export const isToolSetOpdracht = (id) => typeof id === 'string' && id.startsWith(T);
export const itemVanOpdracht = (id) => String(id).slice(T.length);

/** The commands of a catalog, in the order of the panel. */
export function toolSetOpdrachten(catalog) {
  return (catalog?.sets || []).flatMap((set) => set.items.map((item) => ({
    id: toolSetOpdrachtId(item.id), category: `toolSets:${set.name}`, label: item.name,
  }))).map((c, i) => ({ ...c, order: 7000 + i }));
}

/** Do any of the user's shortcuts belong to a tool set item? */
export const heeftToolSetSneltoets = (overrides) => Object.keys(overrides || {}).some(isToolSetOpdracht);

/**
 * The overrides without those of items that were in `voor` and are not in
 * `na` (a deleted item gives its key free); the same object when nothing
 * changes.
 */
export function zonderVerwijderdeItems(overrides, voor, na) {
  const ids = (c) => new Set(toolSetOpdrachten(c).map((o) => o.id));
  const blijft = ids(na);
  const weg = [...ids(voor)].filter((id) => !blijft.has(id) && overrides && id in overrides);
  if (!weg.length) return overrides;
  const uit = { ...overrides };
  for (const id of weg) delete uit[id];
  return uit;
}
