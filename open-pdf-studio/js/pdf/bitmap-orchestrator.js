// bitmap-orchestrator.js
//
// Thin wrapper that reads viewport state and triggers async fills for the
// current view. Delegates the actual work:
//   - whole-page raster -> ensureBitmap() in page-bitmap-cache.js
//   - visible-region high-zoom augment -> invoke('render_pdf_page_region')
//     + tile-cache.js
//
// When a bitmap/tile arrives, we write it onto the viewport singleton and
// set viewport.dirty = true so the RAF loop in pdf-viewport.js paints it.
//
// Concurrency: each function bumps a module-private generation counter on
// entry. After every await we re-check that our generation is still current
// before mutating viewport state, so a slower in-flight request can't
// overwrite a newer one (e.g. zoom-in while a previous render is pending).

import { viewport } from './pdf-viewport.js';
import { computeZoomBucket, ensureBitmap, ensureExactBitmap, ensurePreviewBitmap, getBestAvailableBitmap } from './page-bitmap-cache.js';
import { tileCacheFindCovering, tileCacheGet, tileCacheSet } from './tile-cache.js';
import { tileCoversViewport, tileCoversWithMargin, visiblePdfRegion } from './tile-coverage.js';
import { rectNaarPagina, viewportGeometrie } from './weergave-rotatie.js';
import { state } from '../core/state.js';
import { sharpenPageRgba } from './render-sharpen-pref.js';
import { thinLinesOn } from './thin-lines.js';
import {
    ensureProgressiveBitmapForCurrentView,
    isExtremePage,
    isHeavyPage,
} from './progressive-render.js';
import { createInflightKeyGate } from './inflight-key-gate.js';
import { RENDER_PRIORITY, isRenderCancelled } from './render-queue.js';
import {
    needsVisibleTile,
    prewarmCoveragePlan,
    prewarmTileRenderScale,
    tileNeedsExactRender,
    tileRenderScaleForZoom,
    tileSupportsZoom,
} from './tile-render-policy.js';


// PDFium / browser canvas axis limit. Above this, we cap the whole-page
// bitmap resolution and rely on the tile augment for crispness in the
// visible region.
const MAX_BITMAP_AXIS_PX = 4096;

// Tile region buffer: extend the visible region by this fraction on each
// side, and snap region origin to a grid of this step. Small pans within
// the buffer stay cache-hits.
const TILE_BUFFER_FRACTION = 0.25;

// A tile on screen is replaced in the background when it leaves less than this
// fraction of the visible region free on any side (see margeOk). Well below
// TILE_BUFFER_FRACTION, so a fresh tile always satisfies it.
const TILE_MIN_MARGE = 0.1;

// Where the view is: zoom, offset and rotation. If it differs when a tile
// lands from when the tile was requested, the user has panned on.
function viewHandtekening() {
    return `${viewport.zoom}|${Math.round(viewport.offsetX)}|${Math.round(viewport.offsetY)}|${viewport.rotation || 0}|${viewport.viewRotation || 0}`;
}

let _bitmapGen = 0;
const _tileRequests = createInflightKeyGate();

// Tegels staan in de paginaruimte (na de eigen /Rotate en de paginarotatie).
// Het scherm kan die pagina gedraaid tonen (weergave draaien, #200): wat in
// beeld is, rekenen we daarom eerst in de weergaveruimte uit en draaien het
// dan terug naar de paginaruimte.
//
// Hypothetisch zichtbaar gebied bij `zoom`, gecentreerd op het huidige midden
// van het beeld (zo blijft gecentreerd inzoomen een cache-hit).
function zichtbaarBijZoom(zoom, cssW, cssH) {
    const g = viewportGeometrie(viewport);
    const midU = (cssW / 2 - viewport.offsetX) / viewport.zoom;
    const midV = (cssH / 2 - viewport.offsetY) / viewport.zoom;
    const visW = Math.min(g.schermBreedte, cssW / zoom);
    const visH = Math.min(g.schermHoogte, cssH / zoom);
    const visU = Math.max(0, Math.min(g.schermBreedte - visW, midU - visW / 2));
    const visV = Math.max(0, Math.min(g.schermHoogte - visH, midV - visH / 2));
    const r = rectNaarPagina({ x: visU, y: visV, width: visW, height: visH }, g.paginaBreedte, g.paginaHoogte, g.rotatie);
    return { x: r.x, y: r.y, w: r.width, h: r.height };
}

