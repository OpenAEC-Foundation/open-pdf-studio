export type AnnotationType =
  | 'highlight' | 'textHighlight' | 'textStrikethrough' | 'textUnderline' | 'textSquiggly'
  | 'caret'
  | 'link'
  | 'draw' | 'line' | 'arrow' | 'box' | 'circle'
  | 'textbox' | 'callout' | 'comment' | 'fileAttachment' | 'stamp' | 'image' | 'signature'
  | 'polygon' | 'cloud' | 'cloudPolyline' | 'polyline' | 'text'
  | 'arc' | 'spline' | 'splineArrow' | 'redaction'
  | 'measureDistance' | 'measureArea' | 'measurePerimeter' | 'measureAngle'
  | 'filledArea' | 'count'
  | 'mask' | 'viewport' | 'scheduleTable' | 'scaleBar'
  | 'scaleRegion'
  | 'parametricSymbol'
  | 'stavenreeks'
  | 'betonbalk'
  | 'systeemraster';

export interface Point {
  x: number;
  y: number;
}

export interface AnnotationBase {
  /** Named spatial zone on an existing polygon/box; coordinates remain in page space. */
  spatialZone?: { version: 1; id: string; name: string; parentId: string };
  /** Absent means computed; an empty string is an explicit empty override. */
  locationOverride?: string;
  id: string;
  type: AnnotationType;
  page: number;
  author: string;
  subject: string;
  createdAt: string;
  modifiedAt: string;
  opacity: number;
  locked: boolean;
  printable: boolean;
  readOnly: boolean;
  marked: boolean;
  icon?: string;
  color?: string;
  lineWidth?: number;
  borderStyle?: string;
  replies?: AnnotationReply[];
  status?: string;
  rotation?: number;
  /** Annotatielaag (#468): id uit doc.annotationLayers; ontbreekt = standaardlaag. */
  layer?: string;
  // Gedeelde eigenschappen die opslaan overleven (#619, saver/annotatie-algemeen.js)
  nm?: string;                 // /NM: naam, per pagina uniek
  pdfSubject?: string;         // /Subj van een soort die zijn onderwerp in /Contents houdt
  altText?: string;            // /OPS_AltText
  ifcCategory?: string;        // /OPS_IfcCategory
  inReplyTo?: string;          // /IRT: id van de annotatie waar deze bij hoort
  replyType?: string;          // 'reply' (/RT /R) of 'group' (/RT /Group)
}

export interface RectAnnotation extends AnnotationBase {
  x: number;
  y: number;
  width: number;
  height: number;
  fillColor?: string;
  fillNone?: boolean;
  strokeColor?: string;
}

/** Hyperlink van de app (#953), zie annotations/link/link-model.js. */
export interface LinkAnnotation extends RectAnnotation {
  rects?: Array<{ x: number; y: number; width: number; height: number }>;
  linkTarget: null
    | { kind: 'uri'; uri: string }
    | { kind: 'page'; page: number; fit: 'xyz' | 'fit'; left?: number | null; top?: number | null; zoom?: number | null }
    | { kind: 'file'; file: string };
  linkBorder?: 'none' | 'solid' | 'underline';
  linkHighlight?: 'I' | 'N' | 'O' | 'P';
  /** pdf.js-id van de link in het geladen bestand (pdf/link-layer.js). */
  pdfLinkId?: string;
}

export interface LineAnnotation extends AnnotationBase {
  startX: number;
  startY: number;
  endX: number;
  endY: number;
  startHead?: string;
  endHead?: string;
  headSize?: number;
}

export interface DrawAnnotation extends AnnotationBase {
  path: Point[];
  /** Offsets in path of the second and subsequent strokes of compound ink. */
  strokeStarts?: number[];
  /** Pen pressure 0..1 per point of the first stroke (pen strokes only, #385). */
  pressures?: number[];
  /** Width at pressure 0, in percent of lineWidth (5..100). */
  inkMinWidth?: number;
  /** Stroke smoothing 0..100; 0 draws the raw polyline. */
  inkSmoothing?: number;
  /** false: ignore pressures and draw a constant width. */
  inkPressure?: boolean;
}

export interface PolylineAnnotation extends AnnotationBase {
  points: Point[];
}

export interface TextAnnotation extends AnnotationBase {
  x: number;
  y: number;
  text?: string;
  fontSize?: number;
  fontFamily?: string;
  fontWeight?: string;
  fontStyle?: string;
  textAlign?: string;
}

export interface Leader {
  anchorNode?: string;
  id: string;
  tipX: number;
  tipY: number;
  kneeX: number;
  kneeY: number;
  /** 'circle': the round end of a file from before a box had line endings of its own. */
  endStyle?: 'arrow' | 'circle';
}

export interface TextboxAnnotation extends RectAnnotation {
  /** Inline opmaak per regel: delen van de tekst vet/cursief (zie textbox-layout.js). */
  textRuns?: Array<Array<{ text: string; bold?: boolean; italic?: boolean; color?: string; underline?: boolean; strikethrough?: boolean; script?: 'sub' | 'super' }>>;
  text?: string;
  fontSize?: number;
  fontFamily?: string;
  leaders?: Leader[];
  /** Line endings of the leaders (#1349): End on the tip, Start where the line leaves the box. */
  startHead?: string;
  endHead?: string;
  headSize?: number;
}

export interface CalloutAnnotation extends TextboxAnnotation {
  arrowX?: number;
  arrowY?: number;
  kneeX?: number;
  kneeY?: number;
}

export interface CommentAnnotation extends AnnotationBase {
  x: number;
  y: number;
  width?: number;
  height?: number;
  text?: string;
}

export interface ImageAnnotation extends AnnotationBase {
  x: number;
  y: number;
  width: number;
  height: number;
  imageData?: string;
}

