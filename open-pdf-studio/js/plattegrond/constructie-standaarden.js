// Settings of the construction tools (wall, concrete beam, rebar series) as
// set in Properties or the ribbon before drawing (#1609). They hold for the
// next elements and survive a restart, like the style of the other drawing
// tools. Pure module: the preferences object comes from the caller.
//
// Walls keep their own set per sheet convention: 250 mm chosen on a metric
// sheet is no thickness for a sheet in feet and inches.

export const STANDAARD_VELDEN = Object.freeze({
  wall: Object.freeze(['dikteMm', 'hatchPattern', 'isolatieType', 'hatchColor', 'hatchBg',
    'strokeColor', 'lineWidth', 'opacity', 'ifcCategory']),
  betonbalk: Object.freeze(['breedteMm', 'hoogteMm', 'lijnstijl', 'toonHartlijn', 'tagTonen',
    'strokeColor', 'lineWidth', 'opacity']),
  stavenreeks: Object.freeze(['count', 'diameter', 'barLengthMm', 'steelGrade', 'legDir', 'legLength',
    'lineTail', 'fontSize', 'labelSide', 'strokeColor', 'lineWidth', 'opacity']),
});

const sleutel = (type, imperiaal) => (type === 'wall' && imperiaal ? 'wallImperial' : type);

/** The stored settings of a tool; empty when the user never set anything. */
export function leesStandaarden(prefs, type, imperiaal = false) {
  const set = prefs?.constructionDefaults?.[sleutel(type, imperiaal)];
  return set && typeof set === 'object' ? set : {};
}

/**
 * The new value of prefs.constructionDefaults after a change. A field set to
 * undefined or '' is removed, so it follows the built-in value again.
 */
export function metStandaarden(prefs, type, imperiaal, wijziging) {
  const set = { ...leesStandaarden(prefs, type, imperiaal) };
  for (const veld of STANDAARD_VELDEN[type] || []) {
    if (!Object.hasOwn(wijziging, veld)) continue;
    if (wijziging[veld] === undefined || wijziging[veld] === '') delete set[veld];
    else set[veld] = wijziging[veld];
  }
  return { ...(prefs?.constructionDefaults || {}), [sleutel(type, imperiaal)]: set };
}

/** The settings fields that differ between two states of an element. */
export function gewijzigdeVelden(type, voor, na) {
  const wijziging = {};
  for (const veld of STANDAARD_VELDEN[type] || []) {
    if (voor?.[veld] !== na?.[veld]) wijziging[veld] = na?.[veld];
  }
  return wijziging;
}

/**
 * Settings of the next wall. A palette wall or "create similar" (overrides)
 * goes before what the user set for the tool, which goes before the sheet
 * standard (`standaard`: { dikteMm, hatchPattern }).
 */
export function nieuweWandVelden({ prefs, overrides, standaard, imperiaal = false }) {
  const o = overrides || {};
  const eigen = leesStandaarden(prefs, 'wall', imperiaal);
  // Colours chosen for the tool belong to the material they were chosen for;
  // a palette wall with its own material keeps that material's colours.
  const kleurEigen = !o.wallPattern || o.wallPattern === (eigen.hatchPattern || standaard.hatchPattern);
  const hatchColor = o.wallHatchColor || (kleurEigen ? eigen.hatchColor : undefined);
  const hatchBg = o.wallHatchBg || (kleurEigen ? eigen.hatchBg : undefined);
  const lijnkleur = eigen.strokeColor || '#000000';
  return {
    dikteMm: o.wallDikteMm || eigen.dikteMm || standaard.dikteMm,
    hatchPattern: o.wallPattern || eigen.hatchPattern || standaard.hatchPattern,
    isolatieType: o.wallIsolatieType || eigen.isolatieType || undefined,
    ...(hatchColor ? { hatchColor } : {}),
    ...(hatchBg ? { hatchBg } : {}),
    ifcCategory: o.ifcCategory || eigen.ifcCategory || undefined,
    color: lijnkleur,
    strokeColor: lijnkleur,
    lineWidth: eigen.lineWidth ?? 0.7,
    opacity: eigen.opacity ?? 1,
  };
}
