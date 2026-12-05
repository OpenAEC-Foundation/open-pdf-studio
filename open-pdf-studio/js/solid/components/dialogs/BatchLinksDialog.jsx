import { createSignal, For, Index, Show } from 'solid-js';
import Dialog from '../Dialog.jsx';
import { openDialog, closeDialog } from '../../stores/dialogStore.js';
import { useTranslation } from '../../../i18n/useTranslation.js';
import { getActiveDocument } from '../../../core/state.js';
import { paginasUitBereik } from '../../../batch-links/batch-links-model.js';

// Batch links (#1324): search the text of many pages for terms such as sheet
// numbers, optionally only inside areas of the sheet, and turn every hit into
// a link to the page the term stands for, all in one go and one undo step.
//
// The state lives at module level: the dialog closes while the user drags an
// area on the page and comes back afterwards with everything still filled in.
export const DIALOOG = 'batch-links';

const [bereik, setBereik] = createSignal('');
const [alles, setAlles] = createSignal(true);
const [gebieden, setGebieden] = createSignal([]); // [{ n, page, gebied }]
const [rijen, setRijen] = createSignal([]);       // [{ term, page }]
const [zelfOverslaan, setZelfOverslaan] = createSignal(true);
const [oudeVerwijderen, setOudeVerwijderen] = createSignal(true);
const [bestaandeOverslaan, setBestaandeOverslaan] = createSignal(true);
const [voortgang, setVoortgang] = createSignal(null);
const [plan, setPlan] = createSignal(null);
const [melding, setMelding] = createSignal('');
const [fout, setFout] = createSignal('');
let docId = null;
let volgendeN = 1;
let afgebroken = false;

function begin(doc) {
  if ((doc?.id ?? null) === docId) return;
  docId = doc?.id ?? null;
  afgebroken = true;
  setBereik('');
  setAlles(true);
  setGebieden([]);
  setRijen([]);
  setVoortgang(null);
  setPlan(null);
  setMelding('');
  setFout('');
  volgendeN = 1;
}

const app = () => import('../../../batch-links/batch-links-app.js');
const rond = (n) => String(Math.round(n));
const gebiedTekst = (g) => `${rond(g.left)}, ${rond(g.bottom)} – ${rond(g.right)}, ${rond(g.top)}`;

