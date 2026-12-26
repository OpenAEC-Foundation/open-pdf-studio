//! PDFium rendering integration for Open PDF Studio.
//!
//! Wraps the `pdfium-render` crate with the bindings we need for
//! `render_pdf_page` and `render_thumbnail` Tauri commands. Owns a
//! single static `Pdfium` instance for the lifetime of the app.
//!
//! Thread-safety: the `thread_safe` feature of `pdfium-render` wraps every
//! call in an internal mutex, so multiple Tauri command threads can
//! invoke PDFium concurrently — they just serialise inside PDFium.

use std::path::Path;
use std::sync::OnceLock;
use pdfium_render::prelude::*;

/// Thin Lines view mode (#595). Same file as the pdfium-worker sidecar uses,
/// so the in-process fallback thins exactly what the workers thin.
#[path = "../../../pdfium-worker/src/thin_lines.rs"]
pub mod thin_lines;
#[path = "../../../pdfium-worker/src/mesh_bbox.rs"]
pub mod mesh_bbox;
/// Editable widgets out of, signatures and push buttons in, the screen
/// bitmap (#1101). Same file as the pdfium-worker sidecar uses.
#[path = "../../../pdfium-worker/src/screen_widgets.rs"]
mod screen_widgets;
#[path = "../../../pdfium-worker/src/render_budget.rs"]
#[allow(dead_code)] // SCREEN_RGBA_BYTES is de worker-grens; de app gebruikt eigen budgetten.
mod render_budget;

/// Bytebudget voor de in-proc-terugval van de schermrenders (#676). Die
/// terugval bestaat juist voor bitmaps die niet in het gedeelde geheugen van
/// een worker passen (64 MiB): de paginabitmap-cache rondt de schaal op naar
/// een macht van twee boven de as-grens van 4096 px, dus tot 8192 px per as
/// (256 MiB RGBA), en knipsel-tegels van 4096 x 4096 liggen net boven de
/// worker-grens. Twee keer die 256 MiB als marge; ongeldige of absurde
/// geometrie blijft zo begrensd.
pub const INPROC_SCREEN_RGBA_BYTES: u64 = 512 * 1024 * 1024;

/// Geen bytebudget: printen, OCR, PNG-export en MCP-referentierenders vragen
/// bewust grote bitmaps (A0 op 300 dpi is ruim 500 MiB). Alleen de geometrie
/// wordt gecontroleerd.
pub const NO_RGBA_BUDGET: u64 = u64::MAX;

/// Global PDFium instance. Initialised once at app start by
/// `init_pdfium`. Subsequent calls to `pdfium()` are zero-cost lookups.
static PDFIUM: OnceLock<Pdfium> = OnceLock::new();

/// Pad van de geladen PDFium-bibliotheek. De ontsleuteling van PDF's met een
/// wachtwoord (beveiligde_pdf.rs) spreekt daarin C-functies aan die de
/// Rust-schil niet aanbiedt.
static PDFIUM_BIBLIOTHEEK: OnceLock<std::path::PathBuf> = OnceLock::new();

/// Pad van de PDFium-bibliotheek, als die geladen en geïnitialiseerd is.
pub fn bibliotheek_pad() -> Option<std::path::PathBuf> {
    PDFIUM.get()?;
    PDFIUM_BIBLIOTHEEK.get().cloned()
}

/// Path where the PDFium library is expected in `dll_dir`: the one
/// `init_pdfium` loads, and the one the missing-files check looks at.
pub fn bibliotheek_verwacht_pad(dll_dir: &Path) -> std::path::PathBuf {
    Pdfium::pdfium_platform_library_name_at_path(dll_dir)
}

/// Initialise the PDFium runtime by dynamically loading the DLL at the
/// given directory. Call this exactly once during app startup, before
/// any Tauri command runs.
///
/// On failure (DLL missing / corrupt / wrong arch) this returns an
/// error containing the underlying message — the caller should treat
/// this as fatal because no PDF rendering is possible without PDFium.
pub fn init_pdfium(dll_dir: &Path) -> Result<(), String> {
    let _guard = inproc_guard();
    if PDFIUM.get().is_some() {
        return Ok(()); // Already initialised — idempotent.
    }

    let bibliotheek = bibliotheek_verwacht_pad(dll_dir);
    let bindings = Pdfium::bind_to_library(&bibliotheek)
        .map_err(|e| format!("Failed to load PDFium DLL from {:?}: {}", dll_dir, e))?;

    let pdfium = Pdfium::new(bindings);

    PDFIUM
        .set(pdfium)
        .map_err(|_| "PDFium was concurrently initialised".to_string())?;
    let _ = PDFIUM_BIBLIOTHEEK.set(bibliotheek);

    Ok(())
}

/// Access the global PDFium instance. Panics if `init_pdfium` was
/// never called or failed — callers should rely on app-start order to
/// guarantee initialisation.
pub fn pdfium() -> &'static Pdfium {
    PDFIUM
        .get()
        .expect("PDFium not initialised. Call init_pdfium() during app startup.")
}

use std::collections::HashMap;
use std::sync::{Arc, Mutex};

/// Serialises ALL in-proc PDFium FFI work — document loading and page / region /
/// thumbnail rendering — onto a single global lock.
///
/// The wrapper's `thread_safe` feature provides Send/Sync, not sufficient
/// serialization (upstream #262). We serialize complete operations, including
/// document destruction and initialization. Worker processes have separate C
/// state and process requests sequentially.
///
/// The guard is only ever held across synchronous FFI work — never across an
/// `.await` — so it cannot stall or deadlock the async runtime. Callers that
/// compose (e.g. `render_thumbnail_to_json` → `render_page_to_rgba`) must lock
/// at exactly one level to avoid re-entrant self-deadlock; see those functions.
static PDFIUM_INPROC_LOCK: Mutex<()> = Mutex::new(());

