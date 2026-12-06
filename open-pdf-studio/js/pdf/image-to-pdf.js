// Een afbeelding (png, jpg, gif, bmp, webp ...) als PDF van één pagina.
//
// Gebruikt door de Verkenner-acties (shell-acties.js) en door een drop op de
// pagina-indeling van Edit Pages (PageOrganizerDialog.jsx). pdf-lib sluit
// alleen png en jpeg in; de rest gaat eerst door een canvas naar png.

import { PDFDocument } from 'pdf-lib';
import { embedPngSnel } from './embed-png-rust.js';
import { beeldSoort, mimeVoorBytes, dataUrlVan } from '../annotations/afbeelding-bron.js';

export const AFBEELDING_EXTENSIES = ['png', 'jpg', 'jpeg', 'jpe', 'jfif', 'bmp', 'gif', 'webp'];

const PT_PER_PX = 0.75; // 96 pixels per inch

// De extensie van een pad of bestandsnaam, zonder punt, in kleine letters.
function extensieVan(naam) {
  const zonderQuery = String(naam || '').split(/[?#]/)[0];
  return zonderQuery.split(/[\\/]/).pop().split('.').pop().toLowerCase();
}

/** Is dit pad of deze bestandsnaam een afbeelding die wij als pagina kennen? */
export function isAfbeeldingNaam(naam) {
  return AFBEELDING_EXTENSIES.includes(extensieVan(naam));
}

/**
 * Een gedropt of gekozen bestand is een afbeelding: aan de naam, of aan het
 * mimetype als de naam geen extensie heeft (een drop uit een browser).
 */
export function isAfbeeldingBestand(bestand) {
  return !!bestand && (isAfbeeldingNaam(bestand.name) || /^image\//i.test(bestand.type || ''));
}

/** De pagina zo groot als de afbeelding op 96 dpi (pixels × 0,75 pt). */
export function paginaMaatVoorAfbeelding(breedte, hoogte) {
  return { breedte: breedte * PT_PER_PX, hoogte: hoogte * PT_PER_PX };
}

const bestandsNaam = (naam) => String(naam || '').split(/[\\/]/).pop();

/**
 * De bytes van een PDF met de afbeelding als enige pagina, op zijn eigen maat.
 * png en jpeg gaan er zoals ze zijn in; andere formaten (en een png of jpeg die
 * pdf-lib niet leest, zoals zestien bits of geïnterlinieerd) gaan eerst via een
 * canvas naar png.
 * @param {Uint8Array|ArrayBuffer} bytes
 * @param {string} [naam] bestandsnaam, voor de titel en het mimetype
 * @returns {Promise<Uint8Array>}
 */
export async function afbeeldingNaarPdfBytes(bytes, naam = '') {
  const invoer = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  const soort = beeldSoort(invoer);
  const pdf = await PDFDocument.create();
  let plaatje = null;
  try {
    if (soort === 'jpeg') plaatje = await pdf.embedJpg(invoer);
    else if (soort === 'png') plaatje = await embedPngSnel(pdf, invoer);
  } catch (e) {
    console.warn('[image-to-pdf] direct embed failed, via canvas', naam, e);
  }
  if (!plaatje) plaatje = await embedPngSnel(pdf, await naarPng(invoer, naam));
  const { breedte, hoogte } = paginaMaatVoorAfbeelding(plaatje.width, plaatje.height);
  const pagina = pdf.addPage([breedte, hoogte]);
  pagina.drawImage(plaatje, { x: 0, y: 0, width: breedte, height: hoogte });
  const titel = bestandsNaam(naam).replace(/\.[^.]+$/, '');
  if (titel) pdf.setTitle(titel);
  return new Uint8Array(await pdf.save());
}

// Alles wat de engine zelf kan decoderen gaat via createImageBitmap (geen
// omweg langs base64). Lukt dat niet (een oudere WebView, een formaat dat
// alleen een <img>-element leest), dan via zo'n element met een data:-URL.
async function naarPng(bytes, naam) {
  const mime = mimeVoorBytes(bytes, naam);
  let beeld;
  try {
    beeld = await createImageBitmap(new Blob([bytes], { type: mime }));
  } catch (e) {
    console.warn('[image-to-pdf] createImageBitmap failed, via <img>', naam, e);
    beeld = await laadBeeld(dataUrlVan(bytes, mime));
  }
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(beeld.width || beeld.naturalWidth));
  canvas.height = Math.max(1, Math.round(beeld.height || beeld.naturalHeight));
  canvas.getContext('2d').drawImage(beeld, 0, 0, canvas.width, canvas.height);
  beeld.close?.();
  const blob = await new Promise((res, rej) => canvas.toBlob((b) => (b ? res(b) : rej(new Error('canvas.toBlob failed'))), 'image/png'));
  return new Uint8Array(await blob.arrayBuffer());
}

function laadBeeld(src) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('image could not be decoded'));
    img.src = src;
  });
}
