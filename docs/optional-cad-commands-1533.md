# Optionele CAD-commando’s (#1533)

Onder **Voorkeuren → Sneltoetsen** kunnen de ingebouwde tweelettercommando’s
TR, EX, TX, TL, CS, MV, CO en RO worden ingeschakeld. De optie staat standaard
uit, ook wanneer een bestaande voorkeurenopslag de nieuwe instelling nog niet
bevat. Daardoor activeert T het tekstvak direct, zonder te wachten op een
mogelijke tweede letter. CO en RO zijn via deze commando’s weer bereikbaar
zodra de optie wordt ingeschakeld.

Met de optie aan blijft het bestaande gedrag behouden: T wacht maximaal
1200 ms op een tweede letter; TR activeert Trim. De opdrachten zelf en hun
wachttijd zijn niet veranderd. Eigen enkele sneltoetsen houden voorrang.

De optie geldt uitsluitend voor de ingebouwde CAD-commando’s. Toetsreeksen
uit de sneltoetsenlijst, zoals D L en een zelf ingestelde T T, blijven actief.
Een eigen reeks die met T begint, laat T dus nog steeds wachten. Opslaan
bewaart de instelling; Annuleren verwerpt de wijziging.

## Controle

De regressietests in `sneltoetsen-aanpasbaar.test.mjs` gebruiken de echte
keyboard-handler en sneltoetsregistratie met gecontroleerde timers. Voor de
fix falen de gevallen met ontbrekende en uitgeschakelde voorkeur; daarna
slagen die samen met het ingeschakelde geval, eigen reeksen en eigen enkele
toetsen.

`node scripts/test-optional-cad-chords-browser.mjs` controleert de echte
voorkeurendialoog en toetsenafhandeling in Chromium: standaard uit,
onmiddellijke T, TR na inschakelen, Annuleren, Opslaan, herladen en onafhankelijke
eigen reeksen. Deze test draait ook in Linux CI. Dit is browserbewijs;
kwalificatie in een geïnstalleerde Tauri-app blijft afzonderlijk nodig.