/// Acquire the in-proc PDFium lock, recovering from a poisoned mutex (a prior
/// panic mid-render) rather than permanently disabling all rendering.
///
/// `pub(crate)`: the CAD export (`cad_export.rs`) reads page objects through
/// the same PDFium library and must hold this lock while it does.
pub(crate) fn inproc_guard() -> std::sync::MutexGuard<'static, ()> {
    PDFIUM_INPROC_LOCK.lock().unwrap_or_else(|p| p.into_inner())
}

/// Wrapper around a loaded PDFium document. Holds the parsed byte buffer
/// alive for the document's lifetime via `Arc<Vec<u8>>`, and the raw
/// `PdfDocument<'static>` (lifetime extended unsafely via the static
/// PDFIUM ref). We never let the bytes outlive the wrapper, so this is
/// sound.
pub struct PdfiumDocumentHandle {
    // Order matters: `_bytes` must outlive `document`.
    document: Option<PdfDocument<'static>>,
    _bytes: Arc<Vec<u8>>,
}

impl PdfiumDocumentHandle {
    /// Construct a handle from raw PDF bytes. Returns Err on parse failure
    /// (corrupt PDF / unsupported encryption / etc).
    pub fn load_from_bytes(bytes: Arc<Vec<u8>>) -> Result<Self, String> {
        // Guard against an uninitialised PDFium (init_pdfium is now non-fatal,
        // so the library may be absent on a misbuilt bundle) — return an error
        // instead of letting pdfium() panic on the first render.
        if PDFIUM.get().is_none() {
            return Err("PDFium is not available — rendering is disabled on this build.".into());
        }
        // Tiny mesh shadings get a render-only /BBox (#395). The patched copy
        // lives only in this handle; the caller's bytes (used for saving) are
        // left untouched. Should PDFium reject the patched copy, the original
        // bytes load as before.
        match mesh_bbox::bound_tiny_mesh_shadings(&bytes) {
            Some(patched) => Self::load_exact(Arc::new(patched)).or_else(|e| {
                eprintln!("[mesh-bbox] patched copy rejected ({}); loading the original", e);
                Self::load_exact(bytes)
            }),
            None => Self::load_exact(bytes),
        }
    }

    fn load_exact(bytes: Arc<Vec<u8>>) -> Result<Self, String> {
        // Safety: the document borrows from `bytes` and from `PDFIUM`. Both
        // live for 'static: `_bytes` is kept alive in the same struct, and
        // PDFIUM is a OnceLock<Pdfium> that is never dropped.
        let bytes_ref: &'static [u8] = unsafe {
            std::slice::from_raw_parts(bytes.as_ptr(), bytes.len())
        };

        let document = {
            // Loading is an in-proc PDFium FFI call: serialise it against all
            // rendering so opening a document can't race an in-flight render.
            let _guard = inproc_guard();
            pdfium()
                .load_pdf_from_byte_slice(bytes_ref, None)
                .map_err(|e| format!("Failed to load PDF via PDFium: {}", e))?
        };

        Ok(Self {
            document: Some(document),
            _bytes: bytes,
        })
    }

    pub fn document(&self) -> &PdfDocument<'static> {
        self.document.as_ref().expect("live PDFium document")
    }
}

impl Drop for PdfiumDocumentHandle {
    fn drop(&mut self) {
        // FPDF_CloseDocument is FFI too; the backing bytes must still be alive.
        let _guard = inproc_guard();
        drop(self.document.take());
    }
}

/// Document-handle cache. Tauri state. Keyed by full file path.
#[derive(Default)]
pub struct PdfiumDocCache(pub Mutex<HashMap<String, Arc<PdfiumDocumentHandle>>>);

/// Get an Arc-wrapped PdfiumDocumentHandle for `path`. Reads bytes from
/// disk on cache miss. For the production hot path where bytes are already
/// cached, prefer `get_or_load_pdfium_doc_with_bytes`.
pub fn get_or_load_pdfium_doc(
    path: &str,
    cache: &PdfiumDocCache,
) -> Result<Arc<PdfiumDocumentHandle>, String> {
    get_or_load_pdfium_doc_with(path, cache, || {
        std::fs::read(path).map(Arc::new).map_err(|e| format!("Read {}: {}", path, e))
    })
}

/// Same as above but bytes are supplied directly. Used by Tauri commands
/// that already cache bytes via PdfBytesCache.
pub fn get_or_load_pdfium_doc_with_bytes(
    path: &str,
    bytes: Arc<Vec<u8>>,
    cache: &PdfiumDocCache,
) -> Result<Arc<PdfiumDocumentHandle>, String> {
    get_or_load_pdfium_doc_with(path, cache, || Ok(bytes))
}

/// Acquire the source bytes only if the parsed document is missing.
pub fn get_or_load_pdfium_doc_with(
    path: &str,
    cache: &PdfiumDocCache,
    load_bytes: impl FnOnce() -> Result<Arc<Vec<u8>>, String>,
) -> Result<Arc<PdfiumDocumentHandle>, String> {
    {
        let map = cache.0.lock().map_err(|e| format!("Pdfium doc cache lock: {}", e))?;
        if let Some(h) = map.get(path) {
            return Ok(h.clone());
        }
    }

    let handle = Arc::new(PdfiumDocumentHandle::load_from_bytes(load_bytes()?)?);

    let mut map = cache.0.lock().map_err(|e| format!("Pdfium doc cache lock: {}", e))?;
    if let Some(existing) = map.get(path) {
        return Ok(existing.clone());
    }
    map.insert(path.to_string(), handle.clone());
    Ok(handle)
}