export default function BatchLinksDialog() {
  const { t } = useTranslation('dialogs');
  const { t: tc } = useTranslation('common');
  const tx = (key, opts) => t(`batchLinks.${key}`, opts);

  begin(getActiveDocument());

  const doc = () => {
    const d = getActiveDocument();
    return d?.pdfDoc && (d.id ?? null) === docId ? d : null;
  };
  const aantal = () => doc()?.pdfDoc?.numPages || 0;
  const bezig = () => !!voortgang();
  const sluit = () => {
    afgebroken = true;
    closeDialog(DIALOOG);
  };
  // Every change to the input makes the preview stale.
  const wijzig = (fn) => (...args) => {
    fn(...args);
    setPlan(null);
    setMelding('');
    setFout('');
  };

  // The dialog steps aside while the user drags an area, and comes back
  // before the area is used (so a long read shows its progress).
  async function kies(hint, verwerk) {
    closeDialog(DIALOOG);
    const d = getActiveDocument();
    let keuze = null;
    try {
      if (d?.pdfDoc && (d.id ?? null) === docId) keuze = await (await app()).kiesGebied(d, hint);
    } catch (e) {
      console.warn('[batch links] area not picked:', e);
    }
    openDialog(DIALOOG);
    const nu = getActiveDocument();
    if (!keuze || !nu?.pdfDoc || (nu.id ?? null) !== docId) return;
    try {
      await verwerk(keuze, nu);
    } catch (e) {
      setFout(String(e?.message || e));
    }
  }

  const voegGebiedToe = () => kies(tx('pickAreaHint'), async (keuze) => {
    setGebieden((gs) => [...gs, { n: volgendeN++, page: keuze.page, gebied: keuze.gebied }]);
    setPlan(null);
    setMelding('');
  });

  const detecteer = () => kies(tx('pickSheetHint'), async (keuze, d) => {
    afgebroken = false;
    setVoortgang({ klaar: 0, totaal: d.pdfDoc.numPages });
    try {
      const uit = await (await app()).detecteerBladnummers(d, keuze.gebied, {
        isAfgebroken: () => afgebroken,
        bijVoortgang: (klaar, totaal) => setVoortgang({ klaar, totaal }),
      });
      setRijen(uit.rijen.map((r) => ({ term: r.term, page: String(r.page) })));
      setPlan(null);
      setFout('');
      setMelding([
        tx('detected', { n: uit.rijen.length }),
        uit.zonder.length ? tx('detectedNone', { pages: uit.zonder.join(', ') }) : '',
        uit.dubbel.length ? tx('duplicates', { terms: uit.dubbel.join(', ') }) : '',
      ].filter(Boolean).join(' '));
    } finally {
      setVoortgang(null);
    }
  });

  const uitLabels = wijzig(async () => {
    const d = doc();
    if (!d) return;
    const uit = (await app()).bestemmingenUitLabels(d);
    setRijen(uit.rijen.map((r) => ({ term: r.term, page: String(r.page) })));
    if (!uit.rijen.length) setFout(tx('noLabels'));
  });

  const zetRij = (i, veld, waarde) => {
    setRijen((rs) => rs.map((r, k) => (k === i ? { ...r, [veld]: waarde } : r)));
    setPlan(null);
    setMelding('');
  };

  function opties() {
    const d = doc();
    const paginas = alles() ? paginasUitBereik('', aantal()) : paginasUitBereik(bereik(), aantal());
    if (!paginas) return { fout: tx('invalidRange', { n: aantal() }) };
    if (!d) return { fout: tx('noDocument') };
    return {
      d,
      opties: {
        paginas,
        gebieden: gebieden().map((g) => g.gebied),
        rijen: rijen().map((r) => ({ term: r.term, page: r.page === '' ? '' : Number(r.page) })),
        zelfOverslaan: zelfOverslaan(),
        oudeVerwijderen: oudeVerwijderen(),
        bestaandeOverslaan: bestaandeOverslaan(),
      },
    };
  }

  async function maakPlan() {
    const o = opties();
    if (o.fout) {
      setFout(o.fout);
      return null;
    }
    afgebroken = false;
    setFout('');
    setVoortgang({ klaar: 0, totaal: o.opties.paginas.length });
    try {
      const p = await (await app()).planBatchLinks(o.d, o.opties, {
        isAfgebroken: () => afgebroken,
        bijVoortgang: (klaar, totaal) => setVoortgang({ klaar, totaal }),
      });
      if (afgebroken) return null;
      setPlan(p);
      return { d: o.d, plan: p };
    } catch (e) {
      setFout(String(e?.message || e));
      return null;
    } finally {
      setVoortgang(null);
    }
  }

  async function voorbeeld() {
    setMelding('');
    await maakPlan();
  }

  async function maak() {
    setMelding('');
    const uit = await maakPlan();
    if (!uit) return;
    if (!uit.plan.links.length && !(oudeVerwijderen() && uit.plan.oud)) {
      setFout(tx('nothingToDo'));
      return;
    }
    try {
      const r = await (await app()).pasBatchLinksToe(uit.d, uit.plan, { oudeVerwijderen: oudeVerwijderen() });
      setPlan(null);
      setMelding(tx('done', { added: r.added, removed: r.removed }));
    } catch (e) {
      setFout(e?.message === 'DOCUMENT_CHANGED' ? tx('noDocument') : String(e?.message || e));
    }
  }

  const samenvatting = () => {
    const p = plan();
    if (!p) return '';
    const delen = [tx('previewCount', { n: p.links.length, pages: p.paginasMetTreffers, terms: p.termen })];
    if (p.zelf) delen.push(tx('previewSelf', { n: p.zelf }));
    if (p.bezet) delen.push(tx('previewCovered', { n: p.bezet }));
    if (p.oud && oudeVerwijderen()) delen.push(tx('previewOld', { n: p.oud }));
    if (p.dubbel.length) delen.push(tx('duplicates', { terms: p.dubbel.join(', ') }));
    if (p.ongeldig) delen.push(tx('previewInvalid', { n: p.ongeldig }));
    if (p.teVeel) delen.push(tx('previewTooMany'));
    return delen.join(' ');
  };

  const footer = (
    <div class="message-dialog-footer">
      <button class="pref-btn pref-btn-primary" id="batch-links-create" disabled={bezig() || !doc()} onClick={maak}>{tx('create')}</button>
      <button class="pref-btn pref-btn-secondary" onClick={sluit}>{tc('close')}</button>
    </div>
  );

  const kruis = <svg width="8" height="8" viewBox="0 0 10 10"><line x1="0" y1="0" x2="10" y2="10" stroke="currentColor" stroke-width="1.4"/><line x1="10" y1="0" x2="0" y2="10" stroke="currentColor" stroke-width="1.4"/></svg>;

  return (
    <Dialog
      title={tx('title')}
      dialogClass="page-labels-dialog batch-links-dialog"
      bodyClass="page-labels-body"
      onClose={sluit}
      footer={footer}
    >
      <div class="page-labels-intro">{tx('intro')}</div>

      <fieldset class="link-dialog-group">
        <legend>{tx('pages')}</legend>
        <label class="page-labels-check">
          <input type="radio" name="batch-links-pages" checked={alles()} onChange={wijzig(() => setAlles(true))} />
          {tx('allPages', { n: aantal() })}
        </label>
        <div class="page-labels-row">
          <label class="page-labels-check">
            <input type="radio" name="batch-links-pages" checked={!alles()} onChange={wijzig(() => setAlles(false))} />
            {tx('range')}
          </label>
          <input id="batch-links-range" class="page-labels-field" type="text" spellcheck={false} value={bereik()}
            placeholder="1-3, 5" disabled={alles()} onInput={wijzig((e) => setBereik(e.currentTarget.value))} />
        </div>
      </fieldset>

      <fieldset class="link-dialog-group">
        <legend>{tx('areas')}</legend>
        <Show when={gebieden().length} fallback={<div class="page-labels-legend">{tx('noAreas')}</div>}>
          <div class="page-labels-regions">
            <For each={gebieden()}>
              {(g) => (
                <div class="page-labels-region">
                  <span class="page-labels-sample">{gebiedTekst(g.gebied)}</span>
                  <span class="page-labels-region-page">{tx('drawnOnPage', { page: g.page })}</span>
                  <button class="page-labels-remove" title={tc('delete')}
                    onClick={wijzig(() => setGebieden((gs) => gs.filter((x) => x.n !== g.n)))}>{kruis}</button>
                </div>
              )}
            </For>
          </div>
        </Show>
        <div class="page-labels-actions">
          <button class="pref-btn" id="batch-links-add-area" disabled={bezig() || !doc()} onClick={voegGebiedToe}>{tx('addArea')}</button>
        </div>
      </fieldset>

      <fieldset class="link-dialog-group">
        <legend>{tx('terms')}</legend>
        <div class="page-labels-actions">
          <button class="pref-btn" id="batch-links-detect" disabled={bezig() || !doc()} onClick={detecteer}>{tx('detect')}</button>
          <button class="pref-btn" disabled={bezig() || !doc()} onClick={uitLabels}>{tx('fromLabels')}</button>
          <button class="pref-btn" disabled={bezig()} onClick={wijzig(() => setRijen((rs) => [...rs, { term: '', page: '' }]))}>{tx('addRow')}</button>
          <button class="pref-btn" disabled={bezig() || !rijen().length} onClick={wijzig(() => setRijen([]))}>{tx('clearRows')}</button>
        </div>
        <Show when={rijen().length} fallback={<div class="page-labels-legend">{tx('noTerms')}</div>}>
          <div class="page-labels-table-wrap">
            <table class="page-labels-table batch-links-table">
              <thead>
                <tr>
                  <th>{tx('term')}</th>
                  <th class="batch-links-col-page">{tx('destination')}</th>
                  <th class="batch-links-col-remove"></th>
                </tr>
              </thead>
              <tbody>
                <Index each={rijen()}>
                  {(rij, i) => (
                    <tr>
                      <td><input type="text" spellcheck={false} value={rij().term} aria-label={tx('term')}
                        onInput={(e) => zetRij(i, 'term', e.currentTarget.value)} /></td>
                      <td class="batch-links-col-page"><input type="text" inputmode="numeric" spellcheck={false} value={rij().page}
                        aria-label={tx('destination')} onInput={(e) => zetRij(i, 'page', e.currentTarget.value.trim())} /></td>
                      <td class="batch-links-col-remove">
                        <button class="page-labels-remove" title={tc('delete')}
                          onClick={wijzig(() => setRijen((rs) => rs.filter((_, k) => k !== i)))}>{kruis}</button>
                      </td>
                    </tr>
                  )}
                </Index>
              </tbody>
            </table>
          </div>
        </Show>
      </fieldset>

      <label class="page-labels-check">
        <input type="checkbox" checked={zelfOverslaan()} onChange={wijzig((e) => setZelfOverslaan(e.currentTarget.checked))} />
        {tx('skipSelf')}
      </label>
      <label class="page-labels-check">
        <input type="checkbox" checked={bestaandeOverslaan()} onChange={wijzig((e) => setBestaandeOverslaan(e.currentTarget.checked))} />
        {tx('skipCovered')}
      </label>
      <label class="page-labels-check">
        <input type="checkbox" checked={oudeVerwijderen()} onChange={wijzig((e) => setOudeVerwijderen(e.currentTarget.checked))} />
        {tx('removeOld')}
      </label>

      <div class="page-labels-actions">
        <button class="pref-btn" id="batch-links-preview" disabled={bezig() || !doc()} onClick={voorbeeld}>{tx('preview')}</button>
        <Show when={voortgang()}>
          <span class="page-labels-progress">
            {tx('reading', { done: voortgang().klaar, total: voortgang().totaal })}
          </span>
          <button class="pref-btn pref-btn-secondary" onClick={() => { afgebroken = true; }}>{tc('cancel')}</button>
        </Show>
      </div>
      <Show when={plan()}>
        <div class="batch-links-summary" id="batch-links-summary">{samenvatting()}</div>
      </Show>
      <Show when={melding()}>
        <div class="batch-links-summary" id="batch-links-message">{melding()}</div>
      </Show>
      <Show when={fout()}>
        <p class="link-dialog-error" id="batch-links-error">{fout()}</p>
      </Show>
      <div class="page-labels-legend">{tx('limits')}</div>
    </Dialog>
  );
}
