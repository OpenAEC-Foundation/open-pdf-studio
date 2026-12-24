import { createSignal, createEffect, onMount, onCleanup, children as resolveChildren, Show } from 'solid-js';
import { useTranslation } from '../../../i18n/useTranslation.js';
import { naLettertypen } from './na-lettertypen.js';
import { uiSchaalFactor, UI_SCHAAL_EVENT } from '../../../core/ui-scale.js';
import { kiesLintIndeling } from './lint-indeling.js';
import { inrichting } from '../../stores/interfaceLayoutStore.js';

/**
 * AdaptiveGroups
 *
 * Wraps the list of <RibbonGroup> children for a ribbon tab and adaptively
 * collapses the rightmost groups into a single "More" overflow button when
 * the available horizontal space is insufficient (single overflow flyout).
 *
 * Implementation:
 * - Children are mounted normally inside the inline container.
 * - On resize, we measure each group's offsetWidth from left to right and
 *   determine the largest prefix that fits within (containerWidth - reserve).
 *   Groups beyond that index are "overflow" groups.
 * - Overflow groups are visually hidden inline (display:none) but stay
 *   mounted there (preserving Solid identity / event handlers).
 * - When the user opens the flyout, we move the overflow group DOM nodes
 *   into the flyout panel. When the flyout closes (or the layout changes),
 *   we move them back. Solid never re-renders them; we just move the same
 *   nodes — bindings and signals stay intact.
 * - measure() is throttled to once per animation frame.
 */
const OVERFLOW_RESERVE_PX = 80; // width of the "More" button incl. spacing
// Lint van één regel (#1477): de »-knop is een vierkantje van 24 px.
const OVERFLOW_RESERVE_EENREGEL_PX = 36;

