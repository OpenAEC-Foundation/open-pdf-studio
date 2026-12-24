import { inkPathFromStrokes } from '../../annotations/ink-strokes.js';
import { isShxTextAnnotation } from '../shx-text.js';
import { state, imageCache } from '../../core/state.js';
import { createAnnotation } from '../../annotations/factory.js';
import { generateImageId } from '../../utils/helpers.js';
import { colorArrayToHex } from '../../utils/colors.js';
import { mapPdfFontName, mapBorderStyle } from './pdf-helpers.js';
import { calculateDistance, calculateArea, calculatePerimeter, formatMeasurement, maatlijnTekst, vlakTekst } from '../../annotations/measurement.js';
import { oppervlakteEenheid, isAlleenOppervlakte } from '../../annotations/oppervlakte-eenheid.js';
import { formatGetal } from '../../core/maat-notatie.js';
import { findImageForAnnotation, findImageEntryForAnnotation } from './annotation-image-sources.mjs';
import { ifcCategoryForAnnotationType, ifcCategoryForParametric } from '../../solid/data/ifcCategoryMap.js';
import { nenIfcForStamp } from '../../solid/data/nenIfcMap.js';
import { dynamicStampText, applyDynamicStampToAnnotation } from '../../annotations/dynamic-stamp.js';
import { STAVENREEKS_DEFAULTS } from '../../annotations/stavenreeks.js';
import { knipselUitExtra } from './vector-snippet-load.js';
import { hatchUitExtra, vormHatchUitExtra } from '../saver/hatch-meta.js';
import { tellingUitExtra } from '../saver/telling.js';
import { wandJoinUitExtra } from '../saver/wand-join-meta.js';
import { wolkVakUitHoeken, wolkVakUitZeshoek } from '../saver/veelhoek-grondvorm.js';
import { vlakOmhullende } from '../../annotations/vlak-ringen.js';
import { vlakSchaalUitMeasure } from '../../annotations/vlak-zijden.js';
import { meettekstUitBestand } from '../saver/dimension-measure.js';
import { wolkStreek } from './wolk-ap.js';
import { labelUitBestand } from '../saver/meet-label.js';
import { heeft as heeftKnipselBron } from '../../annotations/vector-snippet-store.js';
import { syncTwoPointGeometry } from '../../symbols/two-point.js';
import { migreerProfielParams } from '../../symbols/koker-notatie.js';
import { systeemFromOps, sparingenFromJson } from '../../annotations/systeemraster.js';
import { linksUitJson } from '../../annotations/systeem-instance-links.js';
import { systeemTypeFromJson, ifcPredefinedNaLaden } from '../../annotations/systeem-typen.js';
import { ensureSysteemType, getSysteemTypeById } from '../../annotations/systeem-typen-registry.js';
import { computeTextboxContentHeight } from '../../annotations/rendering/shapes.js';
import { pasRegelafstandAanDoos } from '../../annotations/rendering/textbox-layout.js';
import { maatVanGedraaideVorm } from './gedraaide-vorm-maat.js';
import { metGeometrieTransform } from './vreemde-draaiing.js';
import { tekstvakRotatie, tekstvakMaat, rectBinnenRd } from './tekstvak-rotatie.js';
import { onzichtbaarVlakUitExtra, randloosUitExtra } from './geen-rand.js';
import { opmerkingUitAnnot, zonderDubbeleOpmerking } from './annotatie-opmerking.js';
import { zetLaagUitBestand } from './annotatie-laag.js';
import { extraVoorAnnotatie } from './extra-sleutel.js';
import { plattegrondUitExtra, wandOpeningenUitExtra } from './plattegrond-meta.js';
import { viewportRectangle } from '../pdfjs-record.js';
import {
  maatlijnUitBestand, lijnBreedteUitBestand, pijlKopVullingUitBestand, meetlijnKoppenUitBestand,
} from './maatlijn-uit-bestand.js';
import { eigenTekststempel, tekststempelKleur } from './stempel-tekst.js';
import { koppenUitBestand, calloutKoppenUitBestand, leiderKoppenUitBestand } from '../lijnkoppen.js';
import { kiesTekstvakTekst, runsZonderInspringing } from './tekstvak-tekst.js';
import { inzetUitDsMarge, tolerantieVoorDsInzet } from '../../annotations/rendering/textbox-layout.js';
import { caretPropsFromPdf, textEditPropsFromPdf } from './correction-load.js';
import { algemeneEigenschappen } from './annotatie-algemeen.js';
import { plaatsStaat } from './staat-tabel.js';
import { ontdraaiVorm } from '../saver/vorm-draaiing.js';
import { krommenUitPdf } from '../curve-pdf.js';
import { splineAlsPolylijn } from '../../annotations/spline-krommen.js';
import { rotateCurves } from '../../annotations/curve-path.js';
import { bijlageIcoonUitPdf } from '../../annotations/bijlage-iconen.js';
import { bijlageBron } from '../bijlage-annotatie.js';
import { stempelGeometrie, kiesStempelWeergave, oudeStempelDraaiing } from './stempel-geometrie.js';
import { inktUitBestand } from './inkt-uit-bestand.js';
import { notitieMaat } from './opgeslagen-uiterlijk.js';
import { gedraaideMarkeringUitBestand } from '../../annotations/markering-quads.js';
import { hartlijnUitRect, zonderBBoxInzet } from '../vorm-rand-inzet.js';

/**
 * Zet een PDF-annotatie om naar het model van de app.
 *
 * De opmerkingstekst (/Contents) komt in `subject`, behalve bij soorten die
 * hem in een eigen veld lezen (tekst van een notitie of tekstvak, meettekst,
 * label van een kader). Zie annotatie-opmerking.js.
 */
export async function convertPdfAnnotation(annot, pageNum, viewport, stampImageMap, annotColorMap) {
  if (isShxTextAnnotation(annot)) return null;
  const omgezet = zonderDubbeleOpmerking(
    await converteerPdfAnnotatie(annot, pageNum, viewport, stampImageMap, annotColorMap));
  // Naam, onderwerp, alternatieve tekst en IFC-categorie voor elke soort
  // (#619, zie annotatie-algemeen.js); na zonderDubbeleOpmerking, want een
  // tekstvak houdt zijn onderwerp in /Subj.
  if (omgezet && typeof omgezet === 'object' && !omgezet.__textboxLeader) {
    Object.assign(omgezet, algemeneEigenschappen(extraVoorAnnotatie(annotColorMap, annot), omgezet));
  }
  // De laag komt uit het bestand (/OC, zie color-extraction.js), nooit uit de
  // huidige laag die createAnnotation voor nieuwe markeringen invult (#468).
  const metLaag = zetLaagUitBestand(omgezet, extraVoorAnnotatie(annotColorMap, annot)?.layer);
  // Een bijlage-annotatie (#376) onthoudt waar ze vandaan kwam en hoe ze
  // geladen werd: is haar inhoud bij het opslaan niet te lezen, dan houdt de
  // saver het origineel (pdf/bijlage-annotatie.js).
  if (metLaag?.type === 'fileAttachment' && metLaag.attachment) {
    const fsRef = extraVoorAnnotatie(annotColorMap, annot)?.bijlage?.bestand?.fsRef || null;
    metLaag.attachment.bron = bijlageBron(metLaag, annot.id, fsRef);
  }
  return metLaag;
}

/**
 * Middelpunt, straal en hoeken van een boog uit de eigen sleutels (#619).
 * Die staan in de app-ruimte van de ongedraaide pagina (y omlaag vanaf de
 * bovenkant van de CropBox); het middelpunt gaat via de PDF-ruimte naar de
 * weergave. De beginhoek komt van het eerste punt van /Vertices, zodat ook een
 * gedraaide pagina klopt; de zwaai blijft die uit het bestand. Zonder draaiing
 * blijven de hoeken precies zoals ze opgeslagen zijn.
 * @returns {null|{centerX,centerY,radius,startAngle,endAngle}}
 */
function boogUitBestand(e, punten, convertPoint, viewport) {
  const velden = [e.opsCenterX, e.opsCenterY, e.opsRadius, e.opsStartAngle, e.opsEndAngle];
  if (!velden.every(Number.isFinite) || !(e.opsRadius > 0) || !punten?.length) return null;
  const vb = viewport.viewBox || [0, 0, 0, 0];
  const [centerX, centerY] = convertPoint(vb[0] + e.opsCenterX, vb[3] - e.opsCenterY);
  const radius = e.opsRadius * (viewport.scale || 1);
  const volle = 2 * Math.PI;
  const zwaai = (e.opsEndAngle < e.opsStartAngle ? e.opsEndAngle + volle : e.opsEndAngle) - e.opsStartAngle;
  const hoek0 = Math.atan2(punten[0].y - centerY, punten[0].x - centerX);
  const verschil = ((((hoek0 - e.opsStartAngle) % volle) + volle + Math.PI) % volle) - Math.PI;
  if (Math.abs(verschil) < 1e-3) {
    return { centerX, centerY, radius, startAngle: e.opsStartAngle, endAngle: e.opsEndAngle };
  }
  return { centerX, centerY, radius, startAngle: hoek0, endAngle: hoek0 + zwaai };
}

