# Gebruikersprofiel: het profielbestand (`.opdsprofile`)

Een profiel bewaart de inrichting van één gebruiker in één bestand: de
voorkeuren, alle werkkisten, de indeling van de werkruimte, de sneltoetsen en
het symbolenpalet. Daarmee geef je een inrichting door aan een collega, zet je
haar op een nieuwe computer terug of bewaar je haar voor een update.
**Bestand → Profiel exporteren** schrijft het bestand, **Profiel importeren**
leest het weer in (ook te vinden onder Voorkeuren → Algemeen → Profiel). Dit
document beschrijft dat bestand, zodat ook andere programma's het kunnen
lezen en schrijven. Het formaat is open en vrij te gebruiken.

`js/profile/profile-formaat.test.mjs` houdt dit document gelijk met de code:
de onderdelen en de lijst van wat nooit meegaat moeten precies zijn wat de app
doet, en het voorbeeld moet foutloos inlezen.

## Het bestand

- Extensie `.opdsprofile`; `.json` wordt bij importeren ook geaccepteerd.
- UTF-8, een BOM aan het begin mag. Platte JSON, dus in een diff te lezen.
- Eén JSON-object:

| Sleutel | Waarde |
| --- | --- |
| `format` | altijd `"open-pdf-studio/profile"` |
| `version` | geheel getal ≥ 1; nu `1`. Een hogere versie dan de app kent, wordt geweigerd |
| `app` | het programma dat het bestand schreef, alleen ter informatie |
| `appVersion` | de versie van dat programma; de app toont haar bij importeren |
| `exportedAt` | moment van exporteren (ISO 8601), alleen ter informatie |
| `parts` | de namen van de onderdelen in het bestand, alleen ter informatie |
| `data` | de onderdelen zelf: `{ "<onderdeel>": { … } }` |

Wat telt is `data`: een onderdeel dat daar staat wordt aangeboden, wat er niet
staat niet. Een profiel hoeft niet alle onderdelen te bevatten; een bestand met
alleen `toolSets` is een geldig profiel.

## Onderdelen

| Onderdeel | Inhoud |
| --- | --- |
| `preferences` | `{ "values": { sleutel: waarde } }`: de instellingen uit het venster Voorkeuren en de standaarden van de gereedschappen |
| `shortcuts` | `{ "overrides": { opdracht: [toetsen] } }`: alleen de opdrachten waarvan de sneltoetsen afwijken van de standaard; `[]` is geen sneltoets |
| `workspace` | `{ "layout": { … }, "workspaces": [ { "name": …, "layout": { … } } ], "activeWorkspace": … }`: panelen en paletten, en de werkruimten met een naam |
| `toolSets` | `{ "version": 1, "sets": [ { "id": …, "name": …, "items": [ … ] } ] }`: alle werkkisten; een item is beschreven in [werkkist-bestandsformaat.md](werkkist-bestandsformaat.md) |
| `symbols` | `{ "values": { … }, "catalogs": { "linework": { id: catalogus }, "steel": { id: catalogus } } }`: eigen symboolgroepen, uitgezette groepen, bewerkte symbolen, de symboolschaal en de gedownloade catalogi met hun inhoud |
| `standards` | `{ "values": { … } }`: eigen stijltypen (`customStyleTypes`, `customStyleTypesExtra`), statussets voor markeringen (`markupStatusSets`, `markupStatuses`, `activeMarkupStatusSet`) en sjablonen voor staten (`scheduleTemplates`) |

De sleutels in `preferences.values` zijn die van de voorkeuren van de app
(`theme`, `uiScale`, `scaleUnitSystem`, `gridSize`, `rectStrokeColor`, …). Elke
sleutel staat op een lijst van wat de app kent: een sleutel die deze versie
niet kent, wordt overgeslagen en na het importeren opgesomd. Een waarde van de
verkeerde soort (tekst waar een getal hoort) wordt net zo overgeslagen.

## Wat nooit in een profiel staat

Persoonlijke gegevens en wat bij één computer hoort gaan niet mee, en worden
ook niet overgenomen als ze toch in een bestand staan:

| Sleutel | Waarom niet |
| --- | --- |
| `authorName` | persoonlijk; gaat alleen mee als de gebruiker dat bij exporteren aanvinkt, en wordt alleen overgenomen als hij dat bij importeren aanvinkt |
| `feedbackEmail`, `feedbackFullName` | persoonlijk |
| `mcpEnabled`, `mcpPort` | de AI-koppeling van deze computer; aanzetten is een eigen keuze |
| `screenCalibration`, `zoomDpi` | horen bij dit scherm |
| `dontAskDefaultPdf`, `interceptPrintScreen` | hoe de app in het systeem van deze computer zit |
| `readAloudVoice`, `readAloudAllowOnline`, `ocrEngine`, `extensionCatalogs`, `extensionSources` | wat hier geïnstalleerd is, en de toestemming om tekst naar een online stem te sturen |
| `recoveryPostponed`, `lastSeenReleaseVersion`, `symbolLibraryIndexCache` | toestand, geen instelling |
| `printSettings`, `pdfxSettings`, `cadExportSettings`, `cadImportSettings`, `cadImportPresets`, `pageOrganizerBlankSetup`, `measureScale` | het geheugen van vensters, met printernamen en paden |
| `stampTemplateSharedFolder`, `drawingSetRoot`, `drawingSet`, `drawingSetReport`, `approvalRouting`, `sharedReview`, `documentWorkflows`, `spreadsheetBindings`, `userSchedules` | mappen en werk van de projecten van deze gebruiker |
| `tekeningtypen`, `systeemTypen` | bibliotheken met een eigen versie en eigen uitwisseling |

