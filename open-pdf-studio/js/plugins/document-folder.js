// The folder of the open document for extensions (#1407): its path, and saving
// a file next to the document. See docs/plugin-document-folder-api.md.
//
// The user is asked once per extension and folder. A yes also holds for the
// folders below it (one job folder, drawings in several subfolders), is kept in
// the app's storage and can be taken back in the Extensions panel. A no holds
// until the app closes. An extension writes new files only, or files it saved
// itself before: never the drawing or a document of someone else.
//
// No app imports besides pure helpers: the app parts come in through `deps`.

import { folderOf } from '../core/dialog-folder.js';

export const STORAGE_NAME = 'extensionFolders';
export const MAX_FILE_BYTES = 100 * 1024 * 1024;
const MAX_FILES_KEPT = 1000;

/** Data formats only: nothing that runs when it is opened. */
export const ALLOWED_EXTENSIONS = Object.freeze(['csv', 'tsv', 'txt', 'md', 'json', 'geojson', 'xml', 'yaml', 'yml',
  'xlsx', 'ods', 'docx', 'odt', 'pdf', 'png', 'jpg', 'jpeg', 'webp', 'svg', 'dxf', 'ifc', 'ifcx', 'bcf', 'bcfzip', 'xfdf']);
const RESERVED = /^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i;

export class DocumentFolderError extends Error {
  constructor(code, message) { super(message); this.code = code; }
}
const fail = (code, message) => { throw new DocumentFolderError(code, message); };

/** A path to compare: one kind of separator, no case (Windows, macOS). */
const key = (path) => String(path || '').replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase();
const isRoot = (folder) => /^([a-z]:)?$/.test(key(folder));

/** The file the user knows for this document (not a working copy), or null. */
export function documentPath(doc) {
  const path = doc?.saveTargetPath || (doc && !doc.isUntitled && !doc._renderTemp ? doc.filePath : null);
  return path && folderOf(path) !== null ? path : null;
}

export function joinFolder(folder, name) {
  const sep = folder.includes('\\') || /^[a-zA-Z]:$/.test(folder) ? '\\' : '/';
  return /[\\/]$/.test(folder) ? folder + name : folder + sep + name;
}

/** Does a permission for `granted` cover `folder`? The root of a drive covers only itself. */
export function covers(granted, folder) {
  const a = key(granted), b = key(folder);
  return a === b || (!isRoot(granted) && b.startsWith(`${a}/`));
}

