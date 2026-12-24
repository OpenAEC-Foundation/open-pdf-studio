// The document folder calls of extensions (document-folder.js) on the app.
import { state, getActiveDocument } from '../core/state.js';
import { leesOpslagJson, schrijfOpslagJson } from '../core/opslag.js';
import { fileExists, isTauri, writeBinaryFileAtomic, writeBinaryFileNew } from '../core/platform.js';
import { createDocumentFolderApi, createFolderPermissions, documentPath, STORAGE_NAME } from './document-folder.js';

async function ask({ id, folder, reason }) {
  if (!isTauri()) return false;
  const [{ showConfirm }, { default: i18next }, { getLoadedPlugins }] = await Promise.all([
    import('../ui/chrome/confirm-dialog.js'), import('../i18n/config.js'), import('./plugin-manager.js'),
  ]);
  const name = getLoadedPlugins().find((p) => p.id === id)?.name || id;
  const t = (key) => i18next.t(`extensionsPanel.${key}`, { ns: 'appMenu', name, folder, interpolation: { escapeValue: false } });
  return showConfirm({ title: t('folderAskTitle'), message: [t('folderAskMessage'), reason && `${name}: ${reason}`].filter(Boolean).join('\n\n') });
}

export const folderPermissions = createFolderPermissions({
  read: () => leesOpslagJson(STORAGE_NAME, null),
  write: (value) => schrijfOpslagJson(STORAGE_NAME, value),
  ask,
});

export const documentFolderApi = (id) => createDocumentFolderApi(id, {
  permissions: folderPermissions,
  activeDocument: () => (isTauri() ? getActiveDocument() : null),
  openPaths: () => (state.documents || []).map(documentPath).filter(Boolean),
  exists: fileExists,
  writeNew: writeBinaryFileNew,
  replace: writeBinaryFileAtomic,
});
