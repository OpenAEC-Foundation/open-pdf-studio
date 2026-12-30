// Vectorknipsel — de pure inbedbewerking (alleen pdf-lib, dus node-testbaar).
//
// Een gebied uit de ene PDF in de andere plakken met behoud van vectordata komt
// neer op één ding: de bronpagina als Form XObject inbedden met een expliciet
// kader (het geknipte vak) en een matrix die dat vak naar de oorsprong haalt.
//
// Diezelfde valkuil staat in titleblock-compose.js beschreven en geldt hier net
// zo: `embedPage` normaliseert de BBox wel naar de oorsprong maar verschuift de
// inhoud niet. Zonder die matrix valt de inhoud buiten de BBox en houd je een
// leeg knipsel over — met hooguit wat randlijnen.
//
// Tweede valkuil, eigen aan dit gereedschap: pdf-lib kijkt niet naar de
// /Rotate van de bronpagina. Knip je uit een blad dat gedraaid wordt getoond,
// dan staat het knipsel zonder correctie op zijn kant. De rotatie hoort dus in
// de matrix, niet in het vak.
//
// Derde valkuil: het vak dat de gebruiker trekt leeft in WEERGAVE-ruimte
// (linksboven, y omlaag, ná de /Rotate), het PDF-vak in de ongedraaide
// gebruikersruimte. appVakNaarPdfVak en weergaveVak rekenen heen en terug;
// zonder die rotatie knipt een gedraaid blad een heel ander stuk papier.

/** Onder deze maat (in punten) is een selectie geen knipsel maar een misklik. */
export const MIN_VAK_PT = 1;

/**
 * Legt een vak op vaste vorm: linksonder/rechtsboven, ongeacht in welke
 * richting de gebruiker sleepte. Geeft null bij een ontaard vak.
 * @param {{left:number,bottom:number,right:number,top:number}|null} vak
 * @returns {{left:number,bottom:number,right:number,top:number}|null}
 */
export function normaliseerVak(vak) {
  if (!vak) return null;
  if (![vak.left, vak.bottom, vak.right, vak.top].every(Number.isFinite)) return null;
  const left = Math.min(vak.left, vak.right);
  const right = Math.max(vak.left, vak.right);
  const bottom = Math.min(vak.bottom, vak.top);
  const top = Math.max(vak.bottom, vak.top);
  if (right - left < MIN_VAK_PT || top - bottom < MIN_VAK_PT) return null;
  return { left, bottom, right, top };
}

/**
 * De matrix die het vak uit de bronpagina naar de oorsprong haalt, inclusief de
 * paginarotatie, plus de afmetingen zoals je ze op het scherm ziet.
 *
 * De afgeleiding per kwartslag: neem een punt (x, y), pas de rotatie toe, en
 * kies de verschuiving zo dat het vak precies op [0,breedte] x [0,hoogte] valt.
 * @returns {{matrix:number[], breedte:number, hoogte:number, rotatie:number}}
 */
export function knipselMatrix(vak, rotatie = 0) {
  const { left, bottom, right, top } = vak;
  const b = right - left;
  const h = top - bottom;
  switch (((Math.round(rotatie / 90) * 90) % 360 + 360) % 360) {
    case 90:  return { matrix: [0, -1, 1, 0, -bottom, right], breedte: h, hoogte: b, rotatie: 90 };
    case 180: return { matrix: [-1, 0, 0, -1, right, top],    breedte: b, hoogte: h, rotatie: 180 };
    case 270: return { matrix: [0, 1, -1, 0, top, -left],     breedte: h, hoogte: b, rotatie: 270 };
    default:  return { matrix: [1, 0, 0, 1, -left, -bottom],  breedte: b, hoogte: h, rotatie: 0 };
  }
}

const _kwartslag = (r) => ((Math.round((Number(r) || 0) / 90) * 90) % 360 + 360) % 360;

/**
 * Van weergaveruimte naar de ongedraaide paginaruimte, beide linksboven met y
 * omlaag, relatief aan de CropBox. Dezelfde afbeelding als de saver gebruikt
 * voor annotaties op gedraaide bladen (_rotVisualMapper in saver.js).
 */
function _naarOngedraaid(rot, cw, ch) {
  switch (rot) {
    case 90:  return (x, y) => ({ u: y,      v: ch - x });
    case 180: return (x, y) => ({ u: cw - x, v: ch - y });
    case 270: return (x, y) => ({ u: cw - y, v: x });
    default:  return (x, y) => ({ u: x,      v: y });
  }
}

