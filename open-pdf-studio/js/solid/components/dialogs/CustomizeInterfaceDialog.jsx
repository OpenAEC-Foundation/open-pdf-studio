// Interface aanpassen (#1395, #1612, #1615, #1616): lintgroepen inklappen of
// verbergen, de knoppen van het tekenpalet kiezen en de tabbladen van het
// linkerpaneel kiezen en ordenen. Elke wijziging geldt direct; per tabblad is
// er een knop terug naar de standaard. Hier staat ook alles wat verborgen is.

import { createSignal, createMemo, onCleanup, For, Show } from 'solid-js';
import Dialog from '../Dialog.jsx';
import { closeDialog } from '../../stores/dialogStore.js';
import { useTranslation } from '../../../i18n/useTranslation.js';
import { SCHEIDING, MAX_PALET_ITEMS, isStandaard, verplaats, extensieGroepId } from '../../../core/interface-layout.js';
import { KLEMBORD } from '../../../core/palet-items.js';
import { inrichting, standVanGroep, zetGroepStand, zetDeelTerug } from '../../stores/interfaceLayoutStore.js';
import { alleTabs, isTabZichtbaar, zetTabZichtbaar, zetTabVolgorde, herstelTabs } from '../../stores/leftPanelStore.js';
import { zoekPaletItem, kiesbarePaletItems } from '../../stores/paletItemsStore.js';
import { LEFT_PANEL_TABS } from '../../data/leftPanelTabs.js';
import { LINT_GROEPEN, groepNaam } from '../ribbon/lint-groepen.js';
import { lintRegister } from '../../../plugins/ribbon-tab-registry.js';
import { PALETTE_TOOLS, paletteItems, setPaletteItems } from '../ToolPalette.jsx';
import { clipboardIcon } from '../ClipboardHistory.jsx';

const TABS = ['ribbon', 'palette', 'panels'];

function RibbonPart() {
  const { t, language } = useTranslation('ribbon');
  const [versie, setVersie] = createSignal(0);
  onCleanup(lintRegister.abonneer(() => setVersie((v) => v + 1)));

  const tabs = createMemo(() => {
    versie();
    const uit = new Map();
    for (const { tab, id } of LINT_GROEPEN) {
      if (!uit.has(tab)) uit.set(tab, { naam: t(`tabs.${tab}`), groepen: [] });
      uit.get(tab).groepen.push({ id, naam: groepNaam(id, t) });
    }
    const extensies = lintRegister.tabbladen(language()).map(({ id }) => {
      const model = lintRegister.model(id, language());
      return { naam: model.label, groepen: model.groepen.map((g) => ({ id: extensieGroepId(id, g.id), naam: g.label })) };
    });
    return [...uit.values(), ...extensies];
  });

  return (
    <div class="customize-list">
      <For each={tabs()}>
        {(tab) => (
          <>
            <div class="customize-head">{tab.naam}</div>
            <For each={tab.groepen}>
              {(groep) => (
                <label class="customize-row">
                  <span class="customize-name">{groep.naam}</span>
                  <select data-group-select={groep.id} value={standVanGroep(groep.id)}
                    onChange={(e) => zetGroepStand(groep.id, e.currentTarget.value)}>
                    <option value="full">{t('customize.showFull')}</option>
                    <option value="collapsed">{t('customize.collapse')}</option>
                    <option value="hidden">{t('format.hide')}</option>
                  </select>
                </label>
              )}
            </For>
          </>
        )}
      </For>
    </div>
  );
}

