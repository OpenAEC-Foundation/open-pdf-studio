# Updater-sleutels: twee sleutels naast elkaar

Elke update is ondertekend met een privésleutel; de app controleert de
handtekening met de bijbehorende publieke sleutel. De app vertrouwt twee
plekken:

- `open-pdf-studio/src-tauri/tauri.conf.json`, `plugins.updater.pubkey`: de
  hoofdsleutel;
- `open-pdf-studio/src-tauri/updater-trusted-keys.json`, `keys`: extra
  publieke sleutels (mag leeg zijn).

Bij een updatecontrole kijkt de app welk sleutelkenmerk in de handtekening
staat en kiest de vertrouwde sleutel die daarbij hoort
(`src-tauri/src/updater_sleutels.rs`). Met die sleutel controleert de
updater-bibliotheek daarna de download. Het kenmerk bepaalt alleen wélke
sleutel gebruikt wordt; een vervalst kenmerk kiest een sleutel waar de echte
controle vervolgens op stukloopt. Een update met een onbekende sleutel wordt
vóór het downloaden geweigerd, en de gebruiker krijgt de melding dat hij de
installer zelf moet ophalen.

## Overstappen op een nieuwe sleutel

1. Maak de nieuwe sleutel (`npx tauri signer generate`) met een wachtwoord dat
   nergens in de repository staat. Bewaar het sleutelbestand en het wachtwoord
   ook buiten GitHub, in een wachtwoordkluis.
2. Zet de nieuwe **publieke** sleutel in `updater-trusted-keys.json`:
   `{ "keys": ["<inhoud van het .pub-bestand>"] }`.
3. Breng een versie uit, nog ondertekend met de oude sleutel. Vanaf deze
   versie vertrouwt een installatie beide sleutels.
4. Wacht tot de meeste installaties die versie (of een latere) hebben. Hoe
   langer, hoe minder gebruikers hun installer zelf moeten ophalen.
5. Vervang de geheimen `TAURI_SIGNING_PRIVATE_KEY` en
   `TAURI_SIGNING_PRIVATE_KEY_PASSWORD` door de nieuwe sleutel en het nieuwe
   wachtwoord. Releases zijn vanaf nu met de nieuwe sleutel ondertekend.
6. Maanden later: zet de nieuwe publieke sleutel in `tauri.conf.json` en maak
   `updater-trusted-keys.json` weer leeg. Daarmee vertrouwt de app de oude
   sleutel niet meer.

Een installatie van vóór stap 3 kent alleen de oude sleutel. Werkt die pas
bij na stap 5, dan weigert hij de update en moet de gebruiker de installer
downloaden. Die oude versies tonen daar geen aparte melding voor.

## Controles

- `cargo test --manifest-path open-pdf-studio/scripts/updater-native-tests/Cargo.toml`:
  de sleutelkeuze, ook dat elke regel in `updater-trusted-keys.json` een
  echte publieke sleutel is. Draait in de CI.
- `js/ui/chrome/update-sleutel.test.mjs`: de melding en dat de app de
  vertrouwde controle gebruikt.
- Proef met wegwerpsleutels: in een debug-build wijzen
  `OPDS_UPDATER_PROEF_ENDPOINT` (een lokale feed) en
  `OPDS_UPDATER_PROEF_SLEUTELS` (publieke sleutels, door komma's gescheiden)
  de controle naar een eigen feed. Een release-build kent die omweg niet.
