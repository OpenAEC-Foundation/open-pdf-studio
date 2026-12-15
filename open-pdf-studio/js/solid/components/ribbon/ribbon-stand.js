// De stand van het lint (#1477): normaal, één regel of ingeklapt. Twee
// voorkeuren leggen hem vast: ribbonCollapsed (bestond al, #278) en
// ribbonSingleRow. Ingeklapt wint: het lint toont dan alleen de tabstrook,
// en de gekozen indeling (normaal of één regel) blijft bewaard voor het
// weer uitklappen. Pure regels, zonder DOM, los te testen.

export const LINT_STANDEN = Object.freeze(['normaal', 'eenregel', 'ingeklapt']);

/** De stand die de voorkeuren vastleggen. */
export function lintStand(voorkeuren) {
  if (voorkeuren?.ribbonCollapsed === true) return 'ingeklapt';
  return voorkeuren?.ribbonSingleRow === true ? 'eenregel' : 'normaal';
}

/**
 * De voorkeur-wijziging voor een gekozen stand. Een onbekende stand wijzigt niets.
 * @returns {{ ribbonCollapsed?: boolean, ribbonSingleRow?: boolean }}
 */
export function wijzigingVoorStand(stand) {
  switch (stand) {
    case 'normaal': return { ribbonCollapsed: false, ribbonSingleRow: false };
    case 'eenregel': return { ribbonCollapsed: false, ribbonSingleRow: true };
    // De indeling blijft zoals ze was.
    case 'ingeklapt': return { ribbonCollapsed: true };
    default: return {};
  }
}

/** Het pijltje rechts klapt in of uit; een uitgeklapt lint komt terug in de gekozen indeling. */
export function standNaPijltje(voorkeuren) {
  return lintStand(voorkeuren) === 'ingeklapt'
    ? wijzigingVoorStand(voorkeuren?.ribbonSingleRow === true ? 'eenregel' : 'normaal')
    : wijzigingVoorStand('ingeklapt');
}
