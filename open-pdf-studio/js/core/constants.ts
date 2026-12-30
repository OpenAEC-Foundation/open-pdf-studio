import type { Preferences } from '../types/preferences.js';
import { MCP_STANDAARD } from './mcp-standaard.js';

// Handle types for annotation selection and manipulation
export const HANDLE_SIZE = 6;

export const HANDLE_TYPES = {
  MOVE: 'move',
  TOP_LEFT: 'tl',
  TOP_RIGHT: 'tr',
  BOTTOM_LEFT: 'bl',
  BOTTOM_RIGHT: 'br',
  TOP: 't',
  BOTTOM: 'b',
  LEFT: 'l',
  RIGHT: 'r',
  LINE_START: 'line_start',
  LINE_END: 'line_end',
  RADIUS: 'radius',
  ROTATE: 'rotate',
  // Eigen draaipunt van afbeelding/stempel/handtekening (#826, draaipunt.js).
  PIVOT: 'pivot',
  CALLOUT_ARROW: 'callout_arrow',
  CALLOUT_KNEE: 'callout_knee',
  CALLOUT_MOVE: 'callout_move',
  POLYLINE_NODE: 'polyline_node',
  POLYLINE_EDGE: 'polyline_edge',
  // Krommen op een polylijn of veelhoek (#1169): een stuurpunt
  // (curve_handle_<segment>_<1|2>) en het buigen van een segment
  // (curve_bend_<segment>_<t maal 10000>).
  CURVE_HANDLE: 'curve_handle',
  CURVE_BEND: 'curve_bend',
  LEADER_START: 'leader_start',
  LEADER_END: 'leader_end',
  LABEL_MOVE: 'label_move',
  // Textbox multi-leader handles. <id> is appended to encode the leader.
  LEADER_ADD: 'leader_add',
  LEADER_TIP: 'leader_tip',
  LEADER_KNEE: 'leader_knee',
  LEADER_DELETE: 'leader_delete',
  // ─── Grippoints (CAD-style stretch grips) ──────────────────────────────
  // These are emitted in addition to (or in place of) the resize handles
  // above. They drive the "grip stretch" interaction in select-tool: click
  // a grip → enter stretch mode anchored at the grip's original location.
  LINE_MID: 'line_mid',           // line/arrow midpoint → move whole line
  RECT_CENTER: 'rect_center',     // box/rect/textbox center → move whole shape
  CIRCLE_CENTER: 'circle_center', // circle center → move whole circle
  POLYLINE_EDGE_MID: 'polyline_edge_mid',
} as const;

