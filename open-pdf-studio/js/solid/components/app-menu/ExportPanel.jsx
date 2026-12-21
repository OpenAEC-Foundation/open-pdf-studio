import { createSignal, For, Show } from 'solid-js';
import { closeAppMenu } from '../../stores/appMenuStore.js';
import { state, getActiveDocument } from '../../../core/state.js';
import { exportAsImages, exportAsRasterPdf, parsePageRange } from '../../../pdf/exporter.js';
import { exportAsPdfX } from '../../../pdf/pdfx-export.js';
import { useTranslation } from '../../../i18n/useTranslation.js';
import { showMessage, openDialog } from '../../stores/dialogStore.js';
import { isTauri, invoke, openFileDialog, isNietInBrowser } from '../../../core/platform.js';
import { knopUitInBrowser, meldingTekst } from '../../../core/webfuncties.js';
import { heeftBeveiligdeInhoud } from '../../../pdf/wachtwoord-pdf.js';
import { opslaanAlsIfcx } from '../../../pdf/ifcx-opslaan.js';
import { savePreferences } from '../../../core/preferences.js';
import {
  herstelPdfxInstellingen, listCmykProfiles, inspectCmykProfile, profileErrorMessage, INTENTS,
} from '../../../pdf/pdfx-cmyk.js';
import i18next from '../../../i18n/config.js';

// Exports naar bewerkbare kantoorbestanden (office-export.js).
const OFFICE_CARDS = [
  { type: 'odt', title: 'exportPanel.exportOdt', desc: 'exportPanel.exportOdtDesc' },
  { type: 'docx', title: 'exportPanel.exportDocx', desc: 'exportPanel.exportDocxDesc' },
  { type: 'xlsx', title: 'exportPanel.exportExcel', desc: 'exportPanel.exportExcelDesc' },
];

// Waarden in de profielkeuzelijst die geen pad zijn.
const SRGB = 'srgb';
const KIES_BESTAND = '__browse__';

