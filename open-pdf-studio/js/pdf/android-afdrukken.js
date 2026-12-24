// Afdrukken op Android (#1505): het afdrukvenster van het systeem, met
// voorbeeld, elke geïnstalleerde printer en "Opslaan als PDF".
//
// Android drukt een PDF-bestand af dat de app aanlevert. Dat is de inhoud zoals
// opslaan haar nu zou schrijven, met de markeringen in de pagina's gevlakt:
// het systeemvoorbeeld en printerdiensten tekenen annotaties niet allemaal
// zelf. Markeringen die niet afgedrukt mogen worden (de afdrukvlag van de PDF)
// gaan er eerst uit. Het document zelf verandert niet. De native helft is
// OpdsAndroidBridge.print in src-tauri/android/MainActivity.kt.

import { PDFDocument, PDFName, PDFArray, PDFDict, PDFNumber } from 'pdf-lib';
import { vlakDocument } from './flatten-bytes.js';

const N = (s) => PDFName.of(s);
const PRINT = 4;
const ONZICHTBAAR = 1 | 2; // Invisible, Hidden

/** Haal de markeringen weg die volgens hun vlaggen niet op papier horen. */
function zonderNietAfdrukbaar(pdfDoc) {
  const { context } = pdfDoc;
  for (const pagina of pdfDoc.getPages()) {
    const annots = context.lookup(pagina.node.get(N('Annots')));
    if (!(annots instanceof PDFArray)) continue;
    for (let i = annots.size() - 1; i >= 0; i--) {
      const dict = context.lookup(annots.get(i));
      if (!(dict instanceof PDFDict)) continue;
      const vlag = context.lookup(dict.get(N('F')));
      const bits = vlag instanceof PDFNumber ? vlag.asNumber() : 0;
      if (!(bits & PRINT) || (bits & ONZICHTBAAR)) annots.remove(i);
    }
  }
}

/** Ligt een pagina zoals ze getoond wordt (met /Rotate) dwars? */
function isLiggend(pagina) {
  const { width, height } = pagina.getSize();
  const gedraaid = Math.abs(pagina.getRotation().angle) % 180 === 90;
  return gedraaid ? height > width : width > height;
}

/**
 * De bytes voor het afdrukvenster plus wat het venster vooraf wil weten.
 * @param {Uint8Array} bytes  het document zoals opslaan het schrijft
 * @returns {Promise<{bytes: Uint8Array, paginas: number, liggend: boolean}>}
 */
export async function afdrukBestand(bytes) {
  const pdfDoc = await PDFDocument.load(bytes, { updateMetadata: false });
  zonderNietAfdrukbaar(pdfDoc);
  vlakDocument(pdfDoc, { herstelbaar: false });
  const paginas = pdfDoc.getPages();
  return {
    bytes: new Uint8Array(await pdfDoc.save()),
    paginas: paginas.length,
    liggend: paginas.length > 0 && isLiggend(paginas[0]),
  };
}

/** Kan deze app het afdrukvenster van Android openen? */
export function kanAfdrukken(brug = globalThis.OpdsAndroid) {
  return typeof brug?.print === 'function';
}

async function appOmgeving() {
  const [{ bouwMomentopname }, { schrijfVerzendkopie }, { verzendNaam }] = await Promise.all([
    import('./saver.js'), import('./delen.js'), import('./delen-keuze.js'),
  ]);
  return {
    brug: globalThis.OpdsAndroid,
    huidigeBytes: (doc) => bouwMomentopname(doc, { deelKopie: true }),
    schrijfKopie: schrijfVerzendkopie,
    naam: verzendNaam,
  };
}

/**
 * Open het afdrukvenster voor `doc`. Gooit een Error met de reden als dat niet
 * lukt; annuleren in het venster zelf is geen fout.
 */
export async function drukAfOpAndroid(doc, o) {
  o = o || await appOmgeving();
  if (!kanAfdrukken(o.brug)) throw new Error('print service not available');
  const { bytes, paginas, liggend } = await afdrukBestand(await o.huidigeBytes(doc));
  const naam = o.naam(doc);
  const pad = await o.schrijfKopie(naam, bytes);
  const fout = o.brug.print(pad, naam, paginas, liggend);
  if (fout) throw new Error(fout);
}
