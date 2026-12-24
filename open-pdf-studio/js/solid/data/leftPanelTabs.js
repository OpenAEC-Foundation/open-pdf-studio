// De tabbladen van het linkerpaneel (#1616): id, naam en standaardvolgorde.
// `hidden` staat standaard uit en is met rechtsklikken op de tabstrook aan te
// zetten (#1395). De volgorde en keuze van de gebruiker staan in
// core/interface-layout.js; verander een id dus niet.
export const LEFT_PANEL_TABS = Object.freeze([
  { id: 'thumbnails', title: 'properties:leftPanel.thumbnails', label: 'properties:docInfo.pages' },
  { id: 'bookmarks', title: 'properties:leftPanel.bookmarks' },
  { id: 'annotations', title: 'properties:leftPanel.annotations' },
  { id: 'attachments', title: 'properties:leftPanel.attachments' },
  { id: 'signatures', title: 'properties:leftPanel.signatures' },
  { id: 'layers', title: 'properties:leftPanel.layers' },
  { id: 'annotation-layers', title: 'ribbon:annotationLayers.title' },
  { id: 'form-fields', title: 'properties:leftPanel.formFields' },
  { id: 'destinations', title: 'properties:leftPanel.destinations' },
  { id: 'tags', title: 'properties:leftPanel.tags' },
  { id: 'links', title: 'properties:leftPanel.links' },
  { id: 'measurements', title: 'properties:leftPanel.measurements' },
  { id: 'schedules', title: 'properties:leftPanel.schedules' },
  { id: 'tool-sets', title: 'properties:leftPanel.toolSets' },
  { id: 'stamps', title: 'properties:leftPanel.stamps' },
  { id: 'properties', title: 'properties:title', hidden: true },
  { id: 'drawing-tools', title: 'ribbon:view.drawingToolbar', hidden: true },
]);

export const LEFT_PANEL_TAB_IDS = Object.freeze(LEFT_PANEL_TABS.map((tab) => tab.id));