function PalettePart() {
  const { t, language } = useTranslation('ribbon');
  const [gekozen, setGekozen] = createSignal(-1);
  const [bron, setBron] = createSignal(null);
  const [zoek, setZoek] = createSignal('');

  const vast = [
    ...PALETTE_TOOLS.map((x) => ({ id: x.tool, naam: () => t(x.key), icon: x.icon })),
    { id: KLEMBORD, naam: () => t('clipboardPalette.title'), icon: clipboardIcon },
  ];
  const info = (id) => {
    const v = vast.find((x) => x.id === id);
    if (v) return { naam: v.naam(), icon: v.icon };
    // Bijvoorbeeld van een uitgeschakelde extensie: bewaard, en hier te verwijderen.
    return zoekPaletItem(id, t, language()) ?? { naam: `${id} (${t('dialogs:ocrReview.unknown')})`, weg: true };
  };
  const lijst = () => paletteItems();
  const beschikbaar = createMemo(() => {
    const inPalet = new Set(lijst());
    const q = zoek().trim().toLowerCase();
    return [
      { categorie: t('view.drawingToolbar'), items: vast.map((x) => ({ id: x.id, naam: x.naam(), icon: x.icon })) },
      ...kiesbarePaletItems(PALETTE_TOOLS, t, language()),
    ].map((g) => ({ ...g, items: g.items.filter((x) => !inPalet.has(x.id) && (!q || x.naam.toLowerCase().includes(q))) }))
      .filter((g) => g.items.length);
  });
  const vol = () => lijst().length >= MAX_PALET_ITEMS;

  function voegToe(id) {
    if (!id || vol()) return;
    const nu = [...lijst()];
    const plek = gekozen() >= 0 ? Math.min(gekozen() + 1, nu.length) : nu.length;
    nu.splice(plek, 0, id);
    setPaletteItems(nu);
    // Een scheidingslijn naast een andere of aan de rand vervalt.
    const waar = paletteItems().indexOf(id);
    setGekozen(id === SCHEIDING ? Math.min(plek, paletteItems().length - 1) : waar);
    if (bron() === id) setBron(null);
  }
  function haalWeg(i) {
    if (i < 0) return;
    setPaletteItems(lijst().filter((_, j) => j !== i));
    setGekozen(Math.min(i, paletteItems().length - 1));
  }
  function schuif(stap) {
    const id = lijst()[gekozen()];
    const naar = gekozen() + stap;
    setPaletteItems(verplaats(lijst(), gekozen(), naar));
    setGekozen(id === SCHEIDING ? Math.min(naar, paletteItems().length - 1) : paletteItems().indexOf(id));
  }

  return (
    <div class="customize-columns">
      <div class="customize-column">
        <div>{t('customize.availableTools')}</div>
        <input class="workspace-dialog-field" style={{ flex: '0 0 auto' }} type="text" id="customize-search"
          placeholder={t('common:search')} value={zoek()} onInput={(e) => setZoek(e.currentTarget.value)} />
        <div class="customize-list" style={{ height: '264px' }}>
          <For each={beschikbaar()}>
            {(groep) => (
              <>
                <div class="customize-head">{groep.categorie}</div>
                <For each={groep.items}>
                  {(x) => (
                    <button type="button" class="customize-row" data-available={x.id} classList={{ selected: bron() === x.id }}
                      onClick={() => setBron(x.id)} onDblClick={() => voegToe(x.id)}>
                      <span class="customize-icon" innerHTML={x.icon} aria-hidden="true" />
                      <span class="customize-name" title={x.naam}>{x.naam}</span>
                    </button>
                  )}
                </For>
              </>
            )}
          </For>
        </div>
      </div>
      <div class="customize-buttons">
        <button class="pref-btn" id="customize-add" disabled={!bron() || vol()} onClick={() => voegToe(bron())}>{t('common:add')}</button>
        <button class="pref-btn" id="customize-remove" disabled={gekozen() < 0} onClick={() => haalWeg(gekozen())}>{t('dialogs:cadImport.remove')}</button>
        <button class="pref-btn" id="customize-separator" disabled={vol()} onClick={() => voegToe(SCHEIDING)}>{t('customize.separator')}</button>
        <button class="pref-btn" id="customize-up" disabled={gekozen() <= 0} onClick={() => schuif(-1)}>{t('dialogs:mergePdfs.moveUp')}</button>
        <button class="pref-btn" id="customize-down" disabled={gekozen() < 0 || gekozen() >= lijst().length - 1} onClick={() => schuif(1)}>{t('dialogs:mergePdfs.moveDown')}</button>
      </div>
      <div class="customize-column">
        <div>{t('customize.shown')}</div>
        <div class="customize-list" style={{ height: '290px' }}>
          <For each={lijst()}>
            {(id, i) => (
              <button type="button" class="customize-row" data-shown={id} onClick={() => setGekozen(i())} onDblClick={() => haalWeg(i())}
                classList={{ selected: gekozen() === i(), unavailable: id !== SCHEIDING && !!info(id).weg }}>
                <Show when={id !== SCHEIDING} fallback={<span class="customize-line" title={t('customize.separator')} />}>
                  <span class="customize-icon" innerHTML={info(id).icon || ''} aria-hidden="true" />
                  <span class="customize-name" title={info(id).naam}>{info(id).naam}</span>
                </Show>
              </button>
            )}
          </For>
        </div>
      </div>
    </div>
  );
}

