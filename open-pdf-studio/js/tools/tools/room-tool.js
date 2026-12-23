import { state, getActiveDocument } from '../../core/state.js';
import i18next from '../../i18n/config.js';
import { updateStatusMessage, clearStatusMessage } from '../../ui/chrome/status-bar.js';
import { toonRuimteGaten, wisRuimteGaten } from './ruimte-gat-overlay.js';

let generatie = 0, bezig = false, bericht = null;
function meld(key, waarden) {
  bericht = i18next.t(`drawing.${key}`, { ns: 'ribbon', ...waarden });
  updateStatusMessage(bericht, 10000);
}

// Message and mark for a click without a room (#1610).
function meldUitkomst(doc, page, r) {
  const d = r.diagnose;
  const maat = (mm) => (d.imperiaal ? `${(mm / 25.4).toFixed(2)}"` : `${mm < 10 ? Math.round(mm * 10) / 10 : Math.round(mm)} mm`);
  wisRuimteGaten();
  if (r.ok) meld('roomHint');
  else if (r.reason === 'scale') meld('roomNoScale');
  else if (d?.reden === 'geenWanden') meld('roomNoWalls');
  else if (d?.reden === 'opWand') meld('roomOnWall');
  else if (d?.gaten?.length) {
    toonRuimteGaten(doc, page, d.gaten.map((g) => ({ ...g, tekst: maat(g.mm) })));
    const gap = d.gaten.map((g) => maat(g.mm)).join(', ');
    meld(d.reden === 'gat' ? 'roomGap' : 'roomOpenEnds', { gap, interpolation: { escapeValue: false } });
  } else meld('roomNoEnclosure');
}

export const roomTool = {
  name: 'room', cursor: 'crosshair',
  onActivate() { generatie++; meld('roomHint'); },
  async onPointerDown(ctx, e) {
    if (e.button !== 0 || bezig) return;
    const doc = getActiveDocument(), eigen = generatie;
    const page = ctx.pageNum || doc?.currentPage || 1;
    const punt = { x: ctx.x, y: ctx.y };
    const loadId = doc?._annotationLoadId;
    const geldig = () => generatie === eigen && state.currentTool === 'room' && getActiveDocument() === doc && doc?._annotationLoadId === loadId;
    bezig = true;
    try {
      const { plaatsRuimte } = await import('../../plattegrond/ruimte-app.js');
      if (!geldig()) return;
      const r = await plaatsRuimte(doc, page, punt, geldig);
      if (!geldig() || r.reason === 'stale') return;
      meldUitkomst(doc, page, r);
      ctx.redraw?.();
    } catch (e) {
      console.error('[room] placement failed', e);
      if (geldig()) meld('roomNoEnclosure');
    } finally { bezig = false; }
  },
  onEscape() { return false; },
  onDeactivate() { generatie++; if (bericht) clearStatusMessage(bericht); bericht = null; },
};
