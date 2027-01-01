import { omtrekLabel } from '../annotations/measure-depth.js';
import { scriptScale, scriptRise } from '../text/script-format.js';
import { syncCloudNote } from '../annotations/cloud-note.js';
import { runBeforeSaveHooks } from '../plugins/save-hooks.js';
import { boogRechteWolk, boogVrijeWolk, isWolkVeelhoek, isWolkTekstvak, heeftWolkrand, eigenBoog, buitenom } from '../annotations/wolk-boog.js';
import { leaderAnchor } from '../annotations/linked-leaders.js';
import { leiderZijde } from '../annotations/callout-draaien.js';
import { inkStrokes } from '../annotations/ink-strokes.js';
import { buildGeometricLineAP } from './saver/appearance-vectors.js';
import { hasPageRotations, rotationRenderCopy } from './saver/rotation-render-copy.js';
import { isShxTextDictionary } from './shx-text.js';
import { state, getActiveDocument } from '../core/state.js';
import { $RAW } from 'solid-js/store';
import { ifcCategoryForAnnotationType } from '../solid/data/ifcCategoryMap.js';
import { showLoading, hideLoading } from '../ui/chrome/dialogs.js';
import { hexToColorArray } from '../utils/colors.js';
import { hasFill, hasStroke, colorWithoutStroke } from '../annotations/fill-utils.js';
import { layoutTextboxForExport } from '../annotations/rendering/shapes.js';
import { markDocumentSaved, markDocumentModified, updateWindowTitle } from '../ui/chrome/tabs.js';
import { updateStatusMessage } from '../ui/chrome/status-bar.js';
import { isTauri, invoke, readBinaryFile, writeBinaryFileAtomic, writeProtectedPdfAtomic, saveFileDialog, unlockFile, lockFile,
  hostKanOpslaanAls, leesHostNieuwPad, leesHostPad, hostNieuwUitkomst, meldHostNieuwStil, meldHostGeopend, extractFileName } from '../core/platform.js';
import { kopieNaam } from '../core/host-opslaan-als.js';
import { legDocumentVast, blijfBijOrigineel, wisselNaarNieuwBestand } from './host-opslaan-als-document.js';
import { bestandsnaamUitPad } from '../core/bestandsnaam.js';
import { getCachedPdfBytes, setCachedPdfBytes, clearCachedPdfBytes, rememberPreviousPdfBytes, hidePdfABar } from './loader.js';
import { onthoudOpgeslagenVersie } from './handtekeningen/opgeslagen-versie.js';
import { inlineHighlightId } from './loader/extra-sleutel.js';
import { PDFDocument, PDFString, PDFHexString, PDFName, PDFArray, PDFDict, PDFStream, degrees,
  PDFTextField, PDFCheckBox, PDFDropdown, PDFRadioGroup, PDFOptionList } from 'pdf-lib';
import { embedPngSnel } from './embed-png-rust.js';
import { insluitBytes } from '../annotations/afbeelding-bron.js';
import { bytesUitBase64 } from '../annotations/afbeelding-bron.js';
import { kopNaarLE, koppenSleutel, koppenVan, calloutKoppenNaarBestand, leiderKoppen, leiderKoppenNaarBestand } from './lijnkoppen.js';
import { tekstvakRotate, daKleuren, apSom, TEKSTVAK_RANDSLEUTEL } from './tekstvak-interop.js';
import { werkOudTekstvakBij } from './saver/tekstvak-bijwerken.js';
import { werkOudeGedraaideVormBij } from './saver/gedraaide-vorm-bijwerken.js';
import { zetDraaiSleutel, vulDraaiSleutelAan } from './saver/draaiing-sleutel.js';
import { zetVormOpPagina, zetGedraaideVormOpPagina } from './saver/vorm-op-pagina.js';
import { bouwKnipselAppearance, tekenKnipselInPagina, alInBasis, markeerGebakken, ruimKnipselRestenOp, CATALOGUS_SLEUTEL as KNIPSEL_CATALOGUS } from './saver/vector-snippet.js';
import { ruimOngebruikteObjectenOpMetPauzes } from './saver/objecten-opruimen.js';
import { deelResourcesWeer } from './saver/gedeelde-resources.js';
import { maakOpslagAnnulering, isOpslagGeannuleerd, GEEN_ANNULERING } from './saver/opslag-annuleren.js';
import { bereidIncrementeelVoor, bouwIncrementeleUpdate, vereistVolledigeHerschrijving, herstelOngewijzigdeOutline } from './saver/incrementeel.js';
import { schrijfDocumentgegevens } from './saver/documentgegevens-opslaan.js';
import { schrijfHatchMeta } from './saver/hatch-meta.js';
import { randBinnenRect, rectRondHartlijn, isGedraaideVorm, gedraaideVormRect } from './vorm-rand-inzet.js';
import { schrijfWandJoinMeta } from './saver/wand-join-meta.js';
import { schrijfPlattegrondMeta } from './saver/plattegrond-meta.js';
import { schrijfLabelPlaats } from './saver/meet-label.js';
import { schrijfSchalenInPdf } from './schaal-in-pdf.js';
import { maatlijnAnnotatie, kopVullingSleutels } from './saver/maatlijn-opslaan.js';
import { meetvlakRect } from './saver/meetvlak-opslaan.js';
import { writeDimensionMeasure } from './saver/dimension-measure.js';
import { vlakZijdeTeksten } from '../annotations/measurement.js';
import { zijdeTekstGrootte, zijdeOffsets } from '../annotations/vlak-zijden.js';
import { vlakLabelTekst, toontOmtrek } from '../annotations/vlak-label.js';
import { verzamelSchaalBronnen } from '../annotations/schaal-op-punt.js';
import { attachVectorAP } from './saver/vector-ap.js';
import { isGladdeInkt, inktAppearanceInhoud } from '../annotations/pressure-ink.js';
import { inktSleutels } from './saver/inkt-sleutels.js';
import { houdCalloutVak } from './saver/callout-vak-behoud.js';
import { houdNotitieIcoon } from './saver/notitie-behoud.js';
import { opgeslagenStand, vergeetUiterlijk } from '../annotations/rendering/opgeslagen-uiterlijk.js';
import { MODEL_ID_SLEUTEL } from './flatten-bytes.js';
import { schaalgebiedAppearance } from './saver/scale-region-ap.js';
import { bytesVan as knipselBytesVan } from '../annotations/vector-snippet-store.js';
import { schrijfRadioWaarde } from './saver/radio-fields.js';
import { getAnnotationStorage, getAnnotIdToFieldName } from './form-layer.js';
import { getAnnotationType } from '../plugins/annotation-type-registry.js';
import { laadTemplateDataVoor } from '../symbols/registry.js';
import { metOpslagSlot } from '../plugins/opslag-wissel-slot.js';
import { createPluginPdfAnnotation, renderPluginAnnotationPng, readPluginPdfAnnotation } from '../plugins/plugin-pdf.js';
import i18next from '../i18n/config.js';
import { showMessage } from '../bridge.js';
import { opslaanGeweigerd, isHostAlleenLezen, heeftBeveiligdeInhoud } from './wachtwoord-pdf.js';
import { sessieVoorOpslaan, naOpslaanBeveiliging } from './beveiliging-toepassen.js';
import { isVersleuteld } from './document-beveiliging.js';
import { foutMelding } from './protect-pdf-regels.js';
import { meldOpgeslagen } from '../herstel/haken.js';
import { opslaanVraagtOpslaanAls } from './handtekeningen/opslaan.js';
import { opslaanNaarOpslaanAls } from './bestand-openen.js';

// Sub-modules
import { hexToRgb, buildBorderStyle, computeAnnotFlags, mapFontToPdfName,
  ensureAcroFormFonts, stripPdfAMetadata, generateAppearanceStream, zetDoorzichtigheidInAp, tekstvakFontDict, boogHoekenNaRotatie,
  randSleutelZonderRand, markeerZonderRand, onzichtbaarVlak, vlakRect, metVulGs, streepOperator } from './saver/utils.js';
import { eigenVulDekking, normaliseerVulkleur } from '../annotations/vul-dekking.js';
import { saveTextEditsToPages } from './saver/text-edits.js';
import { isOntbrekendeGlyfenFout, tekensVoorMelding } from '../text/glyf-dekking.js';
import { tekstOngewijzigd, werkVeldWeergavenBij } from './saver/veld-lettertype.js';
import { zetOpgemaaktTekstveld, rondOpgemaakteVeldenAf } from './saver/veld-opmaak.js';
import { hostFoutMelding } from '../core/host-brug.js';
import { runsToText, dsMargeUitInzet, verticaleVerschuiving } from '../annotations/rendering/textbox-layout.js';
import { saveWatermarksToPages } from './saver/watermarks.js';
import { writeOcrLayers } from './saver/ocr-text-layer.js';
import { maakCjkFontKeten } from './saver/cjk-fonts.js';
import { maakSysteemFontKeten, splitsOpDekking } from './saver/systeem-fonts.js';
import { writeDynamicStamp } from './saver/dynamic-stamp-ap.js';
import { saveBookmarksToOutline } from './saver/bookmarks.js';
import { applyEditsToPdf, hasEdits, editsAfterSave } from '../accessibility/struct-edits.js';
import { notifyStructEditsSaved } from '../accessibility/struct-tree-events.js';
import { saveStylePresetsToCatalog } from './saver/style-presets.js';
import { slaPaginaLabelsOp } from './pagina-labels.js';
import { pasBijlagenToe } from './bijlagen.js';
import { schrijfAnnotatieLagen, ocVoorAnnotatie, laagstandZonderEigenLagen } from './saver/annotatie-lagen.js';
import { schrijfStandaardLaagstand } from './lagen-boom.js';
import { standaardOmTeBewaren, naOpslaan as lagenNaOpslaan, verhuisLaagstand } from './lagen-schakelen.js';
import { bouwBijlageAnnotatie, origineleBijlage, bijlageBewerkt } from './bijlage-annotatie.js';
import { bijlageInhoud } from '../annotations/bijlage-store.js';
import { layersForSave, currentLayerId } from '../annotations/annotatie-lagen.js';
import { vormVan, vakPadPdf } from '../annotations/rendering/textbox-vorm.js';
import { annotationsForSave as annotationsForSharedReviewSave, afterPdfSaved } from '../review/shared-review-hooks.js';
import { heeftNietWinAnsi, pdfTextString, toWinAnsiText, winAnsiLiteral, asciiPdfName } from './saver/pdf-text.js';
import { typemachineVak, typemachineRegelBreedte } from './saver/typemachine.js';
import { catmullRomSpline } from '../tools/tools/spline-tool.js';
import { buildFilledAreaAP, buildMeasureAreaAP, buildPolylineMeasureAP,
  buildWallAP, buildCloudAP, buildSplineArrowAP,
  buildStavenreeksAP, buildBetonbalkAP, buildSysteemrasterAP, buildLineAP, calloutLeiderOps, buildPolylineAP, polylijnOmhullende, lijnOmhullende, buildLeiderAP, leiderOmhullende, apLijndikte,
  cloudRectOutlinePts, cloudPolyOutlinePts, hatchFillOps, wolkRandMarge, wolkVakPadPdf } from './saver/appearance-vectors.js';
import { veelhoekGrondvorm } from './saver/veelhoek-grondvorm.js';
import { krommenNaarPdf, VERTICES_TOLERANTIE } from './curve-pdf.js';
import { flattenPath } from '../annotations/curve-path.js';
import { heeftKrommen, padOpScherm, padOngedraaid } from '../annotations/curve-shape.js';
import { draaiPunt, draaiMidden, draaiCm } from './saver/vorm-draaiing.js';
import { pdfDatum, schrijfAlgemeneSleutels, antwoordAnnotaties, schrijfKoppelingen } from './saver/annotatie-algemeen.js';
import { statusLijst } from '../review/status-sets.js';
import { schrijfRuweSleutels } from './saver/ruwe-sleutels.js';
import {
  planBronnen, zuivereVerschuiving, samenvoegen, bronNaOpslaan, veldVingerafdrukken, bewaarBronSleutels, houdSoort,
} from './saver/bron-behoud.js';
import { ankerVan } from './saver/bron-vingerafdruk.js';
import { bouwTellingDict } from './saver/telling.js';
import { isVreemdeTelling, tellingStraal } from '../annotations/telling.js';
import { tekstvakRc, dsTekstDecoratie } from './saver/tekstvak-rc.js';
import { _rotVisualMapper, _remapRect } from './saver/rotatie-mapper.js';
import { stempelAppearance, stempelRect } from './saver/stempel-draaiing.js';
import { makePointMapper, buildTextEditStrikeDict, buildCaretDict, addLoadedMarkupKeys,
  applyGroupLinks, correctionRefKeys, dropOrphanPopups } from './saver/correction-dicts.js';
import { buildTextMarkupDict, bronMarkeringen } from './saver/text-markup-dict.js';
import { buildLinkDict } from './saver/link-opslaan.js';
import { isEigenLink } from './loader/link-laden.js';
import { linkPlanForSave, isTextEditStrike, saveColor } from '../annotations/corrections/model.js';
import { buildStavenreeks, toLocalPrimitives, labelText } from '../annotations/stavenreeks.js';
import { stavenreeksPxPerMm } from '../annotations/stavenreeks-scale.js';
import { buildBetonbalk, approxTextWidth as betonbalkApproxTextWidth } from '../annotations/betonbalk.js';
import { betonbalkBuildOpts } from '../annotations/betonbalk-scale.js';
import { effectiveDraftingLineWidth } from '../annotations/drafting-rules.js';
import { buildSysteemraster, systeemToOps, sparingenToJson } from '../annotations/systeemraster.js';
import { linksNaarJson } from '../annotations/systeem-instance-links.js';
import { systeemTypeToJson } from '../annotations/systeem-typen.js';
import { getSysteemTypeById } from '../annotations/systeem-typen-registry.js';
import { systeemrasterBuildOpts } from '../annotations/systeemraster-scale.js';
import { computeWallShape, resolveWallMaterial } from '../annotations/rendering/walls.js';
import { syncTwoPointGeometry } from '../symbols/two-point.js';

// Tekstvak zoals de WinAnsi-appearance het toont: tekst en runs per teken
// omgezet met toWinAnsiText, zodat afbreekpunten en regelbreedtes over
// dezelfde tekst gaan als de '(...) Tj'-strings. De omzetting werkt per teken,
// dus omgezette runs blijven bij de omgezette tekst horen. ASCII verandert niet.
function winAnsiTekstvak(ann) {
  const origineel = String(ann.text ?? '');
  const runsHoren = Array.isArray(ann.textRuns) && runsToText(ann.textRuns) === origineel;
  return {
    ...ann,
    text: toWinAnsiText(origineel),
    textRuns: runsHoren
      ? ann.textRuns.map(line => (line || []).map(r => ({ ...r, text: toWinAnsiText(r?.text) })))
      : undefined,
  };
}

// Een typemachine-tekst (noWrap) breekt niet af: zijn vak wordt zo breed dat
// elke regel er ook in andere lezers in past (saver/typemachine.js). Elk ander
// vlak komt ongewijzigd terug.
function typemachineVoorOpslag(ann) {
  if (ann?.type !== 'textbox' || !ann.noWrap || !ann.text) return ann;
  return typemachineVak(ann, layoutTextboxForExport(winAnsiTekstvak(ann)));
}

// Het kale object achter een model uit de state-store (zonder proxy), of het
// model zelf. Lezen en schrijven gaat zo zonder de proxy en zonder een update
// van de store per veld; alleen voor wat geen scherm volgt, zoals pdfBron.
const kaalModel = (m) => (m && m[$RAW]) || m;

function remapAnnotationForRotatedPage(annRaw, rot, cw, ch) {
  const m = _rotVisualMapper(rot, cw, ch);
  const ann = { ...annRaw };
  // Bounding rect (also covers box/circle/textbox/etc. dimensions).
  if (['x', 'y', 'width', 'height'].every(k => typeof ann[k] === 'number')) {
    Object.assign(ann, _remapRect(ann, m));
  } else if (typeof ann.x === 'number' && typeof ann.y === 'number') {
    Object.assign(ann, m(ann.x, ann.y));
  }
  // Scalar coordinate pairs.
  const PAIRS = [
    ['startX', 'startY'], ['endX', 'endY'], ['centerX', 'centerY'],
    ['arrowX', 'arrowY'], ['kneeX', 'kneeY'], ['armOriginX', 'armOriginY'],
    ['leaderStartX', 'leaderStartY'], ['leaderEndX', 'leaderEndY'],
    ['labelX', 'labelY'], ['cx', 'cy'],
  ];
  for (const [kx, ky] of PAIRS) {
    if (typeof ann[kx] === 'number' && typeof ann[ky] === 'number') {
      const p = m(ann[kx], ann[ky]); ann[kx] = p.x; ann[ky] = p.y;
    }
  }
  // Boog: met het middelpunt draaien ook de hoeken mee.
  if (ann.type === 'arc' && typeof ann.startAngle === 'number' && typeof ann.endAngle === 'number') {
    Object.assign(ann, boogHoekenNaRotatie(ann, rot));
  }
  // Nested {x,y} objects.
  for (const k of ['vertex', 'point1', 'point2', 'at', 'opsRuimteZaad']) {
    const o = ann[k];
    if (o && typeof o.x === 'number' && typeof o.y === 'number') ann[k] = { ...o, ...m(o.x, o.y) };
  }
  // Arrays of {x,y} points.
  for (const k of ['points', 'path', 'controlPoints', 'vertices']) {
    if (Array.isArray(ann[k])) ann[k] = ann[k].map(p => ({ ...p, ...m(p.x, p.y) }));
  }
  // Verschoven zijdematen van een meetvlak (#1529): een verschuiving is een
  // vector, dus alleen het lineaire deel van de afbeelding (zonder verplaatsing).
  if (ann.measureEdgeLabelOffsets && typeof ann.measureEdgeLabelOffsets === 'object') {
    const nul = m(0, 0);
    const verschoven = {};
    for (const [i, v] of Object.entries(ann.measureEdgeLabelOffsets)) {
      if (v && typeof v.x === 'number' && typeof v.y === 'number') {
        const p = m(v.x, v.y);
        verschoven[i] = { x: p.x - nul.x, y: p.y - nul.y };
      }
    }
    ann.measureEdgeLabelOffsets = verschoven;
  }
  // Holes: array of point rings.
  if (Array.isArray(ann.holes)) {
    ann.holes = ann.holes.map(r => Array.isArray(r) ? r.map(p => ({ ...p, ...m(p.x, p.y) })) : r);
  }
  // Text-markup rectangles (highlight/underline/strikeout quadpoints).
  if (Array.isArray(ann.rects)) {
    ann.rects = ann.rects.map(r => (typeof r.width === 'number') ? { ...r, ..._remapRect(r, m) } : r);
  }
  // Textbox multi-leaders.
  if (Array.isArray(ann.leaders)) {
    ann.leaders = ann.leaders.map(l => {
      const nl = { ...l };
      if (typeof l.tipX === 'number' && typeof l.tipY === 'number') { const p = m(l.tipX, l.tipY); nl.tipX = p.x; nl.tipY = p.y; }
      if (typeof l.kneeX === 'number' && typeof l.kneeY === 'number') { const p = m(l.kneeX, l.kneeY); nl.kneeX = p.x; nl.kneeY = p.y; }
      return nl;
    });
  }
  return ann;
}

// Afbeeldingsbytes uit ann.imageData voor pdf-lib-embedding. Normaal een
// data:-URL; een blob:-URL (regressie of oude sessie-staat, #352) wordt via
// fetch gelezen zodat de afbeelding alsnog in het bestand belandt in plaats
// van een leeg stempel. Het formaat komt uit de bytes, niet uit de URL. Een
// GIF, BMP, WebP of SVG (pdf-lib sluit alleen PNG en JPEG in) wordt eerst
// PNG: anders faalde embedPng en was het stempel na heropenen weg (#749).
async function imageBytesFromDataUrl(dataUrl) {
  return insluitBytes(dataUrl);
}

// Gedeclareerd in het deel hieronder, dat save-document.test.mjs los draait.
export { schrijfFormulierWaarden };

// Save PDF with annotations
// Eén save tegelijk. Twee overlappende saves (Ctrl+S twee keer snel, of
// opslaan-bij-sluiten tijdens een lopende save) lazen allebei dezelfde
// basisbytes en schreven na elkaar: de tweede overschreef het resultaat
// van de eerste, en de verversing na text-edits (reloadFromBytes) liep dan
// door elkaar. De tweede aanroep wacht nu op de eerste en werkt daarna op
// het bijgewerkte document. (#345)
let _saveBezig = null;
// Een herstelmomentopname (bouwMomentopname) die nog loopt: een echte save
// wacht daarop, zodat de twee niet door elkaar heen de text-edit-administratie
// (_pendingBakeInfo) bijwerken.
let _momentopnameBezig = null;

/**
 * Meldt en weigert het opslaan van een beveiligde PDF waarvan de beveiliging
 * niet terug te schrijven is (wachtwoord-pdf.js).
 */
function weigerOpslaanBeveiligd(doc) {
  if (!opslaanGeweigerd(doc)) return false;
  showMessage(i18next.t('protectedPdfReadOnly'));
  return true;
}

/**
 * De ingevulde waarden van de formuliervelden (AnnotationStorage van pdf.js)
 * in het pdf-lib-document zetten. Ook voor een paginabewerking die het
 * document uit nieuwe bytes herlaadt (samenvoegen): die waarden staan anders
 * alleen in het pdf.js-document dat daarbij weggaat.
 */
function schrijfFormulierWaarden(pdfDocLib, activeDoc, { weigerOntbrekend = false } = {}) {
  const storage = getAnnotationStorage(activeDoc);
  const fieldNameMap = getAnnotIdToFieldName(activeDoc);
  let gezet = 0;
  const opgemaakt = [];
  if (storage && storage.size > 0 && fieldNameMap.size > 0) {
    try {
      const form = pdfDocLib.getForm();
      for (const [annotId, fieldName] of fieldNameMap.entries()) {
        const storedValue = storage.getRawValue(annotId);
        if (storedValue === undefined) continue;
        try {
          const field = form.getField(fieldName);
          gezet += 1;
          if (field instanceof PDFTextField) {
            // Een ongewijzigde waarde houdt zijn bestaande weergave (#1154).
            const tekst = storedValue.value != null ? String(storedValue.value) : '';
            // Getalopmaak (#1442): de weergave toont de opgemaakte tekst, de waarde blijft het getal.
            if (zetOpgemaaktTekstveld(field, tekst, opgemaakt)) { /* afgehandeld */ }
            else if (!tekstOngewijzigd(field, tekst)) field.setText(tekst);
          } else if (field instanceof PDFCheckBox) {
            storedValue.value ? field.check() : field.uncheck();
          } else if (field instanceof PDFDropdown) {
            if (storedValue.value != null) field.select(storedValue.value);
          } else if (field instanceof PDFRadioGroup) {
            schrijfRadioWaarde(field, storedValue.value, annotId);
          } else if (field instanceof PDFOptionList) {
            if (storedValue.value != null) {
              const vals = Array.isArray(storedValue.value) ? storedValue.value : [storedValue.value];
              field.select(vals);
            }
          }
        } catch (fieldErr) {
          // Skip fields that can't be set (e.g. read-only, signature, etc.)
        }
      }
    } catch (formErr) {
      console.warn('Failed to persist form field values:', formErr);
    }
  }
  // De nieuwe weergaven in het lettertype van het veld zelf (#1154); wat
  // daarna nog een weergave nodig heeft, maakt pdf-lib bij het opslaan.
  if (gezet > 0) werkVeldWeergavenBij(pdfDocLib, { weigerOntbrekend });
  if (opgemaakt.length > 0) rondOpgemaakteVeldenAf(pdfDocLib, opgemaakt);
  return gezet;
}

export async function savePDF(saveAsPath = null, opties = {}, activeDoc = getActiveDocument()) {
  if (!activeDoc?.pdfDoc || !state.documents.includes(activeDoc) || activeDoc._centralReviewOpening) return false;
  // Beveiligd en de beveiliging is niet terug te schrijven: nooit opslaan
  // (ook niet als kopie), zodat het origineel beveiligd blijft. Met een
  // beveiligingssessie schrijft opslaan dezelfde beveiliging terug (#378).
  if (weigerOpslaanBeveiligd(activeDoc)) return false;
  // Door de gastsite alleen-lezen geopend (#704): niet terugschrijven naar de
  // site; "Opslaan als" (een download) mag wel, zo gaat er niets verloren.
  if (!saveAsPath && isHostAlleenLezen(activeDoc)) {
    // Een oudere versie (#712) zegt dat ook zo.
    showMessage(i18next.t(activeDoc.hostVersie ? 'hostVersionSaveBlocked' : 'hostReadOnlySave'));
    return false;
  }
  const currentPath = activeDoc?.filePath;
  // Redirect to "Save As" for untitled docs. These now have a temp-file
  // `filePath` (so they render via the real pipeline), so we ALSO check the
  // `isUntitled` flag — otherwise "Save" would silently overwrite the temp
  // file and the user would never be asked where to keep their document.
  if (opslaanVraagtOpslaanAls(activeDoc) && !saveAsPath) {
    return await savePDFAs(activeDoc);
  }

  // Files opened from an email attachment live in Outlook's secure temp
  // cache. Outlook keeps a lock on that copy (in-place saves fail with a
  // sharing violation), and anything written there is invisible to the email
  // and cleaned up with the cache anyway. Route straight to "Save As", same
  // as untitled documents.
  const OUTLOOK_TEMP = /[\\/]INetCache[\\/]Content\.Outlook[\\/]|Microsoft\.OutlookForWindows/i;
  if (!saveAsPath && OUTLOOK_TEMP.test(currentPath)) {
    return await savePDFAs(activeDoc);
  }

  // Alleen-lezen geopend omdat het bestand niet te vergrendelen was of het
  // kenmerk alleen-lezen heeft (#1005, bv. een SharePoint-bibliotheek met
  // alleen leesrechten of een bestand dat een andere app open heeft): niet
  // terugschrijven, maar Opslaan als.
  if (!saveAsPath && opslaanNaarOpslaanAls(activeDoc)) {
    return await savePDFAs(activeDoc);
  }

  if (_momentopnameBezig) await _momentopnameBezig.catch(() => {});

  // Loopt er al een save, dan eerst die afwachten: pas daarna is bekend of
  // dit document nog intacte handtekeningen heeft (anders vroeg een tweede
  // Ctrl+S tijdens het opslaan nogmaals).
  if (_saveBezig) {
    await _saveBezig.catch(() => {});
    return savePDF(saveAsPath, opties, activeDoc);
  }

  // Ondertekend document: gewoon opslaan maakt de handtekeningen ongeldig.
  // De vraag wacht op een lopende verificatie en staat maar één keer open per
  // document.
  if (!opties.zonderHandtekeningVraag) {
    const { bevestigOpslaanMetHandtekeningen } = await import('./handtekeningen/verificatie.js');
    if (!(await bevestigOpslaanMetHandtekeningen(activeDoc, saveAsPath))) return false;
  }

  if (_saveBezig) {
    await _saveBezig.catch(() => {});
    return savePDF(saveAsPath, { ...opties, zonderHandtekeningVraag: true }, activeDoc);
  }
  if (!state.documents.includes(activeDoc)) return false;
  const doel = saveAsPath || activeDoc?.saveTargetPath || currentPath;
  // Opslaan en een extensiewissel sluiten elkaar uit (#550): tijdens een
  // wissel staat het annotatietype van een extensie even niet in het register
  // en zou de saver die annotaties weglaten. De save begint pas na een lopende
  // wissel, en een nieuwe wissel wacht tot de save klaar is. _saveBezig staat
  // meteen, zodat een tweede save ook tijdens het wachten op de eerste wacht.
  // `opties.annulering` (saver/opslag-annuleren.js): een eigen annulering van
  // de aanroeper; zonder maakt de save er zelf een voor de knop Annuleren.
  _saveBezig = metOpslagSlot(() => _savePDFNu(saveAsPath, activeDoc, { annulering: opties.annulering })).finally(() => { _saveBezig = null; });
  const gelukt = await _saveBezig;
  // Opgeslagen: de herstelmomentopname van dit document is niet meer nodig.
  if (gelukt && activeDoc) meldOpgeslagen(activeDoc);
  // Gedeelde beoordeling (#237): mijn wijzigingen publiceren bij opslaan.
  if (gelukt && activeDoc) afterPdfSaved(activeDoc);
  if (gelukt && activeDoc) {
    // De vorige uitkomst gold voor het oude bestand: opnieuw verifiëren. Het
    // nieuwe verzoek maakt lopende en eerdere uitkomsten direct ongeldig en
    // zet de belofte klaar vóór savePDF terugkeert, zodat een volgende
    // opslaanvraag erop wacht.
    try {
      const { moetOpnieuwVerifieren } = await import('./handtekeningen/opslaan.js');
      if (moetOpnieuwVerifieren(activeDoc)) {
        const { verifieerHandtekeningen } = await import('./handtekeningen/verificatie.js');
        verifieerHandtekeningen(activeDoc, doel)
          .catch(e => console.warn('[handtekening] opnieuw verifiëren na opslaan mislukt:', e));
      }
    } catch (e) {
      console.warn('[handtekening] opnieuw verifiëren na opslaan mislukt:', e);
    }
  }
  return gelukt;
}

/**
 * Het document zoals opslaan het zou schrijven, maar alleen met de annotaties
 * uit het model en zonder iets weg te schrijven (Alles vlakken, #615). De
 * annotaties die deze save schreef, hebben een objectnummer boven
 * `eersteNieuwObject`.
 * Met `annulering` (saver/opslag-annuleren.js) te stoppen; dan gooit het
 * OpslagGeannuleerd.
 * @returns {Promise<{pdfDocLib: PDFDocument, eersteNieuwObject: number}>}
 */
export async function bouwAnnotatieDocument(activeDoc = getActiveDocument(), { annulering = null } = {}) {
  if (!activeDoc?.pdfDoc) throw new Error('no document');
  if (_saveBezig) await _saveBezig.catch(() => {});
  return metOpslagSlot(() => _savePDFNu(null, activeDoc, { alleenAnnotaties: true, annulering }));
}

/**
 * Herstelmomentopname (js/herstel/): de bytes die opslaan nu zou schrijven,
 * zonder iets weg te schrijven of het document als opgeslagen te markeren,
 * zonder laadvenster en zonder melding bij een fout (die gaat naar de
 * aanroeper). pdf-lib geeft de event-loop vaker ruimte dan bij gewoon opslaan
 * en elke pagina krijgt een pauze, zodat de bediening blijft reageren.
 * @returns {Promise<Uint8Array>}
 */
export async function bouwMomentopname(doc, { deelKopie = false } = {}) {
  if (!doc?.pdfDoc) throw new Error('no document');
  // Ontsleutelde inhoud van een beveiligd bestand komt niet in het herstel.
  if (heeftBeveiligdeInhoud(doc)) throw new Error('password-protected documents are not snapshotted');
  if (_saveBezig) await _saveBezig.catch(() => {});
  if (_momentopnameBezig) await _momentopnameBezig.catch(() => {});
  // `deelKopie`: the bytes leave the app (copy without prices), so the
  // recovery-only record of redacted areas does not travel with them.
  const taak = metOpslagSlot(() => _savePDFNu(null, doc, { momentopname: true, deelKopie }));
  const klaar = taak.then(() => {}, () => {});
  _momentopnameBezig = klaar;
  klaar.then(() => { if (_momentopnameBezig === klaar) _momentopnameBezig = null; });
  return taak;
}

/** Objecten per pauze bij een momentopname (gewoon opslaan: 5000, pdf-lib-snelheid.js). */
const MOMENTOPNAME_OBJECTEN_PER_TIK = 500;

