import { createSignal, For, onCleanup, onMount } from 'solid-js';
import MobielIcoon from './MobielIcoon.jsx';

/** Eén knop van een onderbalk: `k` = { id, label, icoon, doe, uit, aan }. */
export function BalkKnop(props) {
  return (
    <button
      class="mobile-toolbar-btn"
      classList={{ active: !!props.k.aan?.() }}
      data-knop={props.k.id}
      disabled={!!props.k.uit?.()}
      aria-pressed={props.k.aan ? !!props.k.aan() : undefined}
      aria-label={props.k.label()}
      title={props.k.label()}
      onClick={() => props.k.doe()}
    >
      <MobielIcoon naam={typeof props.k.icoon === 'function' ? props.k.icoon() : props.k.icoon} maat={24} />
    </button>
  );
}

/**
 * Een rij knoppen die zijwaarts schuift als hij niet past (#1504). Aan de kant
 * waar nog knoppen staan, vervaagt de rand.
 */
export function SchuifRij(props) {
  let rij;
  const [rand, setRand] = createSignal({ begin: false, eind: false });
  const meet = () => {
    const over = rij.scrollWidth - rij.clientWidth;
    const x = Math.abs(rij.scrollLeft); // negatief bij rechts-naar-links
    setRand({ begin: x > 4, eind: x < over - 4 });
  };
  onMount(() => {
    const ro = new ResizeObserver(meet);
    ro.observe(rij);
    meet();
    onCleanup(() => ro.disconnect());
  });
  return (
    <div class="mobile-toolbar-row" classList={{ 'more-start': rand().begin, 'more-end': rand().eind }}>
      <div class="mobile-toolbar-content" role="toolbar" ref={rij} onScroll={meet}>
        {props.children}
      </div>
    </div>
  );
}

/** De gewone onderbalk: groepen knoppen met een streepje ertussen. */
export function MobieleWerkbalk(props) {
  return (
    <SchuifRij>
      <For each={props.groepen}>
        {(groep, i) => (
          <>
            {i() > 0 && <span class="mobile-toolbar-separator" />}
            <For each={groep}>{(k) => (k.maak ? k.maak() : <BalkKnop k={k} />)}</For>
          </>
        )}
      </For>
    </SchuifRij>
  );
}
