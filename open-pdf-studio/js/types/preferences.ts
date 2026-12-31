export interface Preferences {
  // Theme
  theme: string;
  uiScale: number;

  // Pagina-indeling waarmee een document opent (#1289): 'single' (één
  // pagina, de standaard), 'continuous' (doorlopend), 'facing' (twee
  // pagina's naast elkaar, per spread) of 'book' (twee pagina's naast
  // elkaar, doorlopend). Zie js/core/standaard-weergave.js.
  defaultViewMode: 'single' | 'continuous' | 'facing' | 'book';
  // Eenmalige overgang naar enkele pagina als standaard is gedaan.
  viewModeDefaultSingle: boolean;
  // Zoom waarmee een document opent: paginavullend, breedtevullend of een vast getal.
  initialZoom: 'page' | 'width' | number;
  // Voorkeurs-OCR-engine (`<extensie-id>:<id>`), null = ingebouwd (#970).
  ocrEngine?: string | null;
  ocrLanguage: string;
  // Extensiecatalogus (#969): eigen catalogus-links naast de standaard, en
  // per extensie-id waar hij vandaan komt (js/plugins/extension-catalog.js).
  extensionCatalogs?: string[];
  extensionSources?: Record<string, { soort: 'catalog' | 'custom'; link: string; catalogus: string; version?: string }>;

  // General
  authorName: string;

  // Snapping
  angleSnapDegrees: number;
  enableAngleSnap: boolean;

  // Grid snapping
  gridSize: number;
  enableGridSnap: boolean;
  showGrid: boolean;

  // Polar tracking
  polarTrackingEnabled: boolean;
  polarIncrement: number;
  polarTolerance: number;

  // Object snapping
  enableObjectSnap: boolean;
  snapToEndpoints: boolean;
  snapToMidpoints: boolean;
  snapToCenters: boolean;
  snapToVertices: boolean;
  snapToStartPoints: boolean;
  snapToEdges: boolean;
  snapToIntersections: boolean;
  snapToPerpendicular: boolean;
  snapToQuadrant: boolean;
  snapToTangent: boolean;
  snapToNearest: boolean;
  showSnapTypeLabel: boolean;
  objectSnapRadius: number;
  snapToPdfContent: boolean;
  enableImageAlignSnap: boolean;
  moveInferenceTracking: boolean;
  moveInferenceExtension: boolean;
  moveInferenceParallel: boolean;
  keepToolActive: boolean;
  lineContinue: boolean;
  wallLocationLine: 'center' | 'left' | 'right';
  wallTypes: Record<string, { bg?: string; fg?: string; thicknesses?: number[] }>;
  constructionDefaults: Record<string, Record<string, unknown>>;
  ribbonCollapsed: boolean;
  ribbonSingleRow: boolean;

  // Appearance
  defaultAnnotationColor: string;
  defaultLineWidth: number;
  defaultFontSize: number;
  highlightOpacity: number;
  // Eenmalige overgang: de dekking van de markering werkt nu echt (standaard 30).
  highlightOpacityLive?: boolean;
  highlightBlendMode: string;

  // TextBox defaults
  textboxFillColor: string;
  textboxFillNone: boolean;
  textboxStrokeColor: string;
  textboxBorderWidth: number;
  textboxBorderStyle: string;
  textboxOpacity: number;
  textboxBlendMode: string;
  textboxFontSize: number;
  textboxAutoFit: boolean;
  textboxFontFamily?: string;
  textboxTextColor?: string;
  textboxFontBold?: boolean;
  textboxFontItalic?: boolean;
  textboxFontUnderline?: boolean;
  textboxFontStrikethrough?: boolean;
  textboxTextAlign?: string;
  textboxTextVAlign?: string;
  textboxLineSpacing?: number;

  // Callout defaults
  calloutFillColor: string;
  calloutFillNone: boolean;
  calloutStrokeColor: string;
  calloutBorderWidth: number;
  calloutBorderStyle: string;
  calloutOpacity: number;
  calloutBlendMode: string;
  calloutFontSize: number;
  calloutFontFamily?: string;
  calloutTextColor?: string;
  calloutFontBold?: boolean;
  calloutFontItalic?: boolean;
  calloutFontUnderline?: boolean;
  calloutFontStrikethrough?: boolean;
  calloutTextAlign?: string;
  calloutTextVAlign?: string;
  calloutLineSpacing?: number;

  // Rectangle defaults
  rectFillColor: string;
  rectFillNone: boolean;
  rectStrokeColor: string;
  rectBorderWidth: number;
  rectBorderStyle: string;
  rectOpacity: number;
  rectBlendMode: string;

  // Circle/Ellipse defaults
  circleFillColor: string;
  circleFillNone: boolean;
  circleStrokeColor: string;
  circleBorderWidth: number;
  circleBorderStyle: string;
  circleOpacity: number;
  circleBlendMode: string;

  // Arrow defaults
  arrowFillColor: string;
  arrowFillNone: boolean;
  arrowStrokeColor: string;
  arrowLineWidth: number;
  arrowBorderStyle: string;
  arrowStartHead: string;
  arrowEndHead: string;
  arrowHeadSize: number;
  arrowOpacity: number;
  arrowBlendMode: string;

  // Draw/Freehand defaults
  drawStrokeColor: string;
  drawLineWidth: number;
  drawOpacity: number;
  drawBlendMode: string;
  drawPressure: boolean;
  drawPressureMinWidth: number;
  drawSmoothing: number;
  drawPenOnly: boolean;
  // Which pen the phone's markup mode has in hand, and the style of the other one (#1501)
  mobilePen: 'pen' | 'marker';
  mobilePenStyles: Record<string, Record<string, unknown>>;

  // Line defaults
  lineStrokeColor: string;
  lineLineWidth: number;
  lineBorderStyle: string;
  lineOpacity: number;
  lineBlendMode: string;

  // Highlight defaults
  highlightColor: string;

  // Polygon defaults
  polygonFillColor: string;
  polygonFillNone: boolean;
  polygonStrokeColor: string;
  polygonLineWidth: number;
  polygonBorderStyle: string;
  polygonOpacity: number;
  polygonBlendMode: string;

  // Cloud defaults
  cloudFillColor: string;
  cloudFillNone: boolean;
  cloudStrokeColor: string;
  cloudLineWidth: number;
  cloudArcSize: number;
  cloudBorderStyle: string;
  cloudOpacity: number;
  cloudBlendMode: string;

  // Cloud Polyline defaults
  cloudPolylineStrokeColor: string;
  cloudPolylineLineWidth: number;
  cloudPolylineOpacity: number;
  cloudPolylineBlendMode: string;
  cloudAttachNote: boolean;

  // Comment/Note defaults
  commentColor: string;
  commentIcon: string;

  // Polyline defaults
  polylineStrokeColor: string;
  polylineLineWidth: number;
  polylineBorderStyle: string;
  polylineOpacity: number;
  polylineBlendMode: string;

  // Filled Area defaults
  filledAreaStrokeColor: string;
  filledAreaFillColor: string;
  filledAreaFillNone: boolean;
  filledAreaLineWidth: number;
  filledAreaBorderStyle: string;
  filledAreaOpacity: number;
  filledAreaBlendMode: string;
  filledAreaHatchPattern: string;
  filledAreaHatchColor: string;
  filledAreaHatchScale: number;
  filledAreaHatchAngle: number;

  // Symbol customisation
  symbolTypeOverrides: Record<string, { svg: string; name: string }>;

  // Redaction defaults
  redactionOverlayColor: string;

  // Measurement global
  measureRounding: string;
  measureCtrlSnap: number;
  measureDecimalNotation: 'auto' | 'comma' | 'point';
  measureDigitGrouping: boolean;
  scaleCheckOkPercent: number;
  scaleCheckWarnPercent: number;
  imperialLengthFormat: 'decimal' | 'feetInch';
  imperialFractionPrecision: number;
  scaleUnitSystem: 'metric' | 'imperial' | 'both';

  // Measure Distance defaults
  measureDistShowLabel: boolean;
  measureDistStrokeColor: string;
  measureDistLineWidth: number;
  measureDistBorderStyle: string;
  measureDistOpacity: number;
  measureDistBlendMode: string;
  measureDistStartHead: string;
  measureDistEndHead: string;
  measureDistHeadSize: number;
  measureDistDimSystem: boolean;
  measureDistDimScale: number;
  measureDistDimUnit: string;
  measureDistDimPrecision: number;

  // Measure Area defaults
  measureAreaShowLabel: boolean;
  measureAreaStrokeColor: string;
  measureAreaFillColor: string;
  measureAreaFillNone: boolean;
  measureAreaLineWidth: number;
  measureAreaBorderStyle: string;
  measureAreaOpacity: number;
  measureAreaBlendMode: string;
  measureAreaDimSystem: boolean;
  measureAreaDimScale: number;
  measureAreaDimUnit: string;
  measureAreaDimPrecision: number;
  measureAreaShowEdgeLengths: boolean;
  measureAreaEdgeFontSize: number;
  measureAreaShowPerimeter: boolean;
  measureAreaRectangle: boolean;
  boxSizePlace: { hoek: 'tr' | 'br' | 'bl' | 'tl'; dx: number; dy: number };
  boxSizeUnit: string;
  boxSizeDecimals: number | null;
  measureAreaDisplayUnit: string;

  // Measure Perimeter defaults
  measurePerimShowLabel: boolean;
  measurePerimStrokeColor: string;
  measurePerimLineWidth: number;
  measurePerimBorderStyle: string;
  measurePerimOpacity: number;
  measurePerimBlendMode: string;
  measurePerimStartHead: string;
  measurePerimEndHead: string;
  measurePerimHeadSize: number;
  measurePerimDimSystem: boolean;
  measurePerimDimScale: number;
  measurePerimDimUnit: string;
  measurePerimDimPrecision: number;

  // Behavior
  autoSelectAfterCreate: boolean;
  clickAddsToSelection: boolean;
  snippetWithAnnotations: boolean;
  dynamicMarkupScaling: boolean;
  matchSheetSize: boolean;
  matchSheetSizePercent: number;
  confirmBeforeDelete: boolean;
  cornerHandlesKeepRatio: boolean;
  showReadOnlyNotice: boolean;
  wheelZoomWithoutCtrl: boolean;
  wheelAutoZoom: boolean;
  reverseWheelZoom: boolean;
  wheelZoomStep: number;
  middleDoubleClickFit: boolean;
  /** Slepen met de rechtermuisknop: alleen het snelmenu, of het blad verschuiven (#1241). */
  rightButtonDrag: 'menu' | 'pan';
  handClickZoom: boolean;
  ribbonWheelSwitchesTabs: boolean;
  ribbonSwitchOnSelection: boolean;
  smoothScrolling: boolean;

  // Stempelkiezer: ingebouwde stempels verbergen als er eigen stempels zijn (#998)
  hideBuiltInStamps: boolean;

  // Startup
  startupTool: 'select' | 'hand';
  restoreLastSession: boolean;
  checkUpdatesOnStartup: boolean;
  openPrintsDirectly: boolean;
  // Een document heropent met de pagina, zoom en weergave van het sluiten (#1245)
  reopenAtLastView: boolean;
  dontAskDefaultPdf: boolean;

  // Zoeken: doorzoek de PDF-tekst en/of de tekst in annotaties
  searchInText: boolean;
  searchInAnnotations: boolean;

  // Screenshot annotate: intercept the system PrtScn key as a global hotkey
  interceptPrintScreen: boolean;

  // Home → Screenshot: the last choices in the capture dialog
  // (validated in tools/screenshot-keuze.js).
  screenshotResolution: 'screen' | 'custom' | number;
  screenshotCustomDpi: number;
  screenshotFormat: 'png' | 'jpeg';
  screenshotJpegQuality: number;
  screenshotDefaultAction: 'copy' | 'paste' | 'save';

  // AI-koppeling: lokale MCP-server voor AI-assistenten (Claude Desktop e.d.)
  mcpEnabled: boolean;
  mcpPort: number;

  // Display
  showHandles: boolean;
  handleSize: number;

  // View
  thinLines: boolean;
  readAloudVoice: string;
  readAloudRate: number;
  readAloudAllowOnline: boolean;
  showScrollbars: boolean;
  showRulers: boolean;
  showCrosshairs: boolean;
  // '' = default, or '#rrggbb' (#859).
  pageBackgroundColor: string;
  /** Favorite colors (#1433), shown under the palette of every color dropdown. */
  favoriteColors: Array<{ color: string; name?: string }>;
  progressiveRender: boolean;
  /** Incrementeel opslaan van annotatie- en formulierwijzigingen (#679), standaard uit. */
  incrementalSave: boolean;
  screenCalibration: Record<string, number>;
  zoomDpi: number;
  pageSharpen: number;
  paperSizeUnit: string;
  unitsDefaultMetric: boolean;
  // Keyboard shortcuts changed by the user (#714): command id -> combinations.
  keyboardShortcuts: Record<string, string[]>;
  /** Opt-in built-in two-letter CAD commands; registry sequences stay active. */
  enableCadChords: boolean;

  // Panels
  leftPanelCollapsed: boolean;
  leftPanelTab: string;
  leftPanelWidth: number | null;
  propertiesPanelCollapsed: boolean;
  propertiesPanelWidth: number | null;
  symbolPaletteWidth: number | null;
  workspaces: Array<{ naam: string; layout: Record<string, unknown> }>;
  activeWorkspace: string;
  propertiesPanelVisible: boolean;
  toolPaletteVisible: boolean;
  toolPaletteMode: string;
  toolPaletteFloatX: number;
  toolPaletteFloatY: number;

  paletteLeftOrder: string[];
  paletteRightOrder: string[];

  // Eigen inrichting van lint, tekenpalet en linkerpaneel (core/interface-layout.js)
  interfaceLayout: {
    ribbon: Record<string, 'collapsed' | 'hidden'>;
    palette: string[] | null;
    panels: {
      order: string[];
      visible: Record<string, boolean>;
      right?: string[];
      rightTab?: string;
      rightCollapsed?: boolean;
    };
  };

  // Symbol palette
  symbolPaletteVisible: boolean;
  symbolPaletteMode: string;
  symbolPaletteFloatX: number;
  symbolPaletteFloatY: number;
  customSymbolGroups: Array<{ id: string; name: string; symbols: Array<{ id: string; name: string; svg: string }> }>;
  /** Sleutels van niet-opgeslagen werk dat al eens is aangeboden en uitgesteld. */
  recoveryPostponed: string[];
  /** Eigen reviewstatussen van markeringen (#1076). */
  markupStatuses: Array<{ name: string; color: string; closed?: boolean }>;
  /** Statussets met een naam (#1076, review/status-sets.js). */
  markupStatusSets: Array<{ name: string; statuses: Array<{ name: string; color: string; closed?: boolean }> }>;
  /** De naam van de actieve statusset; leeg = alleen de vaste statussen. */
  activeMarkupStatusSet: string;
  /** Toon de status als gekleurde badge op de markering (#1076). */
  showStatusBadges: boolean;
  disabledSymbolGroups: string[];
  parametricSymbolDefaults: Record<string, Record<string, string | number | boolean>>;

  // NL IFC-tekenlaag: tekeningtypen (geversioneerde regelsets, zie
  // js/drafting/tekeningtype.js). null = nog niet geseed (lazy default).
  tekeningtypen: {
    version: number;
    defaultId: string;
    regelsets: Array<{
      id: string;
      name: string;
      textHeightsMm: Record<string, number>;
      lineWidthsMm: Record<string, Record<string, number>>;
      hatchByCategory?: Record<string, unknown>;
    }>;
  } | null;

  // Schedule
  scheduleTemplates: Array<{ name: string; groupBy: string; filterType: string; filterPage: number; created: number }>;

  // Feedback
  feedbackEmail: string;
  feedbackFullName: string;

  // Language
  language: string;

  // What's New dialog — last release version the user has acknowledged
  lastSeenReleaseVersion: string;

  // Print dialog — settings of the last print action (null = dialog defaults)
  printSettings: PrintSettings | null;

  // CAD export/import (#400) — last used settings (null = dialog defaults);
  // validated on read by cad-export-instellingen.js / cad-import-instellingen.js
  cadExportSettings: Record<string, unknown> | null;
  cadImportSettings: Record<string, unknown> | null;
  cadImportPresets: Array<{ name: string; settings: Record<string, unknown> }> | null;
  pdfxSettings: { profilePath: string | null; profileName: string; intent: string } | null;
}

export interface PrintSettings {
  printer: string;
  collate: boolean;
  // No longer stored (#1360): the dialog starts at one copy and all pages.
  // An older preferences file may still carry them; they are ignored.
  copies?: number;
  range?: 'all' | 'current' | 'custom';
  customPages?: string;
  subset: 'all' | 'odd' | 'even';
  reverseOrder: boolean;
  scaling: 'fit' | 'actual' | 'shrink' | 'custom-scale';
  zoom: number;
  autoRotate: boolean;
  autoCenter: boolean;
  content: 'doc-and-markups' | 'doc-only';
  asImage: boolean;
  colorMode?: 'color' | 'grayscale' | 'bw';
}
