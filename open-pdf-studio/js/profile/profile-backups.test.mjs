// Backups of the user profile (#1358): the last five are kept in fixed
// slots, the newest first, and a failed write never loses the list.

import assert from 'node:assert/strict';
import test from 'node:test';
import {
  createProfileBackups, readBackupIndex, backupSlotId, BACKUP_INDEX_ID, MAX_BACKUPS,
} from './profile-backups.js';

function memoryStorage() {
  const files = new Map();
  let failOn = null;
  return {
    files,
    failWrites(match) { failOn = match; },
    read: async (id) => (files.has(id) ? files.get(id) : null),
    write: async (id, text) => {
      if (failOn && failOn(id)) throw new Error('disk full');
      files.set(id, text);
    },
    remove: async (id) => { files.delete(id); },
  };
}

const at = (n) => new Date(Date.UTC(2026, 11, 4, 10, n)).toISOString();

test('a backup is kept and can be read back', async () => {
  const storage = memoryStorage();
  const backups = createProfileBackups(storage);
  assert.deepEqual(await backups.list(), []);
  const entry = await backups.add('{"profile":1}', { createdAt: at(0), appVersion: '2026.49.2' });
  assert.equal(entry.id, backupSlotId(1));
  assert.deepEqual(await backups.list(), [{ slot: 1, id: backupSlotId(1), createdAt: at(0), appVersion: '2026.49.2', reason: 'import' }]);
  assert.equal(await backups.read(entry.id), '{"profile":1}');
  assert.equal(await backups.read('opds-profile-backup-9'), null);
  assert.equal(await backups.read('../preferences.json'), null, 'only a listed backup is read');
});

test('the last five are kept, newest first; the oldest slot is reused', async () => {
  const storage = memoryStorage();
  const backups = createProfileBackups(storage);
  for (let i = 0; i < 7; i++) {
    await backups.add(`profile ${i}`, { createdAt: at(i), reason: i === 6 ? 'restore' : 'import' });
  }
  const list = await backups.list();
  assert.equal(list.length, MAX_BACKUPS);
  assert.deepEqual(list.map((b) => b.createdAt), [at(6), at(5), at(4), at(3), at(2)]);
  assert.equal(list[0].reason, 'restore');
  const texts = [];
  for (const b of list) texts.push(await backups.read(b.id));
  assert.deepEqual(texts, ['profile 6', 'profile 5', 'profile 4', 'profile 3', 'profile 2']);
  // five slots and the index: nothing is left behind
  assert.equal(storage.files.size, MAX_BACKUPS + 1);
  assert.deepEqual([...storage.files.keys()].sort(), [BACKUP_INDEX_ID, ...[1, 2, 3, 4, 5].map(backupSlotId)].sort());
});

test('a backup that cannot be written leaves the list as it was', async () => {
  const storage = memoryStorage();
  const backups = createProfileBackups(storage);
  await backups.add('first', { createdAt: at(0) });
  storage.failWrites((id) => id !== BACKUP_INDEX_ID);
  await assert.rejects(backups.add('second', { createdAt: at(1) }), /disk full/);
  storage.failWrites(null);
  assert.deepEqual((await backups.list()).map((b) => b.createdAt), [at(0)]);
  assert.equal(await backups.read(backupSlotId(1)), 'first');
});

test('dropping the oldest makes room (a full browser storage)', async () => {
  const storage = memoryStorage();
  const backups = createProfileBackups(storage);
  assert.equal(await backups.dropOldest(), false);
  await backups.add('a', { createdAt: at(0) });
  await backups.add('b', { createdAt: at(1) });
  assert.equal(await backups.dropOldest(), true);
  assert.deepEqual((await backups.list()).map((b) => b.createdAt), [at(1)]);
  assert.ok(!storage.files.has(backupSlotId(1)));
  assert.equal(await backups.read(backupSlotId(2)), 'b');
});

test('a damaged index is read as far as it is usable', async () => {
  assert.deepEqual(readBackupIndex(null), []);
  assert.deepEqual(readBackupIndex('{not json'), []);
  assert.deepEqual(readBackupIndex('{"backups":"x"}'), []);
  const list = readBackupIndex(JSON.stringify({ backups: [
    { slot: 2, createdAt: at(2), appVersion: 5, reason: 'other' },
    { slot: 2, createdAt: at(3) },
    { slot: 9, createdAt: at(4) },
    { slot: 1, createdAt: 'yesterday' },
    { slot: 3, createdAt: at(5) },
    null, 'x',
  ] }));
  assert.deepEqual(list, [
    { slot: 3, id: backupSlotId(3), createdAt: at(5), appVersion: '', reason: 'import' },
    { slot: 2, id: backupSlotId(2), createdAt: at(2), appVersion: '', reason: 'import' },
  ]);
  // an index that is gone: the next backup starts over in the first slot
  const storage = memoryStorage();
  storage.files.set(BACKUP_INDEX_ID, 'damaged');
  storage.files.set(backupSlotId(1), 'orphan');
  const backups = createProfileBackups(storage);
  await backups.add('new', { createdAt: at(9) });
  assert.equal(await backups.read(backupSlotId(1)), 'new');
});
