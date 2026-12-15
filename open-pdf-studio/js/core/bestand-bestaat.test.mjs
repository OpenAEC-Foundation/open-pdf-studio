// Bestaat een bestand? De fs-plugin weigert paden buiten zijn scope, en die
// scope is bij een verse start leeg. Het herstel van de vorige sessie (#1463)
// moest daardoor elk bestand opgeven.
import assert from 'node:assert/strict';
import test from 'node:test';

const aanwezig = new Set(['C:\\werk\\a.pdf']);
const aanroepen = [];
globalThis.window = {
  __TAURI__: {
    // Alleen wat deze sessie al heeft toegestaan: bij een verse start niets.
    fs: { stat: async (pad) => { aanroepen.push(['stat', pad]); throw new Error(`forbidden path: ${pad}`); } },
    core: { invoke: async (cmd, args) => { aanroepen.push([cmd, args.path]); if (cmd === 'file_exists') return aanwezig.has(args.path); throw new Error('onbekend'); } },
  },
  location: { protocol: 'tauri:' },
};
globalThis.navigator ??= { userAgent: 'test' };
const { fileExists } = await import('./platform.js');

test('een bestand buiten de fs-scope bestaat wel: Rust beslist', async () => {
  assert.equal(await fileExists('C:\\werk\\a.pdf'), true);
});

test('een bestand dat er echt niet is, blijft "bestaat niet"', async () => {
  assert.equal(await fileExists('C:\\werk\\weg.pdf'), false);
});

test('mislukt ook de Rust-vraag, dan geldt "bestaat niet" in plaats van een fout', async () => {
  const oud = window.__TAURI__.core.invoke;
  window.__TAURI__.core.invoke = async () => { throw new Error('kapot'); };
  assert.equal(await fileExists('C:\\werk\\a.pdf'), false);
  window.__TAURI__.core.invoke = oud;
});
