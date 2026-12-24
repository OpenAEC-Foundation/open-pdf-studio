import { createEffect, createSignal, onCleanup, Show } from 'solid-js';
import { standVanGroep } from '../../stores/interfaceLayoutStore.js';
import { volgPopup } from './ribbon-popup.js';

const STANDAARD_ICOON = '<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"><rect x="4" y="4" width="7" height="7"/><rect x="13" y="4" width="7" height="7"/><rect x="4" y="13" width="7" height="7"/><rect x="13" y="13" width="7" height="7"/></svg>';

/**
 * Een groep in het lint. De gebruiker kan een groep met een `groupId`
 * inklappen tot één knop met een uitklapmenu, of verbergen (#1612, contextmenu
 * op de groep). De knoppen van de groep blijven in beide gevallen in de DOM:
 * sneltoetsen, het tekenpalet en de MCP-brug klikken ze op hun id.
 *
 * `name`: de naam van een groep zonder opschrift, voor de knop en het menu.
 *
 * @param {{ groupId?: string, label?: string, name?: string, wide?: boolean, compact?: boolean, iconOnly?: boolean }} props
 */
export default function RibbonGroup(props) {
  const stand = () => (props.groupId ? standVanGroep(props.groupId) : 'full');
  const ingeklapt = () => stand() === 'collapsed';
  const naam = () => props.label || props.name || '';
  const [open, setOpen] = createSignal(false);
  const [icoon, setIcoon] = createSignal('');
  let groepEl;
  let knopEl;
  let inhoudEl;
  volgPopup(() => inhoudEl, () => knopEl, () => ingeklapt() && open());

  createEffect(() => {
    if (!ingeklapt()) { setOpen(false); return; }
    // Het pictogram van de eerste knop herkent de gebruiker het snelst.
    setIcoon(inhoudEl?.querySelector('.ribbon-btn-icon svg, .ribbon-row-btn svg')?.outerHTML || STANDAARD_ICOON);
  });

  createEffect(() => {
    if (!open()) return;
    const buiten = (e) => { if (!groepEl?.contains(e.target)) setOpen(false); };
    const toets = (e) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('mousedown', buiten, true);
    document.addEventListener('keydown', toets, true);
    onCleanup(() => {
      document.removeEventListener('mousedown', buiten, true);
      document.removeEventListener('keydown', toets, true);
    });
  });

  // Een gereedschap of opdracht kiezen sluit het menu; schakelaars en knoppen
  // met een eigen menu laten het open.
  const naKlik = (e) => {
    if (!ingeklapt()) return;
    const knop = e.target.closest?.('.ribbon-btn');
    if (knop && !knop.disabled && !knop.matches('[aria-pressed], [aria-haspopup], .ribbon-color-btn')) setOpen(false);
  };

  return (
    <div ref={groepEl} data-group={props.groupId} data-group-name={naam()}
      class={`ribbon-group${props.wide ? ' ribbon-group-wide' : ''}${props.compact ? ' ribbon-group-compact' : ''}${props.iconOnly ? ' ribbon-group-icon-only' : ''}`}
      classList={{ 'ribbon-group-hidden': stand() === 'hidden', 'ribbon-group-collapsed': ingeklapt(), 'ribbon-group-open': ingeklapt() && open() }}>
      <Show when={ingeklapt()}>
        <button type="button" class="ribbon-group-toggle" ref={knopEl} title={naam()}
          aria-expanded={open() ? 'true' : 'false'} onClick={() => setOpen((v) => !v)}>
          <span class="ribbon-group-toggle-icon" innerHTML={icoon()} aria-hidden="true" />
          <span class="ribbon-group-toggle-label">{naam()}</span>
          <svg class="ribbon-group-toggle-arrow" width="8" height="6" viewBox="0 0 8 6" aria-hidden="true"><path d="M0 0 L4 5 L8 0 Z" fill="currentColor"/></svg>
        </button>
      </Show>
      <div class="ribbon-group-content" ref={inhoudEl} onClick={naKlik}>
        {props.children}
      </div>
      <div class="ribbon-group-label">{props.label || ''}</div>
    </div>
  );
}
