// Stijlvoorkeuren per annotatiesoort: welk voorvoegsel en welke sleutels in
// state.preferences bij een soort horen. Gebruikt door "Als standaardstijl
// instellen" / "Standaardstijl toepassen" (core/preferences.js), het
// eigenschappenpaneel bij een actief gereedschap en de opmaak van het actieve
// tekengereedschap (tools/gereedschap-opmaak.js, #668).
//
// Pure module zonder app-imports, zodat ook een module zonder de rest van de
// app (en zonder de import-kringloop via bridge.ts) de tabel kan lezen.

// Teken- en alineastijl van de tekstgereedschappen (#1150): vet, cursief,
// onderstrepen, doorhalen, uitlijning (horizontaal en verticaal) en
// regelafstand horen net als lettertype en grootte bij de standaardstijl.
const TEKSTSTIJL = Object.freeze({
  fontBold: 'FontBold', fontItalic: 'FontItalic', fontUnderline: 'FontUnderline',
  fontStrikethrough: 'FontStrikethrough', textAlign: 'TextAlign', textVAlign: 'TextVAlign',
  lineSpacing: 'LineSpacing',
});

export function getStyleMapping(type) {
  const hasHatch = ['box', 'circle', 'polygon', 'cloud'].includes(type);
  switch (type) {
    case 'draw':
      return { prefix: 'draw', stroke: 'StrokeColor', width: 'LineWidth', opacity: 'Opacity', blendMode: 'BlendMode', ink: true };
    case 'highlight':
      return { prefix: 'highlight', color: 'Color', opacity: 'Opacity', blendMode: 'BlendMode' };
    case 'line':
      return { prefix: 'line', stroke: 'StrokeColor', width: 'LineWidth', borderStyle: 'BorderStyle', opacity: 'Opacity', blendMode: 'BlendMode' };
    case 'arrow':
      return { prefix: 'arrow', stroke: 'StrokeColor', fill: 'FillColor', fillNone: 'FillNone', width: 'LineWidth', borderStyle: 'BorderStyle', opacity: 'Opacity', blendMode: 'BlendMode', startHead: 'StartHead', endHead: 'EndHead', headSize: 'HeadSize' };
    // fillOpacity: de eigen dekking van de vulling (#685); zonder voorkeur
    // volgt de vulling de dekking.
    case 'box':
      return { prefix: 'rect', stroke: 'StrokeColor', fill: 'FillColor', fillNone: 'FillNone', width: 'BorderWidth', borderStyle: 'BorderStyle', opacity: 'Opacity', blendMode: 'BlendMode', fillOpacity: 'FillOpacity', hatch: hasHatch };
    case 'circle':
      return { prefix: 'circle', stroke: 'StrokeColor', fill: 'FillColor', fillNone: 'FillNone', width: 'BorderWidth', borderStyle: 'BorderStyle', opacity: 'Opacity', blendMode: 'BlendMode', fillOpacity: 'FillOpacity', hatch: hasHatch };
    // fontFamily: het gekozen lettertype gaat mee in de standaardstijl (#765).
    case 'textbox':
      return { prefix: 'textbox', stroke: 'StrokeColor', fill: 'FillColor', fillNone: 'FillNone', width: 'BorderWidth', borderStyle: 'BorderStyle', opacity: 'Opacity', blendMode: 'BlendMode', fontSize: 'FontSize', fontFamily: 'FontFamily', textColor: 'TextColor', startHead: 'StartHead', endHead: 'EndHead', headSize: 'HeadSize', ...TEKSTSTIJL };
    case 'callout':
      return { prefix: 'callout', stroke: 'StrokeColor', fill: 'FillColor', fillNone: 'FillNone', width: 'BorderWidth', borderStyle: 'BorderStyle', opacity: 'Opacity', blendMode: 'BlendMode', fontSize: 'FontSize', fontFamily: 'FontFamily', textColor: 'TextColor', startHead: 'StartHead', endHead: 'EndHead', headSize: 'HeadSize', ...TEKSTSTIJL };
    case 'polygon':
      return { prefix: 'polygon', stroke: 'StrokeColor', fill: 'FillColor', fillNone: 'FillNone', width: 'LineWidth', borderStyle: 'BorderStyle', opacity: 'Opacity', blendMode: 'BlendMode', fillOpacity: 'FillOpacity', hatch: hasHatch };
    case 'cloud':
      return { prefix: 'cloud', stroke: 'StrokeColor', fill: 'FillColor', fillNone: 'FillNone', width: 'LineWidth', borderStyle: 'BorderStyle', opacity: 'Opacity', blendMode: 'BlendMode', fillOpacity: 'FillOpacity', hatch: hasHatch };
    case 'comment':
      // opacity en size (de zijde van het pictogram): de notitie kreeg bij het volgende
      // exemplaar anders de gewone dekking en maat (#1469).
      return { prefix: 'comment', color: 'Color', icon: 'Icon', opacity: 'Opacity', size: 'Size' };
    case 'polyline':
      return { prefix: 'polyline', stroke: 'StrokeColor', width: 'LineWidth', borderStyle: 'BorderStyle', opacity: 'Opacity', blendMode: 'BlendMode' };
    case 'filledArea':
      // Keys match what filled-area-tool.js reads at draw time
      // (filledAreaStrokeColor, filledAreaHatchPattern, …).
      return { prefix: 'filledArea', stroke: 'StrokeColor', fill: 'FillColor', fillNone: 'FillNone', width: 'LineWidth', borderStyle: 'BorderStyle', opacity: 'Opacity', blendMode: 'BlendMode', fillOpacity: 'FillOpacity', hatch: true };
    case 'redaction':
      return { prefix: 'redaction', overlayColor: 'OverlayColor' };
    case 'measureDistance':
      return { prefix: 'measureDist', stroke: 'StrokeColor', width: 'LineWidth', borderStyle: 'BorderStyle', opacity: 'Opacity', blendMode: 'BlendMode', startHead: 'StartHead', endHead: 'EndHead', headSize: 'HeadSize', fontSize: 'FontSize', dimension: true, showLabel: 'ShowLabel' };
    // noDimScale: schaal en eenheid van een meetvlak zijn geen stijl. Een
    // nieuw vlak rekent met de schaal van het document; een eigen schaal
    // hoort bij dat ene vlak en mag niet via de standaardstijl naar een
    // ander vlak (#536).
    case 'measureArea':
      return { prefix: 'measureArea', stroke: 'StrokeColor', fill: 'FillColor', fillNone: 'FillNone', width: 'LineWidth', borderStyle: 'BorderStyle', opacity: 'Opacity', blendMode: 'BlendMode', fillOpacity: 'FillOpacity', dimension: true, showLabel: 'ShowLabel', noDimScale: true, showPerimeter: 'ShowPerimeter', edgeLengths: 'ShowEdgeLengths', edgeFontSize: 'EdgeFontSize', areaUnit: 'DisplayUnit' };
    case 'measurePerimeter':
      return { prefix: 'measurePerim', stroke: 'StrokeColor', width: 'LineWidth', borderStyle: 'BorderStyle', opacity: 'Opacity', blendMode: 'BlendMode', startHead: 'StartHead', endHead: 'EndHead', headSize: 'HeadSize', dimension: true, showLabel: 'ShowLabel' };
    default:
      return null;
  }
}
