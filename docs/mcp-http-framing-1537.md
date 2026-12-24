# MCP HTTP-framing onderzoeken (#1537)

De Windows-melding betreft zowel `initialize` als `tools/list`: het antwoord
adverteert `Transfer-Encoding: chunked`, maar begint direct met JSON. Dezelfde
melding treedt op bij HTTP/1.0. Dit is nog geen vastgestelde fout in de broncode.

De SHA256 van de gemelde `open-pdf-studio.exe` is
`d639e295e3ca9801117d9f60548411e7ae8321194fe0a253c462683c0aab1dae`.
Deze komt overeen met het uitgepakte programma uit de officiële nightly
2026.51.6-installer. De installer zelf heeft SHA256
`3f40ea45bb751e4ead445734e22d51eb1c443ff889aea40a005868602ee9f3cc`,
overeenkomstig de GitHub-assetmetadata. Het programma is hiervoor niet gestart.
De MCP-servercode van nightly `4659fcf762b18db3403b2566f9e308a2c2f17976`
is gelijk aan die van main `9a386bd5990603495cff19348881552c11bfc46f`.

## Controle

De native test `raw_json_responses_have_exact_framing_on_http10_and_http11`
gebruikt de echte MCP-route en catalogus op een willekeurige loopbackpoort.
Hij leest ruwe TCP-bytes, dus er is geen HTTP-client die chunkheaders kan
verwijderen. Hij controleert HTTP/1.0 en HTTP/1.1 voor initialisatie, de
catalogus, een onbekende methode, geweigerde Origin en een notificatie.
Status, UTF-8-byte-aantal, JSON-ID en lege notificatiebody worden gecontroleerd.
Gebufferde JSON-antwoorden moeten één passende Content-Length hebben en
geen Transfer-Encoding. Elke verbinding heeft een begrensde timeout en
`Connection: close`; de server stopt bij het verlaten van de test.

```sh
cargo +1.99.1 test --release --locked -p open-pdf-studio --lib mcp_server::http_notification_tests -- --nocapture
```

De CI voert deze bestaande tests plus de nieuwe bytecontrole nu uit op Linux
én Windows. Bouw eerst de PDFium-sidecar, zoals de CI doet. Er worden geen
gebruikersdocumenten geopend,
geen appinstellingen gewijzigd en geen productiepoorten gebruikt.

## Interpretatie

Een succesvolle CI-run sluit een probleem in het geïnstalleerde Windows-proces
niet uit: de test gebruikt geen GUI/AppHandle en draait op een schone runner.
Een fout toont precies welke HTTP-invariant wordt geschonden. De verandering
voegt onderzoek en dekking toe; zij wijzigt geen productieantwoord en claimt
niet dat #1537 is opgelost.

De eerdere losse Linux-proef gebruikte de directe dependencyversies van de
workspace, maar nieuwere indirecte HTTP-dependencies. De herhaalde proef
gebruikt de workspace-lockfile voor de volledige HTTP-stack en dezelfde
native testmodule. Appdiensten en catalogus zijn in die losse proef gestubd;
die uitkomst vervangt de volledige native CI-test niet.

## Buildvoorwaarden

Gebruik Rust 1.99.1, dezelfde versie als de CI. Rust 1.100 gebruikt een nieuwe
builddirectory-indeling die tauri-build 2.6.2 niet ondersteunt. Een lokale proef
met die nieuwere toolchain stopte daarom vóór de tests.

De eerste Windows-run van deze PR stopte eveneens vóór de tests: de volledige
library-testbinary linkte niet door onopgeloste Tesseract CRT-symbolen, waaronder
`__imp_fgets`. Tesseract bouwt met `/MD`; deze test gebruikt daarom dezelfde
expliciete dynamische CRT-instelling als de bestaande render-regression-workflow.
Die instelling en de afzonderlijke targetdirectory gelden alleen voor deze
Windows-teststap. De installer- en releasebuildconfiguratie blijft ongewijzigd.
Een geslaagde test met deze configuratie kwalificeert de geïnstalleerde binary
met de releaseconfiguratie niet.

De macOS-job `collaboration-native` faalde op dezelfde head in de bestaande
clipboard-overnametest (`clipboard frame unavailable`). Die job bevat de MCP
HTTP-test niet. Deze afzonderlijke fout blijft zichtbaar; er worden geen tests
overgeslagen of fouten genegeerd.

