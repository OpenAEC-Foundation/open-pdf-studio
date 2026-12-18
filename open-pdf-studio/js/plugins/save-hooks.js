// Before-save hooks for extensions.
//
// An extension may need to change the document just before it is written, for
// example to touch annotations that were loaded from the file and that the
// saver would otherwise keep byte for byte. A hook runs before the saver reads
// the annotation model, so what it changes is saved in that same save.

const hooks = new Set();
/** A hook that does not finish in this long is left behind: a stuck add-on never blocks saving. */
export const BEFORE_SAVE_TIMEOUT_MS = 10000;

/** Register `fn(info)`; returns the function that removes it. */
export function addBeforeSaveHook(fn) {
  if (typeof fn !== 'function') throw new TypeError('A before-save hook must be a function');
  hooks.add(fn);
  return () => hooks.delete(fn);
}

/**
 * Run every hook, one after the other, each awaited. A hook that throws or
 * times out is logged and skipped; the save goes on.
 * @param {object} info  `{ documentId, saveAs }`
 */
export async function runBeforeSaveHooks(info = {}) {
  for (const fn of [...hooks]) {
    let timer;
    try {
      await Promise.race([
        Promise.resolve().then(() => fn({ ...info })),
        new Promise((_, no) => { timer = setTimeout(() => no(new Error('before-save hook timed out')), BEFORE_SAVE_TIMEOUT_MS); }),
      ]);
    } catch (e) {
      console.warn('[plugins] before-save hook:', e?.message || e);
    } finally { clearTimeout(timer); }
  }
}

/** For tests. */
export function hookCount() { return hooks.size; }
