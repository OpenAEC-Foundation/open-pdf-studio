/**
 * MCP <-> WebView bridge.
 *
 * Listens for `mcp:*` events emitted by the Rust MCP server (see
 * `src-tauri/src/mcp_app_bridge.rs`) and dispatches them to the matching
 * in-app function. After each handler completes (or throws) we call
 * `app_response(requestId, result)` so the awaiting MCP tool returns.
 *
 * Expected event payload:
 *   { request_id: number, params: object }
 *
 * Handler return shapes:
 *   { ok: true, ... }       -> success, additional fields are tool-specific
 *   { ok: false, error: s } -> failure (the tool surface still gets a 200 OK)
 *
 * The MCP server side doesn't impose a specific response schema; whatever
 * JSON we send back ends up in the tool's `content[0].text` block verbatim.
 */

// All app-internal imports are resolved lazily inside handlers so the
// bridge module load never pulls the heavy renderer/loader graph at app
// startup. Keeps `initMcpBridge()` import-safe even if a downstream module
// is briefly broken in dev.

/** Best-effort grab of the Tauri invoke fn — falls back to a no-op so this
 *  module is import-safe in the browser/dev-server case. */
function tauriInvoke() {
  return window.__TAURI__?.core?.invoke ?? null;
}

// Console ring buffer: js/core/console-ring.js (loaded at start by main.js).
import { CONSOLE_RING, CONSOLE_RING_MAX } from './core/console-ring.js';
// Eenheden van metingen en schalen (#1129): klein en puur, daarom vast geladen.
import * as eenheden from './annotations/oppervlakte-eenheid.js';

/** Send the response payload back to the awaiting Rust task. */
async function respond(requestId, result) {
  const invoke = tauriInvoke();
  if (!invoke) return;
  try {
    await invoke('app_response', { requestId, result });
  } catch (e) {
    console.warn('[mcp-bridge] app_response failed:', e);
  }
}

/** Resolve once the active document has its PDF.js doc loaded (or `timeoutMs`
 *  elapses). loadPDF is fire-and-forget here because it goes through the
 *  app's own promise queue — we have to poll for the side effect. */
async function waitForActiveLoad(targetDoc, timeoutMs = 30000) {
  const stateMod = await import('./core/state.js');
  const t0 = performance.now();
  return new Promise((resolve) => {
    const check = () => {
      if (!stateMod.state.documents.includes(targetDoc)) return resolve(false);
      if (targetDoc.pdfDoc && !targetDoc._isLoading) return resolve(true);
      if (performance.now() - t0 > timeoutMs) return resolve(false);
      setTimeout(check, 50);
    };
    check();
  });
}

/** Composite the PDF canvas + annotation/highlight overlays into a single
 *  PNG and return it as a base64 string (no `data:` prefix).
 *
 *  We deliberately do NOT capture the surrounding chrome (toolbars, panels)
 *  — the regression-test harness only cares about the page view. For the
 *  full window (ribbon, panels, status bar) see `captureWindowView` below
 *  (app_screenshot_view scope 'window' / 'element', #583). */
async function compositeCurrentView(maxWidth = 2000) {
  const { getActiveDocument } = await import('./core/state.js');
  const doc = getActiveDocument();
  const pagina = doc?.currentPage;
  const knipsels = doc?.annotations?.filter(a => a.page === pagina && a.type === 'vectorSnippet') || [];
  if (knipsels.length) {
    const { wachtOpKnipselPreviews } = await import('./annotations/vector-snippet-preview.js');
    const zoom = window.__pdfViewport?.active ? window.__pdfViewport.zoom : doc.scale;
    await wachtOpKnipselPreviews(knipsels, zoom);
    if (getActiveDocument() !== doc || doc.currentPage !== pagina) throw new Error('Document changed during screenshot');
    const rendering = await import('./annotations/rendering.js');
    if (doc.viewMode === 'continuous') rendering.redrawContinuous();
    else rendering.redrawAnnotations();
  }
  // Het paginabeeld en de lagen erboven. Enkele pagina: de vaste canvassen. In
  // de doorlopende weergave (de standaard) zijn die verborgen en heeft elke
  // pagina haar eigen canvassen; dan telt de huidige pagina. Zonder dit
  // onderscheid gaf een opname in de doorlopende weergave een leeg beeld.
  const { laagVolgorde, laagPlek } = await import('./core/mcp-schermafdruk.js');
  let pdfCanvas;
  let lagen;
  // Boven de bitmap-cap is het paginacanvas een scherpe uitsnede van het
  // zichtbare deel (#1163): dan is de paginacontainer het vak van de pagina,
  // met de hele pagina op lage resolutie als achtergrond en de uitsnede op
  // haar plek erover.
  let uitsnede = null;
  if (doc?.viewMode === 'continuous') {
    const blad = document.querySelector(`#continuous-container .page-wrapper[data-page="${pagina}"]`);
    const { doorlopendPaginaBeeld } = await import('./pdf/renderer.js');
    const beeld = blad ? await doorlopendPaginaBeeld(pagina) : null;
    pdfCanvas = beeld?.canvas || null;
    if (!pdfCanvas || pdfCanvas.width === 0 || pdfCanvas.height === 0) {
      throw new Error(`page ${pagina} is not drawn yet in the continuous view`);
    }
    if (beeld.uitsnede) uitsnede = beeld;
    lagen = [...blad.querySelectorAll('canvas')].filter((c) => c !== pdfCanvas);
  } else {
    pdfCanvas = document.getElementById('pdf-canvas');
    lagen = [document.getElementById('text-highlight-canvas'), document.getElementById('annotation-canvas')];
  }
  lagen = lagen.filter((c) => c && c.width > 0 && c.height > 0);
  if (!pdfCanvas || pdfCanvas.width === 0 || pdfCanvas.height === 0) {
    throw new Error('pdf-canvas not visible');
  }

  // Scale the composite so the longer side fits within maxWidth (avoids
  // multi-megabyte payloads on 4K displays at 800% zoom).
  const dpr = window.devicePixelRatio || 1;
  const basisVak = uitsnede ? uitsnede.vak : pdfCanvas.getBoundingClientRect();
  const basisB = uitsnede ? basisVak.width * dpr : pdfCanvas.width;
  const basisH = uitsnede ? basisVak.height * dpr : pdfCanvas.height;
  const longest = Math.max(basisB, basisH);
  const scale = longest > maxWidth ? maxWidth / longest : 1;
  const outW = Math.max(1, Math.round(basisB * scale));
  const outH = Math.max(1, Math.round(basisH * scale));

  const out = document.createElement('canvas');
  out.width = outW;
  out.height = outH;
  const ctx = out.getContext('2d');
  // White background so transparent regions don't read as black.
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, outW, outH);
  if (uitsnede) {
    if (uitsnede.achtergrond) ctx.drawImage(uitsnede.achtergrond, 0, 0, outW, outH);
    if (pdfCanvas.width > 1 && pdfCanvas.height > 1) {
      const plek = laagPlek(pdfCanvas.getBoundingClientRect(), basisVak, { width: outW, height: outH });
      if (plek.w > 0 && plek.h > 0) ctx.drawImage(pdfCanvas, plek.x, plek.y, plek.w, plek.h);
    }
  } else {
    ctx.drawImage(pdfCanvas, 0, 0, outW, outH);
  }
  // Zoals het scherm: de markeerlaag vermenigvuldigt met de pagina (CSS
  // mix-blend-mode). Met source-over zag een controle hier een andere
  // pagina dan de gebruiker (#614). Gemengde annotaties staan al gemengd
  // op de annotatielaag (rendering/mengen-tegen-pagina.js). Een scherpe
  // tegel dekt maar een deel van de pagina en komt op zijn eigen plek.
  for (const { index, mengen } of laagVolgorde(lagen.map((c) => ({ id: c.id, klasse: String(c.className || '') })))) {
    const laag = lagen[index];
    const plek = laagPlek(laag.getBoundingClientRect(), basisVak, { width: outW, height: outH });
    if (!(plek.w > 0) || !(plek.h > 0)) continue;
    ctx.globalCompositeOperation = mengen;
    ctx.drawImage(laag, plek.x, plek.y, plek.w, plek.h);
    ctx.globalCompositeOperation = 'source-over';
  }
  const dataURL = out.toDataURL('image/png');
  // Strip the `data:image/png;base64,` prefix so the returned string is
  // pure base64 (matches the existing `screenshot_page` tool's shape).
  const b64 = dataURL.startsWith('data:') ? dataURL.split(',', 2)[1] : dataURL;
  const { rechthoek } = await import('./core/mcp-schermafdruk.js');
  return {
    png_base64: b64, width: outW, height: outH,
    bounds: rechthoek(basisVak),
    devicePixelRatio: dpr,
  };
}

/** Capture the whole window natively (the Tauri command
 *  `capture_webview_png`, WebView2 CapturePreview on Windows) and crop it
 *  to `bounds`. The crop and downscale rules live in
 *  core/mcp-schermafdruk.js; here only the DOM, the canvas and the PNG. */
async function captureWindowView({ scope, selector, width }) {
  const { berekenUitsnede, rechthoek } = await import('./core/mcp-schermafdruk.js');
  const viewport = { width: window.innerWidth, height: window.innerHeight };
  let bounds = { x: 0, y: 0, width: viewport.width, height: viewport.height };
  let elementBounds = null;
  if (scope === 'element') {
    let el;
    try {
      el = document.querySelector(selector);
    } catch (e) {
      throw new Error(`invalid selector: ${e?.message ?? e}`);
    }
    if (!el) throw new Error(`no element matches: ${selector}`);
    elementBounds = rechthoek(el.getBoundingClientRect());
    bounds = elementBounds;
  }
  const invoke = tauriInvoke();
  if (!invoke) throw new Error('window capture needs the desktop app');
  let png;
  try {
    png = await invoke('capture_webview_png');
  } catch (e) {
    throw new Error(`${e?.message ?? e}`);
  }
  const bytes = png instanceof ArrayBuffer ? png : (Array.isArray(png) ? new Uint8Array(png) : png);
  const beeld = await createImageBitmap(new Blob([bytes], { type: 'image/png' }));
  try {
    const u = berekenUitsnede({ bounds, viewport, beeld: { width: beeld.width, height: beeld.height }, maxBreedte: width });
    if (u.error) throw new Error(u.error);
    const out = document.createElement('canvas');
    out.width = u.outW;
    out.height = u.outH;
    const ctx = out.getContext('2d');
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(beeld, u.sx, u.sy, u.sw, u.sh, 0, 0, u.outW, u.outH);
    const dataURL = out.toDataURL('image/png');
    const b64 = dataURL.startsWith('data:') ? dataURL.split(',', 2)[1] : dataURL;
    return {
      png_base64: b64, width: u.outW, height: u.outH,
      bounds: u.bounds,
      ...(elementBounds ? { elementBounds } : {}),
      devicePixelRatio: window.devicePixelRatio || 1,
      capture: { width: beeld.width, height: beeld.height },
    };
  } finally {
    beeld.close?.();
  }
}

// ─── Per-event handlers ─────────────────────────────────────────────────

async function handleOpenPdf(params) {
  const path = params?.path;
  if (typeof path !== 'string' || !path) {
    return { ok: false, error: 'missing or invalid params.path' };
  }
  // Een DWF/DWFx wordt net als via Bestand > Openen een nieuw PDF-document
  // (#1367); fouten gaan terug naar de aanroeper in plaats van een melding.
  const dwfMod = await import('./pdf/dwfx/dwf-openen.js');
  if (dwfMod.isDwfBestand(path)) {
    const r = await dwfMod.openDwfBestand(path, { melden: false });
    return r.ok
      ? { ok: true, converted: 'pdf', file_path: path, pages: r.pages, ...(r.warnings.length ? { warnings: r.warnings } : {}) }
      : { ok: false, error: r.error, file_path: path };
  }
  // Een DWG of DXF opent net als via Bestand > Openen het importvenster (#400).
  const cadMod = await import('./pdf/cad-import.js');
  const cad = await cadMod.openAlsCadTekening(path, { wachten: false });
  if (cad === 'busy') {
    return { ok: false, error: 'the CAD import dialog is already open for another drawing', file_path: path };
  }
  if (cad) {
    return { ok: true, dialog: 'cad-import', file_path: path };
  }
  const stateMod = await import('./core/state.js');
  const tabsMod = await import('./ui/chrome/tabs.js');
  const loaderMod = await import('./pdf/loader.js');

  // Reuse existing tab if the file is already open.
  let tabIndex = stateMod.findDocumentByPath(path);
  if (tabIndex === -1) {
    const { index } = tabsMod.createTab(path, false);
    tabIndex = index;
  }
  tabsMod.switchToTab(tabIndex);
  const doc = stateMod.state.documents[tabIndex];
  // Een EPUB opent in de leesweergave en heeft geen pdfDoc: niet op een PDF wachten.
  if (/\.epub$/i.test(path)) {
    if (!doc.epub) await loaderMod.loadPDFIfNeeded(path, tabIndex);
    if (!stateMod.state.documents.includes(doc) || !doc.epub) {
      return { ok: false, error: 'the book could not be opened', file_path: path };
    }
    return {
      ok: true, kind: 'epub', tab_id: tabIndex, file_path: path, fileName: doc.fileName,
      file_name: doc.fileName, chapter_count: doc.epub.hoofdstukken, title: doc.epub.titel,
    };
  }
  if (!doc.pdfDoc) {
    // Automation gets the document as it opens by default (page 1, fitted),
    // not the view a person left it with (#1245).
    (await import('./core/last-view.js')).markExplicitTarget(doc);
    // A PDF with an open password shows the password dialog and waits for
    // the user; the bridge answers right away instead of blocking until a
    // timeout. The load continues in the app once the password is entered.
    const pwStore = await import('./solid/stores/wachtwoordDialoogStore.js');
    let stopListening = () => {};
    const passwordAsked = new Promise((resolve) => {
      stopListening = pwStore.bijWachtwoordVraag(() => resolve('password'));
    });
    const loading = loaderMod.loadPDF(path, tabIndex).then(() => 'loaded');
    let first;
    try {
      first = await Promise.race([loading, passwordAsked]);
    } catch (e) {
      return { ok: false, error: `loadPDF: ${e?.message ?? e}` };
    } finally {
      stopListening();
    }
    if (first === 'password') {
      loading.catch(() => {});
      return { ok: true, dialog: 'pdf-password', file_path: path, tab_id: tabIndex };
    }
    if (!stateMod.state.documents.includes(doc)) {
      return { ok: false, error: 'the document was closed while loading', file_path: path };
    }
  }
  const ready = await waitForActiveLoad(doc, 30000);
  if (!ready) return { ok: false, error: 'load timed out' };
  return {
    ok: true,
    tab_id:     tabIndex,
    page_count: doc.pdfDoc?.numPages ?? 0,
    file_path:  path,
  };
}

async function handleSetZoom(params) {
  const scale = Number(params?.scale);
  if (!Number.isFinite(scale) || scale <= 0) {
    return { ok: false, error: 'missing or invalid params.scale' };
  }
  const rendererMod = await import('./pdf/renderer.js');
  const stateMod = await import('./core/state.js');
  try {
    await rendererMod.setZoom(scale);
  } catch (e) {
    return { ok: false, error: `setZoom: ${e?.message ?? e}` };
  }
  const vp = window.__pdfViewport;
  const actual = vp?.active ? vp.zoom : (stateMod.getActiveDocument()?.scale ?? null);
  return { ok: true, requested: scale, actual };
}

async function handleZoomIn() {
  const rendererMod = await import('./pdf/renderer.js');
  const stateMod = await import('./core/state.js');
  try { await rendererMod.zoomIn(); } catch (e) { return { ok: false, error: `zoomIn: ${e?.message ?? e}` }; }
  const vp = window.__pdfViewport;
  const actual = vp?.active ? vp.zoom : (stateMod.getActiveDocument()?.scale ?? null);
  return { ok: true, actual };
}

async function handleZoomOut() {
  const rendererMod = await import('./pdf/renderer.js');
  const stateMod = await import('./core/state.js');
  try { await rendererMod.zoomOut(); } catch (e) { return { ok: false, error: `zoomOut: ${e?.message ?? e}` }; }
  const vp = window.__pdfViewport;
  const actual = vp?.active ? vp.zoom : (stateMod.getActiveDocument()?.scale ?? null);
  return { ok: true, actual };
}

/** app_capture_region: a page area (or the whole page) as an image file,
 *  rendered again from the page at the requested dpi with the annotations —
 *  the same route as Home → Screenshot (tools/screenshot.js). Returned as
 *  base64, or written to `path`. */
async function handleCaptureRegion(params) {
  const { getActiveDocument } = await import('./core/state.js');
  const doc = getActiveDocument();
  const { leesOpnameArgumenten, snijRechthoeken, mimeType } = await import('./tools/screenshot-keuze.js');
  const a = leesOpnameArgumenten(params, { aantalPaginas: doc?.pdfDoc?.numPages || 0, huidigePagina: doc?.currentPage || 1 });
  if (a.error) return { ok: false, error: a.error };
  const shot = await import('./tools/screenshot.js');
  const gebied = shot.gebiedVanPagina(doc, a.page);
  if (!gebied) return { ok: false, error: `size of page ${a.page} is unknown` };
  if (a.rect) {
    const s = snijRechthoeken(
      { left: a.rect.x, top: a.rect.y, width: a.rect.width, height: a.rect.height },
      { left: 0, top: 0, width: gebied.pageW, height: gebied.pageH });
    if (!s) return { ok: false, error: 'the area is outside the page' };
    gebied.rect = { x: s.left, y: s.top, width: s.width, height: s.height };
  }
  try {
    const { canvas, maat } = await shot.renderSchermafbeelding(gebied, a.dpi);
    const { canvasToBytes } = await import('./pdf/exporter.js');
    const { imageWithDpi } = await import('./pdf/image-dpi.js');
    const bytes = imageWithDpi(await canvasToBytes(canvas, a.formaat, a.kwaliteit / 100), a.formaat, Math.max(1, Math.min(65535, maat.dpi)));
    const uit = {
      ok: true, page: a.page, rect: gebied.rect, width: canvas.width, height: canvas.height,
      dpi: maat.dpi, limited: maat.beperkt, mime: mimeType(a.formaat),
    };
    if (a.pad) {
      const { writeBinaryFile } = await import('./core/platform.js');
      await writeBinaryFile(a.pad, bytes);
      uit.path = a.pad;
      uit.bytes = bytes.length;
    } else {
      let bin = '';
      for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
      uit.image_base64 = btoa(bin);
    }
    return uit;
  } catch (e) {
    return { ok: false, error: `capture failed: ${e?.message ?? e}` };
  }
}

async function handleScreenshotView(params) {
  const { leesSchermafdrukArgumenten } = await import('./core/mcp-schermafdruk.js');
  const args = leesSchermafdrukArgumenten(params);
  if (args.error) return { ok: false, error: args.error };
  // Yield one frame so any pending zoom / paint has a chance to land.
  await new Promise((r) => requestAnimationFrame(() => r()));
  await new Promise((r) => requestAnimationFrame(() => r()));
  if (args.scope === 'document') {
    try {
      const out = await compositeCurrentView(args.width);
      return { ok: true, scope: 'document', ...out };
    } catch (e) {
      return { ok: false, scope: 'document', error: `compositeCurrentView: ${e?.message ?? e}` };
    }
  }
  try {
    const out = await captureWindowView(args);
    return { ok: true, scope: args.scope, ...out };
  } catch (e) {
    return { ok: false, scope: args.scope, error: `${e?.message ?? e}` };
  }
}

// ─── Mouse + keyboard interaction ───────────────────────────────────────
//
// All synthetic events use `bubbles: true` and `cancelable: true` so they
// flow through the standard listener path. Coordinates are CSS pixels in
// the viewport (top-left origin), matching `MouseEvent.clientX/Y`.
//
// Button mapping per the W3C UI Events spec:
//    left=0, middle=1, right=2 (the `button` field)
//    left=1, right=2, middle=4 (the `buttons` bitmask sent during
//    in-flight drags so listeners that gate on `e.buttons` still fire).

const BUTTON_INDEX = { left: 0, middle: 1, right: 2 };
const BUTTONS_MASK = { left: 1, middle: 4, right: 2 };

function buttonIndexFor(name) {
  if (name == null) return 0;
  const v = BUTTON_INDEX[String(name).toLowerCase()];
  return typeof v === 'number' ? v : 0;
}
function buttonsMaskFor(name) {
  if (name == null) return 1;
  const v = BUTTONS_MASK[String(name).toLowerCase()];
  return typeof v === 'number' ? v : 1;
}

/** Build a MouseEventInit with the standard fields populated. */
function makeMouseInit(x, y, opts = {}) {
  return {
    bubbles: true,
    cancelable: true,
    composed: true,
    view: window,
    clientX: x,
    clientY: y,
    screenX: x,
    screenY: y,
    button: opts.button ?? 0,
    buttons: opts.buttons ?? 0,
    ctrlKey: !!opts.ctrlKey,
    shiftKey: !!opts.shiftKey,
    altKey: !!opts.altKey,
    metaKey: !!opts.metaKey,
    relatedTarget: opts.relatedTarget ?? null,
    detail: opts.detail ?? 0,
  };
}

/** PointerEventInit on top of the mouse init — the annotation canvas (and
 *  the drawing-tool dispatcher) listens for POINTER events, so every
 *  synthetic interaction emits the pointer event first, then the legacy
 *  mouse event for code that still listens to those. */
function makePointerInit(x, y, opts = {}) {
  return {
    ...makeMouseInit(x, y, opts),
    pointerId: 1,
    pointerType: 'mouse',
    isPrimary: true,
    pressure: (opts.buttons ?? 0) ? 0.5 : 0,
  };
}

function dispatchPointerAndMouse(target, kind, x, y, opts) {
  // kind: 'down' | 'move' | 'up'
  try {
    target.dispatchEvent(new PointerEvent(`pointer${kind}`, makePointerInit(x, y, opts)));
  } catch (_) { /* PointerEvent unavailable — mouse event below still fires */ }
  target.dispatchEvent(new MouseEvent(`mouse${kind}`, makeMouseInit(x, y, opts)));
}

/** elementFromPoint can return null if the coords are off-screen — fall
 *  back to document.body so the dispatch still has a target. */
function targetAt(x, y) {
  return document.elementFromPoint(x, y) ?? document.body;
}

function describeTarget(el) {
  if (!el) return null;
  return {
    tag: el.tagName ? el.tagName.toLowerCase() : null,
    id: el.id || null,
    classes: el.className && typeof el.className === 'string'
      ? el.className.split(/\s+/).filter(Boolean)
      : [],
  };
}

async function handleMouseMove(params) {
  const x = Number(params?.x);
  const y = Number(params?.y);
  if (!Number.isFinite(x) || !Number.isFinite(y)) {
    return { ok: false, error: 'missing or invalid params.x/y' };
  }
  const target = targetAt(x, y);
  dispatchPointerAndMouse(target, 'move', x, y, { buttons: 0 });
  return { ok: true, x, y, target: describeTarget(target) };
}

async function handleMouseClick(params) {
  const x = Number(params?.x);
  const y = Number(params?.y);
  if (!Number.isFinite(x) || !Number.isFinite(y)) {
    return { ok: false, error: 'missing or invalid params.x/y' };
  }
  const buttonName = (params?.button ?? 'left');
  const button = buttonIndexFor(buttonName);
  const buttonsMask = buttonsMaskFor(buttonName);
  const double = !!params?.double;
  const mods = {
    shiftKey: !!params?.shift,
    ctrlKey: !!params?.ctrl,
    altKey: !!params?.alt,
    // detail===2 lets the app's double-click handlers fire (e.g. select-tool
    // entering text-edit mode on a textbox/callout).
    detail: double ? 2 : 1,
  };
  const target = targetAt(x, y);

  // Standard sequence: move -> down -> up (pointer + mouse pairs), then
  // click/contextmenu.
  dispatchPointerAndMouse(target, 'move', x, y, { button: 0, buttons: 0, ...mods });
  dispatchPointerAndMouse(target, 'down', x, y, { button, buttons: buttonsMask, ...mods });
  dispatchPointerAndMouse(target, 'up', x, y, { button, buttons: 0, ...mods });

  if (buttonName === 'right') {
    target.dispatchEvent(new MouseEvent('contextmenu',
      makeMouseInit(x, y, { button, buttons: 0 })));
  } else {
    target.dispatchEvent(new MouseEvent('click',
      makeMouseInit(x, y, { button, buttons: 0, detail: double ? 2 : 1 })));
    if (double) {
      target.dispatchEvent(new MouseEvent('dblclick',
        makeMouseInit(x, y, { button, buttons: 0, detail: 2 })));
    }
  }
  return { ok: true, x, y, button: buttonName, double, target: describeTarget(target) };
}