// Convert PDF annotation to our format
async function converteerPdfAnnotatie(annot, pageNum, viewport, stampImageMap, annotColorMap) {
  // Helpers to convert PDF coordinates to viewport coordinates (handles CropBox/MediaBox offsets)
  const convertPoint = (pdfX, pdfY) => viewport.convertToViewportPoint(pdfX, pdfY);
  const convertRect = (pdfRect) => {
    const vr = viewportRectangle(viewport, pdfRect);
    return {
      x: Math.min(vr[0], vr[2]),
      y: Math.min(vr[1], vr[3]),
      width: Math.abs(vr[2] - vr[0]),
      height: Math.abs(vr[3] - vr[1])
    };
  };

  // Helper to parse PDF dates (format: D:YYYYMMDDHHmmSS or similar)
  const parsePdfDate = (pdfDate) => {
    if (!pdfDate) return new Date().toISOString();
    try {
      // Handle PDF date format D:YYYYMMDDHHmmSS
      if (typeof pdfDate === 'string' && pdfDate.startsWith('D:')) {
        const dateStr = pdfDate.substring(2);
        const year = dateStr.substring(0, 4);
        const month = dateStr.substring(4, 6) || '01';
        const day = dateStr.substring(6, 8) || '01';
        const hour = dateStr.substring(8, 10) || '00';
        const min = dateStr.substring(10, 12) || '00';
        const sec = dateStr.substring(12, 14) || '00';
        return new Date(`${year}-${month}-${day}T${hour}:${min}:${sec}Z`).toISOString();
      }
      // Try direct parsing
      const date = new Date(pdfDate);
      if (isNaN(date.getTime())) return new Date().toISOString();
      return date.toISOString();
    } catch {
      return new Date().toISOString();
    }
  };

  // Get common properties
  const rect = annot.rect;
  if (!rect || rect.length < 4) return null;

  // Look up extra colors extracted via pdf-lib (IC entry, appearance stream
  // colors). Zie extra-sleutel.js voor het zoeken op de rauwe /Rect.
  let extraColors = extraVoorAnnotatie(annotColorMap, annot) || {};
  if (extraColors.pluginAnnotation) {
    return createAnnotation({ ...extraColors.pluginAnnotation, page: pageNum });
  }
  // Lid van een groep: de eigen kleur, niet die van de hoofdannotatie (#1598).
  if (extraColors.eigenGroepKleur) {
    annot = { ...annot, color: extraColors.eigenGroepKleur.length ? new Uint8ClampedArray(extraColors.eigenGroepKleur) : null };
  }
  // Door een ander programma gedraaid zonder de punten te draaien (#1330):
  // de punten naar waar de appearance ze tekent (vreemde-draaiing.js).
  if (extraColors.geometrieTransform) {
    ({ annot, extraColors } = metGeometrieTransform(annot, extraColors));
  }

  // Echte maat van een gedraaide vorm waarvan /Rect de assen-uitgelijnde
  // omhullende is (rechthoek, ellips, maskeervlak, parametrisch symbool).
  // Kandidaten: de eigen /OPS_Maat en de /BBox van de appearance, die de vorm
  // ongedraaid tekent. Zie gedraaide-vorm-maat.js. De hoek is die van de vorm,
  // die bij een vreemde /Rotation niet in extraColors.rotation staat (#1456).
  const echteVormMaat = (omhullende, rotatie = extraColors.rotation) => zonderBBoxInzet(maatVanGedraaideVorm({
    rotatie,
    omhullende,
    kandidaten: [
      extraColors.opsMaat || null,
      (extraColors.bboxWidth && extraColors.bboxHeight)
        ? { width: extraColors.bboxWidth, height: extraColors.bboxHeight } : null,
    ],
    paginaRotatie: viewport.rotation || 0,
  }), (extraColors.vormBBoxInzet || 0) * (viewport.scale || 1));

  // Hetzelfde voor een vorm die een ander programma met de /Matrix draaide:
  // de /BBox om het midden van /Rect, min de inzet van de rand
  // (elders-gedraaid.js). De /BBox staat in PDF-ruimte, dus op een blad met
  // /Rotate 90 of 270 liggen breedte en hoogte andersom, zoals bij
  // maatVanGedraaideVorm.
  const maatUitBBox = (omhullende) => {
    const { bboxWidth, bboxHeight } = extraColors;
    if (!bboxWidth || !bboxHeight) return omhullende;
    const wissel = Math.abs(viewport.rotation || 0) % 180 === 90;
    const pdfMaat = wissel ? Math.abs(rect[3] - rect[1]) : Math.abs(rect[2] - rect[0]);
    const schaal = pdfMaat > 0 ? omhullende.width / pdfMaat : 1;
    const width = (wissel ? bboxHeight : bboxWidth) * schaal;
    const height = (wissel ? bboxWidth : bboxHeight) * schaal;
    const cx = omhullende.x + omhullende.width / 2;
    const cy = omhullende.y + omhullende.height / 2;
    return zonderBBoxInzet({ x: cx - width / 2, y: cy - height / 2, width, height }, (extraColors.vormBBoxInzet || 0) * schaal);
  };

  // /Rotate van een rechthoek of ellips van een ander programma (#1330):
  // tegen de klok in, in de ruimte van de ongedraaide pagina, zoals bij een
  // tekstvak (tekstvak-interop.js). Rechtop op een gedraaide pagina is dus
  // /Rotate gelijk aan die van de pagina. Geeft de hoek met de klok mee op
  // het scherm, of 0.
  const hoekUitRotate = (rotate) => {
    if (!Number.isFinite(rotate)) return 0;
    return ((Math.round((viewport.rotation || 0) - rotate) % 360) + 360) % 360;
  };
  // Zelfde, voor een hoek uit /Rotate van een ander programma (#1330).
  const vormMaatBijHoek = (omhullende, rotatie) => maatVanGedraaideVorm({
    rotatie,
    omhullende,
    kandidaten: [(extraColors.bboxWidth && extraColors.bboxHeight)
      ? { width: extraColors.bboxWidth, height: extraColors.bboxHeight } : null],
    paginaRotatie: viewport.rotation || 0,
  });

  const baseProps = {
    page: pageNum,
    author: (annot.titleObj && annot.titleObj.str) || annot.title || 'User',
    // pdf.js kent geen /Subject: de opmerking van een annotatie staat in
    // /Contents. Soorten met een eigen tekstveld raken hem hierna weer kwijt.
    subject: opmerkingUitAnnot(annot),
    createdAt: parsePdfDate(annot.creationDate),
    modifiedAt: parsePdfDate(annot.modificationDate),
    opacity: annot.opacity !== undefined ? annot.opacity : (extraColors.opacity !== undefined ? extraColors.opacity : 1.0),
    // Aparte vul-doorzichtigheid (/ca uit de appearance-graphics-state). Alleen
    // gezet als de PDF hem echt apart opgeeft; anders volgt de vulling gewoon
    // `opacity`. Zie extractApAlphas() in color-extraction.js.
    ...(extraColors.fillOpacity !== undefined ? { fillOpacity: extraColors.fillOpacity } : {}),
    // Mengmodus (/BM in de appearance, #614) — voor elke soort.
    ...(extraColors.blendMode ? { blendMode: extraColors.blendMode } : {}),
    locked: !!(annot.annotationFlags & 128),      // Bit 8: Locked
    printable: !!(annot.annotationFlags & 4),       // Bit 3: Print
    readOnly: !!(annot.annotationFlags & 64),       // Bit 7: ReadOnly
    marked: false
  };

  switch (annot.subtype) {
    case 'Link': {
      // Een link van de app (#953): extraColors.link komt uit
      // loader/link-laden.js. Een link zonder die gegevens (van een ander
      // programma) blijft buiten het model; pdf/link-layer.js volgt hem.
      const link = extraColors.link;
      if (!link) return null;
      const rects = [];
      if (Array.isArray(link.quads)) {
        for (let i = 0; i + 7 < link.quads.length; i += 8) {
          const q = link.quads.slice(i, i + 8);
          const xs = [q[0], q[2], q[4], q[6]];
          const ys = [q[1], q[3], q[5], q[7]];
          rects.push(convertRect([Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)]));
        }
      }
      const vak = convertRect(rect);
      return createAnnotation({
        ...baseProps,
        type: 'link',
        x: vak.x, y: vak.y, width: vak.width, height: vak.height,
        ...(rects.length > 0 ? { rects } : {}),
        linkTarget: link.doel || null,
        linkBorder: link.rand,
        color: link.kleur,
        strokeColor: link.kleur,
        lineWidth: link.dikte,
        linkHighlight: link.markering,
        // Gemaakt door Batch links (#1324): de run, zodat een volgende run hem vindt.
        ...(link.batch ? { batchLink: link.batch } : {}),
        // pdf.js-id: pdf/link-layer.js laat de klikbare laag van deze link weg,
        // de app tekent en volgt hem zelf.
        ...(annot.id ? { pdfLinkId: annot.id } : {}),
      });
    }

    case 'Highlight':
    case 'Underline':
    case 'StrikeOut':
    case 'Squiggly': {
      // Map PDF subtype to our type
      const typeMap = {
        'Highlight': 'textHighlight',
        'Underline': 'textUnderline',
        'StrikeOut': 'textStrikethrough',
        'Squiggly': 'textSquiggly'
      };
      const markupType = typeMap[annot.subtype] || 'highlight';

      // Extract rects from quadPoints for per-line markup
      const rects = [];
      if (annot.quadPoints && annot.quadPoints.length >= 8) {
        for (let i = 0; i < annot.quadPoints.length; i += 8) {
          const xs = [annot.quadPoints[i], annot.quadPoints[i+2], annot.quadPoints[i+4], annot.quadPoints[i+6]];
          const ys = [annot.quadPoints[i+1], annot.quadPoints[i+3], annot.quadPoints[i+5], annot.quadPoints[i+7]];
          const qMinX = Math.min(...xs);
          const qMaxX = Math.max(...xs);
          const qMinY = Math.min(...ys);
          const qMaxY = Math.max(...ys);
          rects.push(convertRect([qMinX, qMinY, qMaxX, qMaxY]));
        }
      }

      // Gedraaide markering (#944, #927): de eigen /QuadPoints van het
      // bestand houden de draaiing die pdf.js weglaat. Een gedraaide
      // vlakmarkering komt terug als vlak met haar draaiing, een markering
      // op schuine tekst met haar quads. Zie annotations/markering-quads.js.
      const gedraaid = gedraaideMarkeringUitBestand({
        subtype: annot.subtype, rawQuadPoints: extraColors.rawQuadPoints,
        rotatie: extraColors.rotation, convertPoint,
      });
      if (gedraaid?.vlak) {
        return createAnnotation({
          ...baseProps,
          type: 'highlight',
          ...gedraaid.vlak,
          color: colorArrayToHex(annot.color, '#FFFF00'),
          fillColor: colorArrayToHex(annot.color, '#FFFF00'),
          ...textEditPropsFromPdf(annot, extraColors, convertPoint, viewport.rotation || 0)
        });
      }

      // Calculate overall bounding box
      let minX, maxX, minY, maxY;
      if (rects.length > 0) {
        minX = Math.min(...rects.map(r => r.x));
        maxX = Math.max(...rects.map(r => r.x + r.width));
        minY = Math.min(...rects.map(r => r.y));
        maxY = Math.max(...rects.map(r => r.y + r.height));
      } else {
        const fallback = convertRect(rect);
        minX = fallback.x;
        maxX = fallback.x + fallback.width;
        minY = fallback.y;
        maxY = fallback.y + fallback.height;
      }

      return createAnnotation({
        ...baseProps,
        type: markupType,
        x: minX,
        y: minY,
        width: maxX - minX,
        height: maxY - minY,
        rects: rects.length > 0 ? rects : undefined,
        ...(gedraaid?.quads ? { quads: gedraaid.quads } : {}),
        color: colorArrayToHex(annot.color, '#FFFF00'),
        fillColor: colorArrayToHex(annot.color, '#FFFF00'),
        // Proefleescorrecties (#508): /IT, /NM, /Subj, gemarkeerde tekst en
        // leesrichting, alleen als het bestand ze heeft.
        ...textEditPropsFromPdf(annot, extraColors, convertPoint, viewport.rotation || 0)
      });
    }

    case 'Caret':
      // Invoegteken (#508): vak = /Rect min /RD, tekst uit de eigen /Contents.
      // Hoort bij '/Caret' in handledSubtypes van saver.js.
      return createAnnotation({
        ...baseProps,
        ...caretPropsFromPdf(annot, extraColors, convertRect, viewport.rotation || 0),
      });

    case 'Square': {
      const squareImgEntry = findImageEntryForAnnotation(stampImageMap, annot, 'square-image');
      const squareImageData = squareImgEntry?.dataUrl ?? null;
      if (squareImageData) {
        const imageRect = convertRect(rect);
        // Vak en draaiing uit de appearance, zoals bij een stempel
        // (stempel-geometrie.js): die tekent de afbeelding vaak gedraaid,
        // rechtop op een gedraaid blad.
        const sqGeometrie = stempelGeometrie({
          rect, paginaRotatie: viewport.rotation || 0, ap: extraColors.stempelAp, soort: 'beeld',
        });
        const sqWeergave = kiesStempelWeergave({ geometrie: sqGeometrie, paginaRotatie: viewport.rotation || 0, rect });
        let sqRotatie = 0;
        let sqRuimte = squareImgEntry.space;
        if (sqWeergave) {
          if (sqWeergave.vak === 'ap') {
            const schaal = viewport.scale || 1;
            const [mx, my] = convertPoint(sqGeometrie.midden.x, sqGeometrie.midden.y);
            imageRect.width = sqGeometrie.breedte * schaal;
            imageRect.height = sqGeometrie.hoogte * schaal;
            imageRect.x = mx - imageRect.width / 2;
            imageRect.y = my - imageRect.height / 2;
          }
          sqRotatie = sqWeergave.rotation;
          sqRuimte = 'visual';
        }
        const imageId = generateImageId();
        const img = new Image();
        img.src = squareImageData;
        imageCache.set(imageId, img);
        return createAnnotation({
          ...baseProps,
          type: 'image',
          // In welke ruimte de pixels staan ('pdf' of 'visual') — bepaalt of
          // de saver pagina-/Rotate-compensatie in de appearance schrijft.
          apImageSpace: sqRuimte,
          ...(sqRotatie ? { rotation: sqRotatie } : {}),
          x: imageRect.x,
          y: imageRect.y,
          width: imageRect.width,
          height: imageRect.height,
          imageId,
          imageData: squareImageData,
          originalWidth: imageRect.width,
          originalHeight: imageRect.height,
          lockAspectRatio: true,
        });
      }

      // Parametric symbol: stored as Square + private OPS metadata
      if (extraColors.opsSubtype === 'parametricSymbol') {
        // Gedraaid: /Rect is de omhullende. Met twee punten herstelt
        // syncTwoPointGeometry hieronder de maat alsnog uit OPS_TwoPoint.
        const psRect = extraColors.rotation ? echteVormMaat(convertRect(annot.rect)) : convertRect(annot.rect);
        const symbolId = extraColors.opsSymbolId || '';
        let params = {};
        try { if (extraColors.opsParams) params = JSON.parse(extraColors.opsParams); } catch (_) {}
        // Oude kokermaat ("Koker 100x100x5") → huidige naam ("K100/5").
        params = migreerProfielParams(symbolId, params);
        const symbol = createAnnotation({
          ...baseProps,
          type: 'parametricSymbol',
          x: psRect.x,
          y: psRect.y,
          width: psRect.width,
          height: psRect.height,
          symbolId,
          params,
          ifcCategory: extraColors.opsIfcCategory || ifcCategoryForParametric(symbolId),
          color: colorArrayToHex(annot.color, '#000000'),
          strokeColor: colorArrayToHex(annot.color, '#000000'),
          lineWidth: annot.borderStyle?.width || 1,
          rotation: extraColors.rotation || 0,
        });
        if (extraColors.opsTwoPoint?.length === 4) {
          const [startX, startY] = convertPoint(
            extraColors.opsTwoPoint[0], extraColors.opsTwoPoint[1],
          );
          const [endX, endY] = convertPoint(
            extraColors.opsTwoPoint[2], extraColors.opsTwoPoint[3],
          );
          syncTwoPointGeometry(
            symbol, startX, startY, endX, endY,
            extraColors.opsTwoPointBand || psRect.height,
          );
        }
        return symbol;
      }
      // Maskeer (wipeout): Square + OPS_Subtype 'mask' — restore as the
      // dedicated type so the fixed white-cover rendering applies again.
      if (extraColors.opsSubtype === 'mask') {
        // Zonder hoek alleen een inzet als het vlak elders rechtop is gezet
        // (elders-gedraaid.js); de app zelf schrijft dan de hartlijn als /Rect.
        const mkRect = extraColors.rotation ? echteVormMaat(convertRect(annot.rect))
          : zonderBBoxInzet(convertRect(annot.rect), (extraColors.vormBBoxInzet || 0) * (viewport.scale || 1));
        return createAnnotation({
          ...baseProps,
          type: 'mask',
          x: mkRect.x,
          y: mkRect.y,
          width: mkRect.width,
          height: mkRect.height,
          rotation: extraColors.rotation || 0,
          color: colorArrayToHex(annot.color, '#9a9a9a'),
          strokeColor: colorArrayToHex(annot.color, '#9a9a9a'),
          fillColor: '#ffffff',
          lineWidth: extraColors.borderWidth ?? annot.borderStyle?.width ?? 0.75,
          borderStyle: 'dash-dot',
          opacity: 1,
        });
      }
      // Redaction mark: Square + OPS_Subtype 'redaction' — restore the pending
      // mark (rendered as a red hatched overlay; overlayColor is the black-out
      // colour used when the redaction is applied).
      if (extraColors.opsSubtype === 'redaction') {
        // Gedraaid (#619): /Rect is de omhullende, de maat staat in de appearance.
        const rdRect = extraColors.rotation ? echteVormMaat(convertRect(annot.rect)) : convertRect(annot.rect);
        return createAnnotation({
          ...baseProps,
          type: 'redaction',
          x: rdRect.x,
          y: rdRect.y,
          width: rdRect.width,
          height: rdRect.height,
          ...(extraColors.rotation ? { rotation: Math.round(extraColors.rotation) } : {}),
          overlayColor: extraColors.ic || '#000000',
        });
      }
      // Check for scheduleTable custom type
      if (extraColors.opsSubtype === 'scheduleTable') {
        const stRect = convertRect(annot.rect);
        let scheduleData = [];
        try {
          if (extraColors.opsScheduleData) scheduleData = JSON.parse(extraColors.opsScheduleData);
        } catch (e) { /* ignore parse errors */ }
        return createAnnotation({
          ...baseProps,
          type: 'scheduleTable',
          x: stRect.x,
          y: stRect.y,
          width: stRect.width,
          height: stRect.height,
          scheduleData,
          groupByMode: extraColors.opsGroupBy || 'type',
          ...plaatsStaat(extraColors.opsScheduleTable),
          color: '#000000',
          lineWidth: 0.5,
          opacity: 1,
        });
      }
      // Check for scaleRegion custom type
      if (extraColors.opsSubtype === 'scaleRegion') {
        const srRect = convertRect(annot.rect);
        return createAnnotation({
          ...baseProps,
          type: 'scaleRegion',
          x: srRect.x,
          y: srRect.y,
          width: srRect.width,
          height: srRect.height,
          scaleString: extraColors.opsScaleString || '1:100',
          units: extraColors.opsUnits || 'mm',
          // Toegewezen tekeningtype (regelset-id); undefined = standaard.
          tekeningtypeId: extraColors.opsTekeningtype || undefined,
          label: extraColors.opsLabel || annot.contentsObj?.str || '',
          color: colorArrayToHex(annot.color, '#ff9800'),
          // Vulling (#611): eigen kleur uit /IC, eigen doorzichtigheid alleen
          // uit OPS_FillOpacity. De alfa in de appearance is afgeleid; zonder
          // sleutel blijft het oude uiterlijk (10 % van de doorzichtigheid).
          fillColor: extraColors.ic || undefined,
          fillOpacity: extraColors.opsFillOpacity,
          lineWidth: extraColors.opsLineWidth || 1.5,
          // /CA via baseProps (pdf.js geeft hier geen annot.opacity; dat
          // maakte elke doorzichtigheid na heropenen weer 100 %).
          opacity: baseProps.opacity ?? 1,
          borderStyle: 'dashed',
        });
      }
      // Check for viewport or scaleBar custom types
      if (extraColors.opsSubtype === 'viewport') {
        const vpRect = convertRect(annot.rect);
        return createAnnotation({
          ...baseProps,
          type: 'viewport',
          x: vpRect.x,
          y: vpRect.y,
          width: vpRect.width,
          height: vpRect.height,
          name: annot.contentsObj?.str || 'Viewport',
          color: colorArrayToHex(annot.color, '#0066cc'),
          lineWidth: extraColors.opsLineWidth || 1.5,
          opacity: annot.opacity ?? 0.6,
          pixelsPerUnit: extraColors.opsPixelsPerUnit || (72 / (25.4 * 100)),
          unit: extraColors.opsUnit || 'mm',
          scaleRatio: extraColors.opsScaleRatio || '1:100',
        });
      }
      if (extraColors.opsSubtype === 'scaleBar') {
        const sbRect = convertRect(annot.rect);
        return createAnnotation({
          ...baseProps,
          type: 'scaleBar',
          x: sbRect.x,
          y: sbRect.y,
          width: sbRect.width,
          height: sbRect.height,
          color: colorArrayToHex(annot.color, '#000000'),
          lineWidth: extraColors.opsLineWidth || 1,
          opacity: annot.opacity ?? 1,
          pixelsPerUnit: extraColors.opsPixelsPerUnit || 1,
          unit: extraColors.opsUnit || 'mm',
          divisions: extraColors.opsDivisions || 5,
          totalUnits: extraColors.opsTotalUnits || 5000,
          rotation: extraColors.rotation || 0,
        });
      }

      const sqRect = convertRect(annot.rect);
      let sqX = sqRect.x, sqY = sqRect.y, sqW = sqRect.width, sqH = sqRect.height;
      let sqRotation = 0;
      if (extraColors.rotation !== undefined && extraColors.rotation !== 0) {
        sqRotation = Math.round(extraColors.rotation);
        // /Rect is de omhullende van de gedraaide rechthoek, niet zijn maat.
        ({ x: sqX, y: sqY, width: sqW, height: sqH } = echteVormMaat(sqRect));
      } else if (Number.isFinite(extraColors.vreemdeRotatie) && Math.abs(extraColors.vreemdeRotatie) > 1) {
        // Hoek uit /Rotation van een ander programma (#1456): dezelfde
        // beeldhoek als een gedraaide /Matrix, dus vóór matrixAngle, anders
        // draait de vorm twee keer.
        sqRotation = Math.round(extraColors.vreemdeRotatie);
        ({ x: sqX, y: sqY, width: sqW, height: sqH } = echteVormMaat(sqRect, sqRotation));
      } else if (extraColors.matrixAngle !== undefined && Math.abs(extraColors.matrixAngle) > 1) {
        sqRotation = -Math.round(extraColors.matrixAngle);
        // Rect is the expanded axis-aligned bounding box; recover original size from BBox
        ({ x: sqX, y: sqY, width: sqW, height: sqH } = maatUitBBox(sqRect));
      } else if (hoekUitRotate(extraColors.annotRotate)) {
        // Hoek alleen in /Rotate (een ander programma, #1330); /Rect is de
        // omhullende van de gedraaide vorm.
        sqRotation = hoekUitRotate(extraColors.annotRotate);
        ({ x: sqX, y: sqY, width: sqW, height: sqH } = vormMaatBijHoek(sqRect, sqRotation));
      } else if (!extraColors.borderCloudy) {
        // Met /RD ligt de rand binnen /Rect (pdf/vorm-rand-inzet.js).
        const hart = hartlijnUitRect(rect, extraColors.vormRd,
          extraColors.borderWidth ?? annot.borderStyle?.width ?? 1);
        if (hart) ({ x: sqX, y: sqY, width: sqW, height: sqH } = convertRect(hart));
      }
      const sqProps = {
        ...baseProps,
        // Square met /BE-wolkrand = ons bestaande 'cloud'-type (rechthoekwolk).
        type: extraColors.borderCloudy ? 'cloud' : 'box',
        x: sqX,
        y: sqY,
        width: sqW,
        height: sqH,
        color: colorArrayToHex(annot.color, '#000000'),
        strokeColor: colorArrayToHex(annot.color, '#000000'),
        fillColor: extraColors.ic || null,
        lineWidth: extraColors.borderWidth ?? annot.borderStyle?.width ?? 2,
        borderStyle: mapBorderStyle(annot, extraColors)
      };
      if (sqRotation) sqProps.rotation = sqRotation;
      // Arcering (#621): eigen sleutels of een bekend /PatternName.
      Object.assign(sqProps, vormHatchUitExtra(extraColors, sqProps.color));
      if (extraColors.cross && sqProps.type === 'box') sqProps.cross = true;
      // Vorm zonder rand (#431): strokeColor 'none' met de lijndikte-instelling.
      // Een expliciete nulrand van een PDF-Square is geen canvas-haarlijn.
      // Eigen randloze vormen behouden hun opgeslagen gereedschapsinstelling.
      // Uitzondering: het onzichtbare vlak (#435) houdt zijn hulplijn op het
      // scherm, anders is het nergens meer te vinden.
      if (extraColors.borderWidth === 0 && !onzichtbaarVlakUitExtra(extraColors)) sqProps.strokeColor = 'none';
      Object.assign(sqProps, randloosUitExtra(extraColors));
      // Wolk waarvan alleen de appearance de lijn kent (#1598).
      Object.assign(sqProps, wolkStreek(extraColors, sqProps.color));
      // Onzichtbaar vlak (#435): ook geen streek in de opgeslagen appearance.
      if (onzichtbaarVlakUitExtra(extraColors)) sqProps.onzichtbaarVlak = true;
      return createAnnotation(sqProps);
    }

    case 'Circle': {
      // Telmarkering van de app (#621, saver/telling.js).
      const telling = tellingUitExtra(extraColors, convertRect(annot.rect));
      if (telling) {
        const kleur = colorArrayToHex(annot.color, '#e11d48');
        return createAnnotation({ ...baseProps, ...telling, color: kleur, strokeColor: kleur });
      }
      const crRect = convertRect(annot.rect);
      let crX = crRect.x, crY = crRect.y, crW = crRect.width, crH = crRect.height;
      let crRotation = 0;
      if (extraColors.rotation !== undefined && extraColors.rotation !== 0) {
        crRotation = Math.round(extraColors.rotation);
        // /Rect is de omhullende van de gedraaide ellips, niet zijn maat.
        ({ x: crX, y: crY, width: crW, height: crH } = echteVormMaat(crRect));
      } else if (Number.isFinite(extraColors.vreemdeRotatie) && Math.abs(extraColors.vreemdeRotatie) > 1) {
        // Hoek uit /Rotation: zie de rechthoek (#1456).
        crRotation = Math.round(extraColors.vreemdeRotatie);
        ({ x: crX, y: crY, width: crW, height: crH } = echteVormMaat(crRect, crRotation));
      } else if (extraColors.matrixAngle !== undefined && Math.abs(extraColors.matrixAngle) > 1) {
        crRotation = -Math.round(extraColors.matrixAngle);
        ({ x: crX, y: crY, width: crW, height: crH } = maatUitBBox(crRect));
      } else if (hoekUitRotate(extraColors.annotRotate)) {
        // Hoek alleen in /Rotate: zie de rechthoek (#1330).
        crRotation = hoekUitRotate(extraColors.annotRotate);
        ({ x: crX, y: crY, width: crW, height: crH } = vormMaatBijHoek(crRect, crRotation));
      } else if (!extraColors.borderCloudy) {
        // Met /RD ligt de rand binnen /Rect (pdf/vorm-rand-inzet.js).
        const hart = hartlijnUitRect(rect, extraColors.vormRd,
          extraColors.borderWidth ?? annot.borderStyle?.width ?? 1);
        if (hart) ({ x: crX, y: crY, width: crW, height: crH } = convertRect(hart));
      }
      const crProps = {
        ...baseProps,
        type: 'circle',
        x: crX,
        y: crY,
        width: crW,
        height: crH,
        color: colorArrayToHex(annot.color, '#000000'),
        strokeColor: colorArrayToHex(annot.color, '#000000'),
        fillColor: extraColors.ic || null,
        lineWidth: extraColors.borderWidth ?? annot.borderStyle?.width ?? 2,
        borderStyle: mapBorderStyle(annot, extraColors)
      };
      if (crRotation) crProps.rotation = crRotation;
      Object.assign(crProps, vormHatchUitExtra(extraColors, crProps.color)); // arcering (#621)
      if (extraColors.cross) crProps.cross = true;
      Object.assign(crProps, randloosUitExtra(extraColors)); // zonder rand (#431)
      // Onzichtbaar vlak (#435): hulplijn op het scherm, geen streek bij opslaan.
      if (onzichtbaarVlakUitExtra(extraColors)) crProps.onzichtbaarVlak = true;
      return createAnnotation(crProps);
    }

    case 'Line':
      if (annot.lineCoordinates && annot.lineCoordinates.length >= 4) {
        // Use original /L coords from pdf-lib (PDF.js normalizeRect destroys direction)
        const lc = extraColors.lineCoords || annot.lineCoordinates;
        const [lsx, lsy] = convertPoint(lc[0], lc[1]);
        const [lex, ley] = convertPoint(lc[2], lc[3]);

        // Wall segment: /Line centreline + OPS thickness/material metadata.
        if (extraColors.opsSubtype === 'wall') {
          return createAnnotation({
            ...baseProps,
            type: 'wall',
            startX: lsx,
            startY: lsy,
            endX: lex,
            endY: ley,
            dikteMm: extraColors.opsDikteMm ?? 100,
            hatchPattern: extraColors.opsHatchPattern || 'none',
            hatchColor: extraColors.opsHatchColor || undefined,
            ...(extraColors.opsHatchBg ? { hatchBg: extraColors.opsHatchBg } : {}),
            // undefined → the material's own density (WALL_MATERIALS.dens)
            hatchScale: extraColors.opsHatchScale ?? undefined,
            hatchAngle: extraColors.opsHatchAngle ?? 0,
            isolatieType: extraColors.opsIsolatieType || undefined,
            // Join per uiteinde uit (#476); zonder sleutel geen velden.
            ...wandJoinUitExtra(extraColors),
            // Gehoste openingen (#1229); zonder sleutel geen veld.
            ...wandOpeningenUitExtra(extraColors),
            // Explicit category wins; older files without it are IfcWall.
            ifcCategory: extraColors.opsIfcCategory || ifcCategoryForAnnotationType('wall'),
            color: colorArrayToHex(annot.color, '#000000'),
            strokeColor: colorArrayToHex(annot.color, '#000000'),
            lineWidth: extraColors.borderWidth ?? annot.borderStyle?.width ?? 0.7,
          });
        }

        // Check if this is a measurement annotation (use pdf.js IT + colorMap fallback)
        const isMeasureDist = extraColors.opsSubtype === 'measureDistance' ||
                              extraColors.intent === 'LineDimension' ||
                              extraColors.hasMeasure ||
                              annot.it === 'LineDimension';
        if (isMeasureDist) {
          // Ligging, punten, hulplijnen, schaal en (bij een maat uit een ander
          // programma) de overgenomen opmaak: zie maatlijn-uit-bestand.js.
          const mdProps = {
            ...baseProps,
            ...maatlijnUitBestand({ annot, extra: extraColors, convertPoint }),
          };
          // Get measurement text from Contents, or auto-calculate using annotation's own scale
          let mdText = (annot.contentsObj && annot.contentsObj.str) || annot.contents || baseProps.subject || '';
          // Een eigen maat in mm schreef "3530 mm" in /Contents en "3530" in
          // OPS_MeasureText (saver/dimension-measure.js, meetContents).
          if (extraColors.opsSubtype === 'measureDistance') mdText = meettekstUitBestand(mdText, extraColors.opsMeasureText);
          // /Contents van een eerdere opslag achtergebleven (#1585).
          if (extraColors.opsVervangendeMeettekst) {
            mdText = extraColors.opsVervangendeMeettekst;
            mdProps._meettekstHersteld = true;
          }
          if (!mdText) {
            // Voet-inch met een breuk uit /D: dezelfde opmaak als tekenen en
            // slepen (core/maat-opmaak.js). Anders de tekst van voorheen, met
            // de eenheid erachter (ook "mm": een kaal getal leest de app als
            // een maat zonder eenheid).
            const dist = mdProps.measureScale
              ? { value: Math.sqrt((lex - lsx) ** 2 + (ley - lsy) ** 2) * mdProps.measureScale, unit: mdProps.measureUnit || 'mm' }
              : calculateDistance(lsx, lsy, lex, ley, pageNum, mdProps);
            if (mdProps.measureFraction) {
              mdText = maatlijnTekst(mdProps, dist);
            } else if (mdProps.measureScale) {
              mdText = `${formatGetal(dist.value, mdProps.measurePrecision ?? 2)} ${dist.unit}`;
            } else {
              mdText = formatMeasurement(dist);
            }
          }
          mdProps.measureText = mdText;
          return createAnnotation(mdProps);
        }

        // Check for line endings (arrow heads)
        const le = annot.lineEndings || [];
        const { startHead, endHead } = koppenUitBestand(le, extraColors.opsLineHeads);
        const isArrow = startHead !== 'none' || endHead !== 'none';

        return createAnnotation({
          ...baseProps,
          type: isArrow ? 'arrow' : 'line',
          startX: lsx,
          startY: lsy,
          endX: lex,
          endY: ley,
          color: colorArrayToHex(annot.color, '#000000'),
          strokeColor: colorArrayToHex(annot.color, '#000000'),
          fillColor: extraColors.ic || undefined,
          // Zonder /BS en /Border: 1 (specificatie), niet de 0 van pdf.js.
          lineWidth: lijnBreedteUitBestand(extraColors, annot, 2),
          borderStyle: mapBorderStyle(annot, extraColors),
          startHead: startHead,
          endHead: endHead,
          // Ours carry the size the appearance was drawn with; 12 for others.
          headSize: extraColors.opsHeadSize || 12,
          // Gesloten punt zonder /IC uit een ander programma: hol.
          ...(pijlKopVullingUitBestand(extraColors) === false ? { headFill: false } : {}),
        });
      }
      break;

    case 'Ink':
      // Freehand drawing
      if (annot.inkLists && annot.inkLists.length > 0) {
        const strokes = annot.inkLists.map(list => {
          const points = [];
          for (let i = 0; i + 1 < list.length; i += 2) {
            const [x, y] = convertPoint(list[i], list[i + 1]);
            points.push({ x, y });
          }
          return points;
        });
        return createAnnotation({
          ...baseProps,
          type: 'draw',
          ...inkPathFromStrokes(strokes),
          color: colorArrayToHex(annot.color, '#000000'),
          strokeColor: colorArrayToHex(annot.color, '#000000'),
          lineWidth: extraColors.borderWidth ?? annot.borderStyle?.width ?? 2,
          borderStyle: mapBorderStyle(annot, extraColors),
          // Drukgevoelige inkt (#385): alleen als de druk bij de punten past.
          ...inktUitBestand(extraColors, strokes[0].length),
        });
      }
      break;

    case 'PolyLine':
      if (annot.vertices && annot.vertices.length >= 4) {
        const plPoints = [];
        for (let i = 0; i < annot.vertices.length; i += 2) {
          const [plx, ply] = convertPoint(annot.vertices[i], annot.vertices[i + 1]);
          plPoints.push({ x: plx, y: ply });
        }

        // Textbox leader: PolyLine with our custom OPS_Subtype linked via IRT.
        // Anchor (first vertex) is recomputed at render time; keep knee + tip.
        if (extraColors.opsSubtype === 'textboxLeader' && plPoints.length >= 3 &&
            extraColors.irtRectKey) {
          // LE entry: ['/None', '/Circle' or '/OpenArrow' etc.]
          const le = annot.lineEndings || [];
          // The line endings of the text box's own (#1349): /LE with
          // /OPS_LineHeads and /OPS_HeadSize. Without those it is a leader of
          // before: a closed head, or the round end ('circle').
          const koppen = leiderKoppenUitBestand(le, extraColors.opsLineHeads, extraColors.opsHeadSize,
            { tak: !!extraColors.opsLeaderAnchor });
          const endStyle = (!koppen && le[1] === 'Circle') ? 'circle' : 'arrow';
          return {
            __textboxLeader: true,
            page: pageNum,
            irtRectKey: extraColors.irtRectKey,
            irtId: extraColors.irtId || annot.inReplyTo,
            ...(koppen ? { koppen } : {}),
            leader: {
              id: extraColors.opsLeaderId || (Date.now().toString(36) + Math.random().toString(36).substr(2, 6)),
              ...(extraColors.opsLeaderAnchor && { anchorNode: extraColors.opsLeaderAnchor }),
              kneeX: plPoints[1].x,
              kneeY: plPoints[1].y,
              tipX: plPoints[plPoints.length - 1].x,
              tipY: plPoints[plPoints.length - 1].y,
              endStyle,
            },
          };
        }

        // Check if this is an angle measurement
        if (extraColors.opsSubtype === 'measureAngle' && plPoints.length >= 3) {
          const point1 = plPoints[0];
          const vertex = plPoints[1];
          const point2 = plPoints[2];
          const a1 = Math.atan2(point1.y - vertex.y, point1.x - vertex.x);
          const a2 = Math.atan2(point2.y - vertex.y, point2.x - vertex.x);
          let angleDeg = (a2 - a1) * (180 / Math.PI);
          if (angleDeg < 0) angleDeg += 360;
          if (angleDeg > 180) angleDeg = 360 - angleDeg;
          return createAnnotation({
            ...baseProps,
            type: 'measureAngle',
            point1, vertex, point2,
            arcRadius: extraColors.opsArcRadius || 30,
            measureValue: angleDeg,
            measureText: angleDeg.toFixed(1) + '\u00B0',
            color: colorArrayToHex(annot.color, '#ff0000'),
            strokeColor: colorArrayToHex(annot.color, '#ff0000'),
            lineWidth: extraColors.borderWidth ?? annot.borderStyle?.width ?? 1,
            borderStyle: mapBorderStyle(annot, extraColors),
          });
        }

        // Check if this is a perimeter measurement (use pdf.js IT + colorMap fallback)
        const isMeasurePerim = extraColors.opsSubtype === 'measurePerimeter' ||
                               extraColors.intent === 'PolyLineDimension' ||
                               extraColors.hasMeasure ||
                               annot.it === 'PolyLineDimension';
        if (isMeasurePerim) {
          let mpText = (annot.contentsObj && annot.contentsObj.str) || annot.contents || baseProps.subject || '';
          // Een eigen schaal uit /Measure; een schaal die de saver alleen voor
          // andere programma's schreef (OPS_ScaleInherited) volgt de pagina.
          const mpEigenSchaal = extraColors.measureScale && !extraColors.opsScaleInherited;
          if (!mpText) {
            const perim = calculatePerimeter(plPoints, pageNum);
            mpText = mpEigenSchaal
              ? formatMeasurement({ value: perim.pixels * extraColors.measureScale, unit: extraColors.measureUnit || 'mm' })
              : formatMeasurement(perim);
          }
          const mpProps = {
            ...baseProps,
            type: 'measurePerimeter',
            points: plPoints,
            color: colorArrayToHex(annot.color, '#ff0000'),
            strokeColor: colorArrayToHex(annot.color, '#ff0000'),
            lineWidth: lijnBreedteUitBestand(extraColors, annot, 1),
            borderStyle: mapBorderStyle(annot, extraColors),
            measureText: mpText,
          };
          if (extraColors.opsVervangendeMeettekst) {
            mpProps.measureText = extraColors.opsVervangendeMeettekst;
            mpProps._meettekstHersteld = true;
          }
          Object.assign(mpProps, labelUitBestand(extraColors.opsLabelOffset, plPoints, convertPoint));
          // Read line endings from PDF LE array
          const mpLe = annot.lineEndings || [];
          if (mpLe.length >= 2) {
            const mapHead = (h) => {
              switch (h) {
                case 'OpenArrow': return 'open';
                case 'ClosedArrow': return 'closed';
                case 'Diamond': return 'diamond';
                case 'Circle': return 'circle';
                case 'Square': return 'square';
                case 'Slash': return 'slash';
                case 'Butt': return 'butt';
                case 'ROpenArrow': return 'openReversed';
                case 'RClosedArrow': return 'closedReversed';
                default: return 'none';
              }
            };
            mpProps.startHead = mapHead(mpLe[0]);
            mpProps.endHead = mapHead(mpLe[1]);
          }
          // Puntmaat, en holle punten bij een omtrekmaat uit een ander programma.
          Object.assign(mpProps, meetlijnKoppenUitBestand(extraColors, mpProps.lineWidth));
          if (mpEigenSchaal) {
            mpProps.measureScale = extraColors.measureScale;
            mpProps.measureUnit = extraColors.measureUnit || 'mm';
            if (extraColors.measurePrecision !== undefined) {
              mpProps.measurePrecision = extraColors.measurePrecision;
            }
          }
          // /Measure also carries an inherited unit. Expose its saved value in
          // Properties, but keep measureScale unset so it still follows the page.
          const mpMeasurement = calculatePerimeter(plPoints, pageNum, extraColors);
          mpProps.measureUnit = mpMeasurement.unit;
          mpProps.measureValue = mpMeasurement.value;
          mpProps.measurePixels = mpMeasurement.pixels;
          if (extraColors.opsPrecision != null) mpProps.measurePrecision = extraColors.opsPrecision;
          // Diepte (#311) en andere eigen sleutels van een maat.
          Object.assign(mpProps, plattegrondUitExtra(extraColors, convertPoint));
          return createAnnotation(mpProps);
        }

        // Check if this is a curved (spline) arrow — issue #267. Rebuild from
        // the clicked control points (OPS_Points) so it reloads as editable.
        if (extraColors.opsSubtype === 'splineArrow' && extraColors.opsPoints && extraColors.opsPoints.length >= 4) {
          const saPts = [];
          for (let i = 0; i < extraColors.opsPoints.length; i += 2) {
            const [sx, sy] = convertPoint(extraColors.opsPoints[i], extraColors.opsPoints[i + 1]);
            saPts.push({ x: sx, y: sy });
          }
          const saLe = annot.lineEndings || [];
          return createAnnotation({
            ...baseProps,
            type: 'splineArrow',
            points: saPts,
            color: colorArrayToHex(annot.color, '#000000'),
            strokeColor: colorArrayToHex(annot.color, '#000000'),
            lineWidth: extraColors.borderWidth ?? annot.borderStyle?.width ?? 2,
            borderStyle: mapBorderStyle(annot, extraColors),
            ...(saLe.length >= 2 || extraColors.opsLineHeads
              ? koppenUitBestand(saLe, extraColors.opsLineHeads)
              : { startHead: 'none', endHead: 'open' }),
            headSize: extraColors.opsHeadSize || 8,
          });
        }

        // Check if this is a spline
        if (extraColors.opsSubtype === 'spline' && extraColors.opsPoints && extraColors.opsPoints.length >= 6) {
          const splineControlPts = [];
          for (let i = 0; i < extraColors.opsPoints.length; i += 2) {
            const [sx, sy] = convertPoint(extraColors.opsPoints[i], extraColors.opsPoints[i + 1]);
            splineControlPts.push({ x: sx, y: sy });
          }
          // Een opgeslagen spline komt terug als kromme polylijn (#1321):
          // dezelfde vorm, en bewerkbaar.
          return createAnnotation(splineAlsPolylijn({
            ...baseProps,
            type: 'spline',
            controlPoints: splineControlPts,
            color: colorArrayToHex(annot.color, '#000000'),
            strokeColor: colorArrayToHex(annot.color, '#000000'),
            lineWidth: extraColors.borderWidth ?? annot.borderStyle?.width ?? 1,
            borderStyle: mapBorderStyle(annot, extraColors),
          }));
        }

        // Boog (#619): de saver schrijft /Vertices als benadering en de echte
        // boog in eigen sleutels. Zonder deze tak kwam hij terug als polylijn.
        if (extraColors.opsSubtype === 'arc') {
          const boog = boogUitBestand(extraColors, plPoints, convertPoint, viewport);
          if (boog) {
            return createAnnotation({
              ...baseProps,
              type: 'arc',
              ...boog,
              color: colorArrayToHex(annot.color, '#000000'),
              strokeColor: colorArrayToHex(annot.color, '#000000'),
              lineWidth: extraColors.borderWidth ?? annot.borderStyle?.width ?? 1,
              borderStyle: mapBorderStyle(annot, extraColors),
            });
          }
        }

        // Krommen (#1169): /Vertices is het vlakgemaakte pad; de knopen en
        // stuurpunten staan in eigen sleutels. Zonder die sleutels (een
        // bestand van een ander programma) blijft het de polylijn door
        // /Vertices, zoals voorheen.
        const plKrommen = extraColors.opsCurveNodes && extraColors.opsCurves
          ? krommenUitPdf({ nodes: extraColors.opsCurveNodes, curves: extraColors.opsCurves,
            vertices: Array.from(annot.vertices), closed: false, convertPoint })
          : null;

        return createAnnotation({
          ...baseProps,
          type: 'polyline',
          points: plKrommen ? plKrommen.points : plPoints,
          ...(plKrommen ? { curves: plKrommen.curves } : {}),
          color: colorArrayToHex(annot.color, '#000000'),
          strokeColor: colorArrayToHex(annot.color, '#000000'),
          lineWidth: extraColors.borderWidth ?? annot.borderStyle?.width ?? 2,
          borderStyle: mapBorderStyle(annot, extraColors)
        });
      }
      break;

    case 'Polygon':
      // /Path (PDF 2.0) in plaats van /Vertices (#1598).
      if (!annot.vertices?.length && extraColors.padVertices) annot = { ...annot, vertices: extraColors.padVertices };
      if (annot.vertices && annot.vertices.length >= 6) {
        // Calculate bounding box and points in viewport coordinates
        let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
        const polyPoints = [];
        for (let i = 0; i < annot.vertices.length; i += 2) {
          const [pvx, pvy] = convertPoint(annot.vertices[i], annot.vertices[i + 1]);
          polyPoints.push({ x: pvx, y: pvy });
          minX = Math.min(minX, pvx);
          maxX = Math.max(maxX, pvx);
          minY = Math.min(minY, pvy);
          maxY = Math.max(maxY, pvy);
        }

        // Systeemraster: /Polygon waarvan de /Vertices de CONTOUR zelf zijn —
        // herstel als bewerkbaar raster. Het raster wordt bij het renderen
        // opnieuw uit contour + parameters afgeleid; een verplaatsing in een
        // ander programma zit al in de vertices verwerkt.
        if (extraColors.opsSubtype === 'systeemraster' && polyPoints.length >= 3) {
          const sgColor = colorArrayToHex(annot.color, '#000000');
          // Boogsegmenten + systeem (plafond: panelen/randprofiel) via de
          // pure vertaalhelper; muteert polyPoints (arc/bulge per node).
          const sgSystem = systeemFromOps(polyPoints, {
            arcFlags: extraColors.sgArcFlags,
            arcBulges: extraColors.sgArcBulges,
            sysType: extraColors.sgSysType,
            edgeProfiel: extraColors.sgEdgeProfiel,
            panelsJson: extraColors.sgPanelsJson,
            edgesJson: extraColors.sgEdgesJson,
          });
          // Systeemtype: meegereisd snapshot bijregistreren (bestaand lokaal
          // type met hetzelfde id wint) en de instance eraan koppelen.
          let sgTypeId;
          const sgTypeDef = systeemTypeFromJson(extraColors.sgTypeDefJson);
          if (sgTypeDef) ensureSysteemType(sgTypeDef);
          if (extraColors.sgTypeId || sgTypeDef) {
            sgTypeId = extraColors.sgTypeId || sgTypeDef.id;
          }
          const sgResolvedType = sgTypeId ? getSysteemTypeById(sgTypeId) : null;
          return createAnnotation({
            ...baseProps,
            type: 'systeemraster',
            points: polyPoints,
            system: sgSystem,
            sparingen: sparingenFromJson(extraColors.sgSparingenJson),
            systeemTypeId: sgTypeId,
            // Koppelingen van extensies (#574); ongeldige items vallen weg.
            extensionLinks: linksUitJson(extraColors.sgExtLinksJson),
            // Met een gevonden type is het TYPE leidend (#567): geen verzonnen
            // CEILING voor een type zonder predefined type.
            ifcPredefinedType: ifcPredefinedNaLaden({
              typeDef: sgResolvedType,
              bewaard: extraColors.opsIfcPredefined,
              sysType: sgSystem.type,
            }),
            x: minX, y: minY, width: maxX - minX, height: maxY - minY,
            // Terugval op 2000 alleen voor een raster ZONDER type; bij een
            // type bepaalt het type de maat (#567: geen verzonnen maat).
            plaatBreedteMm: extraColors.sgPlaatBreedteMm ?? (sgTypeId ? undefined : 2000),
            plaatHoogteMm: extraColors.sgPlaatHoogteMm ?? (sgTypeId ? undefined : 2000),
            originXMm: extraColors.sgOriginXMm ?? 0,
            originYMm: extraColors.sgOriginYMm ?? 0,
            equalizeX: extraColors.sgEqualizeX === true,
            equalizeY: extraColors.sgEqualizeY === true,
            randConditie: extraColors.sgRandConditie === 'minmaat' ? 'minmaat' : 'tonen',
            minRandMm: extraColors.sgMinRandMm ?? 300,
            rasterHoek: extraColors.sgRasterHoek ?? 0,
            tagTonen: extraColors.sgTagTonen !== false,
            tagFontSize: extraColors.sgTagFontSize ?? 10,
            ifcCategory: sgResolvedType?.ifcCategory
              || ifcCategoryForAnnotationType('systeemraster'),
            color: sgColor,
            strokeColor: sgColor,
            lineWidth: extraColors.sgLineWidth ?? extraColors.borderWidth ?? 1,
          });
        }

        // Betonbalk: /Polygon (omtrek in /Vertices) met ons OPS-lijnstuk —
        // herstel als bewerkbare balk. De band wordt bij het renderen opnieuw
        // uit start/eind + breedte afgeleid (incl. verse inter-balk-joins).
        // Verplaatst in een ander programma? Dan wijkt de actuele /Rect af
        // van OPS_BbRect en schuift het lijnstuk exact mee (zelfde patroon
        // als de stavenreeks). LEGACY: de eerste vorm sloeg een
        // hartlijn-polyline op (OPS_Hartlijn, mogelijk > 2 punten) — die
        // wordt gesplitst in losse tweepunts-balken (extra exemplaren via
        // __extraAnnotations, door de loader mee-gepusht). Ontbreken de
        // keys, dan valt dit blok stil en laadt hij als gewone polygon.
        const bbGeomSrc = (Array.isArray(extraColors.bbGeom) && extraColors.bbGeom.length === 4)
          ? extraColors.bbGeom
          : (Array.isArray(extraColors.bbHartlijn) && extraColors.bbHartlijn.length >= 4)
            ? extraColors.bbHartlijn
            : null;
        if (extraColors.opsSubtype === 'betonbalk' && bbGeomSrc) {
          let bbDx = 0, bbDy = 0;
          const bbSavedRect = extraColors.bbRect;
          if (Array.isArray(bbSavedRect) && bbSavedRect.length === 4 && Array.isArray(annot.rect)) {
            // PDF-ruimte: verschuiving van de linkeronderhoek.
            bbDx = annot.rect[0] - bbSavedRect[0];
            bbDy = annot.rect[1] - bbSavedRect[1];
          }
          const bbPts = [];
          for (let i = 0; i + 1 < bbGeomSrc.length; i += 2) {
            const [bx, by] = convertPoint(bbGeomSrc[i] + bbDx, bbGeomSrc[i + 1] + bbDy);
            bbPts.push({ x: bx, y: by });
          }
          if (bbPts.length < 2) break;
          const bbColor = colorArrayToHex(annot.color, '#000000');
          const bbShared = {
            type: 'betonbalk',
            breedteMm: extraColors.bbBreedteMm ?? 300,
            hoogteMm: extraColors.bbHoogteMm ?? 400,
            lijnstijl: extraColors.bbLijnstijl === 'gestippeld' ? 'gestippeld' : 'doorgetrokken',
            // Hartlijn: alleen een EXPLICIETE OPS-waarde 1 zet hem aan.
            // Oude exemplaren zonder sleutel volgen de nieuwe default (uit) —
            // consistent met nieuw getekende balken in dezelfde tekening.
            toonHartlijn: extraColors.bbHartlijnTonen === true,
            tagTonen: extraColors.bbTagTonen === true,
            ...(extraColors.bbTagTekst ? { tagTekst: extraColors.bbTagTekst } : {}),
            tagOffsetX: extraColors.bbTagDx ?? 0,
            tagOffsetY: extraColors.bbTagDy ?? 0,
            ifcCategory: ifcCategoryForAnnotationType('betonbalk'),
            color: bbColor,
            strokeColor: bbColor,
            lineWidth: extraColors.bbLineWidth ?? extraColors.borderWidth ?? 1,
          };
          const bbFirst = createAnnotation({
            ...baseProps,
            ...bbShared,
            startX: bbPts[0].x, startY: bbPts[0].y,
            endX: bbPts[1].x, endY: bbPts[1].y,
          });
          // Legacy meerpunts-hartlijn → elk vervolg-segment een eigen balk.
          if (bbPts.length > 2) {
            bbFirst.__extraAnnotations = [];
            for (let i = 1; i < bbPts.length - 1; i++) {
              bbFirst.__extraAnnotations.push(createAnnotation({
                ...baseProps,
                ...bbShared,
                startX: bbPts[i].x, startY: bbPts[i].y,
                endX: bbPts[i + 1].x, endY: bbPts[i + 1].y,
              }));
            }
          }
          return bbFirst;
        }

        // Check if this is a filled-area annotation (our private subtype).
        if (extraColors.opsSubtype === 'filledArea') {
          // Re-attach arc/bulge metadata to the outer points so rendering and
          // hit-testing reproduce the original curves.
          if (extraColors.opsArcFlags && extraColors.opsArcFlags.length === polyPoints.length) {
            for (let i = 0; i < polyPoints.length; i++) {
              if (extraColors.opsArcFlags[i]) {
                polyPoints[i].arc = true;
                polyPoints[i].bulge = (extraColors.opsArcBulges && extraColors.opsArcBulges[i] != null)
                  ? extraColors.opsArcBulges[i]
                  : 0.3;
              }
            }
          }
          const faProps = {
            ...baseProps,
            type: 'filledArea',
            points: polyPoints,
            color: colorArrayToHex(annot.color, '#000000'),
            strokeColor: colorArrayToHex(annot.color, '#000000'),
            fillColor: extraColors.ic || null,
            lineWidth: extraColors.borderWidth ?? annot.borderStyle?.width ?? 1,
            borderStyle: mapBorderStyle(annot, extraColors),
            x: minX, y: minY,
            width: maxX - minX, height: maxY - minY,
            ...hatchUitExtra(extraColors),
          };
          if (extraColors.holes && extraColors.holes.length > 0) {
            const holeArcFlags = extraColors.opsHoleArcFlags || [];
            const holeArcBulges = extraColors.opsHoleArcBulges || [];
            faProps.holes = extraColors.holes.map((hole, hi) => {
              const flags = holeArcFlags[hi];
              const bulges = holeArcBulges[hi];
              return hole.map((pt, pi) => {
                const [hx, hy] = convertPoint(pt.x, pt.y);
                const out = { x: hx, y: hy };
                if (flags && flags[pi]) {
                  out.arc = true;
                  out.bulge = (bulges && bulges[pi] != null) ? bulges[pi] : 0.3;
                }
                return out;
              });
            });
          }
          if (faProps.holes) {
            // Het omhullende vak over ALLE ringen: een tweede deel kan naast
            // de buitenring liggen en viel anders buiten het vak (#457).
            const grens = vlakOmhullende(faProps.points, faProps.holes);
            if (grens) {
              faProps.x = grens.minX;
              faProps.y = grens.minY;
              faProps.width = grens.maxX - grens.minX;
              faProps.height = grens.maxY - grens.minY;
            }
          }
          Object.assign(faProps, randloosUitExtra(extraColors)); // zonder rand (#431)
          return createAnnotation(faProps);
        }

        // Check if this is an area measurement (use pdf.js IT + colorMap fallback)
        const isMeasureArea = extraColors.opsSubtype === 'measureArea' ||
                              extraColors.intent === 'PolygonDimension' ||
                              (extraColors.hasMeasure && !extraColors.opsSubtype) ||
                              annot.it === 'PolygonDimension';
        if (isMeasureArea) {
          // Extra ringen uit onze eigen /OPS_Holes (PDF- naar app-coordinaten).
          const maHoles = (extraColors.holes && extraColors.holes.length > 0)
            ? extraColors.holes.map(hole => hole.map(pt => {
                const [hx, hy] = convertPoint(pt.x, pt.y);
                return { x: hx, y: hy };
              }))
            : null;
          let maText = (annot.contentsObj && annot.contentsObj.str) || annot.contents || baseProps.subject || '';
          // Eigen schaal uit /Measure, niet de schaal van de pagina die de
          // saver alleen voor andere programma's schreef (OPS_ScaleInherited).
          // Een eigen meetvlak rekent in de lengte-eenheid van /X; /A staat
          // daar in de eenheid van het label (mm → m², dimension-measure.js).
          const maEigenSchaal = extraColors.measureScale && !extraColors.opsScaleInherited;
          const maGelezenSchaal = extraColors.measureScale
            ? vlakSchaalUitMeasure(extraColors.measureScale, extraColors.measureUnit,
              extraColors.opsSubtype === 'measureArea' && extraColors.measureUnit
                ? `${extraColors.measureUnit}²` : extraColors.measureAreaUnit)
            : null;
          const maSchaal = maEigenSchaal ? maGelezenSchaal : null;
          // Ook met opgeslagen tekst hebben hoeveelheden de numerieke waarde
          // nodig (#1287). /Measure bewaart de schaal op deze plek, ook als de
          // pagina/het schaalgebied pas later laadt. Een geërfde schaal wordt
          // daarbij geen eigen schaal: latere kalibratie blijft mogelijk.
          const maArea = calculateArea(polyPoints, maHoles || undefined, pageNum);
          const maMeting = maGelezenSchaal?.measureScale > 0
            ? { value: maArea.pixels * maGelezenSchaal.measureScale ** 2, unit: maGelezenSchaal.measureUnit }
            : maArea;
          // Weergave-eenheid van de oppervlakte (#1129): de eigen sleutel van
          // de app (OPS_AreaUnit), anders /A van een ander programma als dat
          // een eenheid van alleen oppervlakte is (schaal in voet, /A in acres).
          const maAEenheid = oppervlakteEenheid(extraColors.measureAreaUnit);
          const maVlakEenheid = oppervlakteEenheid(extraColors.opsAreaUnit)
            || (maAEenheid && isAlleenOppervlakte(maAEenheid) ? maAEenheid : null);
          const maPrecision = extraColors.opsPrecision ?? extraColors.measureAreaPrecision ?? extraColors.measurePrecision;
          if (!maText) {
            // Zonder opgeslagen tekst zelf rekenen - inclusief de extra ringen,
            // anders staat er de oppervlakte van alleen de buitenring (#457).
            maText = vlakTekst({ measureAreaUnit: maVlakEenheid, measurePrecision: maPrecision }, maMeting);
          }
          const maProps = {
            ...baseProps,
            type: 'measureArea',
            points: polyPoints,
            color: colorArrayToHex(annot.color, '#ff0000'),
            strokeColor: colorArrayToHex(annot.color, '#ff0000'),
            fillColor: extraColors.ic || 'none',
            lineWidth: extraColors.borderWidth ?? annot.borderStyle?.width ?? 1,
            borderStyle: mapBorderStyle(annot, extraColors),
            measureText: maText,
            measureValue: maMeting.value,
            measureUnit: maMeting.unit,
            // Arcering terug uit de eigen sleutels; zonder dit verliest een
            // gearceerd meetvlak zijn arcering bij de volgende save.
            ...hatchUitExtra(extraColors),
          };
          if (extraColors.opsVervangendeMeettekst) {
            maProps.measureText = extraColors.opsVervangendeMeettekst;
            maProps._meettekstHersteld = true;
          }
          Object.assign(maProps, labelUitBestand(extraColors.opsLabelOffset, polyPoints, convertPoint));
          if (maSchaal) {
            // De schaal uit /X staat in de eenheid van /X; het meetvlak rekent
            // hem in de lengte-eenheid van measureUnit (#536). Die twee laten
            // kloppen, ook bij /X in mm en /A in m² of /X in voet + inch.
            Object.assign(maProps, maSchaal);
          }
          // De precisie is van het label, ook als het vlak de documentschaal volgt (#1443).
          if (maPrecision !== undefined) maProps.measurePrecision = maPrecision;
          if (maHoles) maProps.holes = maHoles;
          if (maVlakEenheid) maProps.measureAreaUnit = maVlakEenheid;
          Object.assign(maProps, randloosUitExtra(extraColors)); // zonder rand (#431)
          // Ruimtevlak van een plattegrond: verborgen label, zaadpunt en naam.
          Object.assign(maProps, plattegrondUitExtra(extraColors, convertPoint));
          if (maProps.opsRuimteNaam && !maProps.measureName) maProps.measureName = maProps.opsRuimteNaam;
          return createAnnotation(maProps);
        }

        // Determine type from OPS_Subtype custom key (this app's own marker,
        // set when the annotation was created here) — or, for a /Polygon
        // authored elsewhere (another editor) with a real /BE cloud border
        // effect and no OPS_Subtype, fall back to extraColors.borderCloudy
        // (read from /BE in color-extraction.js) so it still renders as a
        // cloud instead of a plain straight-edged polygon. Square already
        // does this same borderCloudy fallback above.
        // Een eigen veelhoek met wolkrand (#1334) blijft een veelhoek.
        const polyType = extraColors.opsSubtype === 'cloudPolyline' ? 'cloudPolyline'
                       : extraColors.opsSubtype === 'polygon' ? 'polygon'
                       : extraColors.opsSubtype === 'cloud' ? 'cloud'
                       : extraColors.borderCloudy ? 'cloud'
                       : 'polygon';

        // Gedraaide veelhoek of wolk (#619): /Vertices zijn de gedraaide
        // hoekpunten en /OPS_Rotation de hoek. Het model houdt de ongedraaide
        // vorm met de hoek ernaast, zoals het scherm hem tekent (zie
        // saver/vorm-draaiing.js). Een vrije wolk draait de app niet.
        // Een veelhoek die een ander programma draaide (#1330): de punten
        // staan na metGeometrieTransform al gedraaid, de hoek komt in het
        // eigenschappenpaneel (met de klok mee op het scherm).
        const vreemdeHoek = Number.isFinite(extraColors.vreemdeHoek)
          ? ((Math.round(-extraColors.vreemdeHoek * 100) / 100 % 360) + 360) % 360 : 0;
        const polyRotatie = polyType !== 'cloudPolyline' && (extraColors.rotation || vreemdeHoek)
          ? (extraColors.rotation || vreemdeHoek) : 0;
        // Krommen (#1169): /Vertices is het vlakgemaakte pad; de knopen en
        // stuurpunten staan in eigen sleutels. De knopen nemen de plaats in
        // van de punten uit /Vertices; de rest van deze tak (draaiing, vak)
        // rekent er net zo mee. Zonder die sleutels: zoals voorheen.
        let polyKrommen = polyType === 'polygon' && extraColors.opsCurveNodes && extraColors.opsCurves
          ? krommenUitPdf({ nodes: extraColors.opsCurveNodes, curves: extraColors.opsCurves,
            vertices: Array.from(annot.vertices), closed: true, convertPoint })
          : null;
        if (polyKrommen) {
          polyPoints.splice(0, polyPoints.length, ...polyKrommen.points);
          minX = Math.min(...polyPoints.map((p) => p.x)); maxX = Math.max(...polyPoints.map((p) => p.x));
          minY = Math.min(...polyPoints.map((p) => p.y)); maxY = Math.max(...polyPoints.map((p) => p.y));
          polyKrommen = polyKrommen.curves;
        }
        if (polyRotatie) {
          const terug = ontdraaiVorm(polyPoints, polyRotatie);
          polyPoints.splice(0, polyPoints.length, ...terug);
          minX = Math.min(...terug.map((p) => p.x)); maxX = Math.max(...terug.map((p) => p.x));
          minY = Math.min(...terug.map((p) => p.y)); maxY = Math.max(...terug.map((p) => p.y));
          // De stuurpunten staan relatief aan hun knoop: alleen terugdraaien.
          if (polyKrommen) polyKrommen = rotateCurves(polyKrommen, -polyRotatie);
        }

        const polyProps = {
          ...baseProps,
          type: polyType,
          x: minX,
          y: minY,
          width: maxX - minX,
          height: maxY - minY,
          sides: polyKrommen ? polyPoints.length : Math.floor(annot.vertices.length / 2),
          // Preserve the real vertices so a generic /Polygon renders its actual
          // shape instead of a regular N-gon synthesised from the bounding box
          // (issue #286). cloud/cloudPolyline already relied on these points.
          points: polyPoints,
          ...(polyKrommen ? { curves: polyKrommen } : {}),
          color: colorArrayToHex(annot.color, '#000000'),
          strokeColor: colorArrayToHex(annot.color, '#000000'),
          fillColor: extraColors.ic || null,
          lineWidth: extraColors.borderWidth ?? annot.borderStyle?.width ?? 2,
          borderStyle: mapBorderStyle(annot, extraColors),
          ...(extraColors.cloudIntensity !== undefined ? { cloudIntensity: extraColors.cloudIntensity } : {}),
          ...(polyType === 'polygon' && extraColors.borderCloudy ? { borderEffect: 'cloudy' } : {}),
          ...(extraColors.opsCloudArc ? { cloudArcSize: extraColors.opsCloudArc } : {}),
          ...(polyRotatie ? { rotation: polyRotatie } : {}),
        };
        Object.assign(polyProps, randloosUitExtra(extraColors)); // zonder rand (#431)
        Object.assign(polyProps, wolkStreek(extraColors, polyProps.color)); // #1598
        // Arcering (#621); een vrije wolk biedt het paneel niet aan.
        if (polyType !== 'cloudPolyline') Object.assign(polyProps, vormHatchUitExtra(extraColors, polyProps.color));

        // Rechthoekige wolk: het vak terug, de punten weg (#434). Een wolk
        // tekent en raakt op zijn vak, dus punten die niets meer zeggen dan
        // dat vak horen niet in het model — anders schrijft de opslag na een
        // maatwijziging de oude punten terug. /Vertices van vóór #434 zijn
        // bovendien de INGESCHREVEN zeshoek van het vak: die maakte de wolk
        // elke rondgang 13,4 % smaller. Alleen bij onze eigen sleutel: alleen
        // deze app schreef die zeshoek; een echte zeshoek uit een ander
        // programma blijft zoals hij is.
        if (polyType === 'cloud') {
          const vak = wolkVakUitHoeken(polyPoints)
            || (extraColors.opsSubtype === 'cloud' ? wolkVakUitZeshoek(polyPoints) : null);
          if (vak) {
            Object.assign(polyProps, vak, { sides: 4 });
            delete polyProps.points;
          }
        }

        return createAnnotation(polyProps);
      }
      break;

    case 'Text': {
      // Sticky note annotation
      const [txtVx, txtVy] = convertPoint(rect[0], rect[3]);

      // Normalize PDF /Name to lowercase internal icon name
      const pdfNameToIcon = {
        'Comment': 'comment', 'Note': 'note', 'Help': 'help',
        'Insert': 'insert', 'Key': 'key', 'NewParagraph': 'newparagraph',
        'Paragraph': 'paragraph', 'Check': 'check', 'Circle': 'circle',
        'Cross': 'cross', 'Star': 'star'
      };
      const rawName = annot.name || 'Comment';
      const iconName = pdfNameToIcon[rawName] || rawName.toLowerCase();

      return createAnnotation({
        ...baseProps,
        type: 'comment',
        x: txtVx,
        y: txtVy,
        width: extraColors.icoonMaat || 24,
        height: extraColors.icoonMaat || 24,
        // De appearance uit het bestand geeft de maat (#1636).
        ...(extraColors.notitie ? notitieMaat(viewport.transform, extraColors.notitie) : {}),
        text: (annot.contentsObj && annot.contentsObj.str) || annot.contents || '',
        color: colorArrayToHex(annot.color, '#FFFF00'),
        fillColor: colorArrayToHex(annot.color, '#FFFF00'),
        icon: iconName,
        popupOpen: annot.open || false,
        // Draaiing van het pictogram: eigen sleutel /OPS_Rotation (#619).
        ...(extraColors.rotation ? { rotation: extraColors.rotation } : {}),
      });
    }

    case 'FileAttachment': {
      // Bijlage-annotatie (#376): pictogram met een ingesloten bestand. Het
      // bestand zelf las color-extraction.js met pdf-lib (extraColors.bijlage).
      const vak = convertRect(rect);
      const bijlage = extraColors.bijlage || null;
      const bestand = bijlage?.bestand || {};
      return createAnnotation({
        ...baseProps,
        type: 'fileAttachment',
        x: vak.x,
        y: vak.y,
        width: vak.width || 24,
        height: vak.height || 24,
        text: (annot.contentsObj && annot.contentsObj.str) || annot.contents || '',
        color: colorArrayToHex(annot.color, '#2B579A'),
        icon: bijlage?.icoon || bijlageIcoonUitPdf(annot.name),
        attachment: {
          key: bestand.key || null,
          name: bestand.naam || annot.file?.filename || 'attachment',
          description: bestand.beschrijving || annot.file?.description || '',
          mime: bestand.mime || null,
          size: bestand.grootte ?? null,
          createdAt: bestand.aangemaakt || null,
          modifiedAt: bestand.gewijzigd || null,
          relationship: bestand.relatie || null,
          external: !!bestand.extern,
          // Terugval als de inhoud (nog) niet via pdf-lib gelezen is: pdf.js
          // levert hem op dit id (getAttachmentContent).
          pdfjsId: annot.fileId || null,
        },
      });
    }

    case 'FreeText': {
      // Extract font size, font family, bold/italic, and text color
      let fontSize = 14;
      let fontSizeFromPdf = false;
      let textColor = '#000000';
      let fontFamily = null;
      let fontBold = false;
      let fontItalic = false;

      if (annot.defaultAppearanceData) {
        if (annot.defaultAppearanceData.fontSize) { fontSize = annot.defaultAppearanceData.fontSize; fontSizeFromPdf = true; }
        if (annot.defaultAppearanceData.fontColor) {
          textColor = colorArrayToHex(annot.defaultAppearanceData.fontColor, '#000000');
        }
        if (annot.defaultAppearanceData.fontName) {
          const fontInfo = mapPdfFontName(annot.defaultAppearanceData.fontName);
          if (fontInfo) {
            fontFamily = fontInfo.family;
            if (fontInfo.bold) fontBold = true;
            if (fontInfo.italic) fontItalic = true;
          }
        }
      }
      if (!fontFamily && annot.defaultAppearance) {
        // Parse DA string "/FontRef size Tf"
        const fontMatch = annot.defaultAppearance.match(/\/([^\s]+)\s+[\d.]+\s+Tf/);
        if (fontMatch) {
          const fontInfo = mapPdfFontName(fontMatch[1]);
          if (fontInfo) {
            fontFamily = fontInfo.family;
            if (fontInfo.bold) fontBold = true;
            if (fontInfo.italic) fontItalic = true;
          }
        }
        if (!annot.defaultAppearanceData) {
          const sizeMatch = annot.defaultAppearance.match(/(\d+(?:\.\d+)?)\s+Tf/);
          if (sizeMatch) { fontSize = parseFloat(sizeMatch[1]); fontSizeFromPdf = true; }
          const colorMatch = annot.defaultAppearance.match(/([\d.]+)\s+([\d.]+)\s+([\d.]+)\s+rg/);
          if (colorMatch) {
            textColor = colorArrayToHex([parseFloat(colorMatch[1]), parseFloat(colorMatch[2]), parseFloat(colorMatch[3])], '#000000');
          }
        }
      }
      // Use font info from pdf-lib if available (more accurate - resolves reference names like "F8")
      if (extraColors.fontFamily) fontFamily = extraColors.fontFamily;
      if (extraColors.fontBold) fontBold = true;
      if (extraColors.fontItalic) fontItalic = true;
      // Use DS font-size as fallback if DA didn't provide one
      if (!fontSizeFromPdf && extraColors.dsFontSize) fontSize = extraColors.dsFontSize;
      // Onderstreept/doorgehaald: /RC beschrijft de tekst zelf en wint, /DS
      // geldt voor het hele vak (#619).
      let fontUnderline = extraColors.fontUnderline ?? extraColors.dsUnderline ?? false;
      let fontStrikethrough = extraColors.fontStrikethrough ?? extraColors.dsStrikethrough ?? false;
      // Uitlijning uit /Q (#619); zonder /Q links, de standaard van de app.
      // Zonder /Q telt text-align uit /DS: daar zetten sommige programma's hem.
      const textAlign = extraColors.q !== undefined ? { 1: 'center', 2: 'right' }[extraColors.q]
        : { center: 'center', right: 'right' }[extraColors.dsTextAlign];
      // Verticale uitlijning: de eigen sleutel, anders text-valign uit /DS.
      const textVAlign = extraColors.textVAlign
        || { middle: 'middle', bottom: 'bottom' }[extraColors.dsTextVAlign];

      // /Contents draagt de getypte tekst (met witregels, zonder de
      // afbrekingen van de appearance); de appearance-regels zijn de
      // terugval. Ook de WinAnsi-vervangtekens van de appearance wijzen
      // /Contents als bron aan. Zie tekstvak-tekst.js.
      const appearanceTekst = annot.textContent ? annot.textContent.join('\n') : '';
      let text = kiesTekstvakTekst({
        appearanceTekst,
        contents: annot.contentsObj?.str || annot.contents || '',
      });
      if (!text.trim() && annot.richText?.str) {
        text = annot.richText.str.trimEnd();
      }
      // The text colour is in /DS. pdf.js takes it from the appearance: the
      // fill colour in effect at the first text. In a box without text that
      // is the background, and with coloured runs the colour of the first
      // run. So /DS decides for a file of the app, and for any appearance
      // that shows no text.
      if (extraColors.dsKleur && (extraColors.opsRotationKey || !appearanceTekst.trim())) {
        textColor = extraColors.dsKleur;
      }
      // Inline opmaak uit /RC: alleen als de platte tekst (op witruimte na)
      // overeenkomt met Contents — anders zijn de runs niet te vertrouwen.
      let textRuns;
      if (Array.isArray(extraColors.textRuns) && extraColors.textRuns.length) {
        const rcText = extraColors.textRuns.map(l => l.map(r => r.text).join('')).join('\n');
        // Strip ALL whitespace rather than collapsing it to one space: /Contents
        // is often the authoring tool's own hand-wrapped plain-text fallback,
        // which can hard-wrap mid-word with a hyphen ("on-\nsite") where /RC's
        // unwrapped rich text has none ("on-site"). Collapsing left that lone
        // wrap-space mismatched and silently discarded otherwise-valid runs
        // (losing bold/italic/underline for the whole annotation) over a
        // difference that isn't a real content difference.
        const norm = (s) => String(s).replace(/\s+/g, '');
        if (norm(rcText) === norm(text)) {
          // Zelfde voorloopwit-regel als de platte tekst (tekstvak-tekst.js).
          textRuns = runsZonderInspringing(extraColors.textRuns, appearanceTekst);
          text = textRuns.map(l => l.map(r => r.text).join('')).join('\n');
        }
      }

      // For FreeText annotations, annot.color (C entry) is the background/fill color per PDF spec
      // Border color: the app's own key (/OPS_BorderColor, in files of
      // earlier versions /IC; both in extraColors.ic), else what the
      // appearance strokes with, else the colour in /DA (see
      // ../tekstvak-interop.js). The own key only counts while the appearance
      // still strokes the box or the callout line in that colour: another
      // editor rebuilds the appearance from /DA and leaves the key as it
      // was, also in files from before /OPS_APSum.
      const eigenRandkleur = extraColors.ic && extraColors.apRandVoorTekst
        && extraColors.ic.toLowerCase() !== extraColors.apRandVoorTekst.toLowerCase() ? null : extraColors.ic;
      let borderColor = eigenRandkleur || extraColors.apStrokeColor || extraColors.daLijnkleur || '#000000';
      if (borderColor === '#000000' && annot.borderColor) {
        borderColor = colorArrayToHex(annot.borderColor, '#000000');
      }

      // Fill/background color = the FreeText /C entry. Use pdf-lib's view
      // (extraColors.cColor — set ONLY when /C is actually present): pdf.js's
      // annot.color DEFAULTS to black when /C is absent, which would paint a
      // no-fill textbox black on reopen. We deliberately do NOT fall back to
      // annot.backgroundColor — pdf.js reports a default WHITE there, which
      // would turn a transparent textbox into an opaque white box that hides
      // whatever is behind it. No /C ⇒ no fill (transparent).
      // No /C, but the appearance of ANOTHER program fills its box (#1348):
      // that is the background every other viewer shows. Not for our own
      // files (/OPS_Rotation): those write /C whenever there is a fill.
      const bgColor = extraColors.cColor || (!extraColors.opsRotationKey ? extraColors.apFillColor : null) || null;

      // Randstijl zoals bij de andere vormen: het streeppatroon /BS /D
      // onderscheidt gestippeld ([2 4]) van gestreept ([3 4]); alleen /S /D
      // zou een gestippeld tekstvak als gestreept heropenen.
      const borderStyle = mapBorderStyle(annot, extraColors);
      // Zonder rand (#431): /W is 0, de lijndikte-instelling (die ook de
      // binnenmarge van het tekstvak bepaalt) staat in de eigen sleutel.
      const zonderRand = randloosUitExtra(extraColors);
      const borderWidth = zonderRand ? zonderRand.lineWidth
        : extraColors.borderWidth !== undefined ? extraColors.borderWidth : (annot.borderStyle?.width || 1);
      // Tekstinzet uit /DS (randdikte + marge + 1, zie inzetUitDsMarge); zonder
      // marge blijft het de app-regel (randdikte).
      const dsInzet = extraColors.dsMargin != null ? inzetUitDsMarge(borderWidth, extraColors.dsMargin) : undefined;

      // Weergaverotatie en doosmaat: zie tekstvak-rotatie.js.
      const ftRotation = tekstvakRotatie({
        extra: extraColors,
        annotRotatie: annot.rotation,
        paginaRotatie: viewport.rotation,
        noRotate: !!(annot.annotationFlags & 16), // Bit 5: NoRotate
      });
      // pdf.js doesn't expose calloutLine; use pdf-lib extracted CL from extraColors
      const calloutLine = extraColors.calloutLine || annot.calloutLine;
      const intent = extraColors.intent || annot.it;
      const isCallout = intent === 'FreeTextCallout' && calloutLine?.length >= 4;

      // Rotation-aware viewport rect — its width/height already account for the
      // page /Rotate (they SWAP vs the raw PDF Rect on 90/270 pages).
      // Wolkrand (#1342): de /Rect van een tekstvak bevat ook de bogen; /RD
      // zegt hoeveel, het vak ligt daarbinnen (een callout leest /RD hieronder).
      const ftRect = !isCallout && extraColors.borderCloudy ? rectBinnenRd(annot.rect, extraColors.rectDiff) : annot.rect;
      const ftRectVp = convertRect(ftRect);
      // De /Rect van een callout bevat ook de aanhaallijn (zie tekstvakMaat).
      const ftMaat = tekstvakMaat({ rotatie: ftRotation, extra: extraColors, rect: ftRect, rectVp: ftRectVp, callout: !!isCallout });
      const ftWidth = ftMaat.width;
      let ftHeight = ftMaat.height;
      // Position: center of the Rect (bounding box center = rotated textbox center)
      const cx = ftRectVp.x + ftRectVp.width / 2;
      const cy = ftRectVp.y + ftRectVp.height / 2;
      const ftX = cx - ftWidth / 2;
      const ftY = cy - ftHeight / 2;

      if (isCallout) {
        // For callouts, Rect may include the leader line. Use /RD to get the actual text box.
        // RD = [left, bottom, right, top] insets from Rect to text box
        let coX = ftX, coY = ftY, coW = ftWidth, coH = ftHeight;
        const rd = extraColors.rectDiff;
        if (rd && rd[0] !== null) {
          // A round box is drawn larger than the text box /RD gives (#1637).
          const rdVp = convertRect(extraColors.apVak || [rect[0] + rd[0], rect[1] + rd[1], rect[2] - rd[2], rect[3] - rd[3]]);
          coX = rdVp.x;
          coY = rdVp.y;
          coW = rdVp.width;
          coH = rdVp.height;
          // A turned callout: /RD gives the bounding box of the turned text
          // box. The model carries the box before turning, about the same
          // centre; without this a box turned a quarter came back with width
          // and height swapped, and swapped again on every save.
          if (ftRotation !== 0) {
            const coMaat = tekstvakMaat({ rotatie: ftRotation, extra: extraColors, rectVp: rdVp });
            if (coMaat.width > 0 && coMaat.height > 0) {
              coW = coMaat.width;
              coH = coMaat.height;
              coX = rdVp.x + rdVp.width / 2 - coW / 2;
              coY = rdVp.y + rdVp.height / 2 - coH / 2;
            }
          }
        }
        // Some authoring tools bake a Rect/RD box a little too tight for the
        // annotation's own Contents. Other editors paint the file's own baked
        // appearance stream regardless, so the shortfall never shows there;
        // we reconstruct the layout from Contents/DA and drawTextboxContent
        // silently drops lines past the box height — grow down to fit instead
        // of truncating text other editors show in full.
        // A box without text has nothing to grow for (#1637).
        const coNeededH = !text ? 0 : computeTextboxContentHeight({
          text, textRuns, width: coW, fontSize,
          lineSpacing: extraColors.lineSpacing, lineWidth: borderWidth, textPadding: dsInzet,
          fontFamily: fontFamily || 'Arial'
        });
        // An implausible /DS line-height (e.g. 4pt text with 18.4pt) is fitted
        // into the authored box instead of growing the box over the drawing.
        const coPas = pasRegelafstandAanDoos({
          lineSpacing: extraColors.lineSpacing, fontSize, boxHeight: coH,
          padding: dsInzet ?? borderWidth ?? 0, neededHeight: coNeededH, tolerantie: dsInzet != null ? tolerantieVoorDsInzet(dsInzet, fontSize, extraColors.lineSpacing) : 0,
        });
        coH = coPas.height;
        // Callout stroke color: the border colour worked out above.
        const coStrokeColor = borderColor;
        // Fill color: C entry is the background for FreeText. No /C and no
        // filled box in the appearance: no fill, as every viewer shows it.
        const coFillColor = bgColor;
        // Convert callout line points to viewport coordinates
        const [clArrowVx, clArrowVy] = convertPoint(calloutLine[0], calloutLine[1]);
        let clKneeVx, clKneeVy, clArmVx, clArmVy;
        if (calloutLine.length >= 6) {
          [clKneeVx, clKneeVy] = convertPoint(calloutLine[2], calloutLine[3]);
          [clArmVx, clArmVy] = convertPoint(calloutLine[4], calloutLine[5]);
        } else {
          clKneeVx = clArrowVx; clKneeVy = clArrowVy;
          [clArmVx, clArmVy] = convertPoint(calloutLine[2], calloutLine[3]);
        }
        return createAnnotation({
          ...baseProps,
          type: 'callout',
          x: coX,
          y: coY,
          width: coW,
          height: coH,
          rotation: ftRotation,
          text: text,
          ...(textRuns ? { textRuns } : {}),
          color: coStrokeColor,
          strokeColor: coStrokeColor,
          fillColor: coFillColor,
          textColor: textColor,
          fontSize: fontSize,
          borderStyle: borderStyle,
          lineWidth: borderWidth,
          // Binnenmarge uit /DS; zonder die opgave blijft het de randdikte.
          textPadding: dsInzet,
          fontFamily: fontFamily || 'Arial',
          fontBold: fontBold,
          fontItalic: fontItalic,
          lineSpacing: coPas.lineSpacing || undefined,
          fontUnderline: fontUnderline,
          fontStrikethrough: fontStrikethrough,
          ...(textAlign ? { textAlign } : {}),
          // Verticale uitlijning: de callout tekent en bewaart hem net als een tekstvak.
          ...(textVAlign ? { textVAlign } : {}),
          arrowX: clArrowVx,
          arrowY: clArrowVy,
          kneeX: clKneeVx,
          kneeY: clKneeVy,
          armOriginX: clArmVx,
          armOriginY: clArmVy,
          // Ronde aanhaallijn: restore curved leader when the private key is set.
          ...(extraColors.opsLeaderStyle === 'curved' ? { leaderStyle: 'curved' } : {}),
          ...(extraColors.opsLeaderSide ? { leaderSide: extraColors.opsLeaderSide } : {}),
          // Koppen (#612): /LE (de punt) en /OPS_LineHeads (beide), kopgrootte.
          ...calloutKoppenUitBestand(extraColors.calloutLE, extraColors.opsLineHeads, { eigenBestand: !!extraColors.opsRotationKey }),
          // Another program: as large as its appearance draws the head.
          ...(extraColors.opsHeadSize > 0 ? { headSize: extraColors.opsHeadSize }
            : extraColors.apKopmaat > 0 ? { headSize: extraColors.apKopmaat } : {}),
          ...(extraColors.boxShape ? { boxShape: extraColors.boxShape } : {}),
          ...(extraColors.borderCloudy ? {
            borderEffect: 'cloudy',
            ...(extraColors.cloudIntensity !== undefined ? { cloudIntensity: extraColors.cloudIntensity } : {}),
            ...(extraColors.opsCloudArc ? { cloudArcSize: extraColors.opsCloudArc } : {}),
          } : {}),
          ...zonderRand,
        });
      }

      // Typemachine-tekst (/IT /FreeTextTypewriter): het vak is precies zo
      // breed als de tekst en breekt niet af, alleen op een harde
      // regelovergang (noWrap, zie layoutTextboxLines). Dat is een waarneming
      // aan zulke bestanden, geen regel uit de PDF-specificatie. Een fractie
      // verschil in de tekstmeting liet hem anders naar twee regels groeien.
      // De specificatie spelt de waarde FreeTextTypeWriter, veel producers
      // FreeTextTypewriter: beide tellen.
      const typemachine = /^FreeTextTypewriter$/i.test(intent || '');

      // Same grow-to-fit as the callout branch above: don't silently drop
      // lines other editors show in full just because the authored Rect is tight.
      const ftNeededH = computeTextboxContentHeight({
        text, textRuns, width: ftWidth, fontSize,
        lineSpacing: extraColors.lineSpacing, lineWidth: borderWidth, textPadding: dsInzet,
        fontFamily: fontFamily || 'Arial',
        ...(typemachine ? { noWrap: true } : {}),
      });
      const ftPas = pasRegelafstandAanDoos({
        lineSpacing: extraColors.lineSpacing, fontSize, boxHeight: ftHeight,
        padding: dsInzet ?? borderWidth ?? 0, neededHeight: ftNeededH, tolerantie: dsInzet != null ? tolerantieVoorDsInzet(dsInzet, fontSize, extraColors.lineSpacing) : 0,
      });
      ftHeight = ftPas.height;

      const _tbAnn = createAnnotation({
        ...baseProps,
        type: 'textbox',
        x: ftX,
        y: ftY,
        width: ftWidth,
        height: ftHeight,
        rotation: ftRotation,
        ...(extraColors.boxShape ? { boxShape: extraColors.boxShape } : {}),
        ...(textVAlign ? { textVAlign } : {}),
        text: text,
        ...(textRuns ? { textRuns } : {}),
        color: borderColor,
        strokeColor: borderColor,
        fillColor: bgColor,
        textColor: textColor,
        fontSize: fontSize,
        borderStyle: borderStyle,
        lineWidth: borderWidth,
        // Binnenmarge uit /DS; zonder die opgave blijft het de randdikte.
        textPadding: dsInzet,
        fontFamily: fontFamily || 'Arial',
        fontBold: fontBold,
        fontItalic: fontItalic,
        lineSpacing: ftPas.lineSpacing || undefined,
        fontUnderline: fontUnderline,
        fontStrikethrough: fontStrikethrough,
        ...(textAlign ? { textAlign } : {}),
        ...(typemachine ? { noWrap: true } : {}),
        ...(extraColors.borderCloudy ? {
          borderEffect: 'cloudy',
          ...(extraColors.cloudIntensity !== undefined ? { cloudIntensity: extraColors.cloudIntensity } : {}),
          // Eigen booggrootte (#1342).
          ...(extraColors.opsCloudArc ? { cloudArcSize: extraColors.opsCloudArc } : {}),
        } : {}),
        ...zonderRand,
      });
      // Stash raw PDF Rect so loader can resolve IRT-linked leader PolyLines.
      // Cleared by loader after leader-attach pass.
      try {
        if (annot.rect && annot.rect.length >= 4) {
          _tbAnn._pdfRectKey = `${annot.rect[0]},${annot.rect[1]},${annot.rect[2]},${annot.rect[3]}`;
        }
      } catch (_) {}
      return _tbAnn;
    }

    case 'Stamp': {
      // Vectorknipsel dat de app zelf opsloeg: weer een verplaatsbaar object,
      // op de plek van de /Rect. De converter rekent die om naar de weergave-
      // ruimte, dus ook op een gedraaid blad klopt de maat.
      const knipsel = knipselUitExtra(extraColors, heeftKnipselBron);
      if (knipsel) {
        const kr = convertRect(annot.rect);
        return createAnnotation({
          ...baseProps,
          type: 'vectorSnippet',
          x: kr.x, y: kr.y, width: kr.width, height: kr.height,
          ...knipsel,
        });
      }

      // Stavenreeks (wapeningsstaven-reeks): een /Stamp met onze eigen
      // OPS_SR*-parameters. De reekslijn komt uit OPS_SRGeom; alle overige
      // geometrie (poten, punten, label) wordt bij het renderen opnieuw
      // afgeleid uit die twee punten.
      //
      // VERPLAATST IN EEN ANDERE EDITOR: zo'n editor verschuift alleen /Rect
      // (en laat onze custom keys staan). Door de actuele /Rect te vergelijken
      // met de /Rect die WIJ schreven (OPS_SRRect) kennen we de verschuiving
      // exact en passen we die op de reekslijn toe.
      //
      // Ontbreken de custom keys — bijvoorbeeld omdat een andere editor de
      // annotatie herschreef — dan valt dit blok stil en wordt het gewoon een
      // stamp die zijn appearance toont. Nooit crashen.
      if (extraColors.opsSubtype === 'stavenreeks' && Array.isArray(extraColors.srGeom)) {
        const g = extraColors.srGeom;
        let dx = 0, dy = 0;
        const savedRect = extraColors.srRect;
        if (Array.isArray(savedRect) && savedRect.length === 4 && Array.isArray(annot.rect)) {
          // PDF-ruimte: verschuiving van de linkeronderhoek.
          dx = annot.rect[0] - savedRect[0];
          dy = annot.rect[1] - savedRect[1];
        }
        const [srSX, srSY] = convertPoint(g[0] + dx, g[1] + dy);
        const [srEX, srEY] = convertPoint(g[2] + dx, g[3] + dy);
        const srColor = colorArrayToHex(annot.color, '#000000');
        return createAnnotation({
          ...baseProps,
          type: 'stavenreeks',
          startX: srSX, startY: srSY,
          endX: srEX, endY: srEY,
          count: extraColors.srCount ?? 3,
          diameter: extraColors.srDiameter ?? 12,
          barLengthMm: extraColors.srBarLengthMm ?? 0,
          barMark: extraColors.srBarMark || '',
          steelGrade: extraColors.srSteelGrade || '',
          legDir: extraColors.srLegDir || 'down-left',
          legLength: extraColors.srLegLength ?? STAVENREEKS_DEFAULTS.legLength,
          lineTail: extraColors.srLineTail ?? STAVENREEKS_DEFAULTS.lineTail,
          fontSize: extraColors.srFontSize ?? STAVENREEKS_DEFAULTS.fontSize,
          labelSide: extraColors.srLabelSide === 'start' ? 'start' : 'end',
          ifcCategory: ifcCategoryForAnnotationType('stavenreeks'),
          color: srColor,
          strokeColor: srColor,
          lineWidth: extraColors.srLineWidth ?? 1,
        });
      }

      // Image stamp - extracted from PDF structure via pdf-lib
      const stRect = convertRect(annot.rect);
      let x = stRect.x;
      let y = stRect.y;
      let w = stRect.width;
      let h = stRect.height;

      const gevondenBeeld = findImageEntryForAnnotation(stampImageMap, annot, 'stamp');
      // Een tekststempel van de app: de uitsnede van de weergave is geen bron.
      // A dynamic stamp (#629) draws itself from template + values; an image
      // in its appearance belongs to the template, it is not the source.
      const dynStamp = extraColors.opsDynamicStamp || null;
      const eigenTekst = dynStamp
        ? { stampText: dynamicStampText(dynStamp) || dynStamp.template.name }
        : eigenTekststempel({
          stampName: extraColors.stampName, opsStampText: extraColors.opsStampText,
          beeldBron: gevondenBeeld ? (gevondenBeeld.source === 'render' ? 'render' : 'pdf') : null,
        });
      const stampImgEntry = eigenTekst ? null : gevondenBeeld;
      const dataUrl = stampImgEntry?.dataUrl ?? null;
      // Pixelruimte van de bitmap; zie de saver en stempel-geometrie.js.
      let stImageSpace = stampImgEntry?.space;

      // Vak en draaiing (stempel-geometrie.js): stempelGeometrie leest hoe
      // elke lezer de stempel tekent, kiesStempelWeergave wat de app daarvan
      // toont (zoals getekend, behalve een oude /OPS_Rotation en oude
      // schermafdrukken op een gedraaid blad). Een
      // uitsnede van de weergave (source 'render') ligt al zoals op het
      // scherm en vult de /Rect; alleen een oude /OPS_Rotation draait hem nog.
      const opsRotatie = Number.isFinite(extraColors.rotation) ? extraColors.rotation : undefined;
      let stWeergave = null;
      let stGeometrie = null;
      if (stampImgEntry?.source !== 'render' && (eigenTekst || stampImgEntry)) {
        stGeometrie = stempelGeometrie({
          rect: annot.rect,
          paginaRotatie: viewport.rotation || 0,
          ap: extraColors.stempelAp,
          soort: eigenTekst ? 'tekst' : 'beeld',
          crop: eigenTekst ? null : {
            left: extraColors.cropLeft, top: extraColors.cropTop,
            right: extraColors.cropRight, bottom: extraColors.cropBottom,
          },
        });
        stWeergave = kiesStempelWeergave({
          geometrie: stGeometrie, paginaRotatie: viewport.rotation || 0,
          opsRotation: opsRotatie, matrixHoek: extraColors.matrixAngle, rect: annot.rect,
        });
      }

      let stRotation = 0;
      if (stampImgEntry?.source === 'render') {
        stRotation = opsRotatie ? Math.round(opsRotatie) : 0;
      } else if (stWeergave) {
        if (stWeergave.vak === 'ap') {
          const schaal = viewport.scale || 1;
          const [mx, my] = convertPoint(stGeometrie.midden.x, stGeometrie.midden.y);
          w = stGeometrie.breedte * schaal;
          h = stGeometrie.hoogte * schaal;
          x = mx - w / 2;
          y = my - h / 2;
        }
        stRotation = stWeergave.rotation;
        // De pixels liggen rechtop in dit vak: 'visual'. De saver schrijft
        // ze zo terug dat elke lezer ze toont zoals de app.
        if (stampImgEntry) stImageSpace = 'visual';
      } else {
        // Geen eenduidig vak in de appearance: zoals altijd (een oude
        // /OPS_Rotation, anders /Matrix verrekend met de pagina-/Rotate).
        stRotation = oudeStempelDraaiing({
          opsRotation: opsRotatie, matrixHoek: extraColors.matrixAngle, paginaRotatie: viewport.rotation || 0,
        });
      }

      // Reverse-map PDF standard names back to app stamp names
      const pdfToAppName = {
        'Approved': 'Approved', 'NotApproved': 'Rejected', 'Draft': 'Draft',
        'Confidential': 'Confidential', 'Final': 'Final', 'ForComment': 'For Review',
        'Expired': 'Void', 'AsIs': 'As Is', 'Experimental': 'Revised'
      };
      const pdfName = extraColors.stampPdfName || '';
      const appStampName = extraColors.stampName || pdfToAppName[pdfName] || pdfName || 'Draft';
      const stampText = eigenTekst?.stampText || annot.subject || annot.contentsObj?.str || annot.contents || appStampName.toUpperCase();
      // Een teruggezette tekststempel tekent zijn kleur zelf: uit /C, anders
      // die van de ingebouwde stempel.
      const stampColor = eigenTekst
        ? tekststempelKleur({ cKleur: annot.color ? colorArrayToHex(annot.color, null) : null, stampName: appStampName })
        : (baseProps.color || '#ef4444');

      const stampProps = {
        ...baseProps,
        type: 'stamp',
        x, y, width: w, height: h,
        stampName: appStampName,
        stampText: stampText,
        stampColor: stampColor,
        color: stampColor,
        strokeColor: stampColor,
        rotation: stRotation,
        // Pixelruimte van de geëxtraheerde bitmap ('pdf' of 'visual') — de
        // saver kiest daarop of hij pagina-/Rotate-compensatie schrijft.
        apImageSpace: stImageSpace
      };

      if (dynStamp) {
        stampProps.dynamicStamp = dynStamp;
        applyDynamicStampToAnnotation(stampProps);
      }

      // IFC-classificatie van symboolstempels (NEN 1414 e.d.). Voorkeur:
      // de opgeslagen OPS-sleutels; oudere bestanden zonder die sleutels
      // worden via symbool-id of stempelnaam alsnog geclassificeerd.
      if (extraColors.opsSymbolId) stampProps.symbolId = extraColors.opsSymbolId;
      const nenStampInfo = nenIfcForStamp(extraColors.opsSymbolId, appStampName);
      stampProps.ifcCategory = extraColors.opsIfcCategory || nenStampInfo?.ifcCategory || undefined;
      stampProps.ifcPredefinedType = extraColors.opsIfcPredefined || nenStampInfo?.ifcPredefinedType || undefined;

      // Attach AP stream image if available
      if (dataUrl) {
        const imageId = generateImageId();
        const img = new Image();
        img.src = dataUrl;
        imageCache.set(imageId, img);
        stampProps.imageId = imageId;
        stampProps.imageData = dataUrl;
        stampProps.originalWidth = w;
        stampProps.originalHeight = h;
        stampProps.lockAspectRatio = true;
        // Non-destructive crop round-trip (issue #212). Always present (0 =
        // no crop) so property-change undo snapshots contain the keys.
        stampProps.cropLeft = extraColors.cropLeft || 0;
        stampProps.cropTop = extraColors.cropTop || 0;
        stampProps.cropRight = extraColors.cropRight || 0;
        stampProps.cropBottom = extraColors.cropBottom || 0;
        // Word-style adjustments round-trip (grayscale / brightness / contrast).
        if (extraColors.grayscale) stampProps.grayscale = true;
        if (extraColors.brightness !== undefined) stampProps.brightness = extraColors.brightness;
        if (extraColors.contrast !== undefined) stampProps.contrast = extraColors.contrast;
      }

      // LINKED image: remember the source path and refresh the bitmap from
      // disk (async, silent — the embedded version stays as fallback when
      // the file is gone).
      if (extraColors.opsLinkedPath) {
        stampProps.linkedPath = extraColors.opsLinkedPath;
      }
      // Colour tint of an image compare-overlay. The extracted bitmap is the
      // untinted original (the tint lives as a Multiply fill in the AP
      // stream), so restoring the property re-applies the tint editably.
      if (extraColors.opsTintColor) {
        stampProps.tintColor = extraColors.opsTintColor;
      }
      // Stamps the app saved from an IMAGE annotation (Name 'Image', bitmap
      // embedded) round-trip back to type 'image' so the image properties
      // (size, aspect lock, linked file) stay editable after reopen.
      if (dataUrl && (pdfName === 'Image' || stampProps.linkedPath)) {
        stampProps.type = 'image';
      }
      const _stampAnn = createAnnotation(stampProps);
      if (_stampAnn?.linkedPath) {
        import('../../annotations/image-drop.js')
          .then(m => m.refreshLinkedImage(_stampAnn, { silent: true }))
          .catch(() => {});
      }
      return _stampAnn;
    }
  }

  return null;
}
