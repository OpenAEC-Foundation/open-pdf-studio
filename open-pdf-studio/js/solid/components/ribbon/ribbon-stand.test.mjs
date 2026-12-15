import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs';
import { lintStand, wijzigingVoorStand, standNaPijltje, LINT_STANDEN } from './ribbon-stand.js';

const lees = (p) => fs.readFileSync(new URL(p, import.meta.url), 'utf8');

test('de stand volgt uit de twee voorkeuren; ingeklapt wint', () => {
  assert.equal(lintStand({}), 'normaal');
  assert.equal(lintStand(undefined), 'normaal');
  assert.equal(lintStand({ ribbonSingleRow: true }), 'eenregel');
  assert.equal(lintStand({ ribbonCollapsed: true }), 'ingeklapt');
  assert.equal(lintStand({ ribbonCollapsed: true, ribbonSingleRow: true }), 'ingeklapt');
});

test('elke stand zet de voorkeuren zo dat lintStand hem teruggeeft', () => {
  for (const stand of LINT_STANDEN) {
    const voork = { ribbonCollapsed: false, ribbonSingleRow: false, ...wijzigingVoorStand(stand) };
    assert.equal(lintStand(voork), stand);
  }
  assert.deepEqual(wijzigingVoorStand('onbekend'), {});
});

test('ingeklapt bewaart de gekozen indeling; het pijltje brengt hem terug', () => {
  assert.deepEqual(wijzigingVoorStand('ingeklapt'), { ribbonCollapsed: true });
  const een = { ribbonCollapsed: false, ribbonSingleRow: true };
  const dicht = { ...een, ...standNaPijltje(een) };
  assert.equal(lintStand(dicht), 'ingeklapt');
  assert.equal(dicht.ribbonSingleRow, true);
  assert.equal(lintStand({ ...dicht, ...standNaPijltje(dicht) }), 'eenregel');
  const gewoon = { ribbonCollapsed: true, ribbonSingleRow: false };
  assert.equal(lintStand({ ...gewoon, ...standNaPijltje(gewoon) }), 'normaal');
});

test('de voorkeur heeft een standaardwaarde, een type, en staat in het dialoogvenster', () => {
  assert.match(lees('../../../core/constants.ts'), /\n\s+ribbonSingleRow: false,/);
  assert.match(lees('../../../types/preferences.ts'), /ribbonSingleRow: boolean;/);
  assert.match(lees('../preferences/BehaviorTab.jsx'), /id="pref-ribbon-stand"/);
});
