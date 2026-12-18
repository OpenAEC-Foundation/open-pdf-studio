# Windows: dubbelklikken blijft openen (#1525)

In v2026.51.4 meldt de gebruiker dat dubbelklikken op een PDF het venster
Samenvoegen opent; slepen naar de app opent het document normaal.

De Windows-installertest reproduceert een ontbrekende PDF-openopdracht na een
schone installatie. De oorzaak zit in het Handlebars-sjabloon: één backslash
vlak voor de expressie voor de ProgID ontsnapt die expressie. Daardoor schreef
NSIS onder `Software\Classes{{or association.name ext}}` in plaats van onder
`Software\Classes\OpenPDFStudio.pdf`. Een update kon de bestaande goede sleutel
van een oudere installer blijven gebruiken; een schone installatie had die niet.
De vijf registerpaden gebruiken nu de dubbele scheidingsteken-notatie die ook
voor de overige Windows-paden in het sjabloon wordt gebruikt.

Een reproductie met Handlebars 6.3.0, de versie in Tauri CLI 2.10.0, bevestigt
het verschil: vooraf blijven de expressies letterlijk in de gegenereerde
registerpaden staan; achteraf worden alle vijf paden correct ingevuld. De
nieuwe bronregressie faalt op de oorspronkelijke versie en slaagt na de fix.

De extra samenvoeg- en conversieacties onder `SystemFileAssociations` hadden
bovendien geen `NeverDefault`; ook de eigen registraties legden `open` niet
expliciet vast. De onderstaande begrenzing voorkomt een ongewenste standaardactie.
De volledige Explorer-situatie van de melder blijft een aparte Windows-controle.

De installer schrijft nu een lege `REG_SZ` met de naam `NeverDefault` bij elk
van de twintig extra werkwoorden en kiest `open` als standaardwerkwoord voor
de eigen ProgID en Applications-registratie. De opdracht voor `open` bevat
alleen het aangehaalde bestandspad; expliciet gekozen contextmenuacties houden
hun bestaande vlag. Dit gebeurt ook bij stille en passieve updates. Dezelfde
SHCTX-hive wordt gebruikt als voor de bestaande registratie. De bestaande
keuze van de standaard-PDF-app en Windows UserChoice worden niet aangepast.

Microsoft beschrijft de [selectie van het standaardwerkwoord](https://learn.microsoft.com/en-us/windows/win32/shell/context).
Het eigen [registratievoorbeeld van Microsoft](https://github.com/microsoft/Windows-classic-samples/blob/main/Samples/Win7Samples/winui/shell/appshellintegration/IdealPropertyHandler/RegisterExtension.cpp)
gebruikt `NeverDefault` als leeg tekenreeksattribuut van een werkwoord.

## Controle

De bronregressietests in `shell-acties-installer.test.mjs` falen
op de oorspronkelijke installer en slagen na de wijziging. Ze bewijzen de
registratie-instructies, niet het gedrag van Explorer.

De Windows-workflow `Printer and installer` controleert nu na een passieve
update, een stille update en een nieuwe installatie het echte register:

- beide eigen registraties kiezen `open` en geven uitsluitend de bestandsnaam mee;
- alle twintig extra werkwoorden hebben een leeg `NeverDefault` van type REG_SZ;
- de expliciete samenvoeg- en conversieopdrachten blijven correct aangehaald;
- verwijderen ruimt ook de werkwoorden met het nieuwe attribuut op.

De registerlezers sluiten hun handles in `finally` vóór verwijderen en opnieuw
installeren. Alleen deze opruiming verhielp de fout niet; de sjablooncorrectie
is noodzakelijk.

Deze test draait uitsluitend op de wegwerpomgeving van GitHub Actions.
De bestaande test dat een update de PDF-associatie bewaart blijft aanwezig.

Voor definitieve bevestiging van #1525 is een geïnstalleerde Windows-app nodig:
controleer na een update vanaf v2026.51.4 zowel met een gesloten als reeds
geopende app dat dubbelklikken één PDF normaal opent. Test daarna expliciet
Samenvoegen met twee PDF's, Samenvoegen hier en Converteren met een afbeelding,
en herhaal met een andere standaard-PDF-app. Controleer ook een installatie
per gebruiker; de huidige Windows-CI test de installatie voor alle gebruikers.
Zolang deze bevestiging en de vereiste installercontroles ontbreken blijft de
PR een concept. Er wordt geen release gepubliceerd.
