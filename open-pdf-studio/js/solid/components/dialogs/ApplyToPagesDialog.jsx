import { createSignal, Show } from 'solid-js';
import Dialog from '../Dialog.jsx';
import { closeDialog, showMessage } from '../../stores/dialogStore.js';
import { parsePageRange } from '../../../pdf/exporter.js';
import { useTranslation } from '../../../i18n/useTranslation.js';

// Apply to Pages (#1471): put a copy of the selected annotation(s) on other
// pages, at the same place from the top-left corner. One undo step.
// data: { totalPages, currentPage, ids }
export default function ApplyToPagesDialog(props) {
  const { t } = useTranslation('dialogs');
  const { t: tCommon } = useTranslation('common');
  const totalPages = props.data?.totalPages || 1;
  const currentPage = props.data?.currentPage || 1;

  const [alles, setAlles] = createSignal(true);
  const [bereik, setBereik] = createSignal('');
  const [zelfdeFormaat, setZelfdeFormaat] = createSignal(false);
  const [bezig, setBezig] = createSignal(false);

  const close = () => closeDialog('apply-to-pages');

  const toepassen = async () => {
    let paginas = [];
    if (!alles()) {
      paginas = parsePageRange(bereik(), totalPages).filter((p) => p !== currentPage);
      if (!paginas.length) {
        showMessage(tCommon('invalidPageRange'));
        return;
      }
    }
    setBezig(true);
    try {
      const { pasToeOpPaginas } = await import('../../../annotations/toepassen-op-paginas-app.js');
      const r = await pasToeOpPaginas({ alles: alles(), paginas, alleenZelfdeFormaat: zelfdeFormaat(), ids: props.data?.ids || null });
      close();
      const regels = [];
      if (r.weggelaten) regels.push(t('applyToPages.left', { count: r.weggelaten }));
      if (r.overgeslagen.length) regels.push(t('applyToPages.skipped', { pages: r.overgeslagen.join(', ') }));
      if (!r.ok && !regels.length) regels.push(t('applyToPages.nothing'));
      if (regels.length) showMessage(regels.join('\n'));
    } finally {
      setBezig(false);
    }
  };

  const footer = (
    <>
      <div></div>
      <div class="extract-pages-footer-right">
        <button class="pref-btn pref-btn-primary" id="apply-to-pages-ok" disabled={bezig()} onClick={toepassen}>{t('applyToPages.apply')}</button>
        <button class="pref-btn pref-btn-secondary" onClick={close}>{tCommon('cancel')}</button>
      </div>
    </>
  );

  return (
    <Dialog
      title={t('applyToPages.title')}
      overlayClass="extract-pages-overlay"
      dialogClass="extract-pages-dialog"
      headerClass="extract-pages-header"
      bodyClass="extract-pages-content"
      footerClass="extract-pages-footer"
      onClose={close}
      footer={footer}
    >
      <div class="extract-pages-form">
        <div class="extract-pages-row extract-pages-checkbox-row">
          <label class="extract-pages-checkbox-label">
            <input type="radio" name="apply-to-pages-mode" id="apply-to-pages-all" checked={alles()} onChange={() => setAlles(true)} /> {t('applyToPages.allPages')}
          </label>
        </div>
        <div class="extract-pages-row extract-pages-checkbox-row">
          <label class="extract-pages-checkbox-label">
            <input type="radio" name="apply-to-pages-mode" id="apply-to-pages-range-mode" checked={!alles()} onChange={() => setAlles(false)} /> {t('applyToPages.pageRange')}
          </label>
        </div>
        <div class="extract-pages-row">
          <input
            type="text"
            id="apply-to-pages-range"
            class="extract-pages-input-wide"
            placeholder={t('extractPages.placeholder')}
            disabled={alles()}
            value={bereik()}
            onInput={(e) => setBereik(e.target.value)}
          />
        </div>
        <div class="extract-pages-row extract-pages-info">
          {t('applyToPages.currentExcluded', { page: currentPage })}
        </div>
        <div class="extract-pages-row extract-pages-checkbox-row">
          <label class="extract-pages-checkbox-label">
            <input type="checkbox" id="apply-to-pages-same-size" checked={zelfdeFormaat()} onChange={(e) => setZelfdeFormaat(e.target.checked)} /> {t('applyToPages.sameSizeOnly')}
          </label>
        </div>
      </div>
    </Dialog>
  );
}