/// Page size in PDF points (width, height) as rendered, i.e. with the page's
/// /Rotate applied: the same shape `render_page_to_rgba` produces, without
/// rendering anything. Printing uses it to pick the paper orientation before
/// the printer DC exists.
pub fn page_size_pt(doc: &PdfDocument<'static>, page_index: u32) -> Result<(f32, f32), String> {
    // Same locking rule as render_page_to_rgba: the guard outlives `page`.
    let _guard = inproc_guard();
    let pages = doc.pages();
    let page = pages
        .get(page_index as i32)
        .map_err(|e| format!("Page {} not found: {}", page_index, e))?;
    Ok((page.width().value, page.height().value))
}

/// How many non-whitespace characters the page's text layer holds (also
/// invisible OCR text). Batch OCR (#382) uses it to skip pages that already
/// carry text.
///
/// Counted character by character. `all()` asks for the text inside the page
/// size rectangle, which misses every character on a page with `/Rotate` or
/// with a MediaBox that does not start at the origin; such a page then
/// counted as having no text and was recognised again (#1654).
pub fn page_text_chars(doc: &PdfDocument<'static>, page_index: u32) -> Result<u32, String> {
    let _guard = inproc_guard();
    let pages = doc.pages();
    let page = pages
        .get(page_index as i32)
        .map_err(|e| format!("Page {} not found: {}", page_index, e))?;
    let text = page.text().map_err(|e| format!("Page {} text: {}", page_index, e))?;
    let count = text
        .chars()
        .iter()
        .filter_map(|c| c.unicode_char())
        .filter(|c| !c.is_whitespace())
        .count();
    Ok(u32::try_from(count).unwrap_or(u32::MAX))
}

/// Render a single page to RGBA pixel bytes at the requested scale and
/// rotation. Returns (width, height, rgba) where rgba length is
/// width * height * 4.
///
/// `scale = 1.0` produces 1 PDF point = 1 pixel. The caller is
/// responsible for any DPR adjustment.
///
/// `rotation` is in degrees, must be one of 0, 90, 180, 270.
///
/// /AP annotation streams are rendered (FPDF_ANNOT flag on) so sticky
/// notes from Acrobat etc. appear, matching Chrome/Edge behaviour.
pub fn render_page_to_rgba(
    doc: &PdfDocument<'static>,
    page_index: u32,
    scale: f32,
    rotation: i32,
) -> Result<(u32, u32, Vec<u8>), String> {
    render_page_with_form_data(doc, page_index, scale, rotation, false, NO_RGBA_BUDGET, true)
}

/// `render_page_to_rgba` for the screen: `thin_lines` draws every vector
/// stroke as a hairline (Thin Lines view mode, #595). Printing, OCR and
/// exports keep calling `render_page_to_rgba`, so they always get the true
/// line widths and stored form appearances. Editable fields are owned by the
/// PDF.js form layer (#1101), so the bitmap must not contain them; signatures
/// and push buttons, which that layer cannot draw, stay in.
/// `max_rgba_bytes` is the caller's bitmap budget (#676).
pub fn render_page_to_rgba_opts(
    doc: &PdfDocument<'static>,
    page_index: u32,
    scale: f32,
    rotation: i32,
    thin_lines: bool,
    max_rgba_bytes: u64,
) -> Result<(u32, u32, Vec<u8>), String> {
    render_page_with_form_data(doc, page_index, scale, rotation, thin_lines, max_rgba_bytes, false)
}

/// `render_page_to_rgba_opts` with every widget's stored appearance, for a
/// picture of the page without the interactive form layer on top (the page
/// thumbnails, #1101).
pub fn render_page_to_rgba_with_forms(
    doc: &PdfDocument<'static>,
    page_index: u32,
    scale: f32,
    rotation: i32,
    thin_lines: bool,
    max_rgba_bytes: u64,
) -> Result<(u32, u32, Vec<u8>), String> {
    render_page_with_form_data(doc, page_index, scale, rotation, thin_lines, max_rgba_bytes, true)
}

