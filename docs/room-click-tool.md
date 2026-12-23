# Ruimte met één klik

Kies **Tekenen → Ruimte** (ook beschikbaar als lintopdracht voor een eigen
sneltoets). Stel eerst de meetschaal in en klik binnen een gesloten wandcontour.
De app maakt een netto meetvlak langs de binnenzijden en een ruimtetag met twee
decimalen. Het meetvlak staat achter de wanden en telt mee in de hoeveelhedenstaat.
Een tweede klik in dezelfde ruimte hergebruikt het vlak en de tag.

Een wandbewerking werkt het vlak, de tag en de meetwaarde bij zodra de bewerking
wordt vastgelegd. De wandwijziging en de gevolgde ruimte vormen één undo-stap.
Naam, nummer en een handmatig verschoven tag blijven behouden.

Een ruimte is wat op het blad gesloten is: elk gat in de samengevoegde wandbanden.
De locatielijn, tekenrichting en wanddikte maken niet uit; wanden mogen elkaar
kruisen of op het vlak van een andere wand eindigen, en een los wandstuk of eiland
in de ruimte gaat van de oppervlakte af. Twee in elkaars verlengde getekende
wandstukken met een opening van 100 mm tot 3 m worden overbrugd; een kleiner gat
is een tekenfout.

Sluit niets om het klikpunt, dan noemt de statusbalk de reden en markeert de app
de opening (met de maat in mm) of de losse wandeinden. De markering verdwijnt
zodra de wanden veranderen. Gebogen wanden bestaan niet.

Wanneer het oorspronkelijke klikpunt na een wandbewerking buiten elke herkende
ruimte valt, houdt het vlak zijn laatst bekende vorm. De berekening gebruikt één
geometrieschaal per pagina (op het midden van de wanden); plattegronden met
verschillende schalen op één pagina zijn hiervoor nog niet gekwalificeerd.
Dit is netto vloeroppervlakte; bruto-oppervlakte en NEN 2580 worden niet berekend.

## Controle

`node --test js/plattegrond/ruimte-bewerken.test.mjs` controleert onder meer een
netto ruimte van 4 × 3 m, hoeveelheden, dubbele klikken, ongeldige klikken,
metrische/imperiale schaal en omkeerbare wandwijzigingen.

`node scripts/test-room-tool-browser.mjs` gebruikt de echte lintknop en een
pointerklik in het PDF-canvas. Het scenario controleert 12,00 m², vergroten naar
15,00 m², dikte wijzigen, undo/redo en afbreken bij tabwissel of herladen. Dit
scenario draait ook in de Linux-CI.

Nieuwe teksten zijn Nederlands en Engels; de overige talen gebruiken voorlopig
Engelse teksten met aanwezige vertaalsleutels.
