import { createSignal, createMemo, For, Show, onMount, onCleanup } from 'solid-js';
import Dialog from '../Dialog.jsx';
import { useTranslation } from '../../../i18n/useTranslation.js';
import {
  getReleases, getActiveLang, setActiveLang,
  isLoading, getError, closeWhatsNew,
  hasMoreToLoad, isLoadingOlder, isOlderUnavailable, getSinceVersion, getCurrentVersion
} from '../../stores/whatsNewStore.js';
import { parseBilingualBody, renderMarkdown } from '../../../help/release-notes.js';
import { notesVoorTaal } from '../../../help/release-notes-keuze.js';
import {
  monthHeadings, monthLabel, isNewSince, isNewerThanInstalled, splitLongNotes
} from '../../../help/release-notes-overzicht.js';
import { nummersVoorLijst, nummerMarkdown, nummersNaarHtml } from '../../../help/release-nummers.js';
import nummerTabel from '../../../help/release-nummers.generated.json';
import { loadOlderReleases } from '../../../help/whats-new-trigger.js';
import { state } from '../../../core/state.js';
import { savePreferences } from '../../../core/preferences.js';
import { getAppVersion, isTauri } from '../../../core/platform.js';
import { isGehost } from '../../../core/gehost.js';
import { openExtern } from '../../../core/extern-openen.js';
import { openDialog } from '../../stores/dialogStore.js';
import { neemInReleasenotes, feedbackVoorinvulling } from '../../../help/virusscanner-melding.js';

// Als gast opent een link in de release-notes geen tabblad (#695): het adres
// komt in een melding. Elders gedraagt de link zich zoals altijd.
function vangLinkAlsGast(e) {
  if (!isGehost()) return;
  const a = e.target?.closest?.('a[href]');
  if (!a) return;
  e.preventDefault();
  openExtern(a.href);
}

// The two halves of a body, parsed once per release: the list keeps its
// release objects when a page of earlier versions is added.
const sectionsCache = new WeakMap();
function sectionsOf(rel) {
  let sections = sectionsCache.get(rel);
  if (!sections) {
    sections = parseBilingualBody(rel.bodyMarkdown);
    sectionsCache.set(rel, sections);
  }
  return sections;
}

// How close to the end of the list the next page is asked for.
const NEAR_END_PX = 600;
const LIST_KEYS = ['PageUp', 'PageDown', 'Home', 'End'];