Na de CRT-aanpassing linkte de Windows-testbinary wel, maar Windows stopte bij
het laden met `0xc0000139` (`STATUS_ENTRYPOINT_NOT_FOUND`), nog vóór de testharness.
De repository heeft al een `test.manifest` voor WinRT API-set-doorverwijzing en
Common Controls v6; `build.rs` koppelt die alleen bij GNU-testbuilds. De MSVC
CI-stap bouwt de library-tests nu eerst zonder uitvoeren, vindt de exacte
executable via Cargo-JSON en voegt dat bestaande manifest met de Windows SDK
tool toe. Daarna voert hij dezelfde HTTP-tests uit en geeft iedere foutcode
door. Deze correctie is bevestigd: alle zes native MCP-tests slagen ook op
de Windows-runner op head `d9fc96395`.

De volledige native Linux-suite voor MCP HTTP slaagde met Rust 1.99.1:
6 tests, inclusief de echte catalogus van 133646 bytes, voor HTTP/1.0 en HTTP/1.1.
De nieuwe macOS collaboration-native-run slaagde eveneens. Dit bewijst nog
niet dat de HTTP-fout van de Windows-gebruiker is opgelost.

## Officiële Windows-release via TCP

De melder heeft op 19 december de volledige .NET TcpClient-uitwisseling
toegevoegd: issuecomment `7862781982` bij #1537. De aanvraag is 58 bytes JSON,
met een juiste Content-Length. De gemelde respons is 310 bytes: 131 bytes
headers, vier bytes scheiding en 175 bytes JSON. Chunkgroottes en de
afsluitende nulchunk ontbreken, terwijl Transfer-Encoding chunked vermeldt.
Het verschil met de eerdere 171-byte proef komt door `serverInfo.version`:
`0.1.0` bevat vier bytes minder dan `2026.51.7`. Het verklaart de framingfout niet.

De officiële 2026.51.7-installer heeft SHA256
`23cbb50adfa63780d49478da4306bb7c4a01010f0996b73a63023b4c83420a1e`.
Het zonder uitvoering uitgepakte programma heeft SHA256
`303490e926dc57c854cab185503b32090949ee19511198c1cf43151729b3ae13`:
precies de nieuwe hash van de melder. De release-tag verwijst naar main
`9a386bd5990603495cff19348881552c11bfc46f`. De portable zip heeft een andere
executablehash en wordt daarom niet als vervanging gebruikt.

De afzonderlijke workflow `mcp-release-wire.yml` downloadt de vaste officiële
installer, controleert de hash en pakt hem uit zonder de installer uit te
voeren. Op een tijdelijke Windows-runner start hij de exacte appbinary met
zijn eigen meegeleverde DLL's en een nieuw gegevens- en WebView2-profiel.
Hij gebruikt gewone GUI-initialisatie en test twee routes op aparte runners:
de bestaande CLI-opt-in, en de standaard ingeschakelde MCP-appinstelling.
Voor die tweede route start de app zonder MCP-vlag en met `OPS_ENABLE_MCP=0`.
De proef controleert in het app-log dat de server als `instelling` is gestart.
Beide routes draaien
zonder wijziging van releaseflags, DLL's of manifest. Portable modus voorkomt
installatie-acties en houdt de gegevens gescheiden. Dit blijft een verschil
met de geïnstalleerde gebruikersomgeving en kwalificeert de installer niet.

De proef weigert een bezette poort 9223, controleert dat de nieuwe app-PID de
listener bezit en verstuurt exact dezelfde aanvraag. Hij bewaart de ruwe
aanvraag en respons als artifacts, ook bij een framingfout of timeout. Hij
controleert status, JSON-ID, servernaam/-versie en zowel Content-Length als
eenvoudige chunked framing. Chunkextensies en trailers zijn geen onderdeel
van dit diagnostische formaat. Na afloop stopt alleen de zelf gestarte
procesboom. Deze proef vraagt geen documenten, tokens of beveiligingswijzigingen.

De zes Node-tests controleren de volledige gemelde foutrespons, geldige vaste
en chunked antwoorden, afgebroken/ambigue framing, TCP-pakketgrenzen en het
bewaren van een onvolledige opname bij timeout:

```sh
node --test open-pdf-studio/scripts/mcp-release-wire.test.mjs
```

