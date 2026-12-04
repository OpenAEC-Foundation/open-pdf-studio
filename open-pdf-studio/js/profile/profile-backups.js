// Backups of the user profile (#1358): before a profile is imported the
// current state is written to the app data as a profile of its own, so the
// import can be undone ("Restore previous profile"). The last MAX_BACKUPS
// are kept.
//
// A backup is a profile file like any other (profile-model.js); the list of
// backups is a small index next to them. The backups live in fixed slots, so
// nothing is left behind when the index is lost: a new backup takes a free
// slot, or the slot of the oldest one.
//
// Pure: the storage is passed in. The app uses a catalog file per slot on
// the desktop and the browser storage on the web (profile-app.js).
//
// storage: {
//   read(id): Promise<string|null>,
//   write(id, text): Promise<void>,      (throws when it cannot be written)
//   remove(id): Promise<void>,
// }

export const MAX_BACKUPS = 5;
export const BACKUP_INDEX_ID = 'opds-profile-backups';
export const backupSlotId = (slot) => `opds-profile-backup-${slot}`;

const text = (v, max) => (typeof v === 'string' ? v.slice(0, max) : '');

/** The stored index as a list of entries, newest first; damaged entries are dropped. */
export function readBackupIndex(raw, max = MAX_BACKUPS) {
  let data = null;
  try {
    data = raw ? JSON.parse(String(raw).replace(/^﻿/, '')) : null;
  } catch {
    data = null;
  }
  const list = Array.isArray(data?.backups) ? data.backups : [];
  const out = [];
  for (const b of list) {
    if (!b || typeof b !== 'object' || !Number.isInteger(b.slot) || b.slot < 1 || b.slot > max) continue;
    if (out.some((o) => o.slot === b.slot)) continue;
    const createdAt = text(b.createdAt, 40);
    if (!createdAt || Number.isNaN(Date.parse(createdAt))) continue;
    out.push({
      slot: b.slot,
      id: backupSlotId(b.slot),
      createdAt,
      appVersion: text(b.appVersion, 60),
      reason: b.reason === 'restore' ? 'restore' : 'import',
    });
  }
  out.sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
  return out.slice(0, max);
}

const indexText = (list) => JSON.stringify({
  version: 1,
  backups: list.map(({ slot, createdAt, appVersion, reason }) => ({ slot, createdAt, appVersion, reason })),
});

export function createProfileBackups(storage, { max = MAX_BACKUPS } = {}) {
  async function list() {
    let raw = null;
    try {
      raw = await storage.read(BACKUP_INDEX_ID);
    } catch {
      raw = null;
    }
    return readBackupIndex(raw, max);
  }

  /**
   * Keep `profileText` as the newest backup. The file is written before the
   * index names it: a failed write leaves the list as it was, minus at most
   * the oldest backup whose slot was reused. Throws when it cannot be kept.
   */
  async function add(profileText, { createdAt = new Date().toISOString(), appVersion = '', reason = 'import' } = {}) {
    const current = await list();
    const used = new Set(current.map((b) => b.slot));
    let slot = 0;
    for (let s = 1; s <= max; s++) if (!used.has(s)) { slot = s; break; }
    let rest = current;
    if (!slot) {
      const oldest = current[current.length - 1];
      slot = oldest.slot;
      rest = current.slice(0, -1);
    }
    const entry = {
      slot, id: backupSlotId(slot), createdAt, appVersion: text(appVersion, 60),
      reason: reason === 'restore' ? 'restore' : 'import',
    };
    await storage.write(entry.id, String(profileText));
    await storage.write(BACKUP_INDEX_ID, indexText([entry, ...rest].slice(0, max)));
    return entry;
  }

  /** The profile text of a backup, or null when it is gone. */
  async function read(id) {
    const entry = (await list()).find((b) => b.id === id);
    if (!entry) return null;
    try {
      const raw = await storage.read(entry.id);
      return typeof raw === 'string' && raw.trim() ? raw : null;
    } catch {
      return null;
    }
  }

  /** Drop the oldest backup (to make room). Returns false when there is none. */
  async function dropOldest() {
    const current = await list();
    if (current.length === 0) return false;
    const oldest = current[current.length - 1];
    await storage.write(BACKUP_INDEX_ID, indexText(current.slice(0, -1)));
    try { await storage.remove(oldest.id); } catch { /* the index no longer names it */ }
    return true;
  }

  return { list, add, read, dropOldest };
}
