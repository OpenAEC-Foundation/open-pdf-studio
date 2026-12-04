// The typed buffer with a reader (#1363): a tool that reads the typed text
// itself (the width of a door or window, with a unit) gets every key it
// asks for, the field at the pointer gets the text of the tool and a note
// about the next step, and the line tools keep their own formats.
// Real state store; Solid as in the app (see ../core/app-test-hooks.mjs).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';

register('../core/app-test-hooks.mjs', import.meta.url);
const { installeerBrowserStubs } = await import('../core/app-test-hooks.mjs');
installeerBrowserStubs();

const til = await import('./type-length-input.js');
const { breedteLezer } = await import('../plattegrond/opening-breedte-invoer.js');

const typ = (s) => [...s].map((k) => til.consumeKey(k));
const lezer = (imperiaal = false) => breedteLezer(() => imperiaal, (breedte) => `Width: ${breedte}`);

test('72cm: every key is taken and the field shows the width in millimetres', () => {
  til.enterTypeLengthMode(0, 0);
  til.setTypeLengthReader(lezer());
  assert.equal(til.typeLengthFormat(), 'empty');
  assert.equal(til.typeLengthLabel(), '');
  assert.ok(typ('72').every((r) => r.handled && !r.committed));
  assert.equal(til.typeLengthFormat(), 'custom', 'not the length of a line tool');
  assert.equal(til.typeLengthLabel(), 'Width: 72 mm', 'a bare number is millimetres');
  til.consumeKey('c');
  assert.equal(til.typeLengthBuffer(), '72c');
  assert.equal(til.typeLengthFormat(), 'invalid', 'half a unit is not a width yet');
  assert.equal(til.typeLengthLabel(), '');
  til.consumeKey('m');
  assert.equal(til.typeLengthBuffer(), '72cm');
  assert.equal(til.typeLengthFormat(), 'custom');
  assert.equal(til.typeLengthLabel(), 'Width: 720 mm');
  // Enter hands the text to the tool, which reads it itself.
  assert.deepEqual(til.consumeKey('Enter'), { handled: true, committed: true, length: null });
  assert.equal(til.typeLengthBuffer(), '72cm', 'the tool takes the text from the buffer');
  til.clearTypeLengthBuffer();
  assert.equal(til.typeLengthLabel(), '');
  assert.equal(til.typeLengthFormat(), 'empty');
  til.exitTypeLengthMode();
});

test('a comma is a decimal sign, Backspace and Escape edit the text', () => {
  til.enterTypeLengthMode(0, 0);
  til.setTypeLengthReader(lezer());
  typ('0,72 m');
  assert.equal(til.typeLengthBuffer(), '0,72 m');
  assert.equal(til.typeLengthLabel(), 'Width: 720 mm');
  assert.deepEqual(til.consumeKey('Backspace'), { handled: true, committed: false });
  assert.equal(til.typeLengthBuffer(), '0,72 ');
  assert.equal(til.typeLengthLabel(), 'Width: 0.72 mm', 'without the unit the number is millimetres again');
  assert.deepEqual(til.consumeKey('Escape'), { handled: true, aborted: true });
  assert.equal(til.typeLengthBuffer(), '');
  assert.equal(til.typeLengthLabel(), '');
  // With nothing typed the keys go to the app.
  for (const key of ['Enter', 'Escape', 'Backspace', 'Tab', 'm', 'c']) {
    assert.deepEqual(til.consumeKey(key), { handled: false }, key);
  }
  til.exitTypeLengthMode();
});

test('a key the reader does not take is left to the app; Enter also hands over what cannot be read', () => {
  til.enterTypeLengthMode(0, 0);
  til.setTypeLengthReader(lezer());
  typ('72');
  for (const key of ['x', '<', '=', 'k', 'F2', 'ArrowLeft']) {
    assert.deepEqual(til.consumeKey(key), { handled: false }, key);
  }
  assert.equal(til.typeLengthBuffer(), '72');
  assert.equal(til.cycleTypeLengthField(), false, 'no distance and angle fields in a width');
  assert.deepEqual(til.consumeKey('Tab'), { handled: true, committed: false }, 'Tab does not leave the field');
  assert.equal(til.typeLengthBuffer(), '72');
  til.consumeKey('c');
  assert.equal(til.typeLengthFormat(), 'invalid');
  assert.deepEqual(til.consumeKey('Enter'), { handled: true, committed: true, length: null },
    'the tool reports that 72c is not a width');
  til.exitTypeLengthMode();
});

