# Features

The full list of what Open PDF Studio does. The [README](../README.md) gives the
overview; this page has the detail. Features marked *desktop* need the desktop
app and are not available in the [browser version](https://open-pdf-studio.open-aec.com/)
(the list of those is in `open-pdf-studio/js/core/webfuncties.js`).

## Annotations and markup

- **Text markup:** highlight, underline, strikethrough.
- **Shapes:** rectangle, ellipse, polygon, cloud, cloud polyline, line, arrow, polyline.
- **Curves:** polylines and polygons can have Bézier segments. Convert a straight
  segment to a curve, bend it directly, or edit its nodes and control handles. The
  spline tool draws a curved polyline that stays editable. Curves survive saving
  and reopening.
- **Revision clouds with a note:** after drawing a rectangular or freeform cloud,
  click to place a text box on a leader; it stays attached when the cloud moves.
  Text boxes and callouts can have a cloud border with an adjustable arc size.
- **Callouts** with several arrows: Shift-click a bend to branch an arrow, or add
  an independent one with the plus control. **Fit Box to Text** sizes a text box
  to its text.
- **Hatch fill patterns** for shape fills: cross-hatch, diagonal, dots and more.
- **Freehand drawing:** pen tool with configurable colour, width and opacity.
- **Text annotations:** text box, callout with leader line, sticky notes with popup editing.
- **Stamps:** built-in stamps (Approved, Rejected, Draft, Confidential, Final and more)
  and dynamic stamps that fill in the date and the user.
- **Hyperlinks:** create and edit links to a page, a place on a page or a web
  address; page targets follow reordered, inserted and deleted pages.
- **Images:** insert from a file, paste from the clipboard or drag and drop, with
  non-destructive cropping.
- **Signatures:** draw multi-stroke signatures, or import a PNG or JPEG, and keep
  them for reuse.
- **Review status with history:** every status change (accepted, rejected,
  completed, ...) is kept with who set it and when, shown in the properties
  panel and saved as standard PDF status replies, one per step.
- **Own status sets:** next to the standard review statuses a team can define
  named status sets (name, colour and open/closed per status), pick the active
  set and share a set as a file. The markups list has a status column, filters,
  groups and sorts on status and has a "show only open items" button; an
  optional coloured badge marks the status on the page. Own statuses are saved
  as status replies under a state model named after the set.
- **Redaction:** mark areas and apply them to remove the text, images, vector
  graphics, annotations and form fields under them from the file. Saving then
  rewrites the whole file without earlier versions.

## Measurement

- Distance, area, perimeter and angle measurement. A perimeter with a height also
  gives the surface.
- Scale calibration with mm, cm, m, inches, feet and points, by typing a scale or
  by drawing a line along a dimension you know (Shift keeps it straight).
- **Imperial units:** lengths in feet, inches and fractions in every length
  input, scales shown as 1/8" = 1'-0", US ARCH A-E1 and ANSI A-E sheets, and
  acres and hectares for areas. Metric is the default.
- A scale per page, set from the thumbnails or detected from the scale text on
  the sheet, optionally within a chosen region.
- A drawing that carries its own measuring scale (a PDF viewport with a measure
  dictionary, as CAD plots and the DWG/DXF import write it) is measured to scale
  right away, without calibrating.
- Per-line scale override, with fallback to the document scale.
- Quick scale: right-click a dimension line and type a value (for example `12.3m`)
  to recalibrate.
- Draggable dimension text and end points with live recalculation.
- Object snapping to end points, midpoints, centres and edges, and angle snapping.

## Floor plans and construction drawings

- **Walls** with a thickness and location line; corners and T-junctions
  join, and dimensions resolve at the measured points. Thickness, material and
  colours are set before drawing or per wall.
- **Rooms:** click inside walls to get the room with its area. When the walls are
  not closed, a mark shows the gap.
- **Doors and windows hosted in their wall:** they move with the wall, and the
  wall opening follows when you slide them along it. On sheets in feet and
  inches you get US plan symbols with typed opening widths, a US wall thickness
  list, and room areas in square feet.
- **Structural drawing:** concrete beams with profiles, labels and mitred
  junctions, parametric panel grids, round profiles, pile-plan symbols and
  structural schematization symbols, with IFC categories.
- **Drawing rules** per drawing type and scale (line weights, text heights).
- **Drawing frames and title blocks** from your house style when you start a
  new document.

## CAD drawings (DWG and DXF) — *desktop*

- **Import** a DWG or DXF through File > Import, Open, or drag and drop.
- Choose layers, model space or a layout with viewports, area, scale, paper,
  orientation, margins and placement.
- Appearance: colours as in the file, all black, greyscale, black and white or a
  single colour; lineweights from the file, a colour table or a fixed width;
  linetypes, hatch patterns, dimensions, attributes and points.
- External references and images are loaded from the drawing's folder or from
  search paths you pick.
- A live preview renders with the real converter.
- The result is a **vector PDF**: CAD layers become PDF layers and every viewport
  carries its own measuring scale, so measuring is correct right away.
- Target: a new document, a new page, or an **underlay** on the current page, as
  vector or image, to scale, below the existing content.
- **Export** a page back to DXF or DWG with the PDF layers as CAD layers, at real
  size according to the measuring scale, with your markups on their own layers,
  and optionally in the drawing's original model coordinates.

## AI connection (MCP) — *desktop*

- The app has a built-in MCP server. It is on for a new installation and can be
  switched off under Settings > General. It listens on `127.0.0.1` only.
- 96 public tools (`mcp-stdio/tools.json`): open and save documents, navigate,
  create and edit annotations, set the measuring scale, take off quantities and
  place schedules, import and export CAD, print to a PDF file, and more.
- `open-pdf-studio.mcpb`, attached to every release, installs the connection in
  MCP clients that support `.mcpb` bundles. `mcp-stdio/` is a small stdio bridge
  for other clients; see [mcp-stdio/README.md](../mcp-stdio/README.md).
- A small indicator in the status bar shows the connection: grey when the server
  is off, an open dot when it is on and idle, green while an assistant was active
  in the last 30 seconds, with a short highlight on every tool call. Its tooltip
  names the port and the last tool.
- A Python library drives the same tools: [docs/python-library.md](python-library.md).

## Text recognition (OCR) — *desktop*

- Make scanned pages searchable and selectable with an invisible text layer.
- Current page or the whole document, with automatic language detection or a
  chosen language, optionally combined with English.
- The OCR text is searchable straight after recognition and follows rotated
  scans. Pages whose text layer has no readable letters are recognised too.
- Extensions can add other OCR engines; the window has an Engine choice.
- The Android build ships without OCR.

### OCR languages

The app ships English and Traditional Chinese. Every other language that the
Tesseract OCR engine supports can be added:

- **From the app.** In the Recognize Text, Batch OCR or Scan window, click
  **Add language…**, pick the language and click **Download**. The app then
  downloads that one language file from the Tesseract project (the
  `tessdata_fast` repository on GitHub). It downloads only when you click;
  nothing is downloaded at start-up.
- **By hand.** Put a `.traineddata` file from Tesseract's
  [tessdata_fast](https://github.com/tesseract-ocr/tessdata_fast) or
  [tessdata_best](https://github.com/tesseract-ocr/tessdata_best) repository
  in the language folder (for example `nld.traineddata` for Dutch). `best`
  files are larger and slower but sometimes more accurate. Reopen the window
  to see the new language.

**Open language folder** in the same window shows the folder. It is:

| Install | Language folder |
|---------|-----------------|
| Windows | `%LOCALAPPDATA%\OpenPDFStudio\tessdata` |
| macOS | `~/Library/Application Support/OpenPDFStudio/tessdata` |
| Linux | `~/.local/share/OpenPDFStudio/tessdata` (or `$XDG_DATA_HOME/OpenPDFStudio/tessdata`); the snap and Flatpak keep it inside their own data folder |
| Portable (Windows zip) | `data\OpenPDFStudio\tessdata` next to `open-pdf-studio.exe` |

The bundled languages are copied into this folder the first time OCR runs.
If the folder cannot be written, OCR uses the bundled languages only and no
language can be added. To combine languages, choose one and tick **Also
recognize English** (for example Dutch + English).

## Digital signatures — *desktop*

- A bar above the page shows, per signature, whether it is valid, whether the
  certificate is trusted, and whether the document changed after signing.
- A detail dialog shows the certificate chain and the timestamp; "show the signed
  version" opens the document as it was when signed.
- Reads PKCS#12 and validates against the system certificate store.

## Review and approval

- **Approval routing:** prepare a request for review, approval or signature,
  give each recipient a role, preview and submit it, and follow the status per
  recipient. The status is stored with the document, and a mail draft with the
  recipients and message can be opened.
- **Shared reviews:** several people mark up the same document from a shared
  folder; markups appear live, files are written safely while others read them,
  and failed publishing is reported and retried.
- **XFDF by author:** exchange comments per author with other markup tools.

## PDF compare

- Compare two PDF revisions in a compare tab, without leaving your workspace.
- Side by side, overlay and split-line modes with synchronised scrolling, panning
  and zoom.
- Automatic change detection classifies differences as added, removed or modified.
- A change list with counts; click a change to jump to it. A compare report can
  be exported.
- Manual alignment offset (dx, dy, rotation, scale) for drawings that shifted
  between revisions, and automatic alignment.
- Page-pair navigation for multi-page documents.
- Compare the text flow of two PDFs, and select several changes at once.
- Recolour a drawing with a compare overlay.

## Symbol palettes

- Symbol libraries to place on the page, for repetitive markup.
- Built-in libraries, including Dutch (NL) construction, electrical, sanitary and
  kitchen sets, the NEN 1414 safety sets and a GD&T and machining set; more
  collections can be downloaded online.
- A symbol scale for placing, searchable and collapsible categories, groups to
  switch on or off.
- Custom symbol groups saved with your preferences.
- Dockable to any edge of the window or floating, and resizable.
- **Symbol search:** find every occurrence of a symbol on a drawing, exclude
  regions such as legends and title blocks, and inspect the score of a match.
- **Tool Sets:** keep your own sets of markups as tools, and build one from the
  markups in an XFDF file. Export all tool sets to one file and import several
  files at once.

## Quantities and counting

- Count tool with named tally categories for counting objects on a drawing.
- **New count** in one click, with its own colour and numbering; choose the
  active count group, move markers between groups and see totals per group.
- Save and load the quantities configuration as a file.
- A live quantities schedule that adds up counts, lengths and areas, with
  grouping, sorting, filtering, subtotals and grand totals.
- Configurable columns, formatting and table appearance.
- Place the schedule back on the page as a table, or export it as CSV or PDF.
- Round trip of tags: a saved schedule exports with an ID column; edit the
  label, IFC category, location or count category in a spreadsheet and import
  the CSV to update the markups (one undo step).
- **Item list and estimate:** give measurements, count groups and tools an item with a
  code, unit, price and own columns or formulas; one item can consist of components. The
  *Estimate* schedule adds up quantity and amount. Exchange the list as CSV, or save a
  copy without prices. The format is open:
  [docs/postenlijst-bestandsformaat.md](postenlijst-bestandsformaat.md).
- **Spreadsheet link:** connect totals of a schedule to cells in an XLSX file and refresh
  them later; formulas and formatting in the workbook stay.

## Screenshot and cropping

- Capture a full page or a selected region as an image; copy it or save it.
- Auto-detect and trim white space around page content.

## Text editing

- Bold, italic, size and font for the selected words, and Arabic and Hebrew lines
  in reading order (desktop).
- Edit existing PDF text inline.
- Add new text with font, size and colour.

## Page management

- Insert blank pages (standard or custom sizes) or pages from another file.
- Delete, extract, split and replace pages.
- **Edit Pages**: a page organiser with thumbnails to reorder, rotate, delete and
  insert pages; nothing changes until you apply.
- **Straighten** a skewed scan by drawing a line along something that should be level.
- **Shift page content** by dragging the preview or typing an offset in
  millimetres, for one page, all pages, or the odd or even pages from a chosen page.
- Merge several PDFs into one, choosing the pages of each file; password-protected
  sources can be unlocked.
- **Resize Pages** with margins (a second set for even pages), optionally scaling
  the content to fit.
- Copy pages between documents from the thumbnails, and drop a PDF on the
  thumbnails to insert it.
- Page rotation (90, 180, 270 degrees).

## Drawing sets and large packages

- **Drawing sets** (File menu): a register of separate PDF sheets with number, title,
  discipline and revision history. Add an incoming package, review every match and
  replacement before it counts, and carry markups over from an old revision to the new
  one. The source files are never merged or rewritten.
- **Page names from the title block:** in the thumbnails panel, *Page labels* reads text
  from the same place on every page, for example the sheet number and the title, and
  joins them to a name. Bookmarks can be made from those labels.
- **Batch links:** search many pages for sheet numbers or other terms and turn every hit
  into a link to the page it stands for.
- **Cross-sheet links** (File menu): the same across several PDF files, exported as a
  ZIP with relative links.
- **Document workflows** (File menu): save a series of steps, run it over many PDFs, or
  watch a folder and process what arrives. The steps are rotate, crop and document
  properties. Results are new files; the originals stay as they are.
- **PDF collections (portfolios):** view and edit the files, folders and their data.
- **Search in several documents** at once, open or in a folder.

## Checks before sending

- **Hidden information:** see which comments, metadata, attachments, actions and layers
  a file carries, and save a copy without the parts you choose.
- **Print preflight:** fonts, image resolution, colours, transparency and page boxes
  against a print profile.
- **Accessibility:** a check with a report, editing of the tags, and *Read Aloud*.

## Books (EPUB)

- Open an `.epub` in a tab of its own, with contents, search, themes and a full-screen
  reading mode. Highlight, underline and add notes; they are saved inside the book.
- Print a book, save a book as PDF, and save a PDF as EPUB.

## Watermarks, headers and footers

- Text and image watermarks with opacity, rotation and position.
- Headers and footers with variables (`{page}`, `{pages}`, `{date}`, `{time}`, `{filename}`).
- Apply to all pages or to page ranges.

## Forms

- Fill interactive PDF forms (AcroForm and XFA).
- Recognise form fields on a page without them: review the proposals and save a copy with
  text fields, check boxes and radio buttons.
- JavaScript validation.

## Printing — *desktop*

- A print dialog with live preview that shows the sheet, its orientation and the
  resulting scale.
- **Save as PDF** at the top of the printer list writes the print as vector with
  the sheet in the chosen orientation.
- Paper and orientation follow the document; large and extended sheets (A1, A0,
  A3 extended up to A0 extended) are supported.
- Print to scale (1:1 on the sheet), fit, shrink or a custom percentage, within
  the printable area.
- A page perpendicular to the sheet is turned a quarter so that it fills the sheet.
- Facing pages: two consecutive pages side by side on one sheet at 100 %, without a
  gap (two A4 pages on one A3), with the first page as a cover if you like.
- Page range, odd or even pages, the current view, reverse order, copies,
  collation and duplex binding.
- Print a selected region as vectors, at actual size across several sheets.
- Print the document only, the markups only, or both; print as image.
- Virtual printer installation on Windows.

## Export

- Pages as PNG or JPEG (72, 150, 300 or 600 DPI).
- Raster PDF, and a flattened copy for sharing.
- Annotations as XFDF (import and export) and as BCF 2.1 issues (import and export).
- PDF/A validation and saving as PDF/A ([docs/pdfa.md](pdfa.md)), PDF/X export.
- Text and tables to DOCX, ODT and XLSX.
- IFCX export, beta, with the shared OpenAEC schema; prices of the item list stay
  out unless you include them ([docs/ifcx-export.md](ifcx-export.md)).

## Find and search

- Text search with match case and whole word options.
- Search the **page text, the annotations, or both** (text boxes, callouts, sticky
  notes, stamp text and measurement labels).
- A result list under the search bar shows the hits per page and jumps to them.
- All matches highlighted with a count; F3 goes to the next one.

## Format and styles

- A style gallery for quick annotation styling.
- Fill colour, stroke colour, line width, opacity and border style.
- Blend modes for annotations.
- Default styles per annotation type.

## Selecting and arranging

- Select several annotations with a selection rectangle or Ctrl+click and edit
  their shared properties.
- Align (left, centre, right, top, middle, bottom), distribute horizontally and
  vertically, and match width, height or both.
- Flip, rotate, and change the drawing order (bring to front or back, forward or
  backward).
- Snap to end points, midpoints, centres, edges and vertices of the line being
  drawn, with a configurable snap radius and angle increments, and an optional grid.

## Viewing and navigation

- Native rendering through a multi-process PDFium worker pool, off the UI thread
  and isolated from crashes, with progressive tiles for very large CAD drawings
  (desktop; the browser and Android versions render with PDF.js).
- View modes: single page, continuous, facing and book, and a split view with
  two panes.
- Zoom: fit page, fit width, actual size, a custom percentage, and mouse-wheel
  zoom around the cursor. The wheel scrolls or zooms as you choose, and Ctrl
  always does the other; a touchpad pinch zooms. The Hand tool zooms with a
  click or a dragged rectangle, and Space pans with any tool.
- **View history:** previous and next view with Alt+Left, Alt+Right and the
  buttons in the title bar; documents reopen at the view they were closed in.
- Full screen as a presentation view (Ctrl+L or Alt+Enter).
- PDF/A detection with read-only protection.
- A left panel with thumbnails, bookmarks, annotations, attachments, signatures,
  layers, form fields, destinations, links and tags.

## Bookmarks

- Create, edit and delete bookmarks in a tree with expand and collapse.
- Custom colours and bold or italic text.

## Documents and workspace

- Several PDFs in tabs; open the same document in more tabs.
- **Tabs as windows** (desktop): drag a tab out into its own window or onto the
  tab bar of another window, and copy markups between windows.
- Split view with two documents side by side.
- Named **workspaces** that save the panel layout; the window size and position
  are restored.
- Open files from SharePoint, OneDrive and network paths.
- **File Explorer** verbs on Windows: combine selected PDFs or convert images to
  PDF from the right-click menu.
- Named sessions to save and restore a workspace.
- Open a PDF from a URL.
- Bookmarked folders for quick access, and recent files with pinning.
- A prompt for unsaved changes, document properties, and file locking against
  outside writes.

## Ribbon

- Tabs: Home, View, Drawing, Annotation, Edit & Combine PDFs and Settings, plus
  the File menu.
- Contextual tabs Format and Arrange appear when annotations are selected.
- Keyboard shortcuts can be changed: [docs/keyboard-shortcuts.md](keyboard-shortcuts.md).
- **User profile:** export preferences, all tool sets, the workspace layout,
  shortcuts and the symbol palette to one `.opdsprofile` file and import it on
  another computer, per part, merging or replacing. The app keeps the previous
  profile so an import can be undone. The file format is open:
  [docs/profiel-bestandsformaat.md](profiel-bestandsformaat.md).

## Look and language

- Seven colour themes: Default, Light, Dark, Blue, Amber Navy, Warm Ember and
  High Contrast.
- 40 languages, including right-to-left languages (Arabic, Farsi, Hebrew, Urdu).
  The translations are in `open-pdf-studio/js/i18n/locales/`.

## Undo and redo

- Up to 100 steps per document, covering annotations, page operations,
  watermarks and text edits.

## Extensions — *desktop*

- An Extensions window with Installed, Browse and Add custom tabs; extensions
  come from an online catalogue over HTTPS, are checked with SHA-256, and
  available updates are shown.
- Extensions can add OCR engines, palettes that dock on any edge, and read or
  add PDF links and selected annotations.

## Updates — *desktop*

- A built-in update check with download progress, skip-this-version and remind-later.
- Installs and restarts automatically.
- Off in managed mode (`OPENAEC_BEHEERD=1`), where the platform supplies updates;
  see [docs/managed-deployments.md](managed-deployments.md).
