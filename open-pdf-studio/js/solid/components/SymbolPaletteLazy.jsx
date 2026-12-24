// The symbol palette and its settings, loaded when they are first shown: they
// are closed at startup for most people and need not be in the entry chunk.
import { lazy, Show } from 'solid-js';
import {
  symbolPaletteVisible, setSymbolPaletteVisible, symbolPaletteMode,
  saveSymbolPaletteState, settingsOpen,
} from '../stores/symbolStore.js';
import { registerPaletteDock, unregisterPaletteDock } from '../stores/paletteOrder.js';

const part = (name) => lazy(() => import('./SymbolPalette.jsx').then((m) => ({ default: m[name] })));
const Docked = part('DockedSymbolPalette');
const Floating = part('FloatingSymbolPalette');
const Settings = part('SymbolSettingsDialog');

export function DockedSymbolPalette(props) {
  return (
    <Show when={symbolPaletteVisible() && symbolPaletteMode() === `docked-${props.side}`}>
      <Docked side={props.side} />
    </Show>
  );
}

export function FloatingSymbolPalette() {
  return <Show when={symbolPaletteVisible() && symbolPaletteMode() === 'float'}><Floating /></Show>;
}

export function SymbolSettingsDialog() {
  return <Show when={settingsOpen()}><Settings /></Show>;
}

export function toggleSymbolPalette() {
  const willBeVisible = !symbolPaletteVisible();
  setSymbolPaletteVisible(willBeVisible);
  const mode = symbolPaletteMode();
  if (willBeVisible && mode.startsWith('docked-')) {
    registerPaletteDock('symbols', mode.replace('docked-', ''));
  } else {
    unregisterPaletteDock('symbols');
  }
  saveSymbolPaletteState();
}