async function _savePDFNu(saveAsPath, activeDoc, { alleenAnnotaties = false, momentopname = false, deelKopie = false, annulering: eigenAnnulering = null } = {}) {
  const currentPath = activeDoc?.filePath;
  const sourcePdf = activeDoc?.pdfDoc;
  const appliedRotations = {};
  const stillCurrent = () => state.documents.includes(activeDoc)
    && activeDoc.pdfDoc === sourcePdf && activeDoc.filePath === currentPath;
  // The structure edits (tags panel, #384) this save writes. The panel puts a
  // new object on the document per edit, so after the save an edit made
  // during it is told apart by reference and kept (editsAfterSave).
  let opgeslagenStructEdits = null;
  const changedDuringSave = () => new Error(i18next.t('documentChangedDuringSave', {
    defaultValue: 'The document changed while saving. Save again.',
  }));
  // Annuleren (#766): de knop in het voortgangsvenster en Esc stoppen de save
  // op het eerstvolgende veilige punt (saver/opslag-annuleren.js). Een
  // herstelmomentopname is nooit te annuleren; een annulering van de
  // gebruiker raakt haar dus niet.
  const annulering = momentopname ? GEEN_ANNULERING : (eigenAnnulering || maakOpslagAnnulering());
  const toonVoortgang = () => showLoading(
    annulering.geannuleerd
      ? i18next.t('saveCancelling', { defaultValue: 'Cancelling the save…' })
      : i18next.t('savingPdf', { defaultValue: 'Saving PDF…' }),
    // Na het punt zonder terugkeer blijft de knop staan, maar uit.
    { annuleren: () => annulering.annuleer(), annulerenUit: !annulering.kanAnnuleren },
  );
  // Alles vlakken (alleenAnnotaties) heeft een eigen voortgangsvenster.
  const eigenVenster = !momentopname && !alleenAnnotaties;
  const stopVoortgang = eigenVenster ? annulering.opWijziging(toonVoortgang) : null;
  try {
    if (eigenVenster) toonVoortgang();

    // Get original PDF bytes (from cache or disk, with memory key fallback for untitled docs)
    let existingPdfBytes = getCachedPdfBytes(currentPath);
    if (!existingPdfBytes) {
      if (activeDoc) {
        existingPdfBytes = getCachedPdfBytes(`__memory__${activeDoc.id}`);
      }
    }
    if (!existingPdfBytes) {
      existingPdfBytes = await annulering.wacht(readBinaryFile(currentPath));
    }

    // Incrementeel opslaan (#679, voorkeur, standaard uit): alleen voor een
    // echte save. pdf-lib werkt de documentgegevens dan pas bij ná de
    // momentopname van de objecten (bereidIncrementeelVoor), zodat /Info
    // onder de wijzigingen valt; het resultaat is verder hetzelfde.
    const incrementeelGevraagd = !momentopname && !alleenAnnotaties
      && state.preferences?.incrementalSave === true;
    const pdfDocLib = momentopname
      ? await PDFDocument.load(existingPdfBytes, { parseSpeed: MOMENTOPNAME_OBJECTEN_PER_TIK })
      : await annulering.wacht(PDFDocument.load(existingPdfBytes, incrementeelGevraagd ? { updateMetadata: false } : undefined));
    const incrementeelPlan = incrementeelGevraagd
      ? bereidIncrementeelVoor(existingPdfBytes, pdfDocLib, { vereistVolledig: vereistVolledigeHerschrijving(activeDoc) })
      : null;
    // Een voorbeeld van het importvenster kan inhoud missen en wordt nooit
    // als document opgeslagen (#400).
    {
      const { isVoorbeeldPdf } = await import('./cad-import-logica.js');
      if (isVoorbeeldPdf(pdfDocLib, { PDFName })) throw new Error(i18next.t('previewPdfRefused'));
    }
    // Alles met een hoger objectnummer maakt deze save zelf aan — zie het
    // knipsel-opruimen vlak voor pdfDocLib.save().
    const eersteNieuwObject = pdfDocLib.context.largestObjectNumber;
    const oudeKnipselStempels = [];

    // Strip PDF/A metadata — saved file no longer conforms to PDF/A
    if (activeDoc && activeDoc.pdfaCompliance) {
      stripPdfAMetadata(pdfDocLib);
    }

    // CJK-fonts voor tekstvak-appearances; pas geladen als een tekstvak ze nodig heeft.
    const cjkKeten = maakCjkFontKeten(pdfDocLib);
    // Gekozen lettertypen ingebed in tekstvakken en callouts (#1020).
    const systeemFonts = maakSysteemFontKeten(pdfDocLib);
    // Get the PDF pages
    const pages = pdfDocLib.getPages();
    const context = pdfDocLib.context;

    // Persist interactive form field values from AnnotationStorage
    schrijfFormulierWaarden(pdfDocLib, activeDoc, { weigerOntbrekend: true });

    // Ensure AcroForm DR (Default Resources) has fonts for FreeText annotations.
    // PDF viewers resolve font names in DA strings through these resources.
    const doc = activeDoc;
    // Gedeelde beoordeling (#237): het PDF houdt zijn eigen annotaties; de
    // gedeelde staan in de beoordelingsmap tot de gebruiker ze importeert.
    // Extensions may still change the model (onBeforeSave); they are awaited first.
    await runBeforeSaveHooks({ documentId: doc.id, saveAs: !!saveAsPath });
    const docAnnotations = annotationsForSharedReviewSave(doc);
    const scaleSources = verzamelSchaalBronnen(doc);
    const ftAnnotations = docAnnotations.filter(a => a.type === 'textbox' || a.type === 'callout');
    if (ftAnnotations.length > 0) {
      // Collect all font names actually used
      const usedFonts = new Set();
      const embeddedFonts = new Map();
      for (const ann of ftAnnotations) {
        const embedded = await systeemFonts.voor(ann.fontFamily, !!ann.fontBold, !!ann.fontItalic);
        if (embedded) embeddedFonts.set(embedded.naam, embedded.font.ref);
        else usedFonts.add(mapFontToPdfName(ann.fontFamily, ann.fontBold, ann.fontItalic));
      }
      ensureAcroFormFonts(pdfDocLib, context, usedFonts, embeddedFonts);
    }

    // Annotatielagen (#468): per laag een OCG in /OCProperties, zodat de lagen
    // ook in andere lezers aan en uit kunnen. Een document zonder lagen geeft
    // null en laat het bestand hier ongemoeid (saver/annotatie-lagen.js).
    const laagOcgs = schrijfAnnotatieLagen(pdfDocLib, layersForSave(doc), {
      standaardNaam: i18next.t('ribbon:annotationLayers.defaultName'),
      huidigeLaag: currentLayerId(doc),
    });

    // De laagstand als standaard (#377): na "Als standaard instellen" in het
    // paneel Lagen gaat de geschakelde stand van de tekening als /D /ON /OFF
    // het bestand in. De eigen annotatielagen staan er net al in; een
    // overgenomen laag van de tekening ('ocg-…') niet: die volgt deze stand.
    const laagStandaard = standaardOmTeBewaren(doc);
    if (laagStandaard) {
      laagstandZonderEigenLagen(laagStandaard, laagOcgs);
      schrijfStandaardLaagstand(pdfDocLib, laagStandaard);
    }

    // Wat deze save per model schreef, om daarna pdfBron bij te werken
    // (saver/bron-behoud.js).
    const geschreven = [];
    // Annotations whose stored appearance this save replaces with a drawing of
    // the app: after it the screen draws them from their settings too (#1636).
    const nieuwGetekend = [];

    // Group annotations by page
    const annotationsByPage = {};
    for (const ann of docAnnotations) {
      if (!annotationsByPage[ann.page]) {
        annotationsByPage[ann.page] = [];
      }
      annotationsByPage[ann.page].push(ann);
    }

    // Process each page
    for (let pageIndex = 0; pageIndex < pages.length; pageIndex++) {
      // Momentopname: de bediening krijgt na elke pagina even ruimte.
      if (momentopname) await new Promise((r) => setTimeout(r, 0));
      // Veilig punt per pagina (#766).
      await annulering.punt();
      const pageNum = pageIndex + 1;
      const page = pages[pageIndex];

      // Apply page rotation if set (combine with existing PDF rotation)
      const appRotation = (activeDoc.pageRotations?.[pageNum] || 0);
      appliedRotations[pageNum] = appRotation;
      if (appRotation) {
        const existingDeg = page.getRotation().angle;
        page.setRotation(degrees(existingDeg + appRotation));
      }

      // Total displayed rotation of this page (native /Rotate + any in-app
      // rotation just applied). Annotation coordinates are stored in this
      // rotated visual space; on rotated pages we remap them to the unrotated
      // page frame before writing so they don't drift on reopen.
      const pageRot = (((page.getRotation().angle) % 360) + 360) % 360;

      const pageAnnotations = annotationsByPage[pageNum] || [];
      for (const ann of pageAnnotations) {
        if (ann.cloudVertex != null) syncCloudNote(ann, pageAnnotations);
      }

      // DATAVERLIES-WACHTER: annotaties laden lui per pagina, en bij zware
      // bestanden (stempel-extractie) kan dat tientallen seconden duren. Het
      // model is voor zo'n pagina dan nog leeg; de vervang-logica hieronder
      // zou alle bestaande annotaties van die pagina strippen en er niets
      // voor terugzetten. Zolang een pagina niet geladen is, is het BESTAND
      // de waarheid: alles ongemoeid laten.
      // _annotationPagesReady wordt pas ná de conversie gezet;
      // _loadedAnnotationPages markeert al bij de start van het laden
      // (dedupe) en is hier dus NIET betrouwbaar: onder belasting kan het
      // laden tientallen seconden duren en zou een save in dat venster de
      // pagina alsnog wissen.
      const pageAnnotsLoaded = activeDoc._annotationPagesReady
        ? activeDoc._annotationPagesReady.has(pageNum)
        : (activeDoc._loadedAnnotationPages
          ? activeDoc._loadedAnnotationPages.has(pageNum) : true);
      // Ongeldige toestand: model bevat annotaties voor een pagina die als
      // "niet geladen" te boek staat. Doorschrijven zou ze verdubbelen
      // (bestaande blijven staan én het model komt erbij). Dit trad op
      // wanneer de gereedheids-sets gewist werden terwijl doc.annotations
      // bleef staan (sluiten-met-opslaan). Breek af vóór de schijfschrijfactie.
      if (!pageAnnotsLoaded && pageAnnotations.length > 0) {
        console.warn(`[saver] pagina ${pageNum}: ${pageAnnotations.length} model-annotaties maar pagina niet als geladen gemarkeerd — opslaan afgebroken om duplicaten te voorkomen`);
        throw changedDuringSave();
      }

      // Build annotations array: keep existing annotations we don't handle (widgets, links, etc.)
      // and replace the ones we do with our document annotations (which is the source of truth)
      // '/Caret' (#508) hoort bij de 'caret'-tak van de converter: de een zonder
      // de ander verdubbelt of verliest invoegtekens bij elke save.
      const handledSubtypes = new Set([
        '/Highlight', '/Underline', '/StrikeOut', '/Squiggly',
        '/Square', '/Circle', '/Line', '/Ink', '/PolyLine', '/Polygon',
        '/Text', '/FreeText', '/Stamp', '/Caret', '/FileAttachment'
      ]);
      let annotsArray = [];
      const inlineHighlights = new Map();
      const verwijderdeRefs = []; // weggehaald en uit het model herschreven
      const annotsRef = page.node.get(PDFName.of('Annots'));
      if (annotsRef) {
        const lookedUp = context.lookup(annotsRef);
        if (lookedUp instanceof PDFArray) {
          for (const [slot, ref] of lookedUp.asArray().entries()) {
            if (!pageAnnotsLoaded) {
              annotsArray.push(ref); // Pagina niet geladen: bestand is de waarheid
              continue;
            }
            const dict = context.lookup(ref);
            const subtype = dict?.get?.(PDFName.of('Subtype'))?.toString();
            // Een link van de app (#953) staat in het model en wordt herschreven;
            // elke andere link (inhoudsopgave, webadres) blijft zoals hij was.
            const eigenLink = subtype === '/Link' && isEigenLink(context, dict);
            if (!subtype || (!handledSubtypes.has(subtype) && !eigenLink) || isShxTextDictionary(dict, context)) {
              annotsArray.push(ref); // Keep annotations we don't manage
            } else if (subtype === '/Square' && readPluginPdfAnnotation(dict, context) &&
                       !getAnnotationType(readPluginPdfAnnotation(dict, context).type)) {
              annotsArray.push(ref); // Preserve plugin data while its extension is unavailable.
            } else if (dict.get(PDFName.of('OPS_SnippetKey'))) {
              oudeKnipselStempels.push(ref); // wordt vervangen; resten opruimen
            } else {
              if (ref instanceof PDFDict && subtype === '/Highlight') inlineHighlights.set(inlineHighlightId(slot), ref);
              verwijderdeRefs.push(ref);
            }
          }
        }
      }

      // Skip pages with no changes: no annotations from us and no existing handled annotations removed
      if (pageAnnotations.length === 0 && !annotsRef) continue;

      // Helpers to convert viewport coordinates back to PDF coordinates (handles CropBox offsets)
      const cropBox = page.getCropBox();
      const viewLeft = cropBox.x;
      const viewTop = cropBox.y + cropBox.height;
      const convertX = (canvasX) => canvasX + viewLeft;
      const convertY = (canvasY) => viewTop - canvasY;

      // Proefleescorrecties (#508): een doorhaling wordt alleen als kind van een
      // vervanging geschreven als haar invoegteken op deze pagina staat. Correcties
      // rekenen per punt om (geen assen-uitgelijnd vak na het draaien).
      const plan = linkPlanForSave(pageAnnotations);
      const gekoppeldeKinderen = new Set(plan.links.map(l => l.childId));
      const puntNaarPdf = makePointMapper(pageRot, cropBox);
      // Gewone markeringen die al zonder /OPS_TextDir in het bestand stonden
      // (#527): hun quads geven bij het herschrijven de leesrichting.
      const markeringBronnen = bronMarkeringen(context, verwijderdeRefs);
      const refById = new Map();
      const dictById = new Map();
      // /NM per pagina uniek: een kopie draagt de naam van het origineel mee.
      const gebruikteNm = new Set();
      // Bijlage-annotaties die ongemoeid blijven (#376, zie 'fileAttachment').
      const behoudenBijlagen = new Set();

      // Annotaties uit het bestand die niet veranderden, blijven zoals ze
      // waren; met alleen een andere vorm krijgen ze alleen nieuwe geometrie;
      // anders worden ze herschreven op hun eigen objectnummer (#629, zie
      // saver/bron-behoud.js). Niet bij Alles vlakken (dat zoekt elke
      // annotatie op haar model-id) en niet op een pagina die de app draaide.
      const bronPlannen = (alleenAnnotaties || appRotation) ? new Map()
        : planBronnen(context, pageAnnotations, new Set(verwijderdeRefs.map((r) => r.tag)), {
          inlineHighlights,
          verwachteLaag: (a) => ocVoorAnnotatie(laagOcgs, a),
          standaardLaag: ocVoorAnnotatie(laagOcgs, {}),
          ruw: kaalModel,
        });
      // Flattening and printing: what the screen shows as the file has it goes
      // onto the page as the file has it (#1636).
      // A note is not among them: flattened, its text would be gone.
      const toontBestand = (a) => a.type !== 'comment' && opgeslagenStand(a);
      const vlakPlannen = alleenAnnotaties && !appRotation && pageAnnotations.some(toontBestand)
        ? planBronnen(context, pageAnnotations.filter(toontBestand), new Set(verwijderdeRefs.map((r) => r.tag)), { inlineHighlights, ruw: kaalModel })
        : new Map();
      // The shift in PDF points of an annotation that only moved, or null.
      const pdfVerschuiving = (ann) => {
        const schuif = zuivereVerschuiving(ann);
        const anker = ann.pdfBron?.anker;
        if (!schuif || !anker) return null;
        const a = puntNaarPdf(anker.x, anker.y);
        const b = puntNaarPdf(anker.x + schuif.dx, anker.y + schuif.dy);
        return { pdx: b.x - a.x, pdy: b.y - a.y };
      };
      // A callout of another program of which only the line changed course: the
      // text box in the file stays as it was drawn there (#1637).
      const houdVak = (ann, dict, nieuw, lijn, dekking) => {
        const stand = opgeslagenStand(ann);
        const anker = ann.pdfBron?.anker;
        if (!stand?.alleenDoos || !anker || ann.blendMode) return false;
        const a = puntNaarPdf(anker.x, anker.y);
        const b = puntNaarPdf(ann.x, ann.y);
        const c = puntNaarPdf(ann.x - stand.dx, ann.y - stand.dy);
        const mee = ([x0, y0, x1, y1]) => [x0 + b.x - c.x, y0 + b.y - c.y, x1 + b.x - c.x, y1 + b.y - c.y];
        return houdCalloutVak(context, dict, nieuw, {
          lijn, dekking, schuif: { pdx: b.x - a.x, pdy: b.y - a.y },
          doos: { knip: mee(stand.doos.knip), vak: mee(stand.doos.vak) },
        });
      };
      const blijftStaan = new Set(); // ref.tag van wat ongewijzigd in het bestand blijft
      const vasteDicts = new Set(); // woordenboeken die deze save niet aanraakt
      const ouderDicts = new Map(); // model-id -> zo'n woordenboek, alleen om te lezen
      const nmVan = (d) => { try { return d?.get?.(PDFName.of('NM'))?.decodeText?.(); } catch { return undefined; } };
      for (const bp of bronPlannen.values()) {
        if (bp.staat === 'gelijk' || bp.staat === 'deels') {
          blijftStaan.add(bp.ref.tag);
          const nm = nmVan(bp.dict);
          if (nm) gebruikteNm.add(nm);
        }
        if (bp.staat === 'gelijk') vasteDicts.add(bp.dict);
        for (const r of bp.houd) {
          blijftStaan.add(r.tag);
          const d = context.lookup(r);
          vasteDicts.add(d);
          const nm = nmVan(d);
          if (nm) gebruikteNm.add(nm);
        }
      }
      // Vóór het herschrijven: een herschreven annotatie houdt haar nummer,
      // en daarna zou dit het nieuwe woordenboek lezen.
      const correctieSleutels = correctionRefKeys(context, verwijderdeRefs.filter((r) => !blijftStaan.has(r.tag)));

      // Add our annotations
      for (const annRaw of pageAnnotations) {
        // Veilig punt per annotatie; de event-loop krijgt alleen na een
        // partij rekenwerk ruimte (saver/opslag-annuleren.js).
        await annulering.punt();
        const bronPlan = bronPlannen.get(annRaw.id);
        if (bronPlan?.staat === 'gelijk') {
          // Niets veranderd: het object uit het bestand, met alles wat erbij hoort.
          annotsArray.push(bronPlan.ref, ...bronPlan.houd);
          refById.set(annRaw.id, bronPlan.ref);
          ouderDicts.set(annRaw.id, bronPlan.dict);
          // A text box of an earlier version gets the keys other editors
          // read; its appearance stays (saver/tekstvak-bijwerken.js). The
          // dictionary then has a new fingerprint. Not in an incremental
          // save: that adds only what the user changed, and a signed file
          // may not allow a change to an annotation at all.
          // A rotated shape of an earlier version gets room for its border in
          // the /BBox of its appearance (saver/gedraaide-vorm-bijwerken.js).
          // It is also drawn in page coordinates (saver/vorm-op-pagina.js) and
          // gets its angle in the key other editors read (saver/draaiing-sleutel.js).
          const bijgewerkt = !incrementeelPlan && [
            werkOudTekstvakBij(context, bronPlan.dict, pageRot),
            werkOudeGedraaideVormBij(context, bronPlan.dict),
            zetGedraaideVormOpPagina(context, bronPlan.dict),
            vulDraaiSleutelAan(context, bronPlan.dict),
          ].some(Boolean);
          geschreven.push({
            ann: annRaw, dict: bronPlan.dict, dfp: bijgewerkt ? undefined : bronPlan.dfp, velden: bronPlan.velden, anker: ankerVan(kaalModel(annRaw)),
            mee: {
              status: (bronPlan.status || []).map((r) => context.lookup(r)),
              antwoorden: (bronPlan.antwoorden || []).map((r) => context.lookup(r)),
              leiders: (bronPlan.leiders || []).map((r) => context.lookup(r)),
            },
          });
          continue;
        }
        // On rotated pages, remap visual coords into the unrotated page frame
        // so the convert helpers below produce correct PDF coordinates. rot 0
        // returns the annotation unchanged (non-rotated pages untouched).
        // Het vak van een typemachine-tekst eerst op zijn regels (in de
        // weergave, vóór het omrekenen); al het andere blijft hetzelfde object.
        const annVak = normaliseerVulkleur(typemachineVoorOpslag(annRaw));
        const ann = pageRot ? remapAnnotationForRotatedPage(annVak, pageRot, cropBox.width, cropBox.height) : annVak;
        const colorArr = hexToColorArray(ann.color || '#000000');
        // Een wipeout-masker tekent de app altijd dekkend; zijn doorzichtigheid
        // mag dus ook in het bestand niet doorschijnen.
        const opacity = ann.type === 'mask' ? 1 : (ann.opacity !== undefined ? ann.opacity : 1);
        // Aparte vul-doorzichtigheid (PDF /ca). De annotatie-dict kent alleen
        // /CA voor het geheel; een afwijkende vul-alfa leeft normaal in de
        // graphics-state van de appearance-stream. Om hem niet te verliezen bij
        // opslaan bewaren we hem in een eigen sleutel, net als OPS_Subtype en
        // OPS_StampName elders in deze saver.
        const fillOpacity = ann.fillOpacity;
        const borderWidth = ann.lineWidth ?? 2;
        const geometricAP = buildGeometricLineAP({
          annotation: annVak, lineWidth: apLijndikte(borderWidth, { heeftVulling: false }),
          strokeColorHex: ann.strokeColor || ann.color,
          toPdf: p => {
            const q = pageRot ? _rotVisualMapper(pageRot, cropBox.width, cropBox.height)(p.x, p.y) : p;
            return { x: convertX(q.x), y: convertY(q.y) };
          },
        });

        let annotDict;
        let eigenPluginDict = false;
        let calloutLijnOps = ''; // the line of a callout, without its box
        // Een origineel dat ongewijzigd blijft staan in plaats van een nieuwe dict.
        let behoudenRef = null;

        switch (ann.type) {
          case 'highlight':
          case 'textHighlight':
          case 'textStrikethrough':
          case 'textUnderline':
          case 'textSquiggly': {
            // Doorhaling als tekstcorrectie (#508): quads uit de NIET omgerekende
            // annotatie, in tekstvolgorde, met een eigen appearance.
            if (isTextEditStrike(annRaw)) {
              annotDict = buildTextEditStrikeDict(context, annRaw, puntNaarPdf, {
                rgb: hexToColorArray(saveColor(annRaw, pageAnnotations, plan)),
                opacity, pageRot, flags: computeAnnotFlags(annRaw),
                linked: gekoppeldeKinderen.has(annRaw.id), gebruikteNm,
              });
              break;
            }
            // Gewone markering (#527): ook de quads uit de NIET omgerekende
            // annotatie, in leesrichting, met een appearance langs de tekst (zie
            // saver/text-markup-dict.js). Een geladen markering krijgt /IT, /NM
            // en /Subj alleen terug als het model ze heeft. Een gekoppeld kind
            // zonder /IT tekent in de kleur die applyGroupLinks in /C zet.
            annotDict = buildTextMarkupDict(context, annRaw, puntNaarPdf, {
              opacity, pageRot, bronnen: markeringBronnen,
              rgb: gekoppeldeKinderen.has(annRaw.id) ? hexToColorArray(saveColor(annRaw, pageAnnotations, plan)) : undefined,
            });
            addLoadedMarkupKeys(annotDict, ann, gebruikteNm);
            break;
          }

          case 'caret': {
            // Invoegteken (#508). Een /IT /Replace zonder kind op deze pagina
            // wordt een gewone invoeging.
            const karet = plan.stripReplaceIntent.has(annRaw.id) ? { ...annRaw, intent: undefined } : annRaw;
            annotDict = buildCaretDict(context, karet, puntNaarPdf, {
              rgb: hexToColorArray(saveColor(karet, pageAnnotations, plan)),
              opacity, pageRot, flags: computeAnnotFlags(annRaw), gebruikteNm,
            });
            break;
          }

          case 'link': {
            // Hyperlink van de app (#953): standaard /Link met /Dest of /A,
            // /QuadPoints bij een link op tekst. Per punt omgerekend uit de NIET
            // omgerekende annotatie, zoals de tekstmarkeringen.
            annotDict = buildLinkDict(context, annRaw, {
              map: puntNaarPdf,
              paginas: pages,
              flags: computeAnnotFlags(annRaw),
              contents: annRaw.subject ? pdfTextString(annRaw.subject) : null,
            });
            break;
          }

          case 'mask': // wipeout — Square with white IC + OPS_Subtype (set below)
          case 'redaction': // redaction MARK — Square + OPS_Subtype (set below)
          case 'box': {
            // Square annotation
            let bx1 = convertX(ann.x);
            let by1 = convertY(ann.y + ann.height);
            let bx2 = convertX(ann.x + ann.width);
            let by2 = convertY(ann.y);

            // Gedraaid: /Rect is de omhullende van de gedraaide vorm MET de
            // halve rand rondom, net als de /BBox van de appearance
            // (vorm-rand-inzet.js, #1330).
            // Een markering voor weglakken heeft geen appearance: zonder marge.
            if (ann.rotation) {
              [bx1, by1, bx2, by2] = gedraaideVormRect({
                cx: (bx1 + bx2) / 2, cy: (by1 + by2) / 2, w: bx2 - bx1, h: by2 - by1,
              }, ann.rotation, isGedraaideVorm(ann) && !randSleutelZonderRand(ann) ? borderWidth / 2 : 0);
            }

            // Stroke color
            const strokeColorArr = ann.strokeColor ? hexToColorArray(ann.strokeColor) : colorArr;
            const annDictObj = {
              Type: 'Annot',
              Subtype: 'Square',
              Rect: [bx1, by1, bx2, by2],
              // Onzichtbaar vlak (#435): geen randkleur, precies zoals het
              // bestand hem aanleverde. Zonder /C blijft het vlak ook na
              // heropenen onzichtbaar en blijft de rondgang gelijk.
              ...(onzichtbaarVlak(ann) ? {} : { C: strokeColorArr }),
              CA: opacity,
              T: pdfTextString(ann.author || 'User'),
              Contents: pdfTextString(ann.subject || ''),
              M: pdfDatum(ann.modifiedAt),
              F: computeAnnotFlags(ann)
            };

            annDictObj.BS = buildBorderStyle(context, borderWidth, ann.borderStyle);
            // De rand binnen /Rect, met /RD (pdf/vorm-rand-inzet.js). Zonder
            // rand wordt /W straks 0 (markeerZonderRand), dus dan geen inzet.
            if (randBinnenRect(ann)) {
              const binnen = rectRondHartlijn([bx1, by1, bx2, by2], randSleutelZonderRand(ann) ? 0 : borderWidth);
              annDictObj.Rect = binnen.rect;
              annDictObj.RD = binnen.rd;
            }

            // Add interior color (fill) if specified
            if (hasFill(ann.fillColor)) {
              annDictObj.IC = hexToColorArray(ann.fillColor);
            }
            // Kruis (beide diagonalen): privésleutel voor de rondgang; de
            // AP-stream hieronder tekent de diagonalen ook voor andere lezers.
            if (ann.type === 'box' && ann.cross) {
              annDictObj.OPS_Cross = true;
            }
            // Maskeer round-trips via the subtype key; other viewers see a
            // plain white-filled square (correct degradation).
            if (ann.type === 'mask') {
              annDictObj.OPS_Subtype = PDFString.of('mask');
              annDictObj.IC = hexToColorArray('#ffffff');
            }
            // Redaction MARK (not yet applied): round-trip via the subtype key so
            // pending marks survive save+reopen instead of being silently dropped.
            // Other viewers degrade to a plain filled square; the content under
            // it is still in the file until the mark is applied, which removes
            // that content from the pages (redaction.js, #762).
            if (ann.type === 'redaction') {
              const rcol = (typeof ann.overlayColor === 'string' && ann.overlayColor.startsWith('#')) ? ann.overlayColor : '#000000';
              annDictObj.OPS_Subtype = PDFString.of('redaction');
              annDictObj.IC = hexToColorArray(rcol);
            }

            if (ann.rotation) annDictObj.OPS_Rotation = ann.rotation;

            annotDict = context.obj(annDictObj);
            // Arcering uit het eigenschappenpaneel (#621): de sleutels voor de
            // rondgang; de appearance tekent haar (generateAppearanceStream).
            if (ann.type === 'box') schrijfHatchMeta(annotDict, ann, context, ann.strokeColor || ann.color || '#000000');
            break;
          }

          // Vectorknipsel: een gebied uit een andere PDF, vectorieel geplakt.
          // Zolang het niet is vastgezet leeft het als stempel met een
          // vectoriele appearance — zichtbaar in elke lezer, en bij heropenen
          // weer een verplaatsbaar object. Zie saver/vector-snippet.js.
          case 'vectorSnippet': {
            // Vastgezet en al opgeslagen: het staat in de basisbytes. Nogmaals
            // tekenen zou het dubbel in de pagina zetten.
            if (alInBasis(ann, currentPath)) break;
            const kx1 = convertX(ann.x);
            const ky1 = convertY(ann.y + ann.height);
            const kx2 = convertX(ann.x + ann.width);
            const ky2 = convertY(ann.y);
            const kRect = [kx1, ky1, kx2, ky2];

            const bronBytes = knipselBytesVan(ann.snippetKey);
            if (!bronBytes) {
              console.warn(`[saver] knipsel ${ann.id}: bronbytes ontbreken (sleutel ${ann.snippetKey}) — overgeslagen`);
              break;
            }
            let gebouwd;
            try {
              gebouwd = await bouwKnipselAppearance(pdfDocLib, {
                bronBytes,
                srcBox: ann.srcBox,
                rect: kRect,
                sleutel: ann.snippetKey,
                paginaIndex: 0,
                paginaRot: pageRot,
                bewaarBron: !ann.flattened,
                opacity,
                lijnKleur: ann.lijnKleur || null,
              });
            } catch (err) {
              console.warn(`[saver] knipsel ${ann.id} kon niet worden ingebed:`, err.message);
              break;
            }

            // Vastgezet: het XObject gaat de inhoudstroom van de pagina in en er
            // komt geen annotatie. Daarna is het gewone pagina-inhoud — niet
            // meer te verplaatsen, wel nog steeds vector.
            if (ann.flattened) {
              try {
                await tekenKnipselInPagina(page, gebouwd.ingebed.ref, gebouwd.plaatsing, opacity, ann.belowContent === true);
              } catch (err) {
                console.warn(`[saver] knipsel ${ann.id} vastleggen mislukt:`, err.message);
              }
              break;
            }

            annotDict = context.obj({
              Type: 'Annot',
              Subtype: 'Stamp',
              Rect: kRect,
              CA: opacity,
              T: pdfTextString(ann.author || 'User'),
              Contents: pdfTextString(ann.srcLabel || ''),
              M: pdfDatum(ann.modifiedAt),
              F: computeAnnotFlags(ann),
              OPS_Subtype: PDFString.of('vectorSnippet'),
              OPS_SnippetKey: pdfTextString(String(ann.snippetKey)),
              OPS_SrcBox: [ann.srcBox.left, ann.srcBox.bottom, ann.srcBox.right, ann.srcBox.top],
              OPS_SrcLabel: pdfTextString(ann.srcLabel || ''),
              // Een tekening die als onderlegger geplaatst is, komt bij het
              // vastzetten onder de bestaande inhoud; dat blijft zo na heropenen.
              ...(ann.belowContent === true ? { OPS_BelowContent: true } : {}),
              // Lijnwerk in één kleur (#1024); zonder: de eigen kleuren.
              ...(ann.lijnKleur ? { OPS_LineColor: PDFString.of(String(ann.lijnKleur)) } : {}),
            });
            attachVectorAP(context, annotDict, gebouwd, kRect);
            break;
          }

          case 'circle': {
            // Circle annotation (ellipse)
            let ccx1 = convertX(ann.x);
            let ccy1 = convertY(ann.y + ann.height);
            let ccx2 = convertX(ann.x + ann.width);
            let ccy2 = convertY(ann.y);

            // Gedraaid: de omhullende met de halve rand, zie de rechthoek.
            if (ann.rotation) {
              [ccx1, ccy1, ccx2, ccy2] = gedraaideVormRect({
                cx: (ccx1 + ccx2) / 2, cy: (ccy1 + ccy2) / 2, w: ccx2 - ccx1, h: ccy2 - ccy1,
              }, ann.rotation, isGedraaideVorm(ann) && !randSleutelZonderRand(ann) ? borderWidth / 2 : 0);
            }

            const strokeColorArr = ann.strokeColor ? hexToColorArray(ann.strokeColor) : colorArr;

            const annDictObj = {
              Type: 'Annot',
              Subtype: 'Circle',
              Rect: [ccx1, ccy1, ccx2, ccy2],
              // Onzichtbaar vlak (#435): zie de rechthoek hierboven.
              ...(onzichtbaarVlak(ann) ? {} : { C: strokeColorArr }),
              CA: opacity,
              T: pdfTextString(ann.author || 'User'),
              Contents: pdfTextString(ann.subject || ''),
              M: pdfDatum(ann.modifiedAt),
              F: computeAnnotFlags(ann)
            };

            annDictObj.BS = buildBorderStyle(context, borderWidth, ann.borderStyle);
            // De rand binnen /Rect, met /RD: zie de rechthoek hierboven.
            if (randBinnenRect(ann)) {
              const binnen = rectRondHartlijn([ccx1, ccy1, ccx2, ccy2], randSleutelZonderRand(ann) ? 0 : borderWidth);
              annDictObj.Rect = binnen.rect;
              annDictObj.RD = binnen.rd;
            }

            if (hasFill(ann.fillColor)) {
              annDictObj.IC = hexToColorArray(ann.fillColor);
            }

            if (ann.rotation) annDictObj.OPS_Rotation = ann.rotation;
            // Kruis (rond gat / sparing): zelfde privésleutel als bij de
            // rechthoek; de AP-stream tekent het kruis voor andere lezers.
            if (ann.cross) annDictObj.OPS_Cross = true;

            annotDict = context.obj(annDictObj);
            // Arcering (#621), zie de rechthoek.
            schrijfHatchMeta(annotDict, ann, context, ann.strokeColor || ann.color || '#000000');
            break;
          }

          case 'line':
          case 'arrow': {
            // Line annotation (arrows use LE entries)
            const x1 = convertX(ann.startX);
            const y1 = convertY(ann.startY);
            const x2 = convertX(ann.endX);
            const y2 = convertY(ann.endY);

            // Same defaults as the screen (rendering.js 'arrow'): an open end
            // head, no start head, size 8. /LE, /OPS_HeadSize and the
            // appearance all use these, so a reopened arrow stays the same.
            const isArrow = ann.type === 'arrow';
            const headSize = ann.headSize || 8;
            const startHead = isArrow ? (ann.startHead || 'none') : null;
            const endHead = isArrow ? (ann.endHead || 'open') : null;
            const [rectX1, rectY1, rectX2, rectY2] = lijnOmhullende({
              x1, y1, x2, y2, lineWidth: apLijndikte(borderWidth, { isPijl: isArrow, heeftVulling: hasFill(ann.fillColor) }), headSize,
              heeftKoppen: (startHead && startHead !== 'none') || (endHead && endHead !== 'none'),
            });

            const strokeColorArr = ann.strokeColor ? hexToColorArray(ann.strokeColor) : colorArr;

            const lineDict = {
              Type: 'Annot',
              Subtype: 'Line',
              Rect: geometricAP?.rect || [rectX1, rectY1, rectX2, rectY2],
              L: [x1, y1, x2, y2],
              C: strokeColorArr,
              CA: opacity,
              T: pdfTextString(ann.author || 'User'),
              Contents: pdfTextString(ann.subject || ''),
              M: pdfDatum(ann.modifiedAt),
              F: computeAnnotFlags(ann)
            };

            // Border style
            lineDict.BS = buildBorderStyle(context, borderWidth, ann.borderStyle);
            if (geometricAP) lineDict.OPS_LinePattern = PDFString.of(ann.borderStyle);

            // Arrow line endings (LE)
            if (ann.type === 'arrow') {
              lineDict.LE = [PDFName.of(kopNaarLE(startHead)), PDFName.of(kopNaarLE(endHead))];
              lineDict.OPS_HeadSize = headSize;
              // Een kop die /LE niet exact kent (stealth), gaat apart mee.
              // pdfTextString: een kop uit XFDF kan een los haakje bevatten (#555).
              const koppen = koppenSleutel(startHead, endHead);
              if (koppen) lineDict.OPS_LineHeads = pdfTextString(koppen);

              // Interior color for closed arrowheads
              if (hasFill(ann.fillColor)) {
                lineDict.IC = hexToColorArray(ann.fillColor);
              }
              // Holle punten (gesloten /LE zonder /IC uit een ander programma).
              Object.assign(lineDict, kopVullingSleutels(ann));
            }

            annotDict = context.obj(lineDict);
            // Other viewers do not draw a /Line from /L and /LE themselves.
            attachVectorAP(context, annotDict, geometricAP || buildLineAP({
              startX: ann.startX, startY: ann.startY, endX: ann.endX, endY: ann.endY,
              X: convertX, Y: convertY, strokeColorHex: ann.strokeColor || ann.color,
              fillColorHex: isArrow ? (ann.fillColor || ann.strokeColor || ann.color) : null,
              lineWidth: apLijndikte(borderWidth, { isPijl: isArrow, heeftVulling: hasFill(ann.fillColor) }), borderStyle: ann.borderStyle,
              startHead, endHead, headSize, headFill: ann.headFill,
            }), lineDict.Rect);
            break;
          }

          case 'draw': {
            // Ink annotation (freehand drawing)
            if (!ann.path?.length) continue;

            const strokes = inkStrokes(ann);
            let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
            const inkLists = strokes.map(stroke => {
              const coords = [];
              for (const pt of stroke.path) {
                const x = convertX(pt.x), y = convertY(pt.y);
                coords.push(x, y);
                minX = Math.min(minX, x);
                minY = Math.min(minY, y);
                maxX = Math.max(maxX, x);
                maxY = Math.max(maxY, y);
              }
              return coords;
            });
            const strokeColorArr = ann.strokeColor ? hexToColorArray(ann.strokeColor) : colorArr;

            const inkDict = {
              Type: 'Annot',
              Subtype: 'Ink',
              // Een gladde streek kan iets buiten de ingevoerde punten buigen.
              Rect: (() => {
                const pad = borderWidth + (isGladdeInkt(ann) ? 1 : 0);
                return [minX - pad, minY - pad, maxX + pad, maxY + pad];
              })(),
              InkList: inkLists,
              C: strokeColorArr,
              CA: opacity,
              T: pdfTextString(ann.author || 'User'),
              Contents: pdfTextString(ann.subject || ''),
              M: pdfDatum(ann.modifiedAt),
              F: computeAnnotFlags(ann)
            };

            inkDict.BS = buildBorderStyle(context, borderWidth, ann.borderStyle);

            // Drukgevoelige / gladde inkt (#385): /InkList blijft de
            // middellijn (andere lezers: vaste breedte /BS /W), de appearance
            // tekent de gladde streek met variabele breedte als gevuld vlak.
            // De druk per punt, de minimale breedte en de gladheid gaan in
            // eigen sleutels mee, zodat de streek na heropenen bewerkbaar blijft.
            Object.assign(inkDict, inktSleutels(strokes[0]));

            annotDict = context.obj(inkDict);
            if (strokes.length > 1 || ann.path.length === 1 || isGladdeInkt(ann)) {
              const rgb = hexToRgb(ann.strokeColor || ann.color || '#000000');
              attachVectorAP(context, annotDict, {
                content: strokes.map(stroke => inktAppearanceInhoud(stroke, convertX, convertY, rgb)).join(''),
              }, inkDict.Rect);
            }
            break;
          }

          case 'count': {
            // Telmarkering (#621): verdween bij opslaan. Zie saver/telling.js.
            annotDict = bouwTellingDict(context, ann, convertX, convertY, {
              opacity, flags: computeAnnotFlags(ann),
            });
            break;
          }

          case 'arc': {
            // Approximate arc with polyline segments for PDF compatibility
            const arcSteps = 36;
            let arcSA = ann.startAngle, arcEA = ann.endAngle;
            if (arcEA < arcSA) arcEA += 2 * Math.PI;
            const arcVertices = [];
            const arcAppPts = [];
            for (let i = 0; i <= arcSteps; i++) {
              const angle = arcSA + (arcEA - arcSA) * i / arcSteps;
              const ax = ann.centerX + ann.radius * Math.cos(angle);
              const ay = ann.centerY + ann.radius * Math.sin(angle);
              arcAppPts.push({ x: ax, y: ay });
              arcVertices.push(convertX(ax), convertY(ay));
            }

            const arcStrokeColor = ann.strokeColor ? hexToColorArray(ann.strokeColor) : colorArr;

            const arcDict = {
              Type: 'Annot',
              Subtype: 'PolyLine',
              Rect: polylijnOmhullende(arcAppPts.map((p) => [convertX(p.x), convertY(p.y)]), apLijndikte(borderWidth, { heeftVulling: false })),
              Vertices: arcVertices,
              C: arcStrokeColor,
              CA: opacity,
              T: pdfTextString(ann.author || 'User'),
              Contents: pdfTextString(ann.subject || ''),
              M: pdfDatum(ann.modifiedAt),
              F: computeAnnotFlags(ann),
              OPS_Subtype: PDFString.of('arc'),
              OPS_CenterX: ann.centerX,
              OPS_CenterY: ann.centerY,
              OPS_Radius: ann.radius,
              OPS_StartAngle: ann.startAngle,
              OPS_EndAngle: ann.endAngle
            };

            arcDict.BS = buildBorderStyle(context, borderWidth, ann.borderStyle);

            annotDict = context.obj(arcDict);
            // Other viewers do not draw a /PolyLine from /Vertices themselves.
            attachVectorAP(context, annotDict, buildPolylineAP({
              points: arcAppPts, X: convertX, Y: convertY,
              strokeColorHex: ann.strokeColor || ann.color, lineWidth: apLijndikte(borderWidth, { heeftVulling: false }), borderStyle: ann.borderStyle,
            }), arcDict.Rect);
            break;
          }

          case 'spline': {
            if (!ann.controlPoints || ann.controlPoints.length < 3) continue;

            const samples = catmullRomSpline(ann.controlPoints, 16);

            const splineVertices = [];
            for (const sample of samples) splineVertices.push(convertX(sample.x), convertY(sample.y));

            const spStrokeColor = ann.strokeColor ? hexToColorArray(ann.strokeColor) : colorArr;

            // Serialize control points as flat array for OPS_Points
            const opsPointsArr = [];
            for (const cp of ann.controlPoints) {
              opsPointsArr.push(convertX(cp.x), convertY(cp.y));
            }

            const splineDict = {
              Type: 'Annot',
              Subtype: 'PolyLine',
              Rect: polylijnOmhullende(splineVertices, apLijndikte(borderWidth, { heeftVulling: false })),
              Vertices: splineVertices,
              C: spStrokeColor,
              CA: opacity,
              T: pdfTextString(ann.author || 'User'),
              Contents: pdfTextString(ann.subject || ''),
              M: pdfDatum(ann.modifiedAt),
              F: computeAnnotFlags(ann),
              OPS_Subtype: PDFString.of('spline'),
              OPS_Points: context.obj(opsPointsArr),
            };

            splineDict.BS = buildBorderStyle(context, borderWidth, ann.borderStyle);

            annotDict = context.obj(splineDict);
            attachVectorAP(context, annotDict, buildPolylineAP({
              points: samples, X: convertX, Y: convertY,
              strokeColorHex: ann.strokeColor || ann.color, lineWidth: apLijndikte(borderWidth, { heeftVulling: false }), borderStyle: ann.borderStyle,
            }), splineDict.Rect);
            break;
          }

          case 'splineArrow': {
            // Curved (spline) arrow — issue #267. Persisted as a PolyLine whose
            // /Vertices trace the smooth curve (so third-party viewers show the
            // bend, not a straight chord) with /LE line-endings for the
            // arrowhead. The clicked control points are stored in /OPS_Points so
            // OPDS reloads it as an editable spline arrow, and an explicit /AP
            // draws the curve + arrowhead for pixel-faithful rendering.
            if (!ann.points || ann.points.length < 2) continue;

            const saSamples = catmullRomSpline(ann.points, 16);
            const saVertices = [];
            let saMinX = Infinity, saMinY = Infinity, saMaxX = -Infinity, saMaxY = -Infinity;
            for (const s of saSamples) {
              const px = convertX(s.x);
              const py = convertY(s.y);
              saVertices.push(px, py);
              saMinX = Math.min(saMinX, px); saMaxX = Math.max(saMaxX, px);
              saMinY = Math.min(saMinY, py); saMaxY = Math.max(saMaxY, py);
            }

            const saStrokeColor = ann.strokeColor ? hexToColorArray(ann.strokeColor) : colorArr;
            const saHeadSize = ann.headSize || 8;
            const saPad = Math.max(borderWidth, saHeadSize) + 2;

            const saMapHead = kopNaarLE;

            // OPS_Points = clicked control points (app curve is rebuilt from these).
            const saOpsPoints = [];
            for (const cp of ann.points) saOpsPoints.push(convertX(cp.x), convertY(cp.y));

            const saRect = [saMinX - saPad, saMinY - saPad, saMaxX + saPad, saMaxY + saPad];
            const splineArrowDict = {
              Type: 'Annot',
              Subtype: 'PolyLine',
              Rect: saRect,
              Vertices: saVertices,
              C: saStrokeColor,
              CA: opacity,
              LE: [PDFName.of(saMapHead(ann.startHead)), PDFName.of(saMapHead(ann.endHead || 'open'))],
              ...(koppenSleutel(ann.startHead, ann.endHead || 'open') ? { OPS_LineHeads: pdfTextString(koppenSleutel(ann.startHead, ann.endHead || 'open')) } : {}),
              T: pdfTextString(ann.author || 'User'),
              Contents: pdfTextString(ann.subject || ''),
              M: pdfDatum(ann.modifiedAt),
              F: computeAnnotFlags(ann),
              OPS_Subtype: PDFString.of('splineArrow'),
              OPS_Points: context.obj(saOpsPoints),
              OPS_HeadSize: saHeadSize,
            };
            if (hasFill(ann.fillColor)) splineArrowDict.IC = hexToColorArray(ann.fillColor);
            splineArrowDict.BS = buildBorderStyle(context, borderWidth, ann.borderStyle);

            annotDict = context.obj(splineArrowDict);

            attachVectorAP(context, annotDict, buildSplineArrowAP({
              points: ann.points, X: convertX, Y: convertY,
              strokeColorHex: ann.strokeColor || ann.color || '#000000',
              fillColorHex: ann.fillColor,
              lineWidth: borderWidth, borderStyle: ann.borderStyle,
              startHead: ann.startHead || 'none', endHead: ann.endHead || 'open',
              headSize: saHeadSize,
            }), saRect);
            break;
          }

          case 'polyline': {
            // PolyLine annotation
            if (!ann.points || ann.points.length < 2) continue;

            let vertices = [];
            for (const pt of ann.points) vertices.push(convertX(pt.x), convertY(pt.y));
            // Krommen (#1169): /Vertices wordt het vlakgemaakte pad, de
            // appearance tekent de echte krommen en de eigen sleutels houden
            // ze bewerkbaar (pdf/curve-pdf.js). Het pad komt uit `annVak` (de
            // getoonde pagina) en elk punt, ook een stuurpunt, gaat daarna
            // naar de ongedraaide pagina.
            const plPad = heeftKrommen(annVak) ? padOpScherm(annVak) : null;
            const plNaarPagina = pageRot ? _rotVisualMapper(pageRot, cropBox.width, cropBox.height) : (x, y) => ({ x, y });
            const plKrommen = plPad ? krommenNaarPdf(plPad,
              (p) => { const q = plNaarPagina(p.x, p.y); return [convertX(q.x), convertY(q.y)]; }) : null;
            if (plKrommen) vertices = plKrommen.vertices;

            const strokeColorArr = ann.strokeColor ? hexToColorArray(ann.strokeColor) : colorArr;

            const polylineDict = {
              Type: 'Annot',
              Subtype: 'PolyLine',
              // Met de verstekpunten van scherpe hoeken: de appearance wordt op de Rect geknipt.
              Rect: geometricAP?.rect || polylijnOmhullende(vertices, apLijndikte(borderWidth, { heeftVulling: false })),
              Vertices: vertices,
              C: strokeColorArr,
              CA: opacity,
              T: pdfTextString(ann.author || 'User'),
              Contents: pdfTextString(ann.subject || ''),
              M: pdfDatum(ann.modifiedAt),
              F: computeAnnotFlags(ann)
            };

            polylineDict.BS = buildBorderStyle(context, borderWidth, ann.borderStyle);
            if (geometricAP) polylineDict.OPS_LinePattern = PDFString.of(ann.borderStyle);
            if (plKrommen) {
              polylineDict.OPS_CurveNodes = plKrommen.nodes;
              polylineDict.OPS_Curves = plKrommen.curves;
            }

            annotDict = context.obj(polylineDict);
            attachVectorAP(context, annotDict, geometricAP || buildPolylineAP({
              points: ann.points, X: convertX, Y: convertY,
              strokeColorHex: ann.strokeColor || ann.color, lineWidth: apLijndikte(borderWidth, { heeftVulling: false }), borderStyle: ann.borderStyle,
              padOps: plKrommen ? plKrommen.padOps : undefined,
            }), polylineDict.Rect);
            break;
          }

          case 'polygon':
          case 'cloud':
          case 'cloudPolyline': {
            // Polygon annotation
            let polyVertices = [];
            let polyMinX = Infinity, polyMinY = Infinity, polyMaxX = -Infinity, polyMaxY = -Infinity;

            // De grondvorm waar /Vertices uit komt: de eigen punten van de
            // vorm, anders de vorm die bij het vak hoort. De lader leidt het
            // vak weer af uit deze punten — zie saver/veelhoek-grondvorm.js.
            // Gedraaid (#619): de hoekpunten zoals het scherm ze toont, om het
            // midden van het vak; de hoek in /OPS_Rotation (vorm-draaiing.js).
            // Een vrije wolk draait de app niet. Op een gedraaide pagina komt
            // de grondvorm uit het getoonde vak en gaat elk punt daarna naar de
            // ongedraaide pagina: de regelmatige veelhoek van het OMGEREKENDE
            // vak wees een andere kant op dan op het scherm.
            const polyRotatie = ann.type !== 'cloudPolyline' && ann.rotation ? ann.rotation : 0;
            const naarPagina = pageRot ? _rotVisualMapper(pageRot, cropBox.width, cropBox.height) : (x, y) => ({ x, y });
            const grondvorm = veelhoekGrondvorm(annVak);
            const zichtMidden = draaiMidden(annVak, grondvorm);
            const polyMidden = naarPagina(zichtMidden.x, zichtMidden.y);
            // Punt in de ruimte van `ann` (ongedraaide pagina) om het midden draaien.
            const draai = (pt) => (polyRotatie ? draaiPunt(pt, polyMidden, polyRotatie) : pt);
            const hoekpunten = grondvorm
              .map((pt) => (polyRotatie ? draaiPunt(pt, zichtMidden, polyRotatie) : pt))
              .map((pt) => naarPagina(pt.x, pt.y));
            for (const pt of hoekpunten) {
              const px = convertX(pt.x);
              const py = convertY(pt.y);
              polyVertices.push(px, py);
              polyMinX = Math.min(polyMinX, px); polyMaxX = Math.max(polyMaxX, px);
              polyMinY = Math.min(polyMinY, py); polyMaxY = Math.max(polyMaxY, py);
            }
            // Veelhoek met krommen (#1169): het pad zoals het scherm het
            // toont (vak, spiegeling en draaiing verwerkt) naar het bestand.
            // /Vertices wordt het vlakgemaakte pad; de knopen en stuurpunten
            // gaan in eigen sleutels (pdf/curve-pdf.js).
            const pgKrommen = ann.type === 'polygon' && heeftKrommen(annVak) ? krommenNaarPdf(
              padOpScherm(annVak),
              (p) => { const q = naarPagina(p.x, p.y); return [convertX(q.x), convertY(q.y)]; }) : null;
            if (pgKrommen) {
              polyVertices = pgKrommen.vertices;
              polyMinX = Infinity; polyMinY = Infinity; polyMaxX = -Infinity; polyMaxY = -Infinity;
              for (let vi = 0; vi < polyVertices.length; vi += 2) {
                polyMinX = Math.min(polyMinX, polyVertices[vi]); polyMaxX = Math.max(polyMaxX, polyVertices[vi]);
                polyMinY = Math.min(polyMinY, polyVertices[vi + 1]); polyMaxY = Math.max(polyMaxY, polyVertices[vi + 1]);
              }
            }

            const polyStrokeColor = ann.strokeColor ? hexToColorArray(ann.strokeColor) : colorArr;

            const polygonDict = {
              Type: 'Annot',
              Subtype: 'Polygon',
              // Met de verstekpunten van scherpe hoeken (#1330): de appearance
              // wordt op /Rect geknipt, zoals bij de polylijn.
              Rect: polyVertices.length >= 4
                ? polylijnOmhullende(polyVertices, borderWidth, { gesloten: true })
                : [polyMinX - borderWidth, polyMinY - borderWidth, polyMaxX + borderWidth, polyMaxY + borderWidth],
              Vertices: polyVertices,
              C: polyStrokeColor,
              CA: opacity,
              T: pdfTextString(ann.author || 'User'),
              Contents: pdfTextString(ann.subject || ''),
              M: pdfDatum(ann.modifiedAt),
              F: computeAnnotFlags(ann)
            };

            polygonDict.BS = buildBorderStyle(context, borderWidth, ann.borderStyle);

            if (hasFill(ann.fillColor)) {
              polygonDict.IC = hexToColorArray(ann.fillColor);
            }

            // Save custom subtype to distinguish cloud/cloudPolyline from polygon
            if (ann.type === 'cloud') {
              polygonDict.OPS_Subtype = PDFString.of('cloud');
            } else if (ann.type === 'cloudPolyline') {
              polygonDict.OPS_Subtype = PDFString.of('cloudPolyline');
            } else if (isWolkVeelhoek(ann)) {
              // Veelhoek met wolkrand (#1334): /BE voor andere programma's, de
              // eigen sleutel zodat hij hier een veelhoek blijft en geen
              // rechthoekige wolk wordt.
              polygonDict.OPS_Subtype = PDFString.of('polygon');
              polygonDict.BE = { S: 'C', I: 2 };
            }
            // Eigen booggrootte van de wolk (#1334); zonder blijft de standaard.
            if (heeftWolkrand(ann) && eigenBoog(ann)) polygonDict.OPS_CloudArc = eigenBoog(ann);
            if (polyRotatie) polygonDict.OPS_Rotation = polyRotatie;
            if (pgKrommen) {
              polygonDict.OPS_CurveNodes = pgKrommen.nodes;
              polygonDict.OPS_Curves = pgKrommen.curves;
            }

            annotDict = context.obj(polygonDict);
            // Arcering (#621): de sleutels voor de rondgang; de appearance
            // hieronder tekent haar. Een vrije wolk biedt het paneel niet aan.
            if (ann.type !== 'cloudPolyline') schrijfHatchMeta(annotDict, ann, context, ann.strokeColor || ann.color || '#000000');
            // De hoek van de arcering in de ruimte van `ann` (ongedraaide
            // pagina): op het scherm staat hij ten opzichte van de getoonde pagina.
            const polyArcering = ann.type !== 'cloudPolyline' && ann.hatchPattern && ann.hatchPattern !== 'none'
              ? { hatchPattern: ann.hatchPattern, hatchColorHex: ann.hatchColor || ann.strokeColor || ann.color || '#000000',
                hatchScale: ann.hatchScale, hatchAngle: (ann.hatchAngle || 0) - (pageRot || 0) }
              : null;

            // Vector /AP voor GEWONE polygonen: viewers die zelf uit /Vertices
            // synthetiseren tekenen alleen de rand en laten /IC-vulling (en al
            // helemaal een transparante vulling) weg. Het origineel van
            // The.Map had een AP met gevuld vlak + ExtGState-alfa; zonder
            // her-generatie verdween dat vlak bij elke opslag. De vertices
            // staan in absolute PDF-coordinaten en draaien vanzelf met de
            // pagina mee — geen /Rotate-compensatie nodig, anders dan bij
            // tekst- en beeldinhoud.
            if (isVreemdeTelling(ann) && polyVertices.length >= 2) {
              // Telling van een ander programma (#621): een stip per hoekpunt,
              // zoals dat programma hem tekent, geen gesloten veelhoek.
              const tr = tellingStraal(ann);
              const k = 0.5522847498;
              const [sr, sg, sb] = hexToRgb(ann.strokeColor || ann.color || '#ff0000');
              let stippen = `q ${sr} ${sg} ${sb} rg\n`;
              for (let vi = 0; vi < polyVertices.length; vi += 2) {
                const x = polyVertices[vi], y = polyVertices[vi + 1];
                stippen += `${x + tr} ${y} m ${x + tr} ${y + k * tr} ${x + k * tr} ${y + tr} ${x} ${y + tr} c `
                  + `${x - k * tr} ${y + tr} ${x - tr} ${y + k * tr} ${x - tr} ${y} c `
                  + `${x - tr} ${y - k * tr} ${x - k * tr} ${y - tr} ${x} ${y - tr} c `
                  + `${x + k * tr} ${y - tr} ${x + tr} ${y - k * tr} ${x + tr} ${y} c f\n`;
              }
              stippen += 'Q\n';
              const xs = polyVertices.filter((_, i) => i % 2 === 0);
              const ys = polyVertices.filter((_, i) => i % 2 === 1);
              const tRect = [Math.min(...xs) - tr - 1, Math.min(...ys) - tr - 1, Math.max(...xs) + tr + 1, Math.max(...ys) + tr + 1];
              annotDict.set(PDFName.of('Rect'), context.obj(tRect));
              attachVectorAP(context, annotDict, { content: stippen }, tRect);
            } else if (ann.type === 'polygon' && !isWolkVeelhoek(ann) && polyVertices.length >= 6) {
              const pgFill = hasFill(ann.fillColor);
              const pgStroke = borderWidth > 0 && hasStroke(ann.strokeColor);
              let pad = '';
              if (pgKrommen) {
                // Echte kromme-operatoren, zodat elke lezer de kromme toont.
                pad = pgKrommen.padOps;
              } else {
                for (let vi = 0; vi < polyVertices.length; vi += 2) {
                  pad += `${polyVertices[vi]} ${polyVertices[vi + 1]} ${vi === 0 ? 'm' : 'l'}\n`;
                }
                pad += 'h\n';
              }
              const pgFillAlpha = (fillOpacity !== undefined && fillOpacity !== null) ? fillOpacity : 1;
              let pgContent = '';
              if (pgFill) {
                const [fr, fg, fb] = hexToRgb(ann.fillColor);
                // Vulling apart binnen q…Q zodat de vul-alfa de rand niet raakt.
                pgContent += `q\n${pgFillAlpha < 1 ? '/GSf gs\n' : ''}${fr} ${fg} ${fb} rg\n${pad}f\nQ\n`;
              }
              if (polyArcering) {
                // Ongedraaid berekend en met één cm om het midden gedraaid,
                // zoals het scherm de arcering met de vorm meedraait.
                // Met krommen: het vlakgemaakte pad begrenst de arcering.
                const ongedraaidPad = pgKrommen ? padOngedraaid(annVak) : null;
                const ongedraaid = (ongedraaidPad
                  ? flattenPath(ongedraaidPad.points, ongedraaidPad.curves, { closed: true, tolerance: VERTICES_TOLERANTIE })
                  : grondvorm).map((pt) => naarPagina(pt.x, pt.y));
                const ops = hatchFillOps({ points: ongedraaid, holes: null, ...polyArcering,
                  hatchColorRgb: hexToRgb(polyArcering.hatchColorHex), X: convertX, Y: convertY });
                // Bij een eigen vul-dekking onder /GSv, zoals de vulling (#685).
                pgContent += metVulGs(ann, polyRotatie
                  ? `q\n${draaiCm(convertX(polyMidden.x), convertY(polyMidden.y), polyRotatie)}${ops}Q\n` : ops);
              }
              if (pgStroke) {
                const [psr, psg, psb] = hexToRgb(ann.strokeColor || ann.color || '#000000');
                const pgDash = streepOperator(ann.borderStyle);
                pgContent += `q\n${borderWidth} w\n${pgDash}${psr} ${psg} ${psb} RG\n${pad}S\nQ\n`;
              }
              if (pgContent) {
                attachVectorAP(context, annotDict, {
                  content: pgContent,
                  fillAlpha: pgFill && pgFillAlpha < 1 ? pgFillAlpha : undefined,
                }, polygonDict.Rect);
              }
            }

            // Vector /AP so the SCALLOPED cloud outline shows in other viewers.
            // Without it they synthesise a straight-edged polygon from /Vertices
            // and the cloud bumps are lost — issue #256.
            if (ann.type === 'cloud' || ann.type === 'cloudPolyline' || isWolkVeelhoek(ann)) {
              const canRect = ann.width != null && ann.height != null;
              // Veelhoek met wolkrand (#1334): de bogen langs zijn zijden, in
              // de ruimte van `ann`, buitenom gelopen.
              const vrijePunten = isWolkVeelhoek(ann)
                ? buitenom(grondvorm.map((pt) => naarPagina(pt.x, pt.y))) : ann.points;
              const hasPts = Array.isArray(vrijePunten) && vrijePunten.length >= 3;
              const kind = (ann.type === 'cloud' && canRect) ? 'rect' : 'poly';
              const puff = boogRechteWolk(ann);
              const boog = boogVrijeWolk(ann);
              const outline = kind === 'rect'
                ? cloudRectOutlinePts(ann.x, ann.y, ann.width, ann.height, puff)
                : (hasPts ? cloudPolyOutlinePts(vrijePunten, true, boog) : null);
              if (outline && outline.length >= 3) {
                const omtrek = outline.map(draai);
                const oxs = omtrek.map(p => convertX(p.x));
                const oys = omtrek.map(p => convertY(p.y));
                const cRect = [Math.min(...oxs) - 2, Math.min(...oys) - 2, Math.max(...oxs) + 2, Math.max(...oys) + 2];
                annotDict.set(PDFName.of('Rect'), context.obj(cRect));
                const wolkAp = buildCloudAP({
                  kind, x: ann.x, y: ann.y, w: ann.width, h: ann.height, points: vrijePunten, puff, boog,
                  X: convertX, Y: convertY, fillColorHex: ann.fillColor,
                  strokeColorHex: ann.strokeColor || ann.color || '#000000',
                  lineWidth: borderWidth, borderStyle: ann.borderStyle,
                  heeftRand: !randSleutelZonderRand(ann),
                  ...(polyArcering || {}),
                  // Arcering onder de vul-dekking (#685), zie metVulGs.
                  arceringOps: (ops) => metVulGs(ann, ops),
                });
                // Gedraaid: de ongedraaide wolk met één cm om het midden.
                if (wolkAp && polyRotatie) {
                  wolkAp.content = `q\n${draaiCm(convertX(polyMidden.x), convertY(polyMidden.y), polyRotatie)}${wolkAp.content}Q\n`;
                }
                attachVectorAP(context, annotDict, wolkAp, cRect);
              }
            }
            break;
          }

          case 'text':
          case 'textbox':
          case 'callout': {
            // FreeText annotation
            const ftW = ann.width || 150;
            const ftH = ann.height || 50;
            const ftRotation = ann.rotation || 0;

            // Compute Rect
            // Rotation is ONE continuous transform for every angle: /Rect is always
            // the rotation-expanded axis-aligned bounding box of the rotated box.
            // (Previously 90/180/270 were special-cased to the UNexpanded box, but
            // the loader always inverse-rotates /Rect as if it were the expanded
            // bbox — at exactly 90/270° that swaps W/H and squashed the box on
            // reopen. See #285.) The renderer uses the same expanded-bbox convention.
            let x1, y1, x2, y2;
            if (ftRotation !== 0) {
              const cxDoc = convertX(ann.x + ftW / 2);
              const cyDoc = ann.y + ftH / 2;
              const rad = ftRotation * Math.PI / 180;
              const cosA = Math.abs(Math.cos(rad));
              const sinA = Math.abs(Math.sin(rad));
              const rotHalfW = (ftW / 2) * cosA + (ftH / 2) * sinA;
              const rotHalfH = (ftW / 2) * sinA + (ftH / 2) * cosA;
              x1 = cxDoc - rotHalfW;
              y1 = convertY(cyDoc + rotHalfH);
              x2 = cxDoc + rotHalfW;
              y2 = convertY(cyDoc - rotHalfH);
            } else {
              x1 = convertX(ann.x);
              y1 = convertY(ann.y + ftH);
              x2 = convertX(ann.x + ftW);
              y2 = convertY(ann.y);
            }

            // Wolkrand (#1342): de bogen steken buiten het vak. /Rect groeit
            // rondom met die marge en /RD zegt hoeveel, zoals de PDF-
            // specificatie dat bij /BE voorschrijft; de loader haalt het vak
            // er weer uit. Een callout neemt de marge mee in zijn eigen /RD.
            const ftWolk = isWolkTekstvak(ann);
            const ftWolkBoog = ftWolk ? boogRechteWolk(ann) : 0;
            const ftWolkMarge = ftWolk ? wolkRandMarge(ftW, ftH, ftWolkBoog, ann.lineWidth ?? 1) : 0;
            const ftMetAanhaallijn = ann.type === 'callout' && ann.arrowX !== undefined;
            if (ftWolkMarge > 0 && !ftMetAanhaallijn) {
              x1 -= ftWolkMarge; y1 -= ftWolkMarge; x2 += ftWolkMarge; y2 += ftWolkMarge;
            }

            const fontSize = ann.fontSize || 14;
            const textColorArr = ann.textColor ? hexToColorArray(ann.textColor) : [0, 0, 0];

            // DA and AP must resolve to the same embedded font (#1066).
            const defaultFont = await systeemFonts.voor(ann.fontFamily, !!ann.fontBold, !!ann.fontItalic);
            const pdfFontName = defaultFont?.naam || mapFontToPdfName(ann.fontFamily, ann.fontBold, ann.fontItalic);
            // Als PDF-naam ('(' -> #28): /DA is een literal string zonder
            // escapes en een haakje uit een fontnaam sloot hem te vroeg (#555).
            // De kleur in /DA is bij een FreeText de kleur van de rand en van de
            // aanhaallijn (#1333): daar leest een ander programma hem zodra het
            // de annotatie na een bewerking opnieuw opbouwt. De tekstkleur staat
            // in /DS. Stond de tekstkleur hier, dan kreeg de rand daar de kleur
            // van de tekst. Zonder rand en zonder aanhaallijn blijft het de
            // tekstkleur. Zie tekstvak-interop.js.
            const daMetRand = ann.strokeColor && ann.strokeColor !== 'none' && ann.strokeColor !== 'transparent';
            const daLijn = daMetRand ? hexToColorArray(ann.strokeColor)
              : (ann.type === 'callout' && ann.arrowX !== undefined) ? hexToColorArray(colorWithoutStroke(ann)) : null;
            const da = `${daKleuren(daLijn, textColorArr)} ${PDFName.of(pdfFontName)} ${fontSize} Tf`;

            // FreeText color mapping (must match loader):
            //   C entry  = fill/background color (annot.color in pdf.js)
            //   DA       = stroke/border color, for other editors (above)
            //   OPS_BorderColor = stroke/border color once more, the app's own
            //              key (extraColors.ic in loader). Not /IC: that is the
            //              interior colour of a line or shape, and a program
            //              that applies it to a FreeText fills the box with it.
            const ftStrokeColorArr = (ann.strokeColor && ann.strokeColor !== 'none' && ann.strokeColor !== 'transparent')
              ? hexToColorArray(ann.strokeColor) : [0, 0, 0];
            // 'transparent' = NO fill (same as 'none'/null). Without this guard
            // hexToColorArray('transparent') → black, so /C was written black
            // and the textbox came back as a black box on reopen.
            const ftFillColorArr = (ann.fillColor && ann.fillColor !== 'none' && ann.fillColor !== 'transparent')
              ? hexToColorArray(ann.fillColor) : null;

            // Build DS (Default Style) string for better interop with other viewers
            const textColorCss = ann.textColor || '#000000';
            const dsFontFamily = ann.fontFamily || 'Arial';
            const dsLineHeight = ann.lineSpacing ? `line-height:${Math.round(fontSize * ann.lineSpacing * 100) / 100};` : '';
            const dsFontWeight = ann.fontBold ? 'font-weight:bold;' : '';
            const dsFontStyle = ann.fontItalic ? 'font-style:italic;' : '';
            // Onderstreept en doorgehaald (#619): beide, ook samen.
            const dsTextDecoration = dsTekstDecoratie(ann);
            // Een eigen binnenmarge (uit /DS van een ander programma) gaat
            // mee terug; zonder die opgave is de marge de randdikte.
            const dsMargin = ann.textPadding != null ? `margin:${dsMargeUitInzet(ann.textPadding, ann.lineWidth)}pt;` : '';
            // De uitlijning ook hier: sommige programma's lezen hem uit /DS
            // en niet uit /Q.
            const dsTextAlign = (ann.textAlign === 'center' || ann.textAlign === 'right') ? `text-align:${ann.textAlign};` : '';
            const dsStr = `font-family:${dsFontFamily};font-size:${fontSize}pt;color:${textColorCss};${dsFontWeight}${dsFontStyle}${dsTextDecoration}${dsLineHeight}${dsMargin}${dsTextAlign}`;

            const annDictObj = {
              Type: 'Annot',
              Subtype: 'FreeText',
              Rect: [x1, y1, x2, y2],
              Contents: pdfTextString(ann.text || ''),
              DA: PDFString.of(da),
              DS: pdfTextString(dsStr),
              CA: opacity,
              T: pdfTextString(ann.author || 'User'),
              M: pdfDatum(ann.modifiedAt),
              F: computeAnnotFlags(ann)
            };

            // Fill/background color in C (omit when transparent so loader reads no /C → fillColor=null)
            if (ftFillColorArr) {
              annDictObj.C = ftFillColorArr;
            }

            // Inline opmaak (deels vet/cursief, kleur, onderstreept,
            // doorgehaald): standaardconform als /RC (rich content, XHTML)
            // zodat andere lezers en wijzelf de runs terugkrijgen; de AP
            // hieronder tekent ze met eigen fonts. Zie saver/tekstvak-rc.js.
            const rc = tekstvakRc(ann, { fontSize, fontFamily: dsFontFamily, color: textColorCss });
            if (rc) annDictObj.RC = pdfTextString(rc);

            // Uitlijning (#619): /Q 1 midden, 2 rechts; links is de standaard.
            const qWaarde = { center: 1, right: 2 }[ann.textAlign];
            if (qWaarde !== undefined) annDictObj.Q = qWaarde;

            // Border style
            const ftBorderWidth = ann.lineWidth !== undefined ? ann.lineWidth : 1;
            annDictObj.BS = buildBorderStyle(context, ftBorderWidth, ann.borderStyle);

            // Stroke/border color in the app's own key (see the mapping above)
            annDictObj[TEKSTVAK_RANDSLEUTEL] = ftStrokeColorArr;

            // Wolkrand-effect (/BE { /S /C /I intensiteit }) roundtrippen zodat
            // de ballon ook na opslaan+heropenen (en in externe viewers)
            // dezelfde wolkjes houdt.
            if (ann.borderEffect === 'cloudy') {
              annDictObj.BE = { S: 'C', I: ann.cloudIntensity !== undefined ? ann.cloudIntensity : 2 };
              // Een eigen booggrootte (#1334) gaat mee terug.
              if (eigenBoog(ann)) annDictObj.OPS_CloudArc = eigenBoog(ann);
            }
            if (ftWolkMarge > 0 && !ftMetAanhaallijn) {
              annDictObj.RD = [ftWolkMarge, ftWolkMarge, ftWolkMarge, ftWolkMarge];
            }

            // Callout-specific data (set after context.obj for reliable PDF serialization)
            let calloutData = null;
            if (ann.type === 'callout' && ann.arrowX !== undefined) {
              const clArrowX = convertX(ann.arrowX);
              const clArrowY = convertY(ann.arrowY);
              const clKneeX = ann.kneeX !== undefined ? convertX(ann.kneeX) : clArrowX;
              const clKneeY = ann.kneeY !== undefined ? convertY(ann.kneeY) : clArrowY;
              const textConnectionX = ann.armOriginX !== undefined ? convertX(ann.armOriginX) : (ann.arrowX < (ann.x + ftW / 2) ? x1 : x2);
              const textConnectionY = ann.armOriginY !== undefined ? convertY(ann.armOriginY) : (y1 + y2) / 2;

              // Save original text box Rect before expanding
              const tbX1 = x1, tbY1 = y1, tbX2 = x2, tbY2 = y2;

              // Expand Rect to include all callout points (with padding for
              // the heads: at most headSize / cos 30° from their point, #612).
              const clKoppen = koppenVan(ann);
              const clPad = Math.max(12, clKoppen.headSize / Math.cos(Math.PI / 6) + Math.max(ftBorderWidth, 1));
              const clArmPad = clKoppen.startHead !== 'none' ? clPad : 0;
              x1 = Math.min(x1 - ftWolkMarge, clArrowX - clPad, clKneeX, textConnectionX - clArmPad);
              y1 = Math.min(y1 - ftWolkMarge, clArrowY - clPad, clKneeY, textConnectionY - clArmPad);
              x2 = Math.max(x2 + ftWolkMarge, clArrowX + clPad, clKneeX, textConnectionX + clArmPad);
              y2 = Math.max(y2 + ftWolkMarge, clArrowY + clPad, clKneeY, textConnectionY + clArmPad);
              annDictObj.Rect = [x1, y1, x2, y2];

              calloutData = {
                cl: [clArrowX, clArrowY, clKneeX, clKneeY, textConnectionX, textConnectionY],
                rd: [tbX1 - x1, tbY1 - y1, x2 - tbX2, y2 - tbY2]
              };
            }

            // Rotation is baked into the appearance stream for EVERY angle (see
            // below), so we do NOT set the /Rotation key — that would make
            // viewers that honour it rotate the already-rotated AP a second time.
            // The exact angle round-trips via our private /OPS_Rotation key, which
            // is ALWAYS written (including 0) after annotDict is built: on pages
            // with /Rotate the AP content carries a page-compensation transform,
            // and without an explicit key the loader's matrix heuristic would
            // misread that compensation as annotation rotation.

            annotDict = context.obj(annDictObj);

            // /Rotate: the direction of the text for an editor that rebuilds
            // the appearance. Without it the text of a box on a page with
            // /Rotate 90 or 270, or of a box turned a quarter, came out a
            // quarter turn off there. See tekstvak-interop.js.
            const ftRotate = tekstvakRotate(pageRot, ftRotation);
            if (ftRotate) annotDict.set(PDFName.of('Rotate'), context.obj(ftRotate));

            // Typemachine-tekst: /IT terug, anders breekt hij na heropenen
            // weer af (zie de lader en saver/typemachine.js).
            if (ann.type === 'textbox' && ann.noWrap) {
              annotDict.set(PDFName.of('IT'), PDFName.of('FreeTextTypewriter'));
            }

            // Set callout entries explicitly using PDFName keys for reliable serialization
            if (calloutData) {
              annotDict.set(PDFName.of('CL'), context.obj(calloutData.cl));
              annotDict.set(PDFName.of('IT'), PDFName.of('FreeTextCallout'));
              // Koppen (#612): /LE is bij een FreeText één naam, voor de punt;
              // beide koppen (ook die aan het tekstvak) in /OPS_LineHeads.
              const clKoppen = koppenVan(ann);
              const clLe = calloutKoppenNaarBestand(clKoppen.startHead, clKoppen.endHead);
              annotDict.set(PDFName.of('LE'), PDFName.of(clLe.le));
              annotDict.set(PDFName.of('OPS_LineHeads'), pdfTextString(clLe.sleutel));
              annotDict.set(PDFName.of('OPS_HeadSize'), context.obj(clKoppen.headSize));
              annotDict.set(PDFName.of('RD'), context.obj(calloutData.rd));
              // Round (curved) leader flag — private key so OPDS restores the
              // curved leader on reload. External viewers ignore it and fall back
              // to the straight /CL polyline.
              if (ann.leaderStyle === 'curved') {
                annotDict.set(PDFName.of('OPS_LeaderStyle'), PDFName.of('curved'));
              }
              // The side the leader leaves the box from (private key; /CL and
              // the appearance carry the real line for other readers). No key
              // = Automatic, like a file of before.
              if (leiderZijde(ann) !== 'auto') {
                annotDict.set(PDFName.of('OPS_LeaderSide'), PDFName.of(leiderZijde(ann)));
              }
            }

            // Always generate AP stream so other viewers show correct colors
            {
              const isCallout = ann.type === 'callout' && ann.arrowX !== undefined;
              // Text box in absolute PDF coords
              const tbX1 = convertX(ann.x);
              const tbY1 = convertY(ann.y + ftH);
              const tbX2 = tbX1 + ftW;
              const tbY2 = tbY1 + ftH;

              let ftStreamContent = '';
              // Zonder rand (#431) blijft de aanhaallijn staan, in de kleur
              // waarin het scherm hem tekent.
              const [sr, sg, sb] = !hasStroke(ann.strokeColor) ? hexToRgb(colorWithoutStroke(ann))
                : ann.strokeColor ? hexToRgb(ann.strokeColor) : [0, 0, 0];

              // Draw callout leader line and arrowhead first (using absolute page coords)
              if (isCallout) {
                const dashOp = streepOperator(ann.borderStyle);
                // Leader armOrigin -> knee -> tip with its heads, as the screen
                // draws it (calloutLeiderOps, #612). 'curved' = a smooth
                // Catmull-Rom spline (cubic Bézier `c` operators) through the
                // same points. Points in app space; convertX/convertY map them.
                const clKoppen = koppenVan(ann);
                calloutLijnOps = calloutLeiderOps({
                  arm: { x: ann.armOriginX !== undefined ? ann.armOriginX : ann.x, y: ann.armOriginY !== undefined ? ann.armOriginY : ann.y + ftH / 2 },
                  knie: { x: ann.kneeX !== undefined ? ann.kneeX : ann.arrowX, y: ann.kneeY !== undefined ? ann.kneeY : ann.arrowY },
                  tip: { x: ann.arrowX, y: ann.arrowY },
                  startHead: clKoppen.startHead, endHead: clKoppen.endHead, headSize: clKoppen.headSize,
                  // Zoals het scherm: een lijn van 0 wordt 1 breed.
                  lineWidth: ftBorderWidth > 0 ? ftBorderWidth : 1,
                  hol: ann.headFill === false, gebogen: ann.leaderStyle === 'curved',
                  X: convertX, Y: convertY, strokeRgb: [sr, sg, sb], dash: dashOp,
                });
                ftStreamContent += calloutLijnOps;
              }

              // Draw text box fill + stroke (absolute coords)
              const ftDashOp = streepOperator(ann.borderStyle);
              // A border is drawn ONLY when the textbox actually has one. Without
              // this the AP always stroked the rect — with `0 w` (hairline) and a
              // black fallback colour when strokeColor was 'none' — so other
              // viewers showed a spurious black box around every borderless label.
              const ftHasBorder = ftBorderWidth > 0 && ann.strokeColor && ann.strokeColor !== 'none' && ann.strokeColor !== 'transparent';
              const ftFill = hasFill(ann.fillColor);
              // Rect paint operator: B=fill+stroke, f=fill only, S=stroke only, n=neither.
              const ftRectOp = (ftFill && ftHasBorder) ? 'B' : ftFill ? 'f' : ftHasBorder ? 'S' : 'n';
              // The AP content lives in UNROTATED PDF page space, but the page
              // may carry /Rotate: viewers rotate the whole page — including
              // this appearance — for display. The content therefore needs the
              // page rotation compensated ON TOP of the annotation's own
              // visual rotation. Without this, text saved on a /Rotate 90/270
              // page reads sideways in every viewer after reopen.
              // Effective CCW angle in PDF space = pageRot - ftRotation (the
              // loader heuristic derives visual = -(angle - pageRot), which
              // round-trips back to ftRotation).
              const apRotation = (((ftRotation - pageRot) % 360) + 360) % 360;
              // Visual box dimensions: on 90/270-rotated pages the remapped
              // ftW/ftH are the PDF-space (swapped) dims; the drawn box and
              // the text layout must use the on-screen ones.
              const pageSwapsDims = pageRot === 90 || pageRot === 270;
              const visW = pageSwapsDims ? ftH : ftW;
              const visH = pageSwapsDims ? ftW : ftH;
              const aparteVakDekking = ftFill && fillOpacity != null && fillOpacity !== opacity;
              const emitFtBox = (bx, by) => {
                if (aparteVakDekking) ftStreamContent += 'q\n/GSbox gs\n';
                if (ftFill) {
                  const [fr, fg, fb] = hexToRgb(ann.fillColor);
                  ftStreamContent += `${fr} ${fg} ${fb} rg\n`;
                }
                if (ftHasBorder) {
                  ftStreamContent += `${ftBorderWidth} w\n${ftDashOp}${sr} ${sg} ${sb} RG\n`;
                }
                // Met wolkrand (#1342) het gebolde pad, zoals het scherm.
                const vakPad = ftWolk ? wolkVakPadPdf(bx, by, visW, visH, ftWolkBoog) : vakPadPdf(bx, by, visW, visH, vormVan(ann));
                ftStreamContent += `${vakPad}\n${ftRectOp}\n`;
                if (aparteVakDekking) ftStreamContent += 'Q\n';
              };
              // Wrap in a transform whenever the content is rotated in PDF
              // space OR the page itself is rotated (then the visual box dims
              // differ from the PDF-space Rect even at effective angle 0,
              // e.g. visual rotation 90 on a /Rotate 90 page).
              const needsRotationInAP = apRotation !== 0 || pageRot !== 0;
              if (needsRotationInAP) {
                const rad = -apRotation * Math.PI / 180;
                // Round: right angles must serialise as exact 0/±1 — raw
                // Math.cos(±270°) yields 6.1e-17 and exponent notation is not
                // a valid number in PDF content streams.
                const cosR = Math.round(Math.cos(rad) * 1e6) / 1e6;
                const sinR = Math.round(Math.sin(rad) * 1e6) / 1e6;
                const bboxCX = tbX1 + ftW / 2;
                const bboxCY = tbY1 + ftH / 2;
                ftStreamContent += 'q\n';
                ftStreamContent += `1 0 0 1 ${bboxCX} ${bboxCY} cm\n`;
                ftStreamContent += `${cosR} ${sinR} ${-sinR} ${cosR} 0 0 cm\n`;
                ftStreamContent += `1 0 0 1 ${-visW / 2} ${-visH / 2} cm\n`;
                emitFtBox(0, 0);
              } else {
                emitFtBox(tbX1, tbY1);
                // Clip text to text box area
                ftStreamContent += `${tbX1} ${tbY1} ${ftW} ${ftH} re W n\n`;
              }

              // Render text — word-wrapped to the box width to match OPDS's own
              // on-screen layout (same font chain, wrap points, line height and
              // baseline), so other viewers break + place lines identically and
              // long labels no longer overflow the box.
              const ftUsedFonts = new Set();
              const ftUitwijkFonts = new Map();
              const ftIngebedFonts = new Map();
              if (ann.text) {
                const ftFontSize = ann.fontSize || 14;
                const [tr, tg, tb] = ann.textColor ? hexToRgb(ann.textColor) : [0, 0, 0];
                const pdfFont = mapFontToPdfName(ann.fontFamily, ann.fontBold, ann.fontItalic);
                // Word-wrap against the on-screen (visual) box width — on
                // 90/270-rotated pages ann.width/height were remapped into
                // PDF space and would wrap against the wrong dimension.
                // Layout over de tekst die de WinAnsi-font echt toont.
                // Tekst die WinAnsi niet kan tonen (Chinees e.d.) gaat met een
                // ingebed CJK-font de appearance in, anders staan er vraagtekens.
                // Zonder CJK-font (bestand ontbreekt) blijft het de WinAnsi-
                // appearance van vroeger; de keten waarschuwt dan.
                const cjkTekst = heeftNietWinAnsi(ann.text) && await cjkKeten.beschikbaar(ann.text);
                // Een ingebed lettertype (#1020) toont zelf wat WinAnsi niet kan.
                const ftIngebed = await systeemFonts.voor(ann.fontFamily, !!ann.fontBold, !!ann.fontItalic);
                // Tekst met tekens buiten WinAnsi (#1624): in het gekozen
                // lettertype zelf als dat op deze computer staat, anders in de
                // gebundelde fonts (saver/cjk-fonts.js).
                const uitwijkRuns = async (tekst, vet, cursief) => {
                  const stijl = { vet: !!vet, cursief: !!cursief };
                  const eigen = await systeemFonts.voor(ann.fontFamily, stijl.vet, stijl.cursief, { ookStandaard: true });
                  if (!eigen) return cjkKeten.runs(tekst, stijl);
                  const uit = [];
                  for (const deel of splitsOpDekking(tekst, (cp) => eigen.glyphs.hasGlyphForCodePoint(cp))) {
                    if (deel.ingebed) uit.push({ tekst: deel.tekst, naam: eigen.naam, font: eigen.font });
                    else uit.push(...await cjkKeten.runs(deel.tekst, stijl));
                  }
                  return uit;
                };
                const apTekstvak = (cjkTekst || ftIngebed) ? ann : winAnsiTekstvak(ann);
                const layout = layoutTextboxForExport(
                  pageSwapsDims ? { ...apTekstvak, width: visW, height: visH } : apTekstvak);
                const pad = layout.padding;
                const lineHeight = layout.lineHeight;
                const align = ann.textAlign || 'left';
                // Frame: local 0,0 bottom-left when rotated, else absolute coords.
                const boxLeft = needsRotationInAP ? 0 : tbX1;
                const boxTop = needsRotationInAP ? visH : tbY2;
                const bottomLimit = needsRotationInAP ? 0 : tbY1;
                let textY = boxTop - pad - layout.halfLeading - layout.ascent;
                // Verticale uitlijning (boven, midden, onder) van het tekstblok.
                textY -= verticaleVerschuiving(ann.textVAlign, visH - 2 * pad, layout.lines.length * lineHeight);

                ftStreamContent += 'BT\n';
                const basisKleur = ann.textColor ? `${tr} ${tg} ${tb}` : '0 0 0';
                let huidigeKleur = basisKleur;
                // Onderstreept/doorgehaald (#619): lijnen per stuk tekst, na ET
                // getekend, op dezelfde hoogte als het scherm (shapes.js).
                const decoraties = [];
                ftStreamContent += `${basisKleur} rg 0 Tc 0 Tw 100 Tz 0 Tr\n`;
                // Met een ingebed lettertype (#1020) ook als begin-font: dan
                // staat er geen ongebruikt, niet-ingebed font in /Resources.
                const beginFont = ftIngebed ? ftIngebed.naam : pdfFont;
                if (ftIngebed) ftIngebedFonts.set(ftIngebed.naam, ftIngebed.font);
                ftStreamContent += `/${beginFont} ${ftFontSize} Tf\n`;
                let huidigFont = beginFont;
                let huidigeGrootte = ftFontSize;
                let huidigeRise = 0;
                // Een typemachineregel staat met de breedte waarmee zijn vak is
                // gemaakt (saver/typemachine.js): in de vervangende font is hij
                // breder dan op het canvas en blijft hij zo toch binnen het vak.
                const typemachine = ann.type === 'textbox' && ann.noWrap;
                for (const ln of layout.lines) {
                  if (textY < bottomLimit) break;
                  const lnW = typemachine ? typemachineRegelBreedte(ann, ln) : ln.width;
                  let textX = boxLeft + pad;
                  if (align === 'center') textX = boxLeft + pad + (layout.maxWidth - lnW) / 2;
                  else if (align === 'right') textX = boxLeft + visW - pad - lnW;
                  // Vak en regel zijn dan even breed op een rekenfout na; die
                  // mag geen getal als 1e-14 opleveren (geen geldig PDF-getal).
                  if (typemachine) textX = Math.round(textX * 1e6) / 1e6;
                  ftStreamContent += `${textX} ${textY} Td\n`;
                  // Per chunk zijn eigen font (vet/cursief); de pen loopt in
                  // PDF-tekstruimte vanzelf door na elke Tj.
                  const chunks = (ln.chunks && ln.chunks.length) ? ln.chunks : [{ text: ln.text, bold: !!ann.fontBold, italic: !!ann.fontItalic }];
                  let penX = textX;
                  for (const c of chunks) {
                    const runScale = scriptScale(c.script);
                    const runSize = ftFontSize * runScale;
                    const rise = scriptRise(c.script, ftFontSize);
                    if (rise !== huidigeRise) { ftStreamContent += `${rise} Ts\n`; huidigeRise = rise; }
                    // Dezelfde fontnaam kan nu een andere grootte hebben.
                    if (runSize !== huidigeGrootte) { huidigFont = null; huidigeGrootte = runSize; }
                    // Kleur en decoratie van dit stuk tekst (runs uit /RC, #619).
                    const kleur = c.color ? hexToRgb(c.color).join(' ') : basisKleur;
                    if (kleur !== huidigeKleur) { ftStreamContent += `${kleur} rg\n`; huidigeKleur = kleur; }
                    const cw = layout.measure ? layout.measure(c.text, c.bold, c.italic) * runScale : 0;
                    if (c.underline) decoraties.push({ x: penX, y: textY + rise - layout.descent * runScale * 0.5, w: cw, kleur });
                    if (c.strikethrough) decoraties.push({ x: penX, y: textY + rise + layout.ascent * runScale * 0.3, w: cw, kleur });
                    penX += cw;
                    // Het gekozen lettertype ingebed (#1020): tekens die het
                    // font heeft gaan met dat font, de rest langs de oude weg.
                    const ingebed = await systeemFonts.voor(ann.fontFamily, c.bold, c.italic);
                    if (ingebed) {
                      for (const deel of splitsOpDekking(c.text, (cp) => ingebed.glyphs.hasGlyphForCodePoint(cp))) {
                        if (deel.ingebed) {
                          ftIngebedFonts.set(ingebed.naam, ingebed.font);
                          if (ingebed.naam !== huidigFont) { ftStreamContent += `/${ingebed.naam} ${runSize} Tf\n`; huidigFont = ingebed.naam; }
                          ftStreamContent += `${ingebed.font.encodeText(deel.tekst).toString()} Tj\n`;
                        } else if (cjkTekst && heeftNietWinAnsi(deel.tekst)) {
                          for (const run of await uitwijkRuns(deel.tekst, c.bold, c.italic)) {
                            if (run.naam !== huidigFont) { ftStreamContent += `/${run.naam} ${runSize} Tf\n`; huidigFont = run.naam; }
                            ftStreamContent += `${run.font.encodeText(run.tekst).toString()} Tj\n`;
                            ftUitwijkFonts.set(run.naam, run.font);
                          }
                        } else {
                          const f = mapFontToPdfName(ann.fontFamily, c.bold, c.italic);
                          ftUsedFonts.add(f);
                          if (f !== huidigFont) { ftStreamContent += `/${f} ${runSize} Tf\n`; huidigFont = f; }
                          ftStreamContent += `(${winAnsiLiteral(deel.tekst)}) Tj\n`;
                        }
                      }
                      continue;
                    }
                    if (cjkTekst && heeftNietWinAnsi(c.text)) {
                      // Per teken het eerste font dat het heeft.
                      for (const run of await uitwijkRuns(c.text, c.bold, c.italic)) {
                        if (run.naam !== huidigFont) { ftStreamContent += `/${run.naam} ${runSize} Tf\n`; huidigFont = run.naam; }
                        ftStreamContent += `${run.font.encodeText(run.tekst).toString()} Tj\n`;
                        ftUitwijkFonts.set(run.naam, run.font);
                      }
                      continue;
                    }
                    const f = mapFontToPdfName(ann.fontFamily, c.bold, c.italic);
                    ftUsedFonts.add(f);
                    if (f !== huidigFont) { ftStreamContent += `/${f} ${runSize} Tf\n`; huidigFont = f; }
                    // WinAnsi-codes als octale escapes: pdf-lib zou van '€'
                    // anders de lage byte (0xAC, '¬') in de stream zetten.
                    const escaped = winAnsiLiteral(c.text);
                    ftStreamContent += `(${escaped}) Tj\n`;
                  }
                  ftStreamContent += `${-textX} ${-textY} Td\n`;
                  textY -= lineHeight;
                }
                ftStreamContent += 'ET\n';
                const r4 = (v) => Math.round(v * 1e4) / 1e4;
                for (const d of decoraties) {
                  if (!(d.w > 0)) continue;
                  ftStreamContent += `${d.kleur} RG 1 w [] 0 d ${r4(d.x)} ${r4(d.y)} m ${r4(d.x + d.w)} ${r4(d.y)} l S\n`;
                }
              }

              if (needsRotationInAP) {
                ftStreamContent += 'Q\n';
              }

              // Font dicts for resources — één per gebruikte variant
              // (basisstijl plus eventuele vet/cursief-runs).
              const pdfFont = mapFontToPdfName(ann.fontFamily, ann.fontBold, ann.fontItalic);
              if (!ftIngebedFonts.size) ftUsedFonts.add(pdfFont);
              const ftFontResources = {};
              for (const f of ftUsedFonts) {
                ftFontResources[f] = tekstvakFontDict(context, f);
              }
              for (const [naam, font] of ftUitwijkFonts) ftFontResources[naam] = font.ref;
              for (const [naam, font] of ftIngebedFonts) ftFontResources[naam] = font.ref;

              // Use absolute BBox (same as Rect) with Matrix to translate origin
              const apStreamDict = {
                Type: 'XObject',
                Subtype: 'Form',
                BBox: [x1, y1, x2, y2],
                Matrix: [1, 0, 0, 1, -x1, -y1],
                Resources: context.obj({
                  Font: context.obj(ftFontResources),
                  ...(aparteVakDekking ? { ExtGState: context.obj({ GSbox: { ca: fillOpacity } }) } : {}),
                })
              };

              const ftApStream = context.stream(ftStreamContent, apStreamDict);
              const ftApRef = context.register(ftApStream);
              const ftApDict = context.obj({ N: ftApRef });
              annotDict.set(PDFName.of('AP'), ftApDict);
              // Checksum of this appearance: the keys of the app below describe
              // it, and no longer count once another editor has rebuilt it.
              annotDict.set(PDFName.of('OPS_APSum'), context.obj(apSom(ftStreamContent)));

              // Store the exact VISUAL angle for our loader to recover.
              // ALWAYS written — including 0: on /Rotate'd pages the AP
              // content above carries a page-compensation transform, and
              // without an explicit key the loader's matrix heuristic would
              // misread that compensation as annotation rotation.
              annotDict.set(PDFName.of('OPS_Rotation'), context.obj(ftRotation));
              // The shape of the box (rounded or oval); a rectangle is the default and gets no key.
              if (vormVan(ann) !== 'rect') annotDict.set(PDFName.of('OPS_BoxShape'), PDFName.of(vormVan(ann)));
              // Vertical alignment of the text; top is the default and gets no key.
              if (ann.textVAlign === 'middle' || ann.textVAlign === 'bottom') annotDict.set(PDFName.of('OPS_TextVAlign'), PDFName.of(ann.textVAlign));
            }

            break;
          }

          case 'comment': {
            // Text annotation (sticky note)
            const x = convertX(ann.x);
            const y = convertY(ann.y);

            // Map internal icon name to PDF /Name value
            const iconNameMap = {
              comment: 'Comment', note: 'Note', help: 'Help',
              insert: 'Insert', key: 'Key', newparagraph: 'NewParagraph',
              paragraph: 'Paragraph', check: 'Check', circle: 'Circle',
              cross: 'Cross', star: 'Star'
            };
            const icoonMaat = ann.width > 0 ? ann.width : 24;
            const pdfIconName = iconNameMap[(ann.icon || 'comment').toLowerCase()] || 'Comment';

            annotDict = context.obj({
              Type: 'Annot',
              Subtype: 'Text',
              Rect: [x, y - icoonMaat, x + icoonMaat, y],
              Contents: pdfTextString(ann.text || ann.comment || ''),
              C: hexToColorArray(ann.color || '#FFFF00'),
              CA: opacity,
              T: pdfTextString(ann.author || 'User'),
              M: pdfDatum(ann.modifiedAt),
              Name: pdfIconName,
              Open: ann.popupOpen || false,
              F: computeAnnotFlags(ann)
            });
            if (icoonMaat !== 24) annotDict.set(PDFName.of('OPS_IconSize'), context.obj(icoonMaat));
            // Draaiing van het pictogram (#619): de specificatie kent er geen
            // sleutel voor; andere lezers tekenen hun eigen pictogram rechtop.
            if (ann.rotation) annotDict.set(PDFName.of('OPS_Rotation'), context.obj(ann.rotation));
            break;
          }

          case 'fileAttachment': {
            // Bijlage-annotatie (#376): pictogram met ingesloten bestand.
            const faW = ann.width || 24;
            const faH = ann.height || 24;
            const faInhoud = await bijlageInhoud(annRaw, activeDoc);
            const faBestand = annRaw.attachment || {};
            // Onbewerkt blijft het origineel staan zoals het was (met /FS, /AP
            // en sleutels die de app niet kent, zoals /CI), ook als de inhoud
            // te lezen is. Bewerkt en de inhoud niet te lezen: de nieuwe
            // annotatie krijgt de oorspronkelijke bestandsspecificatie, zodat
            // het ingesloten bestand niet stil verdwijnt.
            const faOrigineel = origineleBijlage(context, verwijderdeRefs, annRaw);
            if (faOrigineel?.ref && !alleenAnnotaties && !bijlageBewerkt(annRaw)
                && !behoudenBijlagen.has(faOrigineel.ref)) {
              behoudenRef = faOrigineel.ref;
              behoudenBijlagen.add(behoudenRef);
              break;
            }
            annotDict = bouwBijlageAnnotatie(pdfDocLib, {
              rect: [convertX(ann.x), convertY(ann.y + faH), convertX(ann.x + faW), convertY(ann.y)],
              icoon: ann.icon,
              kleur: ann.color,
              kleurArray: hexToColorArray(ann.color || '#2B579A'),
              opacity,
              tekst: ann.text || '',
              auteur: pdfTextString(ann.author || 'User'),
              flags: computeAnnotFlags(ann),
              tekstObj: pdfTextString,
              bestand: {
                naam: faBestand.name || 'attachment',
                beschrijving: faBestand.description || ann.text || '',
                mime: faBestand.mime || undefined,
                aangemaakt: faBestand.createdAt || undefined,
                gewijzigd: faBestand.modifiedAt || undefined,
                relatie: faBestand.relationship || undefined,
                grootte: faBestand.size ?? undefined,
                ...(faInhoud?.bytes ? { bytes: faInhoud.bytes } : faInhoud?.ruw ? { ruw: faInhoud.ruw } : {}),
              },
              bestaandeFs: faInhoud ? undefined : faOrigineel?.fs,
            });
            if (!faInhoud && !faOrigineel && annotDict) console.warn(`[saver] file attachment "${faBestand.name}" has no content; written without /EF`);
            break;
          }

          case 'stamp': {
            // Stamp annotation — with or without embedded image
            const x1 = convertX(ann.x);
            const y1 = convertY(ann.y + ann.height);
            const x2 = convertX(ann.x + ann.width);
            const y2 = convertY(ann.y);

            // Map app stamp names to PDF spec standard names (ISO 32000-1 Table 181)
            const stdStampNames = {
              'Approved': 'Approved', 'Rejected': 'NotApproved', 'Not Approved': 'NotApproved',
              'Draft': 'Draft', 'Confidential': 'Confidential', 'Final': 'Final',
              'For Review': 'ForComment', 'Void': 'Expired', 'As Is': 'AsIs', 'Revised': 'Experimental'
            };
            const pdfStampName = stdStampNames[ann.stampName] || ann.stampName || 'Draft';

            // Draaiing en pagina-/Rotate gaan in de appearance; /Rect wordt de
            // omhullende van het gedraaide vak (saver/stempel-draaiing.js).
            // Zonder appearance (geen bitmap, geen tekst) blijft het vak zelf.
            const stPlaatsing = stempelAppearance({
              w: ann.width, h: ann.height, paginaRotatie: pageRot,
              rotatie: ann.rotation, ruimte: ann.imageData ? ann.apImageSpace : undefined,
            });
            const stRect = (ann.imageData || ann.stampText)
              ? stempelRect([x1, y1, x2, y2], stPlaatsing) : [x1, y1, x2, y2];

            const stampDictObj = {
              Type: 'Annot',
              Subtype: 'Stamp',
              Rect: stRect,
              // /Name is een PDFName: alleen ASCII (de echte naam staat in /Subj en OPS_StampName).
              // A text stamp with its own appearance gets its own name: with a
              // standard name ('Draft') some editors draw their built-in stamp
              // instead as soon as the stamp is edited or rotated.
              Name: asciiPdfName((!ann.imageData && ann.stampText) ? `OPS_${pdfStampName.replace(/\s+/g, '')}` : pdfStampName, 'Draft'),
              Subj: pdfTextString(ann.stampName || pdfStampName),
              C: colorArr,
              CA: opacity,
              T: pdfTextString(ann.author || 'User'),
              M: pdfDatum(ann.modifiedAt),
              // De naam uit het bestand blijft (#629); een nieuw stempel krijgt er een.
              NM: ann.nm && !gebruikteNm.has(String(ann.nm)) ? pdfTextString(String(ann.nm))
                : PDFString.of('stamp_' + Date.now().toString(36) + Math.random().toString(36).substr(2, 6)),
              F: computeAnnotFlags(ann)
            };
            stampDictObj.IT = PDFName.of('Stamp');

            if (ann.stampName) stampDictObj.OPS_StampName = pdfTextString(ann.stampName);
            // Palette-symbool-id + IFC-classificatie (NEN 1414-stempels e.d.)
            // — roundtrip zodat het eigenschappenpaneel en het IFC-report de
            // categorie na heropenen behouden.
            if (ann.symbolId) stampDictObj.OPS_SymbolId = pdfTextString(ann.symbolId);
            if (ann.ifcCategory) stampDictObj.OPS_IfcCategory = pdfTextString(ann.ifcCategory);
            if (ann.ifcPredefinedType) stampDictObj.OPS_IfcPredefined = pdfTextString(ann.ifcPredefinedType);
            // Linked image (an image that round-tripped as a stamp keeps
            // its source path across saves). Hex string: literal PDFString
            // would corrupt Windows backslashes (\r, \n... are escapes).
            if (ann.linkedPath) stampDictObj.OPS_LinkedPath = PDFHexString.fromText(ann.linkedPath);

            annotDict = context.obj(stampDictObj);

            // Dynamic stamp (#629): appearance with the filled-in fields,
            // template + values in app keys so it stays editable.
            if (ann.dynamicStamp && !ann.imageData) {
              await writeDynamicStamp({
                context, annotDict, ds: ann.dynamicStamp, placement: stPlaatsing,
                embedImage: async (dataUrl) => {
                  const { bytes, isJpeg } = await imageBytesFromDataUrl(dataUrl);
                  return (isJpeg ? await pdfDocLib.embedJpg(bytes) : await embedPngSnel(pdfDocLib, bytes)).ref;
                },
              });
              annotDict.set(PDFName.of('C'), context.obj(hexToColorArray(ann.dynamicStamp.template.color || ann.color || '#c00000')));
            } else if (!ann.imageData && ann.stampText) {
              // Generate AP stream for text-only stamps
              // De stempel tekent in visuele afmetingen binnen één draai-cm
              // (pagina-/Rotate en draaiing in de app); zonder beide is de
              // prefix leeg en zijn visW/visH gelijk aan het vak. De clip op
              // het vak geeft de lader de maat terug (stempel-geometrie.js).
              const { prefix: stPrefix, visW, visH, bboxW, bboxH } = stPlaatsing;
              const [sr, sg, sb] = hexToRgb(ann.stampColor || ann.color || '#ef4444');
              const fontSize = Math.min(visH * 0.45, 22);
              // Breedte en string over dezelfde (WinAnsi-)tekst.
              const stampTekst = toWinAnsiText(ann.stampText);
              const textW = stampTekst.length * fontSize * 0.58;
              const textX = (visW - textW) / 2;
              const textY = (visH - fontSize) / 2.4;
              const escaped = winAnsiLiteral(stampTekst);
              const k = 0.5522847498;
              const r = Math.min(visW, visH) * 0.15;
              const rrect = (rx, ry, rw, rh, cr) => {
                const kr = cr * k;
                return `${rx+cr} ${ry} m ${rx+rw-cr} ${ry} l ${rx+rw-cr+kr} ${ry} ${rx+rw} ${ry+cr-kr} ${rx+rw} ${ry+cr} c ` +
                  `${rx+rw} ${ry+rh-cr} l ${rx+rw} ${ry+rh-cr+kr} ${rx+rw-cr+kr} ${ry+rh} ${rx+rw-cr} ${ry+rh} c ` +
                  `${rx+cr} ${ry+rh} l ${rx+cr-kr} ${ry+rh} ${rx} ${ry+rh-cr+kr} ${rx} ${ry+rh-cr} c ` +
                  `${rx} ${ry+cr} l ${rx} ${ry+cr-kr} ${rx+cr-kr} ${ry} ${rx+cr} ${ry} c h\n`;
              };
              let s = `q\n${stPrefix}0 0 ${visW} ${visH} re W n\n2 w ${sr} ${sg} ${sb} RG\n${rrect(0, 0, visW, visH, r)}S\n`;
              s += `BT\n/F1 ${fontSize} Tf\n${sr} ${sg} ${sb} rg\n${textX} ${textY} Td\n(${escaped}) Tj\nET\nQ\n`;
              const fontDict = context.obj({ Type: 'Font', Subtype: 'Type1', BaseFont: 'Helvetica-Bold', Encoding: 'WinAnsiEncoding' });
              const apStream = context.stream(s, {
                Type: 'XObject', Subtype: 'Form', BBox: [0, 0, bboxW, bboxH],
                Resources: context.obj({ Font: context.obj({ F1: fontDict }) })
              });
              const apStreamRef = context.register(apStream);
              annotDict.set(PDFName.of('AP'), context.obj({ N: apStreamRef }));
              // De tekst zelf, zodat de stempel als tekststempel terugkomt
              // (loader/stempel-tekst.js) en niet als uitsnede van de weergave.
              // Hex: een losse ')' in een letterlijke string breekt het bestand.
              annotDict.set(PDFName.of('OPS_StampText'), PDFHexString.fromText(ann.stampText));
              // /C is de kleur die de appearance tekent; de loader leest hem terug.
              annotDict.set(PDFName.of('C'), context.obj(hexToColorArray(ann.stampColor || ann.color || '#ef4444')));
            }

            // Embed image data if present (e.g. north arrow, custom stamps)
            if (ann.imageData) {
              try {
                const { bytes, isJpeg } = await imageBytesFromDataUrl(ann.imageData);
                const embeddedImage = isJpeg
                  ? await pdfDocLib.embedJpg(bytes)
                  : await embedPngSnel(pdfDocLib, bytes);

                const imageRef = embeddedImage.ref;
                // Draaiing en pagina-/Rotate in één cm om het midden; rauwe
                // XObject-pixels (apImageSpace 'pdf', zonder draaiing) gaan
                // ongedraaid terug, anders draait de inhoud dubbel. Zie
                // saver/stempel-draaiing.js.
                const { prefix: imgPrefix, clip: imgClip, visW, visH, bboxW, bboxH } = stPlaatsing;
                const alpha = ann.opacity !== undefined ? ann.opacity : 1;
                let apContent;
                const resources = { XObject: context.obj({ Img: imageRef }) };

                if (alpha < 1) {
                  const gsDict = context.obj({ Type: 'ExtGState', ca: alpha, CA: alpha });
                  const gsRef = context.register(gsDict);
                  resources.ExtGState = context.obj({ GS0: gsRef });
                  apContent = `q\n/GS0 gs\n${imgPrefix}${imgClip}${visW} 0 0 ${visH} 0 0 cm\n/Img Do\nQ\n`;
                } else {
                  apContent = `q\n${imgPrefix}${imgClip}${visW} 0 0 ${visH} 0 0 cm\n/Img Do\nQ\n`;
                }

                const apStream = context.stream(
                  apContent,
                  {
                    Type: 'XObject',
                    Subtype: 'Form',
                    BBox: [0, 0, bboxW, bboxH],
                    Resources: context.obj(resources)
                  }
                );
                const apStreamRef = context.register(apStream);
                const apDict = context.obj({ N: apStreamRef });
                annotDict.set(PDFName.of('AP'), apDict);
              } catch (imgErr) {
                console.warn('Failed to embed stamp image:', imgErr);
                // Zichtbaar melden: een stil verdwenen afbeelding valt pas op
                // als een ontvanger het bestand opent (#352).
                updateStatusMessage(i18next.t('saveImageEmbedFailed'));
              }
            }
            break;
          }

          case 'image':
          case 'signature': {
            // Save image/signature as Stamp annotation with embedded image AP stream
            const x1 = convertX(ann.x);
            const y1 = convertY(ann.y + ann.height);
            const x2 = convertX(ann.x + ann.width);
            const y2 = convertY(ann.y);
            // Draaiing en pagina-/Rotate in de appearance, /Rect is de
            // omhullende van het gedraaide vak (saver/stempel-draaiing.js).
            const imgPlaatsing = stempelAppearance({
              w: ann.width, h: ann.height, paginaRotatie: pageRot,
              rotatie: ann.rotation, ruimte: ann.apImageSpace,
            });

            const imgDictObj = {
              Type: 'Annot',
              Subtype: 'Stamp',
              Rect: ann.imageData ? stempelRect([x1, y1, x2, y2], imgPlaatsing) : [x1, y1, x2, y2],
              Name: ann.type === 'signature' ? 'Signature' : asciiPdfName(ann.stampName, 'Image'),
              Contents: pdfTextString(ann.type === 'signature' ? 'Signature' : (ann.stampText || ann.subject || '')),
              C: colorArr,
              CA: opacity,
              T: pdfTextString(ann.author || 'User'),
              M: pdfDatum(ann.modifiedAt),
              F: computeAnnotFlags(ann)
            };

            // Linked image: store the source path so the app refreshes the
            // bitmap from disk on reopen (the embed below stays as a
            // self-contained fallback for other viewers). Hex string: literal
            // PDFString would corrupt Windows backslashes (\r, \n... are escapes).
            if (ann.linkedPath) imgDictObj.OPS_LinkedPath = PDFHexString.fromText(ann.linkedPath);
            // Colour tint (compare-overlays): private key so the app restores
            // the editable tint on reopen; the AP stream below additionally
            // bakes a Multiply fill so other viewers show the tint too.
            const imgTint = (ann.tintColor && ann.tintColor !== 'none') ? ann.tintColor : null;
            if (imgTint) imgDictObj.OPS_TintColor = pdfTextString(imgTint);

            // Non-destructive crop (issue #212): fractions 0-1 trimmed per
            // side. Round-trip via OPS_Crop* keys; the AP below draws the
            // FULL image shifted/scaled behind a clip so other viewers show
            // the cropped result while the embedded bitmap stays complete.
            const cropL = Math.max(0, Math.min(0.95, ann.cropLeft || 0));
            const cropT = Math.max(0, Math.min(0.95, ann.cropTop || 0));
            const cropR = Math.max(0, Math.min(0.95, ann.cropRight || 0));
            const cropB = Math.max(0, Math.min(0.95, ann.cropBottom || 0));
            const hasCrop = ann.type === 'image' && (cropL || cropT || cropR || cropB) &&
              (cropL + cropR) < 1 && (cropT + cropB) < 1;
            if (hasCrop) {
              imgDictObj.OPS_CropLeft = cropL;
              imgDictObj.OPS_CropTop = cropT;
              imgDictObj.OPS_CropRight = cropR;
              imgDictObj.OPS_CropBottom = cropB;
            }

            // Word-style image adjustments (grayscale / brightness / contrast).
            // These have no direct PDF operator, so — like the editable tint —
            // the EMBEDDED bitmap stays pristine and the values round-trip via
            // private OPS_ keys; the app re-applies them at render time (canvas
            // filter). Baking into the bitmap would double-apply on reopen (the
            // loader re-reads the embedded bitmap into ann.imageData), so we
            // deliberately keep it unfiltered. Trade-off: third-party viewers
            // show the unadjusted image — acceptable for V1.
            if (ann.grayscale) imgDictObj.OPS_Grayscale = true;
            if (ann.brightness !== undefined && ann.brightness !== 1) imgDictObj.OPS_Brightness = ann.brightness;
            if (ann.contrast !== undefined && ann.contrast !== 1) imgDictObj.OPS_Contrast = ann.contrast;

            annotDict = context.obj(imgDictObj);

            // Embed the actual image data into the appearance stream
            if (ann.imageData) {
              try {
                const { bytes, isJpeg } = await imageBytesFromDataUrl(ann.imageData);
                const embeddedImage = isJpeg
                  ? await pdfDocLib.embedJpg(bytes)
                  : await embedPngSnel(pdfDocLib, bytes);

                const imageRef = embeddedImage.ref;

                // Build AP stream content with opacity via ExtGState
                const alpha = ann.opacity !== undefined ? ann.opacity : 1;
                // Draaiing en pagina-/Rotate in één cm; rauwe XObject-pixels
                // (apImageSpace 'pdf') gaan ongedraaid terug — zie het
                // stempel-pad hierboven.
                const { prefix: imgPrefix, clip: imgClip, visW, visH, bboxW, bboxH } = imgPlaatsing;
                let apContent;
                const resources = { XObject: context.obj({ Img: imageRef }) };
                const extGStates = {};

                // Crop-aware image matrix: scale the full image up so the
                // visible source window maps exactly onto [0,visW]x[0,visH],
                // then clip to that rect. Image space: top row sits at v=1, so
                // cropTop trims from the v=1 side and cropBottom from v=0.
                let imgOps;
                if (hasCrop) {
                  const r4 = (n) => Number(n.toFixed(4));
                  const sw = visW / (1 - cropL - cropR);
                  const sh = visH / (1 - cropT - cropB);
                  const ox = -cropL * sw;
                  const oy = -cropB * sh;
                  imgOps = `0 0 ${r4(visW)} ${r4(visH)} re W n\n${r4(sw)} 0 0 ${r4(sh)} ${r4(ox)} ${r4(oy)} cm\n/Img Do`;
                } else {
                  imgOps = `${imgClip}${visW} 0 0 ${visH} 0 0 cm\n/Img Do`;
                }

                if (alpha < 1) {
                  const gsDict = context.obj({ Type: 'ExtGState', ca: alpha, CA: alpha });
                  // Accumulator-patroon (GS0 hier, GS1 voor tint verderop);
                  // resources.ExtGState wordt na afloop uit `extGStates` gezet.
                  // Crop-bewuste `imgOps` i.p.v. de volledige-beeld-cm.
                  extGStates.GS0 = context.register(gsDict);
                  apContent = `q\n/GS0 gs\n${imgPrefix}${imgOps}\nQ\n`;
                } else {
                  apContent = `q\n${imgPrefix}${imgOps}\nQ\n`;
                }

                // Colour tint: Multiply-blend fill over the image, so other
                // viewers render the same tint while the embedded bitmap
                // itself stays unmodified (round-trips untinted).
                if (imgTint) {
                  const [tintR, tintG, tintB] = hexToRgb(imgTint);
                  const tintGs = context.obj({
                    Type: 'ExtGState', BM: PDFName.of('Multiply'), ca: alpha, CA: alpha,
                  });
                  extGStates.GS1 = context.register(tintGs);
                  apContent += `q\n/GS1 gs\n${imgPrefix}${tintR} ${tintG} ${tintB} rg\n0 0 ${visW} ${visH} re f\nQ\n`;
                }
                if (Object.keys(extGStates).length > 0) {
                  resources.ExtGState = context.obj(extGStates);
                }

                // Create Form XObject that draws the image scaled to annotation size
                const apStream = context.stream(
                  apContent,
                  {
                    Type: 'XObject',
                    Subtype: 'Form',
                    BBox: [0, 0, bboxW, bboxH],
                    Resources: context.obj(resources)
                  }
                );
                const apStreamRef = context.register(apStream);
                const apDict = context.obj({ N: apStreamRef });
                annotDict.set(PDFName.of('AP'), apDict);
              } catch (imgErr) {
                console.warn('Failed to embed image in annotation:', imgErr);
                // Zichtbaar melden: een stil verdwenen afbeelding/handtekening
                // valt pas op als een ontvanger het bestand opent (#352).
                updateStatusMessage(i18next.t('saveImageEmbedFailed'));
              }
            }
            break;
          }

          case 'scaleRegion': {
            const srx1 = convertX(ann.x);
            const sry1 = convertY(ann.y + ann.height);
            const srx2 = convertX(ann.x + ann.width);
            const sry2 = convertY(ann.y);
            const srDict = {
              Type: 'Annot',
              Subtype: 'Square',
              Rect: [srx1, sry1, srx2, sry2],
              C: hexToColorArray(ann.color || '#ff9800'),
              CA: opacity,
              T: pdfTextString(ann.author || 'User'),
              Contents: pdfTextString(ann.label || ''),
              M: pdfDatum(ann.modifiedAt),
              OPS_Subtype: PDFString.of('scaleRegion'),
              OPS_ScaleString: pdfTextString(ann.scaleString || '1:100'),
              OPS_Units: pdfTextString(ann.units || 'mm'),
              F: computeAnnotFlags(ann)
            };
            if (ann.label) srDict.OPS_Label = pdfTextString(ann.label);
            // Toegewezen tekeningtype (regelset-id) reist mee met het gebied.
            if (ann.tekeningtypeId) {
              srDict.OPS_Tekeningtype = pdfTextString(ann.tekeningtypeId);
            }
            // Numeric ratio for forward-compat (denominator of 1:N)
            const m = String(ann.scaleString || '').match(/1\s*[:/]\s*(\d+(?:\.\d+)?)/);
            if (m) srDict.OPS_ScaleRatio = 1 / parseFloat(m[1]);
            if (ann.lineWidth) srDict.OPS_LineWidth = ann.lineWidth;
            // Vulling (#611): een eigen vulkleur als /IC; een eigen
            // vul-doorzichtigheid altijd in OPS_FillOpacity (ook als hij gelijk
            // is aan /CA). Zonder die sleutel geldt bij heropenen het oude
            // uiterlijk (10 % van de doorzichtigheid), zie scale-region-style.js.
            if (hasFill(ann.fillColor)) srDict.IC = hexToColorArray(ann.fillColor);
            if (ann.fillOpacity !== undefined && ann.fillOpacity !== null) srDict.OPS_FillOpacity = ann.fillOpacity;
            annotDict = context.obj(srDict);
            annotDict.set(PDFName.of('BS'), buildBorderStyle(context, ann.lineWidth || 1.5, 'dashed'));
            // Appearance met vulling en rand op hun eigen alfa, zodat andere
            // lezers hetzelfde tonen als het scherm.
            const srAp = schaalgebiedAppearance(ann);
            if (srAp) {
              const srGs = {};
              for (const [naam, velden] of Object.entries(srAp.extGState)) {
                srGs[naam] = context.obj({ Type: 'ExtGState', ...velden });
              }
              const srStream = context.stream(srAp.inhoud, {
                Type: 'XObject', Subtype: 'Form', BBox: srAp.bbox,
                Resources: context.obj(Object.keys(srGs).length ? { ExtGState: context.obj(srGs) } : {}),
              });
              annotDict.set(PDFName.of('AP'), context.obj({ N: context.register(srStream) }));
            }
            break;
          }

          case 'viewport': {
            const vpx1 = convertX(ann.x);
            const vpy1 = convertY(ann.y + ann.height);
            const vpx2 = convertX(ann.x + ann.width);
            const vpy2 = convertY(ann.y);
            const vpDict = {
              Type: 'Annot',
              Subtype: 'Square',
              Rect: [vpx1, vpy1, vpx2, vpy2],
              C: hexToColorArray(ann.color || '#0066cc'),
              CA: opacity,
              T: pdfTextString(ann.author || 'User'),
              Contents: pdfTextString(ann.name || 'Viewport'),
              M: pdfDatum(ann.modifiedAt),
              OPS_Subtype: PDFString.of('viewport'),
              F: computeAnnotFlags(ann)
            };
            if (ann.pixelsPerUnit) vpDict.OPS_PixelsPerUnit = ann.pixelsPerUnit;
            if (ann.unit) vpDict.OPS_Unit = pdfTextString(ann.unit);
            if (ann.scaleRatio) vpDict.OPS_ScaleRatio = pdfTextString(ann.scaleRatio);
            if (ann.lineWidth) vpDict.OPS_LineWidth = ann.lineWidth;
            annotDict = context.obj(vpDict);
            annotDict.set(PDFName.of('BS'), buildBorderStyle(context, ann.lineWidth || 1.5, 'dashed'));
            break;
          }

          case 'scaleBar': {
            const sbx1 = convertX(ann.x);
            const sby1 = convertY(ann.y + ann.height);
            const sbx2 = convertX(ann.x + ann.width);
            const sby2 = convertY(ann.y);
            const sbDict = {
              Type: 'Annot',
              Subtype: 'Square',
              Rect: [sbx1, sby1, sbx2, sby2],
              C: hexToColorArray(ann.color || '#000000'),
              CA: opacity,
              T: pdfTextString(ann.author || 'User'),
              Contents: PDFString.of('Scale Bar'),
              M: pdfDatum(ann.modifiedAt),
              OPS_Subtype: PDFString.of('scaleBar'),
              F: computeAnnotFlags(ann)
            };
            if (ann.pixelsPerUnit) sbDict.OPS_PixelsPerUnit = ann.pixelsPerUnit;
            if (ann.unit) sbDict.OPS_Unit = pdfTextString(ann.unit);
            if (ann.divisions) sbDict.OPS_Divisions = ann.divisions;
            if (ann.totalUnits) sbDict.OPS_TotalUnits = ann.totalUnits;
            if (ann.lineWidth) sbDict.OPS_LineWidth = ann.lineWidth;
            if (ann.rotation) sbDict.OPS_Rotation = ann.rotation;
            annotDict = context.obj(sbDict);
            break;
          }

          case 'scheduleTable': {
            const stx1 = convertX(ann.x);
            const sty1 = convertY(ann.y + ann.height);
            const stx2 = convertX(ann.x + ann.width);
            const sty2 = convertY(ann.y);
            // The appearance draws the table for other programs, printing and
            // flattening; its size follows the rows, as on screen.
            const { tableRect, setTableAppearance } = await import('./saver/staat-tabel-ap.js');
            const stRect = tableRect(annRaw, puntNaarPdf) || [stx1, sty1, stx2, sty2];
            const stDict = {
              Type: 'Annot',
              Subtype: 'Square',
              Rect: stRect,
              C: [0, 0, 0],
              CA: opacity,
              T: pdfTextString(ann.author || 'User'),
              Contents: PDFString.of('Schedule Table'),
              M: pdfDatum(ann.modifiedAt),
              OPS_Subtype: PDFString.of('scheduleTable'),
              F: computeAnnotFlags(ann)
            };
            if (ann.scheduleData) {
              stDict.OPS_ScheduleData = pdfTextString(JSON.stringify(ann.scheduleData));
            }
            if (ann.groupByMode) {
              stDict.OPS_GroupBy = pdfTextString(ann.groupByMode);
            }
            // The rows travel in the file, so the table comes back on reopen;
            // the column keys let "copy without prices" leave amounts out.
            if (Array.isArray(ann.columns) && Array.isArray(ann.rows)) {
              const { scheduleId, title, columns, columnKeys, groupField, rows } = ann;
              stDict.OPS_ScheduleTable = pdfTextString(JSON.stringify(
                { scheduleId, title, columns, columnKeys, groupField, rows }));
            }
            annotDict = context.obj(stDict);
            await setTableAppearance(pdfDocLib, annotDict, annRaw, {
              rect: stRect, rotate: pageRot, opacity, cjk: cjkKeten,
              embedPng: (bytes) => embedPngSnel(pdfDocLib, bytes),
            });
            break;
          }

          case 'stavenreeks': {
            // ── Wapeningsstaven-reeks ──────────────────────────────────────
            // HARDE EIS: zichtbaar én als ÉÉN object verplaatsbaar in elke
            // andere PDF-editor. Daarom één /Stamp-annotatie met een eigen
            // /AP /N Form-XObject dat de HELE reeks tekent.
            //
            // Canonieke conventie (research-pdf-rotatie-mechanica.md §12.5.5):
            //   /Rect   = AABB van het volledige element (incl. poten, punten
            //             én label)
            //   /BBox   = [0 0 w h]  (= /Rect-afmeting)
            //   /Matrix = identiteit
            //   geen top-level /Rotate
            // Zo is de getransformeerde appearance-box exact gelijk aan de
            // BBox en wordt matrix A uit stap (b) een zuivere translatie met
            // sx = sy = 1 — geen vervorming, en een editor die alleen /Rect
            // verschuift laat de tekening correct meeschuiven.
            //
            // De geometrie komt UITSLUITEND uit de gedeelde pure module, met
            // de deterministische breedte-schatter (geen canvas bij het
            // opslaan), zodat de PDF exact tekent wat de module beschrijft.
            // Schaal-bewuste puntstraal: dezelfde px-per-mm als het canvas,
            // zodat de PDF-appearance exact dezelfde staafdikte tekent.
            const srGeom = buildStavenreeks(ann, { pxPerMm: stavenreeksPxPerMm(ann) });
            const srA = srGeom.aabb;
            const srX1 = convertX(srA.x);
            const srY1 = convertY(srA.y + srA.height);
            const srX2 = convertX(srA.x + srA.width);
            const srY2 = convertY(srA.y);
            const srW = srX2 - srX1;
            const srH = srY2 - srY1;

            const srLocal = toLocalPrimitives(srGeom.primitives, srA, { flipY: true });
            const srStroke = ann.strokeColor || ann.color || '#000000';
            const srBuilt = buildStavenreeksAP({
              geom: srGeom, local: srLocal,
              strokeColorHex: srStroke,
              // Eigen waarde of geërfd uit het tekeningtype (drafting-rules).
              lineWidth: effectiveDraftingLineWidth(ann),
            });

            const srDict = {
              Type: 'Annot',
              Subtype: 'Stamp',
              Rect: [srX1, srY1, srX2, srY2],
              C: hexToColorArray(srStroke),
              CA: opacity,
              T: pdfTextString(ann.author || 'User'),
              // Leesbare tekst voor de annotatielijst van andere editors.
              // Hex-string zodat het ⌀-teken (U+2300) als Unicode overleeft.
              Contents: PDFHexString.fromText(labelText(ann.count, ann.diameter)),
              M: pdfDatum(ann.modifiedAt),
              F: computeAnnotFlags(ann),
              // Eigen parameters, zodat wij het parametrische object exact
              // kunnen herstellen. Ontbreken ze (andere editor heeft de
              // annotatie herschreven), dan valt de loader terug op de
              // appearance zonder te crashen.
              OPS_Subtype: PDFString.of('stavenreeks'),
              OPS_SRCount: srGeom.params.count,
              OPS_SRDiameter: srGeom.params.diameter,
              OPS_SRBarLengthMm: srGeom.params.barLengthMm,
              // Staafnummer en staalkwaliteit voor de buigstaat (leeg = automatisch).
              ...(String(ann.barMark ?? '').trim() ? { OPS_SRBarMark: pdfTextString(String(ann.barMark).trim()) } : {}),
              ...(String(ann.steelGrade ?? '').trim() ? { OPS_SRSteelGrade: pdfTextString(String(ann.steelGrade).trim()) } : {}),
              OPS_SRLegDir: pdfTextString(srGeom.params.legDir),
              OPS_SRLegLength: srGeom.params.legLength,
              OPS_SRLineTail: srGeom.params.lineTail,
              OPS_SRFontSize: srGeom.params.fontSize,
              OPS_SRLabelSide: pdfTextString(srGeom.params.labelSide),
              OPS_SRLineWidth: effectiveDraftingLineWidth(ann),
              // Reekslijn in PDF-coördinaten + de /Rect zoals WIJ hem schreven.
              // Bij heropenen vergelijken we OPS_SRRect met de actuele /Rect:
              // een verschil betekent dat een andere editor het object heeft
              // verplaatst, en die verschuiving passen we op de geometrie toe.
              OPS_SRGeom: context.obj([
                convertX(ann.startX), convertY(ann.startY),
                convertX(ann.endX), convertY(ann.endY),
              ]),
              OPS_SRRect: context.obj([srX1, srY1, srX2, srY2]),
            };

            annotDict = context.obj(srDict);

            if (srBuilt && srBuilt.content) {
              const srRes = {};
              if (srBuilt.needsFont) {
                srRes.Font = context.obj({
                  Helv: context.obj({
                    Type: 'Font', Subtype: 'Type1',
                    BaseFont: 'Helvetica', Encoding: 'WinAnsiEncoding',
                  }),
                });
              }
              const srAp = context.stream(srBuilt.content, {
                Type: 'XObject', Subtype: 'Form',
                BBox: [0, 0, srW, srH],
                Matrix: [1, 0, 0, 1, 0, 0],   // IDENTITEIT — bewust
                Resources: context.obj(srRes),
              });
              annotDict.set(PDFName.of('AP'), context.obj({ N: context.register(srAp) }));
            }
            break;
          }

          case 'betonbalk': {
            // ── Betonbalk (plattegrond) ────────────────────────────────────
            // Opslaan als /Polygon met /Vertices = de balkomtrek, zodat een
            // extern PDF-programma iets redelijks toont en het object als één
            // geheel verplaatsbaar is. De eigen appearance-stream tekent de
            // exacte lijnvoering (verstek-joins, eindkappen, hartlijn én de
            // inter-balk-trims van dit moment). Privésleutels herstellen het
            // object bij heropenen als bewerkbare betonbalk.
            //
            // Canonieke conventie (§12.5.5): BBox = /Rect-maat, Matrix zuivere
            // translatie (attachVectorAP), geen top-level rotatie — alle
            // geometrie zit in start/eind zelf.
            // Tagbreedte (centrering en AABB) over de tekst die de
            // WinAnsi-appearance toont; voor ASCII gelijk aan de schatter.
            const bbGeom = buildBetonbalk(ann, {
              ...betonbalkBuildOpts(ann, docAnnotations),
              measureText: (tekst, fs) => betonbalkApproxTextWidth(toWinAnsiText(tekst), fs),
            });
            if (!bbGeom) continue;

            const bbVertices = [];
            for (const pt of bbGeom.outline) {
              bbVertices.push(convertX(pt.x), convertY(pt.y));
            }
            // /Rect uit de VOLLEDIGE AABB (incl. tagvak en hartlijn): de
            // appearance-BBox clipt op /Rect, dus een tag boven de band zou
            // anders wegvallen in externe viewers.
            const bbA = bbGeom.aabb;
            const bbCorners = [
              [convertX(bbA.x), convertY(bbA.y)],
              [convertX(bbA.x + bbA.width), convertY(bbA.y + bbA.height)],
            ];
            const bbMinX = Math.min(bbCorners[0][0], bbCorners[1][0]);
            const bbMaxX = Math.max(bbCorners[0][0], bbCorners[1][0]);
            const bbMinY = Math.min(bbCorners[0][1], bbCorners[1][1]);
            const bbMaxY = Math.max(bbCorners[0][1], bbCorners[1][1]);
            const bbPad = borderWidth + 2;
            const bbRect = [bbMinX - bbPad, bbMinY - bbPad, bbMaxX + bbPad, bbMaxY + bbPad];
            const bbStroke = ann.strokeColor || ann.color || '#000000';

            // Lijnstuk (start→eind) in PDF-coördinaten.
            const bbGeomArr = [
              convertX(bbGeom.rawCenter[0].x), convertY(bbGeom.rawCenter[0].y),
              convertX(bbGeom.rawCenter[1].x), convertY(bbGeom.rawCenter[1].y),
            ];

            const bbDict = {
              Type: 'Annot',
              Subtype: 'Polygon',
              Rect: bbRect,
              Vertices: bbVertices,
              C: hexToColorArray(bbStroke),
              CA: opacity,
              T: pdfTextString(ann.author || 'User'),
              Contents: pdfTextString(ann.subject || ''),
              M: pdfDatum(ann.modifiedAt),
              F: computeAnnotFlags(ann),
              // Eigen parameters voor het herstellen als bewerkbare balk.
              // Ontbreken ze (extern PDF-programma heeft de annotatie
              // herschreven), dan laadt hij als gewone polygon — nooit crashen.
              OPS_Subtype: PDFString.of('betonbalk'),
              OPS_BreedteMm: bbGeom.params.breedteMm,
              OPS_HoogteMm: bbGeom.params.hoogteMm,
              OPS_Lijnstijl: pdfTextString(bbGeom.params.lijnstijl),
              OPS_BbLineWidth: effectiveDraftingLineWidth(ann),
              OPS_BbHartlijnTonen: bbGeom.params.toonHartlijn ? 1 : 0,
              OPS_BbTagTonen: bbGeom.params.tagTonen ? 1 : 0,
              OPS_BbTagTekst: pdfTextString(bbGeom.params.tagTekst),
              OPS_BbTagDx: bbGeom.params.tagOffsetX,
              OPS_BbTagDy: bbGeom.params.tagOffsetY,
              // Lijnstuk in PDF-coördinaten + de /Rect zoals WIJ hem
              // schreven: wijkt de actuele /Rect daarvan af, dan heeft een
              // ander programma het object verplaatst en past de loader die
              // verschuiving op start/eind toe (zelfde patroon als de
              // stavenreeks).
              OPS_BbGeom: context.obj(bbGeomArr),
              OPS_BbRect: context.obj(bbRect),
            };
            annotDict = context.obj(bbDict);
            annotDict.set(PDFName.of('BS'), buildBorderStyle(context, borderWidth, 'solid'));

            attachVectorAP(context, annotDict, buildBetonbalkAP({
              geom: bbGeom, X: convertX, Y: convertY,
              strokeColorHex: bbStroke,
              // Eigen waarde of geërfd uit het tekeningtype (drafting-rules).
              lineWidth: effectiveDraftingLineWidth(ann),
            }), bbRect);
            break;
          }

          case 'systeemraster': {
            // ── Systeemraster (platenveld) ─────────────────────────────────
            // Opslaan als /Polygon met /Vertices = de contour, zodat een
            // extern PDF-programma iets redelijks toont en het object als
            // één geheel verplaatsbaar is. De appearance-stream tekent de
            // exacte lijnvoering (contour + geclipt raster + tag).
            // Privésleutels herstellen het object bij heropenen als
            // bewerkbaar systeemraster; de contour komt dan uit /Vertices
            // zelf, dus een verplaatsing in een ander programma reist mee.
            const sgGeom = buildSysteemraster(ann, systeemrasterBuildOpts(ann));
            if (!sgGeom) continue;

            // /Vertices = de contour-NODES (niet de vlakke boog-uitslag):
            // dat zijn de bewerkbare hoekpunten bij heropenen; de bogen
            // reizen mee via de parallelle arrays OPS_SgArcFlags/-Bulges.
            const sgNodes = sgGeom.nodes || sgGeom.contour;
            const sgVertices = [];
            for (const pt of sgNodes) {
              sgVertices.push(convertX(pt.x), convertY(pt.y));
            }
            // Systeem-metadata (bogen, type, randprofiel, paneel-overrides)
            // via de pure vertaalhelper — zelfde bron als de unittests.
            const sgOps = systeemToOps({ ...ann, points: sgNodes });
            const sgA = sgGeom.aabb;
            const sgCorners = [
              [convertX(sgA.x), convertY(sgA.y)],
              [convertX(sgA.x + sgA.width), convertY(sgA.y + sgA.height)],
            ];
            const sgMinX = Math.min(sgCorners[0][0], sgCorners[1][0]);
            const sgMaxX = Math.max(sgCorners[0][0], sgCorners[1][0]);
            const sgMinY = Math.min(sgCorners[0][1], sgCorners[1][1]);
            const sgMaxY = Math.max(sgCorners[0][1], sgCorners[1][1]);
            const sgPad = borderWidth + 2;
            const sgRect = [sgMinX - sgPad, sgMinY - sgPad, sgMaxX + sgPad, sgMaxY + sgPad];
            const sgStroke = ann.strokeColor || ann.color || '#000000';
            const sgP = sgGeom.params;

            const sgDict = {
              Type: 'Annot',
              Subtype: 'Polygon',
              Rect: sgRect,
              Vertices: sgVertices,
              C: hexToColorArray(sgStroke),
              CA: opacity,
              T: pdfTextString(ann.author || 'User'),
              Contents: pdfTextString(ann.subject || ''),
              M: pdfDatum(ann.modifiedAt),
              F: computeAnnotFlags(ann),
              // Eigen parameters voor het herstellen als bewerkbaar raster.
              // Ontbreken ze (extern herschreven), dan laadt hij als gewone
              // polygon — nooit crashen.
              OPS_Subtype: PDFString.of('systeemraster'),
              OPS_SgOrigX: sgP.originXMm,
              OPS_SgOrigY: sgP.originYMm,
              OPS_SgEqX: sgP.equalizeX ? 1 : 0,
              OPS_SgEqY: sgP.equalizeY ? 1 : 0,
              OPS_SgRand: pdfTextString(sgP.randConditie),
              OPS_SgMinRand: sgP.minRandMm,
              OPS_SgHoek: sgP.rasterHoek,
              OPS_SgTagTonen: sgP.tagTonen ? 1 : 0,
              OPS_SgFontSize: sgP.tagFontSize,
              OPS_SgLineWidth: ann.lineWidth ?? 1,
              // Systeem (v1: systeemplafond) — type, randprofiel en IFC.
              OPS_SgSysType: pdfTextString(sgOps.sysType),
              OPS_SgEdge: pdfTextString(sgOps.edgeProfiel),
              OPS_IfcCategory: pdfTextString(ann.ifcCategory || ''),
            };
            // Plaatmaat: weg bij een onbevestigde maat van het type (#567) —
            // de loader vult dan niets in; het type bepaalt de maat.
            if (sgP.plaatBreedteMm != null) sgDict.OPS_SgPlaatB = sgP.plaatBreedteMm;
            if (sgP.plaatHoogteMm != null) sgDict.OPS_SgPlaatH = sgP.plaatHoogteMm;
            if (ann.ifcPredefinedType) {
              sgDict.OPS_IfcPredefined = pdfTextString(ann.ifcPredefinedType);
            }
            // Boogsegmenten: parallelle arrays per contour-node (vlag +
            // bulge), zelfde conventie als filledArea.
            if (sgOps.hasArcs) {
              sgDict.OPS_SgArcFlags = sgOps.arcFlags;
              sgDict.OPS_SgArcBulges = sgOps.arcBulges;
            }
            // Paneel-overrides (alleen niet-default): compacte JSON —
            // paneeltype-id's én component-in-cel-verwijzingen.
            if (sgOps.panelsJson) {
              sgDict.OPS_SgPanels = pdfTextString(sgOps.panelsJson);
            }
            // Randprofiel-overrides per contoursegment.
            if (sgOps.edgesJson) {
              sgDict.OPS_SgEdges = pdfTextString(sgOps.edgesJson);
            }
            // Sparingen (rechthoekige gaten, mm t.o.v. de raster-AABB).
            const sgSparingenJson = sparingenToJson(ann);
            if (sgSparingenJson) {
              sgDict.OPS_SgSparingen = pdfTextString(sgSparingenJson);
            }
            // SYSTEEMTYPE: verwijzing + JSON-snapshot van de definitie,
            // zodat de PDF zijn typen meebrengt naar andere machines (de
            // loader registreert onbekende typen bij in de registry).
            if (ann.systeemTypeId) {
              sgDict.OPS_SgTypeId = pdfTextString(String(ann.systeemTypeId));
              const sgTypeJson = systeemTypeToJson(sgGeom.typeDef
                || getSysteemTypeById(ann.systeemTypeId));
              if (sgTypeJson) sgDict.OPS_SgTypeDef = pdfTextString(sgTypeJson);
            }
            // Koppelingen van extensies (#574): hun eigen gegevens per
            // extensie, als JSON; alleen geldige koppelingen.
            const sgLinksJson = linksNaarJson(ann);
            if (sgLinksJson) sgDict.OPS_SgExtLinks = pdfTextString(sgLinksJson);
            annotDict = context.obj(sgDict);
            annotDict.set(PDFName.of('BS'), buildBorderStyle(context, borderWidth, 'solid'));

            attachVectorAP(context, annotDict, buildSysteemrasterAP({
              geom: sgGeom, X: convertX, Y: convertY,
              strokeColorHex: sgStroke,
              lineWidth: ann.lineWidth ?? 1,
            }), sgRect);
            break;
          }

          case 'measureAngle': {
            if (!ann.point1 || !ann.vertex || !ann.point2) continue;
            const ap1x = convertX(ann.point1.x), ap1y = convertY(ann.point1.y);
            const avx = convertX(ann.vertex.x), avy = convertY(ann.vertex.y);
            const ap2x = convertX(ann.point2.x), ap2y = convertY(ann.point2.y);
            const aMinX = Math.min(ap1x, avx, ap2x) - 5;
            const aMinY = Math.min(ap1y, avy, ap2y) - 5;
            const aMaxX = Math.max(ap1x, avx, ap2x) + 5;
            const aMaxY = Math.max(ap1y, avy, ap2y) + 5;
            const maDict = {
              Type: 'Annot',
              Subtype: 'PolyLine',
              Rect: [aMinX, aMinY, aMaxX, aMaxY],
              Vertices: [ap1x, ap1y, avx, avy, ap2x, ap2y],
              C: hexToColorArray(ann.strokeColor || '#ff0000'),
              CA: opacity,
              T: pdfTextString(ann.author || 'User'),
              Contents: pdfTextString(ann.measureText || ''),
              M: pdfDatum(ann.modifiedAt),
              OPS_Subtype: PDFString.of('measureAngle'),
              F: computeAnnotFlags(ann)
            };
            if (ann.arcRadius && ann.arcRadius !== 30) maDict.OPS_ArcRadius = ann.arcRadius;
            annotDict = context.obj(maDict);
            annotDict.set(PDFName.of('BS'), buildBorderStyle(context, borderWidth, ann.borderStyle));
            // Vector /AP so the angle arms AND the angle value label render in
            // other viewers (label was Contents-only) — issue #256.
            attachVectorAP(context, annotDict, buildPolylineMeasureAP({
              points: [ann.point1, ann.vertex, ann.point2], X: convertX, Y: convertY,
              strokeColorHex: ann.strokeColor || '#ff0000', lineWidth: borderWidth,
              borderStyle: ann.borderStyle, text: ann.measureText,
            }), maDict.Rect);
            break;
          }

          case 'measureDistance': {
            // Maatlijn met hulplijnen, schaal en appearance: saver/maatlijn-opslaan.js.
            annotDict = maatlijnAnnotatie({
              ann, annRaw, doc, preferences: state.preferences, scaleSources,
              context, convertX, convertY, opacity, borderWidth, paginaRotatie: pageRot || 0,
            });
            break;
          }

          case 'measureArea': {
            // Save as Polygon annotation with measurement data
            if (!ann.points || ann.points.length < 3) continue;
            let maVertices = [];
            for (const pt of ann.points) {
              maVertices.push(convertX(pt.x), convertY(pt.y));
            }
            // Zijdematen (#536): de teksten uit de annotatie zoals de app hem
            // toont (annRaw: de schaal hoort bij die plaats), de plaatsing in
            // het ongedraaide paginaframe van `ann`.
            const maZijden = ann.measureShowEdgeLengths === true
              ? vlakZijdeTeksten(annRaw).map(z => ({ index: z.index, tekst: z.tekst }))
              : null;
            const maDraaiing = ((pageRot || 0) * Math.PI) / 180;
            // Omtrek in het label (#1464): alleen de appearance en de /Rect
            // dragen de langere tekst; /Contents blijft de oppervlakte alleen.
            const maOmtrek = toontOmtrek(annRaw) && ann.measureShowLabel !== false;
            const maLabel = maOmtrek ? vlakLabelTekst(annRaw) : ann.measureText;

            const maDict = {
              Type: 'Annot',
              Subtype: 'Polygon',
              // Over alle ringen, dus ook over een tweede deel naast de
              // buitenring: buiten de /Rect knipt een andere lezer het weg (#457).
              // Met zijdematen ook over hun tekst.
              // Een verschoven label hoort ook binnen de /Rect (#1600).
              Rect: meetvlakRect(ann, convertX, convertY, maZijden, maDraaiing,
                maOmtrek || (ann.labelX != null && ann.measureShowLabel !== false) ? maLabel : undefined),
              Vertices: maVertices,
              C: hexToColorArray(ann.strokeColor || '#ff0000'),
              CA: opacity,
              T: pdfTextString(ann.author || 'User'),
              Contents: pdfTextString(ann.measureText || ''),
              M: pdfDatum(ann.modifiedAt),
              IT: PDFName.of('PolygonDimension'),
              OPS_Subtype: PDFString.of('measureArea'),
              F: computeAnnotFlags(ann)
            };
            if (hasFill(ann.fillColor)) {
              maDict.IC = hexToColorArray(ann.fillColor);
            }
            annotDict = context.obj(maDict);
            annotDict.set(PDFName.of('BS'), buildBorderStyle(context, borderWidth, ann.borderStyle));
            // Schaal van het vlak als /Measure (#536): de eigen schaal, of
            // die van de pagina (OPS_ScaleInherited), zodat andere programma's
            // het vlak als meting lezen (#959). /A in de eenheid van het label.
            writeDimensionMeasure(annotDict, context, annRaw, doc, state.preferences, scaleSources, { vlak: true });
            // Arcering: de parameters mee, niet alleen de lijnen in de
            // appearance — anders is de arcering na heropenen weg en schrijft
            // de volgende save een kaal vlak.
            schrijfHatchMeta(annotDict, ann, context);
            // Save holes as custom OPS_Holes array
            if (ann.holes && ann.holes.length > 0) {
              const holesArray = ann.holes.map(hole => {
                const holeVertices = [];
                for (const pt of hole) {
                  holeVertices.push(convertX(pt.x));
                  holeVertices.push(convertY(pt.y));
                }
                return context.obj(holeVertices);
              });
              annotDict.set(PDFName.of('OPS_Holes'), context.obj(holesArray));
            }
            // Vector /AP so the outline + fill AND the measurement value label
            // (Contents-only today) render in other viewers — issue #256.
            // Zonder rand (#431): geen omtrek; het label krijgt de kleur waarin
            // het scherm het tekent.
            const maZonderRand = !!randSleutelZonderRand(ann);
            // Verborgen label, zaadpunt en naam van een ruimte (plattegrond).
            schrijfPlattegrondMeta(annotDict, ann, context, convertX, convertY);
            schrijfLabelPlaats(context, annotDict, ann, convertX, convertY);
            attachVectorAP(context, annotDict, buildMeasureAreaAP({
              points: ann.points, holes: ann.holes, X: convertX, Y: convertY,
              fillColorHex: ann.fillColor,
              strokeColorHex: maZonderRand ? colorWithoutStroke(ann) : (ann.strokeColor || '#ff0000'),
              heeftRand: !maZonderRand,
              lineWidth: borderWidth, borderStyle: ann.borderStyle,
              hatchPattern: ann.hatchPattern, hatchColorHex: ann.hatchColor,
              hatchScale: ann.hatchScale, hatchAngle: (ann.hatchAngle || 0) - pageRot,
              text: ann.measureShowLabel === false ? '' : maLabel,
              labelX: ann.labelX, labelY: ann.labelY,
              zijdeTeksten: maZijden, draaiing: maDraaiing,
              zijdeFontSize: zijdeTekstGrootte(ann), zijdeOffsets: zijdeOffsets(ann),
              // Eigen vul-alfa (bv. een extern meetvlak op 30%) ook in de
              // appearance, anders tonen andere lezers het vlak na opslaan dekkend.
              fillAlpha: fillOpacity, lijnAlpha: opacity,
            }), maDict.Rect);
            break;
          }

          case 'filledArea': {
            // User-drawn filled area: persisted as a /Polygon with our private
            // OPS_Subtype='filledArea' marker, fill color (IC), hatch metadata,
            // optional /OPS_Holes for cutouts, and parallel arrays
            // /OPS_ArcFlags + /OPS_ArcBulges to round-trip arc-segment metadata.
            if (!ann.points || ann.points.length < 3) continue;
            const faVertices = [];
            const faArcFlags = [];
            const faArcBulges = [];
            let anyArc = false;
            for (const pt of ann.points) {
              faVertices.push(convertX(pt.x), convertY(pt.y));
              const isArc = pt.arc === true;
              faArcFlags.push(isArc ? 1 : 0);
              faArcBulges.push(isArc ? (typeof pt.bulge === 'number' ? pt.bulge : 0.3) : 0);
              if (isArc) anyArc = true;
            }
            const faDict = {
              Type: 'Annot',
              Subtype: 'Polygon',
              // Zie measureArea: de omhullende loopt over alle ringen (#457).
              Rect: vlakRect(ann, convertX, convertY, 2),
              Vertices: faVertices,
              C: hexToColorArray(ann.strokeColor || ann.color || '#000000'),
              CA: opacity,
              T: pdfTextString(ann.author || 'User'),
              Contents: pdfTextString(ann.subject || ''),
              M: pdfDatum(ann.modifiedAt),
              OPS_Subtype: PDFString.of('filledArea'),
              F: computeAnnotFlags(ann),
            };
            if (ann.fillColor && ann.fillColor !== 'none' && ann.fillColor !== 'transparent') {
              faDict.IC = hexToColorArray(ann.fillColor);
            }
            annotDict = context.obj(faDict);
            annotDict.set(PDFName.of('BS'), buildBorderStyle(context, borderWidth, ann.borderStyle));
            // Arcering: parameters mee, anders is de arcering na heropenen weg.
            schrijfHatchMeta(annotDict, ann, context);
            // Holes (re-uses existing OPS_Holes loader path).
            // Also persist per-hole arc metadata as parallel arrays
            // /OPS_HoleArcFlags + /OPS_HoleArcBulges (array of sub-arrays,
            // one entry per hole, each entry one flag/bulge per hole vertex).
            if (ann.holes && ann.holes.length > 0) {
              const holesArr = ann.holes.map(hole => {
                const hv = [];
                for (const pt of hole) { hv.push(convertX(pt.x)); hv.push(convertY(pt.y)); }
                return context.obj(hv);
              });
              annotDict.set(PDFName.of('OPS_Holes'), context.obj(holesArr));
              let anyHoleArc = false;
              const holeFlagsArr = ann.holes.map(hole => {
                const flags = [];
                for (const pt of hole) {
                  const isArc = pt && pt.arc === true;
                  if (isArc) anyHoleArc = true;
                  flags.push(isArc ? 1 : 0);
                }
                return context.obj(flags);
              });
              const holeBulgesArr = ann.holes.map(hole => {
                const bulges = [];
                for (const pt of hole) {
                  const isArc = pt && pt.arc === true;
                  bulges.push(isArc ? (typeof pt.bulge === 'number' ? pt.bulge : 0.3) : 0);
                }
                return context.obj(bulges);
              });
              if (anyHoleArc) {
                annotDict.set(PDFName.of('OPS_HoleArcFlags'), context.obj(holeFlagsArr));
                annotDict.set(PDFName.of('OPS_HoleArcBulges'), context.obj(holeBulgesArr));
              }
            }
            // Arc segment data — only emit when at least one vertex is an arc.
            if (anyArc) {
              annotDict.set(PDFName.of('OPS_ArcFlags'), context.obj(faArcFlags));
              annotDict.set(PDFName.of('OPS_ArcBulges'), context.obj(faArcBulges));
            }
            // Vector /AP so the solid fill + hatch pattern show in other viewers
            // (they render only /AP, not our OPS_Hatch* keys) — issue #256.
            // Zonder rand (#431): geen omtrek; een arcering zonder eigen kleur
            // krijgt de kleur waarin het scherm haar tekent.
            const faZonderRand = !!randSleutelZonderRand(ann);
            attachVectorAP(context, annotDict, buildFilledAreaAP({
              points: ann.points, holes: ann.holes, X: convertX, Y: convertY,
              fillColorHex: ann.fillColor,
              strokeColorHex: faZonderRand ? colorWithoutStroke(ann) : (ann.strokeColor || ann.color || '#000000'),
              heeftRand: !faZonderRand,
              lineWidth: borderWidth, borderStyle: ann.borderStyle,
              hatchPattern: ann.hatchPattern, hatchColorHex: ann.hatchColor,
              hatchScale: ann.hatchScale, hatchAngle: (ann.hatchAngle || 0) - pageRot,
              fillAlpha: fillOpacity, lijnAlpha: opacity,
            }), faDict.Rect);
            break;
          }

          case 'measurePerimeter': {
            // Save as PolyLine annotation with measurement data
            if (!ann.points || ann.points.length < 2) continue;
            let mpVertices = [];
            let mpMinX = Infinity, mpMinY = Infinity, mpMaxX = -Infinity, mpMaxY = -Infinity;

            for (const pt of ann.points) {
              const px = convertX(pt.x);
              const py = convertY(pt.y);
              mpVertices.push(px, py);
              mpMinX = Math.min(mpMinX, px); mpMaxX = Math.max(mpMaxX, px);
              mpMinY = Math.min(mpMinY, py); mpMaxY = Math.max(mpMaxY, py);
            }

            const mpDict = {
              Type: 'Annot',
              Subtype: 'PolyLine',
              Rect: [mpMinX - 2, mpMinY - 2, mpMaxX + 2, mpMaxY + 2],
              Vertices: mpVertices,
              C: hexToColorArray(ann.strokeColor || '#ff0000'),
              CA: opacity,
              T: pdfTextString(ann.author || 'User'),
              Contents: pdfTextString(ann.measureText || ''),
              M: pdfDatum(ann.modifiedAt),
              IT: PDFName.of('PolyLineDimension'),
              OPS_Subtype: PDFString.of('measurePerimeter'),
              F: computeAnnotFlags(ann)
            };
            // Save line endings
            if (ann.startHead || ann.endHead) {
              const mapHead = (h) => {
                switch (h) {
                  case 'open': return 'OpenArrow';
                  case 'closed': return 'ClosedArrow';
                  case 'diamond': return 'Diamond';
                  case 'circle': return 'Circle';
                  case 'square': return 'Square';
                  case 'slash': return 'Slash';
                  case 'butt': return 'Butt';
                  case 'openReversed': return 'ROpenArrow';
                  case 'closedReversed': return 'RClosedArrow';
                  default: return 'None';
                }
              };
              mpDict.LE = [PDFName.of(mapHead(ann.startHead)), PDFName.of(mapHead(ann.endHead))];
            }
            if (ann.headSize && ann.headSize !== 12) mpDict.OPS_HeadSize = ann.headSize;
            // Holle punten van een omtrekmaat uit een ander programma.
            Object.assign(mpDict, kopVullingSleutels(ann));
            annotDict = context.obj(mpDict);
            // Schaal als /Measure, zoals bij een maat: andere programma's lezen
            // de omtrekmaat zo als meting (#959).
            writeDimensionMeasure(annotDict, context, annRaw, doc, state.preferences, scaleSources);
            // Diepte van de omtrekmaat (#311).
            schrijfPlattegrondMeta(annotDict, ann, context, convertX, convertY);
            annotDict.set(PDFName.of('BS'), buildBorderStyle(context, borderWidth, ann.borderStyle));
            schrijfLabelPlaats(context, annotDict, ann, convertX, convertY);
            // Vector /AP so the polyline AND the perimeter value label render in
            // other viewers (label was Contents-only) — issue #256.
            attachVectorAP(context, annotDict, buildPolylineMeasureAP({
              points: ann.points, X: convertX, Y: convertY,
              strokeColorHex: ann.strokeColor || '#ff0000', lineWidth: borderWidth,
              borderStyle: ann.borderStyle, text: ann.measureShowLabel === false ? '' : omtrekLabel(ann),
              labelX: ann.labelX, labelY: ann.labelY,
            }), mpDict.Rect);
            break;
          }

          case 'wall': {
            // Wall segment: persisted as a /Line along the centreline with
            // private OPS metadata (thickness + material hatch) so the wall
            // reconstructs fully when re-opened in this app, while other
            // viewers still show at least the centreline.
            const wx1 = convertX(ann.startX);
            const wy1 = convertY(ann.startY);
            const wx2 = convertX(ann.endX);
            const wy2 = convertY(ann.endY);
            const wPad = Math.max(borderWidth, 4);
            const wDict = {
              Type: 'Annot',
              Subtype: 'Line',
              Rect: [
                Math.min(wx1, wx2) - wPad, Math.min(wy1, wy2) - wPad,
                Math.max(wx1, wx2) + wPad, Math.max(wy1, wy2) + wPad,
              ],
              L: [wx1, wy1, wx2, wy2],
              C: hexToColorArray(ann.strokeColor || ann.color || '#000000'),
              CA: opacity,
              T: pdfTextString(ann.author || 'User'),
              Contents: pdfTextString(ann.subject || ''),
              M: pdfDatum(ann.modifiedAt),
              F: computeAnnotFlags(ann),
              OPS_Subtype: PDFString.of('wall'),
              OPS_DikteMm: ann.dikteMm ?? 100,
              OPS_IfcCategory: pdfTextString(ann.ifcCategory || ifcCategoryForAnnotationType('wall')),
            };
            annotDict = context.obj(wDict);
            annotDict.set(PDFName.of('BS'), buildBorderStyle(context, borderWidth, 'solid'));
            schrijfHatchMeta(annotDict, ann, context);
            // Own hatch background of this wall (#1608); private key.
            if (ann.hatchBg) annotDict.set(PDFName.of('OPS_HatchBg'), pdfTextString(ann.hatchBg));
            if (ann.isolatieType) {
              annotDict.set(PDFName.of('OPS_IsolatieType'), pdfTextString(ann.isolatieType));
            }
            // Join per uiteinde uit (#476): alleen als een uiteinde afwijkt.
            schrijfWandJoinMeta(annotDict, ann);
            // Gehoste openingen (#1229): de lijst reist mee, zodat deur en
            // raam na heropenen weer bij de wand horen.
            schrijfPlattegrondMeta(annotDict, ann, context, convertX, convertY);
            // Vector /AP so the wall BODY (thickness band + material fill/hatch
            // + outline) shows in other viewers instead of just the thin
            // centreline — issue #256. The band + material are resolved with the
            // same helpers the on-screen renderer uses, so the look matches.
            try {
              const wallShape = computeWallShape(ann, docAnnotations);
              const band = wallShape && wallShape.poly;
              if (band && band.length >= 3) {
                let fillBg = null, wHatch = null, wHatchColor = null, wHatchScale = null, wHatchAngle = null;
                const mat = resolveWallMaterial(ann);
                if (mat) {
                  const wallAngleDeg = Math.atan2(ann.endY - ann.startY, ann.endX - ann.startX) * 180 / Math.PI;
                  if (mat.kind === 'iso') {
                    const iso = mat.iso || {};
                    fillBg = ann.hatchBg || iso.bg || mat.bg || '#eeeeee';
                    wHatch = 'nen47-isolatie';
                    wHatchColor = ann.hatchColor || iso.fg || '#7a7a7a';
                    wHatchScale = 100;
                    wHatchAngle = wallAngleDeg;
                  } else if (mat.kind !== 'none') {
                    fillBg = ann.hatchBg || mat.bg || null;
                    wHatch = mat.pattern || mat.id;
                    wHatchColor = ann.hatchColor || mat.fg || ann.strokeColor || ann.color || '#000000';
                    wHatchScale = (ann.hatchScale != null && ann.hatchScale !== 100) ? ann.hatchScale : (mat.dens ?? 100);
                    wHatchAngle = (ann.hatchAngle ?? 0) + wallAngleDeg;
                  }
                }
                // Expand /Rect to the band bbox so the /AP BBox doesn't clip it.
                const bxs = band.map(p => convertX(p.x));
                const bys = band.map(p => convertY(p.y));
                const wRect = [Math.min(...bxs) - 2, Math.min(...bys) - 2, Math.max(...bxs) + 2, Math.max(...bys) + 2];
                annotDict.set(PDFName.of('Rect'), context.obj(wRect));
                attachVectorAP(context, annotDict, buildWallAP({
                  bandPoints: band, bandPieces: wallShape.stukken,
                  outlineSegments: wallShape.lijnen, X: convertX, Y: convertY,
                  strokeColorHex: ann.strokeColor || ann.color || '#000000', lineWidth: borderWidth,
                  fillBgHex: fillBg, hatchPattern: wHatch, hatchColorHex: wHatchColor,
                  hatchScale: wHatchScale, hatchAngle: wHatchAngle,
                }), wRect);
              }
            } catch (wallApErr) {
              console.warn('[saver] wall /AP embed failed:', wallApErr);
            }
            break;
          }

          case 'parametricSymbol': {
            // Persist as /Square with private OPS metadata so the bbox is
            // visible in non-supporting viewers and the symbol can be
            // reconstructed when re-opened in this app.
            let psAnn = ann;
            if ([ann.startX, ann.startY, ann.endX, ann.endY].every(Number.isFinite)) {
              psAnn = { ...ann };
              syncTwoPointGeometry(
                psAnn, ann.startX, ann.startY, ann.endX, ann.endY, annRaw.height,
              );
            }
            let psx1 = convertX(psAnn.x);
            let psy1 = convertY(psAnn.y + psAnn.height);
            let psx2 = convertX(psAnn.x + psAnn.width);
            let psy2 = convertY(psAnn.y);
            if (psAnn.rotation) {
              const rad = psAnn.rotation * Math.PI / 180;
              const cos = Math.abs(Math.cos(rad));
              const sin = Math.abs(Math.sin(rad));
              const pw = Math.abs(psx2 - psx1);
              const ph = Math.abs(psy2 - psy1);
              const newW = pw * cos + ph * sin;
              const newH = pw * sin + ph * cos;
              const cx = (psx1 + psx2) / 2;
              const cy = (psy1 + psy2) / 2;
              psx1 = cx - newW / 2;
              psx2 = cx + newW / 2;
              psy1 = cy - newH / 2;
              psy2 = cy + newH / 2;
            }
            const strokeColorArr = ann.strokeColor ? hexToColorArray(ann.strokeColor) : colorArr;
            const psDict = {
              Type: 'Annot',
              Subtype: 'Square',
              Rect: [psx1, psy1, psx2, psy2],
              C: strokeColorArr,
              CA: opacity,
              T: pdfTextString(ann.author || 'User'),
              Contents: pdfTextString(ann.subject || ''),
              M: pdfDatum(ann.modifiedAt),
              F: computeAnnotFlags(ann),
              OPS_Subtype: PDFString.of('parametricSymbol'),
              OPS_SymbolId: pdfTextString(ann.symbolId || ''),
              OPS_Params: pdfTextString(JSON.stringify(ann.params || {})),
              OPS_IfcCategory: pdfTextString(ann.ifcCategory || ''),
            };
            psDict.BS = buildBorderStyle(context, borderWidth, ann.borderStyle);
            if (psAnn.rotation) {
              psDict.OPS_Rotation = psAnn.rotation;
              // /Rect is hierboven de omhullende; de raster-appearance ook.
              // Zonder de echte maat groeit het symbool bij elke rondgang.
              psDict.OPS_Maat = [Math.abs(psAnn.width), Math.abs(psAnn.height)];
            }
            if ([psAnn.startX, psAnn.startY, psAnn.endX, psAnn.endY].every(Number.isFinite)) {
              psDict.OPS_TwoPoint = context.obj([
                convertX(psAnn.startX), convertY(psAnn.startY),
                convertX(psAnn.endX), convertY(psAnn.endY),
              ]);
              // The point coordinates use the page-rotation remap above; the
              // local band thickness itself must not swap with the line length.
              psDict.OPS_TwoPointBand = annRaw.height;
            }
            annotDict = context.obj(psDict);
            // Embed a raster appearance stream (/AP) of the symbol so OTHER PDF
            // viewers — which can't read the OPS_* private keys — render the
            // actual symbol geometry instead of just the empty /Square box. The
            // raster reuses the exact on-screen draw path, so it looks the same.
            try {
              const { renderParametricSymbolToPng } = await import('../annotations/rendering.js');
              // Late templatedata (vloergeometrie, #454) eerst laden: anders
              // kreeg de appearance alleen de omtrek.
              await laadTemplateDataVoor([psAnn]);
              const png = renderParametricSymbolToPng(psAnn, 4);
              if (png && png.dataUrl) {
                const base64 = png.dataUrl.split(',')[1];
                const bytes = bytesUitBase64(base64);
                const embeddedImage = await embedPngSnel(pdfDocLib, bytes);
                const rectW = Math.abs(psx2 - psx1);
                const rectH = Math.abs(psy2 - psy1);
                const alpha = opacity != null ? opacity : 1;
                const resources = { XObject: context.obj({ Img: embeddedImage.ref }) };
                let apContent;
                if (alpha < 1) {
                  const gsRef = context.register(context.obj({ Type: 'ExtGState', ca: alpha, CA: alpha }));
                  resources.ExtGState = context.obj({ GS0: gsRef });
                  apContent = `q\n/GS0 gs\n${rectW} 0 0 ${rectH} 0 0 cm\n/Img Do\nQ\n`;
                } else {
                  apContent = `q\n${rectW} 0 0 ${rectH} 0 0 cm\n/Img Do\nQ\n`;
                }
                const apStream = context.stream(apContent, {
                  Type: 'XObject', Subtype: 'Form', BBox: [0, 0, rectW, rectH],
                  Resources: context.obj(resources),
                });
                annotDict.set(PDFName.of('AP'), context.obj({ N: context.register(apStream) }));
              }
            } catch (apErr) {
              console.warn('[saver] parametricSymbol /AP embed failed:', apErr);
            }
            break;
          }

          default: {
            // Existing page-baking handlers keep their original contract.
            // Render-only handlers use a visible /Square with editable metadata.
            const pluginHandler = getAnnotationType(ann.type);
            const pluginRect = () => {
              const rawBounds = pluginHandler?.getBounds?.(annRaw) || annRaw;
              const bounds = pageRot
                ? _remapRect(rawBounds, _rotVisualMapper(pageRot, cropBox.width, cropBox.height))
                : rawBounds;
              return [convertX(bounds.x), convertY(bounds.y + bounds.height),
                convertX(bounds.x + bounds.width), convertY(bounds.y)];
            };
            // Bewaard als /Square met de gegevens van de extensie, met een
            // afbeelding als de extensie kan tekenen (render), anders zonder.
            const alsPluginVlak = async () => {
              let png = null;
              if (pluginHandler?.render) {
                try { png = renderPluginAnnotationPng(annRaw, pluginHandler, pageRot); } catch (_) { png = null; }
              }
              return createPluginPdfAnnotation(pdfDocLib, annRaw, pluginRect(), png);
            };
            if (pluginHandler && typeof pluginHandler.serializeToPdf === 'function') {
              try {
                const eigen = await pluginHandler.serializeToPdf({
                  pdfDoc: pdfDocLib,
                  page,
                  annotation: ann,
                  convertX,
                  convertY,
                });
                // The extension may build the annotation itself (for example a
                // /Square with OPS_PluginData and a vector /AP) and return its
                // dictionary (#1596): it goes on the page like any other. Its
                // appearance stays as the extension drew it.
                if (eigen instanceof PDFDict) {
                  const rect = context.lookup(eigen.get(PDFName.of('Rect')));
                  if (!(rect instanceof PDFArray) || rect.size() !== 4) throw new Error('the returned annotation has no /Rect');
                  annotDict = eigen;
                  eigenPluginDict = true;
                }
              } catch (err) {
                // Een fout in een extensie mag geen markering van de gebruiker
                // kosten (#621): bewaar haar gegevens zoals bij een extensie
                // zonder serializeToPdf.
                console.warn(`[saver] plugin serializeToPdf failed for type "${ann.type}", kept as plugin data:`, err);
                try { annotDict = await alsPluginVlak(); } catch (e2) {
                  console.warn(`[saver] plugin annotation "${ann.type}" could not be kept:`, e2);
                }
              }
            } else if (pluginHandler?.render) {
              annotDict = await alsPluginVlak();
            }
            break;
          }
        }

        // Generate appearance stream for better compatibility with other PDF viewers
        // Skip if AP was already set (e.g. image/signature with embedded image)
        if (annotDict && !eigenPluginDict && !annotDict.get(PDFName.of('AP'))) {
          // Arcering (#621): de hoek geldt op het scherm, de appearance staat
          // in de ongedraaide pagina.
          const apAnn = pageRot && ann.hatchPattern && ann.hatchPattern !== 'none'
            ? { ...ann, hatchAngle: (ann.hatchAngle || 0) - pageRot } : ann;
          const apStream = generateAppearanceStream(context, apAnn, convertY);
          if (apStream) {
            const apStreamRef = context.register(apStream);
            const apDict = context.obj({ N: apStreamRef });
            annotDict.set(PDFName.of('AP'), apDict);
          }
        }
        // Doorzichtigheid ook in de appearance (#512): PDFium en MuPDF negeren
        // /CA zodra er een /AP is.
        // Not for a dictionary an extension returned: several of its markups may
        // share one appearance stream, which this would rewrite in place.
        if (annotDict && !eigenPluginDict && typeof annotDict.get === 'function') {
          // Een pijl als geheel, zoals het scherm (overlap van schacht en kop).
          // Met de mengmodus (#614) in dezelfde graphics-state.
          // Een vorm met aparte dekking voor lijn en vulling (#685) krijgt /ca
          // op de vul-dekking in dezelfde graphics-state.
          zetDoorzichtigheidInAp(context, annotDict, opacity, {
            alsGroep: ann.type === 'arrow',
            // De Highlight-appearance stelt de mengmodus al bij het vullen in.
            blendMode: ann.type === 'textHighlight' || ann.type === 'highlight' ? null : ann.blendMode,
            vulOpacity: eigenVulDekking(ann),
          });
        }

        // Add annotation to page
        let parentAnnotRef = null;
        if (behoudenRef) {
          // Het origineel gaat terug de pagina op; antwoorden en koppelingen
          // hieronder wijzen ernaar zoals naar een nieuwe annotatie.
          parentAnnotRef = behoudenRef;
          annotsArray.push(behoudenRef);
          verwijderdeRefs.splice(verwijderdeRefs.indexOf(behoudenRef), 1);
          if (annRaw.nm != null) gebruikteNm.add(String(annRaw.nm));
          refById.set(annRaw.id, behoudenRef);
          dictById.set(annRaw.id, context.lookup(behoudenRef));
        }
        if (annotDict) {
          // Vul-alfa bewaren (zie fillOpacity hierboven) — één plek voor elke
          // annotatiesoort, vlak voordat de dict de pagina in gaat.
          if (fillOpacity !== undefined && fillOpacity !== null && fillOpacity !== opacity
              && typeof annotDict.set === 'function') {
            annotDict.set(PDFName.of('OPS_FillOpacity'), context.obj(fillOpacity));
          }
          // Aparte vul-dekking van een vorm (#685) ook als /ca (PDF 2.0): de
          // dekking van de vulling als een lezer de appearance zelf opbouwt.
          const eigenVul = eigenVulDekking(ann);
          if (eigenVul !== null && typeof annotDict.set === 'function') {
            annotDict.set(PDFName.of('ca'), context.obj(eigenVul));
          }
          // Vorm zonder rand (#431): geen randkleur, /BS /W 0 en /OPS_NoStroke —
          // ook één plek voor alle soorten. De appearance is hierboven al
          // zonder omtrek gebouwd.
          const randSleutel = randSleutelZonderRand(ann);
          if (randSleutel && typeof annotDict.set === 'function') {
            markeerZonderRand(context, annotDict, ann, randSleutel);
          }
          // Annotatielaag (#468): /OC naar de OCG van de laag — ook één plek
          // voor alle soorten. Zonder lagen is laagOcgs null en komt er niets bij.
          const ocRef = ocVoorAnnotatie(laagOcgs, ann);
          if (ocRef && typeof annotDict.set === 'function') annotDict.set(PDFName.of('OC'), ocRef);
          // Herschreven uit het bestand (#629): de soort en /IT blijven die van
          // het bestand. Vóór de ruwe sleutels: die gaan alleen terug op
          // dezelfde soort.
          if (bronPlan?.staat === 'anders' && typeof annotDict.set === 'function') {
            houdSoort(context, bronPlan.dict, annotDict, annRaw, bronPlan);
          }
          // Naam, onderwerp, alternatieve tekst en IFC-categorie (#619) — ook
          // één plek voor alle soorten. Zie saver/annotatie-algemeen.js.
          schrijfAlgemeneSleutels(annotDict, ann, gebruikteNm);
          // Sleutels uit het bestand die het model niet kent (#621): ruw terug.
          schrijfRuweSleutels(context, annotDict, annRaw.pdfRaw, annRaw);
          // Een rechthoek of ellips in paginacoördinaten, en de hoek van een
          // gedraaide, voor andere programma's (#1439).
          if (!eigenPluginDict && ['box', 'mask', 'circle'].includes(ann.type)) zetVormOpPagina(context, annotDict);
          if (!eigenPluginDict) zetDraaiSleutel(context, annotDict, ann.rotation);
          // Alles vlakken (#615): welke model-annotatie dit is; vlakken haalt
          // de sleutel weer weg (flatten-bytes.js).
          const vlakPlan = vlakPlannen.get(annRaw.id);
          if (vlakPlan && vlakPlan.staat !== 'anders' && !vlakPlan.apErbij) {
            const verschuiving = vlakPlan.vorm ? pdfVerschuiving(annRaw) : null;
            if (!vlakPlan.vorm || verschuiving || houdVak(kaalModel(annRaw), vlakPlan.dict, annotDict, calloutLijnOps, opacity)) annotDict = samenvoegen(context, vlakPlan.dict, annotDict, { vorm: vlakPlan.vorm, verschuiving });
          }
          if (alleenAnnotaties && typeof annotDict.set === 'function') {
            annotDict.set(PDFName.of(MODEL_ID_SLEUTEL), PDFString.of(String(annRaw.id ?? '')));
          }
          if (bronPlan && annotDict instanceof PDFDict) {
            if (bronPlan.staat === 'deels') {
              // Alleen de vorm of iets wat niet tekent veranderde: het
              // woordenboek uit het bestand met alleen dat nieuw. Een zuivere
              // verplaatsing schuift de getallen op en houdt de appearance.
              const pdfSchuif = bronPlan.vorm ? pdfVerschuiving(annRaw) : null;
              if (bronPlan.vorm && !pdfSchuif && !houdVak(kaalModel(annRaw), bronPlan.dict, annotDict, calloutLijnOps, opacity)) nieuwGetekend.push(annRaw);
              annotDict = samenvoegen(context, bronPlan.dict, annotDict, {
                vorm: bronPlan.vorm, verschuiving: pdfSchuif, metaSleutels: bronPlan.metaSleutels,
                apErbij: bronPlan.apErbij, gewijzigd: bronPlan.gewijzigd.length > 0,
              });
              // A text box of an earlier version: see the unchanged case above.
              werkOudTekstvakBij(context, annotDict, pageRot);
              // A rotated shape of an earlier version: likewise.
              if (!incrementeelPlan) {
                werkOudeGedraaideVormBij(context, annotDict);
                zetGedraaideVormOpPagina(context, annotDict);
                vulDraaiSleutelAan(context, annotDict);
              }
              vasteDicts.add(annotDict);
            } else {
              // A note whose icon did not change keeps it, wherever it is now.
              const anker = annRaw.type === 'comment' && opgeslagenStand(annRaw) ? annRaw.pdfBron?.anker : null;
              if (!anker || !houdNotitieIcoon(context, bronPlan.dict, annotDict, puntNaarPdf(anker.x, anker.y), puntNaarPdf(annRaw.x, annRaw.y))) nieuwGetekend.push(annRaw);
              // Herschreven: wat nooit verandert (aanmaakdatum, popup) blijft.
              bewaarBronSleutels(context, bronPlan.dict, annotDict, bronPlan.ref, bronPlan);
            }
            // Op het eigen objectnummer: wat ernaar wijst, blijft kloppen.
            context.assign(bronPlan.ref, annotDict);
            parentAnnotRef = bronPlan.ref;
          } else {
            nieuwGetekend.push(annRaw);
            parentAnnotRef = context.register(annotDict);
          }
          annotsArray.push(parentAnnotRef);
          // Op id, voor de vervangingen (#508) en de overige /IRT-koppelingen
          // (#619) na deze lus.
          refById.set(annRaw.id, parentAnnotRef);
          if (!vasteDicts.has(annotDict)) dictById.set(annRaw.id, annotDict);
          else ouderDicts.set(annRaw.id, annotDict);
        }
        const meeGeschreven = { status: [], antwoorden: [], leiders: [] };

        // Reviewstatus (#308), gemarkeerd en antwoorden (#619): elk een aparte
        // /Text met /IRT naar deze annotatie (PDF-spec), zodat ze ook in andere
        // programma's bij de annotatie horen en bij heropenen terugkomen.
        if (parentAnnotRef) {
          const ouderDict = annotDict || (behoudenRef ? context.lookup(behoudenRef) : null);
          // Wat uit het bestand kwam en niet veranderde, blijft zoals het was:
          // een statusgeschiedenis van een ander programma, eigen antwoorden.
          const houdStatus = bronPlan?.status || null;
          const houdAntwoorden = bronPlan?.antwoorden || null;
          for (const r of [...(houdStatus || []), ...(houdAntwoorden || [])]) annotsArray.push(r);
          if (houdStatus) meeGeschreven.status.push(...houdStatus.map((r) => context.lookup(r)));
          if (houdAntwoorden) meeGeschreven.antwoorden.push(...houdAntwoorden.map((r) => context.lookup(r)));
          for (const antwoord of antwoordAnnotaties(context, ann, parentAnnotRef, ouderDict, gebruikteNm, {
            zonderStatus: !!houdStatus, zonderAntwoorden: !!houdAntwoorden,
            eigenStatussen: statusLijst(state.preferences),
          })) {
            annotsArray.push(context.register(antwoord));
            const eigen = antwoord.get(PDFName.of('OPS_Subtype'))?.decodeText?.() === 'reply';
            meeGeschreven[eigen ? 'antwoorden' : 'status'].push(antwoord);
          }
        }

        // Textbox leaders: emit one PolyLine annotation per leader, linked
        // back to the textbox via /IRT for round-trip support.
        if (parentAnnotRef && (ann.type === 'textbox' || ann.type === 'callout') &&
            Array.isArray(ann.leaders) && ann.leaders.length > 0) {
          const _lwLdr = (ann.lineWidth !== undefined ? ann.lineWidth : 1) || 1; // zoals het scherm (drawTextboxLeader)
          const _strokeArr = ann.strokeColor && hasStroke(ann.strokeColor)
            ? hexToColorArray(ann.strokeColor)
            : (ann.color ? hexToColorArray(ann.color) : [0, 0, 0]);
          for (const leader of ann.leaders) {
            const aBest = leaderAnchor(ann, leader);
            const aPdf = [convertX(aBest.x), convertY(aBest.y)];
            const kPdf = [convertX(leader.kneeX), convertY(leader.kneeY)];
            const tPdf = [convertX(leader.tipX), convertY(leader.tipY)];
            const verts = [aPdf[0], aPdf[1], kPdf[0], kPdf[1], tPdf[0], tPdf[1]];
            // The line endings of the box (#1349), as the screen draws them
            // (leiderKoppen). A box without endings of its own keeps the
            // appearance of before: a filled closed head of 7, or the round
            // end of a file of before.
            const ldrKoppen = leiderKoppen(ann, leader);
            const ldrStandaard = !ldrKoppen.oudRondje && ldrKoppen.startHead === 'none' && ldrKoppen.endHead === 'closed'
              && ldrKoppen.headSize === 7 && !ldrKoppen.hol;
            const ldrApKoppen = ldrKoppen.oudRondje || ldrStandaard ? null : ldrKoppen;
            const eindStijl = ldrKoppen.oudRondje ? 'circle' : 'arrow';
            // Met de kop erin: de appearance wordt op de Rect geknipt.
            const ldrRect = leiderOmhullende([aPdf, kPdf, tPdf], _lwLdr, eindStijl, ldrApKoppen);
            const ldrLe = leiderKoppenNaarBestand(ann, leader);
            const ldrDict = context.obj({
              Type: 'Annot',
              Subtype: 'PolyLine',
              Rect: ldrRect,
              Vertices: verts,
              C: _strokeArr,
              CA: ann.opacity !== undefined ? ann.opacity : 1,
              T: pdfTextString(ann.author || 'User'),
              M: pdfDatum(ann.modifiedAt),
              F: computeAnnotFlags(ann),
              OPS_Subtype: PDFString.of('textboxLeader'),
              OPS_LeaderId: pdfTextString(leader.id || ''),
              ...(leader.anchorNode && { OPS_LeaderAnchor: pdfTextString(leader.anchorNode) }),
            });
            ldrDict.set(PDFName.of('LE'), context.obj(ldrLe.le.map((naam) => PDFName.of(naam))));
            // The endings of the box's own, for the loader: /LE cannot name
            // every head, and the head size has no standard key.
            if (ldrLe.sleutel) {
              ldrDict.set(PDFName.of('OPS_LineHeads'), pdfTextString(ldrLe.sleutel));
              ldrDict.set(PDFName.of('OPS_HeadSize'), context.obj(ldrLe.kopgrootte));
            }
            ldrDict.set(PDFName.of('IRT'), parentAnnotRef);
            ldrDict.set(PDFName.of('BS'), buildBorderStyle(context, _lwLdr, ann.borderStyle));
            // Andere lezers tekenen een /PolyLine niet zelf (#512).
            attachVectorAP(context, ldrDict, buildLeiderAP({
              points: [aBest, { x: leader.kneeX, y: leader.kneeY }, { x: leader.tipX, y: leader.tipY }],
              X: convertX, Y: convertY,
              strokeColorHex: ann.strokeColor && hasStroke(ann.strokeColor) ? ann.strokeColor : (ann.color || '#000000'),
              lineWidth: _lwLdr, eindStijl, koppen: ldrApKoppen,
            }), ldrRect);
            zetDoorzichtigheidInAp(context, ldrDict, ann.opacity !== undefined ? ann.opacity : 1, { alsGroep: true, blendMode: ann.blendMode });
            // Een aanhaallijn hoort bij de laag van haar tekstvak (#468).
            const ocRef = ocVoorAnnotatie(laagOcgs, ann);
            if (ocRef) ldrDict.set(PDFName.of('OC'), ocRef);
            const ldrRef = context.register(ldrDict);
            annotsArray.push(ldrRef);
            meeGeschreven.leiders.push(ldrDict);
          }
        }
        if (parentAnnotRef && !momentopname) {
          geschreven.push({
            ann: annRaw, dict: context.lookup(parentAnnotRef), velden: bronPlan?.velden || veldVingerafdrukken(annRaw),
            anker: ankerVan(annRaw), mee: meeGeschreven,
          });
        }
      }

      // Vervangingen koppelen (#508): /IRT + /RT /Group naar het invoegteken.
      // Popups van herschreven correcties vallen weg; die van andere
      // annotaties blijven zoals voorheen.
      applyGroupLinks(context, plan, refById, dictById, annotsArray, { ouders: ouderDicts, vast: vasteDicts });
      // Overige koppelingen naar een andere annotatie (#619): /IRT en /RT.
      schrijfKoppelingen(pageAnnotations, refById, dictById);
      // Ook de popup van een herschreven bijlage-annotatie (#376) valt weg: via
      // haar /Parent hield die de oude annotatie, en daarmee een kopie van het
      // ingesloten bestand, bij elke save in het bestand. Wat ongewijzigd of
      // alleen verschoven bleef staan (#629), houdt zijn popup.
      const popupOuders = new Set(correctieSleutels);
      for (const ref of verwijderdeRefs) {
        if (blijftStaan.has(ref.tag)) continue;
        if (context.lookup(ref)?.get?.(PDFName.of('Subtype'))?.toString() === '/FileAttachment') popupOuders.add(ref.toString());
      }
      annotsArray = dropOrphanPopups(context, annotsArray, popupOuders);

      // Set the updated annotations array
      page.node.set(PDFName.of('Annots'), context.obj(annotsArray));
    }

    // Alleen de annotaties (Alles vlakken, #615): tekstbewerkingen, OCR-laag,
    // watermerken, bladwijzers, stijlen, paginalabels en bijlagen blijven in
    // het model en gaan pas bij het echte opslaan het bestand in.
    let watermerkUitkomst = null;
    let ocrUitkomst = null;
    if (!alleenAnnotaties) {
      // Burn text edits into the PDF (cover-and-replace)
      await annulering.punt();
      await saveTextEditsToPages(pdfDocLib, pages, activeDoc, { annulering });

      // Write out any OCR results as an invisible searchable text layer.
      // Zonder lettertype (bestand ontbreekt) geen tekstlaag, maar wel een
      // geslaagde opslag; de herkende tekst blijft in het document staan.
      // Ongeldige en niet te coderen ongecontroleerde woorden worden
      // overgeslagen. Een nagekeken woord dat niet in de laag kan, of
      // nagekeken woorden zonder lettertype, weigeren de opslag (#657); een
      // herstelmomentopname laat zo'n woord weg in plaats van te mislukken.
      await annulering.punt();
      ocrUitkomst = await writeOcrLayers(pdfDocLib, pages, activeDoc, { strictReviews: !momentopname, annulering });

      // Burn watermarks into the PDF. Kop-/voetteksten vervangen die van een
      // eerdere save (#375); de uitkomst zegt welke er nu in het bestand staan.
      await annulering.punt();
      watermerkUitkomst = await saveWatermarksToPages(pdfDocLib, pages, activeDoc, { annulering });

      // Save bookmarks to PDF outline. Incrementeel (#679): een outline die
      // inhoudelijk gelijk bleef, houdt haar oude objecten.
      const oudeOutline = incrementeelPlan && !incrementeelPlan.weigering
        ? pdfDocLib.catalog.get(PDFName.of('Outlines')) : null;
      saveBookmarksToOutline(pdfDocLib, activeDoc);
      if (oudeOutline) herstelOngewijzigdeOutline(pdfDocLib, oudeOutline);

      // Save named line-style presets into the catalog (travel with the PDF)
      saveStylePresetsToCatalog(pdfDocLib, activeDoc.stylePresets || null);
      // The item list (issues 1401/1589): only when the model holds one, so a
      // document without items saves as before.
      if (activeDoc.postenlijst) {
        const { writeItemList } = await import('./saver/posten-catalog.js');
        writeItemList(pdfDocLib, activeDoc.postenlijst);
      }
      if (activeDoc.pdfContentView !== undefined) {
        const { writeContentView } = await import('./saver/content-view.js');
        writeContentView(pdfDocLib, activeDoc.pdfContentView);
      }

      // Goedkeuringsaanvragen (#651) gaan mee in het bestand. Een echte save
      // van een inhoudelijk gewijzigd document vervangt de lopende aanvragen.
      {
        const { approvalBeforeSave } = await import('../approval-routing/save-hook.js');
        await approvalBeforeSave(pdfDocLib, activeDoc, { snapshot: momentopname || alleenAnnotaties });
      }

      // Paginalabels (bladnamen, #580) als /PageLabels; alleen na een bewerking,
      // zodat een andere nummering in het bestand ongemoeid blijft.
      slaPaginaLabelsOp(pdfDocLib, activeDoc);

      // Documentgegevens uit het eigenschappen-paneel (#1017): titel, auteur,
      // onderwerp, trefwoorden en maker in /Info en, als het er is, het XMP.
      schrijfDocumentgegevens(pdfDocLib, activeDoc.documentgegevens);

      // Bijlagen die in het paneel zijn toegevoegd of verwijderd (bijlagen.js).
      pasBijlagenToe(pdfDocLib, activeDoc.bijlagenWijzigingen);

      // Tags panel (#384): alt text and reading order of structure elements.
      if (hasEdits(activeDoc?.structEdits)) {
        opgeslagenStructEdits = activeDoc.structEdits;
        const r = applyEditsToPdf(pdfDocLib, opgeslagenStructEdits);
        if (r.skipped) console.warn(`[saver] ${r.skipped} structure edit(s) no longer match the document and were skipped`);
      }

      // Redactions applied since the last save (#762): their areas are
      // recorded on the pages. Remove whatever this save just wrote into the
      // pages (text edits, OCR text, watermarks) from those areas too; the
      // record itself is not written to the file. A recovery snapshot keeps
      // it, so a recovered document still re-applies the areas.
      {
        const { applyPendingRedactions } = await import('./redaction/apply.js');
        await applyPendingRedactions(pdfDocLib, { keepRecord: momentopname && !deelKopie });
      }
      // Schalen van de app als /VP + /Measure, en de schaalcontroles per
      // blad (#629). Van een pagina waarvan de annotaties nog niet geladen
      // zijn komt alleen de paginaschaal erin (#1065), de rest blijft ongemoeid.
      schrijfSchalenInPdf(pages, activeDoc, (n) => (activeDoc._annotationPagesReady
        ? activeDoc._annotationPagesReady.has(n)
        : (activeDoc._loadedAnnotationPages ? activeDoc._loadedAnnotationPages.has(n) : true)));
    }
    await annulering.punt();

    // Vectorknipsels: opruimen wat de vorige stempels en het inbedden achter-
    // lieten, anders groeit het bestand per save met de hele bronpagina. Eerst
    // flushen, zodat de ingebedde pagina's echt in het document staan. Alleen
    // als er knipsels in het spel zijn — andere saves blijven ongemoeid.
    const heeftKnipsels = oudeKnipselStempels.length > 0
      || (activeDoc?.annotations || []).some(a => a.type === 'vectorSnippet')
      || !!pdfDocLib.catalog.get(PDFName.of(KNIPSEL_CATALOGUS));
    if (heeftKnipsels) {
      try {
        await annulering.wacht(pdfDocLib.flush());
        const r = ruimKnipselRestenOp(pdfDocLib, oudeKnipselStempels, { nieuwVanaf: eersteNieuwObject });
        if (r.verwijderd) console.log(`[saver] knipsel-resten opgeruimd: ${r.verwijderd} objecten, bronnen weg: ${r.bronnenWeg.length}`);
      } catch (err) {
        if (isOpslagGeannuleerd(err)) throw err;
        console.warn('[saver] knipsel-resten opruimen overgeslagen:', err?.message || err);
      }
    }

    // Elke pagina die pdf-lib aanraakte (annotaties, stempels, kop-/voetteksten)
    // draagt een gedeeld /Resources-woordenboek nu als eigen kopie; zonder dit
    // schrijft een tekeningenset het één keer per pagina weg.
    deelResourcesWeer(pdfDocLib);

    // Alles vlakken (#615): het document zoals het opgeslagen zou worden,
    // zonder het weg te schrijven.
    if (alleenAnnotaties) return { pdfDocLib, eersteNieuwObject };

    // De vervangen annotaties, hun appearances en wat er verder onbereikbaar
    // is niet meeschrijven, en wat deze save aanmaakte op de vrijgekomen
    // nummers: anders groeit het bestand bij elke save (saver/objecten-
    // opruimen.js). Eerst alles laten aanmaken wat pdf-lib anders pas bij
    // save() aanmaakt.
    await annulering.punt();
    pdfDocLib.formCache.getValue()?.updateFieldAppearances();
    await annulering.wacht(pdfDocLib.flush());

    // Incrementeel (#679): alleen de gewijzigde en nieuwe objecten achter de
    // bronbytes. Elke weigering (versleuteld, xref klopt niet, inhoud of
    // structuur gewijzigd, redactie, DocMDP, ...) valt terug op het gewone
    // herschrijven hieronder; dat is altijd het veilige pad.
    let incrementeleBytes = null;
    if (incrementeelPlan) {
      const uitkomst = bouwIncrementeleUpdate(incrementeelPlan, pdfDocLib);
      if (uitkomst.bytes) {
        incrementeleBytes = uitkomst.bytes;
        activeDoc.laatsteOpslagWijze = { wijze: 'incrementeel', objecten: uitkomst.objecten };
        console.info(`[saver] incrementeel opgeslagen: ${uitkomst.objecten} objecten (${uitkomst.nieuw} nieuw, ${uitkomst.gewijzigd} gewijzigd)`);
      } else {
        activeDoc.laatsteOpslagWijze = { wijze: 'volledig', reden: uitkomst.weigering?.reden, detail: uitkomst.weigering?.detail };
        console.info(`[saver] volledig herschreven: ${uitkomst.weigering?.message}`);
      }
    } else if (activeDoc) {
      activeDoc.laatsteOpslagWijze = { wijze: 'volledig', reden: 'uitgeschakeld' };
    }

    // Per partij objecten een veilig punt (#766).
    if (!incrementeleBytes) await ruimOngebruikteObjectenOpMetPauzes(pdfDocLib, { nieuwVanaf: eersteNieuwObject, annulering });
    // Na het hernummeren: waar elk model nu in het bestand staat. Een
    // incrementele update hernummert niets; de refs blijven dan gelijk.
    const nieuweBronnen = momentopname ? [] : bronNaOpslaan(context, geschreven);

    // Herstelmomentopname: alleen de bytes; niets wegschrijven of bijwerken.
    if (momentopname) {
      return new Uint8Array(await pdfDocLib.save({ objectsPerTick: MOMENTOPNAME_OBJECTEN_PER_TIK }));
    }

    // Save the PDF. pdf-lib serialiseert in partijen en laat zich niet
    // onderbreken: bij annuleren stopt de save meteen en wordt de uitkomst
    // van pdf-lib genegeerd. Incrementeel (#679) zijn de bytes al klaar.
    const pdfBytes = incrementeleBytes || await annulering.wacht(pdfDocLib.save({ updateFieldAppearances: false }));
    const outputPath = saveAsPath || activeDoc?.saveTargetPath || currentPath;
    let savedBytes = new Uint8Array(pdfBytes);
    // Een bewerkt PDF/A-document (#379): bij "Bewerken inschakelen" koos de
    // gebruiker of het PDF/A blijft. Zo ja, dan wordt het hier opnieuw
    // geconverteerd; lukt dat niet, dan wordt het een gewone PDF en zegt een
    // melding waarom (nooit stilzwijgend).
    const pdfaUitkomst = await herconverteerPdfA(activeDoc, savedBytes);
    savedBytes = pdfaUitkomst.bytes;
    // Structural edits replace the PDF and often move its working path. A
    // serialization started before that replacement must not write old bytes.
    if (!stillCurrent()) throw changedDuringSave();

    // Laatste veilig punt vóór het schrijven.
    annulering.controleer();
    // Beveiligd (#378): Rust versleutelt met de sessie van het document
    // (dezelfde wachtwoorden en rechten, of de nieuw ingestelde). Zonder
    // sessie gewoon schrijven.
    const beveiligingsSessie = sessieVoorOpslaan(activeDoc);

    // Temporarily release lock so we can write, then re-lock
    await unlockFile(outputPath);
    try {
      if (!stillCurrent()) throw changedDuringSave();
      if (beveiligingsSessie) {
        // De versleutelde schrijver kan niet annuleren: de annulering vóór
        // het schrijven vastleggen (gooit als er al geannuleerd is).
        annulering.vastleggen();
        await writeProtectedPdfAtomic(outputPath, savedBytes, beveiligingsSessie);
      } else {
        // Het schrijven zelf is nog te annuleren tot het tijdelijke bestand over
        // het doel gaat (core/platform.js, src-tauri/src/atomic_file.rs); bij
        // annuleren verdwijnt het tijdelijke bestand en blijft het doel zoals
        // het was.
        await writeBinaryFileAtomic(outputPath, savedBytes, { annulering });
      }
    } catch (writeErr) {
      // Re-lock before reporting error
      await lockFile(outputPath);
      // Al gemeld (een weigering van de site bij Opslaan als, #726): ongewijzigd door.
      if (isOpslagGeannuleerd(writeErr) || writeErr?.gemeld) throw writeErr;
      const msg = writeErr?.message || String(writeErr);
      // Toegang geweigerd (#1005): geen schrijfrechten, of Windows weigert het
      // vervangen omdat een andere app of de synchronisatie-app het bestand
      // open heeft. Beide uitwegen noemen, met het pad.
      if (/access is denied|permission denied|os error 5\b/i.test(msg)) {
        throw new Error(i18next.t('fileWriteDenied', { path: outputPath }));
      }
      if (msg.includes('denied') || msg.includes('locked') || msg.includes('sharing') || msg.includes('used by another')) {
        throw new Error(i18next.t('fileLocked', { defaultValue: 'The file is being used by another application. Please close it and try again.' }));
      }
      throw writeErr;
    }
    // Het doel is vervangen: vanaf hier niet meer te annuleren. Een annulering
    // die tijdens het schrijven binnenkwam, was te laat; de save gaat gewoon
    // door en meldt dat (geen terugdraaien).
    annulering.vastleggen({ naSchrijven: true });
    await lockFile(outputPath);

    // Invalidate the Rust-side PDF bytes cache so next render reads the updated file
    if (isTauri()) {
      try { await invoke('invalidate_pdf_cache', { path: outputPath }); } catch {}
    }

    // Update cache so subsequent saves use the latest PDF as base. The bytes
    // it replaces stay available to Compare as "before the last save".
    rememberPreviousPdfBytes(outputPath);
    const opgeslagenBytes = savedBytes.slice();
    setCachedPdfBytes(outputPath, opgeslagenBytes);
    // A close/reload during the atomic write cannot be undone here. Keep the
    // new live document dirty, and never publish the old save as its state.
    if (!stillCurrent()) throw changedDuringSave();
    onthoudOpgeslagenVersie(activeDoc, opgeslagenBytes);

    if (activeDoc.pdfaCompliance) {
      activeDoc.pdfaCompliance = pdfaUitkomst.behouden;
      if (!pdfaUitkomst.behouden && getActiveDocument() === activeDoc) hidePdfABar();
    }
    if (pdfaUitkomst.melding) showMessage(pdfaUitkomst.melding);

    // Mark document as saved
    markDocumentSaved(activeDoc);
    // De modellen beschrijven nu het opgeslagen bestand (saver/bron-behoud.js):
    // een volgende save laat ongewijzigde annotaties weer staan.
    // Alleen de saver leest pdfBron: rechtstreeks op het kale object, zonder
    // per model een update van de state-store (bij 50.000 annotaties scheelt
    // dat seconden, #581).
    for (const [model, bron] of nieuweBronnen) kaalModel(model).pdfBron = bron;
    nieuwGetekend.forEach(vergeetUiterlijk);
    // Lagen (#377): de bewaarde stand is nu de beginstand van het bestand, en
    // een weergavekopie volgt de nieuwe bytes.
    lagenNaOpslaan(activeDoc, { standBewaard: !!laagStandaard })
      .catch((e) => console.warn('[lagen] na opslaan:', e));

    // The structure edits are in the file now; the tags panel reads the tree
    // again from the saved bytes (the keys of the edits belong to the old ones).
    // Only the edits this save wrote are cleared: an alt text or order changed
    // during a long save stays, rebased on the saved structure, and keeps the
    // document modified, so it is not lost.
    if (activeDoc?.structEdits) {
      activeDoc.structEdits = editsAfterSave(activeDoc.structEdits, opgeslagenStructEdits);
      if (activeDoc.structEdits) markDocumentModified(activeDoc);
      notifyStructEditsSaved(activeDoc);
    }
    // De beveiliging staat nu zo in het bestand (of is eraf).
    naOpslaanBeveiliging(activeDoc);
    // Versleuteld geschreven naar het bestand waar de weergave uit tekent (of
    // als kopie): PDFium en de workers openen op pad en zonder wachtwoord. Net
    // als na een tekstbewerking verder uit een verse, ontsleutelde werkkopie
    // met de opgeslagen inhoud; het bestand op schijf blijft beveiligd.
    const naarWerkkopie = !!beveiligingsSessie && (!!saveAsPath || outputPath === currentPath);

    // Vastgezette knipsels staan nu in de pagina-inhoud van outputPath. Zie
    // alInBasis(): een volgende save op die basis tekent ze niet nogmaals.
    if (activeDoc) markeerGebakken(activeDoc.annotations, outputPath);

    // Kop-/voetteksten staan nu als pagina-inhoud in outputPath (#375).
    const kopVoetIds = Array.isArray(watermerkUitkomst?.kopVoet) ? watermerkUitkomst.kopVoet : null;
    if (kopVoetIds && activeDoc) {
      const { naOpslaanKopVoet } = await import('../watermark/kopvoet-weergave.js');
      naOpslaanKopVoet(activeDoc, kopVoetIds, outputPath);
    }

    // Ingebakken text-edits zijn nu deel van het bestand: markeer ze als
    // 'baked' zodat een volgende save ze niet NOGMAALS inbakt (dubbele
    // tekstlagen in het bestand, oud/nieuw dat bij zoomen door elkaar
    // glitcht). De painter blijft ze tekenen (identieke pixels bovenop de
    // ingebakken versie) en bij herbewerken vervalt de markering zodat de
    // wijziging weer meegaat in de volgende save.
    let textEditsGebakken = false;
    if (activeDoc && Array.isArray(activeDoc.textEdits)) {
      for (const te of activeDoc.textEdits) {
        te.baked = true;
        // Bake-administratie van de text-edit-saver pas na een GESLAAGDE save
        // promoveren: bakedNewText (wat er nu in het bestand staat) en
        // inplaceBaked (regels + ankers van de in-place-route, zodat een
        // her-bewerking ze bij de volgende save opnieuw kan knippen).
        if (te._pendingBakeInfo) {
          te.bakedNewText = te._pendingBakeInfo.bakedNewText;
          if (te._pendingBakeInfo.inplaceBaked) te.inplaceBaked = te._pendingBakeInfo.inplaceBaked;
          else delete te.inplaceBaked;
          delete te._pendingBakeInfo;
          textEditsGebakken = true;
        }
      }
    }

    // ── Structurele verversing na het inbakken van text-edits ──
    // Na de save staat de bewerkte tekst ÍN het bestand, maar de in-memory
    // PDF.js-doc en alle bitmap-/tegelcaches renderen nog de OUDE content
    // stream; elke zoom/scroll levert dan vers "oud" beeld dat de painter
    // moet afdekken — een blijvende glitchbron. Herlaad daarom het document
    // uit de zojuist geschreven bytes via hetzelfde beproefde pad als
    // pagina-invoegen/-verwijderen/bijsnijden (reloadFromBytes; issue-#247-
    // patroon: verse temp-werkkopie → alle path-keyed caches koud, Ctrl+S
    // blijft via saveTargetPath naar het echte bestand schrijven). De
    // gebakken text-edit-records zijn daarna overbodig — pixels én tekst
    // zitten in het bestand — en de tekstlaag toont de nieuwe tekst als
    // gewone paginatekst, direct opnieuw bewerkbaar.
    // Een OCR-laag hoeft de weergave alleen te verversen als ze sinds de
    // vorige save is veranderd; anders staat ze al in de geladen werkkopie.
    const ocrLaagGewijzigd = !!ocrUitkomst && ocrUitkomst.signature !== activeDoc?.ocrLayerSignature;
    if (ocrUitkomst && activeDoc) activeDoc.ocrLayerPages = ocrUitkomst.layerPages;
    // A saved rotation is already in /Rotate. Keep the working bytes in the
    // loaded coordinate frame so PDF.js, native tiles and rotation undo agree.
    const rotatedSave = hasPageRotations(appliedRotations);
    if ((textEditsGebakken || ocrLaagGewijzigd || naarWerkkopie || rotatedSave) && activeDoc) {
      try {
        let renderBytes = await rotationRenderCopy(savedBytes, appliedRotations);
        // Kop-/voetteksten die deze save in het bestand zette, tekent het scherm
        // zelf: niet ook in de weergave laden. reloadFromBytes haalt ze er
        // alleen uit als het opgeslagen bestand ook de weergave was; vanaf de
        // tweede save draait het document op een werkkopie en klopt dat niet meer.
        if (kopVoetIds?.length) {
          const { zonderKopVoetStromen } = await import('./saver/kopvoet.js');
          renderBytes = await zonderKopVoetStromen(renderBytes);
          activeDoc._kopVoetBron = null;
        }
        if (!stillCurrent()) throw changedDuringSave();
        if (saveAsPath) activeDoc.saveTargetPath = saveAsPath;
        const { reloadFromBytes } = await import('./page-manager.js');
        await reloadFromBytes(
          renderBytes,
          activeDoc.annotations,
          activeDoc.pageRotations,
          activeDoc.currentPage,
          rotatedSave ? { preserveAnnotationReadiness: true } : null,
          activeDoc,
        );
        // De herlaad zet het document op een verse werkkopie met deze bytes
        // als basis: daar staan de vastgezette knipsels dus ook in.
        markeerGebakken(activeDoc.annotations, activeDoc.filePath);
        // Pas NA een geslaagde herlaad zijn de records overbodig. Mislukt de
        // herlaad, dan blijven ze (als 'baked') staan: de painter tekent de
        // nieuwe tekst dan nog steeds over de oude render heen, in plaats
        // van dat de bewerking uit beeld verdwijnt terwijl ze wél in het
        // bestand staat. (#345)
        if (textEditsGebakken) activeDoc.textEdits = [];
        // Het beveiligde bestand is het origineel; de weergave de werkkopie.
        if (naarWerkkopie) activeDoc.originalFilePath = activeDoc.saveTargetPath || outputPath;
        // reloadFromBytes is voor structurele edits en markeert het document
        // als gewijzigd; deze save heeft alles net weggeschreven.
        markDocumentSaved(activeDoc);
      } catch (reloadErr) {
        console.warn(
          '[saver] Verversing na text-edit-save mislukt (weergave kan de oude ' +
          'render tonen tot heropenen):', reloadErr,
        );
      }
    }
    if (ocrUitkomst && activeDoc) {
      activeDoc.ocrLayerSignature = ocrUitkomst.signature;
      // Welke herkende woorden nu in het geladen document staan: zoeken neemt
      // alleen de rest uit het geheugen mee (ocr-laag.js, #880).
      activeDoc.ocrLaagInBestand = ocrUitkomst.pageSignatures;
    }

    // Opgeslagen in het bestand dat ook de weergave is: daar staan de
    // kop-/voetteksten nu in, en het scherm tekent ze zelf. Herladen zonder
    // die streams (kopvoet-weergave.js). De bytes hebben de paginadraaiingen
    // van het document al.
    if (!saveAsPath && activeDoc?._kopVoetBron && activeDoc._kopVoetBron === activeDoc.filePath) {
      try {
        const { haalKopVoetUitWeergave } = await import('../watermark/kopvoet-weergave.js');
        if (await haalKopVoetUitWeergave(activeDoc, { bytes: savedBytes, rotaties: {} })) markDocumentSaved(activeDoc);
      } catch (e) {
        console.warn('[saver] verversen na het opslaan van kop-/voetteksten mislukt:', e);
      }
    }

    if (annulering.teLaat) {
      updateStatusMessage(i18next.t('saveCancelTooLate', { defaultValue: 'The file had already been saved; it was too late to cancel.' }));
    }
    return true;
  } catch (error) {
    if (alleenAnnotaties || momentopname) throw error;
    // Geannuleerd (#766): het bestand is niet aangeraakt en het document blijft
    // gewijzigd; geen bytes-cache, geen opgeslagen-markering. De voorlopige
    // bake-administratie van tekstbewerkingen hoort bij deze save en vervalt.
    if (isOpslagGeannuleerd(error)) {
      for (const te of (Array.isArray(activeDoc?.textEdits) ? activeDoc.textEdits : [])) {
        if (te) delete te._pendingBakeInfo;
      }
      updateStatusMessage(i18next.t('saveCancelled', { defaultValue: 'Save cancelled. The file was not changed.' }));
      return false;
    }
    // Een tekstbewerking met tekens die geen font heeft (#717): het bestand
    // bleef ongewijzigd; noem de tekens.
    if (isOntbrekendeGlyfenFout(error)) {
      console.warn('[saver] opslaan geweigerd:', error.message);
      // Een formulierveld in een ingebed lettertype (#1154) noemt het veld.
      showMessage(error.veld
        ? i18next.t('formFieldMissingGlyphsSave', { field: error.veld, chars: tekensVoorMelding(error.tekens) })
        : i18next.t('textEditMissingGlyphsSave', { chars: tekensVoorMelding(error.tekens) }));
      return false;
    }
    // De gebruiker zag de fout al, met de keuze om te downloaden (#726).
    if (error?.gemeld) return false;
    // De gastsite weigerde met een bekende code (versie_alleen_lezen, #712):
    // een eigen melding, met de tekst van de site als terugval.
    const hostMelding = hostFoutMelding(error, (s, o) => i18next.t(s, o));
    if (hostMelding) {
      console.warn('[saver] de site weigerde het opslaan:', error.message);
      showMessage(hostMelding);
      return false;
    }
    // Beveiligd opslaan (#378) faalde met een vaste code van Rust: de
    // vertaalde melding. Het bestand op schijf bleef ongewijzigd.
    if (isVersleuteld(activeDoc)) {
      const { sleutel, opties } = foutMelding(error);
      if (sleutel !== 'protectPdf.failed') {
        console.warn('[saver] beveiligd opslaan mislukt:', error?.message || error);
        showMessage(i18next.t(`dialogs:${sleutel}`, opties));
        return false;
      }
    }
    console.error('Error saving PDF:', error);
    showMessage(i18next.t('failedToSavePdf', { error: error?.message || String(error) }));
    return false;
  } finally {
    stopVoortgang?.();
    if (eigenVenster) hideLoading();
  }
}