/// `all_forms`: every widget (output). Otherwise the screen look: editable
/// widgets left to the form layer, see `screen_widgets`.
fn render_page_with_form_data(
    doc: &PdfDocument<'static>,
    page_index: u32,
    scale: f32,
    rotation: i32,
    thin_lines: bool,
    max_rgba_bytes: u64,
    all_forms: bool,
) -> Result<(u32, u32, Vec<u8>), String> {
    // Serialise all in-proc PDFium work (see PDFIUM_INPROC_LOCK). Declared
    // first so the guard outlives `pages`/`page`, whose Drop also calls PDFium.
    let _guard = inproc_guard();
    let pages = doc.pages();
    let page = pages
        .get(page_index as i32)
        .map_err(|e| format!("Page {} not found: {}", page_index, e))?;
    // A fresh handle per call: the thinned widths die with it.
    if thin_lines {
        thin_lines::thin_strokes(&page);
    }

    let width_pt = page.width().value;
    let height_pt = page.height().value;

    let (target_w, target_h) = render_budget::dimensions(width_pt, height_pt, scale, max_rgba_bytes)
        .map_err(|e| e.to_string())?;

    let rot = match rotation.rem_euclid(360) {
        0 => PdfPageRenderRotation::None,
        90 => PdfPageRenderRotation::Degrees90,
        180 => PdfPageRenderRotation::Degrees180,
        270 => PdfPageRenderRotation::Degrees270,
        other => return Err(format!("Unsupported rotation: {}", other)),
    };

    let widgets = (!all_forms).then(|| screen_widgets::ScreenWidgets::prepare(&page));
    let form_pass = widgets.as_ref().is_none_or(|w| w.render_form_data());
    // Without the form pass the binding renders through a matrix, and its
    // own rotation puts a quarter-turned page outside the bitmap (a white
    // page): the turn then goes into our matrix, see turned_page.
    let config = if form_pass || rot == PdfPageRenderRotation::None {
        PdfRenderConfig::new()
            .set_target_width(target_w)
            .set_maximum_height(target_h)
            .rotate(rot, true)
            .render_form_data(form_pass)
    } else {
        let ((w, h), m) = render_budget::turned_page(rotation, width_pt, height_pt, (target_w, target_h))
            .ok_or_else(|| format!("Unsupported rotation: {}", rotation))?;
        PdfRenderConfig::new()
            .set_fixed_size(w, h)
            .transform(m[0], m[1], m[2], m[3], m[4], m[5])
            .map_err(|e| format!("invalid transform: {}", e))?
            .render_form_data(false)
    };
    let config = config
        // ANNOTATION OWNERSHIP: PDFium does NOT render /Annot entries; our
        // own annotation-converter.js reads them into state.documents[]
        // and the annotation-canvas overlay draws them on top. This means
        // user deletes/edits via the UI reflect immediately — no need to
        // re-serialize the PDF + re-render to see the change. The fallback
        // before this was render_annotations(true) which double-rendered
        // every annotation (once by PDFium into the bitmap, once by our
        // overlay) and made deletes invisible until save+reload.
        //
        // KNOWN GAP: any /Annot subtype that annotation-converter doesn't
        // import will not be drawn. The converter currently covers
        // Highlight, Underline, StrikeOut, Square, Polygon, PolyLine, Ink,
        // FreeText, Circle, Line, Stamp, and the project's private OPS
        // subtypes. Exotic subtypes from third-party editors may be lost.
        .render_annotations(false)
        // FPDF_LCD_TEXT: subpixel antialiased text. Matches what Chromium /
        // Edge use by default.
        .use_lcd_text_rendering(true)
        .set_format(PdfBitmapFormat::BGRA);
    // KNOWN LIMITATION (v1.52 follow-up): PDFs with OCG (Optional Content
    // Group) layers that are hidden by default in viewer preferences
    // render those layers VISIBLE because pdfium-render 0.9.1 does not
    // expose FPDFOCG_IsContentVisible. Needs custom FFI calls.

    let bitmap = page
        .render_with_config(&config)
        .map_err(|e| format!("PDFium render failed: {}", e))?;
    drop(widgets);

    let actual_w = bitmap.width() as u32;
    let actual_h = bitmap.height() as u32;
    let rgba = bitmap.as_rgba_bytes();

    Ok((actual_w, actual_h, rgba))
}

// ─── Tauri-layer pixmap cache ─────────────────────────────────────────────────

use std::collections::VecDeque;

/// A fully-rendered RGBA pixmap. Stored Arc-wrapped so cache hits clone
/// cheaply (atomic refcount) — the wire copy still happens at IPC time,
/// but the buffer lives once in memory regardless of how many concurrent
/// renders hold a handle.
pub struct CachedPixmap {
    pub width: u32,
    pub height: u32,
    pub rgba: Arc<Vec<u8>>,
}

/// Bounded-FIFO cache of fully-rendered pixmaps. Key: (path, page_idx,
/// scale_q = round(scale*10000), rotation, thin_lines). Thin Lines (#595)
/// is part of the key: the same page at the same zoom looks different with
/// and without it, and switching back must not serve the other look. Sized to keep BARN's 7 pages
/// at 2-3 zoom levels comfortably resident (~20 entries), with headroom
/// for multi-doc workflows. 40 entries × ~15 MB ≈ 600 MB upper bound.
const PIXMAP_CACHE_MAX_ENTRIES: usize = 40;

/// (path, page, scale x 10 000, rotation, Thin Lines, all form widgets).
pub type PixmapKey = (String, u32, u32, i32, bool, bool);

/// Cache key of one whole-page render.
pub fn pixmap_key(path: &str, page_index: u32, scale: f32, rotation: i32, thin_lines: bool, forms: bool) -> PixmapKey {
    (path.to_string(), page_index, (scale * 10_000.0).round() as u32, rotation, thin_lines, forms)
}

pub struct PixmapCache {
    map: HashMap<PixmapKey, Arc<CachedPixmap>>,
    order: VecDeque<PixmapKey>,
    max_entries: usize,
}

impl PixmapCache {
    fn new(max_entries: usize) -> Self {
        Self {
            map: HashMap::new(),
            order: VecDeque::with_capacity(max_entries),
            max_entries,
        }
    }

    pub fn get(&self, key: &PixmapKey) -> Option<Arc<CachedPixmap>> {
        self.map.get(key).cloned()
    }

    pub fn insert(&mut self, key: PixmapKey, value: Arc<CachedPixmap>) {
        if self.map.insert(key.clone(), value).is_none() {
            self.order.push_back(key);
            while self.order.len() > self.max_entries {
                if let Some(old) = self.order.pop_front() {
                    self.map.remove(&old);
                }
            }
        }
    }

    pub fn clear(&mut self) {
        self.map.clear();
        self.order.clear();
    }

    /// Alle pixmaps van één document weg (document gesloten).
    pub fn remove_path(&mut self, path: &str) {
        self.map.retain(|k, _| k.0 != path);
        self.order.retain(|k| k.0 != path);
    }

    pub fn stats(&self) -> (usize, usize) {
        let bytes: usize = self.map.values().map(|v| v.rgba.len()).sum();
        (self.map.len(), bytes)
    }
}

/// Tauri state wrapper.
#[derive(Default)]
pub struct PixmapCacheState(pub Mutex<Option<PixmapCache>>);

impl PixmapCacheState {
    pub fn ensure(&self) {
        let mut guard = self.0.lock().unwrap();
        if guard.is_none() {
            *guard = Some(PixmapCache::new(PIXMAP_CACHE_MAX_ENTRIES));
        }
    }
}

// ─── Thumbnail rendering ───────────────────────────────────────────────────────

