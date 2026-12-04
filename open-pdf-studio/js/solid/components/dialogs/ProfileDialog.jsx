// User profile (#1358): export the settings, tool sets, layout, shortcuts
// and symbol palette to one file, import such a file (merge or replace, per
// part) and put a previous profile back. The rules are in
// profile/profile-model.js, the app binding in profile/profile-app.js.

import { createSignal, For, Show } from 'solid-js';
import Dialog from '../Dialog.jsx';
import { closeDialog } from '../../stores/dialogStore.js';
import { useTranslation } from '../../../i18n/useTranslation.js';
import { PROFILE_PARTS } from '../../../profile/profile-model.js';
import {
  exportProfileToFile, pickProfileFile, importProfile, listProfileBackups, restoreProfileBackup,
} from '../../../profile/profile-app.js';

const VIEWS = ['export', 'import', 'restore'];

const READ_ERRORS = {
  'empty': 'errorEmpty',
  'too-large': 'errorTooLarge',
  'not-json': 'errorNotProfile',
  'wrong-format': 'errorNotProfile',
  'no-parts': 'errorNoParts',
  'newer-format': 'errorNewerFormat',
  'file-read': 'errorFileRead',
};

const SKIP_REASONS = {
  'unknown': 'skipUnknown',
  'excluded': 'skipExcluded',
  'invalid': 'skipInvalid',
  'other-part': 'skipOtherPart',
  'too-many': 'skipTooMany',
};

const MAX_SKIPPED_SHOWN = 40;

