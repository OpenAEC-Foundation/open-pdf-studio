// The name and e-mail address the feedback form remembers (#1339).
//
// They were kept in the preferences only. Every window of the app saves its
// whole copy of the preferences, so a window that was opened before the
// feedback was sent wrote the empty values back the next time it saved
// anything: the form was filled the first time and then no more.
//
// They now have a key of their own in the app's local storage, shared by the
// windows of the app and not touched when the preferences are saved. The
// preferences keep a copy, so an address saved by an earlier version is still
// found.

import { leesOpslagJson, schrijfOpslagJson } from '../core/opslag.js';

export const CONTACT_NAAM = 'feedbackContact';

const tekst = (v) => (typeof v === 'string' ? v.trim() : '');

/** The remembered contact: local storage first, the preferences as fallback. */
export function leesFeedbackContact(voorkeuren) {
  const eigen = leesOpslagJson(CONTACT_NAAM, null) || {};
  return {
    email: tekst(eigen.email) || tekst(voorkeuren?.feedbackEmail),
    fullName: tekst(eigen.fullName) || tekst(voorkeuren?.feedbackFullName),
  };
}

/** Remember the contact of a sent feedback, in both places. */
export function bewaarFeedbackContact(voorkeuren, { email, fullName }) {
  const contact = { email: tekst(email), fullName: tekst(fullName) };
  try {
    schrijfOpslagJson(CONTACT_NAAM, contact);
  } catch { /* full or unavailable: the preferences still have it */ }
  if (voorkeuren) {
    voorkeuren.feedbackEmail = contact.email;
    voorkeuren.feedbackFullName = contact.fullName;
  }
  return contact;
}
