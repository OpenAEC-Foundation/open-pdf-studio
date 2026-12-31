// Eigen inrichting van de interface (#1395, #1612, #1615, #1616): welke
// lintgroepen ingeklapt of verborgen zijn, welke knoppen het tekenpalet toont
// en welke tabbladen het linkerpaneel heeft, in welke volgorde.
//
// Alles staat in één voorkeur, `interfaceLayout`. Die hoort bij de indeling
// (core/werkruimte.js) en gaat daardoor vanzelf mee in een werkruimte, in de
// export en import van het gebruikersprofiel en over een herstart heen.
//
//   { ribbon:  { 'drawing.snap': 'collapsed', 'view.window': 'hidden' },
//     palette: null | ['select', 'sep', 'line', ...],
//     panels:  { order: ['layers', ...], visible: { stamps: false } } }
//
// `palette: null` en een lege `panels` betekenen: de standaard van de app.
// Alleen afwijkingen worden bewaard, zodat nieuwe onderdelen van een latere
// versie vanzelf verschijnen. Id's die (nu) niet bestaan, bijvoorbeeld van een
// uitgeschakelde extensie, blijven bewaard en worden bij het tonen
// overgeslagen: komt de extensie terug, dan staat haar knop weer op zijn plek.
//
// Zuivere logica zonder DOM of app-state (interface-layout.test.mjs).

export const GROEP_STANDEN = Object.freeze(['collapsed', 'hidden']);
/** Scheidingslijn in het tekenpalet; mag vaker voorkomen. */
export const SCHEIDING = 'sep';
export const MAX_PALET_ITEMS = 120;
const MAX_GROEPEN = 300;
const MAX_PANELEN = 60;
const ID = /^[\w][\w.:/-]{0,199}$/;

const isObject = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const isId = (v) => typeof v === 'string' && ID.test(v) && v !== '__proto__';

export function leegInterfaceLayout() {
  return { ribbon: {}, palette: null, panels: { order: [], visible: {} } };
}

/** Is dit een bewaarbare waarde? (de inhoud wordt met normaliseren opgeschoond) */
export const isInterfaceLayout = isObject;

function schoonPalet(ruw) {
  if (!Array.isArray(ruw)) return null;
  const uit = [];
  const gezien = new Set();
  for (const id of ruw) {
    if (!isId(id)) continue;
    if (id === SCHEIDING) {
      // Geen lijn vooraan en geen twee achter elkaar.
      if (uit.length && uit[uit.length - 1] !== SCHEIDING) uit.push(id);
    } else if (!gezien.has(id)) {
      gezien.add(id);
      uit.push(id);
    }
    if (uit.length >= MAX_PALET_ITEMS) break;
  }
  while (uit[uit.length - 1] === SCHEIDING) uit.pop();
  return uit;
}

const uniekeIds = (lijst, max) => (Array.isArray(lijst) ? [...new Set(lijst.filter(isId))].slice(0, max) : []);

/** Vaste sleutelvolgorde, zodat dezelfde inrichting altijd dezelfde JSON geeft. */
function gesorteerd(object, geldig, max) {
  const uit = {};
  if (!isObject(object)) return uit;
  for (const id of Object.keys(object).sort()) {
    if (Object.keys(uit).length >= max) break;
    if (isId(id) && geldig(object[id])) uit[id] = object[id];
  }
  return uit;
}

/** Een opgeslagen (dus onbetrouwbare) inrichting opschonen; altijd een kopie. */
export function normaliseerInterfaceLayout(ruw) {
  if (!isObject(ruw)) return leegInterfaceLayout();
  const right = uniekeIds(ruw.panels?.right, MAX_PANELEN);
  return {
    ribbon: gesorteerd(ruw.ribbon, (v) => GROEP_STANDEN.includes(v), MAX_GROEPEN),
    palette: schoonPalet(ruw.palette),
    panels: {
      order: uniekeIds(ruw.panels?.order, MAX_PANELEN),
      ...(right.length && { right }),
      ...(right.includes(ruw.panels?.rightTab) && { rightTab: ruw.panels.rightTab }),
      ...(right.length && ruw.panels?.rightCollapsed === true && { rightCollapsed: true }),
      visible: gesorteerd(ruw.panels?.visible, (v) => typeof v === 'boolean', MAX_PANELEN),
    },
  };
}

// ── Lintgroepen ─────────────────────────────────────────────────────────

/** Id van een groep op een linttabblad van een extensie. */
export const extensieGroepId = (tabId, groepId) => `${tabId}/${groepId}`;

/** 'full', 'collapsed' of 'hidden'. */
export function groepStand(layout, id) {
  const v = isObject(layout?.ribbon) && Object.hasOwn(layout.ribbon, id) ? layout.ribbon[id] : null;
  return GROEP_STANDEN.includes(v) ? v : 'full';
}

