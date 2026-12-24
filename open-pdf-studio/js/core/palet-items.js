// Welke knoppen er in het tekenpalet kunnen (#1615). Een onderdeel heeft een
// vast id dat in de voorkeuren staat (interface-layout.js); verander die vorm
// dus niet:
//
//   'line'                     vast gereedschap van het palet
//   'clipboard'                het klembordvenster
//   'sep'                      scheidingslijn
//   'rib:<knop-id>'            een knop uit het lint
//   'pal:<palet>/<gereedschap>' een gereedschap uit een extensiepalet
//   'ext:<extensie>:<actie>'   een lintactie van een extensie (opdracht-id)
//
// Zuivere logica (palet-items.test.mjs).
import { SCHEIDING } from './interface-layout.js';

export const KLEMBORD = 'clipboard';
export const lintItemId = (knopId) => `rib:${knopId}`;
export const paletItemId = (paletId, toolId) => `pal:${paletId}/${toolId}`;

/** De standaardlijst: de gereedschappen met een lijn tussen de groepen, dan het klembord. */
export function standaardPalet(tools) {
  const uit = [];
  tools.forEach((item, i) => {
    if (i && item.group !== tools[i - 1].group) uit.push(SCHEIDING);
    uit.push(item.tool);
  });
  return [...uit, SCHEIDING, KLEMBORD];
}

// Lintknoppen die hetzelfde doen als een vast gereedschap van het palet, maar
// dat niet aan hun `active` laten zien.
const ZELFDE = new Set(['tool-highlight', 'tool-link']);

/**
 * De lintknoppen die naast de vaste gereedschappen te kiezen zijn, in de
 * volgorde van het lint. Staat hetzelfde gereedschap op meer tabbladen, dan
 * telt de eerste knop.
 */
export function lintKnoppenVoorPalet(opdrachten, knoppen, tools) {
  const gezien = new Set(tools.map((x) => x.tool));
  return opdrachten.filter((o) => {
    const knop = knoppen[o.id];
    if (!knop || ZELFDE.has(o.id)) return false;
    const sleutel = knop.tool || `${o.labelKey || o.label}|${knop.icon}`;
    if (gezien.has(sleutel)) return false;
    gezien.add(sleutel);
    return true;
  }).map((o) => ({ ...knoppen[o.id], id: lintItemId(o.id), knopId: o.id, opdracht: o }));
}

/** De gereedschappen van een extensiepalet, met die in een gereedschapsgroep los. */
export function paletGereedschappen(palet) {
  const uit = [];
  const loop = (lijst) => {
    for (const item of lijst || []) {
      if (!item || typeof item !== 'object') continue;
      if (Array.isArray(item.subTools) && item.subTools.length) loop(item.subTools);
      else if (item.id && item.tool) uit.push({ id: paletItemId(palet.id, item.id), item });
    }
  };
  loop(palet?.tools);
  return uit;
}

/** Hoogte (px, bij 100%) van het palet in één kolom: knoppen van 30 of 44, lijnen van 7. */
export function paletHoogte(lijst, groot) {
  const lijnen = lijst.filter((id) => id === SCHEIDING).length;
  return (lijst.length - lijnen) * (groot ? 44 : 30) + lijnen * 7;
}
