import { state, getActiveDocument } from '../../core/state.js';
import i18next from '../../i18n/config.js';
import { updateStatusMessage, clearStatusMessage } from '../../ui/chrome/status-bar.js';

let generatie = 0, bezig = false, bericht = null;
function meld(key) {
  bericht = i18next.t(`drawing.${key}`, { ns: 'ribbon' });
  updateStatusMessage(bericht, 10000);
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
      meld(r.ok ? 'roomHint' : r.reason === 'scale' ? 'roomNoScale' : 'roomNoEnclosure');
    } catch (e) {
      console.error('[room] placement failed', e);
      if (geldig()) meld('roomNoEnclosure');
    } finally { bezig = false; }
  },
  onEscape() { return false; },
  onDeactivate() { generatie++; if (bericht) clearStatusMessage(bericht); bericht = null; },
};