// Maat van de pagina in de paginaruimte (punten).
function paginaMaatPt() {
    const g = viewportGeometrie(viewport);
    return { w: g.paginaBreedte, h: g.paginaHoogte };
}

export async function ensureBitmapForCurrentView() {
    const myGen = ++_bitmapGen;
    const { filePath, pageNum, rotation, zoom } = viewport;
    const isCurrent = () => myGen === _bitmapGen && viewport.active && viewport.pageType === 'raster'
        && viewport.filePath === filePath && viewport.pageNum === pageNum
        && viewport.rotation === rotation && viewport.zoom === zoom;
    if (!viewport.active || !viewport.filePath || viewport.pageType !== 'raster') {
        viewport.currentBitmap = null;
        viewport.dirty = true;
        return;
    }

    // Additief pad: een ZWARE raster-pagina (grote content-stream) met de voorkeur
    // aan, vullen we progressief tegel-voor-tegel in i.p.v. één trage whole-page
    // render. Niet-zware pagina's of voorkeur uit → exact het bestaande pad hieronder.
    const dpr = window.devicePixelRatio || 1;
    const targetScale = viewport.zoom * dpr;
    const maxAxisPt = Math.max(viewport.pageW, viewport.pageH);
    if (maxAxisPt <= 0) {
        viewport.currentBitmap = null;
        viewport.dirty = true;
        return;
    }
    const capScale = MAX_BITMAP_AXIS_PX / maxAxisPt;

    const _prefOn = !!(state.preferences && state.preferences.progressiveRender);
    const _heavy = _prefOn ? await isHeavyPage(filePath, pageNum) : false;
    if (!isCurrent()) return;
    const _extreme = _heavy ? await isExtremePage(filePath, pageNum) : false;
    if (!isCurrent()) return;
    if (_prefOn && _heavy && (!_extreme || !needsVisibleTile(viewport.zoom, dpr, capScale))) {
        console.log(`[prog-guard] zware pagina p${viewport.pageNum} → progressief pad`);
        return ensureProgressiveBitmapForCurrentView();
    }

    if (_prefOn && _extreme) {
        const fallback = getBestAvailableBitmap(
            viewport.filePath,
            viewport.pageNum,
            viewport.rotation,
            computeZoomBucket(capScale),
        );
        if (fallback) {
            viewport.currentBitmap = fallback.bitmap;
            viewport.dirty = true;
        }
        return;
    }

    // Cap so PDFium never has to render above the 4096 px axis limit.
    const exactScale = Math.min(targetScale, capScale);
    const cappedBucket = computeZoomBucket(exactScale);
    // computeZoomBucket rounds UP to the next power of two, so near the cap the
    // bucket overshoots it: an A0 sheet (3370 pt) at 100% on a 2x screen has a
    // cap of 1.22 and would get bucket 2, a 6740 x 4768 px (128 MB) bitmap that
    // blocked the main thread for over a second, followed by a second render
    // at the cap. Above the cap the whole-page bitmap is only the backdrop of
    // the visible tile: render it once, at the exact capped scale.
    const useBucket = cappedBucket > capScale ? exactScale : cappedBucket;

    // Synchronous: show the best already-cached bitmap immediately. Handles
    // the "zoom-in while async render is in flight" case — we never blank
    // out the page while we wait for the higher bucket.
    const fallback = getBestAvailableBitmap(viewport.filePath, viewport.pageNum, viewport.rotation, useBucket);
    if (fallback) {
        viewport.currentBitmap = fallback.bitmap;
        viewport.dirty = true;
    }

    // First view (nothing of this page cached): a quick small render first,
    // so a page that is slow in PDFium does not sit white until the real one
    // lands (first-view-preview.js). Requested before the real render, at the
    // same priority, so the queue runs it first. Never replaces the sharp one.
    // The rule is loaded on demand (first views only) to keep the entry chunk
    // within its budget.
    let sharpShown = false;
    if (!fallback) {
        let firstViewPreviewScale = null;
        try { ({ firstViewPreviewScale } = await import('./first-view-preview.js')); } catch { /* no preview */ }
        if (!isCurrent()) return;
        const previewScale = firstViewPreviewScale && firstViewPreviewScale(viewport.pageW, viewport.pageH, useBucket);
        if (previewScale) {
            Promise.resolve(ensurePreviewBitmap(filePath, pageNum, rotation, previewScale)).then((preview) => {
                if (sharpShown || !isCurrent() || !preview || !preview.bitmap) return;
                viewport.currentBitmap = preview.bitmap;
                viewport.dirty = true;
            }, () => {});
        }
    }

    // Async: fetch the exact bucket. ensureBitmap dedups concurrent calls.
    const entry = await ensureBitmap(viewport.filePath, viewport.pageNum, viewport.rotation, useBucket);
    if (!isCurrent()) return;  // stale (newer zoom/page came in)
    if (entry && entry.bitmap) {
        sharpShown = true;
        viewport.currentBitmap = entry.bitmap;
        viewport.dirty = true;
    }

    // Sharpness settle: the bucket is rounded UP to the next power of 2, so
    // pdf-viewport.js's drawImage() almost always resamples this bitmap down
    // a little to fit the screen — soft text at any zoom that doesn't land
    // exactly on a bucket boundary. ensureBitmapForCurrentView() itself only
    // runs once zoom/pan has been still for a bit (see pdf-viewport.js's
    // _kickOrchestratorAfterZoom debounce), so this is already a "the user
    // stopped moving" event — safe to spend one more render getting the
    // EXACT resolution, without slowing down the zoom/pan itself. Skipped
    // when the bucket is already within 2% of exact (bucket boundaries,
    // e.g. 100%/200%/400% @ 2x DPR — nothing to upgrade).
    if (useBucket / exactScale > 1.02) {
        const exactEntry = await ensureExactBitmap(viewport.filePath, viewport.pageNum, viewport.rotation, exactScale);
        if (!isCurrent()) return;  // stale (newer zoom/page/pan came in)
        if (exactEntry && exactEntry.bitmap) {
            viewport.currentBitmap = exactEntry.bitmap;
            viewport.dirty = true;
        }
    }
}

