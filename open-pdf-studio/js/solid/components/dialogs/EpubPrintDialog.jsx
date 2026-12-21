import { createSignal, Show } from 'solid-js';
import Dialog from '../Dialog.jsx';
import { closeDialog, showMessage } from '../../stores/dialogStore.js';
import { useTranslation } from '../../../i18n/useTranslation.js';
import { getActiveDocument } from '../../../core/state.js';

// Afdrukken van een EPUB-boek (js/epub/epub-druk-bouw.js): hele boek, dit
// hoofdstuk of een reeks; met of zonder markeringen en notities; marges.
export default function EpubPrintDialog() {
  const { t } = useTranslation('dialogs');
  const { t: tCommon } = useTranslation('common');
  const doc = getActiveDocument();
  const totaal = doc?.epub?.hoofdstukken || 1;

  const [bereik, setBereik] = createSignal('boek');
  const [van, setVan] = createSignal(1);
  const [tot, setTot] = createSignal(totaal);
  const [aantekeningen, setAantekeningen] = createSignal(true);
  const [marge, setMarge] = createSignal('normaal');
  const [bezig, setBezig] = createSignal(null); // { n, totaal }
  let geannuleerd = false;

  const close = () => { geannuleerd = true; closeDialog('epub-print'); };

  const afdrukken = async () => {
    if (bezig()) return;
    geannuleerd = false;
    setBezig({ n: 0, totaal: 1 });
    try {
      const bouw = await import('../../../epub/epub-druk-bouw.js');
      const bron = await bouw.bouwDrukBron(doc, {
        bereik: bereik(), van: Number(van()), tot: Number(tot()), aantekeningen: aantekeningen(), marge: marge(),
      }, { voortgang: (n, tot2) => setBezig({ n, totaal: tot2 }), geannuleerd: () => geannuleerd });
      if (!bron) return;
      closeDialog('epub-print');
      await bouw.drukAf(bron);
    } catch (e) {
      console.error('[epub] afdrukken:', e);
      setBezig(null);
      showMessage(t('epub.printFailed', { error: e?.message || String(e) }));
    }
  };

  const footer = (
    <>
      <div>
        <Show when={bezig()}>
          <span class="epub-druk-voortgang">{t('epub.printPreparing', { n: bezig().n, total: bezig().totaal })}</span>
        </Show>
      </div>
      <div class="crop-margins-footer-right">
        <button class="pref-btn pref-btn-primary" disabled={!!bezig()} onClick={afdrukken}>{t('epub.printButton')}</button>
        <button class="pref-btn pref-btn-secondary" onClick={close}>{tCommon('cancel')}</button>
      </div>
    </>
  );

  return (
    <Dialog
      title={t('epub.printTitle')}
      overlayClass="crop-margins-overlay"
      dialogClass="crop-margins-dialog epub-print-dialog"
      headerClass="crop-margins-header"
      bodyClass="crop-margins-content"
      footerClass="crop-margins-footer"
      onClose={close}
      footer={footer}
    >
      <div class="crop-margins-form">
        <div class="crop-margins-info">{t('epub.printRange')}</div>
        <label class="crop-margins-row"><input type="radio" name="epub-bereik" value="boek" checked={bereik() === 'boek'} onChange={() => setBereik('boek')} /> {t('epub.printWholeBook')}</label>
        <label class="crop-margins-row"><input type="radio" name="epub-bereik" value="hoofdstuk" checked={bereik() === 'hoofdstuk'} onChange={() => setBereik('hoofdstuk')} /> {t('epub.printChapter')}</label>
        <div class="crop-margins-row">
          <label><input type="radio" name="epub-bereik" value="reeks" checked={bereik() === 'reeks'} onChange={() => setBereik('reeks')} /> {t('epub.printChapters')}</label>
          <input type="text" inputmode="decimal" data-getal class="crop-margins-input epub-druk-van" value={van()} disabled={bereik() !== 'reeks'} onInput={(e) => setVan(e.currentTarget.value)} style={{ width: '60px' }} />
          <span>{t('epub.printTo')}</span>
          <input type="text" inputmode="decimal" data-getal class="crop-margins-input epub-druk-tot" value={tot()} disabled={bereik() !== 'reeks'} onInput={(e) => setTot(e.currentTarget.value)} style={{ width: '60px' }} />
        </div>
        <label class="crop-margins-row"><input type="checkbox" class="epub-druk-aantekeningen" checked={aantekeningen()} onChange={(e) => setAantekeningen(e.currentTarget.checked)} /> {t('epub.printAnnotations')}</label>
        <div class="crop-margins-row">
          <label class="crop-margins-label">{t('epub.printMargins')}</label>
          <select class="epub-druk-marge" value={marge()} onChange={(e) => setMarge(e.currentTarget.value)}>
            <option value="normaal">{t('epub.marginNormal')}</option>
            <option value="smal">{t('epub.marginNarrow')}</option>
          </select>
        </div>
      </div>
    </Dialog>
  );
}
