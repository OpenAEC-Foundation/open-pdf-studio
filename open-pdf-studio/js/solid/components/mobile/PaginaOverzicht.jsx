import { createMemo, createSignal, For, onCleanup, onMount, Show } from 'solid-js';
import { useTranslation, localizeNumber } from '../../../i18n/useTranslation.js';
import { state } from '../../../core/state.js';
import { goToPage } from '../../../pdf/renderer.js';
import { renderPageOffscreen } from '../../../pdf/exporter.js';
import { isPdfAReadOnly } from '../../../pdf/loader.js';
import { gemerktePaginas } from '../../../mobile/pagina-merken.js';
import { maakMiniatuurRij } from '../../../mobile/miniatuur-rij.js';
import MobielIcoon from './MobielIcoon.jsx';

// Alle pagina's als raster van miniaturen (#1500), met per pagina een
// bladwijzerknop en een filter op de gemerkte pagina's. Alleen de miniaturen
// in de buurt van het beeld bestaan: een tekeningenset van honderden bladen
// past anders niet in het geheugen van een telefoon.
export default function PaginaOverzicht(props) {
  const { t } = useTranslation('common');
  let vak;
  const [alleenGemerkt, setAlleenGemerkt] = createSignal(false);
  const doc = () => state.documents[state.activeDocumentIndex];
  const gemerkt = createMemo(() => new Set(gemerktePaginas(doc())));
  const paginas = createMemo(() => {
    const n = doc()?.pdfDoc?.numPages || 0;
    if (alleenGemerkt()) return [...gemerkt()].filter((p) => p <= n);
    return Array.from({ length: n }, (_, i) => i + 1);
  });

  const rij = maakMiniatuurRij(async (pagina, cel) => {
    const pdf = doc()?.pdfDoc;
    if (!pdf) return null;
    const { width, height } = (await pdf.getPage(pagina)).getViewport({ scale: 1 });
    const px = Math.max(80, cel.clientWidth) * Math.min(2, window.devicePixelRatio || 1);
    return renderPageOffscreen(pagina, px / Math.max(width, height * 0.75));
  });
  const kijker = new IntersectionObserver((lijst) => {
    for (const e of lijst) {
      const pagina = Number(e.target.dataset.page);
      if (e.isIntersecting) {
        rij.vraag(pagina, e.target).then((canvas) => { if (canvas) e.target.replaceChildren(canvas); });
      } else {
        rij.laatVallen(pagina);
        e.target.replaceChildren();
      }
    }
  }, { rootMargin: '600px 0px' });

  onMount(() => {
    vak.querySelector(`[data-cel="${doc()?.currentPage}"]`)?.scrollIntoView({ block: 'center' });
  });
  onCleanup(() => { kijker.disconnect(); rij.stop(); });

  return (
    <div class="mobile-page mobile-overview">
      <div class="mobile-topbar">
        <button class="mobile-topbar-btn" onClick={props.onClose} aria-label={t('close')}>
          <MobielIcoon naam="terug" />
        </button>
        <span class="mobile-page-title">{t('leftPanel.thumbnails', { ns: 'properties' })}</span>
      </div>
      <div class="mobile-segment" role="group">
        <button aria-pressed={!alleenGemerkt()} classList={{ active: !alleenGemerkt() }} onClick={() => setAlleenGemerkt(false)}>
          {t('leftPanel.allPages', { ns: 'properties' })}
        </button>
        <button aria-pressed={alleenGemerkt()} classList={{ active: alleenGemerkt() }} onClick={() => setAlleenGemerkt(true)}>
          {t('mobileMore.bookmarkedPages')} ({localizeNumber(gemerkt().size)})
        </button>
      </div>
      <div class="mobile-page-body" ref={vak}>
        <Show when={paginas().length > 0} fallback={<p class="mobile-page-empty">{t('mobileMore.noBookmarkedPages')}</p>}>
          <div class="mobile-overview-grid">
            <For each={paginas()}>
              {(p) => (
                <div class="mobile-overview-cell" data-cel={p} classList={{ active: doc()?.currentPage === p }}>
                  <button class="mobile-overview-page" onClick={() => { props.onClose(); goToPage(p); }} aria-label={t('symbolSearch.page', { ns: 'dialogs', page: p })}>
                    <span
                      class="mobile-overview-thumb"
                      data-page={p}
                      ref={(el) => { kijker.observe(el); onCleanup(() => { kijker.unobserve(el); rij.laatVallen(p); }); }}
                    />
                  </button>
                  <div class="mobile-overview-foot">
                    <span>{localizeNumber(p)}</span>
                    <button
                      class="mobile-overview-mark"
                      classList={{ active: gemerkt().has(p) }}
                      disabled={isPdfAReadOnly()}
                      aria-pressed={gemerkt().has(p)}
                      aria-label={t('page.addBookmark', { ns: 'context' })}
                      onClick={() => props.onMerk(p)}
                    >
                      <MobielIcoon naam={gemerkt().has(p) ? 'bladwijzerVol' : 'bladwijzer'} maat={20} />
                    </button>
                  </div>
                </div>
              )}
            </For>
          </div>
        </Show>
      </div>
    </div>
  );
}