export interface MeasureAnnotation extends AnnotationBase {
  measureValue?: number;
  measureUnit?: string;
}

export interface AnnotationReply {
  id: string;
  author: string;
  text: string;
  createdAt: string;
}

/** Union of all annotation shapes */
export type Annotation = AnnotationBase & {
  // Geometry — present depending on type
  x?: number;
  y?: number;
  width?: number;
  height?: number;
  startX?: number;
  startY?: number;
  endX?: number;
  endY?: number;
  path?: Point[];
  pressures?: number[];  // Freehand: pen pressure per path point (#385)
  inkMinWidth?: number;
  inkSmoothing?: number;
  inkPressure?: boolean;
  points?: Point[];
  controlPoints?: Point[];  // Spline control points
  holes?: Point[][];  // Cutout polygons for measureArea
  // Text
  text?: string;
  fontSize?: number;
  fontFamily?: string;
  fontWeight?: string;
  fontStyle?: string;
  textAlign?: string;
  // Appearance
  color?: string;
  fillColor?: string;
  fillNone?: boolean;
  strokeColor?: string;
  lineWidth?: number;
  borderStyle?: string;
  borderWidth?: number;
  // Hatch pattern
  hatchPattern?: string;
  /** Rechthoek: beide diagonalen tekenen (kruis). */
  cross?: boolean;
  hatchColor?: string;
  hatchScale?: number;
  hatchAngle?: number;
  // Arrow/line
  startHead?: string;
  endHead?: string;
  headSize?: number;
  // Callout
  cloudVertex?: number;
  arrowX?: number;
  arrowY?: number;
  kneeX?: number;
  kneeY?: number;
  // Textbox leaders (multi-leader generalisation)
  leaders?: Leader[];
  // Image/stamp
  imageData?: string;
  // Measurement
  measureValue?: number;
  measureUnit?: string;
  measureText?: string;
  measurePixels?: number;
  measureScale?: number;
  measurePrecision?: number;
  measureName?: string;
  /** Hide only the visible label; keep the quantity and measurement text. */
  measureShowLabel?: boolean;
  dimLabelMask?: string | null;
  // Meetvlak: de lengte van elke rechte zijde tonen (#536)
  measureShowEdgeLengths?: boolean;
  /** Tekstgrootte (pt) van de zijdematen; zonder waarde 11 (#1529). */
  measureEdgeFontSize?: number;
  /** Verschoven zijdematen: { zijde-index: { x, y } } ten opzichte van de standaardplaats (#1529). */
  measureEdgeLabelOffsets?: Record<number, { x: number; y: number }>;
  /**
   * Meetvlak: de eenheid waarin de oppervlakte getoond wordt ('ac', 'ha',
   * 'm²', 'ft²', #1129). Zonder dit veld het kwadraat van de lengte-eenheid;
   * measureValue en measureUnit blijven altijd in die basis-eenheid.
   */
  measureAreaUnit?: string;
  /** Depth in the measurement's unit (#311): length × depth, area × depth. */
  measureDepth?: number;
  // Label position override (absolute coords; defaults to centroid if unset)
  labelX?: number;
  labelY?: number;
  // Angle measurement
  point1?: Point;
  vertex?: Point;
  point2?: Point;
  arcRadius?: number;
  // Scale bar
  pixelsPerUnit?: number;
  divisions?: number;
  totalUnits?: number;

  // Arc
  centerX?: number;
  centerY?: number;
  radius?: number;
  startAngle?: number;
  endAngle?: number;

  // Viewport
  name?: string;
  scaleRatio?: string;

  // Stavenreeks (wapeningsstaven-reeks). Alle geometrie volgt uit
  // startX/startY/endX/endY — er is bewust GEEN rotation-veld.
  count?: number;              // aantal staven (= poten/punten)
  diameter?: number;           // staafdiameter in mm (6..40)
  barLengthMm?: number;        // staaflengte in mm (0 = onbekend)
  barMark?: string;            // staafnummer in de buigstaat ('' = automatisch)
  steelGrade?: string;         // staalkwaliteit ('' = B500B)
  legDir?: 'down-left' | 'down-right' | 'up-left' | 'up-right';
  legLength?: number;          // pootlengte in px (canvas)
  lineTail?: number;           // uitloop van de aanhaallijn voorbij de laatste poot (px)
  // fontSize (label-tekstgrootte) staat al bij de gedeelde tekst-props hierboven
  labelSide?: 'start' | 'end'; // uiteinde waar het label "N ⌀ D" staat
  ifcCategory?: string;        // IFC-categorie (mapping-laag → hoeveelheden)

  // Scale Region (per-region calibration)
  scaleString?: string;  // e.g. "1:100"
  units?: string;        // 'mm' | 'cm' | 'm' | 'in' | 'ft'
  label?: string;        // optional user label drawn in badge

  // Verzameling en proefleescorrecties (#508)
  groupId?: string | null;     // gedeeld door de leden van een verzameling of vervanging
  /** Leesrichting met de klok mee in de paginaruimte: 0/90/180/270 (ontbreekt = 0). */
  textDir?: number;
  intent?: string;             // /IT, bijv. 'StrikeOutTextEdit' of 'Replace'
  inReplyTo?: string;          // id van de ouder (bij een vervanging: het invoegteken)
  replyType?: string;          // 'group' voor de doorhaling van een vervanging
  symbol?: string;             // /Sy van een invoegteken: 'None' of 'P'
  markedText?: string;         // doorgehaalde tekst (niet in /Contents)
  nm?: string;                 // /NM uit het bestand
  pdfSubject?: string;         // /Subj uit het bestand, ongewijzigd
};

export interface AnnotationBounds {
  x: number;
  y: number;
  width: number;
  height: number;
}
