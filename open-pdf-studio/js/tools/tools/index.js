/**
 * Tool registration — imports all tools and registers them in the tool-registry
 */
import { registerTool } from '../tool-registry.js';
import { handTool } from './hand-tool.js';
import { stylePainterTool } from './style-painter-tool.js';
import { selectTool } from './select-tool.js';
import { drawTool } from './draw-tool.js';
import { eraserTool } from './eraser-tool.js';
import { shapeTool } from './shape-tool.js';
import { lineTool } from './line-tool.js';
import { polylineTool, cloudPolylineTool } from './polyline-tool.js';
import { polygonTool } from './polygon-tool.js';
import { arcTool } from './arc-tool.js';
import { splineTool } from './spline-tool.js';
import { splineArrowTool } from './spline-arrow-tool.js';
import { measureDistanceTool, measureAreaTool, measurePerimeterTool, addHoleTool } from './measurement-tool.js';
import { filledAreaTool } from './filled-area-tool.js';
import { systeemrasterTool, systeemplafondTool } from './systeemraster-tool.js';
import { measureAngleTool } from './angle-tool.js';
import { commentTool, fileAttachmentTool, textTool, stampTool, signatureTool, editTextTool } from './text-tool.js';
import { calibrationPickTool } from './calibration-pick-tool.js';
import { scaleMeasureTool } from './scale-measure-tool.js';
import { labelGebiedTool, LABEL_GEBIED_TOOL } from './label-gebied-tool.js';
import { pluginClickTool } from './plugin-tool.js';
import { viewportTool } from './viewport-tool.js';
import { scaleRegionTool } from './scale-region-tool.js';
import { vectorSnippetTool, pasteVectorSnippetTool } from './vector-snippet-tool.js';
import { scaleBarTool } from './scalebar-tool.js';
import { trimTool } from './trim-tool.js';
import { extendTool } from './extend-tool.js';
import { arrayTool } from './array-tool.js';
import { removeImageTool } from './remove-image-tool.js';
import { scanTextTool } from './scan-text-tool.js';
import { proofreadTool, PROOFREAD_TOOL } from '../proofreading-mode.js';
import { splitTool, breakTool } from './split-tool.js';
import { lengthenTool } from './lengthen-tool.js';
import { offsetTool } from './offset-tool.js';
import { stretchTool } from './stretch-tool.js';
import { enlargeTool } from './enlarge-tool.js';
import { dimChainAddTool, dimChainRemoveTool } from './dimension-chain-tool.js';
import { radiusTool, diameterTool } from './dimension-radius-tool.js';
import { filletTool, chamferTool } from './corner-tools.js';
import { spotCoordTool } from './spot-coord-tool.js';
import { coordOriginTool } from './coord-origin-tool.js';
import { linkTool } from './link-tool.js';
import { roomTool } from './room-tool.js';
import { wallDoorTool, wallWindowTool } from './wall-opening-tool.js';

