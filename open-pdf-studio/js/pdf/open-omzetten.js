// Een tekening die niet zelf een tabblad krijgt maar eerst omgezet wordt
// (#1602): DWG/DXF via het importvenster (#400), DWF/DWFx direct naar PDF
// (#1367). Voor alle openroutes.
import { documentSoort } from './document-extensies.js';

/** @returns {Promise<boolean>} true als dit bestand hier is afgehandeld */
export async function openOmzetten(pad) {
  const soort = documentSoort(pad);
  if (soort === 'dwf') {
    const { openDwfBestand } = await import('./dwfx/dwf-openen.js');
    await openDwfBestand(pad);
    return true;
  }
  if (soort === 'cad') {
    const { openAlsCadTekening } = await import('./cad-import.js');
    await openAlsCadTekening(pad);
    return true;
  }
  return false;
}
