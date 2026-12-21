import { createSignal, onMount, Show } from 'solid-js';
import Dialog from '../Dialog.jsx';
import { closeDialog, showMessage } from '../../stores/dialogStore.js';
import { useTranslation } from '../../../i18n/useTranslation.js';
import { getActiveDocument } from '../../../core/state.js';
import { parsePageRange } from '../../../pdf/exporter.js';

// "Opslaan als EPUB" (js/epub/pdf-naar-epub.js): paginabereik, afbeeldingen
// uit de pagina's meenemen, en voor een scan of tekening zonder tekst één
// afbeelding per pagina. Zegt het wanneer er geen tekst gevonden is.
export default function EpubExportDialog(props) {
  const { t } = useTranslation('dialogs');
  const { t: tCommon } = useTranslation('common');
  const doc = props.data?.doc || getActiveDocument();
  const totaal = doc?.pdfDoc?.numPages || 1;

  const [alle, setAlle] = createSignal(true);
  const [bereik, setBereik] = createSignal('');
  const [afbeeldingen, setAfbeeldingen] = createSignal(true);
  const [eenPerPagina, setEenPerPagina] = createSignal(false);
  const [geenTekst, setGeenTekst] = createSignal(false);

  const close = () => closeDialog('epub-export');

  onMount(async () => {
    try {
      const { heeftPdfTekst } = await import('../../../epub/pdf-naar-epub.js');
      if (!(await heeftPdfTekst(doc.pdfDoc))) { setGeenTekst(true); setEenPerPagina(true); }
    } catch { /* geen controle mogelijk: het venster werkt gewoon */ }
  });

  const zet = async () => {
    const paginas = alle() ? Array.from({ length: totaal }, (_, i) => i + 1) : parsePageRange(bereik(), totaal);
    if (!paginas.length) { showMessage(t('epub.exportInvalidRange')); return; }
    close();
    const { exportEpub } = await import('../../../epub/pdf-naar-epub.js');
    await exportEpub({ pages: paginas, afbeeldingen: afbeeldingen(), eenBeeldPerPagina: eenPerPagina(), doc });
  };

  const footer = (
    <>
      <div></div>
      <div class="crop-margins-footer-right">
        <button class="pref-btn pref-btn-primary epub-export-ok" onClick={zet}>{t('epub.exportConvert')}</button>
        <button class="pref-btn pref-btn-secondary" onClick={close}>{tCommon('cancel')}</button>
      </div>
    </>
  );

  return (
    <Dialog
      title={t('epub.exportTitle')}
      overlayClass="crop-margins-overlay"
      dialogClass="crop-margins-dialog epub-export-dialog"
      headerClass="crop-margins-header"
      bodyClass="crop-margins-content"
      footerClass="crop-margins-footer"
      onClose={close}
      footer={footer}
    >
      <div class="crop-margins-form">
        <Show when={geenTekst()}>
          <div class="crop-margins-info epub-export-geen-tekst">{t('epub.exportNoText')}</div>
        </Show>
        <div class="crop-margins-info">{t('epub.exportPages')}</div>
        <label class="crop-margins-row"><input type="radio" name="epub-export-paginas" checked={alle()} onChange={() => setAlle(true)} /> {t('epub.exportAllPages')}</label>
        <div class="crop-margins-row">
          <label><input type="radio" name="epub-export-paginas" checked={!alle()} onChange={() => setAlle(false)} /> {t('epub.exportRange')}</label>
          <input type="text" class="crop-margins-input epub-export-bereik" value={bereik()} disabled={alle()} placeholder="1-5, 8" onInput={(e) => setBereik(e.currentTarget.value)} />
        </div>
        <label class="crop-margins-row"><input type="checkbox" class="epub-export-afbeeldingen" checked={afbeeldingen()} disabled={eenPerPagina()} onChange={(e) => setAfbeeldingen(e.currentTarget.checked)} /> {t('epub.exportKeepImages')}</label>
        <label class="crop-margins-row"><input type="checkbox" class="epub-export-een-per-pagina" checked={eenPerPagina()} onChange={(e) => setEenPerPagina(e.currentTarget.checked)} /> {t('epub.exportOnePerPage')}</label>
        <div class="crop-margins-info">{t('epub.exportOnePerPageHint')}</div>
      </div>
    </Dialog>
  );
}