async function handleMouseDrag(params) {
  const x1 = Number(params?.x1);
  const y1 = Number(params?.y1);
  const x2 = Number(params?.x2);
  const y2 = Number(params?.y2);
  if (![x1, y1, x2, y2].every(Number.isFinite)) {
    return { ok: false, error: 'missing or invalid params.x1/y1/x2/y2' };
  }
  const buttonName = (params?.button ?? 'left');
  const button = buttonIndexFor(buttonName);
  const buttonsMask = buttonsMaskFor(buttonName);
  const steps = Math.max(1, Math.min(200, Number(params?.steps) || 10));

  const startTarget = targetAt(x1, y1);
  // pointer/mouse down at start
  dispatchPointerAndMouse(startTarget, 'down', x1, y1, { button, buttons: buttonsMask });

  // Interpolated moves. We dispatch each move on the element under
  // that point so hit-testing works as the cursor crosses widgets.
  for (let i = 1; i <= steps; i++) {
    const t = i / steps;
    const x = x1 + (x2 - x1) * t;
    const y = y1 + (y2 - y1) * t;
    const t2 = targetAt(x, y);
    dispatchPointerAndMouse(t2, 'move', x, y, { button, buttons: buttonsMask });
    // Yield occasionally so pointer-driven raf loops can keep up.
    if (i % 4 === 0) await new Promise((r) => setTimeout(r, 0));
  }

  const endTarget = targetAt(x2, y2);
  dispatchPointerAndMouse(endTarget, 'up', x2, y2, { button, buttons: 0 });
  // Some apps rely on a click after the up. We send it only for left
  // button to avoid spurious context menus.
  if (buttonName === 'left' && (x1 === x2 && y1 === y2)) {
    endTarget.dispatchEvent(new MouseEvent('click',
      makeMouseInit(x2, y2, { button, buttons: 0 })));
  }
  return {
    ok: true,
    from: { x: x1, y: y1 },
    to:   { x: x2, y: y2 },
    button: buttonName,
    steps,
    end_target: describeTarget(endTarget),
  };
}

async function handleScroll(params) {
  const x = Number(params?.x);
  const y = Number(params?.y);
  if (!Number.isFinite(x) || !Number.isFinite(y)) {
    return { ok: false, error: 'missing or invalid params.x/y' };
  }
  const dx = Number(params?.dx) || 0;
  const dy = Number(params?.dy) || 0;
  const target = targetAt(x, y);
  const ev = new WheelEvent('wheel', {
    bubbles: true,
    cancelable: true,
    composed: true,
    view: window,
    clientX: x,
    clientY: y,
    screenX: x,
    screenY: y,
    deltaX: dx,
    deltaY: dy,
    deltaZ: 0,
    deltaMode: 0, // DOM_DELTA_PIXEL
    ctrlKey: !!params?.ctrlKey,
    shiftKey: !!params?.shiftKey,
    altKey: !!params?.altKey,
    metaKey: !!params?.metaKey,
  });
  target.dispatchEvent(ev);
  return {
    ok: true,
    x, y, dx, dy,
    ctrlKey: !!params?.ctrlKey,
    target: describeTarget(target),
  };
}

/** Map a single character to the W3C `KeyboardEvent.code` value (best
 *  effort — only used as a hint, not gating logic). */
function codeForChar(ch) {
  if (!ch) return '';
  const upper = ch.toUpperCase();
  if (/^[A-Z]$/.test(upper)) return `Key${upper}`;
  if (/^[0-9]$/.test(upper)) return `Digit${upper}`;
  if (ch === ' ') return 'Space';
  return '';
}

/** Build a KeyboardEventInit used for both keydown and keyup. */
function makeKeyInit(key, opts = {}) {
  return {
    bubbles: true,
    cancelable: true,
    composed: true,
    view: window,
    key,
    code: opts.code ?? codeForChar(key.length === 1 ? key : ''),
    location: 0,
    repeat: false,
    isComposing: false,
    ctrlKey: !!opts.ctrlKey,
    shiftKey: !!opts.shiftKey,
    altKey: !!opts.altKey,
    metaKey: !!opts.metaKey,
  };
}

async function handleKey(params) {
  const key = params?.key;
  if (typeof key !== 'string' || !key) {
    return { ok: false, error: 'missing or invalid params.key' };
  }
  const init = {
    ctrlKey: !!params?.ctrl,
    shiftKey: !!params?.shift,
    altKey: !!params?.alt,
    metaKey: !!params?.meta,
  };
  const target = document.activeElement ?? document.body;
  target.dispatchEvent(new KeyboardEvent('keydown', makeKeyInit(key, init)));
  target.dispatchEvent(new KeyboardEvent('keyup',   makeKeyInit(key, init)));
  return { ok: true, key, modifiers: init, target: describeTarget(target) };
}

async function handleType(params) {
  const text = params?.text;
  if (typeof text !== 'string') {
    return { ok: false, error: 'missing or invalid params.text' };
  }

  let typed = 0;
  let lastTarget = document.body;
  let lastEditable = false;
  for (const ch of text) {
    const target = document.activeElement ?? document.body;
    lastTarget = target;
    const init = makeKeyInit(ch, {});
    target.dispatchEvent(new KeyboardEvent('keydown', init));

    // beforeinput + input fire on text inputs so framework controls update.
    // We only inject text into editable controls — refusing to mangle
    // arbitrary DOM text content.
    const tag = target.tagName ? target.tagName.toLowerCase() : '';
    const isEditable = (tag === 'input' || tag === 'textarea' ||
                       target.isContentEditable === true);
    lastEditable = isEditable;
    if (isEditable) {
      try {
        target.dispatchEvent(new InputEvent('beforeinput', {
          bubbles: true, cancelable: true,
          inputType: 'insertText', data: ch,
        }));
        if (tag === 'input' || tag === 'textarea') {
          // Manually splice into value so frameworks observing `value`
          // (like SolidJS) see the change. For native fields the spec says
          // the browser maintains value, but synthetic events bypass that.
          const start = target.selectionStart ?? target.value.length;
          const end = target.selectionEnd ?? target.value.length;
          target.value = target.value.slice(0, start) + ch + target.value.slice(end);
          const pos = start + ch.length;
          try { target.setSelectionRange(pos, pos); } catch { /* readonly */ }
        } else {
          // contentEditable: insert via execCommand fallback.
          if (typeof document.execCommand === 'function') {
            document.execCommand('insertText', false, ch);
          }
        }
        target.dispatchEvent(new InputEvent('input', {
          bubbles: true, cancelable: false,
          inputType: 'insertText', data: ch,
        }));
      } catch (e) {
        // best-effort: continue typing
      }
    }
    target.dispatchEvent(new KeyboardEvent('keyup', init));
    typed++;
  }
  return { ok: true, typed, target: describeTarget(lastTarget), editable: lastEditable };
}

async function handleGetViewportState() {
  // Probe the current viewport state for testing math (zoom-to-cursor,
  // smooth scrolling, etc). Returns the singleton viewport's transform
  // plus canvas + container dimensions so callers can map screen↔world.
  // Also includes render-engine status, tile-overlay state, and the active
  // document scale/page — everything an AI/MCP client needs to observe a
  // zoom/scroll/pan sequence.
  const vp = window.__pdfViewport;
  const pdfCanvas = document.getElementById('pdf-canvas');
  const container = document.getElementById('pdf-container') || pdfCanvas?.parentElement;
  const cRect = container?.getBoundingClientRect();
  const pRect = pdfCanvas?.getBoundingClientRect();
  // Tile is no longer a DOM canvas — it is a transient ImageBitmap living on
  // the viewport singleton, drawn each frame as a second drawImage() pass on
  // top of the main pdf-canvas (see pdf-viewport.js _render()).
  const tileBitmap = vp?.currentTile || null;
  const tileMeta = vp?.currentTileMeta || null;

  // Pull state.renderEngine + state.renderTiming from the central app state
  // (set by renderer.js after each render). Critical for verifying that
  // PDFium (NOT PDF.js) is the engine actually drawing the page.
  let renderEngine = null;
  let renderTiming = null;
  let docScale = null;
  let activeDocPath = null;
  let activePageNum = null;
  let viewMode = null;
  let bookSpread = null;
  let viewRotation = null;
  let currentTool = null;
  let annotationCount = null;
  let selectedCount = null;
  let pageCount = null;
  let statusMessage = null;
  try {
    const stateMod = await import('/js/core/state.ts');
    renderEngine = stateMod.state?.renderEngine ?? null;
    renderTiming = stateMod.state?.renderTiming ?? null;
    currentTool = stateMod.state?.currentTool ?? null;
    statusMessage = stateMod.state?.statusMessage ?? null;
    const doc = stateMod.state?.documents?.[stateMod.state.activeDocumentIndex];
    docScale = doc?.scale ?? null;
    activeDocPath = doc?.filePath ?? null;
    activePageNum = doc?.currentPage ?? null;
    viewMode = doc?.viewMode ?? null;
    bookSpread = !!doc?.bookSpread;
    // Weergave draaien (#200): alleen hoe het tabblad de pagina's toont; de
    // annotatiecoördinaten en paginarotaties blijven die van het document.
    viewRotation = Number(doc?.viewRotation) || 0;
    annotationCount = (doc?.annotations || []).length;
    selectedCount = (doc?.selectedAnnotations || []).length;
    pageCount = doc?.pdfDoc?.numPages ?? null;
  } catch {
    // Module may not be loaded yet; leave fields null.
  }

  return {
    ok: true,
    // App-level tool + annotation snapshot (used by the button-sweep
    // protocol scenarios to assert tool switches and annotation effects).
    currentTool,
    annotationCount,
    selectedCount,
    pageCount,
    statusMessage,
    renderDiagnostics: (await import('./pdf/render-diagnostics.js')).readRenderDiagnostics(activeDocPath),
    // Engine + timing — what the user sees in the status-bar chip.
    engine: renderEngine,
    renderTiming,
    // Active document at the moment of the snapshot.
    doc: {
      filePath: activeDocPath,
      scale: docScale,
      currentPage: activePageNum,
      viewMode,
      bookSpread,
      viewRotation,
    },
    // viewport singleton (pdf-viewport.js): the transform that maps world→screen
    viewport: vp ? {
      active: !!vp.active,
      zoom: vp.zoom ?? null,
      offsetX: vp.offsetX ?? null,
      offsetY: vp.offsetY ?? null,
      pageW: vp.pageW ?? null,
      pageH: vp.pageH ?? null,
      filePath: vp.filePath ?? null,
      pageNum: vp.pageNum ?? null,
      viewRotation: vp.viewRotation ?? 0,
    } : null,
    // The main canvas backing store
    canvas: pdfCanvas ? {
      width: pdfCanvas.width,
      height: pdfCanvas.height,
      cssWidth: pRect?.width ?? null,
      cssHeight: pRect?.height ?? null,
      cssLeft: pRect?.left ?? null,
      cssTop: pRect?.top ?? null,
    } : null,
    // High-zoom tile augment. When present, the viewport singleton draws
    // this crisp visible-region bitmap as a second pass on top of the
    // cap-stretched main canvas. meta carries the PDF-point region rect
    // and source zoom so callers can map it back to page coordinates.
    tile: tileBitmap ? {
      width: tileBitmap.width,
      height: tileBitmap.height,
      meta: tileMeta,
    } : null,
    // The container (visible scrollable area)
    container: cRect ? {
      width: cRect.width,
      height: cRect.height,
      left: cRect.left,
      top: cRect.top,
      scrollLeft: container?.scrollLeft ?? null,
      scrollTop: container?.scrollTop ?? null,
    } : null,
    devicePixelRatio: window.devicePixelRatio ?? 1,
  };
}

async function handleGetRecentConsole(params) {
  // Return the recent capture-buffer of console messages. Defaults to all
  // 500 entries. Filter via `params.since` (epoch-ms cutoff) or
  // `params.tail` (last N entries) to limit volume.
  const since = (params && typeof params.since === 'number') ? params.since : 0;
  const tail = (params && typeof params.tail === 'number') ? params.tail : 0;

  let entries = CONSOLE_RING;
  if (since > 0) entries = entries.filter(e => e.t >= since);
  if (tail > 0 && entries.length > tail) entries = entries.slice(-tail);

  return {
    ok: true,
    serverTimeMs: Date.now(),
    bufferSize: CONSOLE_RING.length,
    bufferMax: CONSOLE_RING_MAX,
    entries: entries.map(e => ({
      t: e.t,
      deltaMs: Date.now() - e.t,
      level: e.level,
      text: e.text,
    })),
  };
}

// ─── Zoom-anchor test harness (autonomous AI driving the app) ─────────────
//
// Synthetic WheelEvent dispatch + numeric pre/post canvas state capture so
// an MCP-driven loop can probe the cursor-anchor accuracy of zoom WITHOUT
// requiring a human to wiggle the mouse. The test reports the displacement
// (in CSS pixels) between where the world-point under the cursor was BEFORE
// the zoom and where it ended up AFTER — anything > a few pixels is the
// "zoom springt" bug the user has been seeing.

async function _waitForRenderIdle(timeoutMs = 5000) {
  // Renderer.js increments window.__pdfRenderInFlight at the top of
  // renderPage and decrements in a finally block, so === 0 means no
  // bitmap/cache work is pending. We also wait one extra RAF so any
  // post-paint setTimeout(0) (tile overlay) lands.
  const t0 = performance.now();
  while (performance.now() - t0 < timeoutMs) {
    if ((window.__pdfRenderInFlight || 0) === 0) {
      await new Promise(r => requestAnimationFrame(() => r()));
      await new Promise(r => setTimeout(r, 0)); // let tile setTimeout(0) macrotask run
      await new Promise(r => requestAnimationFrame(() => r()));
      // Second check in case a follow-up renderPage was queued by setTimeout(0)
      if ((window.__pdfRenderInFlight || 0) === 0) {
        return true;
      }
    }
    await new Promise(r => setTimeout(r, 30));
  }
  return false; // timed out — caller should still proceed but flag it
}

/** Snapshot enough state to compute "where is the world-point at (x, y)?" */
async function _captureCanvasState(x, y) {
  const pdfCanvas = document.getElementById('pdf-canvas');
  const container = document.getElementById('pdf-container');
  const canvasContainer = document.getElementById('canvas-container');
  if (!pdfCanvas) return null;
  // Tile is no longer a DOM canvas — read the transient ImageBitmap +
  // region metadata from the viewport singleton (set by bitmap-orchestrator).
  const _vpSingleton = window.__pdfViewport || null;
  const tileBitmap = _vpSingleton?.currentTile || null;
  const tileMeta = _vpSingleton?.currentTileMeta || null;
  const r = pdfCanvas.getBoundingClientRect();
  const cr = container?.getBoundingClientRect();
  const ccr = canvasContainer?.getBoundingClientRect();
  // fractionX/Y: where the cursor sits relative to the canvas (0..1 means
  // inside, < 0 left of canvas, > 1 right of canvas). This is the
  // scale-independent world anchor used by the wheel-zoom handler.
  const fractionX = r.width > 0 ? (x - r.left) / r.width : null;
  const fractionY = r.height > 0 ? (y - r.top) / r.height : null;
  // World screen-X = where (fractionX, fractionY) currently appears on screen
  const worldScreenX = r.left + (fractionX ?? 0) * r.width;
  const worldScreenY = r.top + (fractionY ?? 0) * r.height;
  // Scale source: vector viewport if active, else doc.scale from app state.
  let scale = null, viewportActive = false, mode = 'unknown';
  try {
    const vp = window.__pdfViewport;
    if (vp?.active) {
      scale = vp.zoom;
      viewportActive = true;
      mode = 'vector';
    } else {
      const stateMod = await import('./core/state.js');
      const doc = stateMod.getActiveDocument();
      scale = doc?.scale ?? null;
      mode = 'bitmap';
    }
  } catch {}
  return {
    cursor: { x, y },
    canvas: {
      left: r.left, top: r.top, width: r.width, height: r.height,
      cssWidth: pdfCanvas.style.width, cssHeight: pdfCanvas.style.height,
      bufferW: pdfCanvas.width, bufferH: pdfCanvas.height,
    },
    container: cr ? { left: cr.left, top: cr.top, width: cr.width, height: cr.height,
      scrollLeft: container.scrollLeft, scrollTop: container.scrollTop,
      clientW: container.clientWidth, clientH: container.clientHeight } : null,
    canvasContainer: ccr ? { left: ccr.left, top: ccr.top, width: ccr.width, height: ccr.height } : null,
    tile: tileBitmap ? {
      width: tileBitmap.width,
      height: tileBitmap.height,
      meta: tileMeta,
    } : null,
    scale,
    viewportActive,
    mode,
    fractionX, fractionY,
    worldScreenX, worldScreenY,
  };
}

/** Navigate the active document to a specific page (1-based). Exposed for
 *  AI-driven test setups that need a deterministic page (e.g. BARN p.2). */
async function handleGoToPage(params) {
  const pageNum = Number(params?.page);
  if (!Number.isInteger(pageNum) || pageNum < 1) {
    return { ok: false, error: 'missing or invalid params.page (1-based integer)' };
  }
  const stateMod = await import('./core/state.js');
  const doc = stateMod.getActiveDocument();
  if (!doc?.pdfDoc) return { ok: false, error: 'no active document' };
  if (pageNum > doc.pdfDoc.numPages) {
    return { ok: false, error: `page ${pageNum} out of range (doc has ${doc.pdfDoc.numPages} pages)` };
  }
  const rendererMod = await import('./pdf/renderer.js');
  await rendererMod.goToPage(pageNum);
  return { ok: true, page: pageNum };
}

async function handleMergePdf(params) {
  const filePaths = params?.filePaths;
  if (!Array.isArray(filePaths) || filePaths.length === 0) {
    return { ok: false, error: 'missing params.filePaths (non-empty array of PDF paths)' };
  }
  const position = ['end', 'start', 'after'].includes(params?.position) ? params.position : 'end';
  const stateMod = await import('./core/state.js');
  const doc = stateMod.getActiveDocument();
  if (!doc?.pdfDoc) return { ok: false, error: 'no active document to merge into' };
  const pagesBefore = doc.pdfDoc.numPages;
  const pm = await import('./pdf/page-manager.js');
  let verslag;
  try {
    verslag = await pm.mergeFiles(filePaths, position);
  } catch (e) {
    return { ok: false, error: `merge failed: ${e?.message ?? e}` };
  }
  // Het samenvoegen slaat een bestand over zonder te falen (een geweigerde
  // voorbeeld-PDF, een onleesbaar bestand): het antwoord volgt wat er
  // werkelijk in kwam, niet hoeveel er gevraagd was.
  const { mergeAntwoord } = await import('./pdf/merge-verslag.js');
  const after = stateMod.getActiveDocument();
  return mergeAntwoord(verslag, {
    filePaths,
    position,
    pagesBefore,
    pagesAfter: after?.pdfDoc?.numPages ?? pagesBefore,
    filePath: after?.filePath,
  });
}

async function handleClearCaches() {
  const invoke = tauriInvoke();
  if (!invoke) return { ok: false, error: 'tauri invoke unavailable' };
  try {
    await invoke('clear_pdf_cache');
  } catch (e) {
    return { ok: false, error: `clear_pdf_cache invoke failed: ${e?.message ?? e}` };
  }
  // Also clear the JS-side ImageBitmap cache by re-importing renderer and
  // calling its export if available.
  try {
    const m = await import('./pdf/renderer.js');
    if (typeof m._clearJSBitmapCache === 'function') m._clearJSBitmapCache();
  } catch {}
  return { ok: true };
}

/** Dispatch a synthetic WheelEvent matching what the OS sends for ctrl+wheel.
 *  By default deltaY < 0 zooms in; the reverse-wheel preference flips it.
 *  Routes through the same .main-view listener the user's wheel hits, so we
 *  exercise the actual zoom path and not some test-only shortcut. */
async function handleWheelZoom(params) {
  const x = Number(params?.x);
  const y = Number(params?.y);
  const deltaY = Number(params?.deltaY ?? -120); // default wheel-up (one notch)
  const ctrlKey = params?.ctrlKey !== false;     // default true
  if (!Number.isFinite(x) || !Number.isFinite(y)) {
    return { ok: false, error: 'missing or invalid params.x/y' };
  }
  // Aim at .main-view (the actual wheel listener) but use elementFromPoint
  // for `target` so the event behaves like a real OS wheel event arriving
  // at whatever happens to be under the cursor.
  const mainView = document.querySelector('.main-view');
  const target = targetAt(x, y);
  if (!mainView) return { ok: false, error: '.main-view not found' };

  const wheelInit = {
    bubbles: true,
    cancelable: true,
    composed: true,
    view: window,
    clientX: x, clientY: y,
    screenX: x, screenY: y,
    button: 0, buttons: 0,
    ctrlKey, shiftKey: false, altKey: false, metaKey: false,
    deltaX: 0, deltaY, deltaZ: 0,
    deltaMode: 0, // 0 = pixel
  };
  const ev = new WheelEvent('wheel', wheelInit);
  // Dispatch from `target` so e.target / closest('canvas') match real OS
  // behavior; the event bubbles up to .main-view which has the listener.
  target.dispatchEvent(ev);
  return {
    ok: true, x, y, deltaY, ctrlKey,
    target: describeTarget(target),
  };
}

/** One full anchor-accuracy probe.
 *  1. Snapshot pre-zoom state at (x, y).
 *  2. Dispatch a ctrl+wheel event at (x, y).
 *  3. Wait for renderPage to settle.
 *  4. Snapshot post-zoom state.
 *  5. Report the displacement of the world-point that started under the cursor.
 *
 *  Anchor-error formula:
 *    Pre-zoom worldFraction = (x - pre.canvas.left) / pre.canvas.width
 *    Post-zoom worldScreenX = post.canvas.left + worldFraction * post.canvas.width
 *    error = worldScreenX - x   (in CSS px; |error| > ~3 = visible spring)
 */
async function handleZoomAnchorTest(params) {
  const x = Number(params?.x);
  const y = Number(params?.y);
  const direction = params?.direction === 'out' ? +1 : -1; // -1 → zoom in by default
  const deltaY = direction * 120;
  if (!Number.isFinite(x) || !Number.isFinite(y)) {
    return { ok: false, error: 'missing or invalid params.x/y' };
  }
  const pre = await _captureCanvasState(x, y);
  if (!pre || pre.canvas.width <= 0) {
    return { ok: false, error: 'pre-snapshot failed (canvas missing/zero-size)' };
  }
  // Dispatch the wheel event the same way the OS would.
  await handleWheelZoom({ x, y, deltaY, ctrlKey: true });
  // Wait for the in-flight renderPage to fully complete (counter back to 0).
  const idle = await _waitForRenderIdle(6000);
  // Capture post-zoom state.
  const post = await _captureCanvasState(x, y);
  if (!post) return { ok: false, error: 'post-snapshot failed', pre, idle };

  // Compute anchor error using pre-zoom worldFraction.
  const fractionX = pre.fractionX;
  const fractionY = pre.fractionY;
  const expectedScreenX = post.canvas.left + (fractionX ?? 0) * post.canvas.width;
  const expectedScreenY = post.canvas.top + (fractionY ?? 0) * post.canvas.height;
  const anchorErrorX = expectedScreenX - x;
  const anchorErrorY = expectedScreenY - y;
  const anchorErrorPx = Math.sqrt(anchorErrorX * anchorErrorX + anchorErrorY * anchorErrorY);

  return {
    ok: true,
    idle,
    pre,
    post,
    fractionX,
    fractionY,
    expectedScreenX,
    expectedScreenY,
    anchorErrorX,
    anchorErrorY,
    anchorErrorPx,
    // Pass-fail threshold: < 3 CSS px = imperceptible, < 8 = acceptable
    pass: anchorErrorPx < 3,
    acceptable: anchorErrorPx < 8,
  };
}

// ─── App control: tools, annotations, tabs, view, measurement scale ──────
//
// These handlers expose the remaining app surface to MCP clients so an
// external harness can script the editor end-to-end (draw annotations,
// manage tabs, save, change view mode) without synthetic mouse input.
// Same conventions as the handlers above: all app modules are imported
// lazily inside the handler, and every handler resolves to
// { ok: true, ... } or { ok: false, error } — never throws upward.

/** Redraw the annotation layer for the active document (single/continuous). */
async function _redrawActive() {
  const stateMod = await import('./core/state.js');
  const rendering = await import('./annotations/rendering.js');
  if (stateMod.getActiveDocument()?.viewMode === 'continuous') rendering.redrawContinuous();
  else rendering.redrawAnnotations();
}

// ── Annotatielagen (#468) ─────────────────────────────────────────────────
// De regels staan in annotations/annotatie-lagen-mcp.js; hier het document,
// de weergavenaam van de standaardlaag en het bijwerken van paneel en canvas.
async function _lagenMcp() {
  const regels = await import('./annotations/annotatie-lagen-mcp.js');
  const brug = await import('./bridge.js');
  return { regels, brug, standaardNaam: brug.annotationDefaultLayerName() };
}

/** Samenvatting van een annotatie, met de naam van haar laag (niet de standaardlaag). */
function _metLaag(regels, doc, ann, standaardNaam, s) {
  const naam = regels.annotatieLaagNaam(doc, ann, standaardNaam);
  if (naam) s.layer = naam;
  return s;
}

function _isNum(v) {
  return typeof v === 'number' && Number.isFinite(v);
}

/**
 * Krommen (#1169) in een opgave voor een polylijn of veelhoek: nagekeken en
 * in vaste vorm op `merged` gezet (of weggehaald als er geen kromme is).
 * Geeft een foutmelding, of null als het goed is. Andere soorten blijven
 * ongemoeid.
 */