export function metGroepStand(layout, id, stand) {
  const uit = normaliseerInterfaceLayout(layout);
  if (!isId(id)) return uit;
  delete uit.ribbon[id];
  if (GROEP_STANDEN.includes(stand)) uit.ribbon[id] = stand;
  return normaliseerInterfaceLayout(uit);
}

// ── Tekenpalet ──────────────────────────────────────────────────────────

/** De gekozen lijst, of de standaardlijst als er niets gekozen is. */
export function paletLijst(layout, standaard) {
  return schoonPalet(layout?.palette) ?? [...standaard];
}

export function metPalet(layout, lijst, standaard) {
  const uit = normaliseerInterfaceLayout(layout);
  const schoon = schoonPalet(lijst);
  uit.palette = schoon && JSON.stringify(schoon) === JSON.stringify(schoonPalet(standaard)) ? null : schoon;
  return uit;
}

/**
 * Wat er te tekenen is: alleen bestaande onderdelen, en geen lijnen die door
 * het wegvallen van een knop vooraan, achteraan of dubbel staan.
 */
export function zichtbaarPalet(lijst, bestaat) {
  return schoonPalet(lijst.filter((id) => id === SCHEIDING || bestaat(id))) ?? [];
}

// ── Tabbladen van het linkerpaneel ──────────────────────────────────────

/**
 * Alle tabbladen in de volgorde van de gebruiker. Een tabblad dat de bewaarde
 * volgorde niet kent (nieuw in deze versie) komt achter zijn voorganger uit de
 * standaardvolgorde te staan.
 */
export function paneelVolgorde(layout, standaardIds) {
  const bekend = new Set(standaardIds);
  const uit = uniekeIds(layout?.panels?.order, MAX_PANELEN).filter((id) => bekend.has(id));
  if (!uit.length) return [...standaardIds];
  standaardIds.forEach((id, i) => {
    if (uit.includes(id)) return;
    let plek = 0;
    for (let j = i - 1; j >= 0; j--) {
      const k = uit.indexOf(standaardIds[j]);
      if (k >= 0) { plek = k + 1; break; }
    }
    uit.splice(plek, 0, id);
  });
  return uit;
}

/**
 * De zichtbare tabbladen. `standaard` is een lijst { id, hidden } (hidden =
 * staat standaard uit). Er blijft altijd minstens één tabblad over.
 */
export function zichtbarePanelen(layout, standaard) {
  const keuze = isObject(layout?.panels?.visible) ? layout.panels.visible : {};
  const uit = new Map(standaard.map((p) => [p.id, !p.hidden]));
  for (const [id, aan] of Object.entries(keuze)) if (uit.has(id) && typeof aan === 'boolean') uit.set(id, aan);
  const volgorde = paneelVolgorde(layout, standaard.map((p) => p.id));
  const zichtbaar = volgorde.filter((id) => uit.get(id));
  return zichtbaar.length ? zichtbaar : volgorde.slice(0, 1);
}

export function metPaneelZichtbaar(layout, standaard, id, aan) {
  const uit = normaliseerInterfaceLayout(layout);
  const p = standaard.find((x) => x.id === id);
  if (!p) return uit;
  if (!aan) {
    // Het laatste tabblad kan niet weg.
    const nu = zichtbarePanelen(uit, standaard);
    if (nu.length <= 1 && nu.includes(id)) return uit;
  }
  delete uit.panels.visible[id];
  if (aan === !!p.hidden) uit.panels.visible[id] = !!aan;
  return normaliseerInterfaceLayout(uit);
}

export function metPaneelVolgorde(layout, standaardIds, volgorde) {
  const uit = normaliseerInterfaceLayout(layout);
  const schoon = uniekeIds(volgorde, MAX_PANELEN);
  uit.panels.order = JSON.stringify(schoon) === JSON.stringify(standaardIds) ? [] : schoon;
  return uit;
}

// ── Gedeeld ─────────────────────────────────────────────────────────────

/** Een onderdeel één of meer plaatsen verschuiven; buiten de rand gebeurt niets. */
export function verplaats(lijst, van, naar) {
  const uit = [...lijst];
  if (van < 0 || van >= uit.length || naar < 0 || naar >= uit.length || van === naar) return uit;
  const [item] = uit.splice(van, 1);
  uit.splice(naar, 0, item);
  return uit;
}

/** Eén deel ('ribbon', 'palette' of 'panels') terug naar de standaard. */
export function herstelDeel(layout, deel) {
  const uit = normaliseerInterfaceLayout(layout);
  const leeg = leegInterfaceLayout();
  if (Object.hasOwn(leeg, deel)) uit[deel] = leeg[deel];
  return uit;
}

export function isStandaard(layout, deel) {
  const a = normaliseerInterfaceLayout(layout);
  const leeg = leegInterfaceLayout();
  return deel ? JSON.stringify(a[deel]) === JSON.stringify(leeg[deel]) : JSON.stringify(a) === JSON.stringify(leeg);
}
