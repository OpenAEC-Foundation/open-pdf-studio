# Plugin API: serializeToPdf can return the annotation

Check `api.features.serializeToPdfAnnotation` before relying on this.

An annotation type registered with `api.registerAnnotationType(type, handler)`
may have `serializeToPdf({ pdfDoc, page, annotation, convertX, convertY })`. It
may return a pdf-lib `PDFDict`: the annotation dictionary to save for that
markup. The app puts it on the page like an annotation of its own: it is listed
in `/Annots` and kept by incremental saves and object clean-up.

```js
async serializeToPdf({ pdfDoc, annotation: a, convertX, convertY }) {
  const ctx = pdfDoc.context;
  const rect = [convertX(a.x), convertY(a.y + a.height), convertX(a.x + a.width), convertY(a.y)];
  const form = ctx.stream('1 0 0 RG 2 w 1 1 m 99 49 l S', {
    Type: 'XObject', Subtype: 'Form', BBox: [0, 0, 100, 50],
  });
  const dict = ctx.obj({ Type: 'Annot', Subtype: 'Square', Rect: rect, F: 4, AP: { N: ctx.register(form) } });
  // With these two keys the markup opens as this extension's annotation again.
  dict.set(ctx.obj('OPS_Subtype'), PDFString.of('plugin'));
  dict.set(ctx.obj('OPS_PluginData'), PDFHexString.fromText(JSON.stringify(a)));
  return dict;
}
```

- `ctx.obj('name')` makes a PDF name. `PDFString` and `PDFHexString` come from
  the pdf-lib bundled with the extension.
- Return the dictionary itself, not a reference, and do not add it to the page.
  Return a new dictionary for every markup.
- The dictionary needs a `/Rect` of four numbers.
- The appearance is used as it is. Opacity and blend mode of the markup are not
  applied to it, so several markups can share one appearance stream; draw them
  in the appearance.
- Returning nothing keeps the old behaviour: the handler draws into the page
  itself and no annotation is added.
- A handler that throws, or returns a dictionary without `/Rect`, still gets its
  markup saved as plugin data (with a picture when it has `render`).

## Why

A type that only has `render(ctx, annotation)` is saved as a `/Square` with the
data of the markup and a PNG of the drawing. With many markups that is one
picture each: the file gets several times bigger and prints soft. A vector
appearance is small and sharp.
