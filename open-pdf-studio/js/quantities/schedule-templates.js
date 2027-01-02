// Standaard schedule-sjablonen (staten) + omzetting van een engine-resultaat
// naar een tabel-annotatie. Puur, geen UI-deps. De sjablonen leiden hun
// categorieën/velden af uit categories.js zodat ze consistent blijven met de
// bestaande hoeveelheden-functionaliteit.
import { qLabel } from './categories.js';
import { formatGetal, eenheidNotatie } from '../core/maat-notatie.js';
import { toontVoetInch, formatVoetInch } from '../core/voet-inch.js';

// Elk sjabloon levert een config die 1-op-1 aan quantities/engine.buildSchedule
// gevoerd kan worden. `nameKey` verwijst naar i18n (namespace 'properties').
export const STANDARD_SCHEDULE_TEMPLATES = [
  {
    id: 'area',
    nameKey: 'schedules.tpl.area',
    config: {
      categories: ['area'],
      fields: ['type', 'page', 'label', 'area', 'count'],
      sort: [{ field: 'type', dir: 'asc', group: true, header: true, footer: true }],
      itemize: true,
    },
  },
  {
    id: 'length',
    nameKey: 'schedules.tpl.length',
    config: {
      categories: ['line-based'],
      fields: ['type', 'page', 'label', 'length', 'count'],
      sort: [{ field: 'type', dir: 'asc', group: true, header: true, footer: true }],
      itemize: true,
    },
  },
  {
    id: 'count',
    nameKey: 'schedules.tpl.count',
    config: {
      categories: ['count'],
      fields: ['countCat', 'page', 'count'],
      sort: [{ field: 'countCat', dir: 'asc', group: true, header: true, footer: true }],
      itemize: false,
    },
  },
  {
    id: 'symbol',
    nameKey: 'schedules.tpl.symbol',
    config: {
      categories: ['symbol'],
      fields: ['symbolId', 'page', 'count'],
      sort: [{ field: 'symbolId', dir: 'asc', group: true, header: true, footer: true }],
      itemize: false,
    },
  },
  {
    id: 'text',
    nameKey: 'schedules.tpl.text',
    config: {
      categories: ['text-annotation'],
      fields: ['text', 'page', 'count'],
      sort: [{ field: 'page', dir: 'asc', group: false }],
      itemize: true,
    },
  },
  {
    id: 'image',
    nameKey: 'schedules.tpl.image',
    config: {
      categories: ['image', 'symbol'],
      fields: ['thumbnail', 'imageName', 'page', 'count'],
      sort: [{ field: 'imageName', dir: 'asc', group: true, header: true, footer: true }],
      itemize: true,
    },
  },
  {
    // Buigstaat (bending schedule): één regel per staafnummer met Ø, vorm,
    // lengte, aantal, totale lengte en gewicht. Gevuld uit de wapenings-
    // regels van quantities/wapening.js (stavenreeks + wapeningssymbolen).
    id: 'buigstaat',
    nameKey: 'schedules.tpl.bendingSchedule',
    config: {
      categories: ['reinforcement'],
      fields: ['rebarMark', 'rebarDiameter', 'rebarShape', 'rebarLength', 'rebarCount',
        'rebarTotalLength', 'rebarMass', 'rebarGrade'],
      sort: [{ field: 'rebarMark', dir: 'asc', group: false }],
      itemize: true,
    },
  },
  {
    // Wapeningsstaat (gewicht per diameter): gegroepeerd per Ø, alleen de
    // subtotalen van lengte en gewicht.
    id: 'wapeningsstaat',
    nameKey: 'schedules.tpl.rebarWeight',
    config: {
      categories: ['reinforcement'],
      fields: ['rebarDiameter', 'rebarMassPerM', 'rebarCount', 'rebarTotalLength', 'rebarMass'],
      sort: [{ field: 'rebarDiameter', dir: 'asc', group: true, header: true, footer: true }],
      itemize: false,
    },
  },
  {
    id: 'full',
    nameKey: 'schedules.tpl.full',
    config: {
      categories: ['area', 'line-based', 'count', 'symbol', 'text-annotation', 'image'],
      fields: ['category', 'type', 'page', 'count'],
      sort: [{ field: 'category', dir: 'asc', group: true, header: true, footer: true }],
      itemize: true,
    },
  },
];

