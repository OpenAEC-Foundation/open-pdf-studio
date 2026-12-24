import { Show, For, Switch, Match, ErrorBoundary, createEffect, createSignal, onMount, onCleanup, lazy } from 'solid-js';
import RibbonTab from './RibbonTab.jsx';
import HomeTab from './HomeTab.jsx';
import ExtensionRibbonTab, { ExtensionTabStrip, isExtensieTabblad } from './ExtensionRibbonTab.jsx';
import { volgendeTab } from './ribbon-toetsenbord.js';
import { maakWielStapper, wielTab, lintTabs, heeftEigenWiel } from './ribbon-wiel.js';
import { tijdelijkNaTabKlik, tijdelijkSluitenBij } from './ribbon-ingeklapt.js';
import { lintStand, wijzigingVoorStand, standNaPijltje } from './ribbon-stand.js';
import { lintRegister } from '../../../plugins/ribbon-tab-registry.js';
import { activeTab, setActiveTab, contextualTabsVisible } from '../../stores/ribbonStore.js';
import { imageSelected } from '../../stores/imageEditStore.js';
import { opmaakVoorNieuw } from '../../stores/formatStore.js';
import { openAppMenu } from '../../../ui/chrome/menus.js';
import { state } from '../../../core/state.js';
import { savePreferences } from '../../../core/preferences.js';
import { standVanGroep, zetGroepStand } from '../../stores/interfaceLayoutStore.js';
import { openDialog } from '../../stores/dialogStore.js';
import { houdMenuInBeeld } from '../palette-grenzen.js';
import { useTranslation } from '../../../i18n/useTranslation.js';
import { zetLintUitvoerder } from '../../../core/keybindings/app-shortcuts.js';
import { maakTabLader, zetTabLader, naDeStart } from './lint-tab-laden.js';

// Start staat bij het opstarten klaar; de andere tabbladen zijn eigen chunks
// (#454) die na de start in een rustig moment laden (naDeStart hieronder),
// of eerder bij het eerste gebruik. Na het laden tekent een tabblad synchroon.
const DrawingTab = lazy(() => import('./DrawingTab.jsx'));
const CommentTab = lazy(() => import('./CommentTab.jsx'));
const ViewTab = lazy(() => import('./ViewTab.jsx'));
const OrganizeTab = lazy(() => import('./OrganizeTab.jsx'));
const HelpTab = lazy(() => import('./HelpTab.jsx'));
const FormatTab = lazy(() => import('./FormatTab.jsx'));
const ArrangeTab = lazy(() => import('./ArrangeTab.jsx'));
const ImageTab = lazy(() => import('./ImageTab.jsx'));
const tabLader = maakTabLader({
  home: HomeTab, drawing: DrawingTab, comment: CommentTab, view: ViewTab, organize: OrganizeTab,
  help: HelpTab, format: FormatTab, arrange: ArrangeTab, image: ImageTab,
});
zetTabLader(tabLader);

// Het register van extensietabbladen (#551) zet een verdwenen actief tabblad
// zelf terug op 'home'; daarvoor kent het hier het actieve tabblad.
lintRegister.koppelLint({ lees: activeTab, zet: setActiveTab });

// Een sneltoets voor een lintknop (#714) klikt die knop. Alleen het open
// tabblad staat in de DOM: staat de knop op een ander tabblad (of is het lint
// ingeklapt), dan zet dit dat tabblad heel even neer, klikt en zet alles
// terug. Solid werkt de DOM synchroon bij, er komt geen frame tussen. Is de
// chunk van dat tabblad nog niet geladen (vlak na de start), dan eerst laden
// en dan pas neerzetten en klikken; anders blijft alles synchroon.
function klikLintKnop(knopId, tab) {
  const klik = (el) => {
    if (!el || el.disabled) return false;
    el.click();
    return true;
  };
  const el = document.getElementById(knopId);
  if (el) return klik(el);
  if (!tab) return false;
  const vorigTab = activeTab();
  const ingeklapt = state.preferences.ribbonCollapsed === true;
  try {
    if (ingeklapt) state.preferences.ribbonCollapsed = false;
    setActiveTab(tab);
    return klik(document.getElementById(knopId));
  } finally {
    setActiveTab(vorigTab);
    if (ingeklapt) state.preferences.ribbonCollapsed = true;
  }
}
zetLintUitvoerder((knopId, tab) => {
  if (!tab || tabLader.isGeladen(tab) || document.getElementById(knopId)) return klikLintKnop(knopId, tab);
  return tabLader.laad(tab).then((ok) => ok && klikLintKnop(knopId, tab));
});

