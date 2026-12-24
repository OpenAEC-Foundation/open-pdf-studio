// Het eigenschappenpaneel als tabblad van het linkerpaneel (#1395). Zet de
// gebruiker dat tabblad aan, dan vervangt het het paneel rechts.
import { panelVisible, panelCollapsed } from './propertiesStore.js';
import { activeTab, collapsed, isTabZichtbaar, switchToLeftPanelTab, wisselTab } from './leftPanelStore.js';

const TAB = 'properties';

export const propertiesInTab = () => isTabZichtbaar(TAB);
export const propertiesShown = () => (propertiesInTab()
  ? activeTab() === TAB && !collapsed()
  : panelVisible() && !panelCollapsed());
export const openPropertiesTab = () => switchToLeftPanelTab(TAB);
export const togglePropertiesTab = () => wisselTab(TAB);
