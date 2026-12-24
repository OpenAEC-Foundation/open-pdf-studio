// Bewerken (Edit): de modify-gereedschappen (Inkorten, Verlengen, Uitlijnen, ...).
// Deze werken op bestaande geometrie of een geselecteerd object. De groep staat
// op het tabblad Tekenen en, in een kortere vorm, op het contextuele tabblad
// Opmaak (#1386): daar is de selectie al, en bleef het wisselen van tabblad
// de omweg. Eén definitie: dezelfde knoppen, dezelfde uitgeschakeld-regel.
import { Show } from 'solid-js';
import RibbonGroup from './RibbonGroup.jsx';
import RibbonButton from './RibbonButton.jsx';
import RibbonButtonStack from './RibbonButtonStack.jsx';
import { setTool } from '../../../tools/manager.js';
import { startOffsetTool } from '../../../tools/tools/offset-tool.js';
import { startExtendTool } from '../../../tools/tools/extend-tool.js';
import { startStretchTool } from '../../../tools/tools/stretch-tool.js';
import { startEnlargeTool } from '../../../tools/tools/enlarge-tool.js';
import { startFilletTool, startChamferTool } from '../../../tools/tools/corner-tools.js';
import { alignLeft } from '../../../annotations/alignment.js';
import { explodeSelection, joinSelection } from '../../../annotations/segment-ops.js';
import { state, noPdf } from '../../../core/state.js';
import { isPdfAReadOnly } from '../../../pdf/loader.js';
import { alignLeftIcon } from '../../data/ribbonIcons.js';
import { useTranslation } from '../../../i18n/useTranslation.js';

const trimIcon = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"><circle cx="6" cy="18" r="3"/><circle cx="18" cy="18" r="3"/><path d="M8 16 L20 4 M16 16 L4 4"/></svg>`;
const extendIcon = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M3 12h14M14 8l4 4-4 4M19 4v16" stroke-linecap="round"/></svg>`;
// Offset: two parallel lines with an arrow between them
const offsetIcon = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M3 7h18"/><path d="M3 17h18"/><path d="M12 7v10"/><path d="M9 14l3 3 3-3"/></svg>`;
const filletIcon = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M4 20 H 9.5 A 6.5 6.5 0 0 0 16 13.5 V 4"/><path d="M4 4 H 10.5 M20 20 H 13.5" stroke-dasharray="2 2" stroke-width="1"/></svg>`;
const chamferIcon = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M4 20 H 8 L 16 4 H 20"/><path d="M4 4 H 8 M20 20 H 16" stroke-dasharray="2 2" stroke-width="1"/></svg>`;
// Stretch: a solid box being pulled into a dashed box
const stretchIcon = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="8" width="7" height="9"/><rect x="14" y="8" width="7" height="9" stroke-dasharray="3 2"/><path d="M11 12.5h2.5"/><path d="M13 10.5l2 2-2 2"/></svg>`;
// Enlarge: small square growing into a big square
const enlargeIcon = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="14" width="6" height="6"/><rect x="15" y="3" width="6" height="6" stroke-dasharray="3 2"/><path d="M9.5 17.5L14 13"/><path d="M14 8.5v4.5h-4.5"/></svg>`;
// Split: a line divided at a mid node
const splitIcon = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M3 16 L11 16 M13 16 L21 16"/><path d="M12 10 L12 22" stroke-width="1"/><circle cx="12" cy="16" r="1.6" fill="currentColor"/></svg>`;
// Explode: a shape bursting into separate segments
const explodeIcon = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M4 4 L9 9 M20 4 L15 9 M4 20 L9 15 M20 20 L15 15"/><rect x="10" y="10" width="4" height="4"/></svg>`;
// Join: two segments merging into one at a node
const joinIcon = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M3 7 L12 12 L21 7"/><circle cx="12" cy="12" r="1.6" fill="currentColor"/></svg>`;
// Break: a line with a removed middle span (gap)
const breakIcon = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M3 12 L9 12 M15 12 L21 12"/><path d="M9 8 L9 16 M15 8 L15 16" stroke-width="1"/></svg>`;
// Lengthen: a line with a double arrow along its axis
const lengthenIcon = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M3 12 H21"/><path d="M6 9 L3 12 L6 15"/><path d="M18 9 L21 12 L18 15"/></svg>`;

// De knoppen die op het tabblad Opmaak staan (de meest gebruikte).
const KORT = new Set(['dr-trim', 'dr-extend', 'dr-offset', 'dr-enlarge', 'dr-align', 'dr-explode']);

