# Focus in het overloopmenu van het lint — vervolg op #1579

De breedtecorrectie uit #1580 is opgenomen in 2026.52.1. De reporter meldt
nog steeds invoerproblemen in browser en Windows. Deze vervolgfix behandelt
een afzonderlijk reproduceerbaar geval: een percentageveld in het menu
**Meer** van het lint verliest focus tijdens het typen.

## Oorzaak en wijziging

`AdaptiveGroups` verplaatst bestaande groepen tussen het lint en het
uitklapmenu. De `MutationObserver` op de inline-container zag ook die eigen
verplaatsingen als een reden om opnieuw te meten. De meting verplaatste de
groepen opnieuw, wat weer een meting veroorzaakte. Daardoor verloor een
actief invoerveld zijn focus, hoewel Solid dezelfde elementen behield.

De observer vergelijkt nu de opgeloste groepen met de laatst gemeten
identiteiten en volgorde. Alleen een werkelijke wijziging van die lijst
vraagt een nieuwe meting aan. Venstermaat, interfaceschaal en geladen
lettertypen behouden hun bestaande meetpaden.

## Regressie en controle

Op upstream `c5c70155c76424a69f945b965aae30f4a1f0ccc0` faalt echte
keyboardinvoer in het overloopmenu: na dubbelklikken, alles selecteren en
`25` typen blijft het veld op `100`. Met de observercorrectie slagen:

- 16 overloopgevallen: lijn- en vuldekking, `25` en `100`, normaal lint en
  één regel, interfaceschaal 100% en 150%.
- De bestaande 48 invoer-/leesbaarheidsgevallen in brede linten op
  interfaceschaal 100%, 125% en 150%, plus sliders, stapknoppen, grenzen,
  undo/redo en meervoudige selectie.

De viewport groeit mee met de interfaceschaal om dezelfde logische
lintbreedte te testen. Er wordt in het tekstgedeelte links van de gedeelde
stapknoppen geklikt; de browsertest blijft echte muis- en toetsenbordevents
gebruiken. De test staat ook in de Linux-CI.

## Grenzen

Chromium op Linux is geen kwalificatie van de geïnstalleerde Windows-app.
Dit bevestigt het focusprobleem in het overloopmenu; het bewijst niet dat
alle omstandigheden van de reporter hiermee zijn opgelost. Laat #1579 open
voor een nieuwe browser-/Windows-retest. Een aanvullende proef met een vaste viewport van 900 px en 150%
bediening kon het tekstveld niet betrouwbaar aanklikken. Die combinatie
is niet gekwalificeerd; de plaatsing van het uitklapmenu is niet gewijzigd.
