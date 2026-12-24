# Plugin API: the folder of the document

For an extension that exports a file to the job folder of the drawing. Check
`api.features.documentFolder` (and `api.features.saveDocumentAs`) first. Desktop
app only.

## Permission

The user is asked once per extension and folder. The answer also holds for the
folders below that folder and is kept until the user takes it back in the
Extensions panel. A refusal holds until the app closes, so the same question is
not repeated. The permission covers these calls; extensions remain programs the
user chooses to trust.

## Calls

```js
if (api.features?.documentFolder) {
  // Ask, for example when the user turns an option on. `reason` is shown.
  const r = await api.requestDocumentFolder({ reason: 'to read the job number' });
  // { ok: true, directory: 'C:\\Jobs\\2041\\Plans', filePath: '…\\A-101.pdf' }

  // Asks by itself when needed.
  const s = await api.saveFileNextToDocument('takeoff.csv', csvText);
  // { ok: true, path, name, replaced } or { ok: false, code, message }
}
const saved = await api.saveDocumentAs({ suggestedName: 'A-101 takeoff.pdf' });
// opens the normal Save As window: { ok: true, saved: true | false }
```

- `getDocumentInfo()` has `directory` and `filePath`. Both are `null` until the
  user allowed the folder, and for a document that has no file yet.
- `data` is a string (written as UTF-8), an `ArrayBuffer` or a typed array, up
  to 100 MB.
- `name` is a plain file name. Files go in the folder of the document itself.
- Only data formats can be saved: csv, tsv, txt, md, json, geojson, xml, yaml,
  yml, xlsx, ods, docx, odt, pdf, png, jpg, jpeg, webp, svg, dxf, ifc, ifcx,
  bcf, bcfzip and xfdf.
- A file that exists is replaced only if this extension saved it before, so a
  take-off can be exported again. Another file is never overwritten, nor one
  that is open in the app.
- `saveDocumentAs` needs no permission: the user picks the file. The suggested
  name gets `.pdf` when it has no such ending.

| Code | Meaning |
|---|---|
| `NO_DOCUMENT` | no document is open, or not the desktop app |
| `NO_DOCUMENT_FOLDER` | the document has no file on this computer yet |
| `PERMISSION_DENIED` | the user did not allow the folder |
| `INVALID_FILE_NAME`, `FILE_TYPE_NOT_ALLOWED`, `INVALID_DATA`, `FILE_TOO_LARGE` | the request |
| `FILE_EXISTS` | a file of that name exists that this extension did not save |
| `FILE_IN_USE` | the file is open in the app |