export function registerAllTools() {
  // Navigation / selection
  registerTool('hand', handTool);
  registerTool('select', selectTool);
  registerTool('stylePainter', stylePainterTool);


  // Freehand
  registerTool('draw', drawTool);
  // Ink eraser: drag to remove whole freehand strokes (issue #329)
  registerTool('eraser', eraserTool);

  // Shapes (all use the same drag-to-create pattern)
  registerTool('box', shapeTool);
  registerTool('mask', shapeTool);
  registerTool('circle', shapeTool);
  registerTool('ellipse', shapeTool);
  registerTool('highlight', shapeTool);
  registerTool('cloud', shapeTool);
  registerTool('redaction', shapeTool);
  registerTool('textbox', shapeTool);
  registerTool('callout', shapeTool);
  registerTool('parametricSymbol', shapeTool);
  registerTool('count', shapeTool);
  // Stavenreeks (wapeningsstaven-reeks): sleep begin→eind bepaalt de
  // reekslijn; een klik zonder sleep plaatst een standaardlengte.
  registerTool('stavenreeks', shapeTool);
  // L-shaped outline — drag-to-create like the other shapes (buildAnnotationProps
  // emits a closed polyline for the 'lshape' tool).
  registerTool('lshape', shapeTool);

  // Lines
  registerTool('line', lineTool);
  registerTool('arrow', lineTool);
  // Walls share the click-click line flow (incl. type-length + ortho); the
  // band rendering/joins live in annotations/rendering/walls.js.
  registerTool('wall', lineTool);
  // Betonbalk: één balk = één lijnstuk — zelfde klik-klik-flow als de wand
  // (type-length, Shift-hoeksnap, doortekenen); band + verstek-/T-joins in
  // annotations/betonbalk.js.
  registerTool('betonbalk', lineTool);
  // Door / window hosted by a wall (#1229): hover a wall and click.
  registerTool('room', roomTool);
  registerTool('wallDoor', wallDoorTool);
  registerTool('wallWindow', wallWindowTool);
  registerTool('arc', arcTool);
  registerTool('spline', splineTool);
  registerTool('splineArrow', splineArrowTool);

  // Multi-click tools
  registerTool('polyline', polylineTool);
  // Veelhoek: hoek voor hoek, zoals de polylijn maar gesloten (#622); een
  // sleep vóór het eerste hoekpunt tekent de regelmatige zeshoek.
  registerTool('polygon', polygonTool);
  registerTool('cloudPolyline', cloudPolylineTool);

  // Measurements
  registerTool('measureDistance', measureDistanceTool);
  registerTool('measureArea', measureAreaTool);
  registerTool('measurePerimeter', measurePerimeterTool);
  registerTool('measureAngle', measureAngleTool);
  registerTool('addHole', addHoleTool);
  // Maatketting verlengen / een hulplijn eruit halen (#477).
  registerTool('dimChainAdd', dimChainAddTool);
  registerTool('dimChainRemove', dimChainRemoveTool);

  // Filled area (contour with arcs and optional holes; solid or hatched fill)
  registerTool('filledArea', filledAreaTool);

  // Systeemraster: klik-voor-klik contour, automatisch gevuld met een
  // platenraster (systeemplafond / stelconplaten); geometrie in
  // annotations/systeemraster.js.
  registerTool('systeemraster', systeemrasterTool);
  // Systeemplafond: zelfde contour-flow, celmaat 600×600 en het
  // system-datamodel (panelen + randprofiel) — zie systeemraster-tool.js.
  registerTool('systeemplafond', systeemplafondTool);

  // Calibration
  registerTool('calibrationPick', calibrationPickTool);

  // Temporary 2-click distance pick for scale regions ("Meet op tekening")
  registerTool('scaleMeasure', scaleMeasureTool);

  // Vak slepen voor de naambouwer van de paginalabels (#580)
  registerTool(LABEL_GEBIED_TOOL, labelGebiedTool);

  // Scale bar
  registerTool('scaleBar', scaleBarTool);

  // Single-click placement
  registerTool('comment', commentTool);
  registerTool('fileAttachment', fileAttachmentTool);
  registerTool('text', textTool);
  registerTool('stamp', stampTool);
  registerTool('signature', signatureTool);
  registerTool('editText', editTextTool);
  // Hyperlink (#953): vak slepen, daarna het doel kiezen.
  registerTool('link', linkTool);

  // Viewports
  registerTool('viewport', viewportTool);

  // Scale regions (per-region calibration)
  registerTool('scaleRegion', scaleRegionTool);
  registerTool('vectorSnippet', vectorSnippetTool);
  registerTool('pasteVectorSnippet', pasteVectorSnippetTool);

  // Plugin fallback
  registerTool('_plugin_click', pluginClickTool);

  // Remove an image that is embedded in the PDF page content (issue #184)
  registerTool('removeImage', removeImageTool);
  registerTool('scanText', scanTextTool);
  // Proofreading mode (#508): keyboard-driven text corrections (F2).
  registerTool(PROOFREAD_TOOL, proofreadTool);

  // CAD tools
  registerTool('trim', trimTool);
  registerTool('extend', extendTool);
  registerTool('array', arrayTool);
  registerTool('split', splitTool);
  registerTool('break', breakTool);
  registerTool('lengthen', lengthenTool);
  // CAD-stijl: parallel kopieën, hoekpunten uitrekken, uniform schalen
  registerTool('offset', offsetTool);
  registerTool('stretch', stretchTool);
  registerTool('enlarge', enlargeTool);

  // Radius / diameter dimensioning (measureDistance with a prefixed label)
  registerTool('radius', radiusTool);
  registerTool('diameter', diameterTool);

  // Hoekbewerkingen (CAD-stijl fillet / chamfer) en spot-coördinaat
  registerTool('fillet', filletTool);
  registerTool('chamfer', chamferTool);
  registerTool('spotCoord', spotCoordTool);
  registerTool('coordOrigin', coordOriginTool);
}
