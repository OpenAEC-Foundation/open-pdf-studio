// One command list for the menus and the shortcuts (#1593): every menu item
// has a command, every command an item, and a shortcut clicks that item.
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { MENU_COMMANDS, menusVan, kiesMenu, statusOpdrachten } from './menu-commands.js';
import { CORE_COMMANDS } from './default-commands.js';
import { RIBBON_COMMANDS } from './ribbon-commands.generated.js';
import { createKeybindingRegistry, assignBinding } from './registry.js';
import { customShortcutFor } from './dispatch.js';
import { commandLabel, categoryLabel } from './labels.js';

const lees = (pad) => readFileSync(new URL(pad, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const contextmenu = lees('../../solid/components/ContextMenu.jsx');
const bestand = lees('../../solid/components/app-menu/AppMenu.jsx');
const tabs = lees('../../solid/components/DocumentTabs.jsx');
const en = (sleutel) => {
  const [ns, pad] = sleutel.split(':');
  return pad.split('.').reduce((o, k) => o?.[k], JSON.parse(lees(`../../i18n/locales/en/${ns}.json`)));
};

// The commands an item names: a string, or an expression with strings and
// templates ({`menu:annotation.status.${s.key}`} -> a prefix).
function opdrachtenIn(bron) {
  const vast = new Set();
  const voor = new Set();
  for (const [, tekst, expr] of bron.matchAll(/\bcmd=(?:"([^"]+)"|\{([^}]*(?:\$\{[^}]*\}[^}]*)*)\})/g)) {
    if (tekst) vast.add(tekst);
    else {
      for (const [, s] of expr.matchAll(/'([a-z]+:[^']+)'/g)) vast.add(s);
      for (const [, s] of expr.matchAll(/`([^`$]+)\$\{/g)) voor.add(s);
    }
  }
  for (const [, s] of bron.matchAll(/data-cmd="([^"]+)"/g)) vast.add(s);
  return { vast, voor };
}
const alles = opdrachtenIn(contextmenu + bestand + tabs);

test('every item of the context menus names its command', () => {
  // Layers and panel types are content of the document, not commands.
  const zonder = [...contextmenu.matchAll(/<(?:MenuItem|ArrangeButton)\b(?! cmd=)[^\n]*/g)].map((m) => m[0]);
  assert.equal(zonder.length, 3, zonder.join('\n'));
  assert.match(zonder.join('\n'), /label=\{r\.name\}[^]*panelItem[^]*pt\.naam/);
});

test('every command an item names exists', () => {
  const bekend = new Set([
    ...MENU_COMMANDS.map((c) => c.id), ...CORE_COMMANDS.map((c) => c.id), ...RIBBON_COMMANDS.map((c) => `ribbon:#${c.id}`),
  ]);
  for (const id of alles.vast) assert.ok(bekend.has(id), id);
});

test('every menu command is an item of a menu', () => {
  for (const { id } of MENU_COMMANDS) {
    assert.ok(alles.vast.has(id) || [...alles.voor].some((v) => id.startsWith(v)), id);
  }
});

test('the names exist, and an item of a submenu carries the name of the submenu', () => {
  for (const c of MENU_COMMANDS) {
    for (const k of [c.labelKey, c.parentKey]) if (k) assert.equal(typeof en(k), 'string', `${c.id} ${k}`);
    assert.ok(c.labelKey || c.label, c.id);
  }
  const t = (k, o) => (k.startsWith('preferences:') ? `Context menu: ${o.menu}` : en(k) ?? o?.defaultValue);
  const links = MENU_COMMANDS.find((c) => c.id === 'menu:annotation.leaderSide.left');
  assert.equal(commandLabel(links, t), 'Leader Side: Left');
  assert.equal(commandLabel(statusOpdrachten([{ key: 'accepted', naam: 'Accepted' }])[0], t), 'Status: Accepted');
  for (const cat of new Set(MENU_COMMANDS.map((c) => c.category))) {
    if (cat.startsWith('menu:')) assert.match(categoryLabel(cat, t), /^Context menu: [A-Z]/, cat);
  }
});

test('the menu follows the selection', () => {
  const leider = menusVan('menu:annotation.addLeader');
  assert.equal(kiesMenu(leider, { document: true, aantal: 1 }), 'annotation');
  assert.equal(kiesMenu(leider, { document: true, aantal: 0 }), null);
  assert.equal(kiesMenu(leider, { document: true, aantal: 2 }), null);
  const pagina = menusVan('menu:annotation.applyToPages');
  assert.equal(kiesMenu(pagina, { document: true, aantal: 2 }), 'annotationMulti');
  assert.equal(kiesMenu(menusVan('menu:annotation.alignLeft'), { document: true, aantal: 1 }), null);
  assert.equal(kiesMenu(menusVan('menu:textSelection.copyAsTable'), { document: true, tekst: false }), null);
  assert.equal(kiesMenu(menusVan('menu:textSelection.copyAsTable'), { document: true, tekst: true }), 'textSelection');
  assert.equal(kiesMenu(menusVan('menu:page.addBookmark'), {}), null, 'no document');
  assert.equal(kiesMenu(menusVan('menu:file.workflows'), {}), 'file');
  assert.deepEqual(menusVan('menu:annotation.status.accepted'), ['annotation']);
  assert.equal(menusVan('menu:unknown'), null);
});

test('a menu command gets a shortcut like any other command, and its default runs', () => {
  const r = createKeybindingRegistry();
  r.addProvider(() => MENU_COMMANDS);
  const druk = (key, velden = {}) => customShortcutFor({ key, code: `Key${key.toUpperCase()}`, ctrlKey: true, ...velden }, r);
  assert.equal(druk('h')?.id, 'menu:textSelection.highlightSelection', 'a default without built-in handling');
  assert.equal(druk('h', { target: null }) && customShortcutFor({ key: 'h', code: 'KeyH', ctrlKey: true }, r, { inTextEntry: true }), null, 'not while typing');
  const { overrides, conflict } = assignBinding(r.model, {}, 'menu:annotation.addLeader', 'Ctrl+Alt+L');
  assert.equal(conflict, null);
  r.setOverrides(overrides);
  assert.equal(druk('l', { altKey: true })?.id, 'menu:annotation.addLeader');
});

test('no fixed shortcut texts in the context menus, except Tab (a tool key)', () => {
  assert.deepEqual([...contextmenu.matchAll(/shortcut="([^"]+)"/g)].map((m) => m[1]), ['Tab']);
  assert.match(contextmenu, /sneltoetsVoor\(props\.cmd\)/);
  assert.match(contextmenu, /data-cmd=\{props\.cmd\}/);
});
