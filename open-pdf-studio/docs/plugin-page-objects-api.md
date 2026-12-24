# Plugin API: vector page objects

Check `api.features.pageObjects` before calling the methods below.

These methods give an extension object-level access to the vector content of
a page: every painted path and every text run, each with an id. An extension
can remove chosen objects (or single subpaths of a path) or move them. Only
those operators change; every other operation in the content stays exactly as
it was.

All page numbers are 1-based. Coordinates are annotation-space units: points,
with the origin at the displayed top-left and the page rotation applied, the
same space as `getPageInfo` and `readPageContent`.

## Reading the objects of a page

```js
const { revision, objects } = await api.readPageObjects(3);
```

Each object is one of these:

```js
// A painted path (stroked and/or filled)
{ id: 'p:42', kind: 'path', paint: 'S', stroke: true, fill: false, clip: false,
  layer: 'Walls', lineWidth: 0.8, bbox: [x0, y0, x1, y1],
  subpaths: [{ index: 0, closed: false, segments: [[x1, y1, x2, y2], ...] }, ...] }

// A text run (one Tj, TJ, ' or " operation)
{ id: 't:57', kind: 'text', show: 'Tj', text: 'NOTE', knownWidths: true,
  layer: null, quad: [[x, y] × 4], bbox: [x0, y0, x1, y1] }
```

- Curves are given as short straight segments (flattened to 0.1 pt).
- `id` is valid for this `revision` of the document only. Any change (an
  edit, undo, redo) can change the ids.
- Content inside a Form XObject has the form's placement in front, per
  nesting level: `x12/p:3` is path 3 inside the form drawn by operation 12.
- `layer` is the name of the PDF layer (optional content group) the object is
  drawn in, or `null`.
- `clip: true` marks a path that is also a clipping path. A clip-only path
  (`W n`) paints nothing and is not listed.
- `readPageObjects(page, { forms: false })` leaves out the content of forms.
- `text` is the decoded text where the font allows it (simple fonts). It is
  empty for CID fonts.

## Deleting objects

```js
const r = await api.removePageObjects(3, [
  { id: 'p:42', subpaths: [0] },   // only the first subpath of the path
  { id: 't:57' },                  // a whole text run
  { id: 'x12/t:4' },               // a text run inside a form
], { revision });
// { paths, subpaths, texts, forms, revision }
```

- Without `subpaths` the whole object goes. An empty `subpaths` list is refused
  (`PAGE_OBJECTS_BAD_ID`). With `subpaths` only those go
  and the rest of the path is drawn as before.
- Deleting a text run keeps the position of the text after it on the same
  line: its advance becomes a position adjustment. When the font's widths
  are unknown and something later on the line depends on that advance, the
  deletion is refused (`PAGE_OBJECTS_FONT_UNKNOWN`) rather than moving the
  rest of the line.
- Deleting a clipping path keeps its clip and only stops it painting. Part
  of a clipping path cannot be deleted (`PAGE_OBJECTS_UNSUPPORTED`).
- An object inside a form is deleted from that one placement: the form is
  copied for it. Other placements and other pages that use the form keep it.
- `revision` (from `readPageObjects`) is checked first. If the document
  changed since, nothing is deleted (`PAGE_OBJECTS_STALE`).
- An id (or subpath index) that is not on the page any more is refused
  (`PAGE_OBJECTS_NOT_FOUND`), and so is the whole call: nothing is deleted.
- The deletion is one undo step. The document is refused when it is
  read-only (PDF/A) or protected.

## Moving objects

```js
const r = await api.movePageObjects(3, [
  { id: 't:57', dx: 40, dy: 0 },    // 40 pt to the right
  { id: 'p:42', dx: 0, dy: -12 },   // 12 pt up
], { revision });
// { moved, forms, revision }
```

- `dx` and `dy` are in annotation space (points, y down as shown).
- Whole objects only. A path gets a translation around its construction and
  paint; a text run is shown in a text object of its own, moved, and the text
  matrices are put back afterwards, so the rest of the line stays where it was.
  With unknown font widths that is not possible (`PAGE_OBJECTS_FONT_UNKNOWN`).
- Clipping paths and clipping text (render modes 4 to 7) are refused
  (`PAGE_OBJECTS_UNSUPPORTED`).
- An object is moved or removed in one call, not both. Revision, ids,
  undo and read-only documents work as for `removePageObjects`.
- Ids change after a move (operators are added): read the objects again.

## Example: delete what a selection covers

```js
const { revision, objects } = await api.readPageObjects(page);
const pick = [];
for (const o of objects) {
  if (o.kind === 'text' && isSelected(o.quad)) pick.push({ id: o.id });
  if (o.kind === 'path') {
    const subs = o.subpaths.filter((sp) => mostlyInside(sp.segments)).map((sp) => sp.index);
    if (subs.length) pick.push({ id: o.id, subpaths: subs });
  }
}
if (pick.length) await api.removePageObjects(page, pick, { revision });
```