// De ingebouwde tab-id's ('measure' is de oude naam van 'comment').
const INGEBOUWDE_TABBLADEN = new Set(['home', 'view', 'drawing', 'comment', 'measure', 'organize', 'help', 'format', 'arrange', 'image']);

export default function Ribbon() {
  const { t } = useTranslation('ribbon');
  let tablistEl;
  // Stond de focus in de tabstrook? Dan gaat hij na het verdwijnen van een
  // tabblad naar de knop van het nieuwe actieve tabblad.
  let focusInStrook = false;

  // Een actief tabblad dat geen ingebouwd en geen geregistreerd extensietabblad
  // (meer) is, wordt 'home'. Dat dekt ook een terugkeer naar een verdwenen tabblad.
  createEffect(() => {
    const id = activeTab();
    if (!INGEBOUWDE_TABBLADEN.has(id) && !isExtensieTabblad(id)) setActiveTab('home');
  });

  const knopVan = (id) => tablistEl?.querySelector(`.ribbon-tab[role="tab"][data-tab="${CSS.escape(id)}"]`);
  const focusActief = () => {
    const id = commentActive() ? 'comment' : activeTab();
    requestAnimationFrame(() => knopVan(id)?.focus());
  };
  createEffect(() => {
    activeTab();
    isExtensieTabblad(activeTab());
    if (focusInStrook && tablistEl && !tablistEl.contains(document.activeElement)) focusActief();
  });

  // Pijl links/rechts (gespiegeld bij rtl), Home en End verplaatsen de focus
  // en activeren het tabblad; Enter en spatie werken via de native knop. Een
  // toets met Alt, Ctrl, Meta of Shift, of die al is afgehandeld, blijft liggen.
  const opToets = (e) => {
    if (e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
    const knop = e.target.closest?.('.ribbon-tab[role="tab"]');
    if (!knop || !tablistEl?.contains(knop)) return;
    const tabs = [...tablistEl.querySelectorAll('.ribbon-tab[role="tab"]')].map((k) => k.dataset.tab);
    const rtl = getComputedStyle(tablistEl).direction === 'rtl';
    const volgende = volgendeTab(tabs, knop.dataset.tab, e.key, rtl);
    if (!volgende) return;
    e.preventDefault();
    setActiveTab(volgende);
    requestAnimationFrame(() => knopVan(volgende)?.focus());
  };
  // De andere tabbladen voorladen zodra het venster staat en rustig is.
  onMount(() => onCleanup(naDeStart(() => { tabLader.laadAlles(); })));

  // Muiswiel boven het lint (#852): één wielklik is één tabblad, zonder
  // rondloop, alsof de gebruiker het tabblad aanklikt. Het wiel van het lint
  // scrollt of zoomt nooit het document; invoervakken, keuzelijsten, galerijen
  // en open uitklapmenu's houden hun eigen wiel, Ctrl/Shift+wiel blijft liggen.
  onMount(() => {
    const houder = tablistEl?.parentElement;
    if (!houder) return;
    const stapper = maakWielStapper();
    const opWiel = (e) => {
      if (state.preferences.ribbonWheelSwitchesTabs === false) return;
      if (e.defaultPrevented || e.ctrlKey || e.shiftKey || e.altKey || e.metaKey) return;
      if (heeftEigenWiel(e.target, houder, (el) => getComputedStyle(el))) return;
      e.preventDefault();
      const stap = stapper.stap(e);
      if (!stap) return;
      const tabs = lintTabs(tablistEl.querySelectorAll('.ribbon-tab[role="tab"]'));
      const huidig = commentActive() ? 'comment' : activeTab();
      const volgende = wielTab(tabs, huidig, stap);
      if (!volgende) return;
      // Ingeklapt en niet tijdelijk open: het wiel wisselt alleen van tabblad.
      if (ribbonCollapsed() && !tijdelijk()) { setActiveTab(volgende); return; }
      knopVan(volgende)?.click();
    };
    houder.addEventListener('wheel', opWiel, { passive: false });
    onCleanup(() => houder.removeEventListener('wheel', opWiel));
  });

  const opFocusIn = () => { focusInStrook = true; };
  const opFocusUit = (e) => {
    if (e.relatedTarget && tablistEl?.contains(e.relatedTarget)) return;
    const weg = e.target;
    // Zonder nieuw doel kan de knop net verwijderd zijn; dan blijft de focus "in de strook".
    queueMicrotask(() => { if (weg.isConnected) focusInStrook = false; });
  };

  // The "Annotatie" tab (former 'comment') also covers the legacy 'measure'
  // tab id so any old code path that activates 'measure' lands there.
  const commentActive = () =>
    activeTab() === 'comment' || activeTab() === 'measure';

  const ribbonCollapsed = () => state.preferences.ribbonCollapsed === true;
  // Een stand zetten (normaal, één regel, ingeklapt) en bewaren (#1477).
  const zetStand = (wijziging) => {
    setTijdelijk(false);
    Object.assign(state.preferences, wijziging);
    savePreferences();
  };
  const toggleCollapsed = () => zetStand(standNaPijltje(state.preferences));
  // Lint van één regel: een klasse op de container, de rest is stijlblad.
  createEffect(() => {
    tablistEl?.parentElement?.classList.toggle('ribbon-eenregel', lintStand(state.preferences) === 'eenregel');
  });

  // Contextmenu op het lint: de stand kiezen, en op een groep ook die groep
  // inklappen of verbergen (#1612). Een verborgen groep komt terug via
  // Aanpassen, dat vanaf elke plek op het lint te bereiken is. Invoervakken en
  // keuzelijsten houden hun eigen menu.
  const [menu, setMenu] = createSignal(null);
  const STANDEN = [
    ['normaal', 'common.layoutNormal'],
    ['eenregel', 'common.layoutSingleRow'],
    ['ingeklapt', 'common.layoutCollapsed'],
  ];
  const GROEP_KEUZES = [
    ['full', 'customize.showFull'],
    ['collapsed', 'customize.collapse'],
    ['hidden', 'format.hide'],
  ];
  onMount(() => {
    const houder = tablistEl?.parentElement;
    if (!houder) return;
    const opMenu = (e) => {
      if (e.target.closest?.('input, select, textarea, [contenteditable="true"]')) return;
      e.preventDefault();
      const groep = e.target.closest?.('.ribbon-group[data-group]');
      setMenu({ x: e.clientX, y: e.clientY, groep: groep?.dataset.group, naam: groep?.dataset.groupName });
    };
    const sluit = (e) => { if (menu() && !e.target.closest?.('.ribbon-stand-menu')) setMenu(null); };
    const opEsc = (e) => { if (e.key === 'Escape') setMenu(null); };
    houder.addEventListener('contextmenu', opMenu);
    document.addEventListener('mousedown', sluit, true);
    document.addEventListener('keydown', opEsc);
    onCleanup(() => {
      houder.removeEventListener('contextmenu', opMenu);
      document.removeEventListener('mousedown', sluit, true);
      document.removeEventListener('keydown', opEsc);
    });
  });

  // Ingeklapt lint (#960): een klik op een tabtitel klapt het tijdelijk open,
  // als paneel over het document; een klik buiten het lint, Esc of nog eens
  // dezelfde titel klapt het weer in. Het pijltje zet het vast open.
  const [tijdelijk, setTijdelijk] = createSignal(false);
  const inhoudZichtbaar = () => !ribbonCollapsed() || tijdelijk();
  const isHuidigeTab = (id) => (id === 'comment' || id === 'measure') ? commentActive() : activeTab() === id;
  const kiesTab = (id) => {
    setTijdelijk(tijdelijkNaTabKlik({ ingeklapt: ribbonCollapsed(), tijdelijkOpen: tijdelijk(), zelfdeTab: isHuidigeTab(id) }));
    setActiveTab(id);
  };
  createEffect(() => { if (!ribbonCollapsed()) setTijdelijk(false); });
  createEffect(() => {
    tablistEl?.parentElement?.classList.toggle('ribbon-tijdelijk-open', ribbonCollapsed() && tijdelijk());
  });
  onMount(() => {
    const lint = () => tablistEl?.parentElement;
    const opDruk = (e) => {
      if (tijdelijkSluitenBij({ tijdelijkOpen: tijdelijk(), soort: 'pointerdown', binnenLint: !!lint()?.contains(e.target) })) setTijdelijk(false);
    };
    const opToetsDoc = (e) => {
      if (tijdelijkSluitenBij({ tijdelijkOpen: tijdelijk(), soort: 'keydown', toets: e.key })) setTijdelijk(false);
    };
    const opVensterBlur = () => setTijdelijk(false);
    document.addEventListener('pointerdown', opDruk, true);
    document.addEventListener('keydown', opToetsDoc);
    window.addEventListener('blur', opVensterBlur);
    onCleanup(() => {
      document.removeEventListener('pointerdown', opDruk, true);
      document.removeEventListener('keydown', opToetsDoc);
      window.removeEventListener('blur', opVensterBlur);
      lint()?.classList.remove('ribbon-tijdelijk-open');
    });
  });

  return (
    <>
      <Show when={menu()}>
        <div class="tp-ctx-menu ribbon-stand-menu" role="menu"
          style={{ left: `${menu().x}px`, top: `${menu().y}px` }}
          ref={(el) => requestAnimationFrame(() => houdMenuInBeeld(el))}
          onContextMenu={(e) => e.preventDefault()}>
          <Show when={menu().groep}>
            <div class="tp-ctx-menu-header">{menu().naam}</div>
            <For each={GROEP_KEUZES}>{([stand, sleutel]) => (
              <div class="tp-ctx-menu-item" role="menuitemradio" data-group-state={stand}
                aria-checked={standVanGroep(menu().groep) === stand ? 'true' : 'false'}
                onClick={() => { const { groep } = menu(); setMenu(null); zetGroepStand(groep, stand); }}>
                <span class="tp-ctx-check">{standVanGroep(menu().groep) === stand ? '\u2713' : ''}</span>
                <span>{t(sleutel)}</span>
              </div>
            )}</For>
            <div class="tp-ctx-menu-sep" role="separator" />
          </Show>
          <For each={STANDEN}>{([stand, sleutel]) => (
            <div class="tp-ctx-menu-item" role="menuitemradio" data-stand={stand}
              aria-checked={lintStand(state.preferences) === stand ? 'true' : 'false'}
              onClick={() => { zetStand(wijzigingVoorStand(stand)); setMenu(null); }}>
              <span class="tp-ctx-check">{lintStand(state.preferences) === stand ? '\u2713' : ''}</span>
              <span>{t(sleutel)}</span>
            </div>
          )}</For>
          <div class="tp-ctx-menu-sep" role="separator" />
          <div class="tp-ctx-menu-item" role="menuitem" data-customize="ribbon"
            onClick={() => { setMenu(null); openDialog('customize-interface', { tab: 'ribbon' }); }}>
            <span class="tp-ctx-check" />
            <span>{t('preferences:keyboardShortcuts.customize')}</span>
          </div>
        </div>
      </Show>
      <div class="ribbon-tabs" role="tablist" ref={tablistEl}
        onKeyDown={opToets} onFocusIn={opFocusIn} onFocusOut={opFocusUit}>
        <RibbonTab label={t('tabs.file')} isFileTab={true} id="file-tab"
          onClick={() => openAppMenu()} />
        <RibbonTab label={t('tabs.home')} dataTab="home"
          isActive={activeTab() === 'home'}
          onClick={() => kiesTab('home')} />
        <RibbonTab label={t('tabs.view')} dataTab="view"
          isActive={activeTab() === 'view'}
          onClick={() => kiesTab('view')} />
        <RibbonTab label={t('tabs.drawing')} dataTab="drawing"
          isActive={activeTab() === 'drawing'}
          onClick={() => kiesTab('drawing')} />
        <RibbonTab label={t('tabs.comment')} dataTab="comment"
          isActive={commentActive()}
          onClick={() => kiesTab('comment')} />
        <RibbonTab label={t('tabs.organize')} dataTab="organize"
          isActive={activeTab() === 'organize'}
          onClick={() => kiesTab('organize')} />
        <RibbonTab label={t('tabs.help')} dataTab="help"
          isActive={activeTab() === 'help'}
          onClick={() => kiesTab('help')} />
        {/* Linttabbladen van extensies (#551): na Instellingen, vóór de contextuele. */}
        <ExtensionTabStrip activeTab={activeTab} setActiveTab={kiesTab} strookOuder={() => tablistEl} />
        <Show when={contextualTabsVisible()}>
          <span class="ribbon-tab-separator contextual-tabs visible" id="contextual-tabs-separator"></span>
          <RibbonTab label={t('tabs.format')} dataTab="format" isContextual={true} id="tab-format-btn"
            isActive={activeTab() === 'format'}
            onClick={() => kiesTab('format')} />
          {/* Schikken werkt op een selectie; tijdens het invoegen van
              symbolen (#587) of het tekenen met een gereedschap (#668)
              staat alleen Opmaak open. */}
          <Show when={!opmaakVoorNieuw()}>
            <RibbonTab label={t('tabs.arrange')} dataTab="arrange" isContextual={true} id="tab-arrange-btn"
              isActive={activeTab() === 'arrange'}
              onClick={() => kiesTab('arrange')} />
          </Show>
        </Show>
        <Show when={imageSelected()}>
          <Show when={!contextualTabsVisible()}>
            <span class="ribbon-tab-separator contextual-tabs visible" id="contextual-image-separator"></span>
          </Show>
          <RibbonTab label={t('tabs.image')} dataTab="image" isContextual={true} id="tab-image-btn"
            isActive={activeTab() === 'image'}
            onClick={() => kiesTab('image')} />
        </Show>
        {/* Collapse/expand toggle (issue #278): hides the ribbon body so only
            the tab strip remains. State is remembered in preferences. */}
        <button
          type="button"
          class="ribbon-collapse-toggle"
          id="ribbon-collapse-toggle"
          title={ribbonCollapsed() ? (t('common.expandRibbon') || 'Expand ribbon') : (t('common.collapseRibbon') || 'Collapse ribbon')}
          onClick={toggleCollapsed}
        >
          <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true">
            <path d={ribbonCollapsed() ? 'M2 4 L6 8 L10 4' : 'M2 8 L6 4 L10 8'}
              fill="none" stroke="currentColor" stroke-width="1.5"
              stroke-linecap="round" stroke-linejoin="round" />
          </svg>
        </button>
      </div>

      {/* De inhoud blijft een direct kind van .ribbon-container, zonder
          omhulling: bestaande extensies verbergen de ingebouwde inhoud met
          een kindselector (`.x > .ribbon-content`). Elke tabknop wijst met
          aria-controls naar de inhoud van zijn eigen tabblad (#tab-<id>). */}
      <Show when={inhoudZichtbaar()}>
        <Switch>
          <Match when={activeTab() === 'drawing'}><DrawingTab /></Match>
          <Match when={commentActive()}><CommentTab /></Match>
          <Match when={activeTab() === 'home'}><HomeTab /></Match>
          <Match when={activeTab() === 'view'}><ViewTab /></Match>
          <Match when={activeTab() === 'organize'}><OrganizeTab /></Match>
          <Match when={activeTab() === 'help'}><HelpTab /></Match>
          <Match when={activeTab() === 'format'}><FormatTab /></Match>
          <Match when={activeTab() === 'arrange'}><ArrangeTab /></Match>
          <Match when={activeTab() === 'image'}><ImageTab /></Match>
          <Match when={isExtensieTabblad(activeTab())}>
            <ErrorBoundary fallback={(fout) => {
              console.warn('[extensies] tabblad kon niet worden getekend', fout);
              return <div class="ribbon-content active" id={`tab-${activeTab()}`} role="tabpanel"><div class="ribbon-ext-fout">{t('common.extensionTabFailed')}</div></div>;
            }}>
              <Show when={activeTab()} keyed>{(id) => <ExtensionRibbonTab id={id} />}</Show>
            </ErrorBoundary>
          </Match>
        </Switch>
      </Show>
    </>
  );
}