function PanelsPart() {
  const { t } = useTranslation('ribbon');
  const [gekozen, setGekozen] = createSignal(null);
  const naam = (id) => t(LEFT_PANEL_TABS.find((tab) => tab.id === id).title);
  const plek = () => alleTabs().indexOf(gekozen());
  const schuif = (stap) => zetTabVolgorde(verplaats(alleTabs(), plek(), plek() + stap));
  const laatste = (id) => isTabZichtbaar(id) && alleTabs().filter(isTabZichtbaar).length === 1;

  return (
    <div class="customize-columns">
      <div class="customize-list" style={{ flex: '1' }}>
        <For each={alleTabs()}>
          {(id) => (
            <div class="customize-row" data-panel-row={id} classList={{ selected: gekozen() === id }} onClick={() => setGekozen(id)}>
              <input type="checkbox" checked={isTabZichtbaar(id)} disabled={laatste(id)} aria-label={naam(id)}
                onChange={(e) => zetTabZichtbaar(id, e.currentTarget.checked)} />
              <span class="customize-name">{naam(id)}</span>
            </div>
          )}
        </For>
      </div>
      <div class="customize-buttons">
        <button class="pref-btn" id="customize-up" disabled={plek() <= 0} onClick={() => schuif(-1)}>{t('dialogs:mergePdfs.moveUp')}</button>
        <button class="pref-btn" id="customize-down" disabled={plek() < 0 || plek() >= alleTabs().length - 1} onClick={() => schuif(1)}>{t('dialogs:mergePdfs.moveDown')}</button>
      </div>
    </div>
  );
}

export default function CustomizeInterfaceDialog(props) {
  const { t } = useTranslation('ribbon');
  const [tab, setTab] = createSignal(TABS.includes(props.data?.tab) ? props.data.tab : 'ribbon');
  const close = () => closeDialog('customize-interface');
  const namen = {
    ribbon: () => t('customize.ribbonGroups'),
    palette: () => t('view.drawingToolbar'),
    panels: () => t('customize.panelTabs'),
  };
  const herstel = () => (tab() === 'panels' ? herstelTabs() : zetDeelTerug(tab()));

  return (
    <Dialog title={t('customize.title')} dialogClass="customize-dialog" onClose={close}
      footer={<>
        <button class="pref-btn" id="customize-reset" disabled={isStandaard(inrichting(), tab())} onClick={herstel}>
          {t('dialogs:styleType.resetDefault')}
        </button>
        <button class="pref-btn pref-btn-primary" onClick={close}>{t('common:close')}</button>
      </>}>
      <div class="workspace-dialog-body">
        <p class="workspace-dialog-intro">{t('customize.intro')}</p>
        <div class="profile-tabs" role="tablist">
          <For each={TABS}>
            {(id) => (
              <button type="button" class="profile-tab" role="tab" data-customize-tab={id} classList={{ active: tab() === id }}
                aria-selected={tab() === id} onClick={() => setTab(id)}>{namen[id]()}</button>
            )}
          </For>
        </div>
        <Show when={tab() === 'ribbon'}><RibbonPart /></Show>
        <Show when={tab() === 'palette'}><PalettePart /></Show>
        <Show when={tab() === 'panels'}><PanelsPart /></Show>
      </div>
    </Dialog>
  );
}
