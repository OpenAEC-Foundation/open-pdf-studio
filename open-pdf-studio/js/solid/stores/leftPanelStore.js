import { batch, createSignal } from 'solid-js';
import { bewaarLayoutVoorkeur } from '../../core/layout-voorkeur.js';
import {
  normaliseerInterfaceLayout, paneelVolgorde, zichtbarePanelen, metPaneelZichtbaar, metPaneelVolgorde,
} from '../../core/interface-layout.js';
import { inrichting, zetInrichting, zetDeelTerug } from './interfaceLayoutStore.js';
import { LEFT_PANEL_TABS, LEFT_PANEL_TAB_IDS } from '../data/leftPanelTabs.js';

const [leftSelection, setActiveTabRaw] = createSignal('thumbnails');
const [collapsed, setCollapsedRaw] = createSignal(false);

// Tab en ingeklapt-stand blijven over een herstart bewaard (#932).
function setActiveTab(panelId) {
  if (isRight(panelId)) {
    if (rightTab() !== panelId) previousRight = rightTab();
    updateRight({ rightTab: panelId });
    return;
  }
  if (activeTab() !== panelId) vorigeTab = activeTab();
  setActiveTabRaw(panelId);
  bewaarLayoutVoorkeur('leftPanelTab', panelId);
}

function setCollapsed(value) {
  setCollapsedRaw(!!value);
  bewaarLayoutVoorkeur('leftPanelCollapsed', !!value);
}

// ── Eigen keuze en volgorde van de tabbladen (#1616) ────────────────────

/** Alle tabbladen in de volgorde van de gebruiker, ook de verborgen. */
export const alleTabs = () => paneelVolgorde(inrichting(), LEFT_PANEL_TAB_IDS);
export const zichtbareTabs = () => zichtbarePanelen(inrichting(), LEFT_PANEL_TABS);
export const isTabZichtbaar = (id) => zichtbareTabs().includes(id);

// Keep a single tab order for Customize, with independent selections per side.
// Commands may temporarily reveal a hidden tab on its configured side.
export const isRight = id => inrichting()?.panels?.right?.includes(id) ?? false;
export const rightCollapsed = () => inrichting()?.panels?.rightCollapsed === true;
const firstOnSide = right => zichtbareTabs().find(id => isRight(id) === right) ?? null;
export const activeTab = () => leftSelection() && !isRight(leftSelection()) ? leftSelection() : firstOnSide(false);
export const rightTab = () => {
  if (!inrichting()?.panels?.right?.length) return null;
  const id = inrichting().panels.rightTab;
  return LEFT_PANEL_TAB_IDS.includes(id) && isRight(id) ? id : firstOnSide(true);
};
export const isTabActive = id => id === (isRight(id) ? rightTab() : activeTab());
export const isTabOpen = id => isTabActive(id) && !(isRight(id) ? rightCollapsed() : collapsed());
export const getoondeTabs = () => {
  const zichtbaar = new Set(zichtbareTabs());
  return alleTabs().filter(id => zichtbaar.has(id) || isTabActive(id));
};
export const tabsOnSide = right => getoondeTabs().filter(id => isRight(id) === right);

function updateRight(changes) {
  const layout = normaliseerInterfaceLayout(inrichting());
  Object.assign(layout.panels, changes);
  zetInrichting(normaliseerInterfaceLayout(layout));
}

export function toggleRightPanelCollapsed() {
  updateRight({ rightCollapsed: !rightCollapsed() });
}

function refreshPanels() {
  import('../../ui/panels/left-panel.js').then((m) => m.refreshActiveTab()).catch(() => {});
}

function verlaatVerborgenTab() {
  if (!isTabZichtbaar(leftSelection()) || isRight(leftSelection())) setActiveTab(firstOnSide(false));
  if (!isTabZichtbaar(rightTab())) updateRight({ rightTab: firstOnSide(true) });
  refreshPanels();
}