/** De omgekeerde afbeelding: ongedraaide paginaruimte naar weergaveruimte. */
function _naarWeergave(rot, cw, ch) {
  switch (rot) {
    case 90:  return (u, v) => ({ x: ch - v, y: u });
    case 180: return (u, v) => ({ x: cw - u, y: ch - v });
    case 270: return (u, v) => ({ x: v,      y: cw - u });
    default:  return (u, v) => ({ x: u,      y: v });
  }
}

/**
 * Rekent een vak op het scherm (app-punten: linksboven, y omlaag, zoals je het
 * blad ziet) om naar de gebruikersruimte van de PDF-pagina (linksonder, y
 * omhoog, ongedraaid), inclusief de CropBox-verschuiving.
 * @param {{x:number,y:number,width:number,height:number}} vak
 * @param {{x:number,y:number,width:number,height:number}} cropBox
 * @param {number} [rotatie]  totale weergaverotatie van het blad
 * @returns {{left:number,bottom:number,right:number,top:number}|null}
 */
export function appVakNaarPdfVak(vak, cropBox, rotatie = 0) {
  const m = _naarOngedraaid(_kwartslag(rotatie), cropBox.width, cropBox.height);
  const a = m(vak.x, vak.y);
  const b = m(vak.x + vak.width, vak.y + vak.height);
  const boven = cropBox.y + cropBox.height;
  return normaliseerVak({
    left: Math.min(a.u, b.u) + cropBox.x,
    right: Math.max(a.u, b.u) + cropBox.x,
    top: boven - Math.min(a.v, b.v),
    bottom: boven - Math.max(a.v, b.v),
  });
}

/**
 * Het omgekeerde van appVakNaarPdfVak: waar een PDF-vak op het scherm staat.
 * Dat is de ruimte waarin de pdfium-worker een regio verwacht.
 * @returns {{x:number,y:number,width:number,height:number}}
 */
export function weergaveVak(srcBox, cropBox, rotatie = 0) {
  const m = _naarWeergave(_kwartslag(rotatie), cropBox.width, cropBox.height);
  const boven = cropBox.y + cropBox.height;
  const a = m(srcBox.left - cropBox.x, boven - srcBox.top);
  const b = m(srcBox.right - cropBox.x, boven - srcBox.bottom);
  return {
    x: Math.min(a.x, b.x),
    y: Math.min(a.y, b.y),
    width: Math.abs(b.x - a.x),
    height: Math.abs(b.y - a.y),
  };
}

/** De /Rotate van een pdf-lib-pagina, genormaliseerd naar 0/90/180/270. */
export function paginaRotatie(page) {
  const r = typeof page.getRotation === 'function' ? (page.getRotation()?.angle ?? 0) : 0;
  return ((Math.round(r / 90) * 90) % 360 + 360) % 360;
}

/**
 * Trekt één pagina uit een PDF los tot een zelfstandige eenpagina-PDF. Dat is
 * wat een knipsel bij zich draagt. copyPages neemt alleen de resources mee
 * waar die pagina naar verwijst.
 *
 * Met `vak` (het geknipte vak, ongedraaide gebruikersruimte) wordt de pagina
 * teruggesnoeid tot wat dat vak kan raken (#509, zie vector-cull.js): de
 * paginamaat en de coördinaten blijven gelijk, dus srcBox en weergaveVak
 * kloppen nog, maar de voorvertoning en het opgeslagen knipsel dragen niet
 * meer de hele tekening mee. Zonder `vak` gaat de hele pagina mee (een
 * ingevoegde CAD-tekening die je in zijn geheel plaatst).
 *
 * `extraRotatie` is een draaiing die alleen in de app bestaat (nog niet
 * opgeslagen): die gaat mee in de /Rotate van de mini-PDF, zodat het knipsel
 * in dezelfde stand staat als het blad waaruit je knipte.
 * @returns {Promise<Uint8Array>}
 */
const miniPdfs = new WeakMap();
/** Een gesnoeide mini-PDF moet hooguit dit deel van de volle zijn. */
export const SNOEI_DREMPEL = 0.5;

