# Regionale taalvarianten

`es-MX` (Español (México), #1493) staat naast `es` in de taalkeuze. Bij de
systeemtaal en de opgeslagen keuze krijgt een ondersteunde volledige code
voorrang op de basistaal. Een onbekende regio zoals `es-AR` blijft terugvallen
op `es`. Een expliciete keuze voor `es` blijft gelden op een Mexicaans systeem.

De bestaande Spaanse vertalingen staan in `open-pdf-studio/js/i18n/locales/es/`.
Alleen afwijkende Mexicaanse teksten staan in
`open-pdf-studio/js/i18n/regional/es-MX.json`, met de namespaces als bovenste
sleutels. De keten is `es-MX` → `es` → `en`, ook na een taalwissel. Kopieer geen
volledige Spaanse namespace naar het regionale bestand. Voeg alleen bestaande
sleutels met een afwijkende tekst toe; nieuwe algemene sleutels horen nog
steeds in alle basistalen. De eerste woordkeuzes volgen de voorbeelden uit het
issue; aanvullende vakinhoudelijke vertalingen kunnen in hetzelfde bestand.

De actieve volledige code gaat naar de bestaande `Intl`-gebaseerde
maatnotatie. Met automatische decimalen geeft `es-MX` bij groepering
`1,234.50 m²` en zonder groepering `1234.50 m²`. `es` behoudt zijn eigen
kommadecimaal en groeperingsregels. Een expliciete voorkeur voor punt of komma
blijft voorrang houden. Getalinvoer accepteert zowel `1234.5` als `1,234.5`.
Dezelfde notatie geldt voor hoeveelheden en hun CSV-export; cellen met een
komma als groepsteken worden volgens CSV-regels aangehaald.

Regressies staan in `js/i18n/initial-language.test.mjs` (echte i18next-resources,
alle geërfde sleutels, laden na een taalwissel, maten, invoer en CSV). De
browsertest `scripts/test-spanish-mexico-browser.mjs` controleert systeemtaal,
taalkeuze, herstart, CSV-download en getalinvoer in het eigenschappenpaneel.
