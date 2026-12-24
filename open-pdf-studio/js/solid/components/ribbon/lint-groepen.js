// De ingebouwde lintgroepen (#1612) met een vast id, in de volgorde van het lint.
// Een groep wordt onder dit id ingeklapt of verborgen (core/interface-layout.js);
// verander een id dus niet. lint-groepen.test.mjs bewaakt dat elke groep in de
// tabbladen een id heeft en hier staat. Groepen van extensies komen uit het
// register en krijgen `<tabblad>/<groep>` als id.
//
// `namen`: de vertaalsleutels van de naam. Een groep zonder eigen opschrift in
// het lint (Opmaak) heet naar wat erin staat.

export const LINT_GROEPEN = Object.freeze([
  { tab: 'home', id: 'home.document', namen: ['ribbon:home.document'] },
  { tab: 'home', id: 'home.tools', namen: ['ribbon:home.tools'] },
  { tab: 'home', id: 'home.view', namen: ['ribbon:home.view'] },
  { tab: 'home', id: 'home.rotate', namen: ['ribbon:home.rotatePages'] },
  { tab: 'home', id: 'home.navigate', namen: ['ribbon:home.navigate'] },
  { tab: 'home', id: 'home.find', namen: ['ribbon:home.find'] },
  { tab: 'home', id: 'home.settings', namen: ['ribbon:help.settings'] },
  { tab: 'view', id: 'view.page-display', namen: ['ribbon:view.pageDisplay'] },
  { tab: 'view', id: 'view.split', namen: ['ribbon:view.splitGroup'] },
  { tab: 'view', id: 'view.display', namen: ['ribbon:view.display'] },
  { tab: 'view', id: 'view.panels', namen: ['ribbon:view.panels'] },
  { tab: 'view', id: 'view.accessibility', namen: ['ribbon:view.accessibilityGroup'] },
  { tab: 'view', id: 'view.appearance', namen: ['ribbon:view.appearance'] },
  { tab: 'view', id: 'view.compare', namen: ['ribbon:view.compareGroup'] },
  { tab: 'view', id: 'view.window', namen: ['ribbon:view.window'] },
  { tab: 'drawing', id: 'drawing.selection', namen: ['ribbon:drawing.selection'] },
  { tab: 'drawing', id: 'drawing.draw', namen: ['ribbon:drawing.draw'] },
  { tab: 'drawing', id: 'drawing.snap', namen: ['ribbon:drawing.snapGroup'] },
  { tab: 'drawing', id: 'drawing.line-options', namen: ['ribbon:comment.line'] },
  { tab: 'drawing', id: 'drawing.wall-options', namen: ['properties:quantities.type.wall'] },
  { tab: 'drawing', id: 'drawing.cloud-options', namen: ['ribbon:comment.cloud'] },
  { tab: 'drawing', id: 'drawing.count-options', namen: ['ribbon:drawing.countGroup'] },
  { tab: 'drawing', id: 'drawing.snippet', namen: ['ribbon:drawing.snippetGroup'] },
  { tab: 'drawing', id: 'drawing.scale', namen: ['ribbon:measure.scaleGroup'] },
  { tab: 'drawing', id: 'drawing.annotate', namen: ['ribbon:drawing.annotate'] },
  { tab: 'drawing', id: 'drawing.modify', namen: ['ribbon:drawing.modify'] },
  { tab: 'drawing', id: 'drawing.edit', namen: ['ribbon:drawing.edit'] },
  { tab: 'drawing', id: 'drawing.clipboard', namen: ['ribbon:drawing.clipboard'] },
  { tab: 'drawing', id: 'drawing.collection', namen: ['ribbon:drawing.collection'] },
  { tab: 'comment', id: 'comment.drawing', namen: ['ribbon:comment.drawing'] },
  { tab: 'comment', id: 'comment.text', namen: ['ribbon:comment.text'] },
  { tab: 'comment', id: 'comment.proofread', namen: ['ribbon:proofread.group'] },
  { tab: 'comment', id: 'comment.stamp', namen: ['ribbon:comment.stamp'] },
  { tab: 'comment', id: 'comment.redaction', namen: ['ribbon:comment.redaction'] },
  { tab: 'comment', id: 'comment.properties', namen: ['ribbon:comment.properties'] },
  { tab: 'comment', id: 'comment.edit', namen: ['ribbon:comment.edit'] },
  { tab: 'comment', id: 'comment.measure', namen: ['ribbon:measure.tools'] },
  { tab: 'comment', id: 'comment.quantities', namen: ['ribbon:measure.schedule'] },
  { tab: 'organize', id: 'organize.edit', namen: ['ribbon:home.edit'] },
  { tab: 'organize', id: 'organize.pages', namen: ['ribbon:organize.pages'] },
  { tab: 'organize', id: 'organize.scan', namen: ['ribbon:organize.scanGroup'] },
  { tab: 'organize', id: 'organize.combine', namen: ['ribbon:organize.combine'] },
  { tab: 'organize', id: 'organize.watermark', namen: ['ribbon:organize.watermark'] },
  { tab: 'organize', id: 'organize.protect', namen: ['ribbon:organize.protect'] },
  { tab: 'help', id: 'help.settings', namen: ['ribbon:help.settings'] },
  { tab: 'help', id: 'help.help', namen: ['ribbon:help.help'] },
  { tab: 'format', id: 'format.symbol-type', namen: ['ribbon:format.symbolTypeGroup'] },
  { tab: 'format', id: 'format.styles', namen: ['properties:stylePresets.label'] },
  { tab: 'format', id: 'format.colors', namen: ['ribbon:format.fillColor', 'ribbon:format.strokeColor'] },
  { tab: 'format', id: 'format.text', namen: ['properties:textFormat.title'] },
  { tab: 'format', id: 'format.line', namen: ['ribbon:format.lineWidth', 'ribbon:format.opacity'] },
  { tab: 'format', id: 'format.arrows', namen: ['ribbon:format.startArrow', 'ribbon:format.endArrow'] },
  { tab: 'format', id: 'format.style-tools', namen: ['ribbon:format.styleTools'] },
  { tab: 'format', id: 'format.edit', namen: ['ribbon:drawing.edit'] },
  { tab: 'format', id: 'format.properties', namen: ['ribbon:format.propertiesGroup'] },
  { tab: 'arrange', id: 'arrange.alignment', namen: ['ribbon:arrange.alignment'] },
  { tab: 'arrange', id: 'arrange.distribute', namen: ['ribbon:arrange.distribute'] },
  { tab: 'arrange', id: 'arrange.size', namen: ['ribbon:arrange.size'] },
  { tab: 'arrange', id: 'arrange.rotate', namen: ['ribbon:arrange.rotate'] },
  { tab: 'arrange', id: 'arrange.reflect', namen: ['ribbon:arrange.reflect'] },
  { tab: 'arrange', id: 'arrange.order', namen: ['ribbon:arrange.zOrder'] },
  { tab: 'image', id: 'image.crop', namen: ['ribbon:image.cropGroup'] },
  { tab: 'image', id: 'image.adjust', namen: ['ribbon:image.adjustGroup'] },
]);

const PER_ID = new Map(LINT_GROEPEN.map((g) => [g.id, g]));

/** Naam van een ingebouwde groep, of '' als het id onbekend is. */
export function groepNaam(id, t) {
  return (PER_ID.get(id)?.namen ?? []).map((sleutel) => t(sleutel)).join(' / ');
}
