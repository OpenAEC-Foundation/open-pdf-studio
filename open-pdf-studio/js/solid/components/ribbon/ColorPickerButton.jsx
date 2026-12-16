import { createSignal, createEffect, onMount, onCleanup, For } from 'solid-js';
import { PALETTE_COLUMNS } from '../../../core/kleurpalet.js';
import FavorieteKleuren from '../FavorieteKleuren.jsx';
import { favorites } from '../../stores/favorieteKleurenStore.js';
import { autoShrinkLabel } from './autoShrinkLabel.js';
import { metAfbreekpunten } from './afbreken.js';
import { language } from '../../../i18n/useTranslation.js';

export default function ColorPickerButton(props) {
  const [open, setOpen] = createSignal(false);
  let wrapperRef;
  let btnRef;
  let dropdownRef;
  let hiddenInput;
  let iconEl;

  // Het pictogram toont de huidige kleur; bij een nieuwe kleur opnieuw zetten
  // (eerder alleen bij het aanmaken, waardoor de kleurbalk achterliep).
  createEffect(() => {
    const svg = props.iconSvg;
    if (iconEl && svg) iconEl.innerHTML = svg;
  });

  onMount(() => {
    const handler = (e) => {
      if (wrapperRef && !wrapperRef.contains(e.target) && dropdownRef && !dropdownRef.contains(e.target)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', handler);
    onCleanup(() => document.removeEventListener('mousedown', handler));
  });

  // The ribbon tab's adaptive-groups container clips overflow (needed for
  // its own "More" button — see AdaptiveGroups.jsx), which was silently
  // cutting the bottom rows off this dropdown whenever the palette didn't
  // fit inside the ribbon strip's remaining height. position:fixed escapes
  // that clip entirely; same fix already used for the overflow flyout.
  function reposition() {
    if (!dropdownRef || !btnRef) return;
    const btn = btnRef.getBoundingClientRect();
    dropdownRef.style.left = '0px';
    dropdownRef.style.top = '-9999px';
    const dw = dropdownRef.offsetWidth;
    const dh = dropdownRef.offsetHeight;
    let left = Math.round(btn.left);
    left = Math.max(4, Math.min(left, window.innerWidth - dw - 4));
    let top = Math.round(btn.bottom);
    if (top + dh > window.innerHeight - 4) top = Math.max(4, Math.round(btn.top) - dh);
    dropdownRef.style.left = left + 'px';
    dropdownRef.style.top = top + 'px';
  }

  createEffect(() => {
    if (open()) {
      // Layout on the just-shown dropdown needs a frame before its real
      // offsetWidth/Height are available to measure against.
      requestAnimationFrame(reposition);
    }
  });

  // A favorite added or deleted while the dropdown is open changes its height.
  createEffect(() => {
    favorites();
    if (open()) requestAnimationFrame(reposition);
  });

  onMount(() => {
    const onScrollOrResize = () => { if (open()) reposition(); };
    window.addEventListener('resize', onScrollOrResize);
    window.addEventListener('scroll', onScrollOrResize, true);
    onCleanup(() => {
      window.removeEventListener('resize', onScrollOrResize);
      window.removeEventListener('scroll', onScrollOrResize, true);
    });
  });

  return (
    <div class="ribbon-color-picker-wrapper" ref={wrapperRef}>
      <button
        class="ribbon-btn medium ribbon-color-btn"
        id={props.id}
        title={props.title}
        ref={btnRef}
        disabled={!!props.disabled}
        onClick={(e) => { e.stopPropagation(); if (!props.disabled) setOpen(!open()); }}
      >
        <div class="ribbon-btn-icon" ref={el => { iconEl = el; if (props.iconSvg) el.innerHTML = props.iconSvg; }}></div>
        <span class="ribbon-btn-label" ref={el => autoShrinkLabel(el)}>{metAfbreekpunten(props.label, language())}</span>
        <svg class="ribbon-color-dd-arrow" viewBox="0 0 8 5"><path d="M0 0l4 4 4-4z" fill="currentColor"/></svg>
      </button>
      <div class={`ribbon-color-dropdown${open() ? ' show' : ''}`} id={props.dropdownId} ref={dropdownRef}>
        <div class="ribbon-color-palette" id={props.paletteId}>
          <For each={PALETTE_COLUMNS}>
            {(columnColors) => (
              <div class="color-column">
                <For each={columnColors}>
                  {(color) => (
                    <div
                      class="color-swatch"
                      style={{ 'background-color': color }}
                      title={color}
                      onClick={(e) => {
                        e.stopPropagation();
                        props.onColorSelect?.(color);
                        setOpen(false);
                      }}
                    />
                  )}
                </For>
              </div>
            )}
          </For>
        </div>
        <FavorieteKleuren
          current={() => props.currentColor}
          onPick={(color) => { props.onColorSelect?.(color); setOpen(false); }}
        />
        <div class="ribbon-color-dropdown-actions">
          {props.showNoneButton && (
            <button
              class="ribbon-color-none-btn"
              onClick={(e) => {
                e.stopPropagation();
                props.onNone?.();
                setOpen(false);
              }}
            >
              {props.noneLabel || 'No Fill'}
            </button>
          )}
          <button
            class="ribbon-color-custom-btn"
            onClick={(e) => {
              e.stopPropagation();
              if (hiddenInput) {
                hiddenInput.value = props.currentColor || '#ffffff';
                hiddenInput.click();
              }
              setOpen(false);
            }}
          >
            Custom...
          </button>
        </div>
      </div>
      <input
        ref={hiddenInput}
        type="color"
        style="position:absolute;width:0;height:0;opacity:0;pointer-events:none;"
        onInput={(e) => props.onCustom?.(e.target.value)}
      />
    </div>
  );
}
