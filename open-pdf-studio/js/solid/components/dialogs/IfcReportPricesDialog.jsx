import Dialog from '../Dialog.jsx';
import { closeDialog } from '../../stores/dialogStore.js';
import { useTranslation } from '../../../i18n/useTranslation.js';

// The IFC report embeds the PDF. With prices in the document the user chooses
// what goes into it; without prices is the default.
export default function IfcReportPricesDialog(props) {
  const { t } = useTranslation('dialogs');
  const { t: tCommon } = useTranslation('common');
  const kies = (keuze) => {
    closeDialog('ifc-report-prices');
    props.data?.resolve?.(keuze);
  };
  const footer = (
    <div class="message-dialog-footer">
      <button class="pref-btn pref-btn-primary" autofocus onClick={() => kies('without')}>{t('ifcxExport.withoutPrices')}</button>
      <button class="pref-btn pref-btn-secondary" onClick={() => kies('with')}>{t('ifcxExport.withPrices')}</button>
      <button class="pref-btn pref-btn-secondary" onClick={() => kies(null)}>{tCommon('cancel')}</button>
    </div>
  );
  return (
    <Dialog
      title={t('ifcExport.saveTitle')}
      overlayClass="message-dialog-overlay"
      dialogClass="confirm-dialog"
      onClose={() => kies(null)}
      footer={footer}
    >
      <div class="confirm-dialog-body">
        <p class="confirm-dialog-message">{t('ifcxExport.pricesQuestion')}</p>
      </div>
    </Dialog>
  );
}