/// Render a low-resolution thumbnail of a single page, encoded as a
/// JSON string `{"dataURL":"data:image/jpeg;base64,...","width":N,"height":N}`.
///
/// `max_width` is in pixels — the page is scaled so the longest side
/// fits within this. Aspect ratio preserved.
///
/// The JSON shape matches the legacy wire format that left-panel.js
/// expects: it does `JSON.parse(result)` and accesses `.dataURL`,
/// `.width`, `.height`.
pub fn render_thumbnail_to_json(
    doc: &PdfDocument<'static>,
    page_index: u32,
    max_width: u32,
    rotation: i32,
) -> Result<String, String> {
    // Read the page width under the in-proc PDFium lock, then release it before
    // render_page_to_rgba (which re-acquires the same, non-re-entrant lock).
    let w_pt = {
        let _guard = inproc_guard();
        let pages = doc.pages();
        let page = pages
            .get(page_index as i32)
            .map_err(|e| format!("Page {}: {}", page_index, e))?;
        page.width().value
    };
    // The parameter is named `max_width` and callers (left-panel.js thumbnail
    // path) treat it as "thumbnail width is exactly this many pixels".
    // Earlier this used `w_pt.max(h_pt)` (max-axis semantics) which made
    // portrait pages render at narrower-than-requested widths (e.g. A4
    // portrait at maxWidth=140 became 99×140 instead of 140×198), giving
    // visibly different sizes than the JS-replay vector path (which is
    // strictly width-targeted). Mismatched thumbnail widths in the panel
    // produced the user-reported "different sizes" issue. Width-target the
    // scale so both paths produce identical (140×<aspect-h>) thumbnails.
    let scale = max_width as f32 / w_pt;

    let (w, h, rgba) = render_page_to_rgba(doc, page_index, scale, rotation)?;

    // Convert RGBA -> RGB for JPEG (JPEG doesn't support alpha).
    let mut rgb = Vec::with_capacity((w * h * 3) as usize);
    for chunk in rgba.chunks(4) {
        rgb.push(chunk[0]);
        rgb.push(chunk[1]);
        rgb.push(chunk[2]);
    }

    let mut jpeg_bytes = Vec::with_capacity(rgb.len() / 4);
    {
        use image::codecs::jpeg::JpegEncoder;
        use image::ImageEncoder;
        let encoder = JpegEncoder::new_with_quality(&mut jpeg_bytes, 75);
        encoder
            .write_image(&rgb, w, h, image::ExtendedColorType::Rgb8)
            .map_err(|e| format!("JPEG encode: {}", e))?;
    }

    use base64::Engine;
    let b64 = base64::engine::general_purpose::STANDARD.encode(&jpeg_bytes);
    let data_url = format!("data:image/jpeg;base64,{}", b64);

    Ok(format!(
        r#"{{"dataURL":"{}","width":{},"height":{}}}"#,
        data_url, w, h
    ))
}

// ─── Region / tile rendering ───────────────────────────────────────────────────

/// Render only a sub-rectangle of a PDF page to RGBA pixel bytes. The
/// output bitmap is sized `(region_w_pt * scale, region_h_pt * scale)` —
/// vastly smaller than rendering the full page at high zoom.
///
/// `region_*_pt` are in PDF user-space POINTS (1pt = 1/72 inch). They
/// describe which sub-rectangle of the page (origin top-left, before
/// rotation) to render. `scale` is the zoom factor (1.0 = 100%).
///
/// Used by the tile-mode render path for high-zoom viewing — only the
/// visible viewport region is rasterised, avoiding the giant full-page
/// bitmap and browser canvas-size limit.
///
/// Returns `(bitmap_width_px, bitmap_height_px, rgba_bytes)`.
///
/// # Limitations
/// - `rotation` must be 0 for this release. Non-zero values return `Err`.
///   Rotation support will be added in a subsequent step.
pub fn render_page_region_to_rgba(
    doc: &PdfDocument<'static>,
    page_index: u32,
    scale: f32,
    rotation: i32,
    region_x_pt: f32,
    region_y_pt: f32,
    region_w_pt: f32,
    region_h_pt: f32,
    thin_lines: bool,
) -> Result<(u32, u32, Vec<u8>), String> {
    if rotation != 0 {
        return Err(format!(
            "render_page_region_to_rgba: rotation {} not yet supported (only 0 is implemented)",
            rotation
        ));
    }

    if region_w_pt <= 0.0 || region_h_pt <= 0.0 {
        return Err(format!(
            "render_page_region_to_rgba: region dimensions must be positive (got {}x{})",
            region_w_pt, region_h_pt
        ));
    }

    let (bitmap_w, bitmap_h) = render_budget::dimensions(region_w_pt, region_h_pt, scale, INPROC_SCREEN_RGBA_BYTES)
        .map_err(|e| e.to_string())?;
    if !region_x_pt.is_finite() || !region_y_pt.is_finite() ||
        !(region_x_pt * scale).is_finite() || !(region_y_pt * scale).is_finite() {
        return Err("PDF_INVALID_GEOMETRY: non-finite tile origin".into());
    }

    // Serialise all in-proc PDFium work (see PDFIUM_INPROC_LOCK). Declared
    // first so the guard outlives `pages`/`page`, whose Drop also calls PDFium.
    let _guard = inproc_guard();
    let pages = doc.pages();
    let page = pages
        .get(page_index as i32)
        .map_err(|e| format!("Page {} not found: {}", page_index, e))?;
    // Thin Lines (#595): fresh handle per call, see render_page_to_rgba_opts.
    if thin_lines {
        thin_lines::thin_strokes(&page);
    }

    // Build the affine matrix that maps the full page coordinate space to
    // bitmap pixels, then shifts so that `region_x_pt, region_y_pt` lands
    // at pixel (0,0).
    //
    // PDF user-space convention for FPDF_RenderPageBitmapWithMatrix (via
    // pdfium-render's `transform()` path):
    //   x' = a*x + c*y + e
    //   y' = b*x + d*y + f
    //
    //   a = scale_x  (x scale factor)
    //   d = scale_y  (y scale factor — positive; PDFium handles Y-flip internally)
    //   e = -region_x_pt * scale_x  (translate so region left edge → pixel 0)
    //   f = -region_y_pt * scale_y  (translate so region top edge → pixel 0)
    //   b = c = 0    (no shear / rotation)
    let scale_x = scale;
    let scale_y = scale;

    let tx = -region_x_pt * scale_x;
    let ty = -region_y_pt * scale_y;

    // PdfRenderConfig field order: transform(a, b, c, d, e, f)
    // We call set_fixed_size so the bitmap is exactly (bitmap_w × bitmap_h)
    // and use_auto_scaling = false, so no additional scale is baked in.
    // transform() sets do_render_form_data = false, which causes
    // FPDF_RenderPageBitmapWithMatrix to be used.
    let config = PdfRenderConfig::new()
        .set_fixed_size(bitmap_w, bitmap_h)
        .transform(scale_x, 0.0, 0.0, scale_y, tx, ty)
        .map_err(|e| format!("render_page_region_to_rgba: invalid transform matrix: {}", e))?
        // ANNOTATION OWNERSHIP: see render_page_to_rgba above. Tiles must
        // omit /Annot entries too so the overlay-canvas is the single
        // source of truth at every zoom level. Without this, high-zoom
        // tiles would still bake annotations into the bitmap and deleted
        // annotations would persist visually in tile regions.
        .render_annotations(false)
        .use_lcd_text_rendering(true)
        .set_format(PdfBitmapFormat::BGRA);

    let bitmap = page
        .render_with_config(&config)
        .map_err(|e| format!("PDFium region render failed: {}", e))?;

    let actual_w = bitmap.width() as u32;
    let actual_h = bitmap.height() as u32;

    // as_rgba_bytes() handles the BGRA→RGBA conversion automatically (matches
    // the existing render_page_to_rgba output shape).
    let mut rgba = bitmap.as_rgba_bytes();
    // No form pass with a matrix: signatures and push buttons are drawn in
    // separately; editable fields stay with the form layer (#1101).
    screen_widgets::ScreenWidgets::prepare(&page).draw_faces_into_tile(
        &mut rgba, actual_w as usize, actual_h as usize, scale, region_x_pt * scale_x, region_y_pt * scale_y, true,
    );

    Ok((actual_w, actual_h, rgba))
}