export async function knipselAlsMiniPdf(bronBytes, paginaIndex = 0, extraRotatie = 0, geladenBron = null, vak = null) {
  const snoei = normaliseerVak(vak);
  if (snoei) {
    // Een gesnoeide mini-PDF hoort bij één vak: niet bewaren, de knipselstore
    // ontdubbelt al op inhoud. Alleen gebruiken als hij hooguit de helft van
    // de volle is: knipsels van dezelfde pagina delen de volle mini-PDF (één
    // sleutel), gesnoeide niet. Gebruikt het vak vrijwel alle fonts en
    // afbeeldingen van het blad, dan zou elk knipsel die opnieuw meedragen.
    const [vol, gesnoeid] = await Promise.all([
      knipselAlsMiniPdf(bronBytes, paginaIndex, extraRotatie, geladenBron),
      maakMiniPdf(bronBytes, paginaIndex, extraRotatie, geladenBron, snoei),
    ]);
    return gesnoeid.length <= vol.length * SNOEI_DREMPEL ? gesnoeid : vol;
  }
  let bladen = miniPdfs.get(bronBytes);
  if (!bladen) miniPdfs.set(bronBytes, bladen = new Map());
  const key = `${paginaIndex}|${_kwartslag(extraRotatie)}`;
  if (!bladen.has(key)) {
    const taak = maakMiniPdf(bronBytes, paginaIndex, extraRotatie, geladenBron, null);
    bladen.set(key, taak);
    taak.catch(() => bladen.delete(key));
  }
  return bladen.get(key);
}

async function maakMiniPdf(bronBytes, paginaIndex, extraRotatie, geladenBron, vak) {
  const { PDFDocument, PDFName, degrees } = await import('pdf-lib');
  const bron = geladenBron || await PDFDocument.load(bronBytes);
  const mini = await PDFDocument.create();
  const [pagina] = await mini.copyPages(bron, [paginaIndex]);
  if (_kwartslag(extraRotatie)) {
    pagina.setRotation(degrees(_kwartslag(paginaRotatie(pagina) + _kwartslag(extraRotatie))));
  }
  mini.addPage(pagina);
  const { snoeiPagina } = await import('./vector-cull.js');
  const { ruimOnbereikbaarOp } = await import('./flatten-bytes.js');
  // Annotaties tekent geen van de afnemers: de worker rendert de mini-PDF
  // zonder, en embedPage neemt alleen de inhoud. Hun /P wijst bovendien naar
  // de oorspronkelijke pagina, zodat copyPages die met al haar inhoud nóg
  // een keer meekopieerde (#509).
  pagina.node.delete(PDFName.of('Annots'));
  if (vak) snoeiPagina(mini, pagina, vak);
  ruimOnbereikbaarOp(mini);
  return await mini.save();
}

// Een lege pagina die pdf-lib zelf aanmaakte (nieuw document, ingevoegde lege
// pagina) heeft geen /Contents. embedPage gooit daarop pas bij het opslaan, en
// dan mislukt elke volgende save van het document. Een lege inhoudsstroom
// verandert niets aan het beeld. pushOperators() zonder operatoren maakt die
// stroom aan; alleen doen als hij ontbreekt, anders komt er een extra bij.
export function metInhoud(pagina) {
  if (!pagina.node.Contents()) pagina.pushOperators();
  return pagina;
}

// Per doel-document: bronobjecten mogen nooit PDFRefs tussen saves delen.
const gedeeldeBronnen = new WeakMap();
// Per doel-document: de zware bron-Forms, voor knipselBronWortels.
const bronForms = new WeakMap();

/**
 * De woordenboeken van de zware bron-Forms die in `doelDoc` zijn ingebed. Na
 * `await doelDoc.flush()` staan ze in de context; ruimKnipselRestenOp voegt
 * via deze wortels de fonts en afbeeldingen samen die gesnoeide knipsels van
 * dezelfde bronpagina elk opnieuw meebrachten (#509).
 * @returns {object[]} PDFDicts
 */
export function knipselBronWortels(doelDoc) {
  const uit = [];
  for (const form of bronForms.get(doelDoc) || []) {
    const stream = form.ref ? doelDoc.context.lookup(form.ref) : null;
    if (stream?.dict) uit.push(stream.dict);
  }
  return uit;
}

/**
 * Bedt het gekozen vak van een bronpagina in als Form XObject in `doelDoc`.
 *
 * `breedte`/`hoogte` zijn de afmetingen zoals de gebruiker ze ziet — bij een
 * kwartgedraaide bronpagina dus omgewisseld. Gebruik die, niet `ingebed.width`:
 * die laatste komt uit het ongedraaide vak.
 *
 * @param {import('pdf-lib').PDFDocument} doelDoc
 * @param {Uint8Array} bronBytes  bron-PDF (of de mini-PDF van het knipsel)
 * @param {{left:number,bottom:number,right:number,top:number}} srcBox
 * @param {number} [paginaIndex]
 * @returns {Promise<{ingebed:object, breedte:number, hoogte:number, rotatie:number}>}
 */