async function _krommenInOpgave(type, props, merged) {
  if (!('curves' in props) || (type !== 'polyline' && type !== 'polygon')) return null;
  if (type === 'polygon' && props.points === undefined) {
    return "polygon: curves need the corners as points:[{x,y}, ...]";
  }
  const vorm = await import('./annotations/curve-shape.js');
  const k = vorm.leesKrommenOpgave(props.curves, merged.points.length, type === 'polygon');
  if (!k.ok) return `${type}: ${k.error}`;
  if (k.curves) merged.curves = k.curves;
  else delete merged.curves;
  return null;
}

/** True when `arr` is an array of at least `min` {x, y} points. */
function _validPoints(arr, min) {
  return Array.isArray(arr) && arr.length >= min &&
    arr.every(p => p && _isNum(p.x) && _isNum(p.y));
}

/** Plain-JSON deep copy of an annotation: drops functions, DOM/canvas/host
 *  objects and circular references so the result always serializes over IPC. */
function _sanitizeAnnotation(ann) {
  const seen = new WeakSet();
  return JSON.parse(JSON.stringify(ann, (key, value) => {
    if (typeof value === 'function') return undefined;
    if (typeof value === 'object' && value !== null) {
      const tag = Object.prototype.toString.call(value);
      // Keep plain objects/arrays; drop canvases, bitmaps, DOM nodes, etc.
      if (tag !== '[object Object]' && tag !== '[object Array]') return undefined;
      if (seen.has(value)) return undefined; // circular guard
      seen.add(value);
    }
    return value;
  }));
}

/** De oppervlakte van een meetvlak als getal in de eenheid waarin het blad
 *  hem toont (acres, hectares, ... of het kwadraat van de schaal-eenheid,
 *  #1129), zodat een aanroeper niet zelf hoeft om te rekenen. Null voor een
 *  andere annotatie of een vlak zonder gemeten waarde. */
function _vlakUitkomst(ann) {
  if (ann?.type !== 'measureArea') return null;
  const u = eenheden.vlakUitkomst(ann);
  return u && u.unit ? { value: u.value, unit: u.unit } : null;
}

/** Compact one-line summary used by app_list_annotations. */
function _summarizeAnnotation(a) {
  const s = { id: a.id, type: a.type, page: a.page ?? 1 };
  if (_isNum(a.x)) { s.x = a.x; s.y = a.y; }
  if (_isNum(a.width)) { s.width = a.width; s.height = a.height; }
  if (_isNum(a.startX)) {
    s.startX = a.startX; s.startY = a.startY;
    s.endX = a.endX; s.endY = a.endY;
  }
  const pts = a.points || a.path || a.controlPoints;
  if (Array.isArray(pts)) s.pointCount = pts.length;
  if (a.color != null) s.color = a.color;
  if (a.fillColor != null) s.fillColor = a.fillColor;
  if (typeof a.text === 'string' && a.text) {
    s.text = a.text.length > 200 ? a.text.slice(0, 200) + '…' : a.text;
  }
  if (a.measureText) s.measureText = a.measureText;
  const area = _vlakUitkomst(a);
  if (area) s.area = area;
  if (a.scaleString) s.scaleString = a.scaleString;
  if (a.locked) s.locked = true;
  return s;
}

/** Refresh measureText/measureValue/measureUnit (plus measurePixels for
 *  distances) from the annotation's own geometry and the position-aware
 *  document scale. An explicit caller-provided measureText is preserved. */
function _recomputeMeasureFields(ann, meas, userProps = {}) {
  const keepText = typeof userProps.measureText === 'string';
  if (ann.type === 'measureDistance') {
    // Een maat met een eigen schaal houdt die (zoals bij slepen, transforms.js);
    // de tekst volgt de opmaak van de maat of de viewport (core/maat-opmaak.js).
    let d;
    if (ann.measureScale) {
      const pixels = Math.hypot(ann.endX - ann.startX, ann.endY - ann.startY);
      d = { value: pixels * ann.measureScale, unit: ann.measureUnit || 'mm', pixels };
    } else {
      d = meas.calculateDistance(ann.startX, ann.startY, ann.endX, ann.endY, ann.page, ann);
    }
    ann.measureValue = d.value;
    ann.measureUnit = d.unit;
    ann.measurePixels = d.pixels;
    if (!keepText) ann.measureText = meas.maatlijnTekst(ann, d);
  } else if (ann.type === 'measureArea') {
    // Met de eigen schaal van het vlak als die er is (#536).
    // Waarde en eenheid blijven in het kwadraat van de schaal-eenheid; de
    // tekst volgt de weergave-eenheid van het vlak (measureAreaUnit, #1129).
    const a = meas.vlakMeting(ann);
    ann.measureValue = a.value;
    ann.measureUnit = a.unit;
    if (!keepText) ann.measureText = meas.vlakTekst(ann, a);
  } else if (ann.type === 'measurePerimeter') {
    const p = meas.calculatePerimeter(ann.points, ann.page, ann);
    ann.measureValue = p.value;
    ann.measurePixels = p.pixels;
    ann.measureUnit = p.unit;
    if (!keepText) ann.measureText = meas.formatMeasurement(p);
  }
}

async function handleSetTool(params) {
  const tool = params?.tool;
  if (typeof tool !== 'string' || !tool) {
    return { ok: false, error: 'missing or invalid params.tool' };
  }
  const stateMod = await import('./core/state.js');
  const registryMod = await import('./tools/tool-registry.js');
  const typeRegistryMod = await import('./plugins/annotation-type-registry.js');
  const known = registryMod.getTool(tool) != null ||
                typeRegistryMod.getAnnotationType(tool) != null;
  if (!known) {
    return { ok: false, error: `unknown tool: ${tool}` };
  }
  const managerMod = await import('./tools/manager.js');
  managerMod.setTool(tool);
  // setTool can refuse the switch (PDF/A read-only) — report what actually
  // became active so the client never has to guess.
  return { ok: true, requested: tool, current: stateMod.state.currentTool };
}

async function handleGetCurrentTool() {
  const stateMod = await import('./core/state.js');
  return { ok: true, tool: stateMod.state.currentTool };
}

/** Build the default props object for one annotation type. Mirrors the field
 *  names the interactive tools produce (see tools/annotation-creators.js and
 *  the per-tool modules) so MCP-created annotations are indistinguishable
 *  from hand-drawn ones. Returns { base, measure?, scaleRegion? } on success
 *  or { error } when required geometry is missing. */
async function _buildCreateProps(type, page, props) {
  const stateMod = await import('./core/state.js');
  const { randkleurenUitVoorkeur } = await import('./annotations/fill-utils.js');
  const prefs = stateMod.state.preferences || {};
  const p = props || {};

  const needRect = () =>
    (_isNum(p.x) && _isNum(p.y) && _isNum(p.width) && _isNum(p.height) && p.width > 0 && p.height > 0)
      ? null : { error: `type '${type}' requires numeric props x, y, width > 0, height > 0` };
  const needLine = () =>
    (_isNum(p.startX) && _isNum(p.startY) && _isNum(p.endX) && _isNum(p.endY))
      ? null : { error: `type '${type}' requires numeric props startX, startY, endX, endY` };
  const validHoles = () =>
    p.holes == null || (Array.isArray(p.holes) && p.holes.every(r => _validPoints(r, 3)));

  switch (type) {
    // Rect- and line-based shapes reuse the interactive creator so style
    // defaults stay in lock-step with what hand-drawing produces.
    case 'line':
    case 'arrow':
    case 'wall':
    case 'betonbalk':
    case 'box':
    case 'mask':
    case 'redaction':
    case 'viewport':
    case 'circle':
    case 'highlight':
    case 'cloud':
    case 'textbox': {
      const lineLike = type === 'line' || type === 'arrow' || type === 'wall' || type === 'betonbalk';
      const bad = lineLike ? needLine() : needRect();
      if (bad) return bad;
      const creators = await import('./tools/annotation-creators.js');
      const base = lineLike
        ? creators.buildAnnotationProps(type, p.startX, p.startY, p.endX, p.endY, null)
        : creators.buildAnnotationProps(type, p.x, p.y, p.x + p.width, p.y + p.height, null);
      if (!base) return { error: `could not build '${type}' props` };
      return { base };
    }

    case 'textHighlight': {
      // Tekstmarkering zoals de selectie of de tekstmodus van Markeren haar
      // maakt (#946): één quad per stuk tekst, [lb, rb, lo, ro] met {x, y}
      // in paginacoördinaten op 100%; op schuine tekst gedraaid. Vak, rects en
      // quadPoints volgen uit de quads (markering-quads.js).
      const quads = p.quads;
      if (!Array.isArray(quads) || quads.length === 0 || !quads.every(q => Array.isArray(q) && q.length === 4 && _validPoints(q, 4))) {
        return { error: "type 'textHighlight' requires props.quads: [[{x,y} x4], ...] (upper left, upper right, lower left, lower right)" };
      }
      const { tekstMarkeringUitQuads } = await import('./annotations/markering-quads.js');
      const geo = tekstMarkeringUitQuads(quads);
      if (!geo || !(geo.width > 0) || !(geo.height > 0)) {
        return { error: "type 'textHighlight': props.quads must span an area" };
      }
      return {
        base: { type, page, ...geo, color: p.color || '#FFFF00', opacity: _isNum(p.opacity) ? p.opacity : 0.3 },
        vasteGeometrie: ['quads', 'rects', 'quadPoints', 'textDir', 'x', 'y', 'width', 'height'],
      };
    }

    case 'link': {
      // Hyperlink (#953), dezelfde annotatie als het venster maakt: props.uri
      // of props.page (doelpagina, + view), op een vak of op quads. De
      // annotatie zelf staat op de `page` naast props (link-mcp.js).
      const { linkUitMcp, LINK_MCP_VASTE_VELDEN } = await import('./annotations/link/link-mcp.js');
      const aantal = stateMod.getActiveDocument()?.pdfDoc?.numPages ?? 1;
      const link = linkUitMcp(p, page, aantal);
      if (link.error) return { error: link.error };
      return { base: link.base, vasteGeometrie: LINK_MCP_VASTE_VELDEN };
    }

    case 'polygon': {
      // Veelhoek (#622): de hoekpunten zoals de tool ze hoek voor hoek
      // plaatst (points, minstens drie), of een vak voor een regelmatige
      // veelhoek (sides, standaard zes), zoals een sleep met de tool.
      const creators = await import('./tools/annotation-creators.js');
      const vh = await import('./annotations/veelhoek-punten.js');
      if (p.points !== undefined) {
        if (!_validPoints(p.points, 3)) {
          return { error: "type 'polygon' requires props.points: [{x,y}, ...] (>= 3) or x, y, width > 0, height > 0" };
        }
        return { base: creators.buildPolygonFromPoints(p.points, page), veelhoekPunten: true };
      }
      const bad = needRect();
      if (bad) return { error: "type 'polygon' requires props.points: [{x,y}, ...] (>= 3) or x, y, width > 0, height > 0" };
      const zijden = _isNum(p.sides) ? Math.max(3, Math.min(64, Math.round(p.sides))) : 6;
      const punten = vh.regelmatigeVeelhoekPunten({ x: p.x, y: p.y, width: p.width, height: p.height }, zijden);
      return { base: creators.buildPolygonFromPoints(punten, page), veelhoekPunten: true };
    }

    case 'polyline': {
      if (!_validPoints(p.points, 2)) {
        return { error: "type 'polyline' requires props.points: [{x,y}, ...] (>= 2)" };
      }
      return { base: {
        type, page,
        points: p.points.map(pt => ({ ...pt })),
        color: prefs.polylineStrokeColor || '#000000',
        strokeColor: prefs.polylineStrokeColor || '#000000',
        lineWidth: prefs.polylineLineWidth || 1,
        opacity: (prefs.polylineOpacity || 100) / 100,
      } };
    }

    case 'cloudPolyline': {
      if (!_validPoints(p.points, 2)) {
        return { error: "type 'cloudPolyline' requires props.points: [{x,y}, ...] (>= 2)" };
      }
      return { base: {
        type, page,
        points: p.points.map(pt => ({ ...pt })),
        ...randkleurenUitVoorkeur(prefs, 'cloud', 'cloudPolyline',
          prefs.polylineStrokeColor || '#000000'),
        lineWidth: prefs.cloudLineWidth || prefs.polylineLineWidth || 1,
        opacity: (prefs.cloudOpacity || 100) / 100,
      } };
    }

    case 'spline': {
      const pts = p.controlPoints || p.points;
      if (!_validPoints(pts, 3)) {
        return { error: "type 'spline' requires props.controlPoints (or points): [{x,y}, ...] (>= 3)" };
      }
      return { base: {
        type, page,
        controlPoints: pts.map(pt => ({ ...pt })),
        color: prefs.lineStrokeColor || '#000000',
        strokeColor: prefs.lineStrokeColor || '#000000',
        lineWidth: prefs.lineLineWidth || 1,
        opacity: (prefs.lineOpacity ?? 100) / 100,
      } };
    }

    case 'draw': {
      const pts = p.path || p.points;
      if (!_validPoints(pts, 2)) {
        return { error: "type 'draw' requires props.path (or points): [{x,y}, ...] (>= 2)" };
      }
      return { base: {
        type, page,
        path: pts.map(pt => ({ ...pt })),
        color: prefs.drawStrokeColor || '#000000',
        strokeColor: prefs.drawStrokeColor || '#000000',
        lineWidth: prefs.drawLineWidth || 2,
        opacity: (prefs.drawOpacity || 100) / 100,
      } };
    }

    case 'filledArea': {
      if (!_validPoints(p.points, 3)) {
        return { error: "type 'filledArea' requires props.points: [{x,y}, ...] (>= 3)" };
      }
      if (!validHoles()) {
        return { error: 'props.holes must be an array of point rings ([{x,y}, ...] each >= 3)' };
      }
      const pts = p.points.map(pt => ({ ...pt }));
      // Het omhullende vak loopt over ALLE ringen: een extra ring kan naast
      // de buitenring liggen en is dan een tweede deel, geen gat (#457).
      const alle = pts.slice();
      if (Array.isArray(p.holes)) for (const r of p.holes) if (Array.isArray(r)) alle.push(...r);
      const xs = alle.map(q => q.x), ys = alle.map(q => q.y);
      const base = {
        type, page,
        points: pts,
        ...randkleurenUitVoorkeur(prefs, 'filledArea', 'filledArea'),
        fillColor: prefs.filledAreaFillNone ? null : (prefs.filledAreaFillColor || '#cccccc'),
        lineWidth: prefs.filledAreaLineWidth ?? 1,
        borderStyle: prefs.filledAreaBorderStyle || 'solid',
        opacity: (prefs.filledAreaOpacity ?? 100) / 100,
        hatchPattern: prefs.filledAreaHatchPattern || 'none',
        hatchColor: prefs.filledAreaHatchColor || '#000000',
        hatchScale: prefs.filledAreaHatchScale ?? 100,
        hatchAngle: prefs.filledAreaHatchAngle ?? 0,
        // Bounding box for selection helpers - over alle ringen, want een
        // extra ring kan naast de buitenring liggen (#457).
        x: Math.min(...xs), y: Math.min(...ys),
        width: Math.max(...xs) - Math.min(...xs),
        height: Math.max(...ys) - Math.min(...ys),
      };
      if (Array.isArray(p.holes) && p.holes.length > 0) base.holes = p.holes;
      return { base };
    }

    case 'count': {
      if (!_isNum(p.x) || !_isNum(p.y)) {
        return { error: "type 'count' requires numeric props x, y" };
      }
      return { base: {
        type, page,
        x: p.x, y: p.y,
        categoryId: typeof p.categoryId === 'string' ? p.categoryId : null,
        number: _isNum(p.number) ? p.number : 1,
        markerStyle: p.markerStyle === 'symbol' ? 'symbol' : 'dot',
        symbolId: typeof p.symbolId === 'string' ? p.symbolId : undefined,
        color: p.color || '#e11d48',
        strokeColor: p.color || '#e11d48',
        opacity: 1,
      } };
    }

    case 'comment': {
      if (!_isNum(p.x) || !_isNum(p.y)) {
        return { error: "type 'comment' requires numeric props x, y" };
      }
      return { base: {
        type, page,
        x: p.x, y: p.y, width: 24, height: 24,
        text: typeof p.text === 'string' ? p.text : '',
        color: prefs.commentColor || '#FFFF00',
        fillColor: prefs.commentColor || '#FFFF00',
        icon: prefs.commentIcon || 'comment',
      } };
    }

    case 'callout': {
      const bad = needRect();
      if (bad) return bad;
      // Arrow tip defaults to the left of the box; knee/arm follow the same
      // geometry the interactive callout creator computes.
      const arrowX = _isNum(p.arrowX) ? p.arrowX : p.x - 40;
      const arrowY = _isNum(p.arrowY) ? p.arrowY : p.y + p.height / 2;
      const isLeft = arrowX < p.x + p.width / 2;
      const armOriginX = isLeft ? p.x : p.x + p.width;
      const armOriginY = Math.max(p.y, Math.min(p.y + p.height, arrowY));
      const armLength = Math.min(30, Math.abs(arrowX - armOriginX) * 0.4);
      const kneeX = isLeft ? armOriginX - armLength : armOriginX + armLength;
      return { base: {
        type, page,
        x: p.x, y: p.y, width: p.width, height: p.height,
        arrowX, arrowY, kneeX, kneeY: armOriginY, armOriginX, armOriginY,
        text: typeof p.text === 'string' ? p.text : '',
        ...randkleurenUitVoorkeur(prefs, 'callout', 'callout'),
        fillColor: prefs.calloutFillNone ? 'none' : (prefs.calloutFillColor || '#ffffff'),
        textColor: '#000000',
        fontSize: prefs.calloutFontSize || 12,
        fontFamily: prefs.calloutFontFamily || 'Arial',
        lineWidth: prefs.calloutBorderWidth || 1,
        borderStyle: prefs.calloutBorderStyle || 'solid',
        opacity: (prefs.calloutOpacity || 100) / 100,
      } };
    }

    case 'measureDistance': {
      const bad = needLine();
      if (bad) return bad;
      return { base: {
        type, page,
        startX: p.startX, startY: p.startY, endX: p.endX, endY: p.endY,
        color: prefs.measureDistStrokeColor || '#ff0000',
        strokeColor: prefs.measureDistStrokeColor || '#ff0000',
        lineWidth: prefs.measureDistLineWidth || 1,
        borderStyle: prefs.measureDistBorderStyle || 'solid',
        opacity: (prefs.measureDistOpacity || 100) / 100,
      }, measure: true };
    }

    case 'measureArea': {
      if (!_validPoints(p.points, 3)) {
        return { error: "type 'measureArea' requires props.points: [{x,y}, ...] (>= 3)" };
      }
      if (!validHoles()) {
        return { error: 'props.holes must be an array of point rings ([{x,y}, ...] each >= 3)' };
      }
      const base = {
        type, page,
        points: p.points.map(pt => ({ ...pt })),
        ...randkleurenUitVoorkeur(prefs, 'measureArea', 'measureArea', '#ff0000'),
        lineWidth: prefs.measureAreaLineWidth || 1,
        opacity: (prefs.measureAreaOpacity || 100) / 100,
        fillColor: prefs.measureAreaFillNone ? null : (prefs.measureAreaFillColor || null),
        borderStyle: prefs.measureAreaBorderStyle || 'dashed',
        hatchPattern: prefs.measureAreaHatchPattern || 'diagonal-left',
        hatchColor: prefs.measureAreaHatchColor || '#ff0000',
        hatchScale: prefs.measureAreaHatchScale ?? 100,
      };
      if (Array.isArray(p.holes) && p.holes.length > 0) base.holes = p.holes;
      return { base, measure: true };
    }

    case 'measurePerimeter': {
      if (!_validPoints(p.points, 2)) {
        return { error: "type 'measurePerimeter' requires props.points: [{x,y}, ...] (>= 2)" };
      }
      if (p.closed !== undefined && typeof p.closed !== 'boolean') {
        return { error: "props.closed must be a boolean for measurePerimeter" };
      }
      if (p.closed === true && p.points.length < 3) {
        return { error: "closed measurePerimeter requires at least 3 points" };
      }
      // Use the existing explicit closing vertex so measuring, rendering,
      // editing and PDF round-trips all see the same polyline geometry.
      const points = p.points.map(pt => ({ ...pt }));
      const first = points[0], last = points.at(-1);
      if (p.closed === true && (first.x !== last.x || first.y !== last.y)) {
        points.push({ ...first });
      }
      return { base: {
        type, page,
        points,
        color: prefs.measurePerimStrokeColor || '#ff0000',
        strokeColor: prefs.measurePerimStrokeColor || '#ff0000',
        lineWidth: prefs.measurePerimLineWidth || 1,
        opacity: (prefs.measurePerimOpacity || 100) / 100,
        borderStyle: prefs.measurePerimBorderStyle || 'dashed',
        startHead: prefs.measurePerimStartHead || 'none',
        endHead: prefs.measurePerimEndHead || 'none',
        headSize: prefs.measurePerimHeadSize || 12,
      }, measure: true, vasteGeometrie: ['points', 'closed'] };
    }

    case 'scaleRegion': {
      const bad = needRect();
      if (bad) return bad;
      return { base: {
        type, page,
        x: p.x, y: p.y, width: p.width, height: p.height,
        scaleString: p.scaleString || '1:100',
        units: p.units || 'mm',
        label: p.label || '',
        color: p.color || '#ff9800',
        lineWidth: 1.5,
        borderStyle: 'dashed',
        opacity: 1,
      }, scaleRegion: true };
    }

    case 'stamp':
    case 'signature':
    case 'image': {
      // Test/automation path: rect + optional SVG payload, passthrough.
      const bad = needRect();
      if (bad) return bad;
      return { base: {
        type, page,
        x: p.x, y: p.y, width: p.width, height: p.height,
        stampSvg: p.stampSvg || '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><circle cx="5" cy="5" r="4" fill="none" stroke="black"/></svg>',
        stampName: p.stampName || 'Stamp',
        color: p.color || '#000000',
        rotation: p.rotation || 0,
        opacity: 1,
      } };
    }

    case 'comment':
    case 'text': {
      if (!(_isNum(p.x) && _isNum(p.y))) {
        return { error: `type '${type}' requires numeric props.x/y` };
      }
      return { base: {
        type, page,
        x: p.x, y: p.y,
        text: p.text || 'Tekst',
        color: p.color || '#000000',
        fontSize: p.fontSize || 12,
        opacity: 1,
      } };
    }

    case 'parametricSymbol': {
      if (typeof p.symbolId !== 'string' || !p.symbolId) {
        return { error: "type 'parametricSymbol' requires props.symbolId (template id)" };
      }
      const reg = await import('./symbols/registry.js');
      const tpl = reg.getTemplate(p.symbolId);
      if (!tpl) return { error: `unknown template: ${p.symbolId}` };
      // Lijst-parameters (de onderdelen van een aanrecht) meteen genormaliseerd:
      // wat de assistent terugleest is wat er getekend staat.
      const params = reg.normalizeParams(tpl, { ...reg.defaultParams(tpl), ...(p.params || {}) });
      const ankerMod = await import('./symbols/anker.js');
      const anker = ankerMod.ankerArgument(p.anchor);
      if (!anker.ok) return { error: anker.error };
      // Bbox: explicit rect wins; otherwise real-world size at (x,y) centre
      // (steel profiles), falling back to the template's defaultSize.
      let rect;
      if (_isNum(p.x) && _isNum(p.y) && _isNum(p.width) && _isNum(p.height) && p.width > 0 && p.height > 0) {
        rect = { x: p.x, y: p.y, width: p.width, height: p.height };
      } else if (_isNum(p.x) && _isNum(p.y)) {
        const rs = await import('./symbols/real-size.js');
        const mm = typeof tpl.realSizeMm === 'function' ? tpl.realSizeMm(params) : null;
        if (mm && mm.height > 0) {
          const k = rs.pxPerMmAt(page, p.x, p.y);
          const hPx = mm.height * k;
          const wPx = mm.width > 0 ? mm.width * k : hPx * 4; // free-length beam
          // (x,y) is het gekozen ankerpunt van het symbool (standaard het
          // midden), met de rotatie meegerekend: bij anchor "back" is het
          // een punt op het wandvlak (#478).
          rect = ankerMod.vakUitAnker(
            { x: p.x, y: p.y }, wPx, hPx, _isNum(p.rotation) ? p.rotation : 0, anker.anker,
          );
        } else {
          const ds = tpl.defaultSize || { width: 80, height: 80 };
          rect = { x: p.x, y: p.y, width: ds.width, height: ds.height };
          // Schematization symbol: (x, y) is the node, the centre of the box.
          if (typeof tpl.breedteBijHoogte === 'function') {
            const bw = tpl.breedteBijHoogte(params, ds.height) || ds.width;
            rect = ankerMod.vakUitAnker(
              { x: p.x, y: p.y }, bw, ds.height, _isNum(p.rotation) ? p.rotation : 0, 'center',
            );
          }
        }
      } else {
        return { error: "type 'parametricSymbol' requires props.x, y (insert point) or a full x/y/width/height rect" };
      }
      return { base: {
        type, page,
        ...rect,
        symbolId: p.symbolId,
        params,
        color: p.color || '#000000',
        strokeColor: p.strokeColor || p.color || '#000000',
        lineWidth: _isNum(p.lineWidth) ? p.lineWidth : 1,
        rotation: _isNum(p.rotation) ? p.rotation : 0,
        opacity: _isNum(p.opacity) ? p.opacity : 1,
      } };
    }

    default:
      return { error: `unsupported annotation type: ${type}` };
  }
}

