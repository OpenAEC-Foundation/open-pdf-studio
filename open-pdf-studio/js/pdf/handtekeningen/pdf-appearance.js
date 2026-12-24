// Alleen het oorspronkelijke PDF-bestand bewaren. Bij het kiezen controleren
// we het opnieuw en maken we de voorvertoning uit precies diezelfde bytes.
import { bytesUitBase64 } from '../../annotations/afbeelding-bron.js';
import { pdfjsBronnen } from '../../core/basis-url.js';
import { bestandsnaamUitPad } from '../../core/bestandsnaam.js';
import { leesOpslagJson, schrijfOpslagJson } from '../../core/opslag.js';
import { readBinaryFile } from '../../core/platform.js';

const STORAGE_KEY = 'digitalSignPdfAppearances';
const MAX_BYTES = 2 * 1024 * 1024;
// Alle opgeslagen bronbestanden samen. De browseropslag is klein (vaak 5 MB)
// en wordt gedeeld met de overige instellingen van de app.
export const MAX_LIBRARY_BYTES = 1024 * 1024;
const PREVIEW_EDGE = 1024;

class AppearanceError extends Error {
  constructor(code = 'invalid') {
    super(code);
    this.code = code;
  }
}

function checkBytes(bytes) {
  if (!(bytes instanceof Uint8Array)) throw new AppearanceError();
  if (bytes.length > MAX_BYTES) throw new AppearanceError('tooLarge');
  if (String.fromCharCode(...bytes.subarray(0, 5)) !== '%PDF-') throw new AppearanceError();
}

function encode(bytes) {
  if (typeof bytes.toBase64 === 'function') return bytes.toBase64();
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return btoa(binary);
}

function checkName(name) {
  if (typeof name !== 'string' || !name.trim() || /[\\/:\x00-\x1f]/.test(name)) {
    throw new AppearanceError();
  }
}

function decode(item) {
  const { name, base64 } = item || {};
  checkName(name);
  if (typeof base64 !== 'string' || base64.length > 4 * Math.ceil(MAX_BYTES / 3)) throw new AppearanceError();
  let bytes;
  try {
    bytes = bytesUitBase64(base64);
  } catch {
    throw new AppearanceError();
  }
  checkBytes(bytes);
  if (encode(bytes) !== base64) throw new AppearanceError();
  return bytes;
}

export function savedPdfAppearances() {
  const saved = leesOpslagJson(STORAGE_KEY, []);
  if (!Array.isArray(saved)) return [];
  const unique = new Map();
  for (const item of saved) {
    try {
      decode(item);
      unique.set(item.base64, { name: item.name, base64: item.base64 });
    } catch { /* sla een beschadigde vermelding over */ }
  }
  return [...unique.values()];
}

const byteLength = base64 => base64.length / 4 * 3 - (base64.match(/=*$/)[0].length);

// Een mislukte schrijfactie laat de vorige lijst en alle andere sleutels staan.
function writeLibrary(saved) {
  try {
    schrijfOpslagJson(STORAGE_KEY, saved);
  } catch (error) {
    throw Object.assign(new AppearanceError('storageFailed'), { cause: error });
  }
  return saved;
}

// Geef schrijffouten (ook een vol quotum) door. Verwijder nooit automatisch
// een eerder opgeslagen handtekening om ruimte te maken voor een nieuwe.
export function savePdfAppearance(item) {
  decode(item);
  const { name, base64 } = item;
  const before = savedPdfAppearances();
  const saved = before.filter(entry => entry.base64 !== base64);
  saved.push({ name, base64 });
  // Alleen groei weigeren: een nieuwe naam voor een bestaande PDF mag altijd.
  if (saved.length > before.length
    && saved.reduce((sum, entry) => sum + byteLength(entry.base64), 0) > MAX_LIBRARY_BYTES) {
    throw new AppearanceError('libraryFull');
  }
  return writeLibrary(saved);
}

export function deletePdfAppearance(item) {
  return writeLibrary(savedPdfAppearances().filter(entry => entry.base64 !== item.base64));
}

export async function importPdfAppearance(path) {
  const name = bestandsnaamUitPad(path);
  checkName(name);
  let source;
  try {
    if (globalThis.window?.__TAURI__?.fs?.stat) {
      const info = await window.__TAURI__.fs.stat(path);
      if (info.size > MAX_BYTES) throw new AppearanceError('tooLarge');
    }
    source = await readBinaryFile(path);
  } catch (error) {
    if (error instanceof AppearanceError) throw error;
    throw new AppearanceError();
  }
  checkBytes(source);
  // PDF.js kan de buffer overdragen aan de worker. Laat de webcache intact.
  return render(name, encode(source), new Uint8Array(source));
}

export async function previewPdfAppearance(item) {
  const bytes = decode(item);
  return render(item.name, item.base64, bytes);
}

async function render(name, base64, bytes) {
  const { getDocument, AnnotationMode } = await import('pdfjs-dist');
  const task = getDocument({
    ...pdfjsBronnen(), data: bytes, maxImageSize: 16_000_000, isEvalSupported: false, stopAtErrors: true, verbosity: 0,
  });
  try {
    const doc = await task.promise;
    const { info } = await doc.getMetadata();
    // Ook een PDF met een leeg openingswachtwoord kan versleuteld zijn.
    if (info.EncryptFilterName) throw new AppearanceError('encrypted');
    if (doc.numPages !== 1) throw new AppearanceError('multiplePages');
    const page = await doc.getPage(1);
    if ((await page.getAnnotations({ intent: 'any' })).length || info.IsAcroFormPresent || info.IsXFAPresent) {
      throw new AppearanceError('annotations');
    }
    if (await doc.hasJSActions() || await page.getJSActions()) throw new AppearanceError();

    // De viewport verwerkt CropBox, Rotate en UserUnit, ook bij schaal 1.
    const { width, height } = page.getViewport({ scale: 1 });
    if (!(width > 0 && height > 0 && Number.isFinite(width + height))) throw new AppearanceError();
    const viewport = page.getViewport({ scale: PREVIEW_EDGE / Math.max(width, height) });
    const canvas = document.createElement('canvas');
    canvas.width = Math.ceil(viewport.width);
    canvas.height = Math.ceil(viewport.height);
    // Zonder canvas: null haalt PDF.js zelf een context met alpha: false op.
    await page.render({
      canvas: null, canvasContext: canvas.getContext('2d'), viewport,
      background: 'rgba(0,0,0,0)', annotationMode: AnnotationMode.DISABLE,
    }).promise;
    const pixels = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data;
    if (!pixels.some((value, i) => i % 4 === 3 && value)) throw new AppearanceError('empty');
    const preview = canvas.toDataURL('image/png');
    if (!preview.startsWith('data:image/png;base64,')) throw new AppearanceError();
    return { name, base64, preview, width, height };
  } catch (error) {
    if (error instanceof AppearanceError) throw error;
    throw new AppearanceError(error?.name === 'PasswordException' ? 'encrypted' : 'invalid');
  } finally {
    await task.destroy();
  }
}