export async function bedKnipselIn(doelDoc, bronBytes, srcBox, paginaIndex = 0, { alsGroep = false, witPapier = false } = {}) {
  const vak = normaliseerVak(srcBox);
  if (!vak) throw new Error('vak te klein of ontaard');
  const { PDFDocument, PDFPage, PDFName, drawObject, rgb } = await import('pdf-lib');
  let bronnen = gedeeldeBronnen.get(doelDoc);
  if (!bronnen) gedeeldeBronnen.set(doelDoc, bronnen = new WeakMap());
  let bladen = bronnen.get(bronBytes);
  if (!bladen) bronnen.set(bronBytes, bladen = new Map());
  if (!bladen.has(paginaIndex)) {
    const laden = (async () => {
      const bron = await PDFDocument.load(bronBytes);
      const pagina = metInhoud(bron.getPage(paginaIndex));
      const box = pagina.getMediaBox();
      const crop = pagina.getCropBox();
      const volledig = {
        left: Math.min(box.x, crop.x), bottom: Math.min(box.y, crop.y),
        right: Math.max(box.x + box.width, crop.x + crop.width),
        top: Math.max(box.y + box.height, crop.y + crop.height),
      };
      // Identiteitsmatrix: de wrappers knippen in oorspronkelijke PDF-coördinaten.
      const bronForm = await doelDoc.embedPage(pagina, volledig, [1, 0, 0, 1, 0, 0]);
      let forms = bronForms.get(doelDoc);
      if (!forms) bronForms.set(doelDoc, forms = new Set());
      forms.add(bronForm);
      return { bronForm, rotatie: paginaRotatie(pagina), vakken: new Map() };
    })();
    bladen.set(paginaIndex, laden);
    laden.catch(() => bladen.delete(paginaIndex));
  }
  const bron = await bladen.get(paginaIndex);
  // Dezelfde bron mag voor een onderlegger en een dekkend knipsel dienen.
  // Alleen uitsneden met dezelfde achtergrond en groep delen hun wrapper.
  const key = [vak.left, vak.bottom, vak.right, vak.top, alsGroep, witPapier].join('|');
  if (!bron.vakken.has(key)) {
    const bouwen = (async () => {
      const { matrix, breedte, hoogte, rotatie } = knipselMatrix(vak, bron.rotatie);
      // Kleine Form-wrapper per uitsnede, met één gedeelde zware bron-Form.
      const wrapper = PDFPage.create(doelDoc);
      const naam = wrapper.node.newXObject('OPSbron', bron.bronForm.ref);
      // PDF-papier is vaak onbeschilderd. Teken het wit van de voorvertoning
      // achter de bron, in hetzelfde vak en met dezelfde draaiing (#1709).
      if (witPapier) {
        wrapper.drawRectangle({ x: vak.left, y: vak.bottom, width: vak.right - vak.left,
          height: vak.top - vak.bottom, color: rgb(1, 1, 1) });
      }
      wrapper.pushOperators(drawObject(naam));
      const ingebed = await doelDoc.embedPage(wrapper, vak, matrix);
      doelDoc.context.delete(wrapper.ref); // helperpagina hoort niet in de paginaboom
      // Een doorzichtige onderlegger als transparantiegroep (#512): zijn alfa staat
      // vóór de `Do`, en zonder groep zet een `gs` in de brontekening die alfa voor
      // de rest terug op 1. Alleen dan: pdf.js isoleert elke groep, waardoor
      // overvloeimodi in de bron niet meer met de pagina mengen. De groep staat op
      // de wrapper: de Form die de AP met de buitenste alfa tekent.
      if (alsGroep) {
        await ingebed.embed();
        doelDoc.context.lookup(ingebed.ref).dict.set(
          PDFName.of('Group'), doelDoc.context.obj({ Type: 'Group', S: 'Transparency' }),
        );
      }
      return { ingebed, breedte, hoogte, rotatie };
    })();
    bron.vakken.set(key, bouwen);
    bouwen.catch(() => bron.vakken.delete(key));
  }
  return bron.vakken.get(key);
}
