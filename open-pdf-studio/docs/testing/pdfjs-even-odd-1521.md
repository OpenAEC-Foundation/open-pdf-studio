# Weggeknipte even-odd-vulling (#1521)

PDF.js 6.4.299 laat `pendingEOFill` staan wanneer `CanvasGraphics.fill()`
niets tekent wegens clipping of verborgen optionele inhoud. Een volgend
nonzero-pad kan daardoor een onbedoeld gat krijgen. Dit raakt de PDF.js-route
van gedeeltelijke rasteruitvoer; de opgeslagen vectorgeometrie verandert niet.

De display-patch neemt de vlag over en wist hem vóór de zichtbaarheidscontrole.
Het bestaande snelle tegelpatroonpad, dat de vlag zelf verbruikt, blijft intact.
De aanpassing volgt het nog niet gemergede
[PDF.js-voorstel #22780](https://github.com/mozilla/pdf.js/pull/22780)
(commit `9545562170e91585aa24446c78b685d3e40085e8`). De match op de gepinde
bron is exact, idempotent en weigert gedeeltelijke of dubbele patches en drift.
De centrale Vite-plugin past de fix zowel in dev-voorbundeling als in de
productiebouw toe; bestaande worker-, knockout- en soft-mask-patches blijven staan.

## Regressiebewijs

`node scripts/test-pdfjs-even-odd-browser.mjs` bouwt beide echte
productieconfiguraties met een extra testentry die normale builds niet laden.
De legacy- en moderne PDF.js-build gebruiken de volledige worker/displayketen.
Een controlekopie met de eerdere displayketen reproduceert het witte midden
bij een crop van 20 pt links, op schaal 1 en 3. Het volledige origineel is zwart;
na de correctie is ook het uitgesneden midden zwart.

Tien zelf gegenereerde PDF-varianten dekken opeenvolgende weggeknipte paden,
verborgen optionele inhoud, `B*`/`B` en `b*`/`b`, bedoelde even-odd-gaten,
tegelpatronen en het snelle patroonpad. Alle 80 renders en 20 PNG-exports via
het echte `renderPageOffscreen` en `canvasToBytes` komen overeen met onafhankelijke
MuPDF-referenties. De vergelijking controleert het binnengebied over het hele
beeld; alleen randen met verschillende anti-aliasing blijven buiten vergelijking.
Er zijn geen browser-pageerrors. Er zijn geen externe fixtures of gebruikers-PDF's
in de commit opgenomen.

Vier unit-tests kwalificeren beide displaybuilds: bron/drift/idempotentie,
de Vite-transform en het echte fill-method met geobserveerde canvasaanroepen.
De browserregressie is opgenomen in `.github/workflows/soft-mask-regression.yml`.
De volledige geregistreerde suite geeft 10.575 geslaagd, 43 overgeslagen en
nul fouten; de 25 projectcontroles, TypeScript en versiecontrole slagen ook.
Beide productieconfiguraties zijn gebouwd tijdens de browsertest.

De afzonderlijke axial-transform-patch uit PR #1408 op head
`15cc51772edaf94c21c9540dd3b1f443d4fdae21` is aanvullend als broncompositie
gecontroleerd: beide toepassingsvolgordes geven identieke bytes en de keten
blijft idempotent voor beide builds. Die andere PR is niet in deze fix opgenomen;
dit is geen volledige kwalificatie van alle functionaliteit van PR #1408.

De bestaande soft-mask/knockout-browserregressie slaagt eveneens: 384 renders,
56 PNG-exports en 48 ongewijzigde grijze knockout-gevallen, met MuPDF- en
Poppler-controles. Deze ronde heeft geen nieuwe native PDFium-spotcheck uitgevoerd.

## Grenzen

De browserproef test de echte gedeeltelijke PNG-uitvoerfunctie, niet alle
interacties in het exportdialoogvenster. MuPDF is de onafhankelijke renderer;
de geïnstalleerde Tauri/PDFium-route is in deze ronde niet uitgevoerd en wordt
niet door deze display-patch gewijzigd. Geïnstalleerde-appkwalificatie,
upstreamreview en de vereiste installerworkflow blijven afzonderlijke gates.
Er wordt geen release gepubliceerd.