/** @param {{ groupId: string, kort?: boolean }} props kort: alleen de meest gebruikte knoppen (tabblad Opmaak) */
export default function BewerkGroep(props) {
  const { t } = useTranslation('ribbon');
  const ro = () => noPdf() || isPdfAReadOnly();
  const toon = (id) => !props.kort || KORT.has(id);
  return (
        <RibbonGroup groupId={props.groupId} label={t('drawing.edit')}>
          <Show when={toon('dr-trim') || toon('dr-extend') || toon('dr-offset')}>
          <RibbonButtonStack>
            <Show when={toon('dr-trim')}>
            <RibbonButton size="small" id="dr-trim" title={t('drawing.trim')} icon={trimIcon} label={t('drawing.trim')}
              disabled={ro()} active={state.currentTool === 'trim'} onClick={() => setTool('trim')} />
            </Show>
            <Show when={toon('dr-extend')}>
            <RibbonButton size="small" id="dr-extend" title={t('drawing.extend')} icon={extendIcon} label={t('drawing.extend')}
              disabled={ro()} active={state.currentTool === 'extend'} onClick={() => startExtendTool()} />
            </Show>
            <Show when={toon('dr-offset')}>
            <RibbonButton size="small" id="dr-offset" title={t('drawing.offset')} icon={offsetIcon} label={t('drawing.offset')}
              disabled={ro()} active={state.currentTool === 'offset'} onClick={() => startOffsetTool()} />
            </Show>
          </RibbonButtonStack>
          </Show>
          <Show when={toon('dr-fillet') || toon('dr-chamfer') || toon('dr-stretch')}>
          <RibbonButtonStack>
            <Show when={toon('dr-fillet')}>
            <RibbonButton size="small" id="dr-fillet" title={t('drawing.fillet')} icon={filletIcon} label={t('drawing.fillet')}
              disabled={ro()} active={state.currentTool === 'fillet'} onClick={() => startFilletTool()} />
            </Show>
            <Show when={toon('dr-chamfer')}>
            <RibbonButton size="small" id="dr-chamfer" title={t('drawing.chamfer')} icon={chamferIcon} label={t('drawing.chamfer')}
              disabled={ro()} active={state.currentTool === 'chamfer'} onClick={() => startChamferTool()} />
            </Show>
            <Show when={toon('dr-stretch')}>
            <RibbonButton size="small" id="dr-stretch" title={t('drawing.stretch')} icon={stretchIcon} label={t('drawing.stretch')}
              disabled={ro()} active={state.currentTool === 'stretch'} onClick={() => startStretchTool()} />
            </Show>
          </RibbonButtonStack>
          </Show>
          <Show when={toon('dr-enlarge')}>
          <RibbonButtonStack>
            {/* Vergroten/verkleinen (CAD-stijl schalen) rond een basispunt */}
            <Show when={toon('dr-enlarge')}>
            <RibbonButton size="small" id="dr-enlarge" title={t('drawing.enlarge')} icon={enlargeIcon} label={t('drawing.enlarge')}
              disabled={ro()} active={state.currentTool === 'enlarge'} onClick={() => startEnlargeTool()} />
            </Show>
          </RibbonButtonStack>
          </Show>
          <Show when={toon('dr-split') || toon('dr-align') || toon('dr-explode')}>
          <RibbonButtonStack>
            <Show when={toon('dr-split')}>
            <RibbonButton size="small" id="dr-split" title={t('drawing.split')} icon={splitIcon} label={t('drawing.split')}
              disabled={ro()} active={state.currentTool === 'split'} onClick={() => setTool('split')} />
            </Show>
            <Show when={toon('dr-align')}>
            <RibbonButton size="small" id="dr-align" title={t('arrange.alignLeft')} icon={alignLeftIcon} label={t('drawing.align')}
              disabled={ro()} onClick={() => alignLeft()} />
            </Show>
            <Show when={toon('dr-explode')}>
            <RibbonButton size="small" id="dr-explode" title={t('drawing.explode')} icon={explodeIcon} label={t('drawing.explode')}
              disabled={ro()} onClick={() => explodeSelection()} />
            </Show>
          </RibbonButtonStack>
          </Show>
          <Show when={toon('dr-break') || toon('dr-join') || toon('dr-lengthen')}>
          <RibbonButtonStack>
            <Show when={toon('dr-break')}>
            <RibbonButton size="small" id="dr-break" title={t('drawing.break')} icon={breakIcon} label={t('drawing.break')}
              disabled={ro()} active={state.currentTool === 'break'} onClick={() => setTool('break')} />
            </Show>
            <Show when={toon('dr-join')}>
            <RibbonButton size="small" id="dr-join" title={t('drawing.join')} icon={joinIcon} label={t('drawing.join')}
              disabled={ro()} onClick={() => joinSelection()} />
            </Show>
            <Show when={toon('dr-lengthen')}>
            <RibbonButton size="small" id="dr-lengthen" title={t('drawing.lengthen')} icon={lengthenIcon} label={t('drawing.lengthen')}
              disabled={ro()} active={state.currentTool === 'lengthen'} onClick={() => setTool('lengthen')} />
            </Show>
          </RibbonButtonStack>
          </Show>
        </RibbonGroup>
  );
}
