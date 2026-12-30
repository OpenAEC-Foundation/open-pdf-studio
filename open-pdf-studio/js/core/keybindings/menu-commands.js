// The commands of the menus (#1593): the right-click menus, the File menu and
// the menu of a document tab. One list, read by the shortcuts
// (app-shortcuts.js), by the menus themselves (each item names its command
// with `cmd` and shows its shortcut) and by app_list_commands.
//
// Only what a list needs is here: id, menus, name. What a command does and
// when it is available stays with the menu item: a shortcut runs that very
// item (solid/components/menu-opdrachten.js), so the two cannot differ. The
// test menu-commands.test.mjs fails when a menu item has no command, or names
// one that is not in this list.
//
// Items that do what an existing command does (Cut, Print, Bring to Front)
// name that command instead ('edit.cut', 'file.print', 'ribbon:#arr-...') and
// are not listed a second time.
//
// Pure data.

const M = 'menu:';

// [name, label key, options]; `menus` defaults to the menu in the name.
const ANNOTATION = [
  ['openPopUpNote'], ['hidePopUpNote'], ['resetPopUpLocation'],
  ['editText'], ['addLeader'], ['removeLeader'],
  ['leaderSide.auto', 'annotation.leaderSideAuto', { parentKey: 'annotation.leaderSide' }],
  ['leaderSide.left', 'annotation.leaderSideLeft', { parentKey: 'annotation.leaderSide' }],
  ['leaderSide.right', 'annotation.leaderSideRight', { parentKey: 'annotation.leaderSide' }],
  ['leaderSide.top', 'annotation.leaderSideTop', { parentKey: 'annotation.leaderSide' }],
  ['leaderSide.bottom', 'annotation.leaderSideBottom', { parentKey: 'annotation.leaderSide' }],
  ['applyToPages', 'annotation.applyToPages', { ook: ['annotationMulti'] }],
  ['flatten', 'common:flatten'],
  ['addReply'],
  ['toggleMarked', 'annotation.marked'],
  ['togglePrintable', 'annotation.printable'],
  ['reviewHistory'],
  ['rotateLeft90'], ['rotateRight90'], ['flipHorizontal'], ['flipVertical'],
  ['transform'],
  ['duplicate', 'common:duplicate'],
  ['flipLine'], ['convertToMeasurement'], ['convertToPolyline'], ['convertToPolygon'],
  ['calibrateFromLine'], ['checkScale'], ['setScale'], ['dimChainAdd'], ['dimChainRemove'],
  ['selectRoom'], ['addHole'], ['editViewportScale'],
  ['toggleWallJoin', 'annotation.wallJoinAllow'],
  ['toggleGridEndLock', 'annotation.gridEndLock'],
  ['saveToToolSet', 'annotation.saveToToolSet', { ook: ['annotationMulti'] }],
  ['applyDefaultStyle'],
  ['exportAsImage'],
  ['properties'],
  // At the cursor: a corner or side of the shape, a part of an element.
  ['deleteVertex', 'contextMenu.deleteVertex'],
  ['insertVertex', 'contextMenu.insertVertex'],
  ['toggleCurve', 'contextMenu.convertToCurve'],
  ['toggleArc', 'contextMenu.convertToArc'],
  ['addMullion', 'gevelelement.addMullionHere'],
  ['removeMullion', 'gevelelement.removeMullion'],
  ['placeInWall', 'gevelelement.placeInWall'],
  ['addOpening', null, { label: 'Add opening (ceiling grid)' }],
  ['otherPanelComponent', null, { label: 'Replace panel with a component (ceiling grid)' }],
];
const MEERVOUDIG = [
  'alignLeft', 'alignRight', 'alignTop', 'alignBottom', 'centerHorizontally', 'centerVertically',
  'distributeHorizontally', 'distributeVertically', 'trimWallCorners',
];
const PAGE = ['addBookmark', 'addStickyNote', 'addImage', 'addQrCode', 'snapshotTool', 'selectText', 'zoomInOutTool'];
const TEXT = [
  ['commentSelection', { defaults: ['Ctrl+M'] }],
  ['highlightSelection', { defaults: ['Ctrl+H'] }],
  ['underlineSelection'], ['strikethroughSelection'], ['curvedLeaderSelection'],
  ['copyAsTable'], ['linkSelection'], ['bookmarkSelection'],
];
const BOOKMARK = [
  'addBookmark', 'addChildBookmark', 'editBookmark', 'setDestView', 'setDestSelection', 'deleteBookmark',
  'nestUnderNew', 'indent', 'outdent', 'bold', 'italic', 'expandAll', 'collapseAll',
];
const BOOKMARK_COLORS = ['Default', 'Red', 'Orange', 'Green', 'Blue', 'Purple', 'Gray', 'Custom'];
const THUMBNAIL = [
  'rotateLeft', 'rotateRight', 'moveUp', 'moveDown', 'insertPages',
  'extractPages', 'replacePages', 'deletePages', 'selectAll', 'deselectAll', 'pageLabels', 'addBookmarks',
  'setPageScale', 'detectPageScales', 'detectPageScalesArea', 'clearPageScale', 'properties',
];
// The File menu; the items with a built-in command (New, Save, Print, ...)
// and the ones the ribbon has (Extensions, About, What's New) are not here.
const FILE = [
  ['pdfa', 'appMenu:pdfa'], ['printArea', 'dialogs:print.selectArea'],
  ['annotateScreenshot', 'appMenu:annotateScreenshot'],
  ['import', 'appMenu:import'], ['export', 'appMenu:export'],
  ['workflows', 'appMenu:workflows'], ['drawingSets', 'appMenu:drawingSets'], ['sheetLinks', 'appMenu:sheetLinks'],
  ['approvalRouting', 'appMenu:approvalRouting'], ['sharedReview', 'appMenu:sharedReview'],
  ['centralReview', 'dialogs:centralReview.title'],
  ['exportProfile', 'appMenu:exportProfile'], ['importProfile', 'appMenu:importProfile'],
];
const TAB = [
  ['newTabForDocument', 'common:tabs.newTabForDocument'], ['openInSplitView', 'common:tabs.openInSplitView'],
  ['openInNewWindow', 'common:tabs.openInNewWindow'], ['copyFilePath', 'copyFilePath'],
  ['closeOtherTabs', 'common:tabs.closeOtherTabs'],
];

