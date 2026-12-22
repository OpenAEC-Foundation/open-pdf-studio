// The IFC report: an IFCX file (.ifcx) that pairs the source PDF — embedded,
// openaec::source::embeddedFile — with every markup as readable data: its IFC
// class (ifc-entity.js), geometry on the sheet, review, measurements and item
// list. The page content itself is not converted; the PDF in the file has it.
//
// It is written by the same writer as File > Export > IFCX (ifcx-export.js),
// so the names are those of the shared OpenAEC IFCX schema. The app has no
// report format of its own (#1620) and reads no report back.

import { getActiveDocument } from '../core/state.js';
import { exporteerIfcx, kiesIfcxDoel } from './ifcx-export.js';
import i18next from '../i18n/config.js';

export async function exportIfcReport() {
  const doc = getActiveDocument();
  if (!doc?.pdfDoc) {
    alert(i18next.t('noDocumentOpen'));
    return;
  }
  const mislukt = (error) => alert(i18next.t('ifcExport.failed', { ns: 'dialogs', error }));
  try {
    const target = await kiesIfcxDoel(doc, '-report');
    if (!target) return;
    const uit = await exporteerIfcx(doc, {
      pad: target,
      paginas: [],
      opties: { inhoud: false, raster: false, tekst: false, annotaties: true },
      metPdf: true,
    });
    if (uit.ok) return;
    if (uit.code === 'protected') alert(i18next.t('protectedPdfReadOnly', { ns: 'common' }));
    else if (uit.code === 'noBytes') mislukt(i18next.t('ifcxExport.noBytes', { ns: 'dialogs' }));
    else mislukt(uit.error || uit.code);
  } catch (e) {
    console.error('[ifc-export] save failed:', e);
    mislukt(e?.message ?? e);
  }
}
