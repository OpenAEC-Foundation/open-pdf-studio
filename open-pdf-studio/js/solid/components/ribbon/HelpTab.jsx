import RibbonGroup from './RibbonGroup.jsx';
import AdaptiveGroups from './AdaptiveGroups.jsx';
import RibbonButton from './RibbonButton.jsx';
import { aboutIcon, shortcutsIcon, updatesIcon, fileAssocIcon, extensionsIcon, virusWarningIcon } from '../../data/ribbonIcons.js';
import { isTauri } from '../../../core/platform.js';
import { openVirusscannerMelding } from '../../../help/virusscanner-melding.js';
import { showPreferencesDialog } from '../../../core/preferences.js';
import { useTranslation } from '../../../i18n/useTranslation.js';
import { openDialog } from '../../stores/dialogStore.js';

export default function HelpTab() {
  const { t } = useTranslation('ribbon');

  const revealStartupDiagnostics = async () => {
    const invoke = window.__TAURI__?.core?.invoke;
    if (!invoke) return;
    const path = await invoke('startup_diagnostics_path');
    await invoke('reveal_in_file_manager', { path });
  };

  return (
    <div class="ribbon-content active" id="tab-help">
      <AdaptiveGroups>
        <RibbonGroup groupId="help.settings" label={t('help.settings')}>
          <RibbonButton
            id="ribbon-extensions"
            title={t('help.extensionsTitle')}
            icon={extensionsIcon}
            label={t('help.extensions')}
            onClick={() => openDialog('extensions')}
          />
          <RibbonButton
            id="ribbon-file-assoc"
            title={t('help.setDefaultPdf')}
            icon={fileAssocIcon}
            label={t('help.fileAssociations')}
            onClick={() => showPreferencesDialog('fileassoc')}
          />
        </RibbonGroup>

        <RibbonGroup groupId="help.help" label={t('help.help')}>
          <RibbonButton
            id="ribbon-shortcuts"
            title={t('help.keyboardShortcutsTitle')}
            icon={shortcutsIcon}
            label={t('help.shortcuts')}
            onClick={() => openDialog('shortcuts')}
          />
          <RibbonButton
            id="ribbon-about"
            title={t('help.aboutTitle')}
            icon={aboutIcon}
            label={t('help.about')}
            onClick={() => openDialog('about')}
          />
          <RibbonButton
            id="ribbon-whats-new"
            title={t('help.whatsNewTitle')}
            icon={aboutIcon}
            label={t('help.whatsNew')}
            onClick={() => import('../../../help/whats-new-trigger.js').then(m => m.openWhatsNewManual())}
          />
          {/* Alleen in de app: de webversie heeft geen installatieprogramma (#761). */}
          {isTauri() && (
            <RibbonButton
              id="ribbon-virus-warning"
              title={t('help.virusWarningTitle')}
              icon={virusWarningIcon}
              label={t('help.virusWarning')}
              onClick={() => openVirusscannerMelding()}
            />
          )}
          <RibbonButton
            id="ribbon-check-updates"
            title={t('help.checkForUpdates')}
            icon={updatesIcon}
            label={t('help.updatesLabel')}
            onClick={() => import('../../../ui/chrome/updater.js').then(m => m.checkForUpdates(false))}
          />
          <RibbonButton
            id="ribbon-startup-diagnostics"
            title={t('help.startupDiagnosticsTitle')}
            icon={updatesIcon}
            label={t('help.startupDiagnostics')}
            onClick={revealStartupDiagnostics}
          />
        </RibbonGroup>
      </AdaptiveGroups>
    </div>
  );
}
