// The document folder for extensions (#1407): permission, names, no overwriting.
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  checkFileName, covers, createDocumentFolderApi, createFolderPermissions, documentPath, joinFolder, suggestedPdfName,
} from './document-folder.js';

function setup({ answer = true, doc = { filePath: 'C:\\Jobs\\2041\\Plans\\A-101.pdf' }, files = {} } = {}) {
  const env = { stored: null, asked: [], files: { ...files }, answer, doc, open: [] };
  env.permissions = createFolderPermissions({
    read: () => env.stored && JSON.parse(env.stored), write: (v) => { env.stored = JSON.stringify(v); },
    ask: async (q) => { env.asked.push(q); return env.answer; },
  });
  env.api = (id = 'ext') => createDocumentFolderApi(id, {
    permissions: env.permissions, activeDocument: () => env.doc, openPaths: () => env.open,
    exists: async (p) => p in env.files,
    writeNew: async (p, b) => { if (p in env.files) throw new Error('CHOOSE_NEW_FILE'); env.files[p] = new TextDecoder().decode(b); },
    replace: async (p, b) => { env.files[p] = new TextDecoder().decode(b); },
  });
  return env;
}
const code = (c) => (e) => e.code === c;

test('asks once, covers subfolders, tells the path only after a yes, and can be taken back', async () => {
  const env = setup(), api = env.api();
  assert.deepEqual(api.info(env.doc), { directory: null, filePath: null });
  const [a, b] = await Promise.all([api.request({ reason: 'job number' }), api.request()]);
  assert.deepEqual(a, { directory: 'C:\\Jobs\\2041\\Plans', filePath: 'C:\\Jobs\\2041\\Plans\\A-101.pdf' });
  assert.deepEqual(b, a);
  assert.deepEqual(env.asked, [{ id: 'ext', folder: 'C:\\Jobs\\2041\\Plans', reason: 'job number' }]);
  env.doc = { filePath: 'c:/jobs/2041/plans/Electrical/E-1.pdf' };
  assert.equal(api.info(env.doc).directory, 'c:/jobs/2041/plans/Electrical');
  assert.equal(env.api('other').info(env.doc).directory, null, 'per extension');
  env.doc = { filePath: 'C:\\Jobs\\2041\\Plans-old\\A.pdf' };
  assert.equal(api.info(env.doc).directory, null, 'a folder with the same start is another folder');
  env.permissions.revoke('ext', 'C:\\Jobs\\2041\\Plans');
  assert.deepEqual(env.permissions.folders('ext'), []);
  assert.equal(env.stored, '{}');
});

test('a refusal is not asked again and writes nothing', async () => {
  const env = setup({ answer: false }), api = env.api();
  await assert.rejects(api.save('a.csv', 'x'), code('PERMISSION_DENIED'));
  await assert.rejects(api.save('a.csv', 'x'), code('PERMISSION_DENIED'));
  assert.equal(env.asked.length, 1);
  assert.deepEqual(env.files, {});
});

test('writes next to the document; replaces only what this extension saved', async () => {
  const other = 'C:\\Jobs\\2041\\Plans\\quote.xlsx';
  const env = setup({ files: { [other]: 'theirs' } }), api = env.api();
  const path = 'C:\\Jobs\\2041\\Plans\\takeoff.csv';
  assert.deepEqual(await api.save('takeoff.csv', 'one'), { path, name: 'takeoff.csv', replaced: false });
  assert.deepEqual(await api.save('takeoff.csv', new TextEncoder().encode('two')), { path, name: 'takeoff.csv', replaced: true });
  assert.equal(env.files[path], 'two');
  await assert.rejects(api.save('quote.xlsx', 'x'), code('FILE_EXISTS'));
  assert.equal(env.files[other], 'theirs');
  await env.api('second').request();
  await assert.rejects(env.api('second').save('takeoff.csv', 'x'), code('FILE_EXISTS'));
  env.open = [path.toUpperCase()];
  await assert.rejects(api.save('takeoff.csv', 'x'), code('FILE_IN_USE'));
});

test('a file of the user that appears while saving is not replaced', async () => {
  const env = setup();
  const api = createDocumentFolderApi('ext', {
    permissions: env.permissions, activeDocument: () => env.doc, openPaths: () => [],
    exists: async () => false, writeNew: async () => { throw new Error('CHOOSE_NEW_FILE'); }, replace: async () => assert.fail('replaced'),
  });
  await assert.rejects(api.save('a.csv', 'x'), code('FILE_EXISTS'));
});

test('only plain file names of data formats', () => {
  for (const name of ['../a.csv', 'sub/a.csv', 'sub\\a.csv', 'C:a.csv', 'a.csv:x.csv', '', '.csv', 'a.csv.', 'nul.txt', 'a\u0000.csv', null]) {
    assert.throws(() => checkFileName(name), code('INVALID_FILE_NAME'), String(name));
  }
  for (const name of ['a.exe', 'a.bat', 'a.html', 'a.js', 'a.csv.lnk', 'a']) assert.throws(() => checkFileName(name), code('FILE_TYPE_NOT_ALLOWED'), name);
  assert.equal(checkFileName('A-101 take-off (2).csv'), 'A-101 take-off (2).csv');
  assert.equal(suggestedPdfName('A-101'), 'A-101.pdf');
  assert.equal(suggestedPdfName(undefined), null);
  assert.throws(() => suggestedPdfName('..\\A'), code('INVALID_FILE_NAME'));
});

test('documents without a file of their own have no folder', async () => {
  assert.equal(documentPath({ filePath: 'C:\\Temp\\x.pdf', isUntitled: true }), null);
  assert.equal(documentPath({ filePath: 'C:\\Temp\\x.pdf', _renderTemp: true, saveTargetPath: 'D:\\a.pdf' }), 'D:\\a.pdf');
  assert.equal(documentPath({ filePath: 'content://x/1' }), null);
  const env = setup({ doc: { filePath: '/tmp/x.pdf', isUntitled: true } });
  await assert.rejects(env.api().request(), code('NO_DOCUMENT_FOLDER'));
  env.doc = null;
  await assert.rejects(env.api().save('a.csv', ''), code('NO_DOCUMENT'));
});

test('the root of a drive does not open the whole drive', () => {
  assert.equal(covers('C:\\', 'C:\\Users'), false);
  assert.equal(covers('/', '/home/u'), false);
  assert.equal(covers('/home/u', '/home/u/jobs'), true);
  assert.equal(joinFolder('C:\\', 'a.csv'), 'C:\\a.csv');
  assert.equal(joinFolder('/home/u', 'a.csv'), '/home/u/a.csv');
});