export default function WhatsNewDialog() {
  const { t, language } = useTranslation('appMenu');
  const { t: tDialogs } = useTranslation('dialogs');
  // Uitleg over een waarschuwing van een virusscanner (#761): één keer, de
  // eerste keer dat dit venster opent (help/virusscanner-melding.js).
  const virusUitleg = neemInReleasenotes({ inTauri: isTauri() });
  const [dontShow, setDontShow] = createSignal(true);
  let listRef;

  // Taal-tabs alleen tonen als minstens één release daadwerkelijk een
  // Nederlandse sectie heeft — anders tonen beide tabs dezelfde Engelse
  // tekst en lijkt de vertaling "kapot" (#240).
  const hasAnyDutch = createMemo(() => getReleases().some(r => !!sectionsOf(r).nl));

  // The month line above the newest release of each month, by release tag.
  const headings = createMemo(() => monthHeadings(getReleases(), { moreToLoad: hasMoreToLoad() }));
  // The running number of every improvement (release-nummers.js).
  const nummers = createMemo(() => nummersVoorLijst(getReleases(), nummerTabel));

  const counted = (one, many, n) => (n === 1 ? t(one) : t(many, { n }));
  const monthSummary = (h) => {
    // The oldest loaded month may continue on the next page: no numbers yet.
    if (!h || !h.complete) return '';
    const parts = [counted('whatsNew.statReleaseOne', 'whatsNew.statReleases', h.releases)];
    if (h.split) {
      if (h.added > 0) parts.push(counted('whatsNew.statAddedOne', 'whatsNew.statAdded', h.added));
      if (h.fixes > 0) parts.push(counted('whatsNew.statFixOne', 'whatsNew.statFixes', h.fixes));
    } else if (h.total > 0) {
      parts.push(counted('whatsNew.statItemOne', 'whatsNew.statItems', h.total));
    }
    return parts.join(', ');
  };

  // Earlier versions follow when the user comes near the end of the list.
  // After a page that could not be had only the button asks again, so a
  // missing connection never becomes a row of requests.
  const onListScroll = () => {
    if (!listRef || isLoading() || isLoadingOlder() || isOlderUnavailable() || !hasMoreToLoad()) return;
    if (listRef.scrollHeight - listRef.scrollTop - listRef.clientHeight < NEAR_END_PX) loadOlderReleases();
  };

  // Page Up/Down, Home and End move the list wherever the focus is in this
  // window, also inside the list: the browser on macOS does not move a
  // scrolling element for Home and End by itself.
  const onKeyDown = (e) => {
    if (!listRef || e.defaultPrevented || e.ctrlKey || e.altKey || e.metaKey || !LIST_KEYS.includes(e.key)) return;
    const active = document.activeElement;
    if (active && active !== document.body && !active.closest?.('.whats-new-dialog')) return;
    if (active?.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(active?.tagName || '')) return;
    e.preventDefault();
    const page = Math.max(40, listRef.clientHeight - 40);
    if (e.key === 'PageDown') listRef.scrollTop += page;
    else if (e.key === 'PageUp') listRef.scrollTop -= page;
    else if (e.key === 'Home') listRef.scrollTop = 0;
    else listRef.scrollTop = listRef.scrollHeight;
  };

  onMount(() => {
    document.addEventListener('keydown', onKeyDown);
    listRef?.focus({ preventScroll: true });
  });
  onCleanup(() => document.removeEventListener('keydown', onKeyDown));

  const close = async () => {
    if (dontShow()) {
      try {
        const v = await getAppVersion();
        if (v) {
          state.preferences.lastSeenReleaseVersion = v;
          savePreferences();
        }
      } catch {
        /* ignore */
      }
    }
    closeWhatsNew();
  };

  // Het feedbackvenster opent met het onderwerp en de gevraagde gegevens al
  // ingevuld; dit venster maakt er plaats voor.
  const meldWaarschuwing = async () => {
    await close();
    openDialog('feedback', feedbackVoorinvulling(tDialogs));
  };

  const langTab = (lang, label) => (
    <button
      type="button"
      class={`wn-tab ${getActiveLang() === lang ? 'active' : ''}`}
      onClick={() => setActiveLang(lang)}
    >
      {label}
    </button>
  );

  const footer = (
    <>
      <label class="wn-dont-show">
        <input
          type="checkbox"
          checked={dontShow()}
          onChange={(e) => setDontShow(e.currentTarget.checked)}
        />
        {t('whatsNew.dontShowAgain')}
      </label>
      <button type="button" class="wn-close-btn" onClick={close}>
        {t('whatsNew.close')}
      </button>
    </>
  );

  return (
    <Dialog
      title={t('whatsNew.title')}
      dialogClass="whats-new-dialog"
      onClose={close}
      footer={footer}
      footerClass="whats-new-footer"
      bodyClass="whats-new-body"
    >
      <Show when={hasAnyDutch()}>
        <div class="wn-tabs">
          {langTab('nl', t('whatsNew.tabNl'))}
          {langTab('en', t('whatsNew.tabEn'))}
        </div>
      </Show>
      <div class="wn-content" ref={listRef} tabindex="0" onScroll={onListScroll}>
        <Show when={virusUitleg}>
          <section class="wn-virus-notice" id="wn-virus-notice">
            <h3>{tDialogs('virusNotice.title')}</h3>
            <p>{tDialogs('virusNotice.intro')}</p>
            <p>{tDialogs('virusNotice.signed')}</p>
            <p>{tDialogs('virusNotice.action')}</p>
            <p>{tDialogs('virusNotice.include')}</p>
            <button type="button" id="wn-virus-report" class="pref-btn pref-btn-secondary" onClick={meldWaarschuwing}>{tDialogs('virusNotice.report')}</button>
          </section>
        </Show>
        <Show when={isLoading()}>
          <p class="wn-loading">{t('whatsNew.loading')}</p>
        </Show>
        <Show when={!isLoading() && getError()}>
          <p class="wn-error">{t(getError() === 'offline' ? 'whatsNew.needsConnection' : 'whatsNew.error')}</p>
        </Show>
        <Show when={!isLoading() && !getError() && getReleases().length === 0}>
          <p class="wn-empty">{t('whatsNew.empty')}</p>
        </Show>
        {/* Geen enkele release heeft NL (tabs verborgen) terwijl de app-taal
            NL is: één melding bovenaan in plaats van eentje per release. */}
        <Show when={!isLoading() && !getError() && getReleases().length > 0 && !hasAnyDutch() && getActiveLang() === 'nl'}>
          <p class="wn-lang-fallback">{t('whatsNew.noDutchFallback')}</p>
        </Show>
        <For each={getReleases()}>
          {(rel) => {
            const sections = sectionsOf(rel);
            const lang = () => getActiveLang();
            // Leeg bij een release zonder tekst: dan zegt het venster dat.
            const body = () => notesVoorTaal(sections, lang());
            const date = () => {
              try { return new Date(rel.publishedAt).toLocaleDateString(); }
              catch { return ''; }
            };
            // NL-tab actief maar deze release heeft geen Nederlandse
            // sectie -> Engelse fallback tonen mét melding. Alleen in de
            // gemengde situatie (tabs zichtbaar); anders staat er al één
            // melding bovenaan de lijst.
            const showsEnFallback = () => hasAnyDutch() && lang() === 'nl' && !sections.nl && !!sections.en;
            // Notes of many screens stop at a section boundary until asked.
            const [full, setFull] = createSignal(false);
            const genummerd = createMemo(() => nummerMarkdown(body(), nummers().get(rel.tag)));
            const parts = createMemo(() => splitLongNotes(genummerd()));
            const html = createMemo(() => nummersNaarHtml(renderMarkdown(full() ? genummerd() : parts().head)));
            const month = () => headings().get(rel.tag);
            return (
              <>
                <Show when={month()}>
                  <div class="wn-month" data-month={month()?.key}>
                    <span class="wn-month-name">{monthLabel(month()?.iso, language())}</span>
                    <span class="wn-month-stat">{monthSummary(month())}</span>
                  </div>
                </Show>
                <article class="wn-release" data-tag={rel.tag}>
                  <header class="wn-release-header">
                    <span class="wn-release-tag">{rel.tag}</span>
                    <span class="wn-release-date">{date()}</span>
                    <Show when={isNewSince(rel.tag, getSinceVersion(), getCurrentVersion())}>
                      <span class="wn-release-new">{t('whatsNew.newBadge')}</span>
                    </Show>
                    <Show when={isNewerThanInstalled(rel.tag, getCurrentVersion())}>
                      <span class="wn-release-pending">{t('whatsNew.notInstalled')}</span>
                    </Show>
                  </header>
                  <Show when={showsEnFallback()}>
                    <p class="wn-lang-fallback">{t('whatsNew.noDutchFallback')}</p>
                  </Show>
                  <Show when={body()} fallback={<p class="wn-empty wn-no-notes">{t('whatsNew.noNotes')}</p>}>
                    <div class="wn-release-body" innerHTML={html()} onClick={vangLinkAlsGast} />
                    <Show when={!full() && parts().rest}>
                      <button type="button" class="wn-btn wn-full-btn" onClick={() => setFull(true)}>
                        {t('whatsNew.showFullNotes')}
                      </button>
                    </Show>
                  </Show>
                </article>
              </>
            );
          }}
        </For>
        <Show when={!isLoading() && getReleases().length > 0 && (hasMoreToLoad() || isOlderUnavailable())}>
          <div class="wn-older">
            <Show when={!isLoadingOlder()} fallback={<p class="wn-older-note">{t('whatsNew.loadingOlder')}</p>}>
              <Show when={isOlderUnavailable()}>
                <p class="wn-older-note wn-older-offline">{t('whatsNew.olderNeedConnection')}</p>
              </Show>
              <button type="button" class="wn-btn wn-older-btn" onClick={() => loadOlderReleases()}>
                {t('whatsNew.showOlder')}
              </button>
            </Show>
          </div>
        </Show>
      </div>
    </Dialog>
  );
}
