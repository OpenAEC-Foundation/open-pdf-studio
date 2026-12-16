# PDF.js: kleurverlopen en tekstextractie (7 december 2026)

Deze wijziging verwerkt monitorissues #1319, #1347, #1354 en #1372 op
Tauri-main `9e2396c` (2026.49.4), met PDF.js 6.4.299. De dependency blijft
gepind; de bestaande Vite-patchketen levert de gewijzigde display en worker
voor desktop, hosted en de web-unit. `node_modules` wordt niet gewijzigd.

## Gedrag en herkomst

- **#1319:** Type 1 shading krijgt een bemonsteringsrooster op basis van de
  gecombineerde transformaties. Form XObjects, shading- en tilingpatronen en
  annotation appearances geven hun transformatie door. Een rooster blijft
  maximaal 512 × 512 stappen. De cache onderscheidt roostergroottes; maximaal
  acht verwijzingen per shading blijven in de lookup-cache. Dit begrenst geen
  volledig document: eerder verzonden meshes blijven bij de operatorlijst.
  Aanpassing van de gemergede upstreamwijzigingen
  [22618](https://github.com/mozilla/pdf.js/pull/22618),
  [22628](https://github.com/mozilla/pdf.js/pull/22628) en
  [22629](https://github.com/mozilla/pdf.js/pull/22629) aan de synchrone evaluator.
- **#1347:** reverse lookup zoekt Unicode-strings, met een numerieke fallback
  voor IdentityToUnicodeMap, en accepteert karaktercode nul. PDF.js 6.4 gebruikt
  nog vaste trackingdrempels. Daarom past deze lokale adaptatie de drempel alleen
  aan voor horizontale tekst met een expliciet of door PDF.js afgeleid
  ToUnicode-spatieteken op een afwijkende code en een positieve glyphbreedte.
  Echte spaties blijven behouden. De grotere extractorherbouw uit het inmiddels
  gemergede [22690](https://github.com/mozilla/pdf.js/pull/22690) wordt niet
  integraal overgenomen. Dit is een beperkte heuristiek, geen universele
  reconstructie van woordgrenzen.
- **#1354:** gedeelde PostScript-subexpressies worden vóór conditionele takken
  opgeslagen, zowel in de JS- als in de Wasm-compiler. Dit volgt het nog niet
  gemergede voorstel [22418](https://github.com/mozilla/pdf.js/pull/22418).
  De interpreter blijft beschikbaar als onafhankelijke vergelijkingsroute.
- **#1372:** axiale kleurbanden volgen de inverse-getransponeerde normaal bij
  niet-uniforme schaal, shear, rotatie en spiegeling. Aanpassing van het gemergede
  [22674](https://github.com/mozilla/pdf.js/pull/22674). BBox-shadings houden de
  rasterroute met clipping; radiale verlopen houden de beperkte similarityroute.

Elke patch controleert alle verwachte invoerfragmenten en weigert een gedeeltelijk
gewijzigde of onbekende dependency. Tweemaal toepassen geeft dezelfde uitkomst.
De overgenomen code behoudt Mozilla/Apache-2.0-vermelding.

## Verificatie

`node --test scripts/pdfjs-monitor-fixes.test.mjs` controleert legacy en modern:

- Alle vier oorspronkelijke fouten worden zonder de nieuwe patches gereproduceerd.
- Synthetische PDF's controleren direct gebruik, Matrix, Form, shadingpatroon,
  tilingpatroon, annotation appearance, roosterhergebruik en twee zoomniveaus.
- Pixels voor Type 1, Type 2 en Type 4 worden vergeleken met MuPDF 1.27.0.
- De werkelijke JS-compiler en een geïnstantieerde Wasm-compiler worden met de
  interpreter vergeleken, inclusief herhaalde invoer en gedeelde booleans.
- Teksttests controleren tracking, echte spaties, negatieve Tc, grote TJ-gaten,
  ontbrekende expliciete ToUnicode en ontbrekende bruikbare spatiedikte.
- BBox-controle test clipping, geen kleurpixelpariteit: de bestaande lage-resolutie
  rasterroute wijkt bij de gekozen kleine shading nog af van MuPDF. Deze beperking
  wordt met deze wijziging niet als opgelost geclaimd.

`node scripts/test-pdfjs-monitor-browser.mjs` gebruikt de echte app en Chromium
op DPR 1 en 2: zoeken, tekstselectie, klembord, DOCX/ODT-download en renderpixels
via de productie-displaymodule en een echte PDF.js-worker. Deze test staat in CI.

Deze tests kwalificeren PDF.js, niet de native PDFium/MuPDF-workers, geïnstalleerde
Tauri-WebViews of alle platforminstallers. Er wordt geen snelheidswinst geclaimd.

Lokale uitvoering op 7 december 2026: volledige unitlijst 10.010 geslaagd,
37 overgeslagen en nul fouten; gerichte monitorregressies 6/6; eerdere
PDF.js-regressies 21/21; kwaliteitscontroles 25/25; web-unit-bundelcontrole
7/7. TypeScript, desktop-, hosted- en web-unit-frontendbuild zijn geslaagd.
De Chromium-appcontrole slaagde voor alle genoemde consumenten op beide DPR's.

## Bijgewerkt op 16 december 2026

De branch is samengevoegd met Tauri-main `4659fcf762b18db3403b2566f9e308a2c2f17976`
(2026.51.6). De vier oplossingen blijven beperkt tot #1319, #1347, #1354 en
#1372. De op main toegevoegde begrenzingen voor CID-bereiken en Type 4-stackoperanden
(#1428/#1466) blijven vóór deze oplossingen in de productiepatchketen staan.
Versievelden zijn consistent bijgewerkt naar 2026.51.16; lagere volgnummers zijn
al aan andere conceptreleases op de fork gekoppeld.

De modern-build-proef had op de Node 22 CI-runner geen `Promise.try`. Alleen de
testhulp vult die browser-API nu aan; de productiecompatibiliteitslaag blijft
ongewijzigd. De zes monitorproeven slagen op Node 22.23.5. Op Node 24 slagen
deze zes plus de drie begrensde-lustests, inclusief deadlineproeven op ongeldige
/W-, /W2-, copy-, index- en roll-operanden. De browserproef slaagt opnieuw op
DPR 1 en 2 voor zoektekst, selectie, klembord, DOCX/ODT en de drie shadingtypen.
TypeScript en de 25 kwaliteitscontroles slagen. Platforminstallers blijven een
afzonderlijke GitHub Actions-controle.

De volledige unitlijst op deze main-merge: 10610 geslaagd,
10 overgeslagen en nul fouten. Desktop-, hosted- en
web-unit-frontendbuild zijn geslaagd.
