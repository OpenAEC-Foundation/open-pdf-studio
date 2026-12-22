// ── Wall material registry — SINGLE SOURCE for renderer + properties UI ───
// kind 'hatch' = TWO-layer fill: solid background colour (`bg`) + a line
// pattern from the hatch catalog in `fg` colour (NEN convention: metselwerk
// = red diagonal on light red, beton = black diagonal on grey, …).
// kind 'iso' = insulation: solid background + 60° zigzag spanning the full
// wall thickness (triangles scale with dikte).
// `dens` = pattern density (filledArea convention, 100 = standard; lower =
// denser).
// Colours/patterns for the stone materials come from the INB template
// (style-types NEN47 rows): metselwerk = BLACK paired 45° lines on brick red
// #CD7C61 at scale 213; kunststeen/kalkzandsteen = black single 45° on
// #C0C0C0 at 106. Beton = fine black diagonal on grey 128.
export const WALL_MATERIALS = [
  { id: 'nen47-metselwerk-baksteen', label: 'Metselwerk', kind: 'hatch', bg: '#CD7C61', fg: '#000000', pattern: 'wand-metselwerk', dens: 100 },
  { id: 'nen47-metselwerk-kunststeen', label: 'Kalkzandsteen', kind: 'hatch', bg: '#C0C0C0', fg: '#000000', pattern: 'nen47-metselwerk-kunststeen', dens: 500 },
  { id: 'nen47-beton-prefab', label: 'Prefab beton', kind: 'hatch', bg: '#808080', fg: '#000000', pattern: 'diagonal-left', dens: 180 },
  { id: 'nen47-beton-gewapend', label: 'Beton (gewapend)', kind: 'hatch', bg: '#9c9c9c', fg: '#000000', pattern: 'diagonal-right', dens: 180 },
  { id: 'isolatie', label: 'Isolatie', kind: 'iso' },
  { id: 'none', label: 'Geen arcering', kind: 'none' },
];

// Insulation sub-materials (param `isolatieType` on the wall): background
// colour per the reference sheet + a darker tone for the 60° zigzag.
export const ISOLATIE_MATERIALEN = [
  { id: 'steenwol', label: 'Steenwol', bg: '#b3a04a', fg: '#6f6328' },
  { id: 'glaswol', label: 'Glaswol', bg: '#fbe98a', fg: '#b3a14e' },
  { id: 'pir', label: 'PIR', bg: '#f2eec9', fg: '#b0a978' },
  { id: 'eps', label: 'EPS', bg: '#dbdbe3', fg: '#94949f' },
  { id: 'kooltherm', label: 'Kooltherm', bg: '#d98d7d', fg: '#96544a' },
  { id: 'pur', label: 'PUR', bg: '#ccd4b4', fg: '#8b9470' },
];

// Office overrides contain data only; unknown materials/fields are ignored.
const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const color = value => typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value);
export const WALL_TYPE_IDS = [...WALL_MATERIALS.map(m => m.id), ...ISOLATIE_MATERIALEN.map(m => `iso-${m.id}`)];
export function wallTypeId(ann) {
  const id = ann?.hatchPattern || 'none';
  return id === 'isolatie' ? `iso-${ann?.isolatieType || 'steenwol'}` : id;
}
export function normalizeWallTypes(value) {
  const out = {};
  if (!object(value)) return out;
  for (const id of WALL_TYPE_IDS) {
    if (!Object.hasOwn(value, id) || !object(value[id])) continue;
    const src = value[id], item = {};
    for (const key of ['bg', 'fg']) if (color(src[key])) item[key] = src[key];
    if (Array.isArray(src.thicknesses)) {
      const sizes = [...new Set(src.thicknesses.filter(n => typeof n === 'number' && Number.isFinite(n) && n >= 10 && n <= 1000))].slice(0, 20);
      if (sizes.length) item.thicknesses = sizes;
    }
    if (Object.keys(item).length) out[id] = item;
  }
  return out;
}
export function wallTypeSettings(id, preferences = {}) {
  const iso = id.startsWith('iso-') ? ISOLATIE_MATERIALEN.find(m => `iso-${m.id}` === id) : null;
  const base = iso || WALL_MATERIALS.find(m => m.id === id) || {};
  const fallback = id === 'nen47-metselwerk-kunststeen' ? [100, 150, 214] : [100, 150, 200, 250, 300];
  const overrides = normalizeWallTypes(preferences.wallTypes);
  return { ...base, thicknesses: fallback, ...(iso ? overrides.isolatie : {}), ...overrides[id] };
}
/** An explicit office list is in mm on every sheet; otherwise keep US presets. */
export function wallThicknessPresets(ann, preferences, imperial, fallback) {
  const id = wallTypeId(ann);
  const overrides = normalizeWallTypes(preferences?.wallTypes);
  if (imperial && !overrides[id]?.thicknesses && !(id.startsWith('iso-') && overrides.isolatie?.thicknesses)) return fallback;
  return wallTypeSettings(id, preferences).thicknesses.map(mm => ({ dikteMm: mm, label: `${mm} mm` }));
}
/** Pure resolver shared by canvas and saved PDF appearances. */
export function resolveWallType(ann, preferences = {}) {
  const id = ann?.hatchPattern;
  if (!id || id === 'none') return null;
  if (id === 'isolatie' || id.startsWith('iso-')) {
    const requested = wallTypeId(ann);
    const isoId = WALL_TYPE_IDS.includes(requested) ? requested : 'iso-steenwol';
    return { ...WALL_MATERIALS.find(m => m.id === 'isolatie'), iso: wallTypeSettings(isoId, preferences) };
  }
  if (!WALL_TYPE_IDS.includes(id)) return { id, kind: 'hatch', pattern: id };
  return wallTypeSettings(id, preferences);
}

/**
 * Hatch colours of one wall: its own override (#1608), else those of its wall
 * type. null without a material. `typeBg`/`typeFg` are what "reset" returns to.
 */
export function wandKleuren(ann, preferences = {}) {
  const mat = resolveWallType(ann, preferences);
  if (!mat || mat.kind === 'none') return null;
  const soort = mat.kind === 'iso' ? mat.iso : mat;
  const typeBg = soort.bg || null;
  const typeFg = soort.fg || null;
  return { bg: ann.hatchBg || typeBg, fg: ann.hatchColor || typeFg, typeBg, typeFg };
}
