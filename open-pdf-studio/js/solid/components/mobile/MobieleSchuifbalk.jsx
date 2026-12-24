import { createEffect, createMemo, createSignal, For, onCleanup, onMount, Show } from 'solid-js';
import { useTranslation, localizeNumber } from '../../../i18n/useTranslation.js';
import { state } from '../../../core/state.js';
import {
  greepMaat, hoofdstukVan, inhoudsopgave, merkBij, sleepStap, spoorMerken,
} from '../../../mobile/schuifbalk-rekenen.js';
import { isPaginaMerk } from '../../../mobile/pagina-merken.js';

// Snelle schuifbalk naast de doorlopende weergave (#1499): de greep is
// evenredig met het document, de streepjes zijn de bladwijzers. Langzaam
// slepen bladert fijn, snel slepen gaat in één haal door het hele document.
export default function MobieleSchuifbalk(props) {
  const { t } = useTranslation('dialogs');
  let spoorRef;
  const [maat, setMaat] = createSignal({ spoor: 0, zichtbaar: 0, totaal: 0, scrollTop: 0 });
  const [sleept, setSleept] = createSignal(false);
  const doc = () => state.documents[state.activeDocumentIndex];
  const vak = () => document.getElementById('pdf-container');
  const aantal = () => doc()?.pdfDoc?.numPages || 0;

  const greep = createMemo(() => greepMaat(maat()));
  const items = createMemo(() => inhoudsopgave(doc()?.bookmarks));
  const begin = (pagina) => {
    const w = document.querySelector(`#continuous-container .page-wrapper[data-page="${pagina}"]`);
    const v = vak();
    return w && v ? w.getBoundingClientRect().top - v.getBoundingClientRect().top + v.scrollTop : NaN;
  };
  const merken = createMemo(() => {
    const m = maat();
    if (items().length === 0) return [];
    return spoorMerken(items(), {
      begin, bereik: m.totaal - m.zichtbaar, spoor: m.spoor, greep: greep().hoogte,
    });
  });
  // Een gemerkte pagina is geen hoofdstuk.
  const hoofdstukken = createMemo(() => {
    const merk = new Set((doc()?.bookmarks || []).filter((b) => isPaginaMerk(b, doc().bookmarks)).map((b) => b.id));
    return items().filter((it) => !merk.has(it.id));
  });
  const hoofdstuk = () => hoofdstukVan(hoofdstukken(), doc()?.currentPage || 1);

  function meet() {
    const v = vak();
    if (!v || !spoorRef) return;
    const nu = { spoor: spoorRef.clientHeight, zichtbaar: v.clientHeight, totaal: v.scrollHeight, scrollTop: v.scrollTop };
    const oud = maat();
    if (Object.keys(nu).some((k) => nu[k] !== oud[k])) setMaat(nu);
  }

  onMount(() => {
    const v = vak();
    let frame = 0;
    const plan = () => { if (!frame) frame = requestAnimationFrame(() => { frame = 0; meet(); }); };
    v?.addEventListener('scroll', plan, { passive: true });
    const ro = new ResizeObserver(plan);
    ro.observe(spoorRef);
    const inhoud = document.getElementById('continuous-container');
    if (inhoud) ro.observe(inhoud);
    plan();
    onCleanup(() => {
      v?.removeEventListener('scroll', plan);
      ro.disconnect();
      if (frame) cancelAnimationFrame(frame);
    });
  });
  // Zoomen en een ander document veranderen de hoogte van de inhoud.
  createEffect(() => { doc()?.scale; aantal(); requestAnimationFrame(meet); });

  let laatste = null;
  function opGreep(e) {
    e.preventDefault();
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    laatste = { y: e.clientY, tijd: e.timeStamp };
    setSleept(true);
  }
  function opSleep(e) {
    if (!laatste) return;
    const v = vak();
    const r = spoorRef.getBoundingClientRect();
    const m = maat();
    v.scrollTop = sleepStap({
      scrollTop: v.scrollTop,
      dy: e.clientY - laatste.y, dt: e.timeStamp - laatste.tijd,
      spoor: m.spoor, greep: greep().hoogte, bereik: m.totaal - m.zichtbaar,
      aanRand: e.clientY <= r.top + 4 ? -1 : e.clientY >= r.bottom - 4 ? 1 : 0,
    });
    laatste = { y: e.clientY, tijd: e.timeStamp };
  }
  function opLos() {
    laatste = null;
    setSleept(false);
  }

  // Een tik op het spoor: naar de bladwijzer die daar staat, anders naar die plek.
  function opSpoor(e) {
    if (e.target.closest('.mobile-scroll-thumb')) return;
    const y = e.clientY - spoorRef.getBoundingClientRect().top;
    const merk = merkBij(merken(), y);
    if (merk) { props.onBladwijzer(merk.id); return; }
    const m = maat();
    const vrij = m.spoor - greep().hoogte;
    if (vrij > 0) vak().scrollTop = Math.max(0, (y - greep().hoogte / 2) / vrij) * (m.totaal - m.zichtbaar);
  }

  return (
    <div class="mobile-scroll" ref={spoorRef} classList={{ dragging: sleept() }} onClick={opSpoor}>
      <For each={merken()}>
        {(m) => <span class="mobile-scroll-mark" classList={{ sub: m.niveau > 0 }} style={{ top: `${m.top}px` }} title={m.titel} />}
      </For>
      <Show when={greep().hoogte > 0}>
        <div
          class="mobile-scroll-thumb"
          role="scrollbar"
          aria-controls="pdf-container"
          aria-orientation="vertical"
          aria-valuemin="1"
          aria-valuemax={aantal()}
          aria-valuenow={doc()?.currentPage || 1}
          style={{ height: `${greep().hoogte}px`, top: `${greep().top}px` }}
          onPointerDown={opGreep}
          onPointerMove={opSleep}
          onPointerUp={opLos}
          onPointerCancel={opLos}
        />
        <Show when={sleept()}>
          <div class="mobile-scroll-bubble" style={{ top: `${greep().top + greep().hoogte / 2}px` }}>
            <span>{t('symbolSearch.page', { page: localizeNumber(doc()?.currentPage || 1) })} / {localizeNumber(aantal())}</span>
            <Show when={hoofdstuk()?.titel}><small>{hoofdstuk().titel}</small></Show>
          </div>
        </Show>
      </Show>
    </div>
  );
}