// ─── Printen van een pagina die al op papiergrootte is opgemaakt ─────────────

/// Wat er op een pagina staat, voor het printen van een pagina die de
/// printdialoog al op papiergrootte heeft opgemaakt (`print_windows`,
/// plaatsing `Vel`): alleen het deel met inhoud hoeft gerenderd te worden.
pub struct PaginaInhoud {
    /// De zichtbare pagina (MediaBox en CropBox) in gebruikersruimte.
    pub kader: crate::print_plaatsing::PdfRechthoek,
    /// De omhullende van elk object in gebruikersruimte.
    pub objecten: Vec<crate::print_plaatsing::PdfRechthoek>,
    /// Per object de resolutie op de pagina (dpi) als het een afbeelding is.
    pub afbeelding_dpi: Vec<Option<f64>>,
    /// De pagina heeft een /Rotate: de omhullenden gelden dan niet in weergaveruimte.
    pub gedraaid: bool,
}

/// Lees de objecten van een pagina (zonder te renderen).
pub fn page_content(doc: &PdfDocument<'static>, page_index: u32) -> Result<PaginaInhoud, String> {
    use crate::print_plaatsing::PdfRechthoek;
    let _guard = inproc_guard();
    let pages = doc.pages();
    let page = pages
        .get(page_index as i32)
        .map_err(|e| format!("Page {} not found: {}", page_index, e))?;
    let gedraaid = !matches!(page.rotation(), Ok(PdfPageRenderRotation::None));
    let rechthoek = |r: PdfRect| PdfRechthoek {
        links: r.left().value as f64,
        onder: r.bottom().value as f64,
        rechts: r.right().value as f64,
        boven: r.top().value as f64,
    };
    let kader = match page.boundaries().bounding() {
        Ok(b) => rechthoek(b.bounds),
        Err(_) => PdfRechthoek { links: 0.0, onder: 0.0, rechts: page.width().value as f64, boven: page.height().value as f64 },
    };
    let mut objecten = Vec::new();
    let mut afbeelding_dpi = Vec::new();
    for object in page.objects().iter() {
        let Ok(omhulling) = object.bounds() else { continue };
        objecten.push(rechthoek(omhulling.to_rect()));
        afbeelding_dpi.push(object.as_image_object().and_then(|beeld| {
            let (x, y) = (beeld.horizontal_dpi().ok()?, beeld.vertical_dpi().ok()?);
            Some(x.max(y) as f64)
        }));
    }
    Ok(PaginaInhoud { kader, objecten, afbeelding_dpi, gedraaid })
}

