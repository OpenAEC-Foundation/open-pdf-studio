import { getDocument } from 'pdfjs-dist';
import { pdfjsBronnen } from '../../core/basis-url.js';
import { fileExists, invoke, readBinaryFile } from '../../core/platform.js';
import { state } from '../../core/state.js';
import { getCachedPdfBytes } from '../loader.js';
import { samePath } from '../batch-ocr-plan.js';
import { tekenWeergave } from './ondertekenen.js';
import { pdfDatum, weergaveRegels } from './ondertekenen-regels.js';
import { signingRequest, verifyTabs } from './batch-sign.js';

function checkOpen(path, output = false) {
  for (const doc of state.documents) {
    if (![doc.filePath, doc.saveTargetPath].some(p => p && samePath(p, path))) continue;
    if (output || doc.modified || doc.isUntitled) throw new Error(output ? 'collision' : 'modified');
  }
}

async function read(path, expected) {
  checkOpen(path);
  const data = await readBinaryFile(path);
  verifyTabs(state.documents, path, data, getCachedPdfBytes);
  const hash = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', data)));
  if (expected && hash.join() !== expected.join()) throw new Error('changed');
  return { data, hash };
}

// Keep only geometry and a digest between previews. Fresh reads for a page
// switch and at review must match the version first admitted to the list.
export async function openSource(path, expected) {
  const { data, hash } = await read(path, expected);
  const task = getDocument({ data, ...pdfjsBronnen(), isEvalSupported: false, verbosity: 0 });
  try {
    const doc = await task.promise;
    if (!expected) {
      const { info } = await doc.getMetadata();
      if (!doc.numPages || info.EncryptFilterName || info.IsXFAPresent || await doc.hasJSActions()) {
        throw new Error('unsupported');
      }
      if ((await invoke('pdf_signature_list', { pad: path })).length) {
        throw new Error('signedFile');
      }
    }
    return { task, doc, hash };
  } catch (e) {
    await task.destroy();
    throw e;
  }
}

export async function inspect(path) {
  const { task, doc, hash } = await openSource(path);
  try {
    const pages = [];
    for (let i = 1; i <= doc.numPages; i++) {
      const page = await doc.getPage(i);
      pages.push(page.getViewport({ scale: 1 }));
    }
    return { path, pages, hash, range: '', boxes: {} };
  } finally {
    await task.destroy();
  }
}

export async function checkJob(job) {
  checkOpen(job.doel, true);
  if (await fileExists(job.doel)) throw new Error('collision');
  await read(job.bron, job.hash);
}

export async function makeMark({ options, certificate, imageUrl }, now, label, language, rtl) {
  const art = options.pdfAppearance;
  if (art) {
    return { image: art.vector ? art.base64 : art.preview.split(',')[1], preview: art.preview,
      width: art.width, height: art.height };
  }
  const datum = now.toLocaleDateString(language, { dateStyle: 'medium' });
  const regels = weergaveRegels({ naam: certificate.naam, datum, reden: options.reden, plaats: options.plaats }, label);
  const image = await tekenWeergave({ breedtePt: 216, hoogtePt: 72, regels, afbeeldingUrl: imageUrl, rtl });
  return { image, preview: 'data:image/png;base64,' + image, width: 216, height: 72 };
}

export async function signJob(job, data, mark, language) {
  const [cmd, args] = signingRequest(job, {
    ...data, image: mark.image, language, date: pdfDatum(),
  });
  await invoke(cmd, args);
}