De eerste CLI-proef met de officiële binary slaagde op head `af5feed0c`:
175 bytes JSON met Content-Length 175 en zonder Transfer-Encoding. Zie
https://github.com/OpenAEC-Foundation/open-pdf-studio/actions/runs/50461879843.
Er is nog geen productiecorrectie of oplossing van #1537.

De eerste proef voor de instellingsroute op `dcb282be1` wachtte onnodig op een
WebView2-debugverbinding en bereikte de TCP-opname niet. Het app-log toonde dat
de instellingsserver al actief was: nieuwe profielen hebben MCP standaard aan.
De proef gebruikt daarom nu die standaardroute rechtstreeks, zonder debugpoort.
Dit was een fout in de proefopstelling, geen waargenomen framingfout.

Beide routes slaagden vervolgens op head `3b788a107`, met de officiële binary
en Content-Length 175 zonder Transfer-Encoding:
https://github.com/OpenAEC-Foundation/open-pdf-studio/actions/runs/50462442424.

Na de herhaalde opname in issuecomment `7863551404` vergelijkt de proef ook de
clients binnen hetzelfde app-proces. Windows PowerShell start een .NET
`System.Net.Sockets.TcpClient`, schrijft dezelfde aanvraag en bewaart de ruwe
`NetworkStream`-bytes. De launcher controleert dat de aanvraag byte voor byte
gelijk is aan de Node-aanvraag, dat dezelfde PID de listener houdt, dat beide
antwoorden geldige framing hebben en dat de JSON-bytes gelijk zijn. Ook de
PowerShell-, CLR- en Windows-versies komen in het artifact. De capture heeft
een deadline en een maximale responsgrootte; bij fouten blijven gedeeltelijke
bytes bewaard en faalt de stap. Er worden geen uitvoeringsregels of andere
beveiligingsinstellingen veranderd. Code uit issuecomments wordt niet uitgevoerd.

Deze vergelijking verkleint het verschil tussen de testopstelling en de
melder. Een schone Windows-runner en een nieuw portable profiel blijven afwijken
van de geïnstalleerde Windows 11 Home-omgeving van de melder.


## Nieuwe opname van 2026.52.4

Issuecomment `8026240409` meldt dezelfde ontbrekende chunkgroottes in de
geïnstalleerde 2026.52.4-app, opgenomen met .NET TcpClient op 24 december.
De officiële x64-installer heeft SHA256
`e8742d7f8945877a3010b7917744a7bd310feea612f8b741d919072769cc110c`;
dit komt overeen met de GitHub-assetmetadata. Het zonder uitvoering uitgepakte
programma heeft SHA256
`d394a09c5a69a4af9b70e186f647de3303deb27f6d8e09556aec7c8655c1a9ec`,
precies de nieuwe hash van de melder. De release-tag verwijst naar
`ad123b0b3eed91615a9b24f0511cd2eb9cb095e3`.

De eerdere geslaagde releaseproeven waren vastgezet op **2026.51.7** en
kwalificeren deze nieuwe binary niet. De workflow, verwachte executablehash en
versiecontrole zijn nu vastgezet op **2026.52.4**. Beide bestaande opstartroutes
vergelijken opnieuw Node en .NET in hetzelfde proces; grenzen en artifacts
blijven behouden. De lokale parsertest verwerpt ook de nieuw gemelde headers
met de 175-byte JSON-body. Het betreft een reconstructie uit de gerapporteerde
tekst, geen nieuwe ruwe capture uit de gebruikersomgeving.

De schone Windows-runner en het nieuwe portable profiel blijven verschillen
van een geïnstalleerde Windows-app. Er is nog geen productiecorrectie of verklaring voor de omgevingsafhankelijkheid.


Beide 2026.52.4-proeven slaagden op head `8eded07cd7133f1d5fdfb8bf49ac92eaa5b6d385`:
https://github.com/OpenAEC-Foundation/open-pdf-studio/actions/runs/51553865376.
De gedownloade artifacts bevestigen voor CLI én instelling de exacte
executablehash hierboven, met Node én .NET: HTTP 200, Content-Length 175,
geen Transfer-Encoding en dezelfde JSON-body. Dat is nog steeds een schone
Windows-runner met een nieuw portable profiel. De nieuwe melding uit de
geïnstalleerde omgeving blijft dus onverklaard; deze geslaagde vergelijking
sluit de melding niet uit.
