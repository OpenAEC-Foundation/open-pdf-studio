# Plugin API: before-save hook

Check `api.features.beforeSaveHook` before calling this.

```js
const remove = api.onBeforeSave(async ({ documentId, saveAs }) => {
  // change annotations through the API here
});
```

The listener runs every time the app is about to save a document (Save, Save
As, auto-save), before the saver reads the annotation model. Anything the
listener changes through `applyAnnotationBatch` is therefore written in that
same save. Listeners run one after the other and are awaited.

- `documentId` is the id `getDocumentInfo()` gives for that document. A save
  can be for a document that is not the active one; compare the id before
  using the active-document calls.
- A listener that throws, or does not finish in 10 seconds, is logged and
  skipped. The save goes on.
- Returns a function that removes the listener. Listeners are removed when the
  extension is deactivated.
- Changes made by a listener show as normal undo steps and mark the document
  modified, like any other edit.

## Why

The saver writes an annotation nobody changed exactly as the file had it. An
extension that changes how its annotations are written (the appearance, the
note text, the bounds) cannot get older annotations rewritten without changing
them, and there is no moment to do that in. This is that moment.