// Default application preferences
export const DEFAULT_PREFERENCES: Preferences = {
  // Theme
  theme: 'default',
  uiScale: 100,

  // Pagina-indeling waarmee een document opent (#1289): 'single',
  // 'continuous', 'facing' of 'book' (js/core/standaard-weergave.js).
  // Enkelpagina is de standaard. Het vlaggetje viewModeDefaultSingle hoort
  // bij de eenmalige overgang: een opgeslagen 'continuous' van voor de
  // instelling (de kortstondige oude standaard) gaat een keer terug.
  defaultViewMode: 'single',
  viewModeDefaultSingle: true,
  initialZoom: 'page',
  // Voorkeurs-OCR-engine van een extensie (js/pdf/ocr-engines.js, #970);
  // null = de ingebouwde Tesseract.
  ocrEngine: null,
  // Laatst gekozen OCR-taal van de ingebouwde Tesseract (#1083): 'auto' of
  // een Tesseract-opgave als 'nld+eng' (js/pdf/ocr-talen.js).
  ocrLanguage: 'auto',
  // Extensiecatalogus (#969): eigen catalogus-links (de standaard van het
  // project staat altijd vooraan, zie js/plugins/extension-catalog.js) en de
  // bron per geïnstalleerde extensie.
  extensionCatalogs: [],
  extensionSources: {},

  // General — authorName defaults to '' (resolved to OS username at load time)
  authorName: '',

  // Zoeken: beide bronnen staan standaard aan
  searchInText: true,
  searchInAnnotations: true,

  // Snapping — 45 means Shift snaps to 0/45/90/135…: horizontaal,
  // verticaal én diagonaal.
  angleSnapDegrees: 45,
  enableAngleSnap: true,

  // Grid snapping (gridSize is in user units = mm by default — converted to
  // app pixels via getMeasureScale at draw / snap time)
  gridSize: 10,
  enableGridSnap: false,
  showGrid: false,

  // Polar tracking (CAD-style angular guide while drawing)
  polarTrackingEnabled: false,
  polarIncrement: 45,        // degrees
  polarTolerance: 3,         // degrees of tolerance to engage snap

  // Object snapping
  enableObjectSnap: true,
  snapToEndpoints: true,
  snapToMidpoints: true,
  snapToCenters: true,
  // Vertex = elk tussenpunt van een polylijn/veelhoek (los van de
  // eindpunten). Start point = het eerste punt waarmee het object is
  // getekend (lijnstart, eerste polylijnpunt, eerste hoek).
  snapToVertices: true,
  snapToStartPoints: true,
  snapToEdges: false,
  snapToIntersections: true,
  snapToPerpendicular: false,
  snapToQuadrant: false,
  snapToTangent: false,
  snapToNearest: false,
  showSnapTypeLabel: true,
  objectSnapRadius: 12,
  snapToPdfContent: true,
  // Alignment snapping for image annotations: while moving an image, its
  // edges/centres snap to the edges/centres of OTHER images (design-tool style
  // guide lines); while resizing, its width/height snaps to another image's
  // width/height ("equal width"). Uses objectSnapRadius as its tolerance.
  enableImageAlignSnap: true,
  // Move inference (#519, G / mv): tracking lines through points of other
  // geometry (and acquired points), extension lines of lines / wall faces,
  // and parallel / perpendicular guides. Polar during a move follows the
  // polar-tracking settings above.
  moveInferenceTracking: true,
  moveInferenceExtension: true,
  moveInferenceParallel: true,
  // CAD behavior — keep drawing tool active after committing one annotation
  // so the user can place multiple in a row without re-selecting the tool.
  // Esc returns to select.
  keepToolActive: true,

  // Line tool 'continue' mode: after placing a line, the next line starts at
  // the previous line's endpoint (chained segments) until Esc/right-click.
  // Off by default. Toggled by a checkbox on the line tool. Reuses the same
  // chain mechanism as the wall tool.
  lineContinue: false,

  // Wall tool location line (#1230): which line the clicks follow, seen along
  // the drawing direction. 'center' (the centerline, as the tool always drew),
  // 'left' (the clicks are the left face, the body lies to the right) or
  // 'right'. The stored wall is always its centerline.
  wallLocationLine: 'center',
  wallTypes: {},
  // Settings of the wall, beam and rebar series tools (#1609), per tool
  // (plattegrond/constructie-standaarden.js).
  constructionDefaults: {},

  // Ribbon collapsed state: when true the ribbon body is hidden and only the
  // tab strip is shown (toggled by the chevron at the end of the tab strip).
  ribbonCollapsed: false,
  // Lint van één regel (#1477): kleine pictogrammen, geen groepsnamen.
  ribbonSingleRow: false,

  // Appearance
  defaultAnnotationColor: '#FF0000',
  defaultLineWidth: 2,
  defaultFontSize: 16,
  // Dekking van een nieuwe vlakmarkering in procenten; eerder stond hier 50 maar
  // las het tekengereedschap hem niet (de markering was altijd 30).
  highlightOpacity: 30,
  highlightOpacityLive: true,
  highlightBlendMode: 'multiply',

  // TextBox defaults — witte achtergrond, zodat een tekstvak op een drukke
  // (CAD-)ondergrond leesbaar is zonder eerst een vulling aan te zetten.
  textboxFillColor: '#FFFFFF',
  textboxFillNone: false,
  textboxStrokeColor: '#FF0000',
  textboxBorderWidth: 1,
  textboxBorderStyle: 'solid',
  textboxOpacity: 100,
  textboxBlendMode: 'normal',
  textboxFontSize: 8,
  // Kader na het typen passend om de tekst (#1328), tekstvak en aanhaalvak.
  textboxAutoFit: false,
  textboxFontFamily: 'Arial',
  textboxTextColor: '#000000',
  // Teken- en alineastijl (#1150). Geen regelafstand: dan geldt die van het tekenen.
  textboxFontBold: false,
  textboxFontItalic: false,
  textboxFontUnderline: false,
  textboxFontStrikethrough: false,
  textboxTextAlign: 'left',
  textboxTextVAlign: 'top',

  // Callout defaults
  calloutFillColor: '#FFFBEB',
  calloutFillNone: false,
  calloutStrokeColor: '#FF0000',
  calloutBorderWidth: 1,
  calloutBorderStyle: 'solid',
  calloutOpacity: 100,
  calloutBlendMode: 'normal',
  calloutFontSize: 14,
  calloutFontFamily: 'Arial',
  calloutTextColor: '#000000',
  calloutFontBold: false,
  calloutFontItalic: false,
  calloutFontUnderline: false,
  calloutFontStrikethrough: false,
  calloutTextAlign: 'left',
  calloutTextVAlign: 'top',

  // Rectangle defaults
  rectFillColor: '#FFFBEB',
  rectFillNone: true,
  rectStrokeColor: '#FF0000',
  rectBorderWidth: 1,
  rectBorderStyle: 'solid',
  rectOpacity: 100,
  rectBlendMode: 'normal',

  // Circle/Ellipse defaults
  circleFillColor: '#FFFBEB',
  circleFillNone: true,
  circleStrokeColor: '#FF0000',
  circleBorderWidth: 1,
  circleBorderStyle: 'solid',
  circleOpacity: 100,
  circleBlendMode: 'normal',

  // Arrow defaults
  arrowFillColor: '#FF0000',
  arrowFillNone: true,
  arrowStrokeColor: '#FF0000',
  arrowLineWidth: 2,
  arrowBorderStyle: 'solid',
  arrowStartHead: 'none',
  arrowEndHead: 'open',
  arrowHeadSize: 10,
  arrowOpacity: 100,
  arrowBlendMode: 'normal',

  // Draw/Freehand defaults
  drawStrokeColor: '#FF0000',
  drawLineWidth: 2,
  drawOpacity: 100,
  drawBlendMode: 'normal',
  // Drukgevoelige inkt (#385): pendruk stuurt de breedte (een muis blijft
  // vast), minimale breedte in % van de lijndikte, gladheid 0..100, en
  // alleen de pen tekent (aanraking genegeerd).
  drawPressure: true,
  drawPressureMinWidth: 30,
  drawSmoothing: 50,
  drawPenOnly: false,
  mobilePen: 'pen',
  mobilePenStyles: {},

  // Line defaults
  lineStrokeColor: '#FF0000',
  lineLineWidth: 2,
  lineBorderStyle: 'solid',
  lineOpacity: 100,
  lineBlendMode: 'normal',

  // Highlight defaults
  highlightColor: '#FFFF00',

  // Polygon defaults
  polygonFillColor: '#FFFBEB',
  polygonFillNone: true,
  polygonStrokeColor: '#FF0000',
  polygonLineWidth: 2,
  polygonBorderStyle: 'solid',
  polygonOpacity: 100,
  polygonBlendMode: 'normal',

  // Cloud defaults
  cloudFillColor: '#FFFBEB',
  cloudFillNone: true,
  cloudStrokeColor: '#FF0000',
  cloudLineWidth: 2,
  // Booggrootte van nieuwe wolken (#1334); 0 = de standaard.
  cloudArcSize: 0,
  cloudBorderStyle: 'solid',
  cloudOpacity: 100,
  cloudBlendMode: 'normal',

  // Cloud Polyline defaults
  cloudPolylineStrokeColor: '#FF0000',
  cloudPolylineLineWidth: 2,
  cloudPolylineOpacity: 100,
  cloudPolylineBlendMode: 'normal',
  cloudAttachNote: false,

  // Comment/Note defaults
  commentColor: '#FFFF00',
  commentIcon: 'comment',

  // Polyline defaults
  polylineStrokeColor: '#FF0000',
  polylineLineWidth: 2,
  polylineBorderStyle: 'solid',
  polylineOpacity: 100,
  polylineBlendMode: 'normal',

  // Redaction defaults
  redactionOverlayColor: '#000000',

  // Measurement global
  measureRounding: 'none', // legacy numeric steps are mm; imperial steps include 'in'
  measureCtrlSnap: 10,
  // Getalnotatie van maten (#629): 'auto' volgt de taal (nl: komma),
  // 'comma' / 'point' overschrijven het decimaalteken.
  measureDecimalNotation: 'auto',
  measureDigitGrouping: false,
  // Schaalcontrole (#629): drempels in procenten.
  scaleCheckOkPercent: 0.5,
  scaleCheckWarnPercent: 2,
  // Imperiale lengtes (#996): 'decimal' (12.53 ft) of 'feetInch' (12'-6 3/8"),
  // kleinste breuk 1/2 .. 1/64 inch. Oppervlaktes blijven in sq ft.
  imperialLengthFormat: 'decimal',
  imperialFractionPrecision: 16,
  // Welke standaardschalen de schaallijsten tonen (#996): 'metric',
  // 'imperial' of 'both'. Standaard metrisch: imperiale schalen en inches
  // verschijnen pas als de gebruiker daarvoor kiest.
  scaleUnitSystem: 'metric',
  // Eenmalige overgang van de oude standaard 'both' naar 'metric' is gedaan
  // (eenhedenstelsel.js, migreerStelselStandaard).
  unitsDefaultMetric: true,

  // Measure Distance defaults
  measureDistShowLabel: true,
  measureDistStrokeColor: '#FF0000',
  measureDistLineWidth: 2,
  measureDistBorderStyle: 'solid',
  measureDistOpacity: 100,
  measureDistBlendMode: 'normal',
  measureDistStartHead: 'openCircle',
  measureDistEndHead: 'openCircle',
  measureDistHeadSize: 12,
  measureDistDimSystem: true, // untouched defaults follow the unit system
  measureDistDimScale: 25.4 / 72,
  measureDistDimUnit: 'mm',
  measureDistDimPrecision: 0,

  // Measure Area defaults
  measureAreaShowLabel: true,
  measureAreaStrokeColor: '#0000FF',
  measureAreaFillColor: '#0000FF',
  measureAreaFillNone: true,
  measureAreaLineWidth: 2,
  measureAreaBorderStyle: 'solid',
  measureAreaOpacity: 100,
  measureAreaBlendMode: 'normal',
  measureAreaDimSystem: true, // untouched defaults follow the unit system
  measureAreaDimScale: 25.4 / 72,
  measureAreaDimUnit: 'mm',
  measureAreaDimPrecision: 2,
  // Lengte van elke rechte zijde tonen (#536); standaard uit.
  measureAreaShowEdgeLengths: false,
  // Tekstgrootte (pt) van de zijdematen van nieuwe meetvlakken (#1529).
  measureAreaEdgeFontSize: 11,
  // Omtrek achter de oppervlakte in het label van nieuwe meetvlakken (#1464); standaard aan.
  measureAreaShowPerimeter: true,
  // Meetvlak als rechthoek in twee klikken (#1374); standaard uit (veelhoek).
  measureAreaRectangle: false,
  // Size box next to a selected shape (#1614): the corner it stands at and how
  // far it was dragged, its unit ('' follows the scale) and its decimals
  // (null: as a dimension line in that unit).
  boxSizePlace: { hoek: 'tr', dx: 0, dy: 0 },
  boxSizeUnit: '',
  boxSizeDecimals: null,
  // Weergave-eenheid van de oppervlakte (#1129): '' volgt de schaal (het
  // kwadraat van de lengte-eenheid), anders 'm²', 'ha', 'ft²' of 'ac'.
  measureAreaDisplayUnit: '',

  // Filled Area defaults (user-drawn contour with arcs + holes, solid + hatch fill)
  filledAreaStrokeColor: '#000000',
  filledAreaFillColor: '#cccccc',
  filledAreaFillNone: false,
  filledAreaLineWidth: 1,
  filledAreaBorderStyle: 'solid',
  filledAreaOpacity: 100,
  filledAreaBlendMode: 'normal',
  filledAreaHatchPattern: 'none',
  filledAreaHatchColor: '#000000',
  filledAreaHatchScale: 100,
  filledAreaHatchAngle: 0,

  // Measure Perimeter defaults
  measurePerimShowLabel: true,
  measurePerimStrokeColor: '#0000FF',
  measurePerimLineWidth: 2,
  measurePerimBorderStyle: 'solid',
  measurePerimOpacity: 100,
  measurePerimBlendMode: 'normal',
  measurePerimStartHead: 'none',
  measurePerimEndHead: 'none',
  measurePerimHeadSize: 12,
  measurePerimDimSystem: true, // untouched defaults follow the unit system
  measurePerimDimScale: 25.4 / 72,
  measurePerimDimUnit: 'mm',
  measurePerimDimPrecision: 2,

  // Behavior
  autoSelectAfterCreate: true,
  // A plain click on another annotation adds it to the selection (#1603).
  clickAddsToSelection: false,
  // A vector snippet takes the annotations in its area along as fixed content (#1402).
  snippetWithAnnotations: true,
  dynamicMarkupScaling: true,
  // Text, arrowheads and line width of new markups from the sheet (#1652).
  matchSheetSize: false,
  matchSheetSizePercent: 100,
  confirmBeforeDelete: true,
  // Hoekgrepen behouden de verhouding (#1323): Shift vrij, Ctrl vanuit het midden.
  cornerHandlesKeepRatio: false,
  // De melding dat een bestand alleen-lezen geopend is (#1317).
  showReadOnlyNotice: true,
  wheelZoomWithoutCtrl: false,
  // Muiswiel automatisch (#1337): zoomen bij tekeningen, scrollen in tekst; zie ui/setup/wiel-beleid.js.
  wheelAutoZoom: false,
  reverseWheelZoom: false,
  wheelZoomStep: 0, // 0: existing zoom levels; otherwise percent of current zoom
  // Dubbelklik met de middelste muisknop = huidige pagina passend (#767).
  middleDoubleClickFit: true,
  // Slepen met de rechtermuisknop (#1241): 'menu' = zoals altijd (alleen het
  // snelmenu), 'pan' = slepen verschuift het blad en een klik houdt het menu.
  rightButtonDrag: 'menu',
  // Klikken met het hand-gereedschap zoomt in (#1161). Standaard uit: een
  // klik met de hand deed tot nu toe niets dan deselecteren. Ctrl + klik en
  // Ctrl + slepen zoomen altijd.
  handClickZoom: false,
  // Muiswiel boven het lint wisselt van tabblad (#852).
  ribbonWheelSwitchesTabs: true,
  // Bij een selectie naar het tabblad Opmaak (of Afbeelding) wisselen (#1611).
  ribbonSwitchOnSelection: true,
  // Opmaak al openen bij het kiezen van een tekengereedschap (#1692).
  ribbonSwitchOnTool: false,
  // Vloeiend (geanimeerd) scrollen, standaard uit (#1007, core/vloeiend-scrollen.js).
  smoothScrolling: false,

  // Stempelkiezer: ingebouwde stempels verbergen zodra er eigen stempels zijn
  // (annotations/stamp-picker-filter.js, #998).
  hideBuiltInStamps: false,

  // Startup
  startupTool: 'select',
  restoreLastSession: false,
  // Look for a newer version at startup and show a bar when there is one (#1276).
  checkUpdatesOnStartup: false,
  // Open a PDF printed to the virtual printer as a tab instead of in the
  // printer window (#1443, printQueueStore.js).
  openPrintsDirectly: false,
  // Reopen a document at the page, zoom and view mode it was closed with
  // (#1245, core/last-view.js).
  reopenAtLastView: true,
  dontAskDefaultPdf: false,

  // Screenshot annotate: intercept the system PrtScn key as a global hotkey
  // (opt-in; off by default because a global hotkey is intrusive).
  interceptPrintScreen: false,

  // Home → Screenshot: the last choices in the capture dialog (resolution
  // 'screen' = what the view shows, or a dpi; copy or save on Enter).
  screenshotResolution: 'screen',
  screenshotCustomDpi: 300,
  screenshotFormat: 'png',
  screenshotJpegQuality: 90,
  screenshotDefaultAction: 'copy',

  // AI-koppeling (MCP): standaard aan, zodat een AI-assistent meteen kan
  // koppelen. De koppeling luistert alleen op deze computer (127.0.0.1) en is
  // uit te zetten in Instellingen → Algemeen. Wie de koppeling eerder uitzette,
  // houdt die keuze (opgeslagen waarden winnen van de standaard).
  ...MCP_STANDAARD,

  // Display
  showHandles: true,
  handleSize: 8,

  // View
  thinLines: false,
  // Read aloud (#384): voice id ('' = the engine's default) and rate (1 = normal).
  readAloudVoice: '',
  readAloudRate: 1,
  // Online voices send the text being read to an online speech service:
  // only after the user opts in.
  readAloudAllowOnline: false,
  showScrollbars: false,
  showRulers: false,
  showCrosshairs: false,
  // Background color around and between the pages in the document view
  // (#859): '' = the default (light grey #e0e0e0, the theme around continuous
  // pages), or '#rrggbb'. Display only: never the page, print or export.
  pageBackgroundColor: '',
  // Favoriete kleuren (#1433): [{ color: '#rrggbb', name? }], gedeeld door alle
  // kleurkeuzelijsten; opschonen bij het lezen in core/favoriete-kleuren.js.
  favoriteColors: [],
  // Zware raster-pagina's (grote content-stream, bv. CAD-tekeningen met
  // miljoenen segmenten) progressief tegel-voor-tegel invullen via de
  // multi-proces worker-pool: parallelle eerste render (sneller), geen
  // zwart scherm, hoofdthread blijft vrij. Uitzetbaar in Voorkeuren.
  progressiveRender: true,
  // Incrementeel opslaan (#679): annotatie- en formulierwijzigingen achter de
  // bestaande bytes toevoegen in plaats van het hele bestand te herschrijven.
  // Experimenteel en standaard uit (docs/incrementeel-opslaan.md); wat niet
  // zeker past, wordt altijd volledig herschreven.
  incrementalSave: false,
  // Schermkalibratie voor Werkelijke grootte (#520): CSS-pixels per inch per
  // schermschaal ({ "1.25": 120.5 }). Gekalibreerd scherm: 100% is de echte
  // papiermaat. Leeg = niet gekalibreerd, dan bepaalt zoomDpi wat 100% is.
  screenCalibration: {},
  // Screen resolution (dpi) that defines 100% zoom on a screen without a
  // calibration (screenCalibration wins when this screen has one).
  zoomDpi: 110,
  // Page text sharpening 0-4 (0 = as rendered).
  pageSharpen: 2,
  // Unit for paper sizes in the properties panel (image width/height, scale
  // bar height): 'mm' | 'cm' | 'in' | 'pt' (#598). Display only — the model
  // stays in page points.
  paperSizeUnit: 'mm',
  // Keyboard shortcuts changed by the user (#714): only the commands whose
  // shortcuts differ from the defaults, { 'view.fitPage': ['Ctrl+K'] }.
  // See core/keybindings/registry.js.
  keyboardShortcuts: {},
  // Built-in two-letter CAD commands are opt-in (#1533).
  enableCadChords: false,

  // Panels
  // Indeling van de werkruimte (#932, core/werkruimte.js): blijft over een
  // herstart bewaard. leftPanelWidth null = de breedte uit het stijlblad.
  leftPanelCollapsed: false,
  leftPanelTab: 'thumbnails',
  leftPanelWidth: null,
  propertiesPanelCollapsed: false,
  // Versleepte breedte van het eigenschappenpaneel en het symbolenpalet;
  // null = de breedte uit het stijlblad (ui/panels/paneel-breedte.js).
  propertiesPanelWidth: null,
  symbolPaletteWidth: null,
  // Werkruimten met een naam: [{ naam, layout }], en de laatst gekozen.
  workspaces: [],
  activeWorkspace: '',
  propertiesPanelVisible: true,
  toolPaletteVisible: true,
  toolPaletteMode: 'docked-left',
  toolPaletteFloatX: 200,
  toolPaletteFloatY: 150,

  paletteLeftOrder: [],
  paletteRightOrder: [],

  // Eigen inrichting: lintgroepen, tekenpalet en tabbladen van het linkerpaneel
  // (core/interface-layout.js).
  interfaceLayout: { ribbon: {}, palette: null, panels: { order: [], visible: {} } },

  // Symbol palette
  symbolPaletteVisible: true,
  symbolPaletteMode: 'docked-right',
  symbolPaletteFloatX: 300,
  symbolPaletteFloatY: 150,
  customSymbolGroups: [],
  // Niet-opgeslagen werk dat al eens is aangeboden en uitgesteld (herstel/beleid.js).
  recoveryPostponed: [],
  // Eigen reviewstatussen van markeringen (#1076, review/status-sets.js).
  markupStatuses: [],
  // Statussets met een naam, waarvan één actief (#1076); de platte lijst
  // hierboven is de oude vorm en telt als één set.
  markupStatusSets: [],
  activeMarkupStatusSet: '',
  // Statusbadge op de markering op de pagina (#1076, review/status-badge.js).
  showStatusBadges: false,
  disabledSymbolGroups: [],
  parametricSymbolDefaults: {},

  // NL IFC-tekenlaag: tekeningtypen worden lazy geseed door
  // annotations/drafting-rules.js (migratieketen in js/drafting/tekeningtype.js).
  tekeningtypen: null,
  // User-edited symbol type geometry overrides, keyed by a hash of the
  // original symbol SVG. Each entry: { svg, name }. Applied whenever a stamp
  // of that type is placed or re-rendered.
  symbolTypeOverrides: {},

  // Schedule
  scheduleTemplates: [],

  // Feedback
  feedbackEmail: '',
  feedbackFullName: '',

  // Language
  language: 'auto',

  // What's New dialog — last release version the user has acknowledged
  lastSeenReleaseVersion: '',

  // Print dialog — settings of the last print action (null = dialog defaults)
  printSettings: null,

  // CAD export/import (#400) — last used settings (null = dialog defaults)
  cadExportSettings: null,
  cadImportSettings: null,
  cadImportPresets: null,

  // PDF/X export (#422) — last chosen output profile and rendering intent
  // (null = sRGB without conversion, relative colorimetric)
  pdfxSettings: null
};
