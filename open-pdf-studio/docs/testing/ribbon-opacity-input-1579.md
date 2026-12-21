# Dekkingsvelden in het lint — #1579

Bij `100` bevatte het invoerveld werkelijk `100` en stond de annotatie op
100%. De gedeelde stapknoppen voegden bij focus echter 19 px binnenruimte
toe aan een veld van 34 px. Na randen en de overige binnenruimte bleef
11 px over. Een deel van het getal verdween daardoor uit beeld. De
reproductie op upstream `9a386bd5990603495cff19348881552c11bfc46f` faalde op
de controle dat drie cijfers naast de knoppen moeten passen; de invoer zelf
bleef correct. De relevante lint- en getalveldcode is gelijk aan v2026.51.7.

De breedte is nu `calc(3ch + 24px)`, inclusief een minimale breedte tegen
krimpen in flex-layouts. Drie cijfers, de knoppen, randen en de cursor passen
zo tegelijk. De breedte verandert niet wanneer het veld focus krijgt. Ook
het lint met één regel gebruikt deze maat. Invoerhandlers, opslag en undo
zijn ongewijzigd.

## Uitgevoerde controles

- `node scripts/test-ribbon-opacity-browser.mjs`: 48 combinaties van lijn-
  en vuldekking, `25`, `100`, `0`, `75`, normaal lint en één regel, met
  interfaceschaal 100%, 125% en 150%. Echte toetsenbordinvoer, volledige
  tekstbreedte naast zichtbare stapknoppen, focus en annotatiewaarden worden
  gecontroleerd. Ook sliders, pijltjestoetsen, stapknoppen, grenzen,
  undo/redo en meervoudige selectie slagen; geen ongehanteerde browserfouten.
- 30 bestaande tests in `js/ui/getal-veld.test.mjs`,
  `js/ui/getal-stappen.test.mjs` en `js/getal-velden-bron.test.mjs`: geslaagd.
- TypeScript `--noEmit`, 25 projectcontroles (`test:quality`), productiebuild
  met Vite (39,60 s), 3 bundelgroottecontroles en versieconsistentie: geslaagd.
- Schermafbeeldingen vóór en na zijn visueel gecontroleerd.

De browsertest gebruikt een tijdelijk Vite-cachepad, een vrije localhostpoort
en uitgeschakelde hot reload. Hij sluit zijn eigen browser en server af.
Optioneel schrijft `OPDS_OPACITY_SCREENSHOT` een schermafbeelding naar het
opgegeven bestand.

## Grenzen

Getest met Chromium op Linux, zonder geïnstalleerde Windows/WebView2-app.
De gemelde beperking tot één opgeslagen cijfer kon niet worden gereproduceerd;
wel het afsnijden van cijfers zoals zichtbaar in de melding. Bevestiging in
de Windows-app blijft nodig.

Een aanvullende proef met een 900 px breed venster laat in het normale lint
het bestaande overloopmenu zien. Daar verliest het veld focus, zowel vóór
als na deze CSS-wijziging. Dat afzonderlijke probleem wordt niet door deze
breedtecorrectie opgelost; de regressietest kwalificeert de zichtbare velden
in het lint, niet de invoer in dat overloopmenu.

Versie voor de vereiste installerworkflow: `2026.51.63`. Een mislukte
installerworkflow of ontbrekende Windows-kwalificatie houdt de PR in concept.
