import { createSignal, onMount, Show } from 'solid-js';
import { useTranslation } from '../../../i18n/useTranslation.js';
import { mcpStatus } from '../../../core/mcp-koppeling.js';
import { isTauri } from '../../../core/platform.js';
import { meldLegeStart, WEB_SESSIE_SLEUTEL } from '../../../core/sessie-herstel.js';
import { knopUitInBrowser, meldingTekst } from '../../../core/webfuncties.js';
import { LANGUAGES } from '../../../i18n/config.js';
import PrefSelect from './PrefSelect.jsx';
import { normalizeStartupTool } from '../../../core/startup-tool.js';
import { UI_SCALES, normalizeUiScale } from '../../../core/ui-scale.js';
import LanguageSelect from './LanguageSelect.jsx';
import UnitSystemRow from './UnitSystemRow.jsx';
import { openDialog } from '../../stores/dialogStore.js';

export default function GeneralTab(props) {
  const { t } = useTranslation('preferences');
  const { t: tRibbon } = useTranslation('ribbon');
  const { t: tCommon } = useTranslation('common');
  const mcpUit = () => knopUitInBrowser('prefs-mcp', isTauri());
  const p = props.prefs;

  // Status van de AI-koppeling zoals die nu draait (niet zoals ingevuld).
  const [status, setStatus] = createSignal(null);
  onMount(() => { mcpStatus().then(setStatus); });
  const statusTekst = () => {
    const s = status();
    if (!s) return '';
    const adres = s.poort ? `127.0.0.1:${s.poort}` : '';
    if (s.actief && s.bron === 'startvlag') return t('general.aiLinkViaFlag', { adres });
    if (s.actief) return t('general.aiLinkActive', { adres });
    if (s.fout) return t('general.aiLinkError', { fout: s.fout });
    return t('general.aiLinkOff');
  };

  const languageOptions = LANGUAGES.map(lang => ({
    value: lang.code,
    label: lang.code === 'auto' ? 'Auto-detect' : `${lang.englishName} (${lang.name})`
  }));

  const themeOptions = [
    { value: 'default', label: tRibbon('theme.default') },
    { value: 'light', label: tRibbon('theme.light') },
    { value: 'dark', label: tRibbon('theme.dark') },
    { value: 'blue', label: tRibbon('theme.blue') },
    { value: 'amber-navy', label: tRibbon('theme.amberNavy') },
    { value: 'warm-ember', label: tRibbon('theme.warmEmber') },
    { value: 'highContrast', label: tRibbon('theme.highContrast') },
  ];

  return (
    <>
      <fieldset class="pref-fieldset">
        <legend>{t('general.language')}</legend>
        <div class="pref-row">
          <label>{t('general.interfaceLanguage')}</label>
          <LanguageSelect value={p.language[0]} setValue={p.language[1]} options={languageOptions} style={{ width: '220px' }} />
        </div>
      </fieldset>
      {/* Eenheden (#1158): metrisch of voet en inch, voor de hele app. */}
      <fieldset class="pref-fieldset">
        <legend>{t('measurement.units')}</legend>
        <UnitSystemRow prefs={p} id="pref-units" />
      </fieldset>
      <fieldset class="pref-fieldset">
        <legend>{t('general.theme')}</legend>
        <div class="pref-row">
          <label>{t('general.applicationTheme')}</label>
          <PrefSelect value={p.theme[0]} setValue={p.theme[1]} options={themeOptions} style={{ width: '140px' }} />
        </div>
        <div class="pref-row">
          <label>{t('general.interfaceScale')}</label>
          <PrefSelect id="pref-ui-scale" value={() => normalizeUiScale(p.uiScale[0]())}
            setValue={(v) => p.uiScale[1](normalizeUiScale(v))}
            options={UI_SCALES.map(value => ({ value, label: `${value}%` }))} style={{ width: '140px' }} />
        </div>
      </fieldset>
      <fieldset class="pref-fieldset">
        <legend>{t('general.startup')}</legend>
        <div class="pref-row">
          <label for="pref-startup-tool">{t('general.startupTool')}</label>
          <select id="pref-startup-tool" value={normalizeStartupTool(p.startupTool[0]())}
            onChange={e => p.startupTool[1](normalizeStartupTool(e.target.value))}>
            <option value="select">{tRibbon('home.select')}</option>
            <option value="hand">{tRibbon('home.hand')}</option>
          </select>
        </div>
        <div class="pref-row pref-checkbox-row">
          <label class="pref-checkbox-label">
            {/* In de browser bewaart de app geen sessie; een aanvinkbaar vakje
                dat nooit iets doet is erger dan een uitleg (#456). */}
            <input type="checkbox" disabled={!isTauri()}
              checked={p.restoreLastSession[0]()} onChange={e => p.restoreLastSession[1](e.target.checked)} />
            <span>{t('general.restoreLastSession')}</span>
          </label>
        </div>
        {/* Last view per file (#1245). */}
        <div class="pref-row pref-checkbox-row">
          <label class="pref-checkbox-label">
            <input type="checkbox" id="pref-reopen-at-last-view"
              checked={p.reopenAtLastView[0]()} onChange={e => p.reopenAtLastView[1](e.target.checked)} />
            <span>{t('general.reopenAtLastView')}</span>
          </label>
        </div>
        <Show when={isTauri()}>
          <div class="pref-row pref-checkbox-row">
            <label class="pref-checkbox-label">
              <input type="checkbox" id="pref-check-updates"
                checked={p.checkUpdatesOnStartup[0]()} onChange={e => p.checkUpdatesOnStartup[1](e.target.checked)} />
              <span>{t('general.checkUpdatesOnStartup')}</span>
            </label>
          </div>
        </Show>
        <Show when={meldLegeStart({ inTauri: isTauri() })}>
          <div class="pref-row"><span class="pref-hint">{tCommon(WEB_SESSIE_SLEUTEL)}</span></div>
        </Show>
      </fieldset>
      <fieldset class="pref-fieldset">
        <legend>{t('general.screenshot')}</legend>
        <div class="pref-row pref-checkbox-row">
          <label class="pref-checkbox-label">
            <input type="checkbox" checked={p.interceptPrintScreen[0]()} onChange={e => p.interceptPrintScreen[1](e.target.checked)} />
            <span>{t('general.interceptPrintScreen')}</span>
          </label>
        </div>
      </fieldset>
      {/* Incrementeel opslaan (#679): experimenteel, standaard uit. */}
      <fieldset class="pref-fieldset">
        <legend>{t('general.saving')}</legend>
        <div class="pref-row pref-checkbox-row">
          <label class="pref-checkbox-label">
            <input type="checkbox" checked={p.incrementalSave[0]()} onChange={e => p.incrementalSave[1](e.target.checked)} />
            <span>{t('general.incrementalSave')}</span>
          </label>
        </div>
        <div class="pref-row" style={{ color: '#666', 'font-size': '11px' }}>{t('general.incrementalSaveHint')}</div>
      </fieldset>
      {/* De MCP-server draait op de Rust-kant; in de webversie is er niets om
          aan of uit te zetten (#456). */}
      <fieldset class="pref-fieldset" id="prefs-mcp" disabled={mcpUit()}
        title={mcpUit() ? meldingTekst(tCommon, t('general.aiLink')) : undefined}>
        <legend>{t('general.aiLink')}</legend>
        <div class="pref-row pref-checkbox-row">
          <label class="pref-checkbox-label">
            <input type="checkbox" checked={p.mcpEnabled[0]()} onChange={e => p.mcpEnabled[1](e.target.checked)} />
            <span>{t('general.aiLinkAllow')}</span>
          </label>
        </div>
        <div class="pref-row">
          <label>{t('general.aiLinkPort')}</label>
          <input type="text" inputmode="decimal" data-getal min="1024" max="65535" style={{ width: '90px' }}
            value={p.mcpPort[0]()}
            onInput={e => { const n = parseInt(e.target.value, 10); if (n >= 1024 && n <= 65535) p.mcpPort[1](n); }} />
          <span style={{ 'margin-left': '8px', color: '#666' }}>{statusTekst()}</span>
        </div>
        <div class="pref-row" style={{ color: '#666', 'font-size': '11px' }}>{t('general.aiLinkHint')}</div>
      </fieldset>
      <fieldset class="pref-fieldset">
        <legend>{t('general.author')}</legend>
        <div class="pref-row">
          <label>{t('general.defaultAuthorName')}</label>
          <input type="text" value={p.authorName[0]()} onInput={e => p.authorName[1](e.target.value)} />
        </div>
      </fieldset>
      {/* User profile (#1358): all settings, tool sets, layout and shortcuts
          in one file. The window works on the saved settings and stands on
          its own, so it is also in the application menu. */}
      <fieldset class="pref-fieldset">
        <legend>{t('general.profile')}</legend>
        <div class="pref-row" style={{ color: '#666', 'font-size': '11px' }}>{t('general.profileHint')}</div>
        <div class="pref-row">
          <div class="pref-inline-buttons">
            <button type="button" class="pref-btn" id="pref-profile-export"
              onClick={() => openDialog('profile', { mode: 'export' })}>{t('general.profileExport')}</button>
            <button type="button" class="pref-btn" id="pref-profile-import"
              onClick={() => openDialog('profile', { mode: 'import' })}>{t('general.profileImport')}</button>
          </div>
        </div>
      </fieldset>
    </>
  );
}
