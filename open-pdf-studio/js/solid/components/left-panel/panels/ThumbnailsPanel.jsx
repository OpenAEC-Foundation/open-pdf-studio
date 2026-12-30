import { For, Show, onMount, onCleanup, createSignal, createEffect, on } from 'solid-js';
import {
  pageCount, selectAllPages, clearPageSelection, getSelectedPagesArray, formatPageRangeString, setContainerRef,
  setDraggedPage, setDropTarget, activePage,
} from '../../../stores/panels/thumbnailStore.js';
import { activeTab } from '../../../stores/leftPanelStore.js';
import ThumbnailItem from '../ThumbnailItem.jsx';
import { createOrganizerPointerDrag } from '../../../../pdf/organizer-pointer-drag.js';
import { dropDoelBijPunt, volgordeNaDrop, scrollStap } from '../../../../ui/panels/miniatuur-slepen.js';
import { useTranslation } from '../../../../i18n/useTranslation.js';
import { volgendePaginaTreffer } from '../../../../ui/panels/miniatuur-zoeken.js';
import { scrollVoorItem } from '../../../../ui/panels/bladwijzer-zoeken.js';
import { state, getActiveDocument } from '../../../../core/state.js';
import { invoke } from '../../../../core/platform.js';
import { isAlleenLezen } from '../../../../pdf/wachtwoord-pdf.js';
import { createThumbnailClipboardHandler } from '../../../../ui/panels/thumbnail-clipboard.js';
import { paginaToetsVoorInvoer } from '../../../../pdf/pagina-sneltoets.js';
import { isPdfAReadOnly } from '../../../../pdf/loader.js';
import { sneltoetsActief } from '../../../../core/keybindings/app-shortcuts.js';
import { showMessage } from '../../../stores/dialogStore.js';

import { gekozenKolommen, zetGekozenKolommen, gekozenMaat, zetGekozenMaat, bijKolomWijziging } from '../../../../ui/panels/miniatuur-kolommen.js';
import { aantalKolommen, getoondeKolommen, kolomBreedte, indelingBijMaat, maatNaWiel, MIN_KOLOM } from '../../../../ui/panels/miniatuur-maat.js';
import { startZichtkader, startKaderSlepen } from '../../../../ui/panels/zichtkader-live.js';

// Only the desktop app moves pages between windows: load that on first use.
const loadPageDrop = () => import('../../../../ui/panels/window-page-drop.js');

