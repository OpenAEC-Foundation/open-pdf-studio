// De knoppen die het tekenpalet kan tonen (#1615), met naam en pictogram in de
// huidige taal. Lintknoppen komen uit een gegenereerd bestand dat pas geladen
// wordt als een eigen palet of het venster Interface aanpassen het nodig heeft.
import { createSignal } from 'solid-js';
import { lintKnoppenVoorPalet, paletGereedschappen, lintItemId } from '../../core/palet-items.js';
import { RIBBON_COMMANDS } from '../../core/keybindings/ribbon-commands.generated.js';
import { commandLabel, categoryLabel } from '../../core/keybindings/labels.js';
import { getRegisteredPalettes } from '../../plugins/palette-registry.js';
import { lintRegister } from '../../plugins/ribbon-tab-registry.js';

const [knoppen, setKnoppen] = createSignal(null);
let laden = null;
export function laadLintKnoppen() {
  laden ??= import('../data/palette-ribbon-buttons.generated.js')
    .then((m) => { setKnoppen(m.RIBBON_BUTTONS); })
    .catch(() => { laden = null; });
  return laden;
}

const [lintVersie, setLintVersie] = createSignal(0);
lintRegister.abonneer(() => setLintVersie((v) => v + 1));

const PER_KNOP = new Map(RIBBON_COMMANDS.map((o) => [o.id, o]));

const lintItem = (opdracht, knop, t, taal) => ({
  id: lintItemId(opdracht.id), soort: 'lint', opdrachtId: `ribbon:#${opdracht.id}`,
  naam: commandLabel(opdracht, t, taal), icon: knop.icon, tool: knop.tool, needs: knop.needs,
});

function extensieItems(taal) {
  lintVersie();
  const uit = [];
  for (const tab of lintRegister.tabbladen(taal)) {
    const model = lintRegister.model(tab.id, taal);
    for (const groep of model?.groepen ?? []) {
      for (const element of groep.elementen) {
        for (const actie of element.items ?? [element]) {
          if (actie.soort !== 'action') continue;
          uit.push({
            id: actie.commandId, soort: 'extensie', opdrachtId: actie.commandId, categorie: model.label,
            naam: actie.label, icon: actie.icon, actief: actie.active, uit: actie.disabled || actie.loopt,
          });
        }
      }
    }
  }
  return uit;
}

function paletItems(t) {
  const uit = [];
  for (const palet of getRegisteredPalettes()) {
    const vertaal = (sleutel, terugval) => {
      const tekst = sleutel ? t(sleutel) : '';
      return tekst && tekst !== sleutel ? tekst : terugval;
    };
    for (const { id, item } of paletGereedschappen(palet)) {
      uit.push({
        id, soort: 'palet', categorie: vertaal(palet.translationKey, palet.label || palet.id),
        naam: vertaal(item.translationKey, item.label || item.id),
        icon: item.icon, tool: item.tool, overrides: item.overrides || null,
      });
    }
  }
  return uit;
}

/**
 * Een onderdeel buiten de vaste gereedschappen opzoeken; null als het er (nu)
 * niet is, bijvoorbeeld omdat de extensie uit staat.
 */
export function zoekPaletItem(id, t, taal) {
  if (id.startsWith('rib:')) {
    const opdracht = PER_KNOP.get(id.slice(4));
    if (!knoppen()) { laadLintKnoppen(); return null; }
    const knop = opdracht && knoppen()[opdracht.id];
    return knop ? lintItem(opdracht, knop, t, taal) : null;
  }
  if (id.startsWith('pal:')) return paletItems(t).find((x) => x.id === id) ?? null;
  if (id.startsWith('ext:')) return extensieItems(taal).find((x) => x.id === id) ?? null;
  return null;
}

/** Alles wat naast de vaste gereedschappen te kiezen is: [{ categorie, items }]. */
export function kiesbarePaletItems(tools, t, taal) {
  const groepen = new Map();
  const bij = (categorie, item) => {
    if (!groepen.has(categorie)) groepen.set(categorie, []);
    groepen.get(categorie).push(item);
  };
  if (!knoppen()) laadLintKnoppen();
  else {
    for (const { opdracht, ...knop } of lintKnoppenVoorPalet(RIBBON_COMMANDS, knoppen(), tools)) {
      bij(categoryLabel(`ribbon:${opdracht.tab}`, t), lintItem(opdracht, knop, t, taal));
    }
  }
  for (const item of [...paletItems(t), ...extensieItems(taal)]) bij(item.categorie, item);
  return [...groepen].map(([categorie, items]) => ({ categorie, items }));
}
