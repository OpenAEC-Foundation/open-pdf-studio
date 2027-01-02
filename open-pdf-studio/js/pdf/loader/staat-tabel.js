import { validateQuantitiesConfig } from '../../quantities/config-file.js';

// The stored rows of a placed schedule table (/OPS_ScheduleTable).

/** The model fields of a placed table, or nothing for a missing or unusable value. */
export function plaatsStaat(text) {
  if (typeof text !== 'string' || !text || text.length > 32 * 1024 * 1024) return {};
  try {
    const t = JSON.parse(text);
    if (!Array.isArray(t?.columns) || !Array.isArray(t?.rows) || !Array.isArray(t?.columnKeys)) return {};
    let linkedQuantities;
    if (t.linkedQuantities) {
      try {
        const config = validateQuantitiesConfig(t.linkedQuantities);
        if (!config.categories.includes('text-built-in')) linkedQuantities = config;
      } catch { /* An unsupported definition still has a readable snapshot. */ }
    }
    return {
      ...(linkedQuantities ? { linkedQuantities } : {}),
      scheduleId: typeof t.scheduleId === 'string' ? t.scheduleId : undefined,
      title: String(t.title ?? ''),
      columns: t.columns.map((c) => String(c ?? '')),
      columnKeys: t.columnKeys.map((c) => String(c ?? '')),
      ...(typeof t.groupField === 'string' ? { groupField: t.groupField } : {}),
      rows: t.rows,
    };
  } catch {
    return {};
  }
}