// Rustvenster voor de pre-warm: direct na "prog klaar" begint de gebruiker
// vaak juist te zoomen/pannen. Elke prewarm-regio kost ~0,3-1,9 s scene-CPU
// aan de Rust-kant (gemeten op MV-03); vuurt hij meteen, dan staat het échte
// interactie-werk (eerste tegel van de nieuwe run, on-demand zoomtegel) in de
// rij achter de prewarm — precies het "venster hangt nog even na het tilen"-
// gevoel. Daarom: pas starten na PREWARM_CALM_MS ononderbroken rust
// (zoom/offset/canvasmaat stabiel én geen lopende progressieve run) en
// helemaal opgeven na PREWARM_GIVEUP_MS onrust — de on-demand-render dekt
// het dan alsnog.
const PREWARM_CALM_MS = 1200;
const PREWARM_GIVEUP_MS = 10000;

/**
 * Pre-warm van zoom-tegels (300%-pre-cache voor zware pagina's): rendert vast
 * de tegel(s) die het tegel-pad zou opvragen bij gecentreerd inzoomen naar
 * ~150% en ~300%, en zet ze in de tile-cache onder exact dezelfde sleutels als
 * ensureTileForCurrentView. Gecentreerd inzoomen is daarna direct scherp
 * (cache-hit); ver pannen valt terug op de normale on-demand-render.
 * Aangeroepen door het progressieve pad ná de eerste volledige render;
 * fire-and-forget, wacht eerst op een rustvenster (zie PREWARM_CALM_MS) en
 * stopt stil bij tab-/paginawissel of hervatte gebruikersinteractie.
 */
