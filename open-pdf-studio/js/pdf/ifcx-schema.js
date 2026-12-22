// The names of the shared OpenAEC IFCX schema that the app writes
// (https://github.com/OpenAEC-Foundation/ifcx-schema), and the definitions of
// our own concepts, `openaec::pdf::*`. This module is the one source of both:
// ifcx-schema/open-pdf-studio.ifcx is a copy of parts/open-pdf-studio.ifcx in
// that repository and ifcx-schema/shared.ifcx holds the shared definitions the
// app uses; ifcx-schema.test.mjs keeps them equal.
//
// What the concepts and fields mean is in docs/ifcx-export.md.

/** The schema release the app is built against (a fixed version, #1606). */
export const SCHEMA_VERSION = 'v2026.52.0';
export const SCHEMA_URI = `https://github.com/OpenAEC-Foundation/ifcx-schema/releases/download/${SCHEMA_VERSION}/openaec.ifcx`;

// ── Value descriptions ──

const T = (dataType, extra = {}) => ({ dataType, ...extra });
const STR = T('String');
const INT = T('Integer');
const REAL = T('Real');
const BOOL = T('Boolean');
const TIME = T('DateTime');
const REF = T('Reference');
const LENGTH = T('Real', { quantityKind: 'Length' });
const ANGLE = T('Real', { quantityKind: 'Plane angle' });
const opt = (d) => ({ ...d, optional: true });
const OBJ = (values) => ({ dataType: 'Object', objectRestrictions: { values } });
const ARR = (value, min, max) => ({
  dataType: 'Array', arrayRestrictions: { ...(min ? { min, max: max ?? min } : {}), value },
});
const ENUM = (...options) => ({ dataType: 'Enum', enumRestrictions: { options } });

const POINT = ARR(LENGTH, 2);
const OUTLINE = ARR(POINT);
const FIELD_VALUES = ARR(OBJ({ key: STR, text: opt(STR), number: opt(REAL), boolean: opt(BOOL) }));

const OWN = {
  'openaec::pdf::document': OBJ({
    generator: STR, createdAt: TIME, pageCount: INT, exportedPages: ARR(INT), beta: BOOL,
    classCounts: opt(ARR(OBJ({ class: STR, count: INT }))),
  }),
  'openaec::pdf::sheet': OBJ({
    pageNumber: INT, label: opt(STR), widthPt: REAL, heightPt: REAL, rotationDeg: INT,
    cropBoxPt: ARR(REAL, 4), scaleDenominator: opt(REAL), scale: opt(STR), origin: ARR(LENGTH, 3),
    counts: OBJ({ paths: INT, texts: INT, images: INT, annotations: INT }),
    truncated: opt(OBJ({ paths: opt(INT), texts: opt(INT), images: opt(INT) })),
    skipped: OBJ({ inlineImages: INT, shadings: INT, invisibleText: INT, undecodableText: INT, nestedForms: INT }),
  }),
  'openaec::pdf::layer': OBJ({
    kind: ENUM('drawing', 'text', 'raster', 'annotations'), name: STR,
    source: ENUM('pdf-content', 'pdf-ocg', 'app-annotations', 'annotation-layer'),
  }),
  'openaec::pdf::style': OBJ({
    stroke: opt(ARR(REAL, 3)), fill: opt(ARR(REAL, 3)), lineWidth: LENGTH, dashed: BOOL,
    fillRule: opt(ENUM('evenodd', 'nonzero')),
  }),
  'openaec::pdf::text': OBJ({ value: STR, fontSize: LENGTH, font: opt(STR), rotation: ANGLE }),
  'openaec::pdf::image': OBJ({ widthPx: INT, heightPx: INT, omitted: opt(STR) }),
  'openaec::pdf::placement': OBJ({ matrix: ARR(LENGTH, 6) }),
  'openaec::pdf::annotation': OBJ({
    id: STR, type: STR, name: opt(STR), subject: opt(STR), author: opt(STR), text: opt(STR),
    layer: opt(STR), createdAt: opt(STR), modifiedAt: opt(STR), color: opt(STR), fillColor: opt(STR),
    opacity: opt(REAL), lineWidth: opt(LENGTH), lineStyle: opt(STR), fontFamily: opt(STR),
    fontSize: opt(LENGTH), rotation: opt(ANGLE), holes: opt(ARR(OUTLINE)), areas: opt(ARR(OUTLINE)),
    hatchPattern: opt(STR), systemType: opt(STR), dimensionType: opt(STR), properties: opt(T('Object')),
  }),
  'openaec::pdf::leaders': ARR(OBJ({ knee: opt(POINT), tip: POINT, endStyle: opt(STR) })),
  'openaec::pdf::statusHistory': ARR(OBJ({ status: STR, by: opt(STR), at: opt(STR), model: opt(STR), label: opt(STR) })),
  'openaec::pdf::measurement': OBJ({
    kind: ENUM('length', 'perimeter', 'area', 'angle'), value: opt(REAL), unit: opt(STR), text: opt(STR),
    precision: opt(INT), depth: opt(LENGTH), scaleDenominator: opt(REAL),
  }),
  'openaec::pdf::scale': OBJ({
    kind: ENUM('region', 'bar'), denominator: opt(REAL), text: opt(STR), unit: opt(STR),
  }),
  'openaec::pdf::countGroup': OBJ({
    id: STR, name: STR, color: opt(STR), markerStyle: opt(STR), symbol: opt(STR),
  }),
  'openaec::pdf::countMark': OBJ({ group: opt(REF), number: opt(INT) }),
  'openaec::pdf::itemList': OBJ({
    version: INT, currency: STR,
    columns: ARR(OBJ({
      key: STR, name: STR, type: ENUM('text', 'number', 'choice', 'formula'), choices: ARR(STR),
      decimals: INT, total: BOOL, confidential: BOOL, formula: opt(STR),
    })),
  }),
  'openaec::pdf::item': OBJ({
    id: STR, code: STR, description: STR, unit: STR,
    quantityFrom: ENUM('count', 'length', 'area', 'volume', 'formula'),
    formula: opt(STR), price: opt(REAL), fields: FIELD_VALUES,
    components: ARR(OBJ({ item: REF, formula: STR })),
  }),
  'openaec::pdf::itemAssignment': OBJ({
    item: REF,
    overrides: opt(OBJ({
      code: opt(STR), description: opt(STR), unit: opt(STR), price: opt(REAL), fields: opt(FIELD_VALUES),
    })),
  }),
};

