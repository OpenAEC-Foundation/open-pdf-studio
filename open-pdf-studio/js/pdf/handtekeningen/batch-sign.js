import { isOpgeslagenVersie } from './opgeslagen-versie.js';
import { joinPath, pathKey, samePath, splitPath } from '../batch-ocr-plan.js';
import { vakNaarPdf } from './ondertekenen-regels.js';

// Reject an invalid range in full. Dropping a bad sheet number silently
// would leave a different set of visible seals than the user requested.
export function selectedPages(range, count) {
  if (!range.trim()) return Array.from({ length: count }, (_, i) => i + 1);
  const set = new Set();
  for (const part of range.split(',')) {
    const m = part.trim().match(/^(\d+)(?:\s*-\s*(\d+))?$/);
    const start = Number(m?.[1]);
    const end = Number(m?.[2] ?? start);
    if (!(1 <= start && start <= end && end <= count)) throw new Error('range');
    for (let n = start; n <= end; n++) {
      if (set.has(n)) throw new Error('range');
      set.add(n);
    }
  }
  return [...set].sort((a, b) => a - b);
}

export function destination(dir, path) {
  const name = splitPath(path).base.replace(/\.pdf$/i, ' (signed).pdf');
  return dir === '/' ? '/' + name : joinPath(dir, name);
}

export function placements(row, box) {
  return selectedPages(row.range, row.pages.length).map(pagina => {
    const view = row.pages[pagina - 1];
    const { right, bottom, width, height } = row.boxes[pagina] || box;
    const x = view.width - right - width;
    const y = view.height - bottom - height;
    if (![x, y, right, bottom, width, height].every(Number.isFinite)
      || Math.min(right, bottom, x, y) < -0.0001 || width < 1 || height < 1) throw new Error('outsidePage');
    const vak = vakNaarPdf({ x, y, width, height }, (u, v) => view.convertToPdfPoint(u, v));
    // Rounding to 0.01 pt can end just outside the page (595.276 -> 595.28).
    // The native signer refuses that, so keep the edges on the page box.
    const page = view.viewBox;
    const rechthoek = page
      ? vak.map((value, i) => Math.min(Math.max(value, page[i % 2]), page[i % 2 + 2]))
      : vak;
    return { pagina, rechthoek };
  });
}

// Freeze paths, revisions and every placement before opening the review.
// The native signer reads the file again and checks the same digest.
export async function planBatch(rows, dir, box, check) {
  if (!dir || !rows.length) throw new Error('empty');
  const used = new Set(rows.map(row => pathKey(row.path)));
  const plan = [];
  for (const row of rows) {
    const doel = destination(dir, row.path);
    try {
      if (used.has(pathKey(doel))) throw new Error('collision');
      used.add(pathKey(doel));
      const fields = placements(row, box);
      const job = { bron: row.path, doel, hash: row.hash, fields };
      await check(job);
      plan.push(job);
    } catch (error) {
      throw Object.assign(new Error(error.message), { path: row.path });
    }
  }
  return plan;
}

// One operation at a time, including when Windows already has consent.
// Stop on the first error. A failed timestamp never causes a second attempt.
export async function runBatch(plan, { check, sign, cancelled, status }) {
  for (const job of plan) {
    if (cancelled()) return false;
    try {
      await check(job);
      if (cancelled()) return false;
      status(job, 'signing');
      await sign(job);
      status(job, 'signed');
    } catch (error) {
      status(job, 'stopped');
      throw error;
    }
  }
  return true;
}

export function signingRequest(job, { certificate, password, options, language, image, date }) {
  const [first, ...stempels] = job.fields;
  const { subfilter, reden, plaats, contact, tijdstempelUrl, p12 } = options;
  const args = {
    bron: job.bron, doel: job.doel, tijdstempelUrl: tijdstempelUrl?.trim() || null,
    opties: {
      subfilter, reden, plaats, contact, tijdstip: date,
      zichtbaar: { ...first, weergaveBase64: image },
      batch: { bronHash: job.hash, certificaatHash: certificate.certificaatHash, stempels },
    },
  };
  if (certificate.vingerafdruk) {
    return ['pdf_sign_windows', { ...args, bronHash: job.hash, vingerafdruk: certificate.vingerafdruk, taal: language }];
  }
  return ['pdf_sign', { ...args, p12, wachtwoord: password }];
}

// A path alone does not identify a tab. All open views of a target must
// agree with the exact bytes loaded or saved by each of those views.
export function verifyTabs(tabs, path, bytes, cached) {
  for (const doc of tabs) {
    const target = doc.saveTargetPath || doc.filePath;
    if (!target || !samePath(path, target)) continue;
    const saved = cached(target);
    if (doc.modified || !isOpgeslagenVersie(doc, saved) || saved.length !== bytes.length
      || !saved.every((value, i) => value === bytes[i])) throw new Error('changed');
  }
}