export function getTemplateById(id) {
  return STANDARD_SCHEDULE_TEMPLATES.find(t => t.id === id) || null;
}

// --- Cel-formattering (gelijk aan SchedulePanel zodat plaatsen consistent is) ---
export function formatCell(val, col) {
  if (val == null || val === '') return '';
  // Beeldkolom: geef de rauwe data-URL door zodat de canvas-renderer (en de
  // HTML-tabel) er een echte thumbnail van kan tekenen.
  if (col && col.kind === 'image') return String(val);
  if (typeof val === 'number') {
    if (!Number.isFinite(val)) return '';
    // Lengtekolom in ft/in als voet-inch-breuk (#996).
    if (toontVoetInch(col?.unit)) return formatVoetInch(val, col.unit);
    return formatGetal(val, col?.decimals ?? 0);
  }
  return String(val);
}

/**
 * Cel-tekst van één rij. Een cel die niet naar de kolomeenheid om te rekenen
 * was (zie engine.js, `foreignUnits`) draagt zijn eigen eenheid erachter, zodat
 * hij niet ongemerkt onder de verkeerde kop staat.
 */
export function formatRowCell(row, col) {
  const tekst = formatCell(row?.vals?.[col.key], col);
  const eigen = row?.foreignUnits?.[col.key];
  return tekst && eigen ? `${tekst} ${eenheidNotatie(eigen)}` : tekst;
}

/** True als een cel-string een teken-bare afbeelding (data-URL) is. */
export function isImageCell(s) {
  return typeof s === 'string' && s.startsWith('data:image');
}

export function fmtTotal(val, col) {
  if (val == null) return '';
  if (toontVoetInch(col?.unit) && Number.isFinite(Number(val))) return formatVoetInch(val, col.unit);
  return formatGetal(val, col?.decimals ?? 2) + (col?.unit ? ` ${eenheidNotatie(col.unit)}` : '');
}

/** What the columns of a table hold, and what its group rows group by. */
export function tableKeys(r) {
  return { columnKeys: r.columns.map((c) => c.key), ...(r.groupField ? { groupField: r.groupField } : {}) };
}

// Zet een buildSchedule-resultaat om naar de tabel-vorm die de scheduleTable-
// annotatie rendert: { columns: string[], rows: {cells, group?, total?, grand?}[] }.
// Retourneert tevens berekende breedte/hoogte in app-space punten.
export function scheduleResultToTable(r, title, grandTotals = true) {
  const columns = r.columns.map(c => c.label + (c.unit ? ` (${c.unit})` : ''));
  const rows = [];
  for (const g of r.groups) {
    if (g.key !== null) rows.push({ group: true, cells: [`${g.key} (${g.rows.length})`] });
    if (r.itemize) {
      for (const row of g.rows) {
        rows.push({ cells: r.columns.map(c => formatRowCell(row, c)) });
      }
    }
    if (!r.noSubtotal || !grandTotals) rows.push({ total: true, cells: r.columns.map((c, i) => i === 0 ? qLabel('quantities.subtotal', 'Subtotal') : fmtTotal(g.subtotals[c.key], c)) });
  }
  if (grandTotals) rows.push({ total: true, grand: true, cells: r.columns.map((c, i) => i === 0 ? qLabel('quantities.grandTotal', 'Grand total') : fmtTotal(r.grandTotals[c.key], c)) });

  const width = Math.max(300, columns.length * 90);
  const height = 24 + (rows.length + 1) * 18;
  return { columns, rows, width, height, title: title || qLabel('quantities.title', 'Quantities'), ...tableKeys(r) };
}
