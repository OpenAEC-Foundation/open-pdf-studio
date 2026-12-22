// Ruimtebewerkingen zijn documentgebonden. Het asynchrone MCP-rekenpad werkt
// op een kopie; alleen een nog actuele klik mag het resultaat overnemen.
import { ruimteVolgPlan, omsluitingOpPagina, middenVan } from './ruimte-volg-plan.js';
import { zoekGaten } from './ruimte.js';
import { schaalBronOpPunt } from '../annotations/schaal-op-punt.js';
import { pixelsPerUnitFor } from '../annotations/scale-region-scale.js';
import { nettoVlakOppervlak } from '../annotations/vlak-ringen.js';
import { rekenOm } from '../quantities/eenheid-omrekening.js';
import { ruimteTagVak, RUIMTETAG_TEKST_PT } from '../symbols/templates/ruimtetag.js';
import { PRESETS as GEVEL_PRESETS } from '../gevelelement/catalogus.js';
import { isImperiaalBlad } from './blad-conventie.js';

export const kopie = (x) => JSON.parse(JSON.stringify(x));

export function ruimteSchaal(doc, fallback, page, x, y) {
  const s = schaalBronOpPunt(doc, page, x, y, pixelsPerUnitFor) || fallback;
  return s?.pixelsPerUnit > 0 ? s : null;
}

function omgevingVoor(doc, fallback) {
  const schaal = (page, x, y) => ruimteSchaal(doc, fallback, page, x, y);
  return {
    doc,
    pxPerMmAt(page, x, y) {
      const s = schaal(page, x, y);
      const mm = s && rekenOm(1, s.unit || 'mm', 'mm');
      return mm > 0 ? s.pixelsPerUnit / mm : 0;
    },
    imperiaalOp: (page, x, y) => isImperiaalBlad(schaal(page, x, y)),
  };
}

/** Meetwaarde in de schaal van DIT document, ook bij een uitgestelde paneelwijziging. */
export function meetRuimte(a, doc, fallback, tekst) {
  if (a.type !== 'measureArea' || !a.points?.length) return;
  const x = a.points.reduce((v, p) => v + p.x, 0) / a.points.length;
  const y = a.points.reduce((v, p) => v + p.y, 0) / a.points.length;
  const s = ruimteSchaal(doc, fallback, a.page ?? 1, x, y);
  if (!s) return;
  const eigen = Number(a.measureScale);
  a.measureValue = nettoVlakOppervlak(a.points, a.holes) * (eigen > 0 ? eigen ** 2 : 1 / s.pixelsPerUnit ** 2);
  a.measureUnit = eigen > 0 ? (a.measureUnit || 'mm²') : (s.unit || 'mm') + '²';
  if (tekst) a.measureText = tekst(a, { value: a.measureValue, unit: a.measureUnit });
}

/** Why the click found no room, for the message and the mark (#1610). */
function ruimteDiagnose(annotations, page, punt, env) {
  const wanden = omsluitingOpPagina(annotations, page);
  if (!wanden.length) return { reden: 'geenWanden', gaten: [] };
  const midden = middenVan(wanden);
  const pxPerMm = env.pxPerMmAt(page, midden.x, midden.y);
  if (!(pxPerMm > 0)) return { reden: 'open', gaten: [] };
  return { ...zoekGaten(wanden, punt, { pxPerMm, maxGatMm: 3000 }), imperiaal: env.imperiaalOp(page, punt.x, punt.y) };
}

export async function bereidRuimteKlikVoor(doc, page, punt, fallback, maak, tekst) {
  const annotations = kopie(doc.annotations);
  const bron = JSON.stringify(annotations);
  const werk = { annotations, currentPage: doc.currentPage, paginas: doc.pdfDoc?.numPages,
    measureScale: kopie(doc.measureScale ?? null), pageScales: kopie(doc.pageScales ?? null),
    pdfViewports: kopie(doc.pdfViewports ?? {}) };
  const env = omgevingVoor(werk, fallback);
  // Een klik zonder expliciete schaal mag geen schijnbaar echte m² opleveren.
  if (!(env.pxPerMmAt(page, punt.x, punt.y) > 0)) return { ok: false, reason: 'scale' };
  const { plattegrondOpdracht } = await import('./mcp-plattegrond.js');
  const result = await plattegrondOpdracht({ action: 'rooms', page, place: true, seeds: [punt] }, {
    ...env,
    maak(type, page, props) {
      const a = maak({ type, page, ...props,
        ...(type === 'measureArea' ? { measurePrecision: 2 } : {}),
        ...(props.symbolId === 'room-tag' ? { params: { ...props.params, decimalen: 2 } } : {}),
      });
      if (a.symbolId === 'room-tag') Object.assign(a, ruimteTagVak({ x: a.params.ankerX, y: a.params.ankerY }, a.params, RUIMTETAG_TEKST_PT));
      meetRuimte(a, werk, fallback, tekst);
      werk.annotations.push(a);
      return { ok: true, id: a.id };
    },
    werkBij(id, props) { Object.assign(werk.annotations.find(a => a.id === id), props); return { ok: true }; },
    herorden(ids) {
      const map = new Map(werk.annotations.map(a => [a.id, a]));
      werk.annotations = ids.map(id => map.get(id));
      return { ok: true };
    },
    transactie: fn => fn(),
  });
  if (!result.ok || !result.placed?.length) {
    return { ok: false, reason: 'enclosure', diagnose: ruimteDiagnose(werk.annotations, page, punt, env) };
  }
  return { ok: true, bron, annotations: werk.annotations, result };
}

function wandPaginas(cmd, uit = new Set()) {
  if (!cmd) return uit;
  if (cmd.type === 'compound') { for (const c of cmd.commands) wandPaginas(c, uit); return uit; }
  const items = cmd.items || [cmd];
  for (const it of items) {
    for (const a of [it.oldState, it.newState, it.annotation]) {
      if (a?.type === 'wall' || (a?.type === 'parametricSymbol' && Object.hasOwn(GEVEL_PRESETS, a.symbolId))) uit.add(a.page ?? 1);
    }
  }
  return uit;
}

/** Mutaties na een wandbewerking horen bij dezelfde undo-stap, zonder await. */
export function ruimteVolgStappen(cmd, doc, fallback, tekst) {
  const paginas = wandPaginas(cmd);
  if (!paginas.size) return [];
  if (!doc?.annotations?.some(a => a.type === 'measureArea' && a.opsRuimteZaad)) return [];
  const env = omgevingVoor(doc, fallback);
  const extra = [];
  for (const page of paginas) {
    for (const { id, props } of ruimteVolgPlan(doc.annotations, page, env.pxPerMmAt, env.imperiaalOp)) {
      const a = doc.annotations.find(a => a.id === id);
      const oldState = kopie(a), newState = { ...kopie(a), ...props };
      meetRuimte(newState, doc, fallback, tekst);
      if (JSON.stringify(oldState) === JSON.stringify(newState)) continue;
      Object.assign(a, newState);
      extra.push({ type: 'modifyAnnotation', id, oldState, newState: kopie(newState) });
    }
  }
  return extra;
}