/**
 * Opslaan als een nieuw bestand op de site (#726). savePDF() schrijft via
 * storage.saveAs (core/platform.js); daarna kiest de gebruiker tussen het
 * nieuwe bestand openen en verder met het origineel. Downloadde de gebruiker
 * na een weigering van de site toch, dan blijft het document zoals het was.
 */
async function slaOpAlsOpSite(doc, savePath, opties) {
  const voor = legDocumentVast(doc);
  meldHostNieuwStil(savePath);
  const success = await savePDF(savePath, opties, doc);
  const uitkomst = hostNieuwUitkomst(savePath);
  if (!success || !uitkomst) return false;

  const blijf = () => {
    const { weerGewijzigd } = blijfBijOrigineel(doc, voor);
    if (weerGewijzigd) markDocumentModified(doc);
    clearCachedPdfBytes(savePath);
    updateWindowTitle();
  };
  if (uitkomst.gedownload) {
    blijf();
    return true;
  }

  const { HOST_OPSLAAN_ALS_UI } = await import('./host-opslaan-als-ui.js');
  const keuze = await HOST_OPSLAAN_ALS_UI.naOpslaanAls(uitkomst);
  if (keuze !== 'nieuw' || !state.documents.includes(doc)) {
    blijf();
    return true;
  }

  // De bytes van het nieuwe bestand onder zijn eigen pad, zodat een volgende
  // save daarop voortbouwt.
  const bytes = getCachedPdfBytes(savePath);
  if (bytes) setCachedPdfBytes(uitkomst.pad, bytes);
  clearCachedPdfBytes(savePath);
  const { weergavePad, nieuwPad } = wisselNaarNieuwBestand(doc, uitkomst);
  verhuisLaagstand(doc, weergavePad, nieuwPad);
  if (weergavePad && weergavePad !== nieuwPad) {
    try {
      const { wisselBestandspad } = await import('./pdf-viewport.js');
      wisselBestandspad(weergavePad, nieuwPad);
    } catch (e) { console.warn('[save-as] view not moved to the new site file:', e); }
  }
  markDocumentSaved(doc);
  updateWindowTitle();
  window.__OPDS_SESSION_SAVE__?.();
  void meldHostGeopend(uitkomst.id);
  return true;
}

