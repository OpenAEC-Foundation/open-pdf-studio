import { createEffect, createSignal, For, onCleanup, Show } from 'solid-js';
import { Portal } from 'solid-js/web';
import { lijnVoorbeeld, VOORBEELD_BREEDTE, VOORBEELD_HOOGTE } from '../../annotations/lijn-voorbeeld.js';

// A border style list with a line sample per entry (#1613).
//
// The control stays a real <select>: value, focus, typing a letter and the
// arrow keys work as in every other list. Only the list that opens is our
// own, because an <option> cannot hold a drawing. It reads its entries from
// the select, so the caller just gives <option>s as children.

function Voorbeeld(props) {
  const v = () => lijnVoorbeeld(props.stijl);
  return (
    <svg class="line-style-sample" width={VOORBEELD_BREEDTE} height={VOORBEELD_HOOGTE}
      viewBox={`0 0 ${VOORBEELD_BREEDTE} ${VOORBEELD_HOOGTE}`} aria-hidden="true">
      <Show when={v()}>
        <path d={v().d} stroke-dasharray={v().streep || undefined}
          fill="none" stroke="currentColor" stroke-width="1.25" />
      </Show>
    </svg>
  );
}

export default function LineStyleSelect(props) {
  const [keuzes, setKeuzes] = createSignal([]);
  const [open, setOpen] = createSignal(false);
  const [actief, setActief] = createSignal(0);
  const [plek, setPlek] = createSignal({});
  let selectRef;
  let lijstRef;

  // An option that appears together with its value (None, Custom) may be
  // mounted after the value was set.
  createEffect(() => {
    const waarde = props.value;
    queueMicrotask(() => { if (selectRef && selectRef.value !== waarde) selectRef.value = waarde; });
  });

  const naarActief = (i) => {
    setActief(i);
    lijstRef?.children[i]?.scrollIntoView({ block: 'nearest' });
  };

  function plaats() {
    const r = selectRef.getBoundingClientRect();
    const b = lijstRef.offsetWidth;
    const onder = window.innerHeight - r.bottom - 4;
    const boven = r.top - 4;
    const omhoog = onder < Math.min(lijstRef.scrollHeight + 2, 240) && boven > onder;
    setPlek({
      left: `${Math.max(4, Math.min(r.left, window.innerWidth - b - 4))}px`,
      'min-width': `${r.width}px`,
      'max-height': `${Math.max(60, omhoog ? boven : onder)}px`,
      ...(omhoog ? { bottom: `${window.innerHeight - r.top}px` } : { top: `${r.bottom}px` }),
    });
  }

  function toon() {
    if (selectRef.disabled) return;
    const opties = [...selectRef.options].filter((o) => !o.hidden && !o.disabled);
    setKeuzes(opties.map((o) => ({ value: o.value, label: o.textContent })));
    setPlek({ left: '0px', top: '-9999px' });
    setOpen(true);
    plaats();
    naarActief(Math.max(0, opties.findIndex((o) => o.value === selectRef.value)));
  }
  const sluit = () => setOpen(false);

  function kies(keuze) {
    sluit();
    if (!keuze || selectRef.value === keuze.value) return;
    selectRef.value = keuze.value;
    selectRef.dispatchEvent(new Event('change', { bubbles: true }));
  }

  function opToets(e) {
    const opentLijst = e.key === ' ' || e.key === 'F4' || (e.altKey && (e.key === 'ArrowDown' || e.key === 'ArrowUp'));
    if (!open()) {
      if (opentLijst) { e.preventDefault(); e.stopPropagation(); toon(); }
      return;
    }
    const laatste = keuzes().length - 1;
    if (e.key === 'Tab') { sluit(); return; }
    if (e.key === 'Escape' || (opentLijst && e.key !== ' ')) sluit();
    else if (e.key === 'Enter' || e.key === ' ') kies(keuzes()[actief()]);
    else if (e.key === 'ArrowDown') naarActief(Math.min(laatste, actief() + 1));
    else if (e.key === 'ArrowUp') naarActief(Math.max(0, actief() - 1));
    else if (e.key === 'Home') naarActief(0);
    else if (e.key === 'End') naarActief(laatste);
    else if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) {
      const letter = e.key.toLowerCase();
      for (let i = 1; i <= laatste + 1; i++) {
        const j = (actief() + i) % (laatste + 1);
        if (keuzes()[j].label.toLowerCase().startsWith(letter)) { naarActief(j); break; }
      }
    } else return;
    // Escape closes the list, not the selection on the page.
    e.preventDefault();
    e.stopPropagation();
  }

  // Outside the list everything closes it, like a native list.
  createEffect(() => {
    if (!open()) return;
    const opKlik = (e) => { if (!lijstRef?.contains(e.target) && e.target !== selectRef) sluit(); };
    // The event of a scroll from just before the click arrives after the list
    // opened: only a list that no longer sits at the field closes.
    const bij = selectRef.getBoundingClientRect();
    const opScroll = (e) => {
      if (lijstRef?.contains(e.target)) return;
      const nu = selectRef.getBoundingClientRect();
      if (Math.abs(nu.top - bij.top) > 1 || Math.abs(nu.left - bij.left) > 1) sluit();
    };
    document.addEventListener('mousedown', opKlik, true);
    window.addEventListener('scroll', opScroll, true);
    window.addEventListener('resize', sluit);
    window.addEventListener('blur', sluit);
    onCleanup(() => {
      document.removeEventListener('mousedown', opKlik, true);
      window.removeEventListener('scroll', opScroll, true);
      window.removeEventListener('resize', sluit);
      window.removeEventListener('blur', sluit);
    });
  });

  return (
    <>
      <select id={props.id} class={props.class} title={props.title} ref={selectRef}
        value={props.value} disabled={props.disabled}
        on:mousedown={(e) => {
          if (e.button !== 0) return;
          e.preventDefault();
          selectRef.focus();
          if (open()) sluit(); else toon();
        }}
        on:keydown={opToets}
        onBlur={sluit}
        onDblClick={(e) => { sluit(); props.onDblClick?.(e); }}
        onChange={(e) => props.onChange?.(e)}>
        {props.children}
      </select>
      <Show when={open()}>
        <Portal>
          <div class="line-style-list" role="listbox" style={plek()} ref={lijstRef}
            on:mousedown={(e) => e.preventDefault()}>
            <For each={keuzes()}>{(keuze, i) => (
              <div class="line-style-option" role="option" data-value={keuze.value}
                aria-selected={i() === actief() ? 'true' : 'false'}
                classList={{ actief: i() === actief() }}
                onMouseMove={() => { if (actief() !== i()) setActief(i()); }}
                on:mouseup={(e) => { if (e.button === 0) kies(keuze); }}>
                <Voorbeeld stijl={keuze.value} />
                <span>{keuze.label}</span>
              </div>
            )}</For>
          </div>
        </Portal>
      </Show>
    </>
  );
}
