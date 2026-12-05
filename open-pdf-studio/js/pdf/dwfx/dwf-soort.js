// Herkennen van DWF- en DWFx-tekeningen (#1367). Puur en klein: de open-
// routes laden dit, de omzetter (naar-pdf.js) pas als er echt een tekening
// opengaat.

/** Eindigt het pad of de naam op .dwf of .dwfx? */
export function isDwfBestand(pad) {
  return /\.dwfx?$/i.test(String(pad || '').trim());
}

/**
 * Wat staat er in de bytes?
 *  - 'pakket': een ZIP/OPC-pakket (DWFx, of een DWF 6-pakket; welke van de
 *    twee blijkt pas uit de inhoud);
 *  - 'klassiek': een klassiek DWF-bestand ("(DWF V..." vooraan, eventueel
 *    met een ZIP erachter): W2D-tekenstromen, die nog niet worden gelezen;
 *  - 'onbekend'.
 * @param {Uint8Array} bytes
 */
export function dwfSoort(bytes) {
  if (!bytes || bytes.length < 4) return 'onbekend';
  if (bytes[0] === 0x50 && bytes[1] === 0x4b && bytes[2] === 0x03 && bytes[3] === 0x04) return 'pakket';
  const kop = String.fromCharCode(...bytes.subarray(0, Math.min(12, bytes.length)));
  if (kop.startsWith('(DWF V')) return 'klassiek';
  return 'onbekend';
}

/** 'Plattegrond.pdf' voor 'C:\\map\\Plattegrond.dwfx'. */
export function pdfNaamVoorDwf(pad) {
  const naam = String(pad || '').split(/[\\/]/).pop() || '';
  const kaal = naam.replace(/\.dwfx?$/i, '');
  return kaal ? `${kaal}.pdf` : '';
}
