// Voorinstelling voor de betonbalk: de laatst gekozen doorsnede (b×h) —
// zelfde idee als pendingParams bij de parametrische symbolen. De volgende
// geplaatste balk krijgt automatisch deze doorsnede; de keuzelijst in het
// eigenschappen-paneel werkt hem bij.
import { createSignal } from 'solid-js';

// Empty until the user picks a section; until then the stored tool setting
// or the component default applies (annotation-creators).
const [lastProfiel, setLastProfielSignal] = createSignal({});

export { lastProfiel as betonbalkLastProfiel };

export function setBetonbalkLastProfiel(breedteMm, hoogteMm) {
  const b = Number(breedteMm), h = Number(hoogteMm);
  const cur = lastProfiel();
  setLastProfielSignal({
    breedteMm: Number.isFinite(b) && b > 0 ? b : cur.breedteMm,
    hoogteMm: Number.isFinite(h) && h > 0 ? h : cur.hoogteMm,
  });
}