test('a sheet in feet: a bare number is inches, feet and inches and units are read', () => {
  til.enterTypeLengthMode(0, 0);
  til.setTypeLengthReader(lezer(true));
  typ('32');
  assert.equal(til.typeLengthLabel(), 'Width: 32"');
  til.clearTypeLengthBuffer();
  typ(`2'-8"`);
  assert.equal(til.typeLengthBuffer(), `2'-8"`);
  assert.equal(til.typeLengthLabel(), 'Width: 32"');
  til.clearTypeLengthBuffer();
  typ('3ft');
  assert.equal(til.typeLengthLabel(), 'Width: 36"');
  til.clearTypeLengthBuffer();
  typ('80cm');
  assert.equal(til.typeLengthLabel(), 'Width: 31.496"', 'a metric unit is converted on a sheet in feet');
  til.exitTypeLengthMode();
});

test('a note of the tool hangs under the field until the tool takes it away or is left', () => {
  assert.equal(til.typeLengthNote(), null);
  til.enterTypeLengthMode(0, 0);
  til.setTypeLengthReader(lezer());
  til.setTypeLengthNote('Width 900 mm: click on a wall');
  assert.deepEqual(til.typeLengthNote(), { text: 'Width 900 mm: click on a wall', warn: false });
  // Typing and clearing the buffer leave the note where it is.
  typ('72cm');
  til.clearTypeLengthBuffer();
  assert.equal(til.typeLengthNote().text, 'Width 900 mm: click on a wall');
  // A refusal replaces it, marked as a warning.
  til.setTypeLengthNote('  No wall here.  ', { warn: true });
  assert.deepEqual(til.typeLengthNote(), { text: 'No wall here.', warn: true });
  // Empty text or no text takes the note away.
  til.setTypeLengthNote('');
  assert.equal(til.typeLengthNote(), null);
  til.setTypeLengthNote('again');
  til.setTypeLengthNote();
  assert.equal(til.typeLengthNote(), null);
  // Leaving the mode, or another tool entering it, takes the note along.
  til.setTypeLengthNote('Width 900 mm: click on a wall');
  til.exitTypeLengthMode();
  assert.equal(til.typeLengthNote(), null);
  til.setTypeLengthNote('left over');
  til.enterTypeLengthMode(0, 0);
  assert.equal(til.typeLengthNote(), null, 'the next tool starts without a note');
  til.exitTypeLengthMode();
});

test('the reader belongs to the tool that set it: the line tools keep their formats', () => {
  til.enterTypeLengthMode(0, 0);
  til.setTypeLengthReader(lezer());
  typ('72cm');
  til.exitTypeLengthMode();
  assert.equal(til.typeLengthLabel(), '');
  // The next tool enters the mode without a reader.
  til.enterTypeLengthMode(0, 0);
  typ('72');
  assert.equal(til.typeLengthFormat(), 'length');
  assert.equal(til.typeLengthLabel(), '');
  assert.deepEqual(til.consumeKey('c'), { handled: false }, 'no unit letters in a length');
  til.consumeKey(',');
  til.consumeKey('5');
  assert.equal(til.typeLengthBuffer(), '72,5');
  assert.equal(til.typeLengthFormat(), 'cartesian', 'the comma separates dx and dy again');
  assert.deepEqual(til.consumeKey('Enter'), { handled: true, committed: true, length: null });
  // Entering again while a reader is set drops it as well.
  til.setTypeLengthReader(lezer());
  til.enterTypeLengthMode(0, 0);
  typ('100');
  assert.equal(til.typeLengthFormat(), 'length');
  assert.deepEqual(til.consumeKey('Enter'), { handled: true, committed: true, length: 100 });
  // Something that is not a reader is ignored.
  til.setTypeLengthReader({ read: () => ({ valid: true }) });
  assert.equal(til.typeLengthFormat(), 'length');
  til.setTypeLengthReader(null);
  til.exitTypeLengthMode();
});
