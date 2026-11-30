// A release without notes says so instead of showing an empty window.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { notesVoorTaal } from './release-notes-keuze.js';

test('the notes follow the language, with the other language as fallback', () => {
  assert.equal(notesVoorTaal({ nl: 'Nieuw', en: 'New' }, 'nl'), 'Nieuw');
  assert.equal(notesVoorTaal({ nl: 'Nieuw', en: 'New' }, 'en'), 'New');
  assert.equal(notesVoorTaal({ en: 'New' }, 'nl'), 'New');
  assert.equal(notesVoorTaal({ nl: 'Nieuw' }, 'en'), 'Nieuw');
});

test('a release without text, or with only white space, has no notes', () => {
  assert.equal(notesVoorTaal({}, 'en'), '');
  assert.equal(notesVoorTaal(null, 'nl'), '');
  assert.equal(notesVoorTaal({ en: '  \n\t ' }, 'en'), '');
  assert.equal(notesVoorTaal({ en: '', nl: '   ' }, 'nl'), '');
});

test('the window shows a line for a release without notes', () => {
  const bron = readFileSync(new URL('../solid/components/dialogs/WhatsNewDialog.jsx', import.meta.url), 'utf8');
  assert.match(bron, /notesVoorTaal\(rel\.sections, lang\(\)\)/);
  assert.match(bron, /whatsNew\.noNotes/);
  const en = JSON.parse(readFileSync(new URL('../i18n/locales/en/appMenu.json', import.meta.url), 'utf8'));
  assert.ok(en.whatsNew.noNotes);
});