async function handleCreateAnnotation(params) {
  const type = params?.type;
  if (typeof type !== 'string' || !type) {
    return { ok: false, error: 'missing or invalid params.type' };
  }
  const props = (params?.props && typeof params.props === 'object' && !Array.isArray(params.props))
    ? params.props : {};
  const stateMod = await import('./core/state.js');
  const doc = stateMod.getActiveDocument();
  if (!doc?.pdfDoc) return { ok: false, error: 'no active document' };

  // Page: top-level param wins, then props.page, then the current page.
  // Bij een link is props.page de DOELpagina (#953), niet waar hij staat.
  let page = doc.currentPage || 1;
  const pageArg = params?.page ?? (type === 'link' ? undefined : props.page);
  if (pageArg != null) {
    page = Number(pageArg);
    const numPages = doc.pdfDoc?.numPages ?? 1;
    if (!Number.isInteger(page) || page < 1 || page > numPages) {
      return { ok: false, error: `page ${pageArg} out of range (doc has ${numPages} pages)` };
    }
  }

  const built = await _buildCreateProps(type, page, props);
  if (built.error) return { ok: false, error: built.error };

  // Caller props win over tool defaults; type and the page param are pinned.
  const merged = { ...built.base, ...props, type, page };
  // Eenheden (#1129). Een meetvlak kan zijn oppervlakte in acres, hectares of
  // een andere oppervlakte-eenheid tonen (`units` of `measureAreaUnit`); een
  // schaalgebied rekent in een lengte-eenheid. Een eenheid die niet kan wordt
  // geweigerd in plaats van stil te vervallen.
  let vlakEenheid = null;
  if (type === 'measureArea') {
    vlakEenheid = eenheden.vlakEenheidUitProps(props);
    if (!vlakEenheid.ok) return { ok: false, error: vlakEenheid.error };
    delete merged.units;
    // Zonder eigen keuze: de standaard van het gereedschap, zoals getekend.
    const eenheid = vlakEenheid.heeft
      ? vlakEenheid.unit
      : eenheden.oppervlakteEenheid(stateMod.state.preferences?.measureAreaDisplayUnit);
    if (eenheid) merged.measureAreaUnit = eenheid;
    else delete merged.measureAreaUnit;
  } else if (type === 'scaleRegion' && props.units != null) {
    const gelezen = eenheden.leesSchaalEenheid(props.units, eenheden.SCHAALGEBIED_EENHEDEN);
    if (!gelezen.ok) return { ok: false, error: `scaleRegion: ${gelezen.error}` };
    merged.units = gelezen.unit;
  }
  // Veelhoek: de geometrie (punten, vak, zijden) komt uit de bouwer — een
  // meegegeven vak of zijdenaantal beschreef alleen waar de punten liggen.
  if (built.veelhoekPunten) {
    for (const k of ['points', 'x', 'y', 'width', 'height', 'sides']) merged[k] = built.base[k];
  }
  {
    const krommenFout = await _krommenInOpgave(type, props, merged);
    if (krommenFout) return { ok: false, error: krommenFout };
  }
  // Tekstmarkering (#946): vak, rects en quads komen uit de quads; een
  // meegegeven x/y/width/height wordt genegeerd.
  if (built.vasteGeometrie) {
    for (const k of built.vasteGeometrie) {
      if (k in built.base) merged[k] = built.base[k];
      else delete merged[k];
    }
  }
  // parametricSymbol without an explicit rect: (x,y) was an INSERT POINT —
  // the builder centred a real-size bbox on it. Keep that computed bbox
  // instead of letting the raw x/y overwrite it as a top-left corner.
  if (type === 'parametricSymbol' && !(_isNum(props.width) && _isNum(props.height))) {
    merged.x = built.base.x;
    merged.y = built.base.y;
    merged.width = built.base.width;
    merged.height = built.base.height;
  }
  if (type === 'parametricSymbol') {
    // De parameters zoals de bouwer ze samenstelde (standaarden + invoer,
    // lijsten genormaliseerd); `anchor` is plaatsingsinvoer, geen veld.
    merged.params = built.base.params;
    delete merged.anchor;
  }
  // Laag (#468): `layer` naast props (of in props), op id of naam. Zonder
  // laag landt de annotatie op de huidige laag, net als met het gereedschap.
  const lagen = await _lagenMcp();
  const laag = lagen.regels.laagArgument(doc, params?.layer !== undefined ? params.layer : props.layer, lagen.standaardNaam);
  if (!laag.ok) return laag;
  delete merged.layer;
  if (laag.id !== undefined) merged.layer = laag.id === 'default' ? undefined : laag.id;

  const factory = await import('./annotations/factory.js');
  const meas = await import('./annotations/measurement.js');
  const ann = factory.createAnnotation(merged);
  if (built.measure) {
    // Compute measureText/value from geometry + the scale at the target page
    // BEFORE the undo snapshot so redo restores a complete annotation.
    _recomputeMeasureFields(ann, meas, props);
    // Kan de gevraagde eenheid hier? Een vlak zonder echte schaal is niet in
    // acres uit te drukken; een lengte volgt altijd de eenheid van de schaal.
    const eenheidFout = type === 'measureArea'
      ? (vlakEenheid?.heeft ? eenheden.vlakEenheidFout(ann.measureUnit, ann.measureAreaUnit) : null)
      : eenheden.lengteEenheidFout(props.units, ann.measureUnit, type);
    if (eenheidFout) return { ok: false, error: eenheidFout };
    if (type !== 'measureArea') delete ann.units;
  }

  doc.annotations.push(ann);
  const undoMod = await import('./core/undo-manager.js');
  undoMod.recordAdd(ann, { copy: true });

  if (built.scaleRegion) {
    // A new scale region changes the effective scale for everything inside
    // it — refresh all measurements (this also redraws).
    const srMod = await import('./annotations/scale-region.js');
    srMod.invalidateScaleRegionCache();
    meas.recalculateAllMeasurements();
  } else {
    await _redrawActive();
  }

  lagen.brug.refreshAnnotationLayers();
  return { ok: true, id: ann.id, annotation: _metLaag(lagen.regels, doc, ann, lagen.standaardNaam, _summarizeAnnotation(ann)) };
}

async function handleListAnnotations(params) {
  const stateMod = await import('./core/state.js');
  const doc = stateMod.getActiveDocument();
  if (!doc) return { ok: false, error: 'no active document' };
  let anns = doc.annotations || [];
  if (params?.page != null) {
    const page = Number(params.page);
    if (!Number.isInteger(page) || page < 1) {
      return { ok: false, error: 'invalid params.page (1-based integer)' };
    }
    anns = anns.filter(a => (a.page ?? 1) === page);
  }
  // Alleen de annotaties van één laag (#468), op id of naam.
  const lagen = await _lagenMcp();
  const gefilterd = lagen.regels.filterOpLaag(doc, anns, params?.layer, lagen.standaardNaam);
  if (!gefilterd.ok) return gefilterd;
  anns = gefilterd.annotations;
  return {
    ok: true,
    count: anns.length,
    annotations: anns.map(a => _metLaag(lagen.regels, doc, a, lagen.standaardNaam, _summarizeAnnotation(a))),
  };
}

async function handleGetAnnotation(params) {
  const id = params?.id;
  if (typeof id !== 'string' || !id) {
    return { ok: false, error: 'missing or invalid params.id' };
  }
  const stateMod = await import('./core/state.js');
  const doc = stateMod.getActiveDocument();
  if (!doc) return { ok: false, error: 'no active document' };
  const ann = (doc.annotations || []).find(a => a.id === id);
  if (!ann) return { ok: false, error: `annotation not found: ${id}` };
  const uit = { ok: true, annotation: _sanitizeAnnotation(ann) };
  const area = _vlakUitkomst(ann);
  if (area) uit.area = area;
  // Stramienlijn (#486): per uiteinde de koppeling met de andere uiteinden.
  const koppelMod = await import('./annotations/stramien-koppeling.js');
  if (koppelMod.isStramien(ann)) uit.gridAlignment = koppelMod.koppelingOverzicht(doc.annotations || [], ann);
  return uit;
}

// ─── Stramienkoppeling (#486) ────────────────────────────────────────────
// alignStart / alignEnd in app_update_annotation zijn geen velden maar een
// opdracht: true koppelt dat uiteinde met de uitgelijnde uiteinden van de
// andere stramienlijnen (zet het terug op hun lijn), false zet het los.

const _UITLIJN_FOUT = {
  'geen-uitgelijnde-uiteinden': 'no other grid line end on this page lies in line with this end (parallel, within tolerance)',
  vergrendeld: 'the grid line is locked',
  'geen-stramien': 'not a grid line',
};

async function _pasUitlijningToe(doc, ann, uitlijning) {
  const slotMod = await import('./annotations/stramien-slot.js');
  const fouten = [];
  for (const [eind, aan] of uitlijning) {
    const r = slotMod.schakelStramienSlot(ann, eind, aan, { doc, hertekenen: false });
    if (!r.ok) {
      fouten.push(`${eind === 'begin' ? 'alignStart' : 'alignEnd'}: ${_UITLIJN_FOUT[r.reden] || r.reden}`);
    }
  }
  return fouten;
}

// Keys that change an annotation's shape — used to decide whether a patch
// must trigger a measurement recompute / scale-region cache flush.
const _GEOMETRY_KEYS = [
  'x', 'y', 'width', 'height',
  'startX', 'startY', 'endX', 'endY',
  'points', 'holes', 'path', 'controlPoints', 'curves',
];

async function handleUpdateAnnotation(params) {
  const id = params?.id;
  if (typeof id !== 'string' || !id) {
    return { ok: false, error: 'missing or invalid params.id' };
  }
  const props = params?.props;
  // Een laag-wissel (#468) alleen mag ook: `layer` naast een lege props.
  const laagRef = params?.layer !== undefined ? params.layer : props?.layer;
  if (!props || typeof props !== 'object' || Array.isArray(props)
      || (Object.keys(props).length === 0 && laagRef === undefined)) {
    return { ok: false, error: 'missing or empty params.props' };
  }
  const stateMod = await import('./core/state.js');
  const doc = stateMod.getActiveDocument();
  if (!doc) return { ok: false, error: 'no active document' };
  const ann = (doc.annotations || []).find(a => a.id === id);
  if (!ann) return { ok: false, error: `annotation not found: ${id}` };
  const lagen = await _lagenMcp();
  const laag = lagen.regels.laagArgument(doc, laagRef, lagen.standaardNaam);
  if (!laag.ok) return laag;

  const factory = await import('./annotations/factory.js');
  const oldState = factory.cloneAnnotation(ann);

  // Stramienkoppeling (#486): alignStart / alignEnd (true = koppelen, false =
  // los). Alleen voor een stramienlijn.
  const koppelMod = await import('./annotations/stramien-koppeling.js');
  const uitlijning = [];
  if ('alignStart' in props) uitlijning.push(['begin', props.alignStart]);
  if ('alignEnd' in props) uitlijning.push(['einde', props.alignEnd]);
  if (uitlijning.length) {
    if (!koppelMod.isStramien(ann)) {
      return { ok: false, error: 'alignStart / alignEnd only apply to a grid line (parametricSymbol with symbolId "stramien")' };
    }
    if (uitlijning.some(([, aan]) => typeof aan !== 'boolean')) {
      return { ok: false, error: 'alignStart / alignEnd must be true (couple) or false (unlock)' };
    }
  }

  // id and type are immutable — silently drop them from the patch. De laag
  // gaat via assignLayer: een naam wordt een id, de standaardlaag geen veld.
  const { id: _id, type: _type, layer: _layer, alignStart: _as, alignEnd: _ae, ...ruwePatch } = props;
  if (uitlijning.length && Object.keys(ruwePatch).length === 0 && laag.id === undefined) {
    const undoMod = await import('./core/undo-manager.js');
    undoMod.beginUndoTransaction();
    let fouten;
    try { fouten = await _pasUitlijningToe(doc, ann, uitlijning); } finally { undoMod.endUndoTransaction(); }
    await _redrawActive();
    if (doc.selectedAnnotation && doc.selectedAnnotation.id === ann.id) {
      try {
        const panel = await import('./ui/panels/properties-panel.js');
        panel.showProperties(ann);
      } catch { /* panel refresh is best-effort */ }
    }
    const gridAlignment = koppelMod.koppelingOverzicht(doc.annotations || [], ann);
    if (fouten.length) return { ok: false, error: fouten.join('; '), id: ann.id, gridAlignment };
    return { ok: true, id: ann.id, gridAlignment, annotation: _sanitizeAnnotation(ann) };
  }
  // Technische wacht op maat en positie. Zonder deze controle kwam width 0,
  // een negatieve maat, NaN of tekst ongefilterd in het model en daarna (via
  // de JSON-kloon) als null in de undo-stapel. Een vorm mag willekeurig klein
  // zijn: elke positieve waarde wordt geaccepteerd.
  const maat = await import('./annotations/minimummaat.js');
  const heeftVak = maat.RECHTHOEK_VORMEN.has(ann.type)
    || (typeof ann.w === 'number' && typeof ann.h === 'number');
  let patch = ruwePatch;
  if (heeftVak) {
    const gecontroleerd = maat.valideerMaatPatch(ruwePatch);
    if (!gecontroleerd.ok) return { ok: false, error: gecontroleerd.error };
    patch = gecontroleerd.patch;
  }
  // Parametrisch symbool (#478): params worden SAMENGEVOEGD — wie alleen de
  // lengte van een aanrecht wijzigt, houdt zijn onderdelen — en daarna
  // krijgt het symbool weer zijn werkelijke maat (zoals in het
  // eigenschappenpaneel), tenzij de aanroeper zelf een maat meegeeft.
  const psParams = ann.type === 'parametricSymbol' && 'params' in patch;
  if (psParams) {
    const [ankerMod, reg] = await Promise.all([
      import('./symbols/anker.js'), import('./symbols/registry.js'),
    ]);
    const tpl = reg.getTemplate(ann.symbolId);
    patch = { ...patch, params: reg.normalizeParams(tpl, ankerMod.voegParamsSamen(ann.params, patch.params)) };
  }
  // Nieuwe params voor een stramienlijn vervangen de oude in hun geheel; de
  // koppeling van de uiteinden blijft staan tenzij de patch haar zelf noemt.
  if (koppelMod.isStramien(ann) && patch.params && typeof patch.params === 'object') {
    patch = { ...patch, params: koppelMod.bewaarKoppeling(ann.params, patch.params) };
  }
  // Nieuwe hoekpunten van een veelhoek (#622): het vak en het aantal zijden
  // volgen eruit, anders tekent het scherm ze in het oude vak.
  if (ann.type === 'polygon' && 'points' in patch) {
    if (!_validPoints(patch.points, 3)) {
      return { ok: false, error: "polygon points must be [{x,y}, ...] with at least 3 corners" };
    }
    const vh = await import('./annotations/veelhoek-punten.js');
    patch = { ...patch, ...vh.veelhoekUitPunten(patch.points) };
  }
  // Krommen van een polylijn of veelhoek (#1169): `curves` zet ze (null =
  // alles recht), in de coördinaten van `points`. Nieuwe punten zonder
  // krommen geven rechte segmenten: de oude krommen hoorden bij de oude punten.
  const metKrommen = (ann.type === 'polyline' || ann.type === 'polygon') && ('curves' in patch || 'points' in patch);
  if (metKrommen) {
    const punten = 'points' in patch ? patch.points : ann.points;
    if (!_validPoints(punten, ann.type === 'polygon' ? 3 : 2)) {
      return { ok: false, error: `${ann.type} points must be [{x,y}, ...]` };
    }
    const vorm = await import('./annotations/curve-shape.js');
    const k = vorm.leesKrommenOpgave('curves' in patch ? patch.curves : null, punten.length, ann.type === 'polygon');
    if (!k.ok) return { ok: false, error: `${ann.type}: ${k.error}` };
    patch = { ...patch, curves: k.curves };
  }
  // Eenheden (#1129): `units` / `measureAreaUnit` op een meetvlak is de
  // weergave-eenheid van de oppervlakte (ac, ha, m², ...; "auto" volgt weer
  // de schaal). Een lengte of omtrek volgt de schaal, een schaalgebied rekent
  // in een lengte-eenheid. Gecontroleerd vóór er iets aan de annotatie wijzigt.
  const meas = await import('./annotations/measurement.js');
  let vlakEenheid = null;
  if (ann.type === 'measureArea' && ('units' in patch || 'measureAreaUnit' in patch)) {
    vlakEenheid = eenheden.vlakEenheidUitProps(patch);
    if (!vlakEenheid.ok) return { ok: false, error: vlakEenheid.error };
    const fout = eenheden.vlakEenheidFout(meas.vlakMeting(ann).unit, vlakEenheid.unit);
    if (fout) return { ok: false, error: fout };
    const { units: _u, measureAreaUnit: _m, ...rest } = patch;
    patch = rest;
  } else if ((ann.type === 'measureDistance' || ann.type === 'measurePerimeter') && 'units' in patch) {
    const fout = eenheden.lengteEenheidFout(patch.units, ann.measureUnit || 'mm', ann.type);
    if (fout) return { ok: false, error: fout };
    const { units: _u, ...rest } = patch;
    patch = rest;
  } else if (ann.type === 'scaleRegion' && 'units' in patch) {
    const gelezen = eenheden.leesSchaalEenheid(patch.units, eenheden.SCHAALGEBIED_EENHEDEN);
    if (!gelezen.ok) return { ok: false, error: `scaleRegion: ${gelezen.error}` };
    patch = { ...patch, units: gelezen.unit };
  }
  const andereDikte = 'lineWidth' in patch && patch.lineWidth !== ann.lineWidth;
  Object.assign(ann, patch);
  // Zonder krommen geen veld: het model van een vorm zonder krommen.
  if (metKrommen && !patch.curves) delete ann.curves;
  if (vlakEenheid) {
    if (vlakEenheid.unit) ann.measureAreaUnit = vlakEenheid.unit;
    else delete ann.measureAreaUnit;
  }
  // Een andere randdikte laat een tekstinzet uit het bestand vallen (zie zetRanddikte).
  if (andereDikte && !('textPadding' in patch)) delete ann.textPadding;
  if (psParams && !('width' in patch) && !('height' in patch)) {
    const rs = await import('./symbols/real-size.js');
    rs.applyTemplateRealSize(ann, 'center');
  }
  if (laag.id !== undefined) {
    const { assignLayer } = await import('./annotations/annotatie-lagen.js');
    assignLayer([ann], laag.id);
  }
  ann.modifiedAt = new Date().toISOString();

  // Stempel-uiterlijk: kleur en lijndikte leven IN de SVG-bron (drawImage
  // kent geen tekenkleur/-dikte). Zelfde hooks als het eigenschappenpaneel,
  // anders zou een update via de brug stil niets doen (#341).
  if (ann.type === 'stamp' && ('color' in patch || 'lineWidth' in patch)) {
    const hooks = await import('./annotations/stamp-line-width.js');
    if ('lineWidth' in patch) hooks.applyStampLineWidth(ann);
    if ('color' in patch) hooks.applyStampColor(ann);
  }

  const geometryTouched = _GEOMETRY_KEYS.some(k => k in patch);
  const isMeasure = ann.type === 'measureDistance' ||
                    ann.type === 'measureArea' ||
                    ann.type === 'measurePerimeter';
  if (isMeasure && (geometryTouched || vlakEenheid)) {
    _recomputeMeasureFields(ann, meas, patch);
  }

  const undoMod = await import('./core/undo-manager.js');
  // Samen met alignStart / alignEnd: één ongedaan-stap.
  if (uitlijning.length) undoMod.beginUndoTransaction();
  let uitlijnFouten = [];
  try {
    undoMod.recordModify(ann.id, oldState, ann);
    if (uitlijning.length) uitlijnFouten = await _pasUitlijningToe(doc, ann, uitlijning);
  } finally {
    if (uitlijning.length) undoMod.endUndoTransaction();
  }

  if (ann.type === 'scaleRegion' &&
      (geometryTouched || 'scaleString' in patch || 'units' in patch)) {
    // Region bounds/scale changed → measurements inside must follow.
    const srMod = await import('./annotations/scale-region.js');
    srMod.invalidateScaleRegionCache();
    meas.recalculateAllMeasurements(); // also redraws
  } else {
    await _redrawActive();
  }

  // Keep the properties panel in sync when the patched annotation is selected.
  if (doc.selectedAnnotation && doc.selectedAnnotation.id === ann.id) {
    try {
      const panel = await import('./ui/panels/properties-panel.js');
      panel.showProperties(ann);
    } catch { /* panel refresh is best-effort */ }
  }

  if (laag.id !== undefined) {
    // Op een uitgezette of vergrendelde laag is ze niet meer te selecteren.
    await lagen.brug.annotationLayersChanged({ modified: false });
  }
  const resultaat = { ok: true, id: ann.id, annotation: _sanitizeAnnotation(ann) };
  const area = _vlakUitkomst(ann);
  if (area) resultaat.area = area;
  if (uitlijning.length) {
    resultaat.gridAlignment = koppelMod.koppelingOverzicht(doc.annotations || [], ann);
    if (uitlijnFouten.length) resultaat.warning = uitlijnFouten.join('; ');
  }
  return resultaat;
}

async function handleDeleteAnnotation(params) {
  const id = params?.id;
  if (typeof id !== 'string' || !id) {
    return { ok: false, error: 'missing or invalid params.id' };
  }
  const stateMod = await import('./core/state.js');
  const doc = stateMod.getActiveDocument();
  if (!doc) return { ok: false, error: 'no active document' };
  const index = (doc.annotations || []).findIndex(a => a.id === id);
  if (index === -1) return { ok: false, error: `annotation not found: ${id}` };

  const ann = doc.annotations[index];
  doc.annotations.splice(index, 1);
  const undoMod = await import('./core/undo-manager.js');
  undoMod.recordDelete(ann, index);

  // Drop it from the selection so the panel doesn't show a dead annotation.
  doc.selectedAnnotations = (doc.selectedAnnotations || []).filter(a => a.id !== id);
  if (doc.selectedAnnotation?.id === id) {
    doc.selectedAnnotation = doc.selectedAnnotations[0] ?? null;
    if (!doc.selectedAnnotation) {
      try {
        const panel = await import('./ui/panels/properties-panel.js');
        panel.hideProperties();
      } catch { /* best-effort */ }
    }
  }

  if (ann.type === 'scaleRegion') {
    const srMod = await import('./annotations/scale-region.js');
    const meas = await import('./annotations/measurement.js');
    srMod.invalidateScaleRegionCache();
    meas.recalculateAllMeasurements(); // also redraws
  } else {
    await _redrawActive();
  }
  return { ok: true, id, deletedType: ann.type };
}

async function handleSelectAnnotation(params) {
  const id = params?.id;
  if (typeof id !== 'string' || !id) {
    return { ok: false, error: 'missing or invalid params.id' };
  }
  const stateMod = await import('./core/state.js');
  const doc = stateMod.getActiveDocument();
  if (!doc) return { ok: false, error: 'no active document' };
  const ann = (doc.annotations || []).find(a => a.id === id);
  if (!ann) return { ok: false, error: `annotation not found: ${id}` };

  doc.selectedAnnotations = [ann];
  doc.selectedAnnotation = ann;
  try {
    const panel = await import('./ui/panels/properties-panel.js');
    panel.showProperties(ann);
  } catch { /* panel is best-effort */ }
  await _redrawActive();
  return { ok: true, id, type: ann.type, page: ann.page };
}

async function handleClearSelection() {
  const stateMod = await import('./core/state.js');
  const doc = stateMod.getActiveDocument();
  if (!doc) return { ok: false, error: 'no active document' };
  stateMod.clearSelection();
  try {
    const panel = await import('./ui/panels/properties-panel.js');
    panel.hideProperties();
  } catch { /* best-effort */ }
  await _redrawActive();
  return { ok: true };
}

async function handleUndo() {
  const undoMod = await import('./core/undo-manager.js');
  if (!undoMod.canUndo()) return { ok: false, error: 'nothing to undo' };
  await undoMod.undo();
  return { ok: true, canUndo: undoMod.canUndo(), canRedo: undoMod.canRedo() };
}

async function handleRedo() {
  const undoMod = await import('./core/undo-manager.js');
  if (!undoMod.canRedo()) return { ok: false, error: 'nothing to redo' };
  await undoMod.redo();
  return { ok: true, canUndo: undoMod.canUndo(), canRedo: undoMod.canRedo() };
}

async function handleListTabs() {
  const stateMod = await import('./core/state.js');
  const docs = stateMod.state.documents || [];
  return {
    ok: true,
    activeIndex: stateMod.state.activeDocumentIndex,
    tabs: docs.map((d, i) => ({
      index: i,
      fileName: d.fileName ?? null,
      filePath: d.filePath ?? null,
      modified: !!d.modified,
      active: i === stateMod.state.activeDocumentIndex,
      pageCount: d.pdfDoc?.numPages ?? 0,
      isUntitled: !!d.isUntitled,
      currentPage: d.currentPage ?? null,
      // Opened with a password: read-only; filePath is then the decrypted
      // working copy and originalFilePath the user's file.
      passwordProtected: !!d.passwordProtected,
      originalFilePath: d.originalFilePath ?? null,
      annotationCount: (d.annotations || []).length,
    })),
  };
}

