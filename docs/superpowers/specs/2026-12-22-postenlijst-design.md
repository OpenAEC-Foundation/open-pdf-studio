# Postenlijst in de hoeveelhedenstaat

Issues: #1401 (eigen velden in de staat), #1589 (samengestelde posten).

## Doel

Wie telt en meet op een tekening, maakt daar direct een begroting of
termijnstaat van, zonder de getallen over te typen in een rekenblad.
De melders vragen om code, omschrijving, eenheid, werkpakket, prijs en bedrag,
ingevuld per telgroep of gereedschap, met een afwijking per markering.

Geslaagd als: één prijs op één plek staat en overal doorwerkt, het totaal klopt
met een narekening, en een document zonder posten precies blijft zoals het was.

Niet nu: online prijzenboeken, belasting, offertes, valutakoersen.

## Overwogen

- **Postenlijst (gekozen):** het document heeft een lijst posten; markeringen,
  telgroepen en gereedschappen verwijzen ernaar. Eén extra stap, één bron.
- **Losse kolommen per groep of markering:** sneller te begrijpen, maar dezelfde
  prijs staat op veel plekken en gaat uiteenlopen.

## Gegevens

Het volledige formaat staat in [postenlijst-bestandsformaat.md](../../postenlijst-bestandsformaat.md).

Document: `postenlijst = { format: "open-pdf-studio/item-list", version: 1, currency, columns: [], items: [] }`.

- **Post:** `id`, `code`, `description`, `unit`, `quantity`, `price`, `fields`
  (waarden van eigen kolommen), `components`.
- **`quantity`:** waar de hoeveelheid vandaan komt: aantal, lengte, oppervlakte,
  inhoud, of een formule. De eenheid van de post bepaalt de omrekening (een post in
  m² boven een meting in ft² rekent om). Past de soort niet (post in m³, meting
  zonder diepte), dan is de cel leeg met een melding, nooit een verkeerd getal.
- **Eigen kolom:** sleutel, naam, soort (tekst, getal, keuzelijst, formule),
  keuzes, decimalen, wel of niet optellen, wel of niet vertrouwelijk.
- **`components`:** `[{ itemId, formula }]`. Een post met onderdelen levert voor
  elke meting regels van die onderdelen op, bijvoorbeeld
  gipsplaat = `area * 2` en stijlen = `ceil(length / 0.6) + 1`. Kringen worden
  geweigerd.

Markering: `itemId` en `itemOverrides` (alleen de afwijkende velden). Een telgroep
deelt één post; alle markeringen van de groep krijgen hem. Een gereedschap in een
Tool Set neemt de post mee als code plus definitie; bestaat de code in het document
al, dan wint die van het document.

## Formules

Eigen kleine rekenaar, nooit `eval` of `Function`. Getallen, `+ - * / ( )`,
vergelijkingen, `round ceil floor min max abs if`, en de namen `count length area
volume depth quantity price` plus de sleutels van eigen getalkolommen. Lengte in m
en oppervlakte in m² (of ft en ft² in een imperiaal document), ongeacht de
tekeneenheid. Decimaalteken volgt de taal bij invoer; opslag altijd met een punt.
Fout, deling door nul of kring: lege cel met uitleg.

## Rekenen met geld

Bedrag = totale hoeveelheid van de post × prijs, afgerond op 2 decimalen per post.
Het eindtotaal telt die afgeronde bedragen op, zodat het klopt met wat er staat.
Een afwijkende prijs op een markering geeft een eigen regel binnen de post.

## Opslag

- Document: één stroom in de Catalog, `/OPS_Items` (JSON, met versie).
- Markering: `/OPS_Item` (id) en `/OPS_ItemOverrides` (JSON).
- Alleen geschreven als er posten zijn. Onbekende velden en een nieuwere versie
  blijven behouden. `/Contents`, `/Rect` en appearance veranderen niet.
- Pagina's of markeringen kopiëren naar een ander document neemt de gebruikte
  posten mee, op code samengevoegd.

**Vertrouwelijkheid.** Prijzen staan in het bestand en reizen mee. Daarom:
*Kopie zonder prijzen opslaan* schrijft een nieuw, volledig herschreven bestand
zonder prijzen, vertrouwelijke kolommen en afwijkingen daarvan; geplaatste staten
met zulke kolommen worden zonder die kolommen opnieuw getekend. Het origineel
blijft ongewijzigd. De controle op verborgen informatie noemt de postenlijst.

## Bediening

- Venster **Posten** (vanuit het paneel Hoeveelheden): tabel om posten te maken,
  te wijzigen, te kopiëren en te verwijderen (een gebruikte post vraagt eerst),
  eigen kolommen te beheren en de onderdelen van een post in te vullen.
- Eigenschappen van een markering, ook bij meervoudige selectie: keuzelijst
  **Post** en de velden, met een teken bij een afwijking en een knop om die te
  wissen.
- Telgroep in het lint en gereedschap in een Tool Set: keuze van de post.
- De staat krijgt de velden code, omschrijving, eenheid, hoeveelheid, prijs, bedrag
  en de eigen kolommen, ook om op te groeperen, sorteren en filteren. Nieuw
  sjabloon **Begroting**: per post, met eindtotaal en een regel "zonder post".
- CSV: postenlijst in en uit (samenvoegen op code, met overzicht vooraf). De
  bestaande CSV-rondgang van de staat neemt de code en afwijkingen mee.
- Alles is ongedaan te maken; één handeling is één stap.
