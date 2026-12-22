// De lengte-invoer weer op het laatste punt zetten nadat Ctrl+Z of Ctrl+Y de
// punten van een tekening in aanbouw veranderde (#1599).
import { state } from '../core/state.js';
import {
  enterTypeLengthMode, exitTypeLengthMode, setTypeLengthStart, typeLengthActive,
} from './type-length-input.js';

export function herarmeerLengteInvoer(punten, commit) {
  const laatste = punten?.[punten.length - 1];
  if (!laatste) {
    exitTypeLengthMode();
    state._typeLengthCommit = null;
    return;
  }
  if (typeLengthActive()) setTypeLengthStart(laatste.x, laatste.y);
  else enterTypeLengthMode(laatste.x, laatste.y);
  state._typeLengthCommit = commit;
}