/// Render een deel van een (niet gedraaide) pagina voor de printer: precies
/// `scale` pixels per punt, deel vanaf de linkerbovenhoek van de pagina in
/// punten. Geeft (breedte, hoogte, rgba); het beeld dekt
/// `breedte / scale` x `hoogte / scale` punten vanaf (x, y).
///
/// Dezelfde matrix als `render_page_region_to_rgba`, maar zonder LCD-tekst
/// (dat is voor schermen). Dat de plek op de pixel klopt, ook op een pagina
/// met gebroken puntmaten, bewaakt `print_windows::tests`.
pub fn render_page_part_for_print(
    doc: &PdfDocument<'static>,
    page_index: u32,
    scale: f32,
    x_pt: f32,
    y_pt: f32,
    w_pt: f32,
    h_pt: f32,
) -> Result<(u32, u32, Vec<u8>), String> {
    if !(scale > 0.0 && w_pt > 0.0 && h_pt > 0.0) {
        return Err(format!("render_page_part_for_print: invalid part {w_pt}x{h_pt} pt at scale {scale}"));
    }
    let _guard = inproc_guard();
    let pages = doc.pages();
    let page = pages
        .get(page_index as i32)
        .map_err(|e| format!("Page {} not found: {}", page_index, e))?;
    let bitmap_w = (w_pt * scale).ceil().max(1.0) as i32;
    let bitmap_h = (h_pt * scale).ceil().max(1.0) as i32;
    let config = PdfRenderConfig::new()
        .set_fixed_size(bitmap_w, bitmap_h)
        .transform(scale, 0.0, 0.0, scale, -x_pt * scale, -y_pt * scale)
        .map_err(|e| format!("render_page_part_for_print: invalid transform: {e}"))?
        .render_annotations(false)
        .use_lcd_text_rendering(false)
        .set_format(PdfBitmapFormat::BGRA);
    let bitmap = page
        .render_with_config(&config)
        .map_err(|e| format!("PDFium print render failed: {e}"))?;
    Ok((bitmap.width() as u32, bitmap.height() as u32, bitmap.as_rgba_bytes()))
}

#[cfg(test)]
mod lifetime_tests {
    use super::*;

    #[test]
    #[ignore = "requires OPDS_TEST_PDFIUM_DIR and OPDS_TEST_PDF"]
    fn document_drop_waits_for_inproc_guard() {
        let library = std::env::var("OPDS_TEST_PDFIUM_DIR").expect("PDFium directory");
        init_pdfium(Path::new(&library)).unwrap();
        let bytes = std::fs::read(std::env::var("OPDS_TEST_PDF").expect("test PDF")).unwrap();
        let handle = PdfiumDocumentHandle::load_from_bytes(Arc::new(bytes)).unwrap();
        let guard = inproc_guard();
        let (started_tx, started_rx) = std::sync::mpsc::channel();
        let (done_tx, done_rx) = std::sync::mpsc::channel();
        let thread = std::thread::spawn(move || {
            started_tx.send(()).unwrap();
            drop(handle);
            done_tx.send(()).unwrap();
        });
        started_rx.recv().unwrap();
        let blocked = done_rx.recv_timeout(std::time::Duration::from_millis(50)).is_err();
        drop(guard);
        if blocked { done_rx.recv_timeout(std::time::Duration::from_secs(5)).unwrap(); }
        thread.join().unwrap();
        assert!(blocked, "FPDF_CloseDocument must wait for the process-wide lock");
    }
}

#[cfg(test)]
mod budget_tests {
    use super::*;

    #[test]
    fn screen_fallback_takes_what_the_worker_cannot() {
        // Knipsel-tegel van 4096 x 4096: 32 bytes boven de workergrens.
        assert!(render_budget::dimensions(4096.0, 4096.0, 1.0, render_budget::SCREEN_RGBA_BYTES).is_err());
        assert_eq!(render_budget::dimensions(4096.0, 4096.0, 1.0, INPROC_SCREEN_RGBA_BYTES), Ok((4096, 4096)));
        // Bucket-afronding van de paginabitmap-cache: tot 8192 px per as.
        assert_eq!(render_budget::dimensions(3370.0, 2384.0, 2.0, INPROC_SCREEN_RGBA_BYTES), Ok((6740, 4768)));
        assert_eq!(render_budget::dimensions(4096.0, 4096.0, 2.0, INPROC_SCREEN_RGBA_BYTES), Ok((8192, 8192)));
        assert!(render_budget::dimensions(1.0e6, 1.0e6, 1.0, INPROC_SCREEN_RGBA_BYTES).is_err());
    }

    #[test]
    fn print_and_ocr_have_no_byte_budget_only_geometry() {
        // A0 liggend op 300 dpi (printen/OCR): ruim 500 MiB, moet blijven werken.
        assert!(render_budget::dimensions(3370.0, 2384.0, 300.0 / 72.0, NO_RGBA_BUDGET).is_ok());
        assert!(render_budget::dimensions(f32::NAN, 2384.0, 1.0, NO_RGBA_BUDGET).is_err());
        assert!(render_budget::dimensions(f32::MAX, 2.0, 2.0, NO_RGBA_BUDGET).is_err());
    }
}

#[cfg(test)]
#[path = "../../../pdfium-worker/src/test_form.rs"]
mod form_test_fixture;

#[cfg(test)]
mod form_display_tests {
    use super::*;
    use super::form_test_fixture as fixture;

    fn init() {
        let platform = if cfg!(windows) {
            if cfg!(target_arch = "aarch64") { "win-arm64" } else { "win-x64" }
        } else if cfg!(target_os = "macos") { "macos-universal" } else { "linux-x64" };
        let dir = std::env::var_os("OPDS_TEST_PDFIUM_DIR").map(std::path::PathBuf::from)
            .unwrap_or_else(|| Path::new(env!("CARGO_MANIFEST_DIR")).join("binaries").join(platform));
        init_pdfium(&dir).unwrap();
    }

    fn rgb_at(px: &[u8], w: u32, (x, y): (usize, usize)) -> (u8, u8, u8) {
        let o = (y * w as usize + x) * 4;
        (px[o], px[o + 1], px[o + 2])
    }

    #[test]
    fn screen_omits_widgets_but_output_keeps_them() {
        init();
        let form = PdfiumDocumentHandle::load_from_bytes(Arc::new(fixture::form_page(true, 0))).unwrap();
        let plain = PdfiumDocumentHandle::load_from_bytes(Arc::new(fixture::form_page(false, 0))).unwrap();
        for rotation in [0, 90, 180, 270] {
            for scale in [1.0, 2.0] {
                let screen = render_page_to_rgba_opts(form.document(), 0, scale, rotation, false, INPROC_SCREEN_RGBA_BYTES).unwrap();
                let content = render_page_to_rgba_opts(plain.document(), 0, scale, rotation, false, INPROC_SCREEN_RGBA_BYTES).unwrap();
                assert_eq!((screen.0, screen.1), (content.0, content.1));
                assert!(screen.2 == content.2, "screen bitmap must not retain old widget appearance");
                let output = render_page_to_rgba(form.document(), 0, scale, rotation).unwrap();
                assert!(output.2 != content.2, "print/export must still contain the stored form appearance");
            }
        }
    }

