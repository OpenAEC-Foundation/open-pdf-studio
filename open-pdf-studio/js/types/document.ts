import type { Annotation } from './annotation.js';

/** Documentbeveiliging (#378), zie js/pdf/document-beveiliging.js. */
export interface DocumentBeveiliging {
  versleuteld: boolean;
  /** Naam van de Rust-sessie die versleutelt; null bij een oudere methode. */
  sessie: string | null;
  methode: string | null;
  revisie: number | null;
  p: number | null;
  rechten: Record<'print' | 'printHogeKwaliteit' | 'wijzigen' | 'kopieren' | 'annoteren' | 'formulieren' | 'samenstellen' | 'toegankelijkheid', boolean> | null;
  eigenaarToegang: boolean;
  openWachtwoord: boolean;
  magWijzigen: boolean;
  inAfwachting: boolean;
}

export interface MeasureScale {
  pixelsPerUnit: number;
  unit: string;
  method: string;
  overridePdfScale?: boolean;
  scaleRatio: number;
}

export interface TextEdit {
  page: number;
  spans: any[];
  original: any;
}

export interface OcrWord {
  text: string;
  left: number;
  top: number;
  width: number;
  height: number;
  confidence: number | null;
  review?: { status: 'accepted' | 'corrected'; originalText: string };
}

export interface Watermark {
  id: string;
  type: 'text' | 'image';
  [key: string]: any;
}

export interface Bookmark {
  id: string;
  title: string;
  page: number;
  children?: Bookmark[];
  expanded?: boolean;
}

/**
 * Benoemde lijnstijl-preset (WEERGAVE-sectie van het Eigenschappen-paneel).
 * Reist mee met het document via de catalog-entry /OPS_StylePresets.
 */
export interface StylePreset {
  id: string;
  name: string;
  props: Record<string, unknown>;
}

/**
 * Annotatielaag (#468). De volgorde van doc.annotationLayers is de volgorde
 * in het paneel; de standaardlaag (id 'default') heeft geen eigen naam.
 * Reist mee in de PDF als optional content group (js/pdf/saver/annotatie-lagen.js).
 */
export interface AnnotationLayer {
  id: string;
  name: string;
  color: string | null;
  visible: boolean;
  printable: boolean;
  locked: boolean;
}

export interface UndoCommand {
  type: string;
  [key: string]: any;
}

export interface ScrollPosition {
  x: number;
  y: number;
}

