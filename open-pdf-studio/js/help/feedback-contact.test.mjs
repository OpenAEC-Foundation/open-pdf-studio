// The feedback form remembers name and e-mail, also when another window saves
// the preferences afterwards (#1339).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// The app's local storage in memory.
const opslag = new Map();
globalThis.localStorage = {
  getItem: (k) => (opslag.has(k) ? opslag.get(k) : null),
  setItem: (k, v) => opslag.set(k, String(v)),
  removeItem: (k) => opslag.delete(k),
  key: (i) => [...opslag.keys()][i] ?? null,
  get length() { return opslag.size; },
};

const { leesFeedbackContact, bewaarFeedbackContact } = await import('./feedback-contact.js');

test('the contact survives a window that saves its older, empty preferences', () => {
  const venster1 = { feedbackEmail: '', feedbackFullName: '' };
  const venster2 = { feedbackEmail: '', feedbackFullName: '' };
  bewaarFeedbackContact(venster1, { email: ' sam@example.org ', fullName: 'Sam de Vries' });
  assert.equal(venster1.feedbackEmail, 'sam@example.org');
  // Window 2 still has the empty values and saves them; the preferences file is overwritten.
  const opgeslagenVoorkeuren = { ...venster2 };
  assert.deepEqual(leesFeedbackContact(opgeslagenVoorkeuren), { email: 'sam@example.org', fullName: 'Sam de Vries' });
});

test('an address an earlier version kept in the preferences is still found', () => {
  opslag.clear();
  assert.deepEqual(leesFeedbackContact({ feedbackEmail: 'oud@example.org', feedbackFullName: 'Oud' }),
    { email: 'oud@example.org', fullName: 'Oud' });
  assert.deepEqual(leesFeedbackContact(undefined), { email: '', fullName: '' });
});

test('the feedback form reads and saves through this module', () => {
  const bron = readFileSync(new URL('../solid/components/dialogs/FeedbackDialog.jsx', import.meta.url), 'utf8');
  assert.match(bron, /leesFeedbackContact\(state\.preferences\)/);
  assert.match(bron, /bewaarFeedbackContact\(state\.preferences, \{ email: email\(\), fullName: fullName\(\) \}\)/);
});
