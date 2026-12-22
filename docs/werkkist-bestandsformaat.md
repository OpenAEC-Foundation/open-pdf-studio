# Werkkist: het uitwisselbestand (`.opdstools`)

Een werkkist ("Tool Sets", #311) bewaart voorgeconfigureerde meet- en
markeergereedschappen: de stijl, het label en de meetinstellingen van een
geplaatste markering, zonder wat er getekend werd. Vanaf formaatversie 3 kan
een item ook een collectie met afzonderlijk bewerkbare markeringen bewaren.
Eén werkkist gaat als één
bestand de deur uit: **Exporteren** in het paneel Werkkist, en **Importeren**
leest zo'n bestand weer in. Dit document beschrijft dat bestand, zodat ook
andere programma's het kunnen lezen en schrijven. Het formaat is open en vrij
te gebruiken.

`js/annotations/tool-sets-formaat.test.mjs` houdt dit document gelijk met de
code: de lijst van soorten en eigenschappen hieronder moet precies zijn wat
de app bewaart, en het voorbeeld moet foutloos inlezen.

Delen kan op elke manier waarop je een bestand deelt: per mail, in een
gedeelde (netwerk)map waaruit collega's importeren, of in versiebeheer naast
de projectbestanden. Het is platte JSON met een vaste sleutelvolgorde, dus een
wijziging is in een diff goed te lezen.

## Het bestand

- Extensie `.opdstools`; `.json` wordt bij importeren ook geaccepteerd.
- UTF-8, een BOM aan het begin mag. Hooguit 4 MiB.
- Eén JSON-object:

| Sleutel | Waarde |
| --- | --- |
| `format` | altijd `"open-pdf-studio/tool-set"` |
| `version` | geheel getal ≥ 1; nu `1`. Een hogere versie dan de app kent, wordt geweigerd |
| `exportedAt` | moment van exporteren (ISO 8601), alleen ter informatie |
| `app` | het programma dat het bestand schreef, alleen ter informatie |
| `toolSet` | de werkkist: `{ "name": …, "items": [ … ] }` |

`toolSet.name` is de naam van de werkkist (hooguit 120 tekens, witruimte
samengevoegd). `toolSet.items` is een lijst van hooguit 500 gereedschappen.

## Meer werkkisten in één bestand

**Alle werkkisten exporteren** in het paneel schrijft alle werkkisten naar één
bestand. Dat bestand heeft `version` `2` en in plaats van `toolSet` de sleutel
`toolSets`: een lijst van hooguit 200 werkkisten, elk `{ "name": …, "items": [ … ] }`
zoals hierboven. Een bestand met één werkkist blijft versie `1`, zodat oudere
versies van de app het blijven lezen; een bestand met `toolSets` weigeren die
met de melding dat het met een nieuwere versie is gemaakt, in plaats van er
een deel van in te lezen.

Bij **Importeren** kunnen meer bestanden tegelijk gekozen worden. Bestaan er
namen al, dan vraagt de app één keer wat daarmee moet gebeuren: de bestaande
houden, vervangen of beide houden. Is één werkkist in zo'n bestand onbruikbaar,
dan wordt het hele bestand geweigerd.

## Een gereedschap (item)

| Sleutel | Waarde |
| --- | --- |
| `id` | tekst, hooguit 64 tekens; bij importeren krijgt elk item een nieuwe id |
| `name` | de naam in de lijst; leeg of ontbrekend wordt de soort |
| `type` | de soort markering, zie hieronder |
| `props` | de eigenschappen, zie hieronder; ontbrekend is `{}` |
| `layer` | `null` voor de standaardlaag, of `{ "name": …, "color": "#rrggbb" }`; bij gebruik wordt de laag op naam gezocht en zo nodig aangemaakt |
| `post` | optioneel: de post van de postenlijst, als code plus definitie: `{ "code": …, "description": …, "unit": …, "quantity": …, "formula": …, "price": …, "fields": {…}, "components": [{ "code": …, "formula": … }], "columns": […], "parts": […] }`. Heeft het document de code al, dan wint de post van het document |
| `createdAt` | moment van bewaren (ISO 8601) |

Een item van een soort die de app niet kent, wordt bij importeren
overgeslagen en geteld; een item dat geen object is, een `type` zonder tekst,
of `props` die geen object zijn, maakt het hele bestand ongeldig.

## Soorten

| Soort | Gereedschap |
| --- | --- |
| `measureDistance` | afstand meten |
| `measureArea` | oppervlakte meten |
| `measurePerimeter` | omtrek meten |
| `measureAngle` | hoek meten |
| `line` | lijn |
| `arrow` | pijl |
| `polyline` | polylijn |
| `polygon` | veelhoek |
| `box` | rechthoek |
| `circle` | ellips |
| `cloud` | wolk |
| `filledArea` | gevuld vlak |
| `wall` | wand |
| `textbox` | tekstvak |
| `callout` | callout |
| `comment` | notitie |
| `draw` | vrije hand |
| `arc` | boog |
| `splineArrow` | gebogen pijl |
| `cloudPolyline` | wolklijn |
| `collection` | collectie plaatsen (formaatversie 3) |

De soorten `textbox` tot en met `cloudPolyline` zijn erbij gekomen zonder de
versie op te hogen (#1435). Een oudere versie van de app slaat zulke items
over en telt ze, zoals hierboven beschreven; de rest van het bestand leest ze
gewoon. Bij een los tekstvak- of callout-stijlitem hoort de tekst zelf niet
bij het item, alleen de opmaak. Een collectie bewaart wel de tekst en kan
afbeeldingen en gewone stempels als leden bevatten.

## Collecties (versie 3)

Zodra een bestand een `collection`-item bevat, gebruikt het versie 3, zowel
met `toolSet` als met `toolSets`. Zonder collecties blijven de bovengenoemde
versies 1 en 2 gelden. Een oudere lezer weigert versie 3 volledig.

Naast de gewone itemvelden bevat een collectie `members` (2–200 markeringen),
`bounds` (`x`, `y`, `width`, `height` in paginapunten) en optioneel `thumbnail`
(een ingesloten PNG-, JPEG- of WebP-data-URL). De leden bewaren hun type,
geometrie, opmaak, tekst/rich-text en eventuele ingesloten rasterafbeelding
in `imageData`. Identiteit, bronpagina, documentverwijzingen en reacties
worden weggelaten. Iedere plaatsing krijgt nieuwe identiteiten en één groep.
Een ongeldig of niet-ondersteund lid maakt de hele collectie ongeldig.

Maximaal 3,5 MiB per collectie en 4 MiB per uitwisselbestand; te grote exports
worden geweigerd. Zie [Collecties in de werkkist](werkkist-collecties.md) voor
ondersteunde leden, plaatsingsgedrag en beperkingen.

## Eigenschappen (`props`)

Elke waarde is een tekst (hooguit 20.000 tekens), een eindig getal, een
waarheidswaarde of `null`. Andere sleutels en andere waarden worden bij
importeren genegeerd: geometrie, meetuitkomsten, auteur, datums en relaties
reizen nooit mee. Kleuren zijn `#rrggbb`; lijndikte en lettergrootte staan in
punten op schaal 1 (onafhankelijk van de zoomstand).

| Groep | Sleutels |
| --- | --- |
| Uiterlijk | `color`, `strokeColor`, `fillColor`, `fillNone`, `fillOpacity`, `opacity`, `lineWidth`, `borderWidth`, `borderStyle`, `styleType`, `printable` |
| Lijnkoppen | `startHead`, `endHead`, `headSize`, `lineTail` |
| Arcering en vorm | `hatchPattern`, `hatchColor`, `hatchScale`, `hatchAngle`, `cloudIntensity`, `boxShape`, `blendMode`, `borderEffect`, `cloudArcSize` |
| Tekst van het label of tekstvak | `fontSize`, `fontFamily`, `fontBold`, `fontItalic`, `fontUnderline`, `fontStrikethrough`, `textColor`, `textFontSize`, `textAlign`, `textVAlign`, `textPadding`, `labelColor`, `lineSpacing` |
| Notitie en vrije hand | `icon`, `inkPressure`, `inkMinWidth`, `inkSmoothing` |
| Meten | `measureUnit`, `measurePrecision`, `measureDepth`, `measureName`, `measureShowLabel`, `measureShowEdgeLengths`, `measureEdgeFontSize`, `measureShowPerimeter`, `measureAreaUnit` |
| Maatvoering | `dimType`, `dimExtension`, `dimShowUnit`, `dimExtOvershootMm`, `dimExtGapMm`, `dimLineOvershootMm`, `dimOvershootEnds` |
| Omschrijving en classificatie | `subject`, `ifcCategory` |
| Wand | `dikteMm`, `isolatieType` |

Een eigenschap die ontbreekt, laat bij gebruik de standaard van het
gereedschap staan.

## Voorbeeld

```json
{
  "format": "open-pdf-studio/tool-set",
  "version": 1,
  "exportedAt": "2026-11-06T09:00:00.000Z",
  "app": "Open PDF Studio",
  "toolSet": {
    "name": "Ruwbouw meten",
    "items": [
      {
        "id": "tsi-voorbeeld-1",
        "name": "Vloeroppervlak beton",
        "type": "measureArea",
        "props": {
          "strokeColor": "#0066cc",
          "fillColor": "#99ccff",
          "fillOpacity": 0.3,
          "lineWidth": 1.5,
          "measureUnit": "m",
          "measurePrecision": 2,
          "measureDepth": 0.25,
          "measureName": "Vloer",
          "subject": "Betonvloer",
          "ifcCategory": "IfcSlab"
        },
        "layer": { "name": "Constructie", "color": "#cc0000" },
        "createdAt": "2026-11-06T08:55:00.000Z"
      },
      {
        "id": "tsi-voorbeeld-2",
        "name": "Wandlengte",
        "type": "measureDistance",
        "props": { "color": "#ff0000", "lineWidth": 1, "measureUnit": "m", "measurePrecision": 2 },
        "layer": null,
        "createdAt": "2026-11-06T08:56:00.000Z"
      }
    ]
  }
}
```

## Verenigbaarheid

- Een lezer slaat onbekende sleutels over, op elk niveau.
- Een nieuwe eigenschap of soort komt erbij zonder de versie op te hogen:
  oudere versies van de app negeren hem.
- `version` gaat alleen omhoog als een bestaande sleutel iets anders gaat
  betekenen; een oudere app weigert zo'n bestand dan met een melding in plaats
  van het verkeerd te lezen.

## Importeren uit XFDF

Een werkkist kan ook uit een XFDF-bestand komen (ISO 19444-1, het open
uitwisselformaat voor markeringen dat veel markeerprogramma's exporteren).
Plaats in het andere programma één voorbeeldmarkering per gereedschap,
exporteer die als `.xfdf` en kies het bestand bij *Gereedschapsset
importeren*. De werkkist krijgt de bestandsnaam als naam.

| XFDF-element | `intent` / `style`        | soort              |
|--------------|---------------------------|--------------------|
| `line`       | —, of `head`/`tail` gezet | `line` / `arrow`   |
| `line`       | `LineArrow`               | `arrow`            |
| `line`       | `LineDimension`           | `measureDistance`  |
| `polyline`   | —                         | `polyline`         |
| `polyline`   | `PolyLineDimension`       | `measurePerimeter` |
| `polygon`    | —                         | `polygon`          |
| `polygon`    | `PolygonCloud` of `style="cloudy"` | `cloud`   |
| `polygon`    | `PolygonDimension`        | `measureArea`      |
| `square`     | —                         | `box`              |
| `circle`     | —                         | `circle`           |

Overgenomen worden `color`, `interior-color` (niet bij lijnen), `width`,
`opacity`, `style="dash"` met `dashes` (gestippeld bij een streep van ten
hoogste 1), `intensity` van een wolk, `head`/`tail` als pijlpunten, en
`subject` als naam van het gereedschap. Geometrie, auteur, datums en tekst
reizen niet mee. Markeringen met precies dezelfde instellingen worden één
gereedschap; andere elementen (notities, inkt, tekstvakken, stempels) worden
overgeslagen en geteld. Het resultaat doorloopt dezelfde controles als een
`.opdstools`-bestand (zie `annotations/tool-sets-xfdf.js`).