/**
 * `pdf_stand` (#977): de stand in één klein antwoord, uit dezelfde handlers en
 * met dezelfde samenstelling als in de werkplek (core/werkplek-app.js).
 */
async function handleStand() {
  const [stateMod, { standUit }] = await Promise.all([import('./core/state.js'), import('./core/werkplek-app.js')]);
  const doc = stateMod.state.documents?.[stateMod.state.activeDocumentIndex];
  const selectie = () => (doc?.selectedAnnotations || []).map((a) => a?.id).filter((id) => id != null);
  return standUit(await handleListTabs(), await handleGetCurrentTool(), selectie);
}

async function handleSwitchTab(params) {
  const index = Number(params?.index);
  const stateMod = await import('./core/state.js');
  const total = stateMod.state.documents.length;
  if (!Number.isInteger(index) || index < 0 || index >= total) {
    return { ok: false, error: `index out of range (have ${total} tabs)` };
  }
  const tabsMod = await import('./ui/chrome/tabs.js');
  tabsMod.switchToTab(index);
  return { ok: true, activeIndex: stateMod.state.activeDocumentIndex };
}

async function handleCloseTab(params) {
  const index = Number(params?.index);
  const force = params?.force === true;
  const stateMod = await import('./core/state.js');
  const docs = stateMod.state.documents;
  if (!Number.isInteger(index) || index < 0 || index >= docs.length) {
    return { ok: false, error: `index out of range (have ${docs.length} tabs)` };
  }
  const save = params?.save === true;
  // Headless guard: closing a modified document without force would pop the
  // save/discard dialog and stall the bridge. Make the caller decide instead.
  if (docs[index].modified && !force && !save) {
    return { ok: false, error: 'document has unsaved changes — pass force:true to discard, save:true to save-and-close, or save first' };
  }
  const tabsMod = await import('./ui/chrome/tabs.js');
  if (docs[index].modified && save) {
    // Zoals app_save_pdf: vooraf vaststellen of opslaan handtekeningen
    // ongeldig maakt, want de vraag daarover wordt headless overgeslagen.
    let signaturesInvalidated = false;
    try {
      const verificatie = await import('./pdf/handtekeningen/verificatie.js');
      signaturesInvalidated = await verificatie.opslaanMaaktHandtekeningenOngeldig(docs[index]);
    } catch { /* best-effort */ }
    // Echte sluitvolgorde met opslaan (zelfde pad als de UI-dialoogkeuze
    // "Opslaan"), zonder native dialoog.
    const closed = await tabsMod.closeTab(index, false, 'save');
    if (!closed) return { ok: false, error: 'closeTab refused (save failed?)' };
    const antwoord = { ok: true, remainingTabs: stateMod.state.documents.length };
    if (signaturesInvalidated) antwoord.signaturesInvalidated = true;
    return antwoord;
  }
  // Always force here: the unsaved-changes policy was already enforced above.
  const closed = await tabsMod.closeTab(index, true);
  if (!closed) return { ok: false, error: 'closeTab refused' };
  return { ok: true, remainingTabs: stateMod.state.documents.length };
}

async function handleNewBlankPdf(params) {
  const widthPt = Number(params?.widthPt);
  const heightPt = Number(params?.heightPt);
  const pages = params?.pages != null ? Number(params.pages) : 1;
  if (!Number.isFinite(widthPt) || widthPt <= 0 || !Number.isFinite(heightPt) || heightPt <= 0) {
    return { ok: false, error: 'missing or invalid params.widthPt/heightPt (PDF points, > 0)' };
  }
  if (!Number.isInteger(pages) || pages < 1) {
    return { ok: false, error: 'invalid params.pages (integer >= 1)' };
  }
  const loaderMod = await import('./pdf/loader.js');
  try {
    await loaderMod.createBlankPDF(widthPt, heightPt, pages);
  } catch (e) {
    return { ok: false, error: `createBlankPDF: ${e?.message ?? e}` };
  }
  const stateMod = await import('./core/state.js');
  const doc = stateMod.getActiveDocument();
  return {
    ok: true,
    tabIndex: stateMod.state.activeDocumentIndex,
    fileName: doc?.fileName ?? null,
    pageCount: doc?.pdfDoc?.numPages ?? pages,
  };
}

// Een EPUB-boek slaat zijn aantekeningen in het boek zelf op (epub/epub-opslaan.js).
async function handleSaveEpub(doc, path) {
  // Een .pdf-pad zet het boek om naar PDF (standaardinstellingen); het tabblad blijft het boek met zijn eigen naam.
  if (path && !/\.epub$/i.test(path)) {
    if (!/\.pdf$/i.test(path)) return { ok: false, error: 'a book can only be saved as .epub or .pdf', path };
    const r = await (await import('./epub/epub-naar-pdf.js')).schrijfBoekAlsPdf(doc, path);
    return r.ok ? { ok: true, kind: 'pdf', path, pages: r.paginas, fallbackChapters: r.terugval, placeholderChapters: r.plaatshouders } : { ok: false, kind: 'pdf', error: r.error, path };
  }
  const ok = await (await import('./epub/epub-opslaan.js')).slaEpubOp(doc, { opslaanAls: !!path, pad: path });
  return ok ? { ok: true, path: path || doc.filePath, kind: 'epub' } : { ok: false, error: 'save reported failure' };
}

async function handleSavePdf(params) {
  const path = (typeof params?.path === 'string' && params.path) ? params.path : null;
  const stateMod = await import('./core/state.js');
  const doc = stateMod.getActiveDocument();
  if (doc?.epub) return handleSaveEpub(doc, path);
  if (!doc?.pdfDoc) return { ok: false, error: 'no active document' };
  // Opened with a password: read-only, never saved (not even as a copy).
  const pwMod = await import('./pdf/wachtwoord-pdf.js');
  if (pwMod.opslaanGeweigerd(doc)) {
    return { ok: false, error: 'document is read-only: it was opened with a password and cannot be saved', readOnly: true };
  }
  if (!path && (!doc.filePath || doc.isUntitled)) {
    // savePDF() without a real path falls through to the Save As file picker
    // — never acceptable on a headless bridge. The caller must supply a path.
    return { ok: false, error: 'document has no saved file path — pass params.path' };
  }
  // Alleen-lezen geopend (#1005): opslaan zonder pad wordt Opslaan als, en
  // die dialoog kan hier niet.
  if (!path && doc.bestandAlleenLezen) {
    return { ok: false, error: 'document was opened read-only (the file could not be reserved or is read-only) — pass params.path to save a copy', readOnly: true };
  }
  const invoke = tauriInvoke();
  if (path && invoke) {
    // Grant FS scope for arbitrary target paths (same mechanism as open).
    try { await invoke('allow_fs_scope', { path }); } catch { /* best-effort */ }
  }
  const saverMod = await import('./pdf/saver.js');
  // Headless: geen dialoog mogelijk, dus geen vraag over handtekeningen. Wel
  // vooraf vaststellen of opslaan ze ongeldig maakt, zodat het antwoord dat meldt.
  let signaturesInvalidated = false;
  try {
    const verificatie = await import('./pdf/handtekeningen/verificatie.js');
    signaturesInvalidated = await verificatie.opslaanMaaktHandtekeningenOngeldig(doc);
  } catch { /* best-effort */ }
  let success;
  try {
    success = path
      ? await saverMod.savePDFAs(doc, path, { zonderHandtekeningVraag: true })
      : await saverMod.savePDF(null, { zonderHandtekeningVraag: true }, doc);
  } catch (e) {
    return { ok: false, error: `savePDF: ${e?.message ?? e}` };
  }
  if (!success) return { ok: false, error: 'savePDF reported failure' };
  const antwoord = { ok: true, path: path || doc.filePath };
  if (signaturesInvalidated) antwoord.signaturesInvalidated = true;
  return antwoord;
}

async function handleSetViewMode(params) {
  const mode = params?.mode;
  // 'book' = boekweergave (doorlopende 2-op-1 spreads) — intern een continuous-
  // variant met bookSpread=true. 'facing' = twee pagina's naast elkaar als één
  // spread tegelijk, niet-doorlopend (facingSpread=true). Zie renderer.setViewMode.
  if (mode !== 'single' && mode !== 'continuous' && mode !== 'book' && mode !== 'facing') {
    return { ok: false, error: "params.mode must be 'single', 'continuous', 'book' or 'facing'" };
  }
  const stateMod = await import('./core/state.js');
  const doc = stateMod.getActiveDocument();
  if (!doc?.pdfDoc) return { ok: false, error: 'no active document' };
  const rendererMod = await import('./pdf/renderer.js');
  try {
    await rendererMod.setViewMode(mode);
  } catch (e) {
    return { ok: false, error: `setViewMode: ${e?.message ?? e}` };
  }
  // bookSpread/facingSpread meegeven zodat een client 'book'/'facing' van
  // 'continuous' kan onderscheiden.
  return { ok: true, viewMode: doc.viewMode, bookSpread: !!doc.bookSpread, facingSpread: !!doc.facingSpread };
}

async function handleFitPage() {
  const stateMod = await import('./core/state.js');
  if (!stateMod.getActiveDocument()?.pdfDoc) return { ok: false, error: 'no active document' };
  const rendererMod = await import('./pdf/renderer.js');
  try {
    await rendererMod.fitPage();
  } catch (e) {
    return { ok: false, error: `fitPage: ${e?.message ?? e}` };
  }
  const vp = window.__pdfViewport;
  const actual = vp?.active ? vp.zoom : (stateMod.getActiveDocument()?.scale ?? null);
  return { ok: true, actual };
}

async function handleFitWidth() {
  const stateMod = await import('./core/state.js');
  if (!stateMod.getActiveDocument()?.pdfDoc) return { ok: false, error: 'no active document' };
  const rendererMod = await import('./pdf/renderer.js');
  try {
    await rendererMod.fitWidth();
  } catch (e) {
    return { ok: false, error: `fitWidth: ${e?.message ?? e}` };
  }
  const vp = window.__pdfViewport;
  const actual = vp?.active ? vp.zoom : (stateMod.getActiveDocument()?.scale ?? null);
  return { ok: true, actual };
}

async function handleGetPageCount() {
  const stateMod = await import('./core/state.js');
  const doc = stateMod.getActiveDocument();
  if (!doc?.pdfDoc) return { ok: false, error: 'no active document' };
  return { ok: true, pageCount: doc.pdfDoc.numPages, currentPage: doc.currentPage ?? 1 };
}

async function handleGetPageText(params) {
  const textTools = await import('./text/mcp-text-tools.js');
  return textTools.getPageTextForMcp(params);
}

async function handleReplaceText(params) {
  const textTools = await import('./text/mcp-text-tools.js');
  return textTools.replaceTextForMcp(params);
}

async function handleTranslatePage(params) {
  const textTools = await import('./text/mcp-text-tools.js');
  return textTools.translatePageForMcp(params);
}

async function handleSetMeasureScale(params) {
  const pixelsPerUnit = Number(params?.pixelsPerUnit);
  if (!Number.isFinite(pixelsPerUnit) || pixelsPerUnit <= 0) {
    return { ok: false, error: 'missing or invalid params.pixelsPerUnit (> 0)' };
  }
  // Een schaal staat in een lengte-eenheid; acres en hectares zijn eenheden
  // van alleen oppervlakte en horen bij het meetvlak zelf (#1129).
  const gelezen = eenheden.leesSchaalEenheid(params?.unit);
  if (!gelezen.ok) return { ok: false, error: `params.unit: ${gelezen.error}` };
  const unit = gelezen.unit;
  const stateMod = await import('./core/state.js');
  const doc = stateMod.getActiveDocument();
  if (!doc) return { ok: false, error: 'no active document' };
  doc.measureScale = { pixelsPerUnit, unit, method: 'manual', scaleRatio: 0 };
  const meas = await import('./annotations/measurement.js');
  meas.saveDocumentScale();
  meas.recalculateAllMeasurements(); // refreshes measureText everywhere + redraws
  return { ok: true, measureScale: { pixelsPerUnit, unit } };
}

/**
 * Plattegrond-relaties (#450): een sparing hoort bij een wand, een ruimte bij
 * de wanden eromheen, een maat bij wat hij meet. Alle rekenkunde zit in
 * js/plattegrond/ — deze handler levert alleen de app-kant: het document, de
 * schaal op een punt, de twee annotatie-ingangen en één undo-stap per
 * opdracht.
 */
async function handleFloorplan(params) {
  return plattegrondInApp(params);
}

/**
 * De plattegrond-opdracht vanuit de app zelf (het maatketting-gereedschap):
 * precies dezelfde weg als `app_floorplan`, met één ongedaan-stap per aanroep.
 */
export async function plattegrondInApp(params) {
  const stateMod = await import('./core/state.js');
  const doc = stateMod.getActiveDocument();
  if (!doc?.pdfDoc) return { ok: false, error: 'no active document' };
  const realSize = await import('./symbols/real-size.js');
  const undoMod = await import('./core/undo-manager.js');
  const { plattegrondOpdracht } = await import('./plattegrond/mcp-plattegrond.js');
  // Gehoste deuren en ramen (#1229): het meebewegen moet geladen zijn voordat
  // een wand haar eerste opening krijgt.
  await (await import('./plattegrond/hosting-haak.js')).laadHostingKern();
  const conventie = await import('./plattegrond/blad-conventie-op-punt.js');

  let geraakt = false;
  const uit = await plattegrondOpdracht(params, {
    doc: {
      currentPage: doc.currentPage || 1,
      annotations: doc.annotations || [],
      paginas: doc.pdfDoc?.numPages ?? null,
    },
    pxPerMmAt: (page, x, y) => realSize.pxPerMmAt(page, x, y),
    // A sheet in feet or inches draws walls and room tags the US way (#1230).
    imperiaalOp: (page, x, y) => conventie.isImperiaalBladOpPunt(page, x, y),
    maak: async (type, page, props) => {
      geraakt = true;
      return handleCreateAnnotation({ type, page, props });
    },
    werkBij: async (id, props) => {
      geraakt = true;
      return handleUpdateAnnotation({ id, props });
    },
    verwijder: async (id) => {
      geraakt = true;
      return handleDeleteAnnotation({ id });
    },
    // Tekenvolgorde (ruimten achter wanden en kozijnen): dezelfde undo-stap
    // als het z-order-menu, binnen de transactie van de opdracht.
    herorden: async (ids) => {
      const lijst = doc.annotations || [];
      const perId = new Map(lijst.map((a) => [a.id, a]));
      if (!Array.isArray(ids) || ids.length !== lijst.length || ids.some((id) => !perId.has(id))) {
        return { ok: false, error: 'order must list every annotation once' };
      }
      const oud = lijst.map((a) => a.id);
      lijst.splice(0, lijst.length, ...ids.map((id) => perId.get(id)));
      undoMod.recordAnnotationOrder(oud, ids);
      geraakt = true;
      return { ok: true };
    },
    // Alles wat één opdracht aanmaakt of wijzigt gaat in één undo-stap, zodat
    // Ctrl+Z een hele gevel (of een hele verversing) in één keer terugdraait.
    transactie: async (fn) => {
      undoMod.beginUndoTransaction();
      try { await fn(); } finally { undoMod.endUndoTransaction(); }
    },
  });
  if (geraakt) await _redrawActive();
  return uit;
}

/**
 * Gevelelementen (#475): vliesgevel en kozijn — één object met stijlen op de
 * veldgrenzen en een paneel per veld. Aanmaken (los langs een lijn of in een
 * wand, die dan onderbroken wordt), stijlen toevoegen/verwijderen/
 * verschuiven/wisselen, panelen wisselen en terugvragen. De rekenkunde zit
 * in js/gevelelement/; hier alleen de app-kant, met één undo-stap per
 * aanroep.
 */
async function handleFacadeElement(params) {
  const stateMod = await import('./core/state.js');
  const doc = stateMod.getActiveDocument();
  if (!doc?.pdfDoc) return { ok: false, error: 'no active document' };
  const realSize = await import('./symbols/real-size.js');
  const undoMod = await import('./core/undo-manager.js');
  const { gevelelementOpdracht } = await import('./gevelelement/mcp-gevelelement.js');

  let geraakt = false;
  const uit = await gevelelementOpdracht(params, {
    doc: {
      currentPage: doc.currentPage || 1,
      annotations: doc.annotations || [],
      paginas: doc.pdfDoc?.numPages ?? null,
    },
    pxPerMmAt: (page, x, y) => realSize.pxPerMmAt(page, x, y),
    maak: async (type, page, props) => {
      geraakt = true;
      return handleCreateAnnotation({ type, page, props });
    },
    werkBij: async (id, props) => {
      geraakt = true;
      return handleUpdateAnnotation({ id, props });
    },
    verwijder: async (id) => {
      geraakt = true;
      return handleDeleteAnnotation({ id });
    },
    transactie: async (fn) => {
      undoMod.beginUndoTransaction();
      try { await fn(); } finally { undoMod.endUndoTransaction(); }
    },
  });
  if (geraakt) await _redrawActive();
  return uit;
}

/** Accounts sign-in state — deactivated (cloud accounts feature removed from
 *  this build). Reports signed-out so external MCP clients degrade gracefully. */
async function handleAccountsStatus() {
  return { ok: true, signedIn: false, user: null, brand: null, unavailable: true };
}

/** Authenticated accounts API call — deactivated (cloud accounts feature removed
 *  from this build). */
async function handleAccountsFetch() {
  return { ok: false, error: 'accounts feature not available in this build' };
}

/** Return take-off totals for a named schedule (or all schedules). Numeric
 *  columns are summed into grand totals and per-group subtotals; image
 *  columns are reported as counts, never as data-URLs. Schedules are shared
 *  by the whole app; the totals come from the active document, which the
 *  answer names (#1130). */
async function handleGetTakeoff(params) {
  // Oppervlaktekolommen in een gevraagde eenheid (#1129): ac, ha, m², ...
  // De staat zelf verandert niet; alleen dit antwoord rekent om.
  let areaUnit = null;
  if (params?.areaUnit != null) {
    const gelezen = eenheden.leesVlakEenheid(params.areaUnit);
    if (!gelezen.ok) return { ok: false, error: `params.areaUnit: ${gelezen.error}` };
    areaUnit = gelezen.unit;
  }
  const { configMetOppervlakteEenheid } = await import('./quantities/staat-oppervlakte-eenheid.js');

  const store = await import('./solid/stores/schedulesStore.js');
  const stateMod = await import('./core/state.js');
  const docNaam = stateMod.getActiveDocument()?.fileName ?? null;
  const all = store.schedules();
  if (!all.length) return { ok: true, document: docNaam, schedules: [], note: 'no schedules defined' };

  const wanted = (s) => {
    const r = store.buildResultForSchedule(
      areaUnit ? { ...s, config: configMetOppervlakteEenheid(s.config, areaUnit) } : s);
    const numCols = r.columns.filter(c => c.kind === 'number');
    return {
      id: s.id,
      name: s.name,
      count: r.count,
      columns: r.columns.map(c => ({ key: c.key, label: c.label, unit: c.unit || '', kind: c.kind })),
      grandTotals: Object.fromEntries(numCols.map(c => [c.key, r.grandTotals[c.key] ?? null])),
      groups: r.groups.map(g => ({
        key: g.key,
        count: g.rows.length,
        subtotals: Object.fromEntries(numCols.map(c => [c.key, g.subtotals[c.key] ?? null])),
      })),
    };
  };

  const sel = params?.scheduleId
    ? all.filter(s => s.id === params.scheduleId)
    : (params?.name ? all.filter(s => s.name === params.name) : all);
  if ((params?.scheduleId || params?.name) && !sel.length) {
    return { ok: false, error: `schedule not found: ${params.scheduleId || params.name}` };
  }
  return { ok: true, document: docNaam, schedules: sel.map(wanted) };
}

// ── Staten (#1130) ────────────────────────────────────────────────────────
// De regels staan in quantities/schedule-mcp.js; hier de store, het document
// en de ongedaan-stap. Een staat is een definitie die de hele app deelt; de
// cijfers komen uit het actieve document.

/** Naam en/of config van een staat in de store zetten. */
function _werkStaatBij(store, id, wijziging) {
  if (wijziging.name !== undefined) store.renameSchedule(id, wijziging.name);
  if (wijziging.config !== undefined) store.updateScheduleConfig(id, wijziging.config);
}

/** Maak (of hergebruik) een staat en zet hem als tabel op de tekening.
 *  Zonder scheduleId wordt er een nieuwe staat uit een sjabloon gemaakt;
 *  `config` gaat over het sjabloon (of de bestaande staat) heen. De config
 *  wordt eerst gecontroleerd: bij een fout wordt er niets aangemaakt. De tabel
 *  zelf wordt door de app opgebouwd uit de actuele annotaties — de aanroeper
 *  levert dus geen celwaarden aan, alleen waar de staat over gaat en waar hij
 *  komt. */
async function handlePlaceSchedule(params) {
  const stateMod = await import('./core/state.js');
  const doc = stateMod.getActiveDocument();
  const store = await import('./solid/stores/schedulesStore.js');
  const regels = await import('./quantities/schedule-mcp.js');
  const sjablonen = await import('./quantities/schedule-templates.js');
  const drop = await import('./quantities/schedule-drop.js');
  // The item list loads on demand (issues 1401/1589): have it ready, also for
  // the first call, when this schedule reads it.
  const gevraagd = store.schedules().find((s) => s.id === params?.scheduleId || (params?.name && s.name === params.name));
  const metPosten = params?.templateId === 'estimate' || !!doc?.postenlijst
    || /"(item(Code|Description|Unit|Quantity|Price|Amount|Note|Count)?|col_\w+)"/.test(JSON.stringify([params?.config, gevraagd?.config]));
  let posten = null;
  if (metPosten) {
    posten = await (await import('./posten/haken.js')).laadPostenApp();
    await posten.ready();
    if (doc?.pdfDoc) await posten.ensureList(doc);
  }
  const uit = regels.plaatsStaat(params, {
    doc: doc?.pdfDoc ? { currentPage: doc.currentPage, numPages: doc.pdfDoc.numPages } : null,
    lijst: () => store.schedules(),
    sjabloon: (id) => (id === 'estimate' && posten ? { config: posten.ESTIMATE_CONFIG } : sjablonen.getTemplateById(id)),
    sjabloonIds: () => [...sjablonen.STANDARD_SCHEDULE_TEMPLATES.map((t) => t.id), 'estimate'],
    voegToe: (gegevens) => store.addScheduleWithConfig(
      params?.templateId === 'estimate' && !params?.name && posten ? { ...gegevens, name: posten.estimateName() } : gegevens),
    werkBij: (id, wijziging) => _werkStaatBij(store, id, wijziging),
    verwijder: (id) => store.removeSchedule(id),
    plaats: (id, x, y, page) => drop.placeScheduleAt(id, x, y, page),
  });
  // Uit welk document de cijfers in de tabel komen.
  if (uit.ok) uit.document = doc.fileName ?? null;
  return uit;
}

/** Een staat hernoemen en/of zijn config aanpassen, zonder iets te plaatsen. */
async function handleUpdateSchedule(params) {
  const store = await import('./solid/stores/schedulesStore.js');
  const regels = await import('./quantities/schedule-mcp.js');
  return regels.werkStaatBij(params, {
    lijst: () => store.schedules(),
    werkBij: (id, wijziging) => _werkStaatBij(store, id, wijziging),
  });
}

/** Een staat verwijderen, samen met zijn geplaatste tabellen in het actieve
 *  document. De tabellen en de staat gaan in ÉÉN ongedaan-stap weg; zonder
 *  geplaatste tabellen verandert het document niet en komt er geen stap. */
async function handleDeleteSchedule(params) {
  const stateMod = await import('./core/state.js');
  const store = await import('./solid/stores/schedulesStore.js');
  const regels = await import('./quantities/schedule-mcp.js');
  const undoMod = await import('./core/undo-manager.js');
  const doc = stateMod.getActiveDocument();
  let geraakt = false;
  const uit = regels.verwijderStaat(params, {
    lijst: () => store.schedules(),
    annotaties: () => doc?.annotations || [],
    elders: (id) => (stateMod.state.documents || [])
      .filter((d) => d && d.id !== doc?.id)
      .reduce((n, d) => n + regels.tabellenVanStaat(d.annotations, id).length, 0),
    verwijder: (staat, index, tabellen) => {
      if (!tabellen.length) { store.removeSchedule(staat.id); return; }
      geraakt = true;
      const definitie = JSON.parse(JSON.stringify(staat));
      undoMod.beginUndoTransaction();
      try {
        undoMod.recordBulkDelete(tabellen);
        // Op id, en ter plekke uit de lijst van het document (achteraan
        // beginnen): het document bewaart bij toewijzen een kopie.
        const weg = new Set(tabellen.map((a) => a.id));
        const isWeg = (a) => !!a && weg.has(a.id);
        for (let i = doc.annotations.length - 1; i >= 0; i--) {
          if (isWeg(doc.annotations[i])) doc.annotations.splice(i, 1);
        }
        doc.selectedAnnotations = (doc.selectedAnnotations || []).filter((a) => !isWeg(a));
        if (isWeg(doc.selectedAnnotation)) doc.selectedAnnotation = doc.selectedAnnotations[0] || null;
        undoMod.execute({ type: 'removeSchedule', schedule: definitie, index });
        store.removeSchedule(staat.id);
      } finally {
        undoMod.endUndoTransaction();
      }
    },
  });
  if (geraakt) {
    if (!doc.selectedAnnotation) {
      try {
        const panel = await import('./ui/panels/properties-panel.js');
        panel.hideProperties();
      } catch { /* best-effort */ }
    }
    await _redrawActive();
  }
  return uit;
}