export default function ThumbnailsPanel() {
  const { t } = useTranslation('properties');
  const [listWidth, setListWidth] = createSignal(0);
  const [choice, setChoice] = createSignal(gekozenKolommen());
  const maxColumns = () => aantalKolommen(listWidth());
  const [size, setSize] = createSignal(gekozenMaat());
  const bySize = () => indelingBijMaat(listWidth(), size());
  const columns = () => bySize()?.kolommen ?? getoondeKolommen(listWidth(), choice());
  const template = () => (bySize()
    ? `repeat(${columns()}, ${bySize().breedte}px)` : `repeat(${columns()}, minmax(${MIN_KOLOM}px, 1fr))`);
  const chooseColumns = n => zetGekozenKolommen(n >= maxColumns() ? 0 : n);
  // A range input clamps a value above its max. When the panel widens, the
  // value can be applied before the new max and then stays at the old max;
  // set both here, in that order, after the attributes were updated.
  let sliderEl;
  createEffect(() => {
    const max = maxColumns();
    const value = columns();
    if (!sliderEl) return;
    sliderEl.max = String(max);
    sliderEl.value = String(value);
  });
  onCleanup(bijKolomWijziging(() => { setChoice(gekozenKolommen()); setSize(gekozenMaat()); }));
  // The view frame on the thumbnails follows the main window while this panel is open.
  onMount(() => onCleanup(startZichtkader()));


  const pages = () => {
    const count = pageCount();
    return Array.from({ length: count }, (_, i) => i + 1);
  };

  const handleNavigate = (pageNum) => {
    import('../../../../pdf/renderer.js').then(m => m.goToPage(pageNum));
  };

  // Pagina's herschikken door te slepen (#962). Met pointer-events, niet met
  // HTML5-drag-and-drop: in de desktop-app gaat die naar de bestandsdrop van
  // het venster en gebeurde er niets (alleen een "+"-wijzer). Een
  // geselecteerde pagina neemt de hele selectie mee (#763).
  let containerRef;
  let sleep = null;
  let sleepPagina = null;
  let sleepPunt = null;
  let scrollFrame = null;
  let source, previewTimer;
  const outside = (x, y) => x < 0 || y < 0 || x >= window.innerWidth || y >= window.innerHeight;
  const desktopDrop = () => window.__TAURI__ && typeof BroadcastChannel !== 'undefined';
  const pin = () => {
    const doc = getActiveDocument();
    const pdf = doc?.pdfDoc, revision = doc?.inhoudRevisie;
    return () => !!pdf && doc === getActiveDocument() && pdf === doc.pdfDoc && revision === doc.inhoudRevisie;
  };
  const preview = async () => {
    if (!sleepPunt || !outside(sleepPunt.x, sleepPunt.y) || !desktopDrop()) return;
    const gesture = source;
    try {
      const target = await invoke('tab_drop_target', sleepPunt);
      const { previewPageDrop } = await loadPageDrop();
      if (gesture !== source || !sleepPunt || !outside(sleepPunt.x, sleepPunt.y)) return;
      if (target) previewPageDrop(target);
      previewTimer = setTimeout(preview, 80);
    } catch { /* No native target available. */ }
  };

  const meerdereKolommen = () => {
    const kolommen = containerRef ? getComputedStyle(containerRef).gridTemplateColumns || '' : '';
    return kolommen.trim().split(/\s+/).filter(Boolean).length > 1;
  };
  const doelBij = (x, y) => {
    const tegels = [...containerRef.querySelectorAll('.thumbnail-item[data-page]')].map((el) => {
      const r = el.getBoundingClientRect();
      return { page: Number(el.dataset.page), left: r.left, top: r.top, right: r.right, bottom: r.bottom };
    });
    const doel = dropDoelBijPunt(tegels, x, y, meerdereKolommen());
    return doel && doel.page !== sleepPagina ? doel : null;
  };
  const stopScroll = () => {
    if (scrollFrame != null) cancelAnimationFrame(scrollFrame);
    scrollFrame = null;
  };
  const scrollTijdensSlepen = () => {
    scrollFrame = null;
    if (!sleep?.isDragging() || !containerRef || !sleepPunt) return;
    const r = containerRef.getBoundingClientRect();
    const stap = scrollStap(r.top, r.bottom, sleepPunt.y);
    if (stap) {
      containerRef.scrollTop += stap;
      setDropTarget(doelBij(sleepPunt.x, sleepPunt.y));
    }
    scrollFrame = requestAnimationFrame(scrollTijdensSlepen);
  };

  // Ctrl + wheel (or a pinch) changes the size (#1590); the thumbnail under
  // the pointer stays under it. The plain wheel scrolls the list.
  const onWheel = (e) => {
    if (!e.ctrlKey) return;
    e.preventDefault();
    e.stopPropagation();
    const width = listWidth();
    if (!(width > 0)) return;
    const shown = bySize()?.breedte ?? kolomBreedte(width, undefined, undefined, choice());
    const next = maatNaWiel(shown, e.deltaY, e.deltaMode, width);
    if (Math.abs(next - shown) < 0.05) return;
    const tile = e.target.closest?.('.thumbnail-item') || containerRef.querySelector('.thumbnail-item.active');
    const before = tile?.getBoundingClientRect();
    const part = before?.height > 0 ? Math.min(1, Math.max(0, (e.clientY - before.top) / before.height)) : 0;
    zetGekozenMaat(next); // the grid follows in the same task
    if (!before) return;
    const after = tile.getBoundingClientRect();
    containerRef.scrollTop += (after.top + part * after.height) - (before.top + part * before.height);
  };

  onMount(() => {
    if (!containerRef) return;
    containerRef.addEventListener('wheel', onWheel, { passive: false });
    onCleanup(() => containerRef.removeEventListener('wheel', onWheel));
    // The view frame can be dragged (#1591); that is not a page being moved.
    onCleanup(startKaderSlepen(containerRef));
    const measure = () => {
      const cs = getComputedStyle(containerRef);
      setListWidth(containerRef.clientWidth - (parseFloat(cs.paddingLeft) || 0) - (parseFloat(cs.paddingRight) || 0));
    };
    measure();
    if (typeof ResizeObserver !== 'undefined') {
      const observer = new ResizeObserver(measure);
      observer.observe(containerRef);
      onCleanup(() => observer.disconnect());
    }
    if (desktopDrop()) {
      let disposed = false, stop;
      Promise.all([invoke('instance_role'), loadPageDrop()]).then(([{ pid }, { receivePageDrop }]) => {
        if (disposed || !pid) return;
        stop = receivePageDrop(pid, {
          locate(x, y) {
            if (!containerRef.contains(document.elementFromPoint(x, y)) || isAlleenLezen(getActiveDocument())) return;
            const gap = doelBij(x, y);
            if (gap) return { gap, current: pin() };
          },
          highlight: setDropTarget,
          async insert({ gap, current }, data) {
            const { pastePage } = await import('../../../../pdf/page-manager.js');
            if (current()) return pastePage(gap.page - (gap.position === 'before' ? 1 : 0), data);
          },
        });
      }).catch(error => console.warn('Cannot receive page drops', error));
      onCleanup(() => { disposed = true; stop?.(); });
    }
    sleep = createOrganizerPointerDrag(containerRef, {
      keyAt(target) {
        if (target.closest?.('input, button, textarea, select, a, .thumbnail-zichtkader')) return null;
        const tegel = target.closest?.('.thumbnail-item[data-page]');
        return tegel && containerRef.contains(tegel) ? Number(tegel.dataset.page) : null;
      },
      start(pagina) {
        source = pin();
        sleepPagina = pagina;
        setDraggedPage(pagina);
      },
      move(e) {
        const external = outside(e.clientX, e.clientY);
        sleepPunt = { x: e.clientX, y: e.clientY };
        if (external) {
          stopScroll();
          setDropTarget(null);
          if (!previewTimer) previewTimer = setTimeout(preview, 0);
          return;
        }
        clearTimeout(previewTimer);
        previewTimer = null;
        setDropTarget(doelBij(e.clientX, e.clientY));
        if (scrollFrame == null) scrollFrame = requestAnimationFrame(scrollTijdensSlepen);
      },
      async finish(e) {
        stopScroll();
        clearTimeout(previewTimer);
        previewTimer = null;
        const current = source;
        source = null;
        const external = outside(e.clientX, e.clientY);
        const doel = e.cancelled || external ? null : doelBij(e.clientX, e.clientY);
        const van = sleepPagina;
        sleepPagina = null;
        sleepPunt = null;
        setDropTarget(null);
        setDraggedPage(null);
        if (e.cancelled || !current()) return;
        if (external) {
          if (!desktopDrop() || (e.shiftKey && isAlleenLezen(getActiveDocument()))) return;
          const selected = getSelectedPagesArray();
          const pages = selected.includes(van) ? selected : [van];
          try {
            const target = await invoke('tab_drop_target', { x: e.clientX, y: e.clientY });
            if (target) await (await loadPageDrop()).sendPageDrop(target, async () => {
              const { preparePageTransfer } = await import('../../../../pdf/page-manager.js');
              if (current()) return preparePageTransfer(pages, { cut: e.shiftKey });
            });
          } catch (error) { showMessage(String(error?.message || error)); }
          return;
        }
        if (isAlleenLezen(getActiveDocument())) return;
        const volgorde = volgordeNaDrop(pageCount(), getSelectedPagesArray(), van, doel);
        if (!volgorde) return;
        const { reorderPages } = await import('../../../../pdf/page-manager.js');
        if (current() && !isAlleenLezen(getActiveDocument())) await reorderPages(volgorde);
      },
    });
  });
  onCleanup(() => { stopScroll(); sleep?.destroy(); });

  // Zoekveld, zoals bij de bladwijzers (#578, #926): typen markeert de eerste
  // pagina waarvan het label (de bladnaam, #580, of anders het nummer) met de
  // tekst begint, daarna die hem bevatten, en scrolt ernaartoe. Enter opent
  // die pagina, nog eens Enter gaat naar de volgende treffer (rondgaand). Esc
  // wist het veld. De miniaturen worden niet gefilterd.
  let zoekRef;
  const [gevonden, setGevonden] = createSignal(null);
  const [geenTreffer, setGeenTreffer] = createSignal(false);

  function scrollNaar(pagina) {
    const el = containerRef?.querySelector(`.thumbnail-item[data-page="${pagina}"]`);
    if (!el) return;
    const top = scrollVoorItem(containerRef.getBoundingClientRect(), el.getBoundingClientRect(), containerRef.scrollTop, 'center');
    if (top != null) containerRef.scrollTop = top;
  }

  function zoek(tekst, naPagina) {
    const labels = state.documents[state.activeDocumentIndex]?.pageLabels;
    const pagina = volgendePaginaTreffer(pageCount(), labels, tekst, naPagina);
    setGevonden(pagina);
    setGeenTreffer(String(tekst ?? '').trim() !== '' && !pagina);
    if (pagina) requestAnimationFrame(() => scrollNaar(pagina));
    return pagina;
  }

  function wisZoeken() {
    if (zoekRef) zoekRef.value = '';
    setGevonden(null);
    setGeenTreffer(false);
  }

  // Ander document of ander paginatal: een oude treffer klopt niet meer.
  createEffect(on([() => state.activeDocumentIndex, pageCount], wisZoeken, { defer: true }));

  function onZoekToets(e) {
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      wisZoeken();
      return;
    }
    if (e.key !== 'Enter') return;
    e.preventDefault();
    e.stopPropagation();
    let pagina = gevonden();
    // De eerste Enter opent de treffer; elke volgende gaat naar de volgende.
    if (!pagina || activePage() === pagina) pagina = zoek(zoekRef.value, pagina);
    if (pagina) handleNavigate(pagina);
  }

  const clipboardKey = createThumbnailClipboardHandler({
    getDocument: getActiveDocument,
    getSelection: getSelectedPagesArray,
    loadManager: () => import('../../../../pdf/page-manager.js'),
    isReadOnly: isPdfAReadOnly,
    shortcutEnabled: sneltoetsActief,
  });
  const handleKeyDown = async (e) => {
    // Native bubbling runs before Solid's delegated input handlers, so leave
    // the page-label editor and other text controls alone here as well.
    if (paginaToetsVoorInvoer(e.target)) return;
    const clipboardTask = clipboardKey(e);
    if (clipboardTask) {
      try { await clipboardTask; }
      catch (err) { showMessage(String(err?.message || err)); }
      return;
    }
    // Ook met Caps Lock aan (e.key is dan 'A', #577).
    if (e.ctrlKey && !e.shiftKey && (e.key || '').toLowerCase() === 'a') {
      e.preventDefault();
      e.stopPropagation();
      selectAllPages();
    } else if (e.key === 'Escape') {
      if (sleep?.isDragging()) { e.preventDefault(); sleep.cancel(); return; }
      clearPageSelection();
    } else if (e.key === 'Delete') {
      const selected = getSelectedPagesArray();
      if (selected.length > 0 && selected.length < pageCount()) {
        const rangeStr = formatPageRangeString(selected);
        const { openDialog } = await import('../../../stores/dialogStore.js');
        openDialog('delete-pages', {
          totalPages: pageCount(),
          currentPage: selected[0],
          pageRange: rangeStr
        });
      }
    }
  };

  return (
    <div class={`left-panel-content${activeTab() === 'thumbnails' ? ' active' : ''}`} id="thumbnails-panel">
      <div class="left-panel-header">
        <span>{t('leftPanel.thumbnails')}</span>
        <input
          ref={zoekRef}
          class="bookmarks-search thumbnails-search"
          classList={{ 'no-match': geenTreffer() }}
          type="text"
          spellcheck={false}
          autocomplete="off"
          disabled={!pageCount()}
          placeholder={t('leftPanel.findPage')}
          title={t('leftPanel.findPageTip')}
          aria-label={t('leftPanel.findPage')}
          onInput={() => zoek(zoekRef.value, null)}
          onKeyDown={onZoekToets}
        />
        {/* Paginalabels: de naambouwer leest de bladnamen uit de onderhoek (#580). */}
        <button
          class="thumbnails-header-btn"
          title={t('leftPanel.pageLabels')}
          disabled={!pageCount()}
          onClick={async () => {
            const { openDialog } = await import('../../../stores/dialogStore.js');
            openDialog('page-labels');
          }}
        >
          <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.2"><path d="M1.5 3.5h8l4.5 4.5-4.5 4.5h-8z"/><path d="M4 6.5h4M4 9.5h5"/></svg>
        </button>
      </div>
      <Show when={maxColumns() > 1}>
        <label class="thumbnail-columns-control" title={t('leftPanel.thumbnailColumns')}>
          <span>{t('leftPanel.thumbnailColumns')}</span>
          <input id="thumbnail-columns" type="range" min="1" max={maxColumns()} step="1" ref={el => { sliderEl = el; }}
            value={columns()} aria-label={t('leftPanel.thumbnailColumns')}
            onInput={e => chooseColumns(Number(e.currentTarget.value))} />
          <output for="thumbnail-columns">{columns()}</output>
        </label>
      </Show>
      <div class="thumbnails-container" id="thumbnails-container" style={{ 'grid-template-columns': template(), 'justify-content': bySize() ? 'center' : undefined }} ref={(el) => { containerRef = el; setContainerRef(el); }} tabIndex={0} on:keydown={handleKeyDown}>
        <For each={pages()}>
          {(pageNum) => (
            <ThumbnailItem
              pageNum={pageNum}
              found={gevonden() === pageNum}
              onNavigate={handleNavigate}
            />
          )}
        </For>
        {/* Trailing "+" tile: append a new page (A4/A3/… chooser) to the PDF. */}
        <div
          class="thumbnail-item thumbnail-add-page"
          title={t('leftPanel.addPage') || 'Pagina toevoegen'}
          onClick={async () => {
            // Jump to the last page first so the insert dialog's "after
            // current page" default appends at the END of the document.
            const m = await import('../../../../pdf/renderer.js');
            await m.goToPage(pageCount());
            const { showInsertPageDialog } = await import('../../../../ui/chrome/dialogs.js');
            showInsertPageDialog();
          }}
          style={{
            display: 'flex',
            'align-items': 'center',
            'justify-content': 'center',
            'min-height': '80px',
            border: '1px dashed var(--theme-border, #999)',
            color: 'var(--theme-text, #666)',
            'font-size': '28px',
            cursor: 'pointer',
            'user-select': 'none',
          }}
        >+</div>
      </div>
    </div>
  );
}
