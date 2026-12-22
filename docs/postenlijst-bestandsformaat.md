# Postenlijst: het formaat in de PDF en het CSV-bestand

Een postenlijst ("Items", #1401) hoort bij één document en geeft gemeten en
getelde markeringen een code, omschrijving, eenheid en prijs, voor de staat
**Begroting**. De lijst staat in de PDF zelf en is als CSV uit te wisselen.
Dit document beschrijft beide, zodat ook andere programma's ze kunnen lezen en
schrijven. Het formaat is open en vrij te gebruiken.

`js/posten/postenlijst-formaat.test.mjs` houdt dit document gelijk met de code:
de sleutels hieronder moeten precies zijn wat de app schrijft, in die volgorde,
en het voorbeeld moet foutloos inlezen.

## In de PDF

| Plaats | Sleutel | Waarde |
| --- | --- | --- |
| Catalog | `/OPS_Items` | stroom met de lijst: UTF-8, JSON, hooguit 8 MiB aan tekst |
| markering | `/OPS_Item` | tekst: de `id` van de post |
| markering | `/OPS_ItemOverrides` | tekst, JSON: alleen de velden die van de post afwijken |
| geplaatste staat | `/OPS_ScheduleTable` | tekst, JSON: de koppen en regels van de tabel zoals geplaatst |

Een document zonder posten krijgt geen van deze sleutels, op de tabel van een
geplaatste staat na. `/Contents` en de overige standaardsleutels houden hun
gewone betekenis.

De lijst bevat prijzen en reist met het bestand mee. **Kopie zonder prijzen
opslaan** schrijft een nieuw bestand zonder prijzen, vertrouwelijke kolommen en
de afwijkingen daarvan.

## De lijst

| Sleutel | Waarde |
| --- | --- |
| `format` | altijd `"open-pdf-studio/item-list"`; een andere waarde wordt niet gelezen |
| `version` | geheel getal ≥ 1; nu `1` |
| `currency` | aanduiding bij de bedragen, hooguit 8 tekens; standaard `"EUR"` |
| `columns` | de eigen kolommen, hooguit 40 |
| `items` | de posten, hooguit 5000 |

De sleutels staan in een vaste volgorde. Onbekende sleutels blijven bewaard en
komen achter de bekende. Een lijst met een hogere versie dan de app kent, is in
de app alleen te bekijken en gaat letterlijk zo weer het bestand in.

## Een eigen kolom

| Sleutel | Waarde |
| --- | --- |
| `key` | naam voor formules: kleine letter, daarna kleine letters, cijfers en `_`, hooguit 41 tekens; uniek |
| `name` | de kop, hooguit 120 tekens |
| `type` | `text`, `number`, `choice` of `formula` |
| `choices` | de keuzes bij `choice`, hooguit 200 |
| `decimals` | aantal decimalen bij `number` en `formula`, 0 tot en met 6 |
| `total` | `true`: de staat telt de kolom op |
| `confidential` | `true`: de kolom blijft weg uit een kopie zonder prijzen |
| `formula` | de formule bij `formula`, anders leeg |

## Een post

| Sleutel | Waarde |
| --- | --- |
| `id` | tekst, hooguit 80 tekens; uniek. Markeringen verwijzen hiernaar |
| `code` | de code, hooguit 120 tekens. Bij samenvoegen hoort dezelfde code bij dezelfde post; hoofdletters tellen niet |
| `description` | de omschrijving, hooguit 2000 tekens |
| `unit` | de eenheid, hooguit 40 tekens. `m`, `m²`, `m³`, `ft`, `ft²` en dergelijke rekenen om; elke andere tekst is een aantal |
| `quantity` | waar de hoeveelheid vandaan komt: `count`, `length`, `area`, `volume` of `formula` |
| `formula` | de formule bij `formula`, anders leeg |
| `price` | prijs per eenheid als getal, of `null` |
| `fields` | waarden van de eigen kolommen: `{ "<key>": waarde }` |
| `components` | onderdelen, hooguit 50 |

Een onderdeel is een andere post uit de lijst met een formule voor de
hoeveelheid. Een kring wordt geweigerd.

| Sleutel | Waarde |
| --- | --- |
| `itemId` | de `id` van de andere post |
| `formula` | de hoeveelheid van dat onderdeel |

Een afwijking op een markering kent van een post alleen `code`, `description`,
`unit`, `price` en `fields`.

## Formules

Getallen, `+ - * / ( )`, vergelijkingen, de namen `count`, `length`, `area`,
`volume`, `quantity` en `price`, de sleutels van eigen getalkolommen, en de
functies `round`, `ceil`, `floor`, `min`, `max`, `abs` en `if`. In het bestand
staat altijd een punt als decimaalteken en een komma tussen argumenten, in elke
taal van de app. Lengtes zijn in m en oppervlaktes in m²; in een document met
voeten of inches in ft en ft².

## Voorbeeld

```json
{
  "format": "open-pdf-studio/item-list",
  "version": 1,
  "currency": "EUR",
  "columns": [
    { "key": "work_package", "name": "Werkpakket", "type": "text", "choices": [], "decimals": 2, "total": false, "confidential": false, "formula": "" },
    { "key": "markup", "name": "Met opslag", "type": "formula", "choices": [], "decimals": 2, "total": true, "confidential": true, "formula": "quantity * price * 1.1" }
  ],
  "items": [
    { "id": "wand", "code": "WAND", "description": "Metal-stud wand", "unit": "m", "quantity": "length", "formula": "", "price": null, "fields": { "work_package": "Afbouw" }, "components": [
      { "itemId": "plaat", "formula": "area * 2" },
      { "itemId": "stijl", "formula": "ceil(length / 0.6) + 1" }
    ] },
    { "id": "plaat", "code": "PLAAT", "description": "Gipsplaat", "unit": "m²", "quantity": "area", "formula": "", "price": 3.25, "fields": {}, "components": [] },
    { "id": "stijl", "code": "STIJL", "description": "Metalen stijl", "unit": "st", "quantity": "count", "formula": "", "price": 2.1, "fields": {}, "components": [] }
  ]
}
```

## Het CSV-bestand

De eerste regel bevat de koppen. Die zijn in elke taal van de app gelijk, zodat
een bestand overal in te lezen is; eigen kolommen gebruiken hun naam als kop.

| Kop | Inhoud |
| --- | --- |
| `Code` | verplicht; bestaat de code al, dan wordt die post bijgewerkt |
| `Description` | omschrijving |
| `Unit` | eenheid |
| `Quantity` | `count`, `length`, `area`, `volume` of `formula` |
| `Formula` | formule |
| `Price` | prijs |
| `Components` | onderdelen als `code: formule`, met een verticale streep ertussen |

Een kop die ontbreekt, laat dat veld ongemoeid; een lege cel maakt het veld
leeg. De app toont vooraf wat er verandert.