/** Maat van een profielsymbool uit de symbolenbibliotheek, in werkelijke mm.
 *  Levert null als het symbool geen werkelijke maat kent. */
function _profielMaat(reg, symbolId, maat) {
  const tpl = reg.getTemplate(symbolId);
  if (!tpl || typeof tpl.realSizeMm !== 'function') return null;
  const mm = tpl.realSizeMm({ ...reg.defaultParams(tpl), maat, aanzicht: 'doorsnede' });
  return (mm && mm.width > 0 && mm.height > 0)
    ? { breedteMm: mm.width, hoogteMm: mm.height } : null;
}

/** Kent dit symbool de gevraagde `maat`? Een template zonder maat-keuzelijst
 *  legt niets vast en gaat altijd akkoord. */
function _profielMaatBestaat(reg, symbolId, maat) {
  const tpl = reg.getTemplate(symbolId);
  if (!tpl) return false;
  const veld = (tpl.params || []).find(p => p.key === 'maat');
  if (!veld || !Array.isArray(veld.options)) return true;
  return veld.options.some(o => (typeof o === 'string' ? o : o?.value) === maat);
}

/** Zet een constructieplattegrond uit: stramien, kolommen, balken, vloervelden
 *  met overspanningsrichting, positie-aanduidingen en (optioneel) de staat.
 *
 *  De rekenslag staat in drafting/constructie/ (puur en los getest); deze brug
 *  voert hem uit. Alles wat er bij komt zit in EEN ongedaan-stap, zodat een
 *  misgeplaatste plattegrond met een enkele Ctrl+Z weer weg is. `dryRun`
 *  rekent alleen, zonder ook maar iets op de tekening te zetten. */
async function handleStructuralLayout(params) {
  const stateMod = await import('./core/state.js');
  const doc = stateMod.getActiveDocument();
  if (!doc?.pdfDoc) return { ok: false, error: 'no active document' };

  const spec = (params && typeof params === 'object' && !Array.isArray(params)) ? { ...params } : {};
  const droogloop = spec.dryRun === true;

  // Pagina: zelfde regels als app_create_annotation.
  let page = doc.currentPage || 1;
  const paginaArg = spec.page ?? spec.pagina;
  if (paginaArg != null) {
    page = Number(paginaArg);
    const numPages = doc.pdfDoc?.numPages ?? 1;
    if (!Number.isInteger(page) || page < 1 || page > numPages) {
      return { ok: false, error: `page ${paginaArg} out of range (doc has ${numPages} pages)` };
    }
  }
  spec.pagina = page;
  delete spec.page;

  const reg = await import('./symbols/registry.js');
  const planMod = await import('./drafting/constructie/constructieplan.js');
  // Eigen koppelsleutel per plan: de bollen van dit raster schuiven samen
  // mee, maar niet met die van een ander raster op hetzelfde blad (#486).
  const koppelMod = await import('./annotations/stramien-koppeling.js');
  const uitkomst = planMod.bouwConstructieplan(spec, {
    kentMaat: (symbolId, maat) => _profielMaatBestaat(reg, symbolId, maat),
    maatVanProfiel: (symbolId, maat) => _profielMaat(reg, symbolId, maat),
    koppelSleutel: koppelMod.nieuwGroepsId(),
  });
  if (!uitkomst.ok) return { ok: false, error: uitkomst.fout, code: uitkomst.code };

  const samenvatting = uitkomst.samenvatting;
  if (droogloop) {
    return {
      ok: true, dryRun: true, page, summary: samenvatting,
      measureScale: uitkomst.meetschaal,
      schedule: uitkomst.staat,
      planned: uitkomst.annotaties.map(a => ({ role: a.rol, ref: a.id, type: a.type })),
    };
  }

  // De meetschaal eerst: daarna meet elke meting in dezelfde werkelijkheid als
  // waarin het raster is uitgezet.
  let meetschaal = null;
  if (spec.setMeasureScale !== false) {
    const r = await handleSetMeasureScale(uitkomst.meetschaal);
    if (r?.ok) meetschaal = r.measureScale;
  }

  const factory = await import('./annotations/factory.js');
  const undoMod = await import('./core/undo-manager.js');
  const gemaakt = [];
  let staatResultaat = null;

  // EERST alles opbouwen, PAS DAARNA plaatsen: struikelt een opgave, dan staat
  // er nog niets op de tekening dat de gebruiker moet opruimen.
  const klaar = [];
  for (const opgave of uitkomst.annotaties) {
    const built = await _buildCreateProps(opgave.type, page, opgave.props);
    if (built.error) return { ok: false, error: `${opgave.rol} ${opgave.id}: ${built.error}` };
    const merged = { ...built.base, ...opgave.props, type: opgave.type, page };
    // Een parametrisch symbool zonder eigen kader kreeg (x,y) als INVOEGPUNT;
    // de bouwer heeft er een kader op werkelijke maat omheen gezet.
    if (opgave.type === 'parametricSymbol'
        && !(_isNum(opgave.props.width) && _isNum(opgave.props.height))) {
      merged.x = built.base.x;
      merged.y = built.base.y;
      merged.width = built.base.width;
      merged.height = built.base.height;
    }
    // Veelhoek (#622): de geometrie komt uit de bouwer (punten en vak samen).
    if (built.veelhoekPunten) {
      for (const k of ['points', 'x', 'y', 'width', 'height', 'sides']) merged[k] = built.base[k];
    }
    if (built.vasteGeometrie) {
      for (const k of built.vasteGeometrie) {
        if (k in built.base) merged[k] = built.base[k];
        else delete merged[k];
      }
    }
    klaar.push({ opgave, merged });
  }

  undoMod.beginUndoTransaction();
  try {
    for (const { opgave, merged } of klaar) {
      const ann = factory.createAnnotation(merged);
      doc.annotations.push(ann);
      undoMod.recordAdd(ann, { copy: true });
      gemaakt.push({ id: ann.id, role: opgave.rol, ref: opgave.id, type: opgave.type });
    }

    if (uitkomst.staat) {
      staatResultaat = await handlePlaceSchedule({
        templateId: uitkomst.staat.templateId,
        name: uitkomst.staat.name,
        config: uitkomst.staat.config,
        page: uitkomst.staat.page ?? page,
        x: uitkomst.staat.x, y: uitkomst.staat.y,
      });
    }
  } finally {
    undoMod.endUndoTransaction();
  }

  await _redrawActive();
  return {
    ok: true, page, summary: samenvatting,
    measureScale: meetschaal,
    created: gemaakt.length,
    annotations: gemaakt,
    schedule: staatResultaat && staatResultaat.ok
      ? { scheduleId: staatResultaat.scheduleId, annotationId: staatResultaat.annotationId, rowCount: staatResultaat.rowCount }
      : (staatResultaat || null),
  };
}

// ─── Generic UI drivers: click / inspect any element by CSS selector ─────
//
// The ribbon renders only the ACTIVE tab's content (SolidJS <Match>), so a
// button that lives on an inactive tab simply does not exist in the DOM.
// `_findElementAcrossTabs` therefore walks the ribbon tab strip (clicking
// each tab button and giving Solid ~150 ms to mount the content) until the
// selector matches: first the built-in tabs, then the extension tabs (#551)
// and tab buttons an extension put into the DOM itself (#584). Contextual
// tabs (Opmaak/Schikken/Afbeelding) only have a tab button while a matching
// selection exists — otherwise their content is unreachable and the element
// is reported as not found. The tab rules (command ids, order, activatedTab)
// live in core/mcp-lint-opdrachten.js.

function _isElementDisabled(el) {
  return el.disabled === true ||
         el.getAttribute?.('aria-disabled') === 'true' ||
         el.classList?.contains('disabled') === true;
}

const _wacht = (ms) => new Promise((r) => setTimeout(r, ms));
// Loaded once; the sync tab helpers below run after the first await of it.
let _lintRegelsModule = null;
const _lintRegels = async () => (_lintRegelsModule ??= await import('./core/mcp-lint-opdrachten.js'));

/** The tab name of a tab button: data-tab, `#<id>` or its aria-controls panel. */
function _naamVanTabKnop(el) {
  return _lintRegelsModule.tabNaam({
    dataTab: el.getAttribute('data-tab') || '', id: el.id || '', ariaControls: el.getAttribute('aria-controls') || '',
  });
}

/** The ribbon tab on screen. The DOM wins over the ribbon store: a tab button
 *  an extension put into the DOM itself shows its tab outside the store. */
async function _actiefTabblad() {
  let storeTab = null;
  try {
    const store = await import('./solid/stores/ribbonStore.js');
    storeTab = store.activeTab();
  } catch {
    // store unavailable
  }
  try {
    const { actiefTabblad } = await _lintRegels();
    const knoppen = _lintTabKnoppen().map(({ tab, el }) => ({
      tab, actief: el.classList.contains('active') || el.getAttribute('aria-selected') === 'true',
    }));
    return actiefTabblad(knoppen, storeTab);
  } catch {
    return storeTab;
  }
}

/** Every tab button of the ribbon in DOM order: built-in tabs, extension
 *  tabs (#551) and tab buttons an extension put into the DOM itself. A tab is
 *  named by its data-tab, else `#<id>`, else the panel in aria-controls
 *  (`tab-<name>` gives `<name>`); File is not a tab. */
function _lintTabKnoppen() {
  const uit = [];
  const gezien = new Set();
  for (const el of document.querySelectorAll('.ribbon-tab')) {
    if (el.classList.contains('file-tab')) continue;
    const tab = _naamVanTabKnop(el);
    if (!tab || gezien.has(tab)) continue;
    gezien.add(tab);
    uit.push({ tab, el });
  }
  return uit;
}

function _tabKnop(tab) {
  return _lintTabKnoppen().find((t) => t.tab === tab)?.el ?? null;
}

/** The tab of a tab button (or of an element inside one), or null. */
function _tabVanKnop(el) {
  const knop = el?.closest?.('.ribbon-tab');
  if (!knop || knop.classList.contains('file-tab')) return null;
  return _naamVanTabKnop(knop);
}

/** Load the chunk of a built-in ribbon tab (#454); extension tabs are there already. */
async function _laadTab(tab) {
  try {
    const { laadLintTab } = await import('./solid/components/ribbon/lint-tab-laden.js');
    await laadLintTab(tab);
  } catch {
    // loader unavailable: the wait after the click still gives the tab time
  }
}

/** Click the tab button and give Solid time to mount the content. The
 *  built-in tabs other than Home are their own chunks (#454): load it first. */
async function _activeerTab(tab) {
  const knop = _tabKnop(tab);
  if (!knop) return false;
  await _laadTab(tab);
  knop.click();
  await _wacht(150);
  return true;
}

/** The extension tabs from the registry (#551): [{ id, extId, label, ... }]. */
async function _extensieTabbladen() {
  try {
    const { lintRegister } = await import('./plugins/ribbon-tab-registry.js');
    const i18n = (await import('./i18n/config.js')).default;
    return lintRegister.tabbladen(i18n.language);
  } catch {
    return [];
  }
}

async function _findElementAcrossTabs(selector, searchTabs = true) {
  let el = document.querySelector(selector);
  if (el) return { el, activatedTab: null };
  if (!searchTabs) return { el: null, activatedTab: null };

  const { tabVolgorde } = await _lintRegels();
  const originalTab = await _actiefTabblad();
  for (const tab of tabVolgorde(_lintTabKnoppen().map((t) => t.tab), originalTab)) {
    if (!(await _activeerTab(tab))) continue; // tab button gone in the meantime
    el = document.querySelector(selector);
    if (el) return { el, activatedTab: tab };
  }
  // Not found anywhere — restore the original tab so the sweep is side-effect-free.
  if (originalTab) await _activeerTab(originalTab);
  return { el: null, activatedTab: null };
}

async function handleClickElement(params) {
  const selector = params?.selector;
  if (typeof selector !== 'string' || !selector) {
    return { ok: false, found: false, disabled: false, error: 'missing or invalid params.selector' };
  }
  let found;
  try {
    found = await _findElementAcrossTabs(selector, params?.searchTabs !== false);
  } catch (e) {
    return { ok: false, found: false, disabled: false, error: `${e?.message ?? e}` };
  }
  const el = found.el;
  if (!el) {
    return { ok: false, found: false, disabled: false, error: `no element matches: ${selector}` };
  }
  const disabled = _isElementDisabled(el);
  let activatedTab = found.activatedTab;
  if (!disabled) {
    // A click on a tab button (also one an extension put into the DOM itself)
    // or a click that switches the ribbon tab reports that tab (#584).
    const { geactiveerdTabblad } = await _lintRegels();
    const voor = await _actiefTabblad();
    el.click();
    activatedTab = geactiveerdTabblad({
      gezocht: found.activatedTab, voor, na: await _actiefTabblad(), tabKnop: _tabVanKnop(el),
    });
  }
  return {
    ok: true,
    found: true,
    disabled,
    clicked: !disabled,
    activatedTab,
    activeTab: await _actiefTabblad(),
  };
}

async function handleUiState(params) {
  const selector = params?.selector;
  if (typeof selector !== 'string' || !selector) {
    return { ok: false, found: false, error: 'missing or invalid params.selector' };
  }
  let found;
  try {
    found = await _findElementAcrossTabs(selector, params?.searchTabs !== false);
  } catch (e) {
    return { ok: false, found: false, error: `${e?.message ?? e}` };
  }
  const el = found.el;
  if (!el) return { ok: true, found: false };
  const r = el.getBoundingClientRect();
  let visible = r.width > 0 && r.height > 0;
  if (visible) {
    try {
      const cs = getComputedStyle(el);
      visible = cs.display !== 'none' && cs.visibility !== 'hidden';
    } catch { /* keep rect-based answer */ }
  }
  return {
    ok: true,
    found: true,
    visible,
    disabled: _isElementDisabled(el),
    active: el.classList?.contains('active') === true ||
            el.getAttribute?.('aria-pressed') === 'true',
    text: (el.textContent || '').trim().slice(0, 300),
    tag: el.tagName ? el.tagName.toLowerCase() : null,
    activatedTab: found.activatedTab,
  };
}

// ─── Commandolaag: elke functie van de app via MCP ───────────────────────
//
// Per knop een eigen MCP-tool schrijven schaalt niet (90 lintknoppen, 56
// gereedschappen, en er komen er steeds bij). Daarom een generieke laag:
// app_list_commands somt op wat er IS, app_run_command voert het uit. Een AI
// die niet weet hoe iets heet, vraagt eerst de lijst op.
//
// Commando-ids (de lintregels staan in core/mcp-lint-opdrachten.js):
//   ribbon-tab:<tab>      een linttabblad activeren: ingebouwd, van een
//                         extensie, of door een extensie zelf in de DOM gezet (#584)
//   ribbon:#<id>          lintknop met een vaste id (stabiel tussen versies)
//   ribbon:<tab>:<n>      lintknop zonder id, n-de knop op dat tabblad
//                         (alleen stabiel binnen dezelfde versie)
//   tool:<naam>           een gereedschap uit het register
//   ext:<extId>:<item>    een actie van een extensie, ext:<extId>:<item>=<keuze>
//                         een keuze van haar keuzelijst (#551)
//   menu:<menu>.<item>    een item van een contextmenu, het Bestand-menu of het
//                         tabmenu (#1593), op de selectie; toolset:<item> een
//                         item van de werkkist (#1592)

// Elke lintknop (RibbonButton, ook in een RibbonButtonStack) zit in een
// RibbonGroup. List en run gebruiken dezelfde selector, zodat een positioneel
// commando (ribbon:tab:n) altijd naar dezelfde knop wijst.
// Knoppen van extensies (#551) staan als `ext:`-opdracht in het register en
// tellen hier niet mee, zodat de nummering van ingebouwde knoppen niet verschuift.
const LINT_KNOP_SELECTOR = '.ribbon-group .ribbon-btn:not([data-ext-command])';

function _knopLabel(el) {
  const lbl = el.querySelector('.ribbon-btn-label');
  return ((lbl && lbl.textContent) || el.getAttribute('title') || el.getAttribute('aria-label') || '').trim();
}

const _heeftMaat = (el) => { const r = el.getBoundingClientRect(); return Boolean(r.width || r.height); };
// Een groep die de gebruiker inklapte of verborg (#1612) blijft in de DOM. Zijn
// knoppen blijven opdrachten, en de nummering verschuift er niet door.
const _heeftMaatOfDicht = (el) => _heeftMaat(el) || !!el.closest('.ribbon-group-hidden, .ribbon-group-collapsed');

/** De knoppen van het tabblad dat nu getoond wordt, in de volgorde die list en
 *  run delen. Ingebouwd: de vaste knopselector. Een tabblad dat een extensie
 *  zelf in de DOM zette: elke zichtbare knop in zijn zichtbare inhoud. */
function _knoppenOpTab(tab, soort) {
  if (soort === 'builtin') {
    return [...new Set(document.querySelectorAll(LINT_KNOP_SELECTOR))].filter(_heeftMaatOfDicht);
  }
  const paneelId = _tabKnop(tab)?.getAttribute('aria-controls') || (tab.startsWith('#') ? '' : `tab-${tab}`);
  let panelen = paneelId ? [document.getElementById(paneelId)].filter((p) => p && _heeftMaat(p)) : [];
  if (!panelen.length) {
    panelen = [...document.querySelectorAll('.ribbon-container [role="tabpanel"], .ribbon-container .ribbon-content')]
      .filter(_heeftMaat);
  }
  const knoppen = panelen.flatMap((p) => [...p.querySelectorAll('button, [role="button"]')]);
  return [...new Set(knoppen)].filter((el) =>
    !el.hasAttribute('data-ext-command') && !el.closest('.ribbon-tab') && _heeftMaat(el));
}

async function _lintKnoppenPerTab() {
  const { tabVolgorde, tabSoort, knopOpdrachtId } = await _lintRegels();
  const extensieTabs = (await _extensieTabbladen()).map((t) => t.id);
  const origineel = await _actiefTabblad();
  const uit = [];
  for (const tab of tabVolgorde(_lintTabKnoppen().map((t) => t.tab))) {
    const soort = tabSoort(tab, extensieTabs);
    if (soort === 'extension') continue; // uit het register, ook bij een ingeklapt lint (#551)
    if (!(await _activeerTab(tab))) continue; // contextueel tabblad zonder selectie
    let n = 0;
    for (const el of _knoppenOpTab(tab, soort)) {
      uit.push({
        command: knopOpdrachtId(tab, { id: el.id, n }),
        tab,
        label: soort === 'dom' ? (_knopLabel(el) || (el.textContent || '').replace(/\s+/g, ' ').trim()) : _knopLabel(el),
        title: el.getAttribute('title') || '',
        disabled: _isElementDisabled(el),
        active: el.classList.contains('active'),
        stableId: !!el.id,
        ...(soort === 'dom' ? { kind: 'button' } : {}),
      });
      n++;
    }
  }
  if (origineel) await _activeerTab(origineel);
  return uit;
}

/** Elk linttabblad als `ribbon-tab:`-opdracht, met het tab-id van de extensie. */
async function _tabOpdrachten() {
  const { tabOpdrachten } = await _lintRegels();
  const perId = new Map((await _extensieTabbladen()).map((t) => [t.id, t]));
  const tabs = _lintTabKnoppen().map(({ tab, el }) => {
    const reg = perId.get(tab);
    const label = reg?.label || (el.querySelector('.ribbon-ext-tab-label')?.textContent || el.textContent || '')
      .replace(/\s+/g, ' ').trim();
    return {
      tab, label, title: el.getAttribute('title') || '', extension: reg?.extId ?? null,
      active: el.classList.contains('active') || el.getAttribute('aria-selected') === 'true',
    };
  });
  return tabOpdrachten(tabs, await _actiefTabblad());
}

async function _extensieOpdrachten() {
  const { extensieOpdrachten } = await import('./plugins/extension-commands.js');
  const i18n = (await import('./i18n/config.js')).default;
  return extensieOpdrachten.lijst(i18n.language);
}

// Menu-items en werkkistitems staan in het register van de sneltoetsen
// (core/keybindings). Of een item nu kan, hangt van de selectie af; dat
// blijkt bij het uitvoeren.
const _isRegisterOpdracht = (id) => /^(menu|toolset):/.test(id);
async function _registerOpdrachten() {
  const { sneltoetsen, sneltoetsTekst } = await import('./core/keybindings/app-shortcuts.js');
  const { commandLabel } = await import('./core/keybindings/labels.js');
  await (await import('./solid/stores/keybindingStore.js')).laadToolSetOpdrachten();
  const i18n = (await import('./i18n/config.js')).default;
  const t = i18n.t.bind(i18n);
  return sneltoetsen.commands().filter((c) => _isRegisterOpdracht(c.id)).map((c) => ({
    command: c.id, tab: null, label: commandLabel(c, t, i18n.language), title: sneltoetsTekst(c.id),
    disabled: false, active: false, stableId: true, kind: 'menu',
  }));
}

async function handleListCommands(params) {
  const filter = typeof params?.filter === 'string' ? params.filter.toLowerCase() : '';
  const tabbladen = await _tabOpdrachten();
  const lint = await _lintKnoppenPerTab();
  const registryMod = await import('./tools/tool-registry.js');
  const gereedschap = registryMod.listToolNames().map((naam) => ({
    command: `tool:${naam}`, tab: null, label: naam, title: '', disabled: false, active: false, stableId: true,
  }));
  // Extensieopdrachten komen uit het register, ook bij een ingeklapt lint (#551).
  const extensie = await _extensieOpdrachten();
  const menus = await _registerOpdrachten();
  let alles = [...tabbladen, ...lint, ...gereedschap, ...extensie, ...menus];
  if (filter) {
    alles = alles.filter((c) =>
      (c.command + ' ' + c.label + ' ' + c.title + ' ' + (c.tab || '')).toLowerCase().includes(filter));
  }
  return {
    ok: true,
    count: alles.length,
    tabCommands: tabbladen.length,
    ribbonCommands: lint.length,
    toolCommands: gereedschap.length,
    extensionCommands: extensie.length,
    menuCommands: menus.length,
    withoutStableId: lint.filter((c) => !c.stableId).length,
    activeTab: await _actiefTabblad(),
    commands: alles,
  };
}

async function handleRunCommand(params) {
  const command = params?.command;
  if (typeof command !== 'string' || !command) {
    return { ok: false, error: 'missing or invalid params.command — see app_list_commands' };
  }

  if (command.startsWith('ext:')) {
    const { voerExtensieOpdrachtUit } = await import('./plugins/extension-commands.js');
    return voerExtensieOpdrachtUit(command, { source: 'mcp' });
  }

  if (command.startsWith('tool:')) {
    return handleSetTool({ tool: command.slice(5) });
  }

  if (_isRegisterOpdracht(command)) {
    const { sneltoetsen, voerSneltoetsUit } = await import('./core/keybindings/app-shortcuts.js');
    if (command.startsWith('toolset:')) await (await import('./solid/stores/keybindingStore.js')).laadToolSetOpdrachten();
    if (!sneltoetsen.has(command)) return { ok: false, error: `unknown command: ${command} — see app_list_commands` };
    return (await voerSneltoetsUit(command))
      ? { ok: true, command }
      : { ok: false, found: true, disabled: true, error: 'not available for the current selection' };
  }

  const { leesLintOpdracht, tabSoort } = await _lintRegels();
  const lint = leesLintOpdracht(command);

  if (lint?.soort === 'tab') {
    const knop = _tabKnop(lint.tab);
    if (!knop) return { ok: false, error: `tab not available: ${lint.tab} — see app_list_commands` };
    if (_isElementDisabled(knop)) return { ok: false, found: true, disabled: true, error: 'tab is disabled' };
    await _laadTab(lint.tab);
    knop.click();
    await _wacht(150);
    return { ok: true, clicked: true, command, activatedTab: lint.tab, activeTab: await _actiefTabblad() };
  }

  if (lint?.soort === 'id') {
    return handleClickElement({ selector: `#${CSS.escape(lint.id)}` });
  }

  if (lint?.soort === 'positie') {
    const { tab, n } = lint;
    const soort = tabSoort(tab, (await _extensieTabbladen()).map((t) => t.id));
    if (soort === 'extension') {
      return { ok: false, error: `buttons on extension tab ${tab} run as ext: commands — see app_list_commands` };
    }
    if (!(await _activeerTab(tab))) return { ok: false, error: `tab not available: ${tab}` };
    const el = _knoppenOpTab(tab, soort)[n];
    if (!el) return { ok: false, error: `no button #${n} on tab ${tab} — list again, ids without a stable id shift between versions` };
    if (_isElementDisabled(el)) return { ok: false, found: true, disabled: true, error: 'button is disabled' };
    el.click();
    return { ok: true, clicked: true, command, label: _knopLabel(el) || (el.textContent || '').trim(), activatedTab: tab };
  }

  return { ok: false, error: `unknown command format: ${command}` };
}

