import Dialog from '../Dialog.jsx';
import { createSignal } from 'solid-js';
import { closeDialog } from '../../stores/dialogStore.js';
import { useTranslation } from '../../../i18n/useTranslation.js';
import { getActiveDocument } from '../../../core/state.js';

// "Opslaan als PDF" voor een EPUB-boek (js/epub/epub-naar-pdf.js): papier,
// marges en markeringen/notities. Zegt wat er niet meekomt.
export default function EpubPdfDialog(props) {
  const { t } = useTranslation('dialogs');
  const { t: tCommon } = useTranslation('common');
  const doc = getActiveDocument();
  const [papier, setPapier] = createSignal('A4');
  const [marge, setMarge] = createSignal('normaal');
  const [aantekeningen, setAantekeningen] = createSignal(true);
  const close = () => closeDialog('epub-pdf');

  const zet = async () => {
    close();
    const { exportBoekAlsPdf } = await import('../../../epub/epub-naar-pdf.js');
    await exportBoekAlsPdf({ doc, papier: papier(), marge: marge(), aantekeningen: aantekeningen(), pad: props.data?.pad || null });
  };

  const footer = (
    <>
      <div></div>
      <div class="crop-margins-footer-right">
        <button class="pref-btn pref-btn-primary epub-pdf-ok" onClick={zet}>{t('epub.toPdfConvert')}</button>
        <button class="pref-btn pref-btn-secondary" onClick={close}>{tCommon('cancel')}</button>
      </div>
    </>
  );

  return (
    <Dialog
      title={t('epub.toPdfTitle')}
      overlayClass="crop-margins-overlay"
      dialogClass="crop-margins-dialog epub-pdf-dialog"
      headerClass="crop-margins-header"
      bodyClass="crop-margins-content"
      footerClass="crop-margins-footer"
      onClose={close}
      footer={footer}
    >
      <div class="crop-margins-form">
        <div class="crop-margins-row">
          <label class="crop-margins-label">{t('epub.toPdfPaper')}</label>
          <select class="epub-pdf-papier" value={papier()} onChange={(e) => setPapier(e.currentTarget.value)}>
            <option value="A4">A4</option>
            <option value="Letter">Letter</option>
            <option value="A5">A5</option>
          </select>
        </div>
        <div class="crop-margins-row">
          <label class="crop-margins-label">{t('epub.printMargins')}</label>
          <select class="epub-pdf-marge" value={marge()} onChange={(e) => setMarge(e.currentTarget.value)}>
            <option value="normaal">{t('epub.marginNormal')}</option>
            <option value="smal">{t('epub.marginNarrow')}</option>
          </select>
        </div>
        <label class="crop-margins-row"><input type="checkbox" class="epub-pdf-aantekeningen" checked={aantekeningen()} onChange={(e) => setAantekeningen(e.currentTarget.checked)} /> {t('epub.toPdfAnnotations')}</label>
        <div class="crop-margins-info">{t('epub.toPdfLimits')}</div>
      </div>
    </Dialog>
  );
}
