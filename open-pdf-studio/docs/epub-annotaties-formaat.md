# EPUB-aantekeningen: bestandsformaat

Open PDF Studio bewaart markeringen, onderstrepingen en notities in een EPUB
**in het boek zelf**, in één extra bestand:

```
META-INF/org.openaec.annotations.json
```

Andere EPUB-lezers negeren onbekende bestanden in `META-INF/`, dus het boek
blijft overal te openen. Bij opslaan wordt alleen dit bestand toegevoegd of
vervangen; alle andere onderdelen van het archief worden byte voor byte
overgenomen met hun oorspronkelijke compressie. `mimetype` blijft het eerste,
niet-gecomprimeerde onderdeel. Een boek zonder aantekeningen krijgt het
bestand niet; een boek waarvan alle aantekeningen zijn verwijderd verliest het.

## Structuur

De vorm lijkt op het W3C Web Annotation Data Model.

```json
{
  "@context": "https://www.w3.org/ns/anno.jsonld",
  "type": "AnnotationCollection",
  "version": 1,
  "book": { "identifier": "urn:isbn:...", "title": "Titel van het boek" },
  "annotations": [
    {
      "id": "urn:uuid:...",
      "type": "Annotation",
      "created": "2026-01-01T10:00:00.000Z",
      "modified": "2026-01-02T10:00:00.000Z",
      "creator": { "type": "Person", "name": "Naam" },
      "motivation": "highlighting",
      "body": { "type": "TextualBody", "value": "tekst van de notitie", "format": "text/plain" },
      "target": {
        "source": "OEBPS/tekst/hfd1.xhtml",
        "selector": [
          { "type": "TextPositionSelector", "start": 120, "end": 134 },
          { "type": "TextQuoteSelector", "exact": "bijzondere zin", "prefix": "...", "suffix": "..." }
        ]
      },
      "opds:color": "yellow",
      "opds:kind": "highlight"
    }
  ]
}
```

| Veld | Betekenis |
| --- | --- |
| `version` | Versie van dit formaat; nu `1`. |
| `book` | Identificatie van het boek (uit de OPF), voor wie het bestand los leest. |
| `motivation` | `highlighting` zonder notitie, `commenting` met notitie (`body`). |
| `target.source` | Pad van het hoofdstuk in het archief (zoals in de OPF-spine). |
| `TextPositionSelector` | Tekenposities in de tekstinhoud van het hoofdstuk. |
| `TextQuoteSelector` | Het citaat met een stukje tekst ervoor (`prefix`) en erna (`suffix`). |
| `opds:color` | `yellow`, `green`, `blue` of `pink`. |
| `opds:kind` | `highlight`, `underline` of `note` (notitie met een stippellijn). |

## Tekstposities

De tekst van een hoofdstuk is alle tekstknopen binnen de hoofdtekst achter
elkaar, zoals de lezer het hoofdstuk toont na het opschonen (scripts en
niet-getoonde delen vallen weg). Posities tellen UTF-16-eenheden, zoals
`String.length` in JavaScript.

## Terugvinden

Bij het tonen van een hoofdstuk wordt elke aantekening eerst op haar
positie gecontroleerd: staat het citaat daar nog, dan is ze **exact**. Zo
niet, dan zoekt de lezer het citaat in het hoofdstuk; bij meerdere treffers
wint die met de beste overeenkomst in `prefix` en `suffix`, daarna die het
dichtst bij de oude plek. Dat heet **verplaatst**. Is het citaat verdwenen,
dan is de aantekening **niet gevonden**: ze wordt niet getekend, blijft in
het notitiepaneel staan met die melding en blijft bij het opslaan in het
bestand.

## Onbekende velden

Velden die dit programma niet kent (op het hoogste niveau, in een
aantekening, in `body`, in `target` of extra selectors) blijven bewaard en
worden bij het terugschrijven weer meegeschreven. Zo gaat niets verloren
van een nieuwere versie of een ander programma.
