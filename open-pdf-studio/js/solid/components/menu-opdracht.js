// Running a menu command from a shortcut (#1593): the menu item itself is
// clicked. A menu registers how it is put up for a moment
// (zetMenuUitvoerder); klikMenuItem finds the item by its command and clicks
// it when it is available. Solid updates the DOM synchronously and the menu is
// closed again in the same task, so no frame shows it. So the shortcut and the
// menu item always do the same and are available at the same moments.

import { sneltoetsen, zetMenuOpdrachtUitvoerder } from '../../core/keybindings/app-shortcuts.js';
import { menusVan, kiesMenu } from '../../core/keybindings/menu-commands.js';
import { commandLabel } from '../../core/keybindings/labels.js';

const uitvoerders = new Map();
/**
 * How the items of `menu` run: (id) => { ok, reden } | false, or a promise.
 * @param {string} menu  a menu name of menu-commands.js
 */
export function zetMenuUitvoerder(menu, fn) { uitvoerders.set(menu, fn); }

/**
 * Click the item with command `id` in an open menu.
 * @returns {{ ok: boolean, reden?: string }} not ok: it is not in the menu
 *   now, or it is greyed out (`reden` = its tooltip)
 */
export function klikMenuItem(menu, id) {
  const el = [...(menu?.querySelectorAll('[data-cmd]') || [])].find((x) => x.dataset.cmd === id);
  if (!el) return { ok: false };
  if (el.disabled || el.classList.contains('disabled') || el.getAttribute('aria-disabled') === 'true'
      || el.closest('.context-menu-submenu.disabled')) {
    return { ok: false, reden: el.classList.contains('arrange-icon-btn') ? '' : (el.getAttribute('title') || '') };
  }
  el.click();
  return { ok: true };
}

let _toestand = () => ({});
let _meld = () => {};
/**
 * ContextMenuHost: what is selected (see kiesMenu), and how to say that a
 * command is not available ({ command, reden }).
 */
export function zetMenuOmgeving({ toestand, meld }) { _toestand = toestand; _meld = meld; }

/** Run a menu command; tells the user when it is not available. */
export async function voerMenuOpdrachtUit(id) {
  const menu = kiesMenu(menusVan(id), _toestand());
  const fn = menu && uitvoerders.get(menu);
  const uit = fn ? await fn(id, menu) : null;
  if (uit?.ok) return true;
  _meld({ command: sneltoetsen.get(id), reden: uit?.reden || '' });
  return false;
}
zetMenuOpdrachtUitvoerder(voerMenuOpdrachtUit);

/** The name of a command, for the message. */
export const opdrachtNaam = (command, t, taal) => commandLabel(command, t, taal).replace(/[.…]+$/, '');
