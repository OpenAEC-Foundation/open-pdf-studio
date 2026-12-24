import { createSignal } from 'solid-js';
import { bewaarLayoutVoorkeur } from '../../core/layout-voorkeur.js';
import {
  paneelVolgorde, zichtbarePanelen, metPaneelZichtbaar, metPaneelVolgorde,
} from '../../core/interface-layout.js';
import { inrichting, zetInrichting, zetDeelTerug } from './interfaceLayoutStore.js';
import { LEFT_PANEL_TABS, LEFT_PANEL_TAB_IDS } from '../data/leftPanelTabs.js';

const [activeTab, setActiveTabRaw] = createSignal('thumbnails');
const [collapsed, setCollapsedRaw] = createSignal(false);

// Tab en ingeklapt-stand blijven over een herstart bewaard (#932).
function setActiveTab(panelId) {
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

/**
 * De tabbladen in de strook. Opent een knop of opdracht een verborgen tabblad
 * (bijvoorbeeld Tags op het tabblad Beeld), dan staat het er zolang het open is.
 */
export const getoondeTabs = () => {
  const zichtbaar = new Set(zichtbareTabs());
  return alleTabs().filter((id) => zichtbaar.has(id) || id === activeTab());
};

// Na een wijziging in de inrichting: niet op een verborgen tabblad blijven staan.
function verlaatVerborgenTab() {
  if (isTabZichtbaar(activeTab())) return;
  const id = zichtbareTabs()[0];
  setActiveTab(id);
  // De inhoud van dat tabblad bijwerken; laat geladen, want left-panel.js
  // trekt de renderer mee.
  import('../../ui/panels/left-panel.js').then((m) => m.refreshActiveTab()).catch(() => {});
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
  verlaatVerborgenTab();
}

// Het tabblad waar de gebruiker vandaan kwam, voor knoppen die een tabblad
// aan en uit zetten.
let vorigeTab = null;

/** Een tabblad openen, of als het al open staat terug naar het vorige. */
export function wisselTab(id) {
  if (activeTab() !== id || collapsed()) { switchToLeftPanelTab(id); return; }
  const terug = [vorigeTab, ...zichtbareTabs()].find((x) => x && x !== id && isTabZichtbaar(x));
  if (terug) switchToLeftPanelTab(terug); else zetIngeklapt(true);
}

export function switchToLeftPanelTab(panelId) {
  setActiveTab(panelId);
  if (collapsed()) {
    zetIngeklapt(false);
  }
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
  if (typeof tab === 'string' && tab) setActiveTabRaw(isTabZichtbaar(tab) ? tab : zichtbareTabs()[0]);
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
  activeTab, setActiveTab,
  collapsed, setCollapsed
};