/** Move a tab before another tab on its destination strip, or append it. */
export function movePanelTab(id, right, before = null) {
  if (!LEFT_PANEL_TAB_IDS.includes(id) || id === before) return;
  const order = alleTabs().filter(x => x !== id);
  const index = order.indexOf(before);
  order.splice(index < 0 ? order.length : index, 0, id);
  const layout = metPaneelVolgorde(inrichting(), LEFT_PANEL_TAB_IDS, order);
  if (isRight(id) === right) {
    zetInrichting(layout);
    return;
  }
  layout.panels.right = order.filter(x => x === id ? right : isRight(x));
  if (right) {
    layout.panels.rightTab = id;
    delete layout.panels.rightCollapsed;
  }
  batch(() => {
    zetInrichting(normaliseerInterfaceLayout(layout));
    if (right && leftSelection() === id) setActiveTab(firstOnSide(false));
    if (!right) switchToLeftPanelTab(id);
  });
  refreshPanels();
}

export function zetTabZichtbaar(id, aan) {
  zetInrichting(metPaneelZichtbaar(inrichting(), LEFT_PANEL_TABS, id, aan));
  verlaatVerborgenTab();
}

export function zetTabVolgorde(ids) {
  zetInrichting(metPaneelVolgorde(inrichting(), LEFT_PANEL_TAB_IDS, ids));
}

export function herstelTabs() {
  zetDeelTerug('panels');
  setActiveTab('thumbnails');
  zetIngeklapt(false);
  previousRight = vorigeTab = null;
  refreshPanels();
}

// Het tabblad waar de gebruiker vandaan kwam, voor knoppen die een tabblad
// aan en uit zetten.
let vorigeTab = null;
let previousRight = null;

/** Een tabblad openen, of als het al open staat terug naar het vorige. */
export function wisselTab(id) {
  if (!isTabOpen(id)) { switchToLeftPanelTab(id); return; }
  const right = isRight(id);
  const terug = [right ? previousRight : vorigeTab, ...zichtbareTabs()]
    .find(x => x && x !== id && isRight(x) === right && isTabZichtbaar(x));
  if (terug) switchToLeftPanelTab(terug);
  else if (right) toggleRightPanelCollapsed();
  else zetIngeklapt(true);
}

export function switchToLeftPanelTab(panelId) {
  setActiveTab(panelId);
  if (isRight(panelId)) {
    if (rightCollapsed()) toggleRightPanelCollapsed();
  } else if (collapsed()) zetIngeklapt(false);
}

export function toggleLeftPanelCollapsed() {
  zetIngeklapt(!collapsed());
}

// Inklappen/uitklappen inclusief de breedte die de sleepgreep inline zette:
// die moet weg bij inklappen (anders wint hij van .collapsed) en terug bij
// uitklappen.
function zetIngeklapt(willCollapse) {
  setCollapsed(willCollapse);
  const panel = typeof document !== 'undefined' ? document.getElementById('left-panel') : null;
  if (panel) {
    if (willCollapse) {
      if (panel.style.width) panel.dataset.prevWidth = panel.style.width;
      panel.style.width = '';
    } else if (panel.dataset.prevWidth) {
      panel.style.width = panel.dataset.prevWidth;
    }
  }
}

/**
 * Indeling uit de voorkeuren op het paneel zetten (opstart, werkruimte
 * wisselen). `breedte` null = de breedte uit het stijlblad.
 */
export function herstelLeftPanel({ collapsed: ingeklapt, tab, breedte }) {
  // Een verborgen of niet meer bestaand tabblad: het eerste zichtbare.
  setActiveTabRaw(isTabZichtbaar(tab) && !isRight(tab) ? tab : firstOnSide(false));
  if (rightTab() && !isTabZichtbaar(rightTab())) updateRight({ rightTab: firstOnSide(true) });
  setCollapsedRaw(!!ingeklapt);
  const panel = typeof document !== 'undefined' ? document.getElementById('left-panel') : null;
  if (!panel) return;
  const px = typeof breedte === 'number' && breedte > 0 ? `${Math.round(breedte)}px` : '';
  if (ingeklapt) {
    panel.style.width = '';
    if (px) panel.dataset.prevWidth = px; else delete panel.dataset.prevWidth;
  } else {
    panel.style.width = px;
    delete panel.dataset.prevWidth;
  }
}

export {
  setActiveTab,
  collapsed, setCollapsed
};
