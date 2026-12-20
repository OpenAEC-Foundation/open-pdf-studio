# Geïsoleerde patrooncel bij uitsnede-export (#1575)

## Probleem en wijziging

Basis: Tauri main `9a386bd5990603495cff19348881552c11bfc46f`, PDF.js 6.4.299.
De tijdelijke canvas van een geïsoleerde patrooncel wordt begrensd, maar de
oude code rekt het overgebleven fragment over de volledige BBox. Daardoor
verschuiven kleuren bij een uitsnede. De oorspronkelijke 819-byte fixture
(SHA-256 `315dda201dc49b720c63e2b7d761449c3ecf60483239f4e5208a520c49ce25b3`)
levert op PDF-punt (525,300) blauw bij schaal 6 en groen bij schaal 10,
terwijl de volledige pagina op hetzelfde punt zwart blijft. Beide vormen
van uitsnijden (viewport-offset en render-transform) reproduceren dit.

De display-patch schildert een te grote geïsoleerde cel op apparaatresolutie
binnen de bereikbare uitvoerpixels. De patroonmatrix en celtranslatie blijven
behouden. De oorspronkelijke clip en menginstellingen blijven op de bestemming.
De extra canvas is hoogstens zo groot als de bereikbare bestemmingsrechthoek,
nooit evenredig met een onbegrensde patroon-BBox, en wordt ook na een fout
vrijgegeven. De herhalingsroute en cellen onder de cap blijven hetzelfde.

Afgeleid van [PDF.js voorstel #22801](https://github.com/mozilla/pdf.js/pull/22801),
commit `9edbf24aeb05426a78e56ad96fe48e9a2fa5678c`, voor
[PDF.js #22029](https://github.com/mozilla/pdf.js/issues/22029).
Het voorstel was bij controle open, niet gemerged of uitgebracht.
Apache-2.0, Copyright Mozilla Foundation. De lokale aanpassing begrenst de
cliprechthoek expliciet tot het uitvoercanvas en ruimt de tijdelijke canvas
op via `finally`. Een exact-match patch weigert dependencydrift en gedeeltelijke
toepassing; de volledige productie-patchketen blijft idempotent.

## Reproduceerbare controles

Vanuit `open-pdf-studio`, Node 22:

```sh
node --test scripts/pdfjs-isolated-pattern.test.mjs scripts/pdfjs-even-odd-fill.test.mjs scripts/pdfjs-soft-mask-bounds.test.mjs scripts/pdfjs-knockout-bounds.test.mjs
node scripts/test-pdfjs-isolated-pattern-browser.mjs
node scripts/test-pdfjs-even-odd-browser.mjs
node scripts/draai-unit-tests.mjs
node node_modules/typescript/bin/tsc --noEmit
node node_modules/vite/bin/vite.js build
node --test scripts/bundel-grootte.test.mjs
```

De browserproef bouwt de echte app- en web-unit-assets (legacy en modern),
met de volledige worker- en display-patchketen. Gegenereerde fixtures dekken
schaal 1/5/6/10, beide uitsnede-ingangen, niet-nul oorsprong, translatie,
rotatie, shear, externe alfa/mengmodus, even-odd clipping, directe en
herhaalde patronen. Een twee-eenheden brede zwarte streep in de tweede
cel controleert resolutie en celtranslatie expliciet. Het app-pad gebruikt
`renderPageOffscreen` en `canvasToBytes` om echte gedeeltelijke PNG-uitvoer
met MuPDF te vergelijken. Binnenvlakken worden met een tolerantie van drie
kanaalwaarden vergeleken; antialiasranden zijn uitgezonderd. De dunne streep
wordt afzonderlijk exact gecontroleerd en valt niet onder die uitzondering.

De exacte originele attachment is aanvullend met de echte legacy Node-API
gecontroleerd; de in-repo equivalenten zijn gegenereerd en bevatten geen
gebruikersdocumenten. De oorspronkelijke kleuren en de gecorrigeerde zwarte
uitsnede zijn ook visueel gecontroleerd, met Poppler als tweede referentie.

Samenstelling met open PR #1408: de scripts van head
`15cc51772edaf94c21c9540dd3b1f443d4fdae21` zijn in een tijdelijke kopie
gecombineerd met de even-odd- en geïsoleerde-celpatches. Alle zes
`pdfjs-monitor-fixes.test.mjs`-tests slagen, voor legacy en modern, inclusief
echte rendering, tekstextractie en JS/Wasm-compilercontroles. De andere
werkboom en gedeelde node_modules zijn niet gewijzigd.

## Grenzen

Dit kwalificeert PDF.js in Chromium en Node. Een geïnstalleerde Tauri-WebView,
native PDFium/MuPDF-workers en de volledige exportdialoog zijn niet getest.
Er is geen snelheidswinst geclaimd en geen vector-PDF-opslag gewijzigd.

De bestaande herhalingsroute voor een schuin patroon en interne Multiply
boven een grijze achtergrond hebben al afwijkingen ten opzichte van MuPDF.
Daar wordt alleen gelijkheid met de ongewijzigde PDF.js-productieketen
gecontroleerd; geen algemene MuPDF-pariteit geclaimd. De shear-correctheid
van het aangepakte pad wordt apart getest met één bereikbare geïsoleerde cel.

## Resultaat van deze werkboom

- 17 gerichte displaytests, 25 projectcontroles en TypeScript geslaagd.
- Volledige unitreeks: 10.679 geslaagd, 42 overgeslagen, nul fouten (10.721 totaal).
- Nieuwe browserproef: 88 renders, 12 PNG-exports en 10 voor/na-reproducties,
  zonder browserfouten, verdeeld over legacy en modern.
- Bestaande #1521-browserproef: 80 renders, 20 PNG-exports en 4 reproducties,
  zonder browserfouten. De eerdere fill-rule-fix blijft behouden.
- Productiebuild: 38,93 seconden; alle drie bundelcontroles geslaagd.
- Samenstelling met #1408: zes monitortests geslaagd, plus oorspronkelijke
  crop- en dunne-streepproeven met alle worker/display-patches samen.
- Workflow-YAML, versieconsistentie (2026.51.61) en diffcontrole geslaagd.

Installers, geïnstalleerde Tauri-kwalificatie, hosted CI en upstreamreview
blijven afzonderlijke oplevervoorwaarden. Er wordt geen release gepubliceerd.