export async function prewarmZoomTiles(filePath, pageNum) {
    const canvas = document.getElementById('pdf-canvas');
    if (!canvas || !viewport.active || viewport.filePath !== filePath || viewport.pageNum !== pageNum) return;

    // View-handtekening: wijzigt zodra de gebruiker zoomt/pant of het venster
    // van maat verandert — de goedkoopste betrouwbare "interactie"-detector
    // op deze plek (geen extra event-listeners nodig).
    const viewSig = () =>
        `${viewport.zoom.toFixed(4)}|${Math.round(viewport.offsetX)}|${Math.round(viewport.offsetY)}|${canvas.width}x${canvas.height}`;
    const { progressiveRunActive } = await import('./progressive-render.js');

    const tWait0 = performance.now();
    let sig = viewSig();
    let calmSince = tWait0;
    for (;;) {
        await new Promise((r) => setTimeout(r, 200));
        if (!viewport.active || viewport.filePath !== filePath || viewport.pageNum !== pageNum) return;
        const s = viewSig();
        if (s !== sig || progressiveRunActive()) {
            sig = s;
            calmSince = performance.now();
        }
        if (performance.now() - calmSince >= PREWARM_CALM_MS) break;
        if (performance.now() - tWait0 > PREWARM_GIVEUP_MS) return; // druk gebleven — overslaan
    }

    const dpr = window.devicePixelRatio || 1;
    const cssW = canvas.width / dpr;
    const cssH = canvas.height / dpr;
    const maxAxisPt = Math.max(viewport.pageW, viewport.pageH);
    if (maxAxisPt <= 0 || cssW < 1 || cssH < 1) return;
    const capScale = MAX_BITMAP_AXIS_PX / maxAxisPt;

    // Gecentreerd zoomen houdt het midden van het beeld in beeld; daaromheen
    // ligt de toekomstige zichtregio (zie zichtbaarBijZoom).
    const pag = paginaMaatPt();
    // Lijnstand (Thin Lines, #595) bij de start: render, cache-sleutel en
    // regionMeta gebruiken dezelfde, ook als de gebruiker intussen wisselt.
    const thin = thinLinesOn();

    // Eén brede 150%-regio op 300%-resolutie dekt alle tussenliggende
    // zoomstanden in beide richtingen. Gebruik deze route zolang de bitmap
    // binnen de bestaande aslimiet past. De tweeregio-route hieronder blijft
    // de terugval voor bredere schermen totdat de vaste tegelmatrix gereed is.
    const coveragePlan = prewarmCoveragePlan({
        zooms: [1.5, 2, 3],
        devicePixelRatio: dpr,
    });
    if (coveragePlan && needsVisibleTile(coveragePlan.supportZoom, dpr, capScale)) {
        const zoom = coveragePlan.regionZoom;
        const vis = zichtbaarBijZoom(zoom, cssW, cssH);
        const bufW = vis.w * TILE_BUFFER_FRACTION;
        const bufH = vis.h * TILE_BUFFER_FRACTION;
        const region = {
            x: Math.max(0, vis.x - bufW),
            y: Math.max(0, vis.y - bufH),
            w: Math.min(pag.w, vis.w + 2 * bufW),
            h: Math.min(pag.h, vis.h + 2 * bufH),
        };
        const renderScale = coveragePlan.renderScale;
        const outputW = Math.ceil(region.w * renderScale);
        const outputH = Math.ceil(region.h * renderScale);

        if (outputW <= MAX_BITMAP_AXIS_PX && outputH <= MAX_BITMAP_AXIS_PX) {
            const zoomBucket = computeZoomBucket(renderScale);
            const stepX = pag.w * TILE_BUFFER_FRACTION;
            const stepY = pag.h * TILE_BUFFER_FRACTION;
            const regionBucket = `${Math.round(Math.floor(region.x / stepX) * stepX * 100)},${Math.round(Math.floor(region.y / stepY) * stepY * 100)}`;
            const covering = tileCacheFindCovering(filePath, pageNum, viewport.rotation, {
                regionXpt: region.x,
                regionYpt: region.y,
                regionWpt: region.w,
                regionHpt: region.h,
                requiredScale: renderScale,
            }, thin);
            if (covering) return;

            try {
                const { invokeTileRegion, perfMark } = await import('./progressive-render.js');
                const started = performance.now();
                const raw = await invokeTileRegion({
                    path: filePath,
                    pageIndex: pageNum - 1,
                    scale: renderScale,
                    rotation: viewport.rotation || 0,
                    regionXPt: region.x,
                    regionYPt: region.y,
                    regionWPt: region.w,
                    regionHPt: region.h,
                    thinLines: thin,
                    sharpen: true,
                }, { priority: RENDER_PRIORITY.PREFETCH });
                if (!viewport.active || viewport.filePath !== filePath || viewport.pageNum !== pageNum) return;
                const bytes = raw instanceof Uint8Array ? raw : new Uint8Array(raw);
                perfMark(`prewarm-coverage-invoke z=${zoom}-${coveragePlan.supportZoom} ${Math.round(performance.now() - started)}ms (${(bytes.length / 1048576).toFixed(1)}MB)`);
                if (bytes?.length > 8) {
                    const dv = new DataView(bytes.buffer, bytes.byteOffset, 8);
                    const w = dv.getUint32(0, true);
                    const h = dv.getUint32(4, true);
                    if (w * h * 4 === bytes.length - 8) {
                        const cacheStarted = performance.now();
                        const imageData = new ImageData(
                            sharpenPageRgba(new Uint8ClampedArray(bytes.buffer, bytes.byteOffset + 8, w * h * 4), w, h),
                            w,
                            h,
                        );
                        await tileCacheSet(filePath, pageNum, zoomBucket, viewport.rotation, regionBucket, imageData, {
                            regionXpt: region.x,
                            regionYpt: region.y,
                            regionWpt: region.w,
                            regionHpt: region.h,
                            zoom,
                            renderScale,
                            thinLines: thin,
                        });
                        perfMark(`prewarm-coverage-cacheSet ${w}x${h} ${Math.round(performance.now() - cacheStarted)}ms`);
                        console.log(`[tile-orch] prewarm coverage z=${zoom}-${coveragePlan.supportZoom} bucket=${zoomBucket} reg=${regionBucket} (${w}x${h})`);
                        return;
                    }
                }
            } catch (e) {
                if (isRenderCancelled(e)) return;
                console.warn('[tile-orch] prewarm coverage faalde:', e);
            }
        }
    }

    // 1.5 en 3.0 landen (met dpr ~1.25) in zoom-buckets 2 en 4 — dat dekt
    // inzoomen tot ruim 300%.
    for (const zoom of [1.5, 3.0]) {
        if (!needsVisibleTile(zoom, dpr, capScale)) continue;
        if (!viewport.active || viewport.filePath !== filePath || viewport.pageNum !== pageNum) return;
        // Gebruiker weer bezig (view gewijzigd of nieuwe progressieve run)?
        // Dan direct stoppen — de interactie-render heeft voorrang op de
        // speculatieve pre-warm.
        if (viewSig() !== sig || progressiveRunActive()) return;

        // Zelfde formule als ensureTileForCurrentView, met hypothetische zoom.
        const vis = zichtbaarBijZoom(zoom, cssW, cssH);
        const bufW = vis.w * TILE_BUFFER_FRACTION;
        const bufH = vis.h * TILE_BUFFER_FRACTION;
        const region = {
            x: Math.max(0, vis.x - bufW),
            y: Math.max(0, vis.y - bufH),
            w: Math.min(pag.w, vis.w + 2 * bufW),
            h: Math.min(pag.h, vis.h + 2 * bufH),
        };
        const stepX = pag.w * TILE_BUFFER_FRACTION;
        const stepY = pag.h * TILE_BUFFER_FRACTION;
        const regionBucket = `${Math.round(Math.floor(region.x / stepX) * stepX * 100)},${Math.round(Math.floor(region.y / stepY) * stepY * 100)}`;
        const zoomBucket = computeZoomBucket(zoom * dpr);
        // Interactive tiles use exact bounds, so also check their coverage
        // before scheduling a speculative render for the same view.
        const cached = tileCacheGet(filePath, pageNum, zoomBucket, viewport.rotation, regionBucket, thin)
            || tileCacheFindCovering(filePath, pageNum, viewport.rotation, {
                regionXpt: vis.x, regionYpt: vis.y, regionWpt: vis.w, regionHpt: vis.h, requiredScale: zoom * dpr,
            }, thin);
        if (cached && tileSupportsZoom(cached.regionMeta?.renderScale, zoom, dpr)) continue;

        // The 150% and 200% views often share one power-of-two bucket. Render
        // the wider 150%-region once at enough density for 200%, but only when
        // both zoom levels actually belong to the same bucket at this DPR.
        const supportZoom = zoom === 1.5 ? 2 : zoom;
        const renderScale = prewarmTileRenderScale({
            regionZoom: zoom,
            supportZoom,
            devicePixelRatio: dpr,
            zoomBucket,
        });

        try {
            const { invokeTileRegion, perfMark } = await import('./progressive-render.js');
            const _pw0 = performance.now();
            const raw = await invokeTileRegion({
                path: filePath,
                pageIndex: pageNum - 1,
                scale: renderScale,
                rotation: viewport.rotation || 0,
                regionXPt: region.x,
                regionYPt: region.y,
                regionWPt: region.w,
                regionHPt: region.h,
                thinLines: thin,
                sharpen: true,
            }, { priority: RENDER_PRIORITY.PREFETCH });
            if (!viewport.active || viewport.filePath !== filePath || viewport.pageNum !== pageNum) return;
            const bytes = raw instanceof Uint8Array ? raw : new Uint8Array(raw);
            perfMark(`prewarm-invoke z=${zoom} ${Math.round(performance.now() - _pw0)}ms (${(bytes.length / 1048576).toFixed(1)}MB)`);
            if (!bytes || bytes.length <= 8) continue;
            const dv = new DataView(bytes.buffer, bytes.byteOffset, 8);
            const w = dv.getUint32(0, true);
            const h = dv.getUint32(4, true);
            if (w * h * 4 !== bytes.length - 8) continue;
            const _pw1 = performance.now();
            const imageData = new ImageData(sharpenPageRgba(new Uint8ClampedArray(bytes.buffer, bytes.byteOffset + 8, w * h * 4), w, h), w, h);
            await tileCacheSet(filePath, pageNum, zoomBucket, viewport.rotation, regionBucket, imageData, {
                regionXpt: region.x,
                regionYpt: region.y,
                regionWpt: region.w,
                regionHpt: region.h,
                zoom,
                renderScale,
                thinLines: thin,
            });
            perfMark(`prewarm-cacheSet z=${zoom} ${w}x${h} ${Math.round(performance.now() - _pw1)}ms`);
            console.log(`[tile-orch] prewarm z=${zoom} bucket=${zoomBucket} reg=${regionBucket} (${w}x${h})`);
        } catch (e) {
            if (!isRenderCancelled(e)) console.warn('[tile-orch] prewarm faalde:', e);
            return;
        }
    }
}