Ook buiten het profiel: recente bestanden, de laatste weergave per bestand,
de vensterpositie, handtekeningen, stempels (die hebben een eigen gedeelde
map), afdrukprofielen, accounts en licenties. Die staan niet in de voorkeuren
en worden nergens door een profiel geraakt.

## Importeren: samenvoegen of vervangen

Bij importeren kiest de gebruiker welke onderdelen hij overneemt, en hoe:

- **Samenvoegen**: een instelling die in het bestand staat wordt toegepast,
  wat het bestand niet noemt blijft staan. Van dingen met een naam
  (werkkisten, werkruimten, symboolgroepen, stijltypen, statussets, sjablonen,
  catalogi) komen de nieuwe erbij; wat onder dezelfde naam of id al bestaat,
  blijft zoals het is.
- **Vervangen**: elk gekozen onderdeel wordt precies wat het bestand bevat.
  Een instelling die het bestand niet noemt gaat terug naar de standaard, en
  werkkisten die niet in het bestand staan verdwijnen.

Voor het toepassen bewaart de app het huidige profiel in de app-data (de
laatste vijf blijven bewaard); **Vorige terugzetten** in hetzelfde venster
zet er een terug. Zonder die kopie wordt er niets geïmporteerd.

De voorkeuren uit een profiel krijgen dezelfde overgangen als opgeslagen
voorkeuren bij het starten van de app (een hernoemd thema, een oude standaard
die vervangen is). De vlaggetjes `unitsDefaultMetric` en
`viewModeDefaultSingle` zeggen dat de waarden ernaast al zijn overgezet; de app
schrijft ze altijd mee. Een profiel zonder die vlaggetjes telt als oud: daar
wordt `scaleUnitSystem: "both"` metrisch en `defaultViewMode` enkele pagina.
Wie met de hand een profiel schrijft en die waarden bedoelt, zet de
vlaggetjes op `true`.

Importeren slaat alleen gegevens op: niets uit een profiel wordt uitgevoerd.
Tekeningen van symbolen gaan door dezelfde controle als een gedownload
symbool; wat daar niet doorheen komt, valt weg.

## Voorbeeld

```json
{
  "format": "open-pdf-studio/profile",
  "version": 1,
  "app": "Open PDF Studio",
  "appVersion": "2026.49.2",
  "exportedAt": "2026-12-04T10:00:00.000Z",
  "parts": ["preferences", "shortcuts", "workspace", "toolSets", "symbols", "standards"],
  "data": {
    "preferences": {
      "values": {
        "theme": "dark",
        "uiScale": 125,
        "scaleUnitSystem": "metric",
        "unitsDefaultMetric": true,
        "defaultViewMode": "single",
        "viewModeDefaultSingle": true,
        "gridSize": 25,
        "rectStrokeColor": "#00AA00"
      }
    },
    "shortcuts": {
      "overrides": {
        "view.fitPage": ["Ctrl+K"]
      }
    },
    "workspace": {
      "layout": {
        "leftPanelCollapsed": false,
        "leftPanelTab": "tool-sets",
        "toolPaletteMode": "docked-left",
        "interfaceLayout": {
          "ribbon": { "drawing.snap": "collapsed" },
          "palette": ["select", "line", "sep", "rib:dr-room"],
          "panels": { "order": ["thumbnails", "annotation-layers"], "visible": { "stamps": false } }
        }
      },
      "workspaces": [
        { "name": "Uittrekken", "layout": { "leftPanelTab": "tool-sets" } }
      ],
      "activeWorkspace": "Uittrekken"
    },
    "toolSets": {
      "version": 1,
      "sets": [
        {
          "id": "tss-wanden",
          "name": "Wanden",
          "items": [
            {
              "id": "tsi-kzs100",
              "name": "Kalkzandsteen 100",
              "type": "measureDistance",
              "props": { "strokeColor": "#1565C0", "lineWidth": 0.7, "measureUnit": "mm", "measureDepth": 2600 },
              "layer": { "name": "Wanden", "color": "#cc0000" },
              "createdAt": "2026-11-06T08:55:00.000Z"
            }
          ]
        }
      ]
    },
    "symbols": {
      "values": {
        "customSymbolGroups": [
          {
            "id": "eigen",
            "name": "Eigen symbolen",
            "symbols": [
              { "id": "eigen-put", "name": "Put", "svg": "<svg viewBox=\"0 0 10 10\"><circle cx=\"5\" cy=\"5\" r=\"4\"/></svg>" }
            ]
          }
        ],
        "disabledSymbolGroups": [],
        "symbolScale": 1
      },
      "catalogs": { "linework": {}, "steel": {} }
    },
    "standards": {
      "values": {
        "markupStatusSets": [
          { "name": "Team", "statuses": [ { "name": "Nakijken", "color": "#ff0000", "closed": false } ] }
        ],
        "activeMarkupStatusSet": "Team"
      }
    }
  }
}
```

## Verenigbaarheid

- Een lezer slaat onbekende sleutels en onbekende onderdelen over, op elk
  niveau, en meldt ze. Een profiel van een nieuwere versie van de app is dus
  te importeren: wat deze versie kent komt binnen, de rest wordt opgesomd.
- Een nieuwe instelling of een nieuw onderdeel komt erbij zonder de versie op
  te hogen.
- `version` gaat alleen omhoog als een bestaande sleutel iets anders gaat
  betekenen; een oudere app weigert zo'n bestand dan met een melding in plaats
  van het verkeerd te lezen.

## Niet in deze versie

Een gedeelde (netwerk)map als bron van een teamprofiel, automatisch
bijwerken en uitrollen via beleid zitten er niet in. Een profielbestand in een
gedeelde map zetten en daaruit importeren kan wel.
