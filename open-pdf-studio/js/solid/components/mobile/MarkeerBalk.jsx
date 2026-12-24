import { For, Show } from 'solid-js';
import { useTranslation } from '../../../i18n/useTranslation.js';
import { state } from '../../../core/state.js';
import { savePreferences } from '../../../core/preferences.js';
import { setTool } from '../../../tools/manager.js';
import {
  BREEDTES, KLEUREN, MARKEER_GEREEDSCHAPPEN, huidigePen, kiesPen, stijlSleutels,
} from '../../../mobile/markeerstijl.js';
import { BalkKnop, SchuifRij } from './MobieleWerkbalk.jsx';
import MobielIcoon from './MobielIcoon.jsx';

// De markeerstand (#1501): een eigen balk met gereedschappen, en daarboven de
// kleur en lijnbreedte van het gekozen gereedschap. Kleur en breedte zijn de
// voorkeuren van het gereedschap zelf, dus elk houdt de zijne.
export default function MarkeerBalk(props) {
  const { t } = useTranslation('common');
  const label = (l) => { const [ns, sleutel] = l.split(':'); return t(sleutel, { ns }); };

  const actief = () => (state.currentTool === 'draw'
    ? huidigePen(state.preferences)
    : MARKEER_GEREEDSCHAPPEN.find((g) => g.tool === state.currentTool)?.id);
  const sleutels = () => stijlSleutels(actief());
  const kleur = () => String(state.preferences[sleutels().kleur] || '').toUpperCase();

  function kies(g) {
    if (g.tool === 'draw') { kiesPen(state.preferences, g.id); savePreferences(); }
    setTool(g.tool);
  }
  function zet(sleutel, waarde) {
    state.preferences[sleutel] = waarde;
    savePreferences();
  }

  return (
    <>
      <Show when={sleutels().kleur}>
        <SchuifRij>
          <For each={KLEUREN}>
            {(k) => (
              <button
                class="mobile-swatch"
                classList={{ active: kleur() === k.toUpperCase() }}
                aria-pressed={kleur() === k.toUpperCase()}
                aria-label={k}
                onClick={() => zet(sleutels().kleur, k)}
              ><span style={{ background: k }} /></button>
            )}
          </For>
          <input
            type="color"
            class="mobile-swatch-custom"
            aria-label={t('bookmark.color', { ns: 'context' })}
            title={t('bookmark.color', { ns: 'context' })}
            value={state.preferences[sleutels().kleur] || '#ff0000'}
            onInput={(e) => zet(sleutels().kleur, e.currentTarget.value)}
          />
          <Show when={sleutels().breedte}>
            <span class="mobile-toolbar-separator" />
            <For each={BREEDTES[actief()]}>
              {(b) => (
                <button
                  class="mobile-width"
                  classList={{ active: state.preferences[sleutels().breedte] === b }}
                  aria-pressed={state.preferences[sleutels().breedte] === b}
                  aria-label={`${t('format.lineWidth', { ns: 'ribbon' })} ${b}`}
                  onClick={() => zet(sleutels().breedte, b)}
                ><span style={{ height: `${Math.min(20, Math.max(1, b))}px` }} /></button>
              )}
            </For>
          </Show>
          <Show when={state.currentTool === 'draw'}>
            <span class="mobile-toolbar-separator" />
            <label class="mobile-pen-only">
              <input
                type="checkbox"
                checked={!!state.preferences.drawPenOnly}
                onChange={(e) => zet('drawPenOnly', e.currentTarget.checked)}
              />
              <span>{t('drawing.penOnly', { ns: 'preferences' })}</span>
            </label>
          </Show>
        </SchuifRij>
      </Show>
      <div class="mobile-markup-row">
        <SchuifRij>
          <For each={MARKEER_GEREEDSCHAPPEN}>
            {(g) => <BalkKnop k={{ id: g.id, label: () => label(g.label), icoon: g.id, aan: () => actief() === g.id, doe: () => kies(g) }} />}
          </For>
          <span class="mobile-toolbar-separator" />
          <For each={props.stappen}>{(k) => <BalkKnop k={k} />}</For>
        </SchuifRij>
        <button class="mobile-done" data-knop="markup-done" onClick={props.onKlaar}>
          <MobielIcoon naam="klaar" maat={20} />
          <span>{t('wizard.done', { ns: 'properties' })}</span>
        </button>
      </div>
    </>
  );
}
