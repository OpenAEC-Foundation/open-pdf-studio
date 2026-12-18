# Schaalverhouding in het eigenschappenpaneel (#1529)

Bij een geselecteerde meting accepteert het veld Schaal nu ook `1:500`,
`2:1000` en `1:53,42`. De verhouding is papier : werkelijkheid. De app
rekent die om naar de lengte-eenheid van iedere geselecteerde annotatie;
bij een oppervlakte is dat de lengte-eenheid achter de kwadraateenheid.
Een PDF-punt is 1/72 inch; bij een afwijkende `/UserUnit` telt de fysieke
grootte van de pagina-eenheid mee, per geselecteerde pagina. Een verhouding 1:500 betekent bijvoorbeeld
176,388888… millimeter per punt, of 0,176388888… meter per punt.

Een kaal getal blijft eenheden per punt betekenen. Leeg of nul volgt weer
de documentschaal. Een ongeldige verhouding laat de meting, undo en de
gewijzigdvlag intact en herstelt het invoerveld. Een fysieke verhouding in
pixels wordt geweigerd: pixels hebben hier geen vaste fysieke grootte.

De invoer gebruikt een gewoon tekstveld zodat de dubbele punt niet door
de numerieke invoerfilter wordt geblokkeerd. Het model bewaart nog steeds
uitsluitend de bestaande numerieke schaal; het PDF-bestandsformaat wijzigt
niet. De getalparser ondersteunt komma en punt. Bij een enkele selectie
wordt na bevestigen de omgerekende schaal getoond.

## Controle

De vier eerste nieuwe regressies in `vlak-maat.test.mjs` faalden vóór de fix.
De reeks controleert metrische/imperiale eenheden, gemengde selecties,
ongeldige invoer, undo/redo, afstand en omtrek. De browsertest
`scripts/test-measure-scale-ratio-browser.mjs` typt de dubbele punt in het
werkelijke veld, controleert het canvaslabel, weigert `1:0`, slaat op en
controleert PDF Contents, appearance en herberekening na heropenen. Deze
test draait ook in de Linux-CI.

De decimalenmelding in hetzelfde issue is eerder opgelost met PR #1480.
Lettergrootte en vrij verplaatsen van afzonderlijke zijdematen vallen
buiten deze wijziging en blijven open. De browsercontrole gebruikt de
werkelijke appmodules in Chromium; een geïnstalleerde Tauri-app is niet
handmatig gecontroleerd. De vereiste installerworkflow en CI-status staan
in de PR; er wordt geen release gepubliceerd.