export async function ensureTileForCurrentView(canvas) {
    if (!viewport.active || !viewport.filePath || viewport.pageType !== 'raster' || !canvas) {
        _tileRequests.cancel();
        viewport.currentTile = null;
        viewport.currentTileMeta = null;
        return;
    }
    const maxAxisPt = Math.max(viewport.pageW, viewport.pageH);
    if (maxAxisPt <= 0) return;
    const capScale = MAX_BITMAP_AXIS_PX / maxAxisPt;
    const dpr = window.devicePixelRatio || 1;
    if (!needsVisibleTile(viewport.zoom, dpr, capScale)) {
        _tileRequests.cancel();
        // Whole-page bitmap is sufficient; clear any stale tile so the
        // renderer doesn't draw a low-zoom tile on top of a fresh raster.
        viewport.currentTile = null;
        viewport.currentTileMeta = null;
        return;
    }

    const cssW = canvas.width / dpr;
    const cssH = canvas.height / dpr;

    // Lijnstand (Thin Lines, #595) van deze aanvraag; een tegel in de andere
    // stand telt niet als scherp genoeg (zie hieronder).
    const thin = thinLinesOn();

    const visRegion = visiblePdfRegion(viewport, cssW, cssH);
    if (visRegion.w * viewport.zoom < 1 || visRegion.h * viewport.zoom < 1) {
        viewport.currentTile = null;
        viewport.currentTileMeta = null;
        return;
    }

    // Alles in de paginaruimte (visiblePdfRegion draait een weergaverotatie al
    // terug).
    const pag = paginaMaatPt();
    // Dekt de tegel het beeld met wat marge eromheen? Een tegel die het beeld
    // net dekt, wordt op de achtergrond vervangen door een gecentreerde, nog
    // voordat de volgende stap van het verschuiven de wazige pagina onder zijn
    // rand laat zien.
    const margeOk = (meta) => tileCoversWithMargin(meta, visRegion, pag.w, pag.h, TILE_MIN_MARGE);

    // Houd een al zichtbare scherpe tegel vast. De algemene cache-selector
    // kiest terecht de minst oversamplede kandidaat, maar tijdens herhaald
    // zoomen zou dat een brede 300%-coverage bij 150% vervangen door een
    // smallere tegel die de volgende zoomstap niet meer aankan.
    if (
        viewport.currentTile
        && !!viewport.currentTileMeta?.thinLines === thin
        && tileCoversViewport(viewport.currentTileMeta, viewport, cssW, cssH, dpr)
        && !tileNeedsExactRender(viewport.currentTileMeta?.renderScale, viewport.zoom, dpr)
        && margeOk(viewport.currentTileMeta)
    ) {
        _tileRequests.cancel();
        viewport.dirty = true;
        return;
    }

    // Add buffer for pan-within-buffer cache hits.
    const bufW = visRegion.w * TILE_BUFFER_FRACTION;
    const bufH = visRegion.h * TILE_BUFFER_FRACTION;
    const bufferedRegion = {
        x: Math.max(0, visRegion.x - bufW),
        y: Math.max(0, visRegion.y - bufH),
        w: Math.min(pag.w, visRegion.w + 2 * bufW),
        h: Math.min(pag.h, visRegion.h + 2 * bufH),
    };

    // Snap region origin to buffer-step grid for cache stability across pans.
    const stepX = pag.w * TILE_BUFFER_FRACTION;
    const stepY = pag.h * TILE_BUFFER_FRACTION;
    const snappedX = Math.floor(bufferedRegion.x / stepX) * stepX;
    const snappedY = Math.floor(bufferedRegion.y / stepY) * stepY;
    const regionBucket = `${Math.round(snappedX * 100)},${Math.round(snappedY * 100)}`;

    const zoomBucket = computeZoomBucket(viewport.zoom * dpr);
    const filePath = viewport.filePath;
    const pageNum = viewport.pageNum;
    const rotation = viewport.rotation || 0;
    const requestedZoom = viewport.zoom;
    const requestKey = `${filePath}|${pageNum}|${zoomBucket}|${rotation}|${regionBucket}|${thin ? 'thin' : 'true'}`;

    // Keep the coarse key for coalescing in-flight work. Once rendered,
    // different views in the same quarter-page cell must not evict each
    // other, even when two exact scales share a zoom bucket.
    const tileKey = [bufferedRegion.x, bufferedRegion.y, bufferedRegion.w, bufferedRegion.h, requestedZoom * dpr].join(',');

    // GIS-style tile-cover lookup: zoom buckets describe how a tile was
    // produced, not where it may be reused. A tile from another zoom level is
    // immediately valid when it covers the complete visible PDF region and
    // has enough physical pixels for the current screen.
    const covering = tileCacheFindCovering(filePath, pageNum, rotation, {
        regionXpt: visRegion.x,
        regionYpt: visRegion.y,
        regionWpt: visRegion.w,
        regionHpt: visRegion.h,
        requiredScale: requestedZoom * dpr,
    }, thin, meta => margeOk(meta) && !tileNeedsExactRender(meta.renderScale, requestedZoom, dpr));
    // A hit must cover the visible region, even for prewarmed tiles.
    const candidate = covering?.bitmap ? covering : null;
    if (candidate) {
        viewport.currentTile = candidate.bitmap;
        viewport.currentTileMeta = candidate.regionMeta;
        viewport.dirty = true;
        // Sharp already (1:1) with room around the view? Done. An oversampled
        // coverage tile, or one that covers the view only just, stays on
        // screen while a new one is rendered below.
        if (!tileNeedsExactRender(candidate.regionMeta?.renderScale, requestedZoom, dpr)
            && margeOk(candidate.regionMeta)) {
            _tileRequests.cancel();
            return;
        }
    }

    // Cache miss: async Rust render of the region at the requested zoom.
    const requestToken = _tileRequests.begin(requestKey);
    if (!requestToken) return;
    const handtekeningBijAanvraag = viewHandtekening();
    let verversNa = false;
    try {
        const { invokeTileRegion } = await import('./progressive-render.js');
        // This runs once the view has settled: render the exact screen
        // resolution (sharp, 1:1) rather than a wider-coverage oversample.
        const renderScale = tileRenderScaleForZoom(requestedZoom, dpr);
        const rgbaData = await invokeTileRegion({
            path: filePath,
            pageIndex: pageNum - 1,
            scale: renderScale,
            rotation,
            regionXPt: bufferedRegion.x,
            regionYPt: bufferedRegion.y,
            regionWPt: bufferedRegion.w,
            regionHPt: bufferedRegion.h,
            thinLines: thin,
            sharpen: true,
        });
        if (!_tileRequests.isCurrent(requestToken)) return;
        const bytes = rgbaData instanceof Uint8Array ? rgbaData : new Uint8Array(rgbaData);
        if (!bytes || bytes.length <= 8) return;
        const view = new DataView(bytes.buffer, bytes.byteOffset, 8);
        const w = view.getUint32(0, true);
        const h = view.getUint32(4, true);
        if (w * h * 4 !== bytes.length - 8) {
            console.warn('[tile-orch] size mismatch', w, h, bytes.length - 8);
            return;
        }
        const rgba = sharpenPageRgba(new Uint8ClampedArray(bytes.buffer, bytes.byteOffset + 8, bytes.length - 8), w, h);
        const imageData = new ImageData(rgba, w, h);
        const regionMeta = {
            regionXpt: bufferedRegion.x,
            regionYpt: bufferedRegion.y,
            regionWpt: bufferedRegion.w,
            regionHpt: bufferedRegion.h,
            zoom: requestedZoom,
            renderScale,
            thinLines: thin,
        };
        await tileCacheSet(filePath, pageNum, zoomBucket, rotation, tileKey, imageData, regionMeta);
        if (!_tileRequests.isCurrent(requestToken)) return;
        const cached = tileCacheGet(filePath, pageNum, zoomBucket, rotation, tileKey, thin);
        if (cached && cached.bitmap) {
            // Een tegel die landt nadat de gebruiker verder is geschoven mag
            // een tegel die het beeld wel dekt niet vervangen door een die het
            // niet dekt.
            const nieuwDekt = tileCoversViewport(cached.regionMeta, viewport, cssW, cssH, dpr);
            const huidigDekt = !!viewport.currentTile
                && tileCoversViewport(viewport.currentTileMeta, viewport, cssW, cssH, dpr);
            if (nieuwDekt || !huidigDekt) {
                viewport.currentTile = cached.bitmap;
                viewport.currentTileMeta = cached.regionMeta;
                viewport.dirty = true;
            }
            console.log(`[tile-orch] cached p${pageNum} @ z=${requestedZoom.toFixed(2)} reg=${regionBucket}`);
        }
        // Verder geschoven tijdens het renderen? Een aanvraag voor dezelfde
        // cel is dan genegeerd (zie de poort), en niets anders kijkt nog:
        // zonder dit bleef de wazige pagina staan tot de volgende beweging.
        if (viewHandtekening() !== handtekeningBijAanvraag) verversNa = true;
    } catch (e) {
        // Dropped because the document closed or is no longer shown (#506).
        if (!isRenderCancelled(e)) {
            console.warn('[tile-orch] render failed:', e);
            // Extreme pages above the whole-page cap intentionally start with
            // tiles only. If both scene and PDFium tiles fail (e.g. unsupported
            // extra page rotation), they otherwise stay completely white.
            // Recover a bounded whole-page bitmap, never a stale orientation.
            const stillCurrent = () => _tileRequests.isCurrent(requestToken)
                && viewport.active && viewport.pageType === 'raster' && viewport.filePath === filePath
                && viewport.pageNum === pageNum && (viewport.rotation || 0) === rotation;
            if (stillCurrent() && !viewport.currentBitmap) {
                const bucket = computeZoomBucket(Math.min(requestedZoom * dpr, capScale));
                const fallbackBucket = bucket > capScale ? bucket / 2 : bucket;
                const fallback = await ensureBitmap(filePath, pageNum, rotation, fallbackBucket);
                if (stillCurrent() && !viewport.currentBitmap && fallback?.bitmap) {
                    viewport.currentBitmap = fallback.bitmap;
                    viewport.dirty = true;
                }
            }
        }
    } finally {
        _tileRequests.finish(requestToken);
        if (verversNa) setTimeout(() => { ensureTileForCurrentView(canvas).catch(() => {}); }, 0);
    }
}
