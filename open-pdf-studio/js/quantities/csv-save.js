// Save CSV text to a file: the save window on the desktop, a download in the
// browser (a download link does nothing in the desktop app).
import { isTauri, saveFileDialog, writeBinaryFile } from '../core/platform.js';

/** @returns {Promise<boolean>} false when the user cancelled */
export async function saveCsv(fileName, csv) {
  // The byte order mark makes spreadsheet programs read it as UTF-8.
  const bytes = new TextEncoder().encode('\ufeff' + csv);
  if (!isTauri()) {
    const url = URL.createObjectURL(new Blob([bytes], { type: 'text/csv' }));
    const a = document.createElement('a');
    a.href = url; a.download = fileName; a.click();
    URL.revokeObjectURL(url);
    return true;
  }
  const path = await saveFileDialog(fileName, [{ name: 'CSV', extensions: ['csv'] }]);
  if (!path) return false;
  await writeBinaryFile(path, bytes);
  return true;
}