export interface DocumentState {
  centralReview?: { connected: boolean; busy: boolean; writable: boolean; error: string;
    pending: number; conflicts: { id: string; ready: boolean; remote: unknown }[] };
  id: string;
  filePath: string | null;
  fileName: string;
  pdfDoc: any; // pdfjs-dist PDFDocumentProxy
  currentPage: number;
  pendingInitialZoom?: 'page' | 'width' | number;
  scale: number;
  viewMode: 'single' | 'continuous';
  /** Boekweergave (issue #201): continuous met 2-pagina-spreads, pagina 1 rechts. */
  bookSpread?: boolean;
  annotations: Annotation[];
  textEdits: TextEdit[];
  watermarks: Watermark[];
  /** OCR word results keyed by 1-based page number, written into an invisible
   *  searchable text layer on save (see js/pdf/ocr.js, saver/ocr-text-layer.js). */
  ocrResults: Record<number, OcrWord[]>;
  /** Reviews stored in the file without the full word list (shown read-only). */
  ocrReviewArchive?: Record<number, OcrWord[]>;
  /** Pages whose own OCR layer an earlier save of this session wrote. */
  ocrLayerPages?: number[];
  /** Fingerprint of the OCR results the last save wrote (saver/ocr-text-layer.js). */
  ocrLayerSignature?: string;
  /** Per pagina de handtekening van de OCR-woorden die in het geladen document staan (ocr-laag.js). */
  ocrLaagInBestand?: Record<number, string>;
  bookmarks: Bookmark[];
  /** Paginalabels (bladnamen, #580), index 0 = pagina 1; null = gewone paginanummers. */
  pageLabels?: string[] | null;
  /** Labels bewerkt: de volgende save schrijft /PageLabels opnieuw. */
  pageLabelsDirty?: boolean;
  undoStack: UndoCommand[];
  redoStack: UndoCommand[];
  savedUndoStackLength: number;
  selectedAnnotation: Annotation | null;
  selectedAnnotations: Annotation[];
  modified: boolean;
  /** Recovery skipped a snapshot because the source PDF exceeded its size limit. */
  _recoverySizeLimit?: boolean;
  scrollPosition: ScrollPosition;
  /** Reader Mode: the reading position of this document is tracked (js/core/reader-mode-tracking.js). */
  readerModeActive: boolean;
  /** Reader Mode: stored position that still has to be shown; blocks saving until applied. */
  _readerRestore?: { page?: number; scale?: number; scrollTop?: number; scrollHeight?: number; viewMode?: string } | null;
  /** Last view (#1245, js/core/last-view.js): stored view that still has to be shown. */
  _lastViewRestore?: { page: number; mode?: string; zoom?: number; fit?: string; cx?: number; cy?: number } | null;
  /** Last view: this document had its one chance at a stored view. */
  _lastViewDone?: boolean;
  /** Last view: showing the stored view has begun / is under way. */
  _lastViewStarted?: boolean;
  _lastViewRestoring?: boolean;
  /** Last view: opened for a specific target, which wins over the stored view. */
  _lastViewExplicit?: boolean;
  /** Reader Mode: a jump to the stored position is under way. */
  _readerRestoring?: boolean;
  pageRotations: Record<number, number>;
  /** Weergave draaien (#200): 0/90/180/270, rechtsom, voor alle pagina's van
   *  dit tabblad. Alleen de weergave; het document verandert niet. */
  viewRotation?: number;
  /** Gesplitste weergave (#715): null/afwezig = één paneel. Alleen wat de
   *  interface toont; de standen per paneel houdt pdf/split-view/split-view.js. */
  splitView?: { richting: 'vertical' | 'horizontal'; actief: 0 | 1; verhouding: number; sync: boolean } | null;
  /** Hetzelfde document in meer tabbladen (#919, ui/chrome/weergave-tabs-model.js):
   *  de ids van de tabbladen in volgorde; afwezig = een tabblad. */
  weergaven?: string[];
  /** Het tabblad (weergave) dat de viewer van dit document nu toont. */
  actieveWeergave?: string;
  pageDims?: Record<number, { widthPt: number; heightPt: number; rotation?: number }>;
  pdfaCompliance: string | null;
  pdfADismissed: boolean;
  /** Keuze bij "Bewerken inschakelen" in een PDF/A-document (#379). */
  pdfaOpslaan?: 'herconverteer' | 'verwijder' | null;
  /** Met een openingswachtwoord geopend (js/pdf/wachtwoord-pdf.js): na een
   *  herstart vraagt de app het opnieuw. `filePath` is dan de ontsleutelde
   *  werkkopie, `originalFilePath` het bestand van de gebruiker. */
  passwordProtected?: boolean;
  originalFilePath?: string | null;
  /** Documentbeveiliging (#378): de beveiliging die opslaan schrijft
   *  (js/pdf/document-beveiliging.js); geen = niet versleuteld. */
  beveiliging?: DocumentBeveiliging | null;
  /** Namen van de beveiligingssessies in Rust, vrijgegeven bij sluiten. */
  _beveiligingSessies?: string[];
  /** De infobalk van een beveiligde PDF is voor dit tabblad weggeklikt. */
  _beveiligdBalkVerborgen?: boolean;
  measureScale: MeasureScale | null;
  /** Schaalcontroles per blad (#629, annotations/schaalcontrole.js); reist mee als
   *  /OPS_ScaleChecks op de pagina (pdf/schaal-in-pdf.js). */
  scaleChecks?: Record<number, Array<Record<string, unknown>>> | null;
  /** Nulpunt van de coördinaatlabels per blad (annotations/coord-nulpunt.js); reist mee als
   *  /OPS_CoordOrigin op de pagina (pdf/schaal-in-pdf.js). */
  coordOrigins?: Record<number, { x: number; y: number; yUp: boolean }> | null;
  /** Paginaschalen (#1065, pdf/pagina-schalen.js) per 1-gebaseerd paginanummer;
   *  reizen mee als /VP-viewport met /OPS_Bron /Page (pdf/schaal-in-pdf.js). */
  pageScales?: Record<number, { scaleRatio: string; unit: string; method: string; alternatives?: string[] }> | null;
  /** Meetschalen uit de PDF zelf (/VP + /Measure), per 1-gebaseerd paginanummer,
   *  in app-ruimte; alleen gelezen (js/pdf/pdf-viewports.js, #400). */
  pdfViewports?: Record<number, Array<{ x: number; y: number; width: number; height: number; pixelsPerUnit: number; unit: string; mmPerPoint: number; ratio: string; name: string }>>;
  /** /UserUnit per 1-gebaseerd paginanummer, alleen waar hij niet 1 is; een
   *  schaal 1:N rekent daarmee naar pagina-eenheden (pixelsPerUnitFor, #884). */
  pageUserUnits?: Record<number, number>;
  /** De /UserUnit per pagina is gelezen; zonder pageUserUnits is hij dan overal 1. */
  userUnitsGelezen?: boolean;
  /** Benoemde lijnstijl-presets — persist in de PDF (catalog /OPS_StylePresets). */
  stylePresets: StylePreset[];
  pdfContentView?: { enabled: boolean; grayscale: number; brightness: number; opacity: number };
  _contentViewCompletion?: Promise<void>;
  /** Annotatielagen (#468); leeg = alleen de standaardlaag (js/annotations/annotatie-lagen.js). */
  annotationLayers: AnnotationLayer[];
  /** De laag waar nieuwe markeringen op landen; null = de standaardlaag. */
  currentLayerId: string | null;
  // Internal loader state
  _loadedAnnotationPages: Set<number>;
  _annotationPagesReady: Set<number>;
  _sharedPdfLibDoc: any;
  _sharedPdfLibDocPromise: Promise<any> | null;
  _pagesNeedingColorUpdate: Set<number>;
  _annotationLoadId: number;
  _isLoading: boolean;
}