export default function ExportPanel() {
  const { t } = useTranslation('appMenu');
  const { t: tCommon } = useTranslation('common');
  const [exportType, setExportType] = createSignal('images');
  const [showOptions, setShowOptions] = createSignal(false);
  const [pageRange, setPageRange] = createSignal('all');
  const [customPages, setCustomPages] = createSignal('');
  const [format, setFormat] = createSignal('png');
  const [quality, setQuality] = createSignal(92);
  const [dpi, setDpi] = createSignal(150);
  const [includeImages, setIncludeImages] = createSignal(false);
  const [includeAnnotations, setIncludeAnnotations] = createSignal(true);
  const [decimal, setDecimal] = createSignal((i18next.language || '').startsWith('nl') ? ',' : '.');
  const office = () => OFFICE_CARDS.some(card => card.type === exportType());
  const [pdfxConformance, setPdfxConformance] = createSignal('X-3');
  // Uitvoerprofiel voor PDF/X (#422): null = sRGB zonder omzetting, anders
  // { path, name } van een CMYK-drukprofiel. De laatste keuze staat in de
  // voorkeuren.
  const pdfxOnthouden = herstelPdfxInstellingen(state.preferences?.pdfxSettings);
  const [pdfxProfile, setPdfxProfile] = createSignal(
    pdfxOnthouden.profilePath ? { path: pdfxOnthouden.profilePath, name: pdfxOnthouden.profileName } : null,
  );
  const [pdfxIntent, setPdfxIntent] = createSignal(pdfxOnthouden.intent);
  const [systemProfiles, setSystemProfiles] = createSignal([]);
  const [profilesLoaded, setProfilesLoaded] = createSignal(false);
  // De systeemlijst plus een eerder of zelf gekozen profiel dat er niet in staat.
  const profileOptions = () => {
    const list = systemProfiles();
    const chosen = pdfxProfile();
    return chosen && !list.some((p) => p.path === chosen.path) ? [...list, chosen] : list;
  };
  const profileValue = () => pdfxProfile()?.path ?? SRGB;
  // PDF/X en CAD-uitvoer lopen over de Rust-kant en bestaan in de webversie
  // niet; ze gaven daar stil `false` terug (#456).
  const uit = (id) => knopUitInBrowser(id, isTauri());
  const meld = (naam) => meldingTekst(i18next.t.bind(i18next), naam);

  const handleExportXFDF = async () => {
    closeAppMenu();
    const { exportXFDFToFile } = await import('../../../annotations/xfdf.js');
    exportXFDFToFile();
  };

  const handleExportBCF = async () => {
    closeAppMenu();
    const { exportBcfToFile } = await import('../../../bcf/bcf-ui.js');
    exportBcfToFile();
  };

  // DXF/DWG (#400): eigen venster met lagen, gebied en schaal.
  const handleExportCad = () => {
    const doc = getActiveDocument();
    if (!doc?.pdfDoc) {
      showMessage(tCommon('noDocumentOpen'));
      return;
    }
    closeAppMenu();
    openDialog('cad-export');
  };

  // IFCX (#876, beta): own dialog with pages and content options.
  // EPUB: een boek dat meebeweegt met het venster (js/epub/pdf-naar-epub.js).
  const handleExportEpub = () => {
    const doc = getActiveDocument();
    if (!doc?.pdfDoc) {
      showMessage(tCommon('noDocumentOpen'));
      return;
    }
    closeAppMenu();
    openDialog('epub-export', { doc });
  };

  const handleExportIfcx = async () => {
    if (await opslaanAlsIfcx()) closeAppMenu();
  };

  const loadProfiles = async () => {
    if (profilesLoaded()) return;
    try {
      setSystemProfiles(await listCmykProfiles(invoke));
    } catch (e) {
      if (!isNietInBrowser(e)) console.warn('CMYK profiles could not be listed:', e);
    }
    setProfilesLoaded(true);
  };

  const handleProfileChange = async (e) => {
    const value = e.target.value;
    if (value === SRGB) {
      setPdfxProfile(null);
      return;
    }
    if (value !== KIES_BESTAND) {
      const found = profileOptions().find((p) => p.path === value);
      if (found) setPdfxProfile(found);
      return;
    }
    // "Bestand kiezen…" is geen keuze op zich: de lijst toont de vorige keuze
    // tot er een geldig profiel is gekozen.
    e.target.value = profileValue();
    const path = await openFileDialog(['icc', 'icm']);
    if (!path || Array.isArray(path)) return;
    try {
      setPdfxProfile(await inspectCmykProfile(invoke, path));
    } catch (err) {
      if (isNietInBrowser(err)) return;
      const file = String(path).split(/[\\/]/).pop();
      showMessage(profileErrorMessage(i18next.t.bind(i18next), String(err), file));
    }
  };

  // Gevlakte kopie om te delen: annotaties worden deel van de pagina.
  const handleFlattenedCopy = async () => {
    const doc = getActiveDocument();
    if (!doc?.pdfDoc) {
      showMessage(tCommon('noDocumentOpen'));
      return;
    }
    closeAppMenu();
    const { maakGevlakteKopie } = await import('../../../pdf/flattened-copy.js');
    const r = await maakGevlakteKopie();
    if (!r.ok && r.reden === 'doel-is-geopend') showMessage(i18next.t('dialogs:print.targetIsOpenFile'));
  };

  // Documentbeveiliging (#378): wachtwoorden en rechten; geldt bij opslaan.
  const handleProtect = () => {
    closeAppMenu();
    import('../../../ui/chrome/dialogs.js').then((m) => m.showSecurityDialog());
  };

  const handleCardClick = (type) => {
    setExportType(type);
    setShowOptions(true);
    setPageRange('all');
    setCustomPages('');
    setFormat('png');
    setQuality(92);
    setDpi(type === 'raster' ? 300 : 150);
    if (type === 'pdfx') loadProfiles();
  };

  const handleExport = async () => {
    const doc = getActiveDocument();
    if (!doc?.pdfDoc) {
      showMessage(tCommon('noDocumentOpen'));
      return;
    }

    const totalPages = doc.pdfDoc.numPages;
    let pages;

    if (pageRange() === 'current') {
      pages = [doc?.currentPage || 1];
    } else if (pageRange() === 'custom') {
      pages = parsePageRange(customPages(), totalPages);
      if (pages.length === 0) {
        showMessage(tCommon('invalidPageRange'));
        return;
      }
    } else {
      pages = [];
      for (let i = 1; i <= totalPages; i++) pages.push(i);
    }

    closeAppMenu();

    if (office()) {
      const { exportOffice } = await import('../../../pdf/office-export.js');
      await exportOffice({ format: exportType(), pages, includeImages: includeImages(), decimal: decimal(), doc });
    } else if (exportType() === 'pdfx') {
      const profile = pdfxProfile();
      state.preferences.pdfxSettings = {
        profilePath: profile?.path ?? null,
        profileName: profile?.name ?? '',
        intent: pdfxIntent(),
      };
      savePreferences();
      await exportAsPdfX({ conformance: pdfxConformance(), profilePath: profile?.path ?? null, intent: pdfxIntent() });
    } else if (exportType() === 'raster') {
      await exportAsRasterPdf({ dpi: dpi(), pages, doc });
    } else {
      await exportAsImages({ format: format(), quality: quality() / 100, dpi: dpi(), pages, includeAnnotations: includeAnnotations(), doc });
    }
  };

  return (
    <div class="bs-export-panel">
      <h2 class="bs-export-title">{t('exportPanel.title')}</h2>

      <div class="bs-export-cards">
        {OFFICE_CARDS.map(({ type, title, desc }) => (
          <button type="button" class={`bs-export-card${showOptions() && exportType() === type ? ' active' : ''}`} onClick={() => handleCardClick(type)}>
            <div class="bs-export-card-icon" aria-hidden="true"><strong>{type.toUpperCase()}</strong></div>
            <div class="bs-export-card-info">
              <h3>{t(title)}</h3>
              <p>{t(desc)}</p>
            </div>
          </button>
        ))}

        <div class={`bs-export-card${showOptions() && exportType() === 'images' ? ' active' : ''}`} onClick={() => handleCardClick('images')}>
          <div class="bs-export-card-icon">
            <svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">
              <rect x="3" y="3" width="18" height="18" rx="2" ry="2"/>
              <circle cx="8.5" cy="8.5" r="1.5"/>
              <polyline points="21 15 16 10 5 21"/>
            </svg>
          </div>
          <div class="bs-export-card-info">
            <h3>{t('exportPanel.exportImages')}</h3>
            <p>{t('exportPanel.exportImagesDesc')}</p>
          </div>
        </div>

        <div class={`bs-export-card${showOptions() && exportType() === 'raster' ? ' active' : ''}`} onClick={() => handleCardClick('raster')}>
          <div class="bs-export-card-icon">
            <svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">
              <path d="M14 2H6a2 2 0 00-2 2v16a2 2 0 002 2h12a2 2 0 002-2V8z"/>
              <path d="M14 2v6h6"/>
              <rect x="8" y="13" width="8" height="5" rx="0"/>
            </svg>
          </div>
          <div class="bs-export-card-info">
            <h3>{t('exportPanel.exportRaster')}</h3>
            <p>{t('exportPanel.exportRasterDesc')}</p>
          </div>
        </div>

        <div class="bs-export-card" id="export-epub" onClick={handleExportEpub}>
          <div class="bs-export-card-icon" aria-hidden="true"><strong>EPUB</strong></div>
          <div class="bs-export-card-info">
            <h3>{t('exportPanel.exportEpub')}</h3>
            <p>{t('exportPanel.exportEpubDesc')}</p>
          </div>
        </div>

        <div class="bs-export-card" onClick={handleFlattenedCopy}>
          <div class="bs-export-card-icon">
            <svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">
              <path d="M14 2H6a2 2 0 00-2 2v16a2 2 0 002 2h12a2 2 0 002-2V8z"/>
              <path d="M14 2v6h6"/>
              <path d="M8 17l3-6 3 4 2-3"/>
            </svg>
          </div>
          <div class="bs-export-card-info">
            <h3>{t('exportPanel.exportFlat')}</h3>
            <p>{t('exportPanel.exportFlatDesc')}</p>
          </div>
        </div>

        <div class={`bs-export-card${uit('export-protect') ? ' geen-webvariant' : ''}`}
          title={uit('export-protect') ? meld(t('exportPanel.protect')) : undefined}
          onClick={() => { if (!uit('export-protect')) handleProtect(); }}>
          <div class="bs-export-card-icon">
            <svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">
              <rect x="5" y="11" width="14" height="10" rx="1"/>
              <path d="M8 11V7a4 4 0 018 0v4"/>
            </svg>
          </div>
          <div class="bs-export-card-info">
            <h3>{t('exportPanel.protect')}</h3>
            <p>{t('exportPanel.protectDesc')}</p>
          </div>
        </div>

        <div class={`bs-export-card${showOptions() && exportType() === 'pdfx' ? ' active' : ''}${uit('export-pdfx') ? ' geen-webvariant' : ''}`}
          title={uit('export-pdfx') ? meld(t('exportPanel.exportPdfx')) : undefined}
          onClick={() => { if (!uit('export-pdfx')) handleCardClick('pdfx'); }}>
          <div class="bs-export-card-icon">
            <svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">
              <path d="M14 2H6a2 2 0 00-2 2v16a2 2 0 002 2h12a2 2 0 002-2V8z"/>
              <path d="M14 2v6h6"/>
              <path d="M7 13h2v5H7z"/>
              <path d="M11 13h1.5a1.5 1.5 0 010 3H11z"/>
              <path d="M15 13l2 5M17 13l-2 5"/>
            </svg>
          </div>
          <div class="bs-export-card-info">
            <h3>{t('exportPanel.exportPdfx')}</h3>
            <p>{t('exportPanel.exportPdfxDesc')}</p>
          </div>
        </div>

        <div class={`bs-export-card${uit('export-cad') ? ' geen-webvariant' : ''}`}
          title={uit('export-cad') ? meld(t('exportPanel.exportCad')) : undefined}
          onClick={() => { if (!uit('export-cad')) handleExportCad(); }}>
          <div class="bs-export-card-icon">
            <svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">
              <path d="M14 2H6a2 2 0 00-2 2v16a2 2 0 002 2h12a2 2 0 002-2V8z"/>
              <path d="M14 2v6h6"/>
              <path d="M7 18l3-5 2 3 2-4 3 6z"/>
            </svg>
          </div>
          <div class="bs-export-card-info">
            <h3>{t('exportPanel.exportCad')}</h3>
            <p>{t('exportPanel.exportCadDesc')}</p>
          </div>
        </div>

        <div class="bs-export-card" onClick={handleExportIfcx}>
          <div class="bs-export-card-icon">
            <svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">
              <path d="M14 2H6a2 2 0 00-2 2v16a2 2 0 002 2h12a2 2 0 002-2V8z"/>
              <path d="M14 2v6h6"/>
              <path d="M12 11l-4 2.2v4.6l4 2.2 4-2.2v-4.6z"/>
              <path d="M8 13.2l4 2.2 4-2.2M12 15.4V20"/>
            </svg>
          </div>
          <div class="bs-export-card-info">
            <h3>{t('exportPanel.exportIfcx')}</h3>
            <p>{t('exportPanel.exportIfcxDesc')}</p>
          </div>
        </div>

        <div class="bs-export-card" onClick={handleExportXFDF}>
          <div class="bs-export-card-icon">
            <svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">
              <path d="M14 2H6a2 2 0 00-2 2v16a2 2 0 002 2h12a2 2 0 002-2V8z"/>
              <path d="M14 2v6h6"/>
              <path d="M8 13l2.5 3L8 19"/>
              <path d="M16 13l-2.5 3L16 19"/>
            </svg>
          </div>
          <div class="bs-export-card-info">
            <h3>{t('exportPanel.exportXfdf')}</h3>
            <p>{t('exportPanel.exportXfdfDesc')}</p>
          </div>
        </div>

        <div class="bs-export-card" onClick={handleExportBCF}>
          <div class="bs-export-card-icon">
            <svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">
              <path d="M14 2H6a2 2 0 00-2 2v16a2 2 0 002 2h12a2 2 0 002-2V8z"/>
              <path d="M14 2v6h6"/>
              <circle cx="10" cy="14" r="2"/>
              <path d="M14 13v4"/>
            </svg>
          </div>
          <div class="bs-export-card-info">
            <h3>{t('exportPanel.exportBcf')}</h3>
            <p>{t('exportPanel.exportBcfDesc')}</p>
          </div>
        </div>
      </div>

      <Show when={showOptions()}>
        <div class="bs-export-options">
          <h3 class="bs-export-options-title">
            {office() ? t('exportPanel.officeOptions')
              : exportType() === 'pdfx' ? t('exportPanel.pdfxOptions')
              : exportType() === 'raster' ? t('exportPanel.rasterOptions')
              : t('exportPanel.imageOptions')}
          </h3>

          <Show when={exportType() !== 'pdfx'}>
          <div class="bs-export-option-group">
            <label class="bs-export-option-label">{t('exportPanel.pageRange')}</label>
            <div class="bs-export-radio-group">
              <label class="bs-export-radio">
                <input type="radio" name="bs-export-page-range" value="all" checked={pageRange() === 'all'} onChange={() => setPageRange('all')} /> {t('exportPanel.allPages')}
              </label>
              <label class="bs-export-radio">
                <input type="radio" name="bs-export-page-range" value="current" checked={pageRange() === 'current'} onChange={() => setPageRange('current')} /> {t('exportPanel.currentPage')}
              </label>
              <label class="bs-export-radio">
                <input type="radio" name="bs-export-page-range" value="custom" checked={pageRange() === 'custom'} onChange={() => setPageRange('custom')} /> {t('exportPanel.customRange')}
              </label>
            </div>
            <input
              type="text"
              class="bs-export-input"
              placeholder={t('exportPanel.rangePlaceholder')}
              disabled={pageRange() !== 'custom'}
              value={customPages()}
              onInput={(e) => setCustomPages(e.target.value)}
            />
          </div>
          </Show>

          <Show when={office()}>
            <p class="bs-export-note">{t('exportPanel.officeNote')}</p>
          </Show>
          <Show when={exportType() === 'odt' || exportType() === 'docx'}>
            <label class="bs-export-radio"><input type="checkbox" checked={includeImages()} onChange={e => setIncludeImages(e.target.checked)} /> {t('exportPanel.officeImages')}</label>
          </Show>
          <Show when={exportType() === 'xlsx'}>
            <div class="bs-export-option-group">
              <label class="bs-export-option-label">{t('exportPanel.officeDecimal')}</label>
              <select class="bs-export-select" value={decimal()} onChange={e => setDecimal(e.target.value)}>
                <option value=",">1.234,56</option><option value=".">1,234.56</option>
              </select>
            </div>
          </Show>
          <Show when={exportType() === 'pdfx'}>
            <div class="bs-export-option-group">
              <label class="bs-export-option-label">{t('exportPanel.pdfxConformance')}</label>
              <select class="bs-export-select" value={pdfxConformance()} onChange={(e) => setPdfxConformance(e.target.value)}>
                <option value="X-3">PDF/X-3:2002</option>
                <option value="X-4">PDF/X-4</option>
              </select>
            </div>
            <div class="bs-export-option-group">
              <label class="bs-export-option-label">{t('pdfxCmyk.profile')}</label>
              <select class="bs-export-select" value={profileValue()} onChange={handleProfileChange}>
                <option value={SRGB}>{t('pdfxCmyk.srgb')}</option>
                <For each={profileOptions()}>
                  {(p) => <option value={p.path} title={p.path}>{p.name}</option>}
                </For>
                <Show when={profilesLoaded() && systemProfiles().length === 0}>
                  <option value="" disabled>{t('pdfxCmyk.noneFound')}</option>
                </Show>
                <option value={KIES_BESTAND}>{t('pdfxCmyk.browse')}</option>
              </select>
              <p class="bs-export-note">{t('pdfxCmyk.help')}</p>
            </div>
            <Show when={pdfxProfile()}>
              <div class="bs-export-option-group">
                <label class="bs-export-option-label">{t('pdfxCmyk.intent')}</label>
                <select class="bs-export-select" value={pdfxIntent()} onChange={(e) => setPdfxIntent(e.target.value)}>
                  <For each={INTENTS}>
                    {(intent) => (
                      <option value={intent}>
                        {t(intent === 'perceptual' ? 'pdfxCmyk.intentPerceptual' : 'pdfxCmyk.intentRelative')}
                      </option>
                    )}
                  </For>
                </select>
              </div>
            </Show>
            <p class="bs-export-note">{t('exportPanel.pdfxNote')}</p>
          </Show>

          <Show when={exportType() === 'images'}>
            <div class="bs-export-option-group">
              <label class="bs-export-option-label">{t('exportPanel.format')}</label>
              <select class="bs-export-select" value={format()} onChange={(e) => setFormat(e.target.value)}>
                <option value="png">PNG</option>
                <option value="jpeg">JPEG</option>
                <option value="tiff">TIFF</option>
              </select>
            </div>
          </Show>

          <Show when={exportType() === 'images' && format() === 'jpeg'}>
            <div class="bs-export-option-group">
              <label class="bs-export-option-label">{t('exportPanel.jpegQuality')}</label>
              <div class="bs-export-range-row">
                <input type="range" min="10" max="100" value={quality()} class="bs-export-range" onInput={(e) => setQuality(parseInt(e.target.value))} />
                <span class="bs-export-range-value">{quality()}%</span>
              </div>
            </div>
          </Show>

          <Show when={exportType() === 'images'}>
            <label class="bs-export-radio"><input type="checkbox" checked={includeAnnotations()} onChange={e => setIncludeAnnotations(e.target.checked)} /> {t('exportPanel.imageAnnotations')}</label>
          </Show>

          <Show when={exportType() === 'images' || exportType() === 'raster'}>
          <div class="bs-export-option-group">
            <label class="bs-export-option-label">{t('exportPanel.resolution')}</label>
            <select class="bs-export-select" value={dpi()} onChange={(e) => setDpi(parseInt(e.target.value))}>
              <option value="72">{t('exportPanel.dpi72')}</option>
              <option value="150">{t('exportPanel.dpi150')}</option>
              <option value="300">{t('exportPanel.dpi300')}</option>
              <option value="600">{t('exportPanel.dpi600')}</option>
            </select>
          </div>
          </Show>

          <button class="bs-export-btn" onClick={handleExport}>{tCommon('export')}</button>
        </div>
      </Show>
    </div>
  );
}
