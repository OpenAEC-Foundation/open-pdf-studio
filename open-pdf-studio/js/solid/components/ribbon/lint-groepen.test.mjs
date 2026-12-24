// Lintgroepen inklappen en verbergen (#1612): elke groep heeft een vast id met
// een naam, en een verborgen groep blijft te bereiken.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { LINT_GROEPEN, groepNaam } from './lint-groepen.js';
import { metGroepStand, groepStand, extensieGroepId } from '../../../core/interface-layout.js';

const lees = (pad) => readFileSync(new URL(pad, import.meta.url), 'utf8');
const LOCALES = new URL('../../../i18n/locales/', import.meta.url);
const talen = readdirSync(LOCALES);
const tabBestanden = readdirSync(new URL('.', import.meta.url)).filter((f) => /Tab\.jsx$/.test(f) && f !== 'ExtensionRibbonTab.jsx');

test('elke groep op een ingebouwd tabblad heeft een id uit de lijst, en andersom', () => {
  const gebruikt = new Set();
  for (const f of tabBestanden) {
    const bron = lees(`./${f}`);
    for (const [tag] of bron.matchAll(/<(?:RibbonGroup|BewerkGroep)\b[^>]*>/g)) {
      const id = tag.match(/groupId="([^"]+)"/)?.[1];
      assert.ok(id, `${f}: ${tag.slice(0, 80)} zonder groupId`);
      gebruikt.add(id);
      // Een groep zonder opschrift geeft zijn naam apart mee.
      if (/label=""/.test(tag)) assert.ok(tag.includes(`name={groepNaam('${id}', t)}`), id);
    }
  }
  const ids = LINT_GROEPEN.map((g) => g.id);
  assert.equal(new Set(ids).size, ids.length, 'id\'s zijn uniek');
  assert.deepEqual([...gebruikt].sort(), [...ids].sort());
  for (const g of LINT_GROEPEN) assert.ok(g.id.startsWith(`${g.tab}.`), g.id);
});

test('elke groep heeft in elke taal een naam', () => {
  const pak = (o, pad) => pad.split('.').reduce((a, k) => a?.[k], o);
  for (const taal of talen) {
    const bron = {};
    const t = (sleutel) => {
      const [ns, pad] = sleutel.split(':');
      bron[ns] ??= JSON.parse(readFileSync(new URL(`${taal}/${ns}.json`, LOCALES), 'utf8'));
      const v = pak(bron[ns], pad);
      assert.equal(typeof v, 'string', `${taal}: ${sleutel}`);
      return v;
    };
    for (const g of LINT_GROEPEN) assert.ok(groepNaam(g.id, t).trim(), `${taal}: ${g.id}`);
  }
});

test('een groep van een extensie heeft een id dat bewaard wordt', () => {
  const id = extensieGroepId('ext:nl.voorbeeld:hoofd', 'groep-1');
  const layout = metGroepStand(null, id, 'hidden');
  assert.equal(groepStand(JSON.parse(JSON.stringify(layout)), id), 'hidden');
  assert.match(lees('./ExtensionRibbonTab.jsx'), /groupId=\{extensieGroepId\(/);
});

test('wat verborgen is, komt terug via het menu, het venster en de werkruimteknop', () => {
  assert.match(lees('./Ribbon.jsx'), /openDialog\('customize-interface', \{ tab: 'ribbon' \}\)/);
  assert.match(lees('./WorkspaceMenu.jsx'), /openDialog\('customize-interface'/);
  assert.match(lees('../DialogHost.jsx'), /'customize-interface': CustomizeInterfaceDialog/);
  // De knoppen blijven in de DOM, zodat sneltoetsen en het palet ze vinden.
  const css = lees('../../../../styles/ribbon.css');
  assert.match(css, /\.ribbon-group\.ribbon-group-hidden \{ display: none !important; \}/);
  assert.match(lees('./RibbonGroup.jsx'), /<div class="ribbon-group-content"[^>]*>\s*\{props\.children\}/);
});
