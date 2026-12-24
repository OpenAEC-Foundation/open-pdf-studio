// The house style (house-style.js) on the app: files, host and logo pictures.
import { gastObject } from './gehost.js';
import { isMobile, isTauri, openFolderDialog, readBinaryFile, writeBinaryFile } from './platform.js';
import { createHouseStyles, fontFiles, joinPath } from './house-style.js';

const LOGO_PIXELS = 1200;

/** Choosing a folder needs a file system: the desktop app. */
export const canChooseFolder = () => isTauri() && !isMobile();

const allow = (path) => window.__TAURI__.core.invoke('allow_fs_scope', { path }).catch(() => {});
const styles = createHouseStyles({
  async root() {
    if (!canChooseFolder()) return null;
    const linux = window.__TAURI__.os?.platform?.() === 'linux';
    return joinPath(await window.__TAURI__.path.cacheDir(), linux ? 'openaec/huisstijl' : 'OpenAEC/huisstijl');
  },
  async read(path) { await allow(path); return new Uint8Array(await readBinaryFile(path)); },
  async write(path, bytes) {
    await allow(path);
    await window.__TAURI__.fs.mkdir(path.replace(/[\\/][^\\/]*$/, ''), { recursive: true }).catch(() => {});
    await writeBinaryFile(path, bytes);
  },
  async remove(path) { await allow(path); await window.__TAURI__.fs.remove(path).catch(() => {}); },
  async host() { const h = gastObject(); return typeof h?.huisstijl === 'function' ? h.huisstijl() : null; },
});

export const activeHouseStyle = () => styles.active();
export const clearHouseStyle = () => styles.clear();
/** The chosen folder as house style; null when the user cancelled. */
export async function chooseHouseStyle(title) {
  const folder = await openFolderDialog(title);
  return folder ? styles.choose(folder) : null;
}

const MIME = { svg: 'image/svg+xml', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg' };

/** The first readable logo as PNG: { dataUrl, width, height }, or null. */
export async function houseStyleLogo(style) {
  for (const logo of style?.logos || []) {
    let url = null;
    try {
      const type = logo.type || logo.path.split('.').pop().toLowerCase();
      url = URL.createObjectURL(new Blob([logo.bytes || await styles.file(style, logo.path)], { type: MIME[type] }));
      const img = new Image();
      img.src = url;
      await img.decode();
      const ratio = (img.naturalHeight || 1) / (img.naturalWidth || 1);
      const width = Math.max(1, Math.round(Math.min(LOGO_PIXELS, LOGO_PIXELS / ratio, type === 'svg' ? Infinity : img.naturalWidth)));
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = Math.max(1, Math.round(width * ratio));
      canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);
      return { dataUrl: canvas.toDataURL('image/png'), width: canvas.width, height: canvas.height };
    } catch (e) {
      console.warn('[house-style] logo not usable:', e?.message ?? e);
    } finally { if (url) URL.revokeObjectURL(url); }
  }
  return null;
}

/** The bytes of the heading and text fonts, null for a font without a file. */
export async function houseStyleFonts(style) {
  const files = fontFiles(style);
  const load = async (path) => { try { return path ? await styles.file(style, path) : null; } catch { return null; } };
  return { heading: await load(files.heading), body: await load(files.body) };
}
