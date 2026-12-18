# Collecties in de werkkist

Selecteer meerdere markeringen op één pagina en kies in het contextmenu
**Save to Tool Set**. Het item komt in de geselecteerde werkkist (of de eerste;
zonder werkkist maakt de app er één aan). In het paneel kunt u de naam wijzigen
met F2 en het item met **Move to…** naar een andere werkkist verplaatsen.

Een enkele geselecteerde markering blijft een stijlitem. Een selectie of een
bestaande collectie wordt één item met een miniatuur en afzonderlijke bewerkbare
leden. Klik op het item en daarna op de pagina om te plaatsen; u kunt ook het
item vanuit het paneel op de pagina slepen. Escape of een ander gereedschap
beëindigt het plaatsen. Elke plaatsing krijgt een eigen groepsidentiteit en
één undo-stap. De bestaande Create/Explode-functie werkt op de geplaatste groep.
Een tekstvak blijft via dubbelklikken bewerkbaar.

De opgeslagen afmetingen in paginapunten blijven behouden, ook wanneer de
meetschaal van een andere tekening afwijkt. Een kopie bewerken verandert het
opgeslagen item of eerdere kopieën niet. Afbeeldingen worden ingesloten; het
bronbestand hoeft niet open te blijven. De gewone PDF-opslag bewaart de losse
markeringen en hun groepsmetadata (`OPS_Collection`). Andere PDF-lezers kunnen de losse
markeringen weergeven.

De eerste versie ondersteunt rechthoeken, cirkels, lijnen/pijlen, polylijnen,
polygonen, wolken, gevulde vlakken, tekstvakken, callouts, opmerkingen,
vrijehandstreken, afbeeldingen en gewone afbeelding-/tekststempels. Dynamische
stempels en gespecialiseerde meet-/parametrische objecten zijn geen ondersteunde
collectieleden. Een niet-ondersteunde selectie wordt niet gedeeltelijk bewaard.
Maximaal 200 leden en 3,5 MiB gegevens per item; het bestaande maximum voor een
uitwisselingsbestand blijft 4 MiB. Bij grote afbeeldingen kan browseropslag
minder ruimte bieden dan de desktopcatalogus.

Een `.opdstools`-bestand met een collectie gebruikt formaatversie 3, zodat een
oude app het expliciet weigert. Stijlitems zonder collecties blijven versie 1
(één werkkist) of 2 (bundel). Importeer collecties met een versie die dit formaat
ondersteunt. Export/import neemt miniatuur, tekst, geometrie en afbeeldingbytes
mee; bron-ID's, paginanummers, reacties en documentverwijzingen gaan niet mee.
Gedeelde bestanden kunnen via de bestaande importdialoog worden ingelezen.

Groepskaders, gezamenlijke schaal-/rotatiegrepen en geneste groepen blijven de
bestaande gezamenlijke ontwerpvragen in #1396/#1384. Een opgeslagen item vervangen
vanuit een selectie en automatisch schalen op meetschaal horen niet bij deze
vaste-afmetingenplaatsing.