// ─── Interface lezen (#584) ───────────────────────────────────────────────
//
// app_read_ui: een toegankelijkheidsachtige boom (rol, naam, staat) van het
// lint, de zijpanelen, de balken boven het document, zwevende paletten, open
// dialogen en de statusbalk, of van wat een selector aanwijst. Alleen lezen:
// er wordt geen tabblad gewisseld. De regels staan in core/mcp-ui-boom.js.

const UI_MAX_WORTELS = 50;

function _isZichtbaar(el) {
  try {
    if (typeof el.checkVisibility === 'function') return el.checkVisibility({ checkVisibilityCSS: true });
    if (!_heeftMaat(el)) return false;
    const cs = getComputedStyle(el);
    return cs.display !== 'none' && cs.visibility !== 'hidden';
  } catch {
    return true;
  }
}

/** De standaardgebieden, elk met de zichtbare elementen die iets bevatten. */
function _standaardUiGebieden() {
  const bruikbaar = (lijst) => lijst.filter((el) =>
    el && _isZichtbaar(el) && (el.childElementCount > 0 || (el.textContent || '').trim()));
  const inhoud = document.querySelector('.content');
  const hoofd = inhoud?.querySelector(':scope > .main-view') ?? null;
  return [
    { region: 'ribbon', elements: bruikbaar([document.querySelector('.ribbon-container')]) },
    { region: 'sidePanels', elements: bruikbaar([...(inhoud?.children ?? [])].filter((el) => el !== hoofd)) },
    { region: 'documentArea', elements: bruikbaar([...(hoofd?.children ?? [])].filter((el) => el.id !== 'pdf-container')) },
    { region: 'floatingPanels', elements: bruikbaar([...document.querySelectorAll('.tp-float')]) },
    { region: 'dialogs', elements: bruikbaar([...document.querySelectorAll('[role="dialog"], [role="alertdialog"]')]) },
    { region: 'statusBar', elements: bruikbaar([document.querySelector('.status-bar')]) },
  ].filter((g) => g.elements.length);
}

async function handleReadUi(params) {
  const { leesUiArgumenten, bouwUiBoom } = await import('./core/mcp-ui-boom.js');
  const args = leesUiArgumenten(params);
  if (args.error) return { ok: false, error: args.error };
  let gebieden;
  let gevonden = null;
  if (args.selector) {
    let lijst;
    try {
      lijst = [...document.querySelectorAll(args.selector)];
    } catch (e) {
      return { ok: false, error: `invalid selector: ${e?.message ?? e}` };
    }
    gevonden = lijst.length;
    if (!lijst.length) {
      return { ok: true, found: false, selector: args.selector, matches: 0, regions: [], nodeCount: 0, truncated: false };
    }
    gebieden = [{ region: 'selector', elements: lijst.slice(0, UI_MAX_WORTELS) }];
  } else {
    gebieden = _standaardUiGebieden();
  }
  const boom = bouwUiBoom(gebieden, {
    maxDepth: args.maxDepth,
    maxNodes: args.maxNodes,
    maxText: args.maxText,
    includeHidden: args.includeHidden,
    isZichtbaar: _isZichtbaar,
    zoekOpId: (id) => document.getElementById(id),
    actiefElement: document.activeElement,
  });
  return {
    ok: true,
    ...(args.selector ? { found: true, selector: args.selector, matches: gevonden } : {}),
    activeTab: await _actiefTabblad(),
    regions: boom.regions,
    nodeCount: boom.nodeCount,
    truncated: boom.truncated || (gevonden ?? 0) > UI_MAX_WORTELS,
    limits: { maxDepth: args.maxDepth, maxNodes: args.maxNodes, maxText: args.maxText },
  };
}

// ─── Vectorknipsel ────────────────────────────────────────────────────────

async function handleSnippetCut(params) {
  const p = params || {};
  if (![p.x, p.y, p.width, p.height].every(_isNum)) {
    return { ok: false, error: 'params x, y, width, height (app points) are required' };
  }
  const stateMod = await import('./core/state.js');
  const doc = stateMod.getActiveDocument();
  if (!doc?.pdfDoc) return { ok: false, error: 'no active document' };
  if (_isNum(p.page)) {
    const numPages = doc.pdfDoc?.numPages ?? 1;
    if (!Number.isInteger(p.page) || p.page < 1 || p.page > numPages) {
      return { ok: false, error: `page ${p.page} out of range (doc has ${numPages} pages)` };
    }
  }
  const toolMod = await import('./tools/tools/vector-snippet-tool.js');
  let r;
  try {
    r = await toolMod.knipselVanVak(
      { x: p.x, y: p.y, width: p.width, height: p.height },
      _isNum(p.page) ? p.page : null,
    );
  } catch (e) {
    return { ok: false, error: `cut failed: ${e?.message ?? e}` };
  }
  if (r.fout) return { ok: false, error: r.fout };
  const klembord = await import('./annotations/vector-snippet-clipboard.js');
  klembord.zetKnipselOpKlembord(r);
  return {
    ok: true, snippetKey: r.snippetKey, srcBox: r.srcBox, srcLabel: r.srcLabel,
    width: r.breedte, height: r.hoogte, annotations: r.annotaties,
  };
}

async function handleSnippetPaste(params) {
  const p = params || {};
  const klembord = await import('./annotations/vector-snippet-clipboard.js');
  if (!klembord.heeftKnipsel()) return { ok: false, error: 'no snippet on the clipboard — call app_snippet_cut first' };
  const ann = klembord.plakKnipsel({
    x: _isNum(p.x) ? p.x : undefined,
    y: _isNum(p.y) ? p.y : undefined,
    page: _isNum(p.page) ? p.page : undefined,
  });
  if (!ann) return { ok: false, error: 'paste failed (no active document?)' };
  await _redrawActive();
  return { ok: true, annotationId: ann.id, page: ann.page, x: ann.x, y: ann.y, width: ann.width, height: ann.height };
}

async function handleSnippetFlatten(params) {
  const id = params?.id;
  if (typeof id !== 'string' || !id) return { ok: false, error: 'missing params.id' };
  const stateMod = await import('./core/state.js');
  const doc = stateMod.getActiveDocument();
  const ann = (doc?.annotations || []).find((a) => a.id === id);
  if (!ann) return { ok: false, error: `annotation not found: ${id}` };
  if (ann.type !== 'vectorSnippet') return { ok: false, error: `not a vector snippet: ${ann.type}` };
  if (params?.flattened === false && ann.gebakkenIn) {
    return { ok: false, error: 'this snippet is already part of the page content since the last save' };
  }
  ann.flattened = params?.flattened !== false;
  const tabs = await import('./ui/chrome/tabs.js');
  tabs.markDocumentModified();
  await _redrawActive();
  return { ok: true, id, flattened: ann.flattened,
    note: 'a flattened snippet is drawn into the page content on the next save' };
}

// ─── Symboolschaal (issue #357) ───────────────────────────────────────────

async function handleSymbolScale(params) {
  const store = await import('./symbols/symbol-scale-store.js');
  if (params && params.scale !== undefined && params.scale !== null) {
    const nieuw = store.setSymboolSchaal(params.scale);
    return { ok: true, scale: nieuw, note: 'applies to symbols placed from now on; existing symbols are unchanged' };
  }
  return { ok: true, scale: store.huidigeSymboolSchaal() };
}

// ─── Bladhoofd invullen op veldnaam ───────────────────────────────────────
//
// De invulvelden van een samengesteld bladhoofd dragen hun naam in /T; de
// loader zet die in `author`. Zo vul je 'projectnaam' zonder te weten waar
// het veld op het vel staat.

async function handleTitleblock(params) {
  const stateMod = await import('./core/state.js');
  const doc = stateMod.getActiveDocument();
  if (!doc) return { ok: false, error: 'no active document' };
  const pagina = _isNum(params?.page) ? params.page : null;
  const velden = (doc.annotations || []).filter((a) =>
    a.type === 'textbox' && typeof a.author === 'string' && /^[a-z_]+$/.test(a.author) &&
    (pagina === null || a.page === pagina));

  const gevuld = [];
  const onbekend = [];
  const invullen = params?.fields && typeof params.fields === 'object' ? params.fields : null;
  if (invullen) {
    for (const [naam, waarde] of Object.entries(invullen)) {
      const treffers = velden.filter((v) => v.author === naam);
      if (!treffers.length) { onbekend.push(naam); continue; }
      for (const v of treffers) { v.text = String(waarde); gevuld.push(naam); }
    }
    if (gevuld.length) {
      const tabs = await import('./ui/chrome/tabs.js');
      tabs.markDocumentModified();
      await _redrawActive();
    }
  }

  return {
    ok: onbekend.length === 0,
    fields: velden.map((v) => ({ name: v.author, value: v.text, page: v.page, id: v.id })),
    filled: gevuld,
    unknown: onbekend,
    ...(onbekend.length ? { error: `unknown field(s): ${onbekend.join(', ')}` } : {}),
  };
}


// ─── CAD-import zonder venster (issue #400) ───────────────────────────────
// De regels (argumenten controleren, ruimte en lagen kiezen, het antwoord)
// staan in pdf/cad-mcp-opdracht.js; hier alleen het werk zelf, met dezelfde
// functies als het importvenster.

let cadImportBezig = false;

async function handleImportCad(params) {
  const opdrachtMod = await import('./pdf/cad-mcp-opdracht.js');
  const stateMod = await import('./core/state.js');
  const opdracht = opdrachtMod.leesImportOpdracht(params, stateMod.state.preferences?.cadImportSettings);
  if (!opdracht.ok) return opdracht;
  const pad = opdracht.pad;

  // De app houdt één gelezen tekening vast; het venster en de opdracht zouden
  // elkaars tekening verdringen.
  const { getDialogs } = await import('./solid/stores/dialogStore.js');
  const vensterOpen = () => getDialogs().some((d) => d.name === 'cad-import');
  if (vensterOpen()) {
    return { ok: false, error: 'the CAD import dialog is open; close it first', file_path: pad };
  }
  if (cadImportBezig) {
    return { ok: false, error: 'another CAD import is still running', file_path: pad };
  }

  const cad = await import('./pdf/cad-import.js');
  const logica = await import('./pdf/cad-import-logica.js');
  const heeftDocument = !!stateMod.getActiveDocument()?.pdfDoc;
  let doel = opdracht.doel;
  if (doel === 'underlay') {
    if (typeof cad.legTekeningOpPagina !== 'function') {
      return { ok: false, error: 'target "underlay" is not available in this version', file_path: pad };
    }
    if (!heeftDocument) {
      return { ok: false, error: 'target "underlay" needs an open document', file_path: pad };
    }
  } else {
    doel = logica.effectiefDoel(doel, heeftDocument);
  }

  cadImportBezig = true;
  let uitvoer = null;
  // Eigen tijdgrens, net onder die van de brug (zie TIJDGRENS_MS): de
  // aanroeper heeft dan al "timed out" gekregen, dus de lopende job wordt
  // afgebroken en er wordt niets meer geplaatst of gewijzigd.
  let lopendeJob = null;
  let verstreken = false;
  const wekker = setTimeout(() => {
    verstreken = true;
    if (lopendeJob) cad.annuleerImport(lopendeJob);
  }, opdrachtMod.TIJDGRENS_MS);
  try {
    let scan;
    try {
      lopendeJob = cad.nieuwJobId('scan');
      scan = await cad.verkenTekening(lopendeJob, pad, opdracht.inst.searchPaths);
    } catch (e) {
      if (verstreken) return opdrachtMod.tijdgrensFout(pad);
      const fout = logica.leesImportFout(e);
      return { ok: false, error: `scan failed: ${fout.sleutel}`, detail: fout.error || '', file_path: pad };
    } finally {
      lopendeJob = null;
    }
    if (verstreken) return opdrachtMod.tijdgrensFout(pad);
    const keuze = opdrachtMod.kiesRuimte(scan, opdracht.ruimte);
    if (!keuze.ok) return { ...keuze, file_path: pad };
    const lagen = opdrachtMod.kiesLagen(scan, keuze.ruimte.id, opdracht);

    let verslag;
    try {
      uitvoer = await cad.tijdelijkPdfPad(pad);
      const args = opdrachtMod.opdrachtArgumenten(opdracht, keuze.ruimte, {
        outputPath: uitvoer,
        excludedLayers: lagen.excludedLayers,
        hiddenLayers: lagen.hiddenLayers,
        limits: await cad.importGrenzen(),
      });
      lopendeJob = cad.nieuwJobId('import');
      verslag = await cad.importeerTekening(lopendeJob, args);
    } catch (e) {
      await cad.ruimOp(uitvoer);
      if (verstreken) return opdrachtMod.tijdgrensFout(pad);
      const fout = logica.leesImportFout(e);
      return { ok: false, error: `import failed: ${fout.sleutel}`, detail: fout.error || '', file_path: pad };
    } finally {
      lopendeJob = null;
    }
    uitvoer = verslag.outputPath || uitvoer;
    if (verstreken) {
      await cad.ruimOp(uitvoer);
      return opdrachtMod.tijdgrensFout(pad);
    }

    try {
      if (doel === 'underlay') {
        // isModel volgt de GEKOZEN ruimte (zoals het venster): zonder `space`
        // kan het bestand een layout voorstellen, en die staat al op 1:1.
        await cad.legTekeningOpPagina(uitvoer, opdrachtMod.onderleggerOpties(opdracht, keuze.ruimte, verslag));
      } else if (doel === 'append') {
        await cad.voegImportToeAanDocument(uitvoer);
      } else {
        await cad.openImportAlsNieuwDocument(uitvoer, pad);
      }
    } catch (e) {
      await cad.ruimOp(uitvoer);
      return { ok: false, error: `placing the result failed: ${e?.message ?? e}`, file_path: pad };
    }
    await _redrawActive();
    return {
      ...opdrachtMod.opdrachtUitkomst(opdracht, doel, verslag, lagen.onbekend, keuze.ruimte),
      page_count: stateMod.getActiveDocument()?.pdfDoc?.numPages ?? 0,
    };
  } finally {
    clearTimeout(wekker);
    cadImportBezig = false;
    // De vastgehouden tekening loslaten, tenzij het venster intussen open ging.
    if (!vensterOpen()) await cad.laatTekeningLos();
  }
}


// ─── CAD-export zonder venster (issue #400) ───────────────────────────────
// De regels (argumenten controleren, argumenten voor de omzetter, het
// antwoord) staan in pdf/cad-export-opdracht.js; hier alleen het werk zelf,
// met dezelfde functies als het exportvenster (cad-export.js).

let cadExportBezig = false;

async function handleExportCad(params) {
  const opdrachtMod = await import('./pdf/cad-export-opdracht.js');
  const stateMod = await import('./core/state.js');
  const opdracht = opdrachtMod.leesExportOpdracht(params, stateMod.state.preferences?.cadExportSettings);
  if (!opdracht.ok) return opdracht;
  const pad = opdracht.pad;

  const doc = stateMod.getActiveDocument();
  if (!doc?.pdfDoc) return { ok: false, error: 'no document open', file_path: pad };
  // Net als het venster leest de export het bestand op schijf.
  if (!doc.filePath || doc.isUntitled) {
    return { ok: false, error: 'the document has no file on disk yet; save it first', file_path: pad };
  }
  const { getDialogs } = await import('./solid/stores/dialogStore.js');
  if (getDialogs().some((d) => d.name === 'cad-export')) {
    return { ok: false, error: 'the CAD export dialog is open; close it first', file_path: pad };
  }
  if (cadExportBezig) return { ok: false, error: 'another CAD export is still running', file_path: pad };

  const cad = await import('./pdf/cad-export.js');
  const logica = await import('./pdf/cad-export-logica.js');
  const { parsePageRange } = await import('./pdf/exporter.js');
  const { TIJDGRENS_MS, tijdgrensFout } = await import('./pdf/cad-mcp-opdracht.js');
  const totaal = doc.pdfDoc.numPages;
  const lijst = opdracht.paginas === 'current' ? [doc.currentPage || 1]
    : opdracht.paginas === 'all' ? Array.from({ length: totaal }, (_, i) => i + 1)
    : parsePageRange(opdracht.paginas, totaal);
  if (!lijst.length) return { ok: false, error: `params.pages "${opdracht.paginas}" selects no page of ${totaal}`, file_path: pad };
  const bestanden = logica.bestandenPerPagina(pad, lijst);
  const waarschuwingen = [];
  if (doc.modified) waarschuwingen.push('the document has unsaved changes; the export reads the file on disk');

  cadExportBezig = true;
  // Eigen tijdgrens net onder die van de brug (zie TIJDGRENS_MS): daarna
  // wordt de lopende export afgebroken en komt er geen bestand meer bij.
  let lopendeJob = null;
  let verstreken = false;
  const wekker = setTimeout(() => {
    verstreken = true;
    if (lopendeJob) cad.annuleer(lopendeJob);
  }, TIJDGRENS_MS);
  const EXPORT_AFGEBROKEN = 'the running export was cancelled; files written before that are listed';
  const verslagen = [];
  const totNu = () => opdrachtMod.exportUitkomst(opdracht, verslagen, waarschuwingen).files;
  try {
    for (const paginaNr of lijst) {
      const maat = await cad.paginaMaat(doc, paginaNr);
      let schaal = null;
      if (opdracht.inst.scaleMode === 'custom') {
        schaal = opdracht.inst.customScale;
      } else if (opdracht.inst.scaleMode === 'measure') {
        schaal = cad.meetschaalOp(paginaNr, opdracht.gebied, maat);
        if (!schaal) waarschuwingen.push(`page ${paginaNr}: no measure scale known; exported at paper size`);
      }
      const args = opdrachtMod.exportOpdrachtArgumenten(opdracht, {
        pdfPath: doc.filePath,
        pageIndex: paginaNr - 1,
        outputPath: bestanden.get(paginaNr),
        schaalnoemer: schaal,
        paginaHoogte: maat.hoogte,
        uitgeslotenLagen: opdracht.lagenUit,
      });
      let verslag;
      try {
        lopendeJob = cad.nieuwJobId('export');
        verslag = await cad.exporteerPagina(lopendeJob, args);
      } catch (e) {
        if (verstreken) return { ...tijdgrensFout(pad, EXPORT_AFGEBROKEN), files: totNu() };
        return { ...opdrachtMod.exportFout(e, pad, paginaNr), files: totNu() };
      } finally {
        lopendeJob = null;
      }
      verslagen.push({ pagina: paginaNr, verslag });
      if (verstreken) return { ...tijdgrensFout(pad, EXPORT_AFGEBROKEN), files: totNu() };
    }
    return opdrachtMod.exportUitkomst(opdracht, verslagen, waarschuwingen);
  } finally {
    clearTimeout(wekker);
    cadExportBezig = false;
  }
}


// ─── IFCX-export zonder venster (issue #876, beta) ────────────────────────
// De regels staan in pdf/ifcx-opdracht.js; het werk doet dezelfde functie
// als het exportvenster (pdf/ifcx-export.js).

let ifcxExportBezig = false;

async function handleExportIfcx(params) {
  const opdrachtMod = await import('./pdf/ifcx-opdracht.js');
  const opdracht = opdrachtMod.leesIfcxOpdracht(params);
  if (!opdracht.ok) return opdracht;
  const pad = opdracht.pad;
  const stateMod = await import('./core/state.js');
  const doc = stateMod.getActiveDocument();
  if (!doc?.pdfDoc) return { ok: false, error: 'no document open', file_path: pad };
  if (ifcxExportBezig) return { ok: false, error: 'another IFCX export is still running', file_path: pad };
  const { parsePageRange } = await import('./pdf/exporter.js');
  const totaal = doc.pdfDoc.numPages;
  const lijst = opdracht.paginas === 'current' ? [doc.currentPage || 1]
    : opdracht.paginas === 'all' ? Array.from({ length: totaal }, (_, i) => i + 1)
    : parsePageRange(opdracht.paginas, totaal);
  if (!lijst.length) return { ok: false, error: `params.pages "${opdracht.paginas}" selects no page of ${totaal}`, file_path: pad };
  const waarschuwingen = [];
  if (doc.modified) waarschuwingen.push('the document has unsaved changes; page content comes from the last saved state, annotations are current');
  ifcxExportBezig = true;
  // Own time limit just under the bridge's 300 s (as app_export_cad): after
  // that the export stops between pages and writes nothing, so no file
  // appears after the client was already told the call timed out.
  const { TIJDGRENS_MS, tijdgrensFout } = await import('./pdf/cad-mcp-opdracht.js');
  let verstreken = false;
  const wekker = setTimeout(() => { verstreken = true; }, TIJDGRENS_MS);
  try {
    const { exporteerIfcx, paginasMetBedragen } = await import('./pdf/ifcx-export.js');
    if (!opdracht.opties.prijzen) {
      const bedragen = await paginasMetBedragen(doc);
      if (bedragen.length) waarschuwingen.push(`page(s) ${bedragen.join(', ')} show prices or amounts in the page content itself (for example a flattened schedule); those stay in the file`);
    }
    const r = await exporteerIfcx(doc, { pad, paginas: lijst, opties: opdracht.opties, afgebroken: () => verstreken });
    if (!r.ok) {
      if (r.code === 'cancelled' && verstreken) return { ...tijdgrensFout(pad, 'the export was cancelled and nothing was written'), code: 'timeout' };
      if (r.code === 'protected') {
        return { ok: false, error: 'document is read-only: it was opened with a password, and its content is not exported', readOnly: true, code: r.code, file_path: pad };
      }
      const tekst = r.code === 'noBytes' ? 'the PDF data of this document is not available; save it first' : (r.error || r.code);
      return { ok: false, error: `IFCX export failed: ${tekst}`, code: r.code, file_path: pad };
    }
    return opdrachtMod.ifcxUitkomst(opdracht, r, waarschuwingen);
  } catch (e) {
    return { ok: false, error: `IFCX export failed: ${String(e?.message ?? e)}`, code: 'failed', file_path: pad };
  } finally {
    clearTimeout(wekker);
    ifcxExportBezig = false;
  }
}

// ─── Afdrukken zonder printvenster ────────────────────────────────────────
// De regels (argumenten controleren, de keuzes van het venster, het antwoord)
// staan in pdf/print-opdracht.js; hier alleen het werk zelf, met dezelfde
// functies als de printdialoog: het papier uit print-papier.js, de plaatsing
// uit print-plaatsing.js en de printroutines uit print-job.js.

let printBezig = false;

/**
 * Alles wat `app_print_to_pdf` en `app_print` gemeen hebben: de argumenten
 * lezen, het vel en de plaatsing per pagina uitrekenen zoals de printdialoog
 * dat doet, en de argumenten voor de printroutine samenstellen.
 * `controle` krijgt de gelezen opdracht voordat er iets wordt uitgerekend en
 * mag een fout teruggeven (bijvoorbeeld: deze printer bestaat niet).
 * @returns {Promise<{ok:false, error:string} | {ok:true, opdracht, pages, plaatsingen, args}>}
 */
async function bereidPrintVoor(params, naarBestand, controle = null) {
  const opdrachtMod = await import('./pdf/print-opdracht.js');
  const stateMod = await import('./core/state.js');
  const { getDialogs } = await import('./solid/stores/dialogStore.js');
  const { printArgumenten } = await import('./pdf/print-pagina-instelling.js');
  const { getPageSetupSettings } = await import('./solid/components/dialogs/PageSetupDialog.jsx');
  const { herstelPrintInstellingen } = await import('./solid/stores/print-instellingen.js');

  const onthouden = stateMod.state.preferences?.printSettings;
  const bewaard = herstelPrintInstellingen(onthouden);
  const doc = stateMod.getActiveDocument();
  const docId = doc?.id ?? null;
  const paginaInstelling = getPageSetupSettings();
  const venster = {
    ...printArgumenten({ autoRotate: bewaard.autoRotate, paginaInstelling, docId }),
    stand: paginaInstelling?.docId === docId ? paginaInstelling.orientation : null,
  };
  const opdracht = opdrachtMod.leesPrintOpdracht(params, { onthouden, venster, naarBestand });
  if (!opdracht.ok) return opdracht;

  if (!doc?.pdfDoc) return { ok: false, error: 'no document open' };
  // Eén printdialoog en één opdracht tegelijk: ze delen de voortgangsbalk en
  // de printinstellingen.
  if (getDialogs().some((d) => d.name === 'print')) {
    return { ok: false, error: 'the print dialog is open; close it first' };
  }
  if (printBezig) return { ok: false, error: 'another print job is still running' };
  if (controle) {
    const mis = await controle(opdracht);
    if (mis) return mis;
  }

  // Het printbereik zoals getypt, met volgorde en herhalingen (#606).
  const { printPaginaBereik } = await import('./pdf/print-bereik.js');
  const keuze = opdrachtMod.kiesPaginas(opdracht, {
    totaal: doc.pdfDoc.numPages, huidig: doc.currentPage || 1, bereik: printPaginaBereik,
  });
  if (!keuze.ok) return keuze;

  // Het vel dat deze opdracht krijgt, langs dezelfde weg als de kop van de
  // printdialoog: de Pagina-instelling die de opdracht voorstelt, en bij een
  // printer wat de driver daarvan maakt (printer_papier/printer_bedrukbaar —
  // die kijken alleen, ze starten geen opdracht).
  const { bekendVel, effectiefPapier } = await import('./pdf/print-papier.js');
  const instelling = opdrachtMod.opdrachtPaginaInstelling(opdracht, docId);
  const gevraagd = printArgumenten({
    autoRotate: opdracht.autoRotate, paginaInstelling: instelling, docId,
  }).papier;
  let gemeld;
  let marges = null;
  if (!naarBestand) {
    const invoke = tauriInvoke();
    try { gemeld = invoke ? await invoke('printer_papier', { printer: opdracht.printer, papier: gevraagd }) : null; } catch (e) {
      console.warn('[mcp-bridge] printer_papier failed:', e);
      gemeld = null;
    }
    try { marges = invoke ? await invoke('printer_bedrukbaar', { printer: opdracht.printer, papier: gevraagd }) : null; } catch (e) {
      console.warn('[mcp-bridge] printer_bedrukbaar failed:', e);
      marges = null;
    }
  }
  const effectief = effectiefPapier({
    paginaInstelling: instelling,
    docId,
    autoRotate: opdracht.autoRotate,
    printerPapier: gevraagd === 'printer' ? gemeld : undefined,
    opdrachtPapier: gevraagd === 'printer' ? undefined : gemeld,
    pagina: null,
  });
  const keuzes = opdrachtMod.plaatsingKeuzes(opdracht, { vel: bekendVel(effectief), marges: marges || null });

  // De plaatsing per pagina, met dezelfde paginamaat als het voorbeeld.
  const { berekenPlaatsing } = await import('./pdf/print-plaatsing.js');
  const { viewportOpties } = await import('./pdf/getoonde-pagina.js');
  const plaatsingen = [];
  for (const nr of keuze.pages) {
    const page = await doc.pdfDoc.getPage(nr);
    const viewport = page.getViewport(viewportOpties(page, stateMod.getPageRotation(nr)));
    const plaatsing = berekenPlaatsing({
      ...keuzes, pagina: { breedtePt: viewport.width, hoogtePt: viewport.height },
    });
    if (!plaatsing) return { ok: false, error: `page ${nr} has no usable size` };
    plaatsingen.push({ page: nr, plaatsing });
  }

  return {
    ok: true,
    opdracht,
    pages: keuze.pages,
    plaatsingen,
    args: opdrachtMod.printOpdrachtArgumenten(opdracht, { pages: keuze.pages, keuzes }),
  };
}