export default function AdaptiveGroups(props) {
  const { t } = useTranslation('ribbon');
  const moreLabel = () => t('common.more', 'More') || 'More';

  const [overflowStart, setOverflowStart] = createSignal(Infinity);
  const [iconOnly, setIconOnly] = createSignal(false);
  const [open, setOpen] = createSignal(false);

  let containerRef;
  let inlineHostRef;   // holds the children inline
  let flyoutHostRef;   // holds the overflowed children when flyout is open
  let flyoutRef;       // the fixed-position flyout panel itself
  let overflowBtnRef;
  let rafId = 0;
  let measuredGroups = [];

  // The flyout uses position:fixed so it escapes the adaptive container's
  // `overflow:hidden` (which is required to clip horizontally collapsing
  // groups — an absolutely-positioned flyout would be clipped and invisible).
  // Because fixed is viewport-relative, we compute its top/left from the
  // overflow button's rect and keep the flyout's right edge aligned with the
  // button, clamped inside the viewport.
  const positionFlyout = () => {
    if (!flyoutRef || !overflowBtnRef) return;
    const btn = overflowBtnRef.getBoundingClientRect();
    // Reset any previous width clamp so we can read the natural width.
    flyoutRef.style.left = '0px';
    flyoutRef.style.top = '-9999px';
    const fw = flyoutRef.offsetWidth;
    const margin = 4;
    // Right-align the flyout with the button's right edge.
    let left = Math.round(btn.right - fw);
    // Clamp inside the viewport (keep a small margin on both sides).
    const maxLeft = window.innerWidth - fw - margin;
    if (left > maxLeft) left = maxLeft;
    if (left < margin) left = margin;
    flyoutRef.style.left = left + 'px';
    flyoutRef.style.top = Math.round(btn.bottom) + 'px';
  };

  const schedulePosition = () => {
    if (!open()) return;
    requestAnimationFrame(positionFlyout);
  };

  // Resolve children once so we get a stable list of DOM nodes (groups)
  const resolved = resolveChildren(() => props.children);

  const groupNodes = () => {
    const list = resolved();
    const arr = Array.isArray(list) ? list : (list != null ? [list] : []);
    return arr.filter(n => n instanceof Element);
  };

  // Move overflow nodes into the flyout when it is open; otherwise put
  // them back inline (where they are kept hidden via display:none).
  const syncDom = () => {
    const nodes = groupNodes();
    const start = overflowStart();
    const showFlyout = open() && start < nodes.length;
    for (let i = 0; i < nodes.length; i++) {
      const node = nodes[i];
      const isOverflow = i >= start;
      if (isOverflow && showFlyout && flyoutHostRef) {
        // Show full size in flyout
        node.style.display = '';
        if (node.parentNode !== flyoutHostRef) flyoutHostRef.appendChild(node);
      } else {
        // Inline placement — hidden if overflow, visible if not
        node.style.display = isOverflow ? 'none' : '';
        if (inlineHostRef && node.parentNode !== inlineHostRef) {
          inlineHostRef.appendChild(node);
        }
      }
    }
  };

  const measure = () => {
    if (!containerRef) return;
    // Only measure based on inline placement: temporarily put any flyout
    // nodes back inline so widths are correct.
    const nodes = groupNodes();
    measuredGroups = nodes;
    if (nodes.length === 0) {
      setOverflowStart(Infinity);
      return;
    }
    for (const n of nodes) {
      if (inlineHostRef && n.parentNode !== inlineHostRef) inlineHostRef.appendChild(n);
      n.style.display = '';
    }

    const containerW = containerRef.clientWidth;

    // Tekst bij zo veel groepen als er passen (lint-indeling.js). Meet elke
    // groep in beide standen: smal (alleen pictogrammen) en met tekst. Een
    // groep die uit zichzelf compact is, heet met tekst 'ruim'.
    containerRef.classList.remove('ribbon-groups-icon-only');
    const isCompact = (n) => n.classList.contains('ribbon-group-compact') || n.classList.contains('ribbon-group-icon-only');
    const zetStand = (n, metTekst) => {
      n.classList.toggle('ribbon-group-ruim', metTekst && isCompact(n));
      n.classList.toggle('ribbon-group-smal', !metTekst && !isCompact(n));
    };
    for (const n of nodes) zetStand(n, true);
    const metTekst = nodes.map(n => n.offsetWidth);
    for (const n of nodes) zetStand(n, false);
    const smal = nodes.map(n => n.offsetWidth);
    // Een groep die de gebruiker inklapte (#1612) is een knop met een vaste
    // breedte; de inhoud van zijn uitklapmenu houdt altijd tekst.
    const ingeklapt = nodes.map(n => n.classList.contains('ribbon-group-collapsed'));
    const indeling = kiesLintIndeling(containerW, nodes.map((n, i) => ({ smal: smal[i], metTekst: metTekst[i], compact: isCompact(n) })));
    nodes.forEach((n, i) => zetStand(n, indeling.tekst[i] || ingeklapt[i]));
    setIconOnly(!indeling.tekst.some((tekst, i) => tekst || ingeklapt[i]));
    let total = 0;
    for (const n of nodes) total += n.offsetWidth;

    // Compute overflow cutoff on the decided (labelled or icon-only) widths.
    let cutoff;
    if (total <= containerW) {
      cutoff = nodes.length; // everything fits
    } else {
      // The "More" button grows with the interface size (#883).
      const reserve = containerRef.closest('.ribbon-eenregel')
        ? OVERFLOW_RESERVE_EENREGEL_PX * uiSchaalFactor() : OVERFLOW_RESERVE_PX * uiSchaalFactor();
      const budget = Math.max(0, containerW - reserve);
      let used = 0;
      cutoff = nodes.length;
      for (let i = 0; i < nodes.length; i++) {
        const w = nodes[i].offsetWidth;
        if (used + w > budget) { cutoff = i; break; }
        used += w;
      }
    }
    setOverflowStart(cutoff);
    // After updating, sync visibility / parenting.
    syncDom();
  };

  const scheduleMeasure = () => {
    if (rafId) return;
    rafId = requestAnimationFrame(() => {
      rafId = 0;
      measure();
    });
  };

  const onDocClick = (e) => {
    if (!open()) return;
    if (flyoutHostRef && flyoutHostRef.contains(e.target)) return;
    if (overflowBtnRef && overflowBtnRef.contains(e.target)) return;
    // The list of a border style select in the flyout sits in the body.
    if (e.target.closest?.('.line-style-list')) return;
    setOpen(false);
  };
  const onKey = (e) => {
    if (e.key === 'Escape' && open()) setOpen(false);
  };

  onMount(() => {
    const ro = new ResizeObserver(scheduleMeasure);
    if (containerRef) ro.observe(containerRef);
    const mo = new MutationObserver(() => {
      // syncDom verplaatst dezelfde groepen tussen lint en flyout. Op die
      // eigen mutaties opnieuw meten verplaatst het actieve invoerveld elke
      // frame en verbreekt de focus (#1579). Meet wel bij echte wijzigingen
      // in de opgeloste groepen, inclusief hun volgorde.
      const nodes = groupNodes();
      if (nodes.length !== measuredGroups.length
          || nodes.some((node, i) => node !== measuredGroups[i])) scheduleMeasure();
    });
    if (inlineHostRef) mo.observe(inlineHostRef, { childList: true });
    document.addEventListener('mousedown', onDocClick, true);
    document.addEventListener('keydown', onKey, true);
    // Keep the fixed-position flyout under the button when the layout shifts.
    window.addEventListener('resize', schedulePosition, true);
    window.addEventListener('scroll', schedulePosition, true);
    // Initial measure (after children mounted). The very first measure can run
    // before the layout has fully settled — before the UI font is applied and
    // before the icon-only widths have reflowed — which yields inflated group
    // widths and can wrongly push groups into the overflow flyout. Because the
    // container width does not change afterwards, the ResizeObserver never
    // re-fires, so that premature result would stick. Re-measure once the DOM
    // has painted (double rAF) and again once web fonts are ready, so any
    // early miscount self-corrects.
    //
    // The first measure runs in the next frame, not in a microtask: reading
    // layout here (or even reading document.fonts.ready) forced a full style
    // and layout pass in the middle of the startup task (#707). The frame
    // runs that layout anyway, before the first paint.
    let disposed = false;
    scheduleMeasure();
    requestAnimationFrame(() => requestAnimationFrame(() => { if (!disposed) measure(); }));
    const stopFonts = naLettertypen(() => { if (!disposed) measure(); });
    // Another interface size (#883): group widths change while the container
    // width may not. Measure after the labels have been shrunk again.
    const naSchaal = () => requestAnimationFrame(() => requestAnimationFrame(() => { if (!disposed) measure(); }));
    window.addEventListener(UI_SCHAAL_EVENT, naSchaal);
    onCleanup(() => {
      disposed = true;
      stopFonts();
      window.removeEventListener(UI_SCHAAL_EVENT, naSchaal);
      ro.disconnect();
      mo.disconnect();
      document.removeEventListener('mousedown', onDocClick, true);
      document.removeEventListener('keydown', onKey, true);
      window.removeEventListener('resize', schedulePosition, true);
      window.removeEventListener('scroll', schedulePosition, true);
      if (rafId) cancelAnimationFrame(rafId);
    });
  });

  // Een groep ingeklapt, verborgen of teruggezet (#1612): opnieuw verdelen.
  createEffect(() => {
    JSON.stringify(inrichting()?.ribbon);
    scheduleMeasure();
  });

  // Whenever open() / overflowStart() change, sync DOM placement and (if the
  // flyout is open) reposition it — its width depends on the groups that were
  // just moved in, so position after the DOM settles.
  createEffect(() => {
    open();
    overflowStart();
    syncDom();
    schedulePosition();
  });

  return (
    <div class="ribbon-groups ribbon-groups-adaptive" classList={{ 'ribbon-groups-icon-only': iconOnly() }} ref={containerRef}>
      <div class="ribbon-groups-inline" ref={inlineHostRef} style="display:contents;">
        {resolved()}
      </div>
      <Show when={overflowStart() < groupNodes().length}>
        <div class="ribbon-group ribbon-group-overflow" ref={overflowBtnRef}>
          <div class="ribbon-group-content">
            <button
              type="button"
              class={`ribbon-overflow-btn${open() ? ' open' : ''}`}
              title={moreLabel()}
              onClick={(e) => { e.stopPropagation(); setOpen(v => !v); }}
            >
              <span class="ribbon-overflow-btn-icon" aria-hidden="true">
                <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                  <circle cx="5" cy="12" r="1.6" />
                  <circle cx="12" cy="12" r="1.6" />
                  <circle cx="19" cy="12" r="1.6" />
                </svg>
              </span>
              <span class="ribbon-overflow-btn-label">{moreLabel()}</span>
              <span class="ribbon-overflow-btn-chevron" aria-hidden="true">
                <svg width="8" height="6" viewBox="0 0 8 6"><path d="M0 0 L4 5 L8 0 Z" fill="currentColor"/></svg>
              </span>
            </button>
          </div>
          <div class="ribbon-group-label">{moreLabel()}</div>
          <Show when={open()}>
            <div class="ribbon-overflow-flyout" ref={flyoutRef}>
              <div class="ribbon-overflow-flyout-inner" ref={flyoutHostRef}></div>
            </div>
          </Show>
        </div>
      </Show>
    </div>
  );
}
