# Instelbare muiswielzoomstap (#1577)

In **Voorkeuren → Gedrag → Navigatie → Zoomstap van het muiswiel** kan de
gebruiker kiezen voor Standaard, 1%, 2%, 5%, 10%, 15%, 25% of 50%.
Standaard bewaart de bestaande zoomstappen van iedere weergave. Een ontbrekende
of ongeldige opgeslagen waarde gebruikt eveneens Standaard.

De gekozen procentuele stap is relatief aan de huidige vergroting: bij 200%
wordt een stap van 5% bijvoorbeeld 210%. Uitzoomen deelt door dezelfde factor,
zodat de tegengestelde stap teruggaat naar 200% (afgezien van de bestaande
schaalafronding van de doorlopende weergave en de minimum-/maximumgrenzen).
De voorkeur wordt via de bestaande voorkeurenopslag bewaard. Annuleren bewaart
de oude keuze; Standaardwaarden zet de keuze terug naar Standaard.

De instelling geldt voor wielzoom in de enkele en doorlopende PDF-weergave,
de gesplitste weergave (met en zonder synchronisatie), de vergelijking en het
watermerkvoorbeeld. Scrollen, het wielbeleid, omgekeerde zoomrichting,
zoomknoppen, sneltoetsen en het handgereedschap houden hun bestaande bediening.
De paginabeheerder houdt zijn afzonderlijke discrete miniatuurformaten.
Bij een aangepaste stap geeft een grote delta (50 pixels of meer) één stap;
kleine delta's worden in de hoofdweergave verzameld tot de bestaande drempel
van 50 pixels. De doorlopende weergave voegt stappen binnen één beeldframe samen.

## Regressiebewijs

- Vóór de wijziging faalden beide nieuwe tests voor een aangepaste stap in de
  echte native-wielhandler; de 15 bestaande wieltests slaagden.
- `node --test js/core/wheel-zoom.test.mjs`: 25 tests voor standaardgedrag,
  ondersteunde/ongeldige voorkeuren, relatieve stappen, omgekeerde richting,
  fijne delta's, wisselen van stap met een deels gevulde accumulator, scroll-isolatie, gesplitste weergaven, vergelijking,
  watermerk en de native schaalgrenzen/strikte cursorverankering.
- `node scripts/test-zoom-anchor.mjs`: 256 geslaagde zoomscenario's zonder
  onbehandelde browserfouten, plus de echte voorkeurendialoog;
  standaard en 5%, nieuwe en geopende gedraaide/bijgesneden PDF's, enkele en
  doorlopende weergave, beide wielrichtingen, Ctrl/Cmd/ongemodificeerd wiel,
  snelle dubbele stappen, fijne delta's, 120-pixelklikken en toetsenbordzoom bij DPR 1 en 2. De schaal wordt
  gemeten en de afwijking van het cursoranker moet kleiner dan 2 CSS-pixels zijn.
- `node scripts/test-compare-wheel-browser.mjs`: standaard en 5% in drie
  vergelijkingsmodi, met en zonder Ctrl; acht echte wielstappen, cursoranker,
  bereikbare scrollranden en isolatie van het verborgen hoofddocument.

Deze browsercontroles gebruiken een eigen Chromium-profiel en Vite-server
zonder hot reload. Ze kwalificeren geen geïnstalleerde Tauri-build of fysieke
muis-/touchpadapparaten. De native viewport- en splitroutes worden daarnaast
via hun echte JavaScript-handlers getest met aangeleverde renderafhankelijkheden.

## Projectcontroles

De volledige geregistreerde suite telt 10.726 tests: 10.683 geslaagd,
43 overgeslagen en geen fouten. TypeScript, de 25 projectcontroles, de
productiebuild (Vite, 56,22 seconden), de drie bundelgroottecontroles,
versieconsistentie, workflow-YAML en `git diff --check` slagen.
