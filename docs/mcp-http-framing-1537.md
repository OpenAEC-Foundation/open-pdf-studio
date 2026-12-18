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
door. Deze correctie moet nog op de Windows-runner worden bevestigd.

De volledige native Linux-suite voor MCP HTTP slaagde met Rust 1.99.1:
6 tests, inclusief de echte catalogus van 133646 bytes, voor HTTP/1.0 en HTTP/1.1.
De nieuwe macOS collaboration-native-run slaagde eveneens. Dit bewijst nog
niet dat de HTTP-fout van de Windows-gebruiker is opgelost.