/**
 * PDF/A behouden bij opslaan (#379). Geeft de te schrijven bytes, de nieuwe
 * pdfaCompliance (null = geen PDF/A meer) en eventueel een melding.
 */
async function herconverteerPdfA(doc, bytes) {
  if (!doc?.pdfaCompliance) return { bytes, behouden: null, melding: null };
  const { moetHerconverteren, herconversieDeel } = await import('./pdfa/herconversie.js');
  if (!moetHerconverteren(doc)) return { bytes, behouden: null, melding: null };
  const { pdfaLabel, bevindingTekst } = await import('./pdfa/meldingen.js');
  const t = (sleutel, opties = {}) => i18next.t(sleutel, { ns: 'dialogs', ...opties });
  const deel = herconversieDeel(doc.pdfaCompliance);
  if (!deel) {
    const c = doc.pdfaCompliance;
    return { bytes, behouden: null, melding: t('pdfa.reconvertNotSupported', { label: c?.part ? pdfaLabel(c.part, c.conformance || 'b') : 'PDF/A' }) };
  }
  const label = pdfaLabel(deel);
  showLoading(t('pdfa.converting', { label }));
  const { herconverteerBijOpslaan } = await import('./pdfa/pdfa-service.js');
  const r = await herconverteerBijOpslaan(bytes, doc);
  if (r.behouden) return { bytes: r.bytes, behouden: r.behouden, melding: null };
  if (r.fout) console.warn('[saver] PDF/A-conversie mislukt:', r.fout);
  const redenen = r.redenen.slice(0, 5).map((b) => bevindingTekst(t, b));
  if (r.fout) redenen.push(String(r.fout?.message || r.fout));
  return { bytes, behouden: null, melding: t('pdfa.reconvertFailed', { label, reasons: redenen.join(' ') || '?' }) };
}

