// Gedeelde hulp voor de lint-scenario's: een PDF openen, tabbladen (ook de
// contextuele) activeren en de elementdozen van het lint meten.
import { PDFDocument } from 'pdf-lib';

export async function openPdf(page) {
  const pdf = await PDFDocument.create();
  pdf.addPage([842, 595]);
  const bytes = Array.from(await pdf.save());
  await page.evaluate(async (bytes) => {
    const { createTab } = await import('/js/ui/chrome/tabs.js');
    const { loadPDF } = await import('/js/pdf/loader.js');
    const { index } = createTab('/lint.pdf');
    await loadPDF('/lint.pdf', index, new Uint8Array(bytes));
  }, bytes);
  await page.waitForTimeout(800);
}

// Annotaties van verschillende soorten, voor de contextuele tabbladen.
export const SOORTEN = {
  box: { type: 'box', page: 1, x: 80, y: 80, width: 120, height: 60, strokeColor: '#ff0000', color: '#ff0000', lineWidth: 2 },
  line: { type: 'line', page: 1, startX: 80, startY: 200, endX: 300, endY: 200, strokeColor: '#000000', color: '#000000', lineWidth: 1 },
  text: { type: 'textbox', page: 1, x: 80, y: 260, width: 160, height: 40, text: 'Tekst', color: '#000000', strokeColor: '#000000', lineWidth: 1 },
  maat: { type: 'measureDistance', page: 1, startX: 100, startY: 320, endX: 400, endY: 320, leaderStartX: 100, leaderStartY: 320, leaderEndX: 400, leaderEndY: 320, startHead: 'openCircle', endHead: 'openCircle', headSize: 12, color: '#ff0000', strokeColor: '#ff0000', lineWidth: 1, measureText: '160 in', measureValue: 160 },
  tel: { type: 'count', page: 1, x: 120, y: 360, number: 1, color: '#e11d48', subject: 'Units' },
  polylijn: { type: 'polyline', page: 1, points: [{ x: 100, y: 400 }, { x: 160, y: 440 }, { x: 220, y: 400 }], strokeColor: '#0000ff', color: '#0000ff', lineWidth: 2 },
};

// Selecteer een annotatie van een soort (of niets bij null) en zet het lint erbij.
export async function kies(page, soort) {
  await page.evaluate(async ({ soort, def, id }) => {
    const { getActiveDocument } = await import('/js/core/state.ts');
    const { createAnnotation } = await import('/js/annotations/factory.js');
    const { updateContextualTabs } = await import('/js/annotations/rendering/ui-state.js');
    const doc = getActiveDocument();
    if (!soort) { doc.selectedAnnotation = null; doc.selectedAnnotations = []; updateContextualTabs(); return; }
    let ann = doc.annotations.find((a) => a.id === id);
    if (!ann) { ann = createAnnotation({ ...def, id }); doc.annotations.push(ann); }
    doc.selectedAnnotation = ann; doc.selectedAnnotations = [ann];
    updateContextualTabs();
  }, { soort, def: soort ? SOORTEN[soort] : null, id: `lint-${soort}` });
  await page.waitForTimeout(250);
}

export async function zetTab(page, tab) {
  await page.evaluate(async (tab) => {
    const { setActiveTab } = await import('/js/solid/stores/ribbonStore.js');
    setActiveTab(tab);
  }, tab);
  await page.waitForTimeout(500);
}

// Alle elementdozen binnen het lint, op sleutel (tag#id.klasse + volgnummer).
// zonderBewerken: sla de groep Bewerken op Opmaak over (die kwam er later bij).
export async function meetDozen(page, { zonderBewerken = false } = {}) {
  return page.evaluate((zonderBewerken) => {
    const wortel = document.querySelector('.ribbon-container');
    const uit = {};
    const teller = {};
    for (const el of wortel.querySelectorAll('*')) {
      if (el.closest('svg') && el.tagName.toLowerCase() !== 'svg') continue;
      if (zonderBewerken && el.closest('#tab-format .ribbon-group')?.querySelector('#dr-align')) continue;
      const r = el.getBoundingClientRect();
      const klasse = (typeof el.className === 'string' ? el.className : '').split(/\s+/).filter(Boolean).join('.');
      const sleutel = `${el.tagName.toLowerCase()}#${el.id || ''}.${klasse}`;
      teller[sleutel] = (teller[sleutel] || 0) + 1;
      uit[`${sleutel}[${teller[sleutel]}]`] = [r.x, r.y, r.width, r.height].map((n) => Math.round(n * 100) / 100);
    }
    const c = wortel.getBoundingClientRect();
    uit['container'] = [c.x, c.y, c.width, c.height].map((n) => Math.round(n * 100) / 100);
    return uit;
  }, zonderBewerken);
}

export const LINT_TABS = ['home', 'view', 'drawing', 'comment', 'organize', 'help'];
export const CONTEXT_TABS = ['format', 'arrange'];