/** Our own definitions, in the form of the schema parts. */
export const SCHEMAS = Object.freeze(Object.fromEntries(
  Object.entries(OWN).map(([name, value]) => [name, { value }]),
));

/** The shared definitions the app uses, as in the schema repository. */
export const SHARED_SCHEMAS = Object.freeze({"openaec::label":{"value":{"dataType":"String"}},"openaec::links":{"value":{"arrayRestrictions":{"value":{"dataType":"Object","objectRestrictions":{"values":{"relation":{"dataType":"String"},"target":{"dataType":"Reference"},"part":{"dataType":"Boolean","optional":true}}}}},"dataType":"Array"}},"openaec::quantity":{"value":{"dataType":"Object","objectRestrictions":{"values":{"formula":{"dataType":"String"},"status":{"dataType":"String"},"unit":{"dataType":"String"},"value":{"dataType":"Real"},"name":{"dataType":"String","optional":true},"quantitySet":{"dataType":"String","optional":true},"element":{"dataType":"Reference","optional":true}}}}},"openaec::cost::estimateItem":{"value":{"dataType":"Object","objectRestrictions":{"values":{"assumption":{"dataType":"String"},"currency":{"dataType":"String"},"quantity":{"dataType":"Reference"},"rate":{"dataType":"Real"},"status":{"dataType":"String"},"total":{"dataType":"Real"},"unit":{"dataType":"String"}}}}},"openaec::document":{"value":{"dataType":"Object","objectRestrictions":{"values":{"id":{"dataType":"String","optional":true},"file":{"dataType":"String","optional":true},"title":{"dataType":"String","optional":true},"label":{"dataType":"String","optional":true},"path":{"dataType":"String","optional":true},"kind":{"dataType":"String","optional":true},"status":{"dataType":"Enum","enumRestrictions":{"options":["work","shared","published","archived"]},"optional":true},"revision":{"dataType":"String","optional":true},"revisions":{"dataType":"Array","arrayRestrictions":{"value":{"dataType":"Object","objectRestrictions":{"values":{"code":{"dataType":"String"},"date":{"dataType":"String"},"by":{"dataType":"String"},"note":{"dataType":"String"},"size":{"dataType":"Integer"},"modified":{"dataType":"Integer"},"copy":{"dataType":"String","optional":true}}}}},"optional":true},"elements":{"dataType":"Array","arrayRestrictions":{"value":{"dataType":"Object","objectRestrictions":{"values":{"key":{"dataType":"String"},"path":{"dataType":"String","optional":true},"name":{"dataType":"String"},"model":{"dataType":"String"}}}}},"optional":true},"changed":{"dataType":"String","optional":true},"by":{"dataType":"String","optional":true},"out":{"dataType":"Object","objectRestrictions":{"values":{"by":{"dataType":"String"},"since":{"dataType":"String"}}},"optional":true}}}}},"openaec::issue":{"value":{"dataType":"Object","objectRestrictions":{"values":{"guid":{"dataType":"String"},"type":{"dataType":"String"},"status":{"dataType":"String"},"author":{"dataType":"String"},"date":{"dataType":"String"},"description":{"dataType":"String"},"page":{"dataType":"Integer","optional":true},"at":{"dataType":"Array","arrayRestrictions":{"min":2,"max":2,"value":{"dataType":"Real"}},"optional":true},"world":{"dataType":"Array","arrayRestrictions":{"min":3,"max":3,"value":{"dataType":"Real","quantityKind":"Length"}},"optional":true},"source":{"dataType":"Object","objectRestrictions":{"values":{"kind":{"dataType":"String"},"markup":{"dataType":"String","optional":true}}},"optional":true},"comments":{"dataType":"Array","arrayRestrictions":{"value":{"dataType":"Object","objectRestrictions":{"values":{"guid":{"dataType":"String"},"author":{"dataType":"String"},"date":{"dataType":"String"},"comment":{"dataType":"String"}}}}}}}}}},"openaec::source::embeddedFile":{"value":{"dataType":"Object","objectRestrictions":{"values":{"encoding":{"dataType":"Enum","enumRestrictions":{"options":["base64"]}},"data":{"dataType":"String"},"fileName":{"dataType":"String","optional":true},"mediaType":{"dataType":"String","optional":true},"byteLength":{"dataType":"Integer","optional":true},"sha256":{"dataType":"String","optional":true}}}}}});

/** Shared names the release above does not have yet: they go into each file. */
export const NOT_IN_RELEASE = Object.freeze([
  'openaec::document', 'openaec::issue', 'openaec::source::embeddedFile',
]);

/**
 * The `schemas` block of a written file: our own definitions and the shared
 * names the imported release lacks.
 */
export function fileSchemas() {
  return { ...SCHEMAS, ...Object.fromEntries(NOT_IN_RELEASE.map((n) => [n, SHARED_SCHEMAS[n]])) };
}