// Save As - prompt for new file path
export async function savePDFAs(doc = getActiveDocument(), explicitPath = null, opties = {}) {
  if (!doc?.pdfDoc) {
    showMessage(i18next.t('noPdfLoaded'));
    return false;
  }
  if (weigerOpslaanBeveiligd(doc)) return false;

  // Standaard het eigen pad. Een naamloos document staat in een tijdelijk
  // bestand: stel dan de tabbladnaam met .pdf voor in een normale map.
  const currentPath = doc?.filePath;
  let map = null;
  if (!explicitPath && doc?.isUntitled && !doc._voorgesteldeMap) {
    // De map van de laatste keer Opslaan als (#1245), anders Documenten.
    if (isTauri()) {
      try {
        const { saveAsStartFolder, readLastSaveFolder } = await import('../core/dialog-folder.js');
        map = saveAsStartFolder({ lastSave: readLastSaveFolder() });
      } catch { map = null; }
    }
    if (!map) {
      try { map = await window.__TAURI__?.path?.documentDir?.(); } catch { map = null; }
    }
  }
  let savePath = explicitPath;
  if (!savePath) {
    const { opslaanAlsStandaardPad } = await import('./handtekeningen/opslaan.js');
    let defaultPath = opslaanAlsStandaardPad(doc, map);
    // An extension may suggest the name (#1407); the folder stays the same.
    if (opties.suggestedName) defaultPath = defaultPath.replace(/[^\\/]*$/, () => opties.suggestedName);
    // Een document van de site als nieuw bestand op de site (#726): standaard
    // "<naam> (copy).pdf", zodat het origineel niet ongemerkt een tweeling krijgt.
    if (hostKanOpslaanAls() && leesHostPad(doc.saveTargetPath || doc.filePath)) {
      defaultPath = kopieNaam(extractFileName(defaultPath), (b) => i18next.t('hostSaveAs.copyName', { name: b }));
    }
    savePath = await saveFileDialog(defaultPath);
  }

  // Een nieuw bestand op de site (#726).
  if (savePath && leesHostNieuwPad(savePath)) return slaOpAlsOpSite(doc, savePath, opties);

  if (savePath) {
    const wasUntitled = !!doc?.isUntitled || !currentPath;
    const tempPath = (doc?.isUntitled || doc?._renderTemp) ? currentPath : null;
    const previousTarget = doc?.saveTargetPath || currentPath;
    const success = await savePDF(savePath, opties, doc);
    // De map die de gebruiker in het venster koos, is de startmap van het
    // volgende Openen en van Opslaan als voor een document zonder eigen
    // bestand (#1245). Alleen op het bureaublad heeft een venster een map.
    if (success && !explicitPath && isTauri()) {
      try {
        (await import('../core/dialog-folder.js')).rememberSaveFolder(savePath);
      } catch (e) { console.warn('[save-as] folder not remembered:', e); }
    }
    // Opgeslagen: het document staat nu in een bestand dat de app kon
    // schrijven, dus niet langer alleen-lezen geopend (#1005).
    if (success && doc) doc.bestandAlleenLezen = null;

    // Beveiligd opgeslagen (#378): de weergave blijft uit de ontsleutelde
    // werkkopie (de saver herlaadde die met de opgeslagen inhoud); het
    // opgeslagen, versleutelde bestand wordt het origineel.
    if (success && savePath !== currentPath && isVersleuteld(doc)) {
      const vorigOrigineel = doc.originalFilePath;
      doc.originalFilePath = savePath;
      doc.saveTargetPath = savePath;
      doc.fileName = bestandsnaamUitPad(savePath) || doc.fileName;
      doc.isUntitled = false;
      if (vorigOrigineel && vorigOrigineel !== savePath) {
        try { await unlockFile(vorigOrigineel); } catch { /* best effort */ }
      }
      updateWindowTitle();
      window.__OPDS_SESSION_SAVE__?.();
      return true;
    }
    // Zonder beveiliging opgeslagen vanuit een ontsleutelde werkkopie: het
    // opgeslagen bestand is voortaan gewoon het document.
    if (success && savePath !== currentPath && doc?.originalFilePath) {
      if (doc.originalFilePath !== savePath) {
        try { await unlockFile(doc.originalFilePath); } catch { /* best effort */ }
      }
      doc.originalFilePath = null;
    }

    // The saved copy has /Rotate baked in; the render working copy deliberately
    // does not. Moving rendering to savePath would apply pageRotations twice.
    if (success && doc && (doc._renderTemp || !isTauri()) && hasPageRotations(doc.pageRotations)) {
      doc.saveTargetPath = savePath;
      doc.fileName = bestandsnaamUitPad(savePath) || doc.fileName;
      doc.isUntitled = false;
      if (previousTarget && previousTarget !== savePath && previousTarget !== doc.filePath) {
        try { await unlockFile(previousTarget); } catch { /* best effort */ }
      }
      updateWindowTitle();
      window.__OPDS_SESSION_SAVE__?.();
      return true;
    }

    // If saved to a new path, update the current path and UI
    if (success && savePath !== currentPath) {
      // Clean up the in-memory original-bytes cache for untitled docs.
      if (doc && wasUntitled) {
        const memKey = `__memory__${doc.id}`;
        const { clearCachedPdfBytes } = await import('./loader.js');
        clearCachedPdfBytes(memKey);
      }

      // Het pad waar de weergave nu uit tekent: na het inbakken van
      // text-edits een verse werkkopie van de herlaad (opds-edit-…), niet
      // currentPath.
      const weergavePad = doc?.filePath;
      if (doc) {
        doc.filePath = savePath;
        doc.fileName = (savePath && bestandsnaamUitPad(savePath)) || 'Untitled';
        doc.isUntitled = false; // now a real, user-chosen file
        doc.saveTargetPath = null; // lives at its real path now; no separate save target
        doc._renderTemp = false;
        // De geschakelde laagstand verhuist mee naar het nieuwe pad, voordat
        // het paneel hem leest (anders vervalt hij als verouderd).
        verhuisLaagstand(doc, weergavePad, savePath);
      }
      // De weergave verhuist mee naar het opgeslagen bestand (zelfde bytes),
      // vóórdat de werkkopie hieronder van schijf gaat. Anders vraagt de
      // viewport bitmaps uit een verwijderd bestand en blijft de pagina wazig
      // op elke zoom (#673).
      if (weergavePad && weergavePad !== savePath) {
        try {
          const { wisselBestandspad } = await import('./pdf-viewport.js');
          wisselBestandspad(weergavePad, savePath);
        } catch (e) { console.warn('[save-as] view not moved to the saved file:', e); }
      }
      updateWindowTitle();
      // Session now contains the new path (debounced persist).
      window.__OPDS_SESSION_SAVE__?.();

      // Delete the temp backing file now that the doc lives at its real path.
      if (tempPath) {
        try {
          if (window.__TAURI__?.fs?.remove) await window.__TAURI__.fs.remove(tempPath);
        } catch (e) { console.warn('[blank-pdf] temp cleanup failed:', e); }
      }
      // And every other working file the app made for this document (the PDF
      // of an imported drawing, earlier `opds-edit` copies) that it no longer
      // refers to (#400).
      if (doc) {
        try {
          const { losgelatenWerkbestanden, ruimWerkbestandenOp } = await import('./document-release.js');
          await ruimWerkbestandenOp(doc, losgelatenWerkbestanden(doc, state.documents.filter((d) => d !== doc)));
        } catch (e) { console.warn('[save-as] working files not removed:', e); }
      }
    }
    // De weergave is nu het opgeslagen bestand, met de kop-/voetteksten erin:
    // zonder die streams herladen, het scherm tekent ze zelf (#375).
    if (success && doc?._kopVoetBron && doc._kopVoetBron === doc.filePath) {
      try {
        const { haalKopVoetUitWeergave } = await import('../watermark/kopvoet-weergave.js');
        if (await haalKopVoetUitWeergave(doc, { rotaties: {} })) markDocumentSaved(doc);
      } catch (e) {
        console.warn('[save-as] verversen na het opslaan van kop-/voetteksten mislukt:', e);
      }
    }
    return success || false;
  }
  return false;
}