/** Throws with a code when `name` is not a plain file name of an allowed kind. */
export function checkFileName(name) {
  // eslint-disable-next-line no-control-regex
  if (typeof name !== 'string' || !name.trim() || name.length > 200 || /[\\/:*?"<>|\u0000-\u001f]/.test(name)
    || name.startsWith('.') || /[. ]$/.test(name) || RESERVED.test(name)) {
    fail('INVALID_FILE_NAME', 'name must be a plain file name without a folder');
  }
  const ext = name.includes('.') ? name.split('.').pop().toLowerCase() : '';
  if (!ALLOWED_EXTENSIONS.includes(ext)) fail('FILE_TYPE_NOT_ALLOWED', `files of type "${ext}" cannot be saved`);
  return name;
}

export function toBytes(data) {
  let bytes;
  if (typeof data === 'string') bytes = new TextEncoder().encode(data);
  else if (data instanceof ArrayBuffer) bytes = new Uint8Array(data);
  else if (ArrayBuffer.isView(data)) bytes = new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
  else fail('INVALID_DATA', 'data must be a string, ArrayBuffer or typed array');
  if (bytes.length > MAX_FILE_BYTES) fail('FILE_TOO_LARGE', `at most ${MAX_FILE_BYTES} bytes`);
  return bytes;
}

/**
 * The permissions of all extensions.
 * @param {{ read(): object|null, write(value: object): void, ask(request): Promise<boolean> }} deps
 */
export function createFolderPermissions({ read, write, ask }) {
  const refused = new Set();
  const pending = new Map();
  const all = () => {
    const v = read();
    return v && typeof v === 'object' && !Array.isArray(v) ? v : {};
  };
  const entries = (id) => (Array.isArray(all()[id]) ? all()[id] : [])
    .filter((e) => e && typeof e.folder === 'string' && e.folder)
    .map((e) => ({ folder: e.folder, files: Array.isArray(e.files) ? e.files.filter((f) => typeof f === 'string') : [] }));
  const store = (id, list) => {
    const next = { ...all() };
    if (list.length) next[id] = list; else delete next[id];
    write(next);
  };
  const find = (id, folder) => entries(id).find((e) => covers(e.folder, folder)) || null;
  return {
    has: (id, folder) => !!find(id, folder),
    folders: (id) => entries(id).map((e) => e.folder),
    /** Resolves to true when the user allows it, asking at most once. */
    async request(id, folder, reason = '') {
      if (find(id, folder)) return true;
      const k = `${id}|${key(folder)}`;
      if (refused.has(k)) return false;
      if (!pending.has(k)) {
        pending.set(k, Promise.resolve(ask({ id, folder, reason })).then((yes) => {
          if (yes !== true) { refused.add(k); return false; }
          // A wider folder takes in the narrower ones, with their files.
          const inside = entries(id).filter((e) => covers(folder, e.folder));
          store(id, [...entries(id).filter((e) => !covers(folder, e.folder)), { folder, files: inside.flatMap((e) => e.files) }]);
          return true;
        }).finally(() => pending.delete(k)));
      }
      return pending.get(k);
    },
    revoke(id, folder = null) {
      store(id, folder === null ? [] : entries(id).filter((e) => key(e.folder) !== key(folder)));
    },
    savedBefore: (id, path) => entries(id).some((e) => e.files.includes(key(path))),
    remember(id, path) {
      const list = entries(id), e = list.find((x) => covers(x.folder, folderOf(path)));
      if (!e || e.files.includes(key(path))) return;
      e.files = [...e.files, key(path)].slice(-MAX_FILES_KEPT);
      store(id, list);
    },
  };
}

/**
 * The calls of one extension.
 * @param {string} id  the extension
 * @param {object} deps  permissions, activeDocument(), openPaths() (files open
 *   in the app), exists(path), writeNew(path, bytes), replace(path, bytes)
 */
export function createDocumentFolderApi(id, deps) {
  const here = () => {
    const doc = deps.activeDocument();
    if (!doc) fail('NO_DOCUMENT', 'no document is open');
    const path = documentPath(doc);
    if (!path) fail('NO_DOCUMENT_FOLDER', 'the document has no file on this computer yet');
    return { path, folder: folderOf(path) };
  };
  const allowed = async (folder, reason) => {
    if (!(await deps.permissions.request(id, folder, reason))) fail('PERMISSION_DENIED', 'the user did not allow access to the folder');
  };
  return {
    /** For getDocumentInfo: the paths, or null until the user allowed it. */
    info(doc) {
      const path = documentPath(doc);
      const folder = path ? folderOf(path) : null;
      return folder && deps.permissions.has(id, folder) ? { directory: folder, filePath: path } : { directory: null, filePath: null };
    },
    async request({ reason = '' } = {}) {
      const { path, folder } = here();
      await allowed(folder, String(reason || '').slice(0, 300));
      return { directory: folder, filePath: path };
    },
    async save(name, data) {
      checkFileName(name);
      const bytes = toBytes(data);
      const { folder } = here();
      await allowed(folder, '');
      const path = joinFolder(folder, name);
      if (deps.openPaths().some((p) => key(p) === key(path))) fail('FILE_IN_USE', 'the file is open in the app');
      if (await deps.exists(path)) {
        if (!deps.permissions.savedBefore(id, path)) fail('FILE_EXISTS', 'the file exists and was not saved by this extension');
        await deps.replace(path, bytes);
        return { path, name, replaced: true };
      }
      try { await deps.writeNew(path, bytes); } catch (e) {
        if (/CHOOSE_NEW_FILE/.test(String(e?.message))) fail('FILE_EXISTS', 'the file exists');
        throw e;
      }
      deps.permissions.remember(id, path);
      return { path, name, replaced: false };
    },
  };
}

/** A name for Save As: a plain .pdf file name, or a code when it is not one. */
export function suggestedPdfName(value) {
  if (value === undefined || value === null || value === '') return null;
  const name = String(value);
  return checkFileName(/\.pdf$/i.test(name) ? name : `${name}.pdf`);
}