    /// A page without widget faces renders through a matrix; turned a quarter
    /// it came out white. It must show what PDFium's own rotation shows on
    /// the output route.
    #[test]
    fn screen_turns_a_page_without_form_pass() {
        init();
        let dark = |px: &[u8], i: usize| px[i * 4] < 100 && px[i * 4 + 1] < 100 && px[i * 4 + 2] < 100;
        for rotate in [0, 90] {
            let plain = PdfiumDocumentHandle::load_from_bytes(Arc::new(fixture::form_page(false, rotate))).unwrap();
            for rotation in [0, 90, 180, 270] {
                for scale in [1.0, 2.0] {
                    let screen = render_page_to_rgba_opts(plain.document(), 0, scale, rotation, false, INPROC_SCREEN_RGBA_BYTES).unwrap();
                    let output = render_page_to_rgba(plain.document(), 0, scale, rotation).unwrap();
                    assert_eq!((screen.0, screen.1), (output.0, output.1), "/Rotate {rotate}, rotation {rotation}, scale {scale}");
                    let n = (screen.0 * screen.1) as usize;
                    let wanted = (0..n).filter(|&i| dark(&output.2, i)).count();
                    let inked = (0..n).filter(|&i| dark(&screen.2, i)).count();
                    let differing = (0..n).filter(|&i| dark(&screen.2, i) != dark(&output.2, i)).count();
                    assert!(wanted > 200, "the reference shows the drawing ({wanted} dark px)");
                    assert!(inked * 2 > wanted, "white page: /Rotate {rotate}, rotation {rotation}, scale {scale} ({inked} of {wanted} dark px)");
                    assert!(differing * 4 < wanted, "drawing in another place: /Rotate {rotate}, rotation {rotation}, scale {scale} ({differing} of {wanted} px differ)");
                }
            }
        }
    }

    /// Page thumbnails have no form layer on top: they get every widget, and
    /// their cached bitmap never stands in for a screen one (#1101).
    #[test]
    fn thumbnails_with_forms_draw_every_widget() {
        use fixture::{centre_px, page_with, Widget::*};
        init();
        let all = PdfiumDocumentHandle::load_from_bytes(Arc::new(page_with(&[Text, Signature], 0))).unwrap();
        let thumb = render_page_to_rgba_with_forms(all.document(), 0, 1.0, 0, false, INPROC_SCREEN_RGBA_BYTES).unwrap();
        assert_eq!(rgb_at(&thumb.2, thumb.0, centre_px(Text, 0, 1.0)), (0, 0, 0));
        assert_eq!(rgb_at(&thumb.2, thumb.0, centre_px(Signature, 0, 1.0)), (0, 0, 255));
        assert_ne!(pixmap_key("a.pdf", 0, 1.0, 0, false, true), pixmap_key("a.pdf", 0, 1.0, 0, false, false));
    }

    /// Signatures and push buttons have no HTML form element: the screen
    /// bitmap keeps their stored appearance, also in high-zoom tiles (#1101).
    #[test]
    fn screen_keeps_signature_and_button_faces() {
        use fixture::{centre_px, page_with, Widget::*};
        init();
        for rotate in [0, 90] {
            let all = PdfiumDocumentHandle::load_from_bytes(Arc::new(page_with(&[Text, Signature, PushButton], rotate))).unwrap();
            let faces = PdfiumDocumentHandle::load_from_bytes(Arc::new(page_with(&[Signature, PushButton], rotate))).unwrap();
            for rotation in [0, 90, 180, 270] {
                for scale in [1.0, 2.0] {
                    let screen = render_page_to_rgba_opts(all.document(), 0, scale, rotation, false, INPROC_SCREEN_RGBA_BYTES).unwrap();
                    let expected = render_page_to_rgba(faces.document(), 0, scale, rotation).unwrap();
                    assert!(screen == expected, "screen = page + signature + button: /Rotate {rotate}, rotation {rotation}, scale {scale}");
                }
            }
            let screen = render_page_to_rgba_opts(all.document(), 0, 1.0, 0, false, INPROC_SCREEN_RGBA_BYTES).unwrap();
            assert_eq!(rgb_at(&screen.2, screen.0, centre_px(Signature, rotate, 1.0)), (0, 0, 255));
            assert_eq!(rgb_at(&screen.2, screen.0, centre_px(Text, rotate, 1.0)), (255, 255, 255));
            // The text field is hidden only during the screen render.
            let output = render_page_to_rgba(all.document(), 0, 1.0, 0).unwrap();
            assert_eq!(rgb_at(&output.2, output.0, centre_px(Text, rotate, 1.0)), (0, 0, 0));

            let scale = 3.0;
            let tile = render_page_region_to_rgba(all.document(), 0, scale, 0, 40.0, 50.0, 330.0, 290.0, false).unwrap();
            let local = |(x, y): (usize, usize)| (x - (40.0 * scale) as usize, y - (50.0 * scale) as usize);
            assert_eq!(rgb_at(&tile.2, tile.0, local(centre_px(Signature, rotate, scale))), (0, 0, 255), "signature in tile: /Rotate {rotate}");
            assert_eq!(rgb_at(&tile.2, tile.0, local(centre_px(PushButton, rotate, scale))), (255, 0, 0), "button in tile: /Rotate {rotate}");
            assert_eq!(rgb_at(&tile.2, tile.0, local(centre_px(Text, rotate, scale))), (255, 255, 255), "no stale text in tile: /Rotate {rotate}");
        }
    }
}