export default function ProfileDialog(props) {
  const { t, language } = useTranslation('dialogs');
  const { t: tc } = useTranslation('common');
  const [view, setView] = createSignal(VIEWS.includes(props.data?.mode) ? props.data.mode : 'export');
  const [busy, setBusy] = createSignal(false);
  const [message, setMessage] = createSignal(null); // { kind: 'info' | 'error', text }

  // Export
  const [exportParts, setExportParts] = createSignal(new Set(PROFILE_PARTS));
  const [exportAuthor, setExportAuthor] = createSignal(false);

  // Import
  const [file, setFile] = createSignal(null); // { name, read }
  const [importParts, setImportParts] = createSignal(new Set());
  const [mode, setMode] = createSignal('merge');
  const [importAuthor, setImportAuthor] = createSignal(false);
  const [result, setResult] = createSignal(null); // { report, backup, restored }

  // Restore
  // null while the list is being read. A plain signal, not a resource: the
  // window must not fall back to its loading state when the list refreshes.
  const [backups, setBackups] = createSignal(null);
  const refetchBackups = () => listProfileBackups().then(setBackups).catch(() => setBackups([]));
  refetchBackups();
  const [chosenBackup, setChosenBackup] = createSignal(null);

  const close = () => closeDialog('profile');
  const partName = (id) => t(`profile.part.${id}`, { defaultValue: id });
  const when = (iso) => {
    const d = new Date(iso);
    return Number.isNaN(d.getTime()) ? String(iso || '') : d.toLocaleString(language() || undefined);
  };
  const toggle = (signal, setSignal, id) => {
    const next = new Set(signal());
    if (next.has(id)) next.delete(id); else next.add(id);
    setSignal(next);
  };
  const show = (name) => { setView(name); setMessage(null); setResult(null); };

  async function runExport() {
    if (busy() || exportParts().size === 0) return;
    setBusy(true);
    setMessage(null);
    try {
      const r = await exportProfileToFile({
        parts: PROFILE_PARTS.filter((p) => exportParts().has(p)),
        includeAuthor: exportAuthor(),
        fileTypeName: t('profile.fileType'),
      });
      if (r.ok) setMessage({ kind: 'info', text: t('profile.exported', { path: r.path }) });
      else if (!r.cancelled) setMessage({ kind: 'error', text: t('profile.exportFailed', { error: r.error }) });
    } finally {
      setBusy(false);
    }
  }

  async function chooseFile() {
    if (busy()) return;
    setBusy(true);
    setMessage(null);
    setResult(null);
    try {
      const picked = await pickProfileFile();
      if (!picked) return;
      if (!picked.read.ok) {
        setFile(null);
        setMessage({ kind: 'error', text: t(`profile.${READ_ERRORS[picked.read.error] || 'errorNotProfile'}`, { name: picked.name }) });
        return;
      }
      setFile(picked);
      setImportParts(new Set(picked.read.info.parts.map((p) => p.id)));
      setImportAuthor(false);
    } catch (e) {
      setMessage({ kind: 'error', text: t('profile.errorFileRead', { name: '' }) });
      console.error('Profile file not opened:', e);
    } finally {
      setBusy(false);
    }
  }

  function showOutcome(r, restored) {
    if (r.ok) {
      setResult({ report: r.report, backup: r.backup, restored });
      setFile(null);
      refetchBackups();
      return;
    }
    const key = { 'backup-failed': 'errorBackup', 'backup-missing': 'errorBackupMissing', 'backup-unreadable': 'errorBackupMissing' }[r.error] || 'errorImport';
    setMessage({ kind: 'error', text: t(`profile.${key}`, { error: r.detail || '' }) });
  }

  async function runImport() {
    const f = file();
    if (busy() || !f || importParts().size === 0) return;
    setBusy(true);
    setMessage(null);
    try {
      const r = await importProfile(f.read.profile, {
        parts: PROFILE_PARTS.filter((p) => importParts().has(p)),
        mode: mode(),
        includeAuthor: importAuthor(),
      });
      if (r.ok && f.read.info.unknownParts.length) r.report.unknownParts = f.read.info.unknownParts;
      showOutcome(r, false);
    } catch (e) {
      console.error('Profile import failed:', e);
      setMessage({ kind: 'error', text: t('profile.errorImport', { error: String(e?.message || e) }) });
    } finally {
      setBusy(false);
    }
  }

  async function runRestore() {
    const id = chosenBackup();
    if (busy() || !id) return;
    setBusy(true);
    setMessage(null);
    try {
      showOutcome(await restoreProfileBackup(id), true);
      setChosenBackup(null);
    } catch (e) {
      console.error('Profile restore failed:', e);
      setMessage({ kind: 'error', text: t('profile.errorImport', { error: String(e?.message || e) }) });
    } finally {
      setBusy(false);
    }
  }

  // "Tool Sets: 3 added, 2 kept" for one part of the report.
  const resultLine = (id, r) => {
    const bits = [];
    if (r.applied > 0) bits.push(t('profile.resultApplied', { count: r.applied }));
    if (r.added > 0) bits.push(t('profile.resultAdded', { count: r.added }));
    if (r.kept > 0) bits.push(t('profile.resultKept', { count: r.kept }));
    if (r.removed > 0) bits.push(t('profile.resultRemoved', { count: r.removed }));
    if (bits.length === 0) bits.push(t('profile.resultNoChange'));
    return `${partName(id)}: ${bits.join(', ')}`;
  };
  const skipped = () => {
    const out = [];
    for (const [part, r] of Object.entries(result()?.report?.parts || {})) {
      for (const s of r.skipped || []) out.push({ part, ...s });
    }
    return out;
  };

  const footer = (
    <div class="profile-dialog-footer">
      <Show when={view() === 'export'}>
        <button class="pref-btn pref-btn-primary" id="profile-export-run"
          disabled={busy() || exportParts().size === 0} onClick={runExport}>{t('profile.exportButton')}</button>
      </Show>
      <Show when={view() === 'import' && !result()}>
        <button class="pref-btn pref-btn-primary" id="profile-import-run"
          disabled={busy() || !file() || importParts().size === 0} onClick={runImport}>{t('profile.importButton')}</button>
      </Show>
      <Show when={view() === 'restore' && !result()}>
        <button class="pref-btn pref-btn-primary" id="profile-restore-run"
          disabled={busy() || !chosenBackup()} onClick={runRestore}>{t('profile.restoreButton')}</button>
      </Show>
      <button class="pref-btn pref-btn-secondary" id="profile-close" onClick={close}>{tc('close')}</button>
    </div>
  );

  return (
    <Dialog title={t('profile.title')} dialogClass="profile-dialog" onClose={close} footer={footer}>
      <div class="profile-dialog-body">
        <div class="profile-tabs" role="tablist">
          <For each={VIEWS}>
            {(name) => (
              <button type="button" role="tab" class="profile-tab" id={`profile-tab-${name}`}
                classList={{ active: view() === name }} aria-selected={view() === name}
                onClick={() => show(name)}>{t(`profile.tab.${name}`)}</button>
            )}
          </For>
        </div>

        <Show when={view() === 'export'}>
          <p class="profile-intro">{t('profile.exportIntro')}</p>
          <div class="profile-parts">
            <For each={PROFILE_PARTS}>
              {(id) => (
                <label class="profile-part">
                  <input type="checkbox" data-profile-export-part={id} checked={exportParts().has(id)}
                    onChange={() => toggle(exportParts, setExportParts, id)} />
                  <span class="profile-part-text">
                    <span class="profile-part-name">{partName(id)}</span>
                    <span class="profile-part-hint">{t(`profile.partHint.${id}`)}</span>
                  </span>
                </label>
              )}
            </For>
          </div>
          <label class="profile-option">
            <input type="checkbox" id="profile-export-author" checked={exportAuthor()}
              disabled={!exportParts().has('preferences')}
              onChange={(e) => setExportAuthor(e.currentTarget.checked)} />
            <span>{t('profile.includeAuthor')}</span>
          </label>
          <p class="profile-note">{t('profile.excludedNote')}</p>
        </Show>

        <Show when={view() === 'import' && !result()}>
          <p class="profile-intro">{t('profile.importIntro')}</p>
          <div class="profile-file-row">
            <button class="pref-btn" id="profile-import-choose" disabled={busy()} onClick={chooseFile}>{t('profile.chooseFile')}</button>
            <span class="profile-file-name" title={file()?.name || ''}>{file()?.name || t('profile.noFile')}</span>
          </div>
          <Show when={file()}>
            {(f) => (
              <>
                <p class="profile-source">
                  {t('profile.source', {
                    version: f().read.info.appVersion || t('profile.unknownVersion'),
                    date: f().read.info.exportedAt ? when(f().read.info.exportedAt) : t('profile.unknownDate'),
                  })}
                </p>
                <Show when={f().read.info.newerApp}>
                  <p class="profile-warning" role="alert">{t('profile.newerApp')}</p>
                </Show>
                <Show when={f().read.info.unknownParts.length > 0}>
                  <p class="profile-warning">{t('profile.unknownParts', { parts: f().read.info.unknownParts.join(', ') })}</p>
                </Show>
                <div class="profile-parts">
                  <For each={f().read.info.parts}>
                    {(part) => (
                      <label class="profile-part">
                        <input type="checkbox" data-profile-part={part.id} checked={importParts().has(part.id)}
                          onChange={() => toggle(importParts, setImportParts, part.id)} />
                        <span class="profile-part-text">
                          <span class="profile-part-name">{partName(part.id)}</span>
                          <span class="profile-part-hint">{t(`profile.summary.${part.id}`, part.summary)}</span>
                        </span>
                      </label>
                    )}
                  </For>
                </div>
                <div class="profile-modes">
                  <For each={['merge', 'replace']}>
                    {(value) => (
                      <label class="profile-part">
                        <input type="radio" name="profile-mode" value={value} checked={mode() === value}
                          onChange={() => setMode(value)} />
                        <span class="profile-part-text">
                          <span class="profile-part-name">{t(`profile.mode.${value}`)}</span>
                          <span class="profile-part-hint">{t(`profile.modeHint.${value}`)}</span>
                        </span>
                      </label>
                    )}
                  </For>
                </div>
                <Show when={f().read.info.hasAuthor && importParts().has('preferences')}>
                  <label class="profile-option">
                    <input type="checkbox" id="profile-import-author" checked={importAuthor()}
                      onChange={(e) => setImportAuthor(e.currentTarget.checked)} />
                    <span>{t('profile.takeAuthor')}</span>
                  </label>
                </Show>
                <p class="profile-note">{t('profile.backupNote')}</p>
              </>
            )}
          </Show>
        </Show>

        <Show when={view() === 'restore' && !result()}>
          <p class="profile-intro">{t('profile.restoreIntro')}</p>
          <div class="profile-backups" role="radiogroup">
            <Show when={(backups() || []).length > 0}
              fallback={<div class="profile-backups-empty">{backups() === null ? '' : t('profile.noBackups')}</div>}>
              <For each={backups()}>
                {(b) => (
                  <label class="profile-backup" data-profile-backup={b.id}>
                    <input type="radio" name="profile-backup" checked={chosenBackup() === b.id}
                      onChange={() => setChosenBackup(b.id)} />
                    <span class="profile-backup-when">{when(b.createdAt)}</span>
                    <span class="profile-backup-detail">
                      {t(b.reason === 'restore' ? 'profile.backupBeforeRestore' : 'profile.backupBeforeImport')}
                      {b.appVersion ? ` · ${b.appVersion}` : ''}
                    </span>
                  </label>
                )}
              </For>
            </Show>
          </div>
          <p class="profile-note">{t('profile.restoreNote')}</p>
        </Show>

        <Show when={result()}>
          {(r) => (
            <div class="profile-result" role="status">
              <p class="profile-result-title">{t(r().restored ? 'profile.restored' : 'profile.imported')}</p>
              <ul class="profile-result-list">
                <For each={Object.entries(r().report.parts)}>
                  {([id, part]) => <li>{resultLine(id, part)}</li>}
                </For>
              </ul>
              <Show when={(r().report.unknownParts || []).length > 0}>
                <p class="profile-warning">{t('profile.unknownParts', { parts: r().report.unknownParts.join(', ') })}</p>
              </Show>
              <Show when={skipped().length > 0}>
                <p class="profile-result-skipped">{t('profile.skippedTitle', { count: skipped().length })}</p>
                <ul class="profile-result-list profile-skipped-list">
                  <For each={skipped().slice(0, MAX_SKIPPED_SHOWN)}>
                    {(s) => <li>{partName(s.part)}: <code>{s.key}</code> ({t(`profile.${SKIP_REASONS[s.reason] || 'skipInvalid'}`)})</li>}
                  </For>
                  <Show when={skipped().length > MAX_SKIPPED_SHOWN}>
                    <li>{t('profile.skippedMore', { count: skipped().length - MAX_SKIPPED_SHOWN })}</li>
                  </Show>
                </ul>
              </Show>
              <p class="profile-note">
                {r().backup?.downloaded
                  ? t('profile.backupDownloaded', { name: r().backup.downloaded })
                  : t('profile.backupKept')}
              </p>
            </div>
          )}
        </Show>

        <Show when={message()}>
          {(m) => (
            <p class="profile-message" classList={{ 'profile-message-error': m().kind === 'error' }}
              role={m().kind === 'error' ? 'alert' : 'status'}>{m().text}</p>
          )}
        </Show>
      </div>
    </Dialog>
  );
}