const metNs = (sleutel) => (sleutel && !sleutel.includes(':') ? `context:${sleutel}` : sleutel);

function maak(menu, naam, sleutel, { ook = [], parentKey = null, defaults = [], label } = {}) {
  return {
    id: `${M}${menu}.${naam}`,
    // The File menu and the tab menu are with the other file commands.
    category: menu === 'file' || menu === 'tab' ? 'file' : `${M}${menu}`,
    menus: menu === 'annotation' && ook.length ? [menu, ...ook] : [menu],
    labelKey: metNs(sleutel),
    parentKey: metNs(parentKey),
    label: label || naam,
    defaults,
  };
}

export const MENU_COMMANDS = Object.freeze([
  ...ANNOTATION.map(([naam, sleutel, opties]) => maak('annotation', naam, sleutel === undefined ? `annotation.${naam}` : sleutel, opties)),
  ...MEERVOUDIG.map((naam) => ({ ...maak('annotation', naam, `multiSelect.${naam}`), menus: ['annotationMulti'] })),
  ...TEXT.map(([naam, opties]) => maak('textSelection', naam, `textSelection.${naam}`, opties)),
  ...PAGE.map((naam) => maak('page', naam, `page.${naam}`)),
  maak('page', 'revealInFileManager', 'revealInFileManager.linux'),
  ...BOOKMARK.map((naam) => maak('bookmark', naam, `bookmark.${naam}`)),
  ...BOOKMARK_COLORS.map((k) => maak('bookmark', `color.${k.toLowerCase()}`, `bookmark.color${k}`, { parentKey: 'bookmark.color' })),
  maak('thumbnail', 'pageNameTable', 'dialogs:pageLabels.table'),
  maak('bookmark', 'pageNameTable', 'dialogs:pageLabels.table'),
  maak('bookmark', 'fromText', 'dialogs:pageLabels.bookmarksFromText'),
  maak('bookmark', 'fromPageLabels', null, { label: 'Page labels to bookmarks...' }),
  maak('bookmark', 'toPageLabels', null, { label: 'Bookmarks to page labels...' }),
  maak('thumbnail', 'cut', 'common:cut'),
  maak('thumbnail', 'copy', 'common:copy'),
  maak('thumbnail', 'paste', 'common:paste'),
  ...THUMBNAIL.map((naam) => maak('thumbnail', naam, `thumbnail.${naam}`)),
  maak('thumbnail', 'insertFromFileBefore', 'thumbnail.insertFromFileBefore', { parentKey: 'thumbnail.insertFromFile' }),
  maak('thumbnail', 'insertFromFileAfter', 'thumbnail.insertFromFileAfter', { parentKey: 'thumbnail.insertFromFile' }),
  ...FILE.map(([naam, sleutel]) => maak('file', naam, sleutel)),
  ...TAB.map(([naam, sleutel]) => maak('tab', naam, sleutel)),
].map(Object.freeze));

const OP_ID = new Map(MENU_COMMANDS.map((c) => [c.id, c]));

export const isMenuOpdracht = (id) => typeof id === 'string' && id.startsWith(M);

/** The menus a command is in; a status command (a list the user edits) is in the menu of one markup. */
export function menusVan(id) {
  if (OP_ID.has(id)) return OP_ID.get(id).menus;
  return /^menu:annotation\.(status|showStatus)\../.test(String(id)) ? ['annotation'] : null;
}

/**
 * The commands "Status: ..." and "Show by Status: ...", for the statuses the
 * user can choose: [{ key, naam }].
 */
export function statusOpdrachten(statussen) {
  const uit = [];
  for (const [groep, sleutel] of [['status', 'annotation.status'], ['showStatus', 'annotation.showByStatus']]) {
    for (const s of statussen || []) {
      uit.push({ ...maak('annotation', `${groep}.${s.key}`, null, { parentKey: sleutel, label: s.naam }) });
    }
  }
  return uit;
}

/**
 * Which menu a shortcut stands for, given what is selected; null when the
 * command does not fit the selection.
 * @param {string[]} menus  the menus the command is in
 * @param {{ document: boolean, aantal: number, tekst: boolean }} toestand
 */
export function kiesMenu(menus, { document = false, aantal = 0, tekst = false } = {}) {
  for (const menu of menus || []) {
    if (menu === 'file') return menu;
    if (!document) continue;
    if (menu === 'annotation' && aantal === 1) return menu;
    if (menu === 'annotationMulti' && aantal > 1) return menu;
    if (menu === 'textSelection' && tekst) return menu;
    if (menu === 'page' || menu === 'bookmark' || menu === 'thumbnail' || menu === 'tab') return menu;
  }
  return null;
}