async function handlePrintToPdf(params) {
  const voor = await bereidPrintVoor(params, true);
  if (!voor.ok) return voor;
  const { opdracht, args, plaatsingen } = voor;
  const opdrachtMod = await import('./pdf/print-opdracht.js');
  const stateMod = await import('./core/state.js');
  const { doelIsGeopend } = await import('./pdf/print-doel.js');
  if (doelIsGeopend(opdracht.pad, stateMod.state.documents)) {
    return { ok: false, error: 'params.path is a file that is open in the app', file_path: opdracht.pad };
  }
  const invoke = tauriInvoke();
  if (invoke) {
    try { await invoke('allow_fs_scope', { path: opdracht.pad }); } catch { /* best-effort */ }
  }

  // Eigen tijdgrens, net onder die van de brug (zie TIJDGRENS_MS): daarna
  // wordt er geen bestand meer weggeschreven — de aanroeper heeft dan al
  // "timed out" gekregen.
  let verstreken = false;
  const wekker = setTimeout(() => { verstreken = true; }, opdrachtMod.TIJDGRENS_MS);
  printBezig = true;
  try {
    const { slaPrintOpAlsPdf } = await import('./pdf/print-job.js');
    const uit = await slaPrintOpAlsPdf({ ...args, afgebroken: () => verstreken });
    if (uit?.afgebroken || verstreken) {
      return opdrachtMod.tijdgrensFout('nothing was written', { file_path: opdracht.pad });
    }
    if (!uit?.ok) return { ok: false, error: `print to PDF failed: ${uit?.error ?? 'unknown'}`, file_path: opdracht.pad };
    return opdrachtMod.printUitkomst(opdracht, plaatsingen, { gerasterd: uit.gerasterd === true });
  } finally {
    clearTimeout(wekker);
    printBezig = false;
  }
}

async function handlePrint(params) {
  // De printer moet bestaan voordat er iets wordt uitgerekend of aan een
  // driver gevraagd: anders verdwijnt de opdracht in de spooler zonder dat
  // iemand het merkt.
  const bestaatPrinter = async (opdracht) => {
    const { isPdfDoel } = await import('./pdf/print-doel.js');
    if (isPdfDoel(opdracht.printer)) {
      return { ok: false, error: 'that is the "Save as PDF" target of the print dialog, not a printer; use app_print_to_pdf' };
    }
    const { loadPrinters } = await import('./solid/stores/printerStore.js');
    const namen = (await loadPrinters(true) || []).map((p) => p?.Name).filter(Boolean);
    if (!namen.includes(opdracht.printer)) {
      return { ok: false, error: `printer not found: ${opdracht.printer}`, printers: namen };
    }
    return null;
  };
  const voor = await bereidPrintVoor(params, false, bestaatPrinter);
  if (!voor.ok) return voor;
  const { opdracht, args, plaatsingen } = voor;
  const opdrachtMod = await import('./pdf/print-opdracht.js');

  let verstreken = false;
  const wekker = setTimeout(() => { verstreken = true; }, opdrachtMod.TIJDGRENS_MS);
  printBezig = true;
  try {
    const { runPrintJob } = await import('./pdf/print-job.js');
    const uit = await runPrintJob({ ...args, afgebroken: () => verstreken });
    if (uit?.afgebroken || verstreken) {
      return opdrachtMod.tijdgrensFout('nothing was sent to the printer', { printer: opdracht.printer });
    }
    if (!uit?.ok) return { ok: false, error: `print failed: ${uit?.error ?? 'unknown'}`, printer: opdracht.printer };
    return opdrachtMod.printUitkomst(opdracht, plaatsingen);
  } finally {
    clearTimeout(wekker);
    printBezig = false;
  }
}

async function handleListPrinters(params) {
  if (params && typeof params === 'object' && Object.keys(params).length) {
    return { ok: false, error: `unknown argument: ${Object.keys(params)[0]}` };
  }
  const { printerUitkomst } = await import('./pdf/print-opdracht.js');
  const { isBestandsPrinter } = await import('./pdf/print-doel.js');
  const store = await import('./solid/stores/printerStore.js');
  const lijst = await store.loadPrinters(true);
  return printerUitkomst(lijst, store.defaultPrinterName(), isBestandsPrinter, store.printerErrorMessage());
}


/** app_list_layers — de annotatielagen van het actieve document. */
async function handleListLayers(params) {
  if (params && typeof params === 'object' && Object.keys(params).length) {
    return { ok: false, error: `unknown argument: ${Object.keys(params)[0]}` };
  }
  const stateMod = await import('./core/state.js');
  const doc = stateMod.getActiveDocument();
  if (!doc) return { ok: false, error: 'no active document' };
  const lagen = await _lagenMcp();
  const lijst = lagen.regels.lagenOverzicht(doc, lagen.standaardNaam);
  return { ok: true, count: lijst.length, currentLayer: lijst.find(l => l.current)?.name ?? null, layers: lijst };
}

/** app_create_layer — een nieuwe annotatielaag. */
async function handleCreateLayer(params) {
  const stateMod = await import('./core/state.js');
  const doc = stateMod.getActiveDocument();
  const lagen = await _lagenMcp();
  const r = lagen.regels.maakLaag(doc, params ?? {}, lagen.standaardNaam);
  if (!r.ok) return r;
  await lagen.brug.annotationLayersChanged();
  return r;
}

/** app_set_layer — een laag aan/uit, (ont)grendelen, hernoemen, huidig maken. */
async function handleSetLayer(params) {
  const stateMod = await import('./core/state.js');
  const doc = stateMod.getActiveDocument();
  const lagen = await _lagenMcp();
  const r = lagen.regels.zetLaag(doc, params ?? {}, lagen.standaardNaam);
  if (!r.ok) return r;
  // Alleen de huidige laag kiezen verandert de tekening niet.
  await lagen.brug.annotationLayersChanged({ modified: r.changed.some(k => k !== 'current') });
  return r;
}

// ─── Systeemtypen (#567) ──────────────────────────────────────────────────
// De regels staan puur in annotations/systeem-typen-mcp.js; hier alleen de
// host: de registry (één commit-pad met opslaan, hertekenen en melding), de
// native editor en de geometrie van een systeem in het actieve document.
// Geen GUI-automatisering, geen preferences-bestand.
async function _systeemTypenMcp() {
  const [regels, registry, editor, geometrie] = await Promise.all([
    import('./annotations/systeem-typen-mcp.js'),
    import('./annotations/systeem-typen-registry.js'),
    import('./solid/stores/systeemtypenEditorStore.js'),
    import('./annotations/systeem-geometrie-app.js'),
  ]);
  return {
    regels,
    host: {
      ...registry,
      openEditor: editor.openSysteemtypenEditor,
      systeemInstanceGeometrie: geometrie.systeemInstanceGeometrie,
    },
  };
}

/** app_list_system_types — de systeemtypen van de bibliotheek, of één op id. */
async function handleListSystemTypes(params) {
  const { regels, host } = await _systeemTypenMcp();
  return regels.mcpLijstSysteemTypen(params ?? {}, host);
}

/** app_register_system_type — een type onder mcp:<key> registreren. */
async function handleRegisterSystemType(params) {
  const { regels, host } = await _systeemTypenMcp();
  return regels.mcpRegistreerSysteemType(params ?? {}, host);
}

/** app_update_system_type — een MCP-type bijwerken met revisiecontrole. */
async function handleUpdateSystemType(params) {
  const { regels, host } = await _systeemTypenMcp();
  return regels.mcpWerkSysteemTypeBij(params ?? {}, host);
}

/** app_open_system_type_editor — de native editor met dit type geselecteerd. */
async function handleOpenSystemTypeEditor(params) {
  const { regels, host } = await _systeemTypenMcp();
  return regels.mcpOpenSysteemTypeEditor(params ?? {}, host);
}

/** app_get_system_geometry — de geometrie van één systeem in het actieve document. */
async function handleGetSystemGeometry(params) {
  const { regels, host } = await _systeemTypenMcp();
  return regels.mcpSysteemGeometrie(params ?? {}, host);
}

const HANDLERS = {
  'mcp:search-documents': async (p) => {
    try { return { ok: true, ...(await (await import('./search/document-search-service.js')).searchWorkspace(p)) }; }
    catch (e) { return { ok: false, error: e.message }; }
  },
  'mcp:locations': async (p) => {
    try {
      const service = await import('./annotations/spatial-zones-service.js');
      return { ok: true, ...(p.action === 'list' ? service.inspectLocations() : service.updateLocation(p)) };
    } catch (e) { return { ok: false, error: e.message }; }
  },
  'mcp:hidden-information': async (p) => {
    try {
      const service = await import('./pdf/hidden-information-service.js');
      if (p.action === 'inspect') return { ok: true, ...(await service.inspectCurrentHiddenInformation(p.documentId)) };
      if (p.action === 'export') return { ok: true, ...(await service.exportHiddenCopy(p.documentId, p.categories, p.outputPath)) };
      return { ok: false, error: 'INVALID_ACTION' };
    } catch (e) { return { ok: false, error: e.message }; }
  },
  'mcp:print-preflight': async (p) => {
    try {
      const service = await import('./pdf/print-preflight-service.js');
      if (p.action === 'inspect') return { ok: true, ...(await service.preflightCurrent(p.documentId, p.profile)) };
      if (p.action === 'fixTrimBoxes') return { ok: true, ...(await service.exportTrimCopy(p.documentId, p.profile, p.outputPath)) };
      return { ok: false, error: 'INVALID_ACTION' };
    } catch (e) { return { ok: false, error: e.message }; }
  },
  'mcp:review-ocr': async (p) => {
    try {
      const service = await import('./pdf/ocr-review-service.js');
      return { ok: true, ...(await (p.action === 'list'
        ? service.listOcrReview(p.documentId, p.threshold ?? 80, p)
        : service.updateOcrReview(p))) };
    } catch (e) { return { ok: false, error: e.message }; }
  },
  'mcp:portfolio': async (p) => {
    try { const { portfolioRequest } = await import('./pdf/portfolio-service.js'); return { ok: true, ...(await portfolioRequest(p)) }; }
    catch (e) { return { ok: false, error: e.message }; }
  },
  'mcp:recognize-form': async (p) => {
    try { const { formRecognitionRequest } = await import('./pdf/form-recognition-service.js'); return { ok: true, ...(await formRecognitionRequest(p)) }; }
    catch (e) { return { ok: false, error: e.message }; }
  },
  'mcp:search-symbols': async (p) => {
    try { const { symbolSearchRequest } = await import('./search/symbol-search-service.js'); return { ok: true, ...(await symbolSearchRequest(p)) }; }
    catch (e) { return { ok: false, error: e.message }; }
  },
  'mcp:workbook-bindings': async (p) => {
    try { const { workbookBindingRequest } = await import('./quantities/workbook-binding-service.js'); return { ok: true, ...(await workbookBindingRequest(p)) }; }
    catch (e) { return { ok: false, error: e.message }; }
  },
  'mcp:document-workflows': async (p) => {
    try { const { workflowRequest } = await import('./workflows/workflow-service.js'); return { ok: true, ...(await workflowRequest(p)) }; }
    catch { return { ok: false, error: 'WORKFLOW_REQUEST_FAILED' }; }
  },
  'mcp:drawing-sets': async (p) => {
    try { const { drawingSetRequest } = await import('./drawing-sets/service.js'); return { ok: true, ...(await drawingSetRequest(p)) }; }
    catch (e) { return { ok: false, error: e.message }; }
  },
  'mcp:sheet-links': async (p) => {
    try { const { sheetLinkRequest } = await import('./sheet-links/service.js'); return { ok: true, ...(await sheetLinkRequest(p)) }; }
    catch (e) { return { ok: false, error: e.message }; }
  },
  'mcp:approval-routing': async (p) => {
    try { const { approvalRequest } = await import('./approval-routing/service.js'); return { ok: true, ...(await approvalRequest(p, { origin: 'mcp' })) }; }
    catch (e) { return { ok: false, error: e.message }; }
  },
  'mcp:open-pdf':           handleOpenPdf,
  'mcp:set-zoom':           handleSetZoom,
  'mcp:zoom-in':            handleZoomIn,
  'mcp:zoom-out':           handleZoomOut,
  'mcp:screenshot-view':    handleScreenshotView,
  'mcp:capture-region':     handleCaptureRegion,
  'mcp:mouse-move':         handleMouseMove,
  'mcp:mouse-click':        handleMouseClick,
  'mcp:mouse-drag':         handleMouseDrag,
  'mcp:scroll':             handleScroll,
  'mcp:key':                handleKey,
  'mcp:type':               handleType,
  'mcp:get-viewport-state': handleGetViewportState,
  'mcp:get-recent-console': handleGetRecentConsole,
  'mcp:wheel-zoom':         handleWheelZoom,
  'mcp:zoom-anchor-test':   handleZoomAnchorTest,
  'mcp:clear-caches':       handleClearCaches,
  'mcp:go-to-page':         handleGoToPage,
  'mcp:click-element':      handleClickElement,
  'mcp:ui-state':           handleUiState,
  'mcp:merge-pdf':          handleMergePdf,
  // Paginabewerkingen, bladwijzers en watermerken: de regels staan in
  // pdf/mcp-paginabewerkingen.js, ui/panels/bladwijzers-mcp.js en
  // watermark/watermerken-mcp.js; die roepen dezelfde functies aan als het lint.
  'mcp:rotate-pages':       (p) => import('./pdf/mcp-paginabewerkingen.js').then((m) => m.rotatePages(p)),
  'mcp:delete-pages':       (p) => import('./pdf/mcp-paginabewerkingen.js').then((m) => m.deletePages(p)),
  'mcp:insert-blank-pages': (p) => import('./pdf/mcp-paginabewerkingen.js').then((m) => m.insertBlankPages(p)),
  'mcp:extract-pages':      (p) => import('./pdf/mcp-paginabewerkingen.js').then((m) => m.extractPages(p)),
  'mcp:reorder-pages':      (p) => import('./pdf/mcp-paginabewerkingen.js').then((m) => m.reorderPages(p)),
  'mcp:shift-pages':        (p) => import('./pdf/mcp-paginabewerkingen.js').then((m) => m.shiftPages(p)),
  'mcp:bookmarks':          (p) => import('./ui/panels/bladwijzers-mcp.js').then((m) => m.bookmarks(p)),
  'mcp:watermarks':         (p) => import('./watermark/watermerken-mcp.js').then((m) => m.watermarks(p)),
  // App control: tools & annotations
  'mcp:set-tool':           handleSetTool,
  'mcp:get-current-tool':   handleGetCurrentTool,
  'mcp:create-annotation':  handleCreateAnnotation,
  'mcp:list-annotations':   handleListAnnotations,
  'mcp:get-annotation':     handleGetAnnotation,
  'mcp:update-annotation':  handleUpdateAnnotation,
  'mcp:delete-annotation':  handleDeleteAnnotation,
  'mcp:select-annotation':  handleSelectAnnotation,
  'mcp:clear-selection':    handleClearSelection,
  // App control: editing
  'mcp:undo':               handleUndo,
  'mcp:redo':               handleRedo,
  // App control: documents / tabs
  'mcp:list-tabs':          handleListTabs,
  'mcp:stand':              handleStand,
  'mcp:switch-tab':         handleSwitchTab,
  'mcp:close-tab':          handleCloseTab,
  'mcp:new-blank-pdf':      handleNewBlankPdf,
  'mcp:save-pdf':           handleSavePdf,
  // App control: view
  'mcp:set-view-mode':      handleSetViewMode,
  'mcp:fit-page':           handleFitPage,
  'mcp:fit-width':          handleFitWidth,
  'mcp:get-page-count':     handleGetPageCount,
  'mcp:get-page-text':      handleGetPageText,
  'mcp:replace-text':       handleReplaceText,
  'mcp:translate-page':     handleTranslatePage,
  // App control: measurement scale
  'mcp:set-measure-scale':  handleSetMeasureScale,
  // Plattegrond: sparingen, ruimten en verankerde maatvoering
  'mcp:floorplan':          handleFloorplan,
  // Gevelelement: vliesgevel en kozijn (#475)
  'mcp:facade-element':     handleFacadeElement,
  // Take-off / schedules
  'mcp:get-takeoff':        handleGetTakeoff,
  'mcp:place-schedule':     handlePlaceSchedule,
  'mcp:update-schedule':    handleUpdateSchedule,
  'mcp:delete-schedule':    handleDeleteSchedule,
  'mcp:structural-layout':  handleStructuralLayout,
  // Commandolaag: elke lintknop en elk gereedschap
  'mcp:list-commands':      handleListCommands,
  'mcp:run-command':        handleRunCommand,
  // Interface lezen (#584)
  'mcp:read-ui':            handleReadUi,
  // Vectorknipsel, symboolschaal, bladhoofd
  'mcp:snippet-cut':        handleSnippetCut,
  'mcp:snippet-paste':      handleSnippetPaste,
  'mcp:snippet-flatten':    handleSnippetFlatten,
  'mcp:symbol-scale':       handleSymbolScale,
  'mcp:titleblock':         handleTitleblock,
  // CAD-import zonder venster
  'mcp:import-cad':         handleImportCad,
  'mcp:export-cad':         handleExportCad,
  'mcp:export-ifcx':        handleExportIfcx,
  // Afdrukken zonder printvenster
  'mcp:print-to-pdf':       handlePrintToPdf,
  'mcp:print':              handlePrint,
  'mcp:list-printers':      handleListPrinters,
  // Annotatielagen (#468)
  'mcp:list-layers':        handleListLayers,
  'mcp:create-layer':       handleCreateLayer,
  'mcp:set-layer':          handleSetLayer,
  // Systeemtypen (#567)
  'mcp:list-system-types':       handleListSystemTypes,
  'mcp:register-system-type':    handleRegisterSystemType,
  'mcp:update-system-type':      handleUpdateSystemType,
  'mcp:open-system-type-editor': handleOpenSystemTypeEditor,
  'mcp:get-system-geometry':     handleGetSystemGeometry,
  // Extensies beheren zonder dialoog (#550); de regels staan in plugins/extension-mcp.js
  'mcp:list-extensions':    (p) => import('./plugins/extension-mcp.js').then((m) => m.handleListExtensions(p)),
  'mcp:install-extension':  (p) => import('./plugins/extension-mcp.js').then((m) => m.handleInstallExtension(p)),
  'mcp:reload-extension':   (p) => import('./plugins/extension-mcp.js').then((m) => m.handleReloadExtension(p)),
  // Gestructureerde opdrachten van extensies (#575); de regels staan in plugins/structured-commands.js
  'mcp:call-extension-command':   (p) => import('./plugins/structured-commands.js').then((m) => m.handleCallExtensionCommand(p)),
  'mcp:cancel-extension-command': (p) => import('./plugins/structured-commands.js').then((m) => m.handleCancelExtensionCommand(p)),
  // Accounts introspection — deactivated (cloud accounts feature removed)
  'mcp:accounts-status':    handleAccountsStatus,
  'mcp:accounts-fetch':     handleAccountsFetch,
  // Agenttaken van extensies (#556); de regels staan in plugins/agent-tasks.js
  'mcp:agent-task-pending': (p) => import('./plugins/agent-tasks.js').then((m) => m.handleAgentTaskPending(p)),
  'mcp:agent-task-result':  (p) => import('./plugins/agent-tasks.js').then((m) => m.handleAgentTaskResult(p)),
};

/**
 * Eén opdracht in de app zelf: dezelfde handler die een `mcp:*`-event van de
 * Rust-server uitvoert. Voor de assistent van de werkplek (#977,
 * core/werkplek-app.js), die in de browser draait zonder de MCP-server van
 * de desktop-app. Een handler die gooit, geeft { ok: false, error }, net als
 * over de brug van Tauri; een fout met een code (NIET_IN_BROWSER van
 * core/platform.js) gaat door, zodat de werkplek hem herkent.
 */
export async function runAppEvent(name, params = {}) {
  if (!Object.hasOwn(HANDLERS, name)) throw new Error(`unknown app command: ${name}`);
  try {
    return await HANDLERS[name](params ?? {});
  } catch (e) {
    if (e && typeof e === 'object' && typeof e.code === 'string') throw e;
    return { ok: false, error: `${e?.message ?? e}` };
  }
}

/**
 * Gestructureerde opdrachten van extensies (#575) staan in tools/list van de
 * MCP-server: na elke wijziging gaat de hele lijst naar Rust
 * (mcp_set_extension_tools). Het volgnummer loopt ook over een herlading van
 * de WebView door, zodat Rust een oudere lijst die later aankomt negeert.
 */
async function synchroniseerExtensieTools(invoke) {
  const { gestructureerdeOpdrachten } = await import('./plugins/structured-commands.js');
  let gepland = false;
  let teller = 0;
  const stuur = () => {
    if (gepland) return;
    gepland = true;
    queueMicrotask(async () => {
      gepland = false;
      const seq = Math.floor((performance.timeOrigin + performance.now()) * 1000) + (++teller % 1000);
      try {
        await invoke('mcp_set_extension_tools', { tools: gestructureerdeOpdrachten.mcpTools(), seq });
      } catch (e) {
        console.warn('[mcp-bridge] extension commands not passed to the MCP server:', e);
      }
    });
  };
  gestructureerdeOpdrachten.abonneer(stuur);
  stuur();
}

/** Wire up all `mcp:*` listeners. Safe to call once at startup. Becomes
 *  a no-op when Tauri isn't present (browser dev mode). */
export async function initMcpBridge() {
  if (!window.__TAURI__?.core?.invoke) {
    // Definitely not in Tauri.
    return;
  }

  // Resolve the event API. Prefer the global, fall back to the npm
  // module so we still work if `withGlobalTauri` is ever turned off.
  let ev = window.__TAURI__?.event;
  if (!ev) {
    try {
      ev = await import('@tauri-apps/api/event');
    } catch (e) {
      console.warn('[mcp-bridge] event API unavailable:', e);
      return;
    }
  }

  const wired = [];
  for (const [name, handler] of Object.entries(HANDLERS)) {
    try {
      await ev.listen(name, async (event) => {
        const payload = event?.payload ?? {};
        const requestId = payload.request_id;
        const params = payload.params ?? {};
        if (typeof requestId !== 'number') {
          console.warn('[mcp-bridge] missing request_id in', name, payload);
          return;
        }
        let result;
        try {
          result = await handler(params);
        } catch (e) {
          console.warn('[mcp-bridge] handler threw for', name, e);
          result = { ok: false, error: `${e?.message ?? e}` };
        }
        await respond(requestId, result);
      });
      wired.push(name);
    } catch (e) {
      console.warn('[mcp-bridge] listen failed for', name, e);
    }
  }
  window.__mcpBridgeReady = true;
  window.__mcpBridgeEvents = wired;
  synchroniseerExtensieTools(window.__TAURI__.core.invoke)
    .catch((e) => console.warn('[mcp-bridge] extension commands unavailable:', e));
  console.log('[mcp-bridge] ready, events:', wired);
  // Notify the Rust side so we can confirm wire-up from outside the WebView
  // (devtools console isn't visible when launched headless).
  try {
    await window.__TAURI__.core.invoke('mcp_bridge_ready', { events: wired });
  } catch {
    /* harmless when running against an older binary without the cmd */
  }
}
