// Elk tabblad dat het zijpaneel van de vergelijking aanbiedt, moet ook te
// openen zijn: 'pages' stond wel in de tabbalk, maar de store liet het niet toe.
// Bron gelezen: de store laadt de app-toestand.
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';

const store = readFileSync(new URL('./compare-store.js', import.meta.url), 'utf8');
const view = readFileSync(new URL('../solid/components/compare/CompareView.jsx', import.meta.url), 'utf8');

test('de store laat elk tabblad van de tabbalk toe', () => {
  const balk = view.match(/<For each=\{\[([^\]]+)\]\}>\s*\{\(tab\) =>/);
  assert.ok(balk, 'de tabbalk staat in CompareView.jsx');
  const tabs = balk[1].split(',').map((t) => t.trim().replace(/['"]/g, ''));
  assert.deepEqual(tabs, ['changes', 'text', 'pages']);
  const regel = store.match(/export function setComparePanelTab\(tab\) \{\s*([^}]+)\}/);
  assert.ok(regel, 'setComparePanelTab staat in de store');
  for (const tab of tabs.filter((t) => t !== 'changes')) {
    assert.ok(regel[1].includes(`tab === '${tab}'`), `het tabblad ${tab} wordt toegelaten`);
  }
});
