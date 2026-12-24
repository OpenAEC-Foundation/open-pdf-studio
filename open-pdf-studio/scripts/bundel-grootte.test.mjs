// Groottebewaking van de chunk die bij het opstarten laadt (#454). Leest de
// bouwuitvoer in dist/ als die er is en faalt wanneer de entry-chunk boven
// het budget groeit. Zonder bouwuitvoer, of met een bouw die ouder is dan de
// bronnen in js/ (een oude dist/ zegt niets over deze code), wordt de controle
// overgeslagen.
//
// Meten en zien wat er in de chunk zit: node scripts/meet-bundel.mjs
// (zie docs/performance/2026-11-07-opstartbundel.md). Groeit de chunk
// terecht, verhoog het budget dan bewust; vaak hoort een nieuwe functie
// achter een dynamische import() bij het eerste gebruik.

import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { meetBundel, opstartChunks, moduleNaam } from './meet-bundel.mjs';

const hier = path.dirname(fileURLToPath(import.meta.url));
const app = path.resolve(hier, '..');
const DIST = path.join(app, 'dist');

// Na #454 (tweede stap, 9-11-2026): desktop 4020 KiB, gehost 4037 KiB (gzip
// 1300/1305 KiB; KiB = 1024 bytes, Vite meldt kB van 1000 tekens). Eerste
// stap: 4532/4549 KiB. Het budget ligt daar net boven, voor beide bouwvormen.
// 17-11-2026: main stond op 4113 KiB (desktop); de oppervlakte-eenheid in
// meetlabels en de eerste-start-melding brengen dat op 4122 KiB, gehost 4139.
// 16-11-2026: desktop 4122 KiB. Erbij gekomen is interface die bij de start
// zichtbaar is (opslaanknop met menu, draaiknoppen in de statusbalk,
// afbreekpunten voor lintlabels, startgereedschap); de presentatieweergave
// laadt pas bij gebruik. Sinds 9-11 is de bundel 100 KiB gegroeid: wat
// niet bij de start nodig is, hoort in een eigen chunk.
// 17-11-2026, rondes 13 tot en met 15 samen: desktop 4116 KiB, gehost 4133 KiB
// (het eigen vectorpad is eruit, #1122).
// 18-11-2026, ronde 18: desktop 4149 KiB, gehost 4166 KiB. Erbij: het
// eenhedenstelsel, de tekststijl per gereedschap, de vertaalde wand-,
// betonbalk- en systeemrasterteksten (Engels zit in de opstartbundel).
// 18-11-2026, #1169: desktop 4180,2 KiB (gehost ongeveer 17 KiB meer). Erbij:
// krommen op een polylijn en een veelhoek. Tekenen, raken, snappen en de
// grepen hebben dat rekenwerk bij elke hertekening nodig, dus het kan niet
// achter een dynamische import.
// 18-11-2026, ronde 20 als geheel: gehost 4221,5 KiB (gzip 1370,6). Erbij: de
// scherpe uitsnede in de doorlopende weergave (#1163), die in het renderpad
// zelf zit, en het slepen op getalvelden (#1168).
// 23-11-2026, rondes 24 en 25: desktop gzip 1378,3 KiB. Erbij: de grootte en
// het verwijderen van telgroepen in het lint, de draaiende aanhaallijn van
// een toelichting (zit in het tekenpad), de marges bij afdrukken en twee
// aanroepen in de plugin-API. De rechtermuisknop en de presentatieweergave
// laden apart, na het starten.
// 27-11-2026, ronde 27: main stond al op 4241,0 KiB desktop (gzip 1382,8),
// gehost ongeveer 17 KiB meer, dus boven het budget; deze test draait niet in
// de CI, waardoor dat niet opviel. De ronde zelf brengt 4,7 KiB mee (gzip
// 1,8), gehost 4263,0 KiB (gzip 1390,8): het behoud van eenheden bij omtrek en oppervlakte,
// de omhullende van toelichtingslijnen en de gedeelde paginabronnen bij
// opslaan, die alle in het laad-, teken- of opslagpad zitten.
// 21-12-2026, rondes 44 en 45 met de EPUB-lezer: desktop 4273,1 KiB (gzip
// 1383,6, binnen het budget). Erbij: sub- en superscript in het tekenpad van
// tekst, de instelbare zoomstap van het muiswiel, streeppatronen van
// geïmporteerde lijnen, de stapgrootte van getalvelden en het doorsturen van
// een EPUB naar zijn eigen lezer bij openen, opslaan en sluiten. De lezer zelf,
// de omzetting en de vensters laden apart.
// 22-12-2026, ronde 46: gzip 1395,8 KiB; main stond al op ongeveer 1392,9.
// Erbij: punten ongedaan maken tijdens het tekenen, de gedeelde lijst van
// documenttypen en het herstel van meetteksten, labels en wolken bij het laden.
// 24-12-2026, eigen inrichting van de interface (#1395, #1612, #1615, #1616):
// desktop 4298,6 KiB; daarvoor 4284,3. Erbij: het inklappen van lintgroepen, de
// eigen lijst van het tekenpalet en de keuze van paneeltabbladen, die bij de
// start al getekend worden. Het venster en de lijst met lintknoppen laden apart.
// 24-12-2026, round 48: desktop 4315,5 KiB (gzip 1415,8); main was 4284 (1397).
// Added: moving edges, vertices and whole selections, stored appearances of
// other programs, menu shortcuts and the arrangement of ribbon and panels, all
// needed for the first draw or the first drag. The split view and the symbol
// palette (50 KiB) now load on use to make room.
export const BUDGET_KB = 4320;
export const BUDGET_GZIP_KB = 1420;

/** Het pad (relatief aan dist/) van het module-script in index.html. */
export function entryUitIndex(html) {
  for (const m of html.matchAll(/<script\b[^>]*>/gi)) {
    const tag = m[0];
    if (!/\btype=["']module["']/i.test(tag)) continue;
    const src = tag.match(/\bsrc=["']([^"']+)["']/i)?.[1];
    if (src && /\.m?js(\?|$)/.test(src)) return src.replace(/^\.?\//, '').replace(/\?.*$/, '');
  }
  return null;
}

/** De jongste wijzigingstijd onder een map (alleen bronbestanden). */
function jongsteBron(map) {
  let jongst = 0;
  const rij = [map];
  while (rij.length) {
    const d = rij.pop();
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const p = path.join(d, e.name);
      if (e.isDirectory()) rij.push(p);
      else if (/\.(m?js|jsx|ts|tsx|json|css)$/.test(e.name) && !/\.test\./.test(e.name)) {
        jongst = Math.max(jongst, fs.statSync(p).mtimeMs);
      }
    }
  }
  return jongst;
}

function bouwStatus() {
  const index = path.join(DIST, 'index.html');
  if (!fs.existsSync(index)) return { overslaan: 'geen bouwuitvoer (dist/index.html); draai eerst npx vite build' };
  const bouwTijd = fs.statSync(index).mtimeMs;
  if (jongsteBron(path.join(app, 'js')) > bouwTijd) return { overslaan: 'dist/ is ouder dan de bronnen in js/; bouw opnieuw om te meten' };
  const entry = entryUitIndex(fs.readFileSync(index, 'utf8'));
  if (!entry) return { overslaan: 'geen module-script in dist/index.html' };
  const bestand = path.join(DIST, entry);
  if (!fs.existsSync(bestand)) return { overslaan: `entry-chunk ${entry} ontbreekt in dist/` };
  return { entry, bestand };
}

test('entryUitIndex vindt het module-script van de desktop- en de gehoste bouw', () => {
  assert.equal(entryUitIndex('<script type="module" crossorigin src="./assets/index-AbC.js"></script>'), 'assets/index-AbC.js');
  assert.equal(entryUitIndex([
    '<script src="/opds-vooraf.js" integrity="sha384-x"></script>',
    '<script type="module" src="/assets/index-B__psz8v.js" integrity="sha384-y" crossorigin="anonymous"></script>',
  ].join('\n')), 'assets/index-B__psz8v.js');
  assert.equal(entryUitIndex('<script src="los.js"></script>'), null);
});

test('meet-bundel telt modules per chunk en volgt de statische imports van de entry', () => {
  const chunks = meetBundel({
    'assets/index.js': { type: 'chunk', fileName: 'assets/index.js', isEntry: true, code: 'abcdef', imports: ['assets/gedeeld.js'],
      modules: { [path.join(app, 'js/main.js')]: { renderedLength: 4 }, '\0virtueel': { renderedLength: 0 } } },
    'assets/gedeeld.js': { type: 'chunk', fileName: 'assets/gedeeld.js', code: 'ab', imports: [], modules: {} },
    'assets/dialoog.js': { type: 'chunk', fileName: 'assets/dialoog.js', isDynamicEntry: true, code: 'abc', imports: ['assets/gedeeld.js'], modules: {} },
    'styles.css': { type: 'asset', fileName: 'styles.css' },
  });
  assert.deepEqual(chunks.map((c) => c.bestand), ['assets/index.js', 'assets/dialoog.js', 'assets/gedeeld.js']);
  assert.deepEqual(chunks[0].modules, [{ id: 'js/main.js', bytes: 4 }]);
  assert.deepEqual(opstartChunks(chunks).map((c) => c.bestand).sort(), ['assets/gedeeld.js', 'assets/index.js']);
  assert.equal(moduleNaam('C:\\x\\node_modules\\pdf-lib\\es\\index.js'), 'npm:pdf-lib/es/index.js');
});

const status = bouwStatus();

test('de entry-chunk blijft binnen het budget', { skip: status.overslaan }, () => {
  const code = fs.readFileSync(status.bestand);
  const kb = code.length / 1024;
  const gzipKb = zlib.gzipSync(code).length / 1024;
  assert.ok(kb <= BUDGET_KB,
    `${status.entry} is ${kb.toFixed(1)} KiB, budget ${BUDGET_KB} KiB. Zie node scripts/meet-bundel.mjs voor de grootste modules.`);
  assert.ok(gzipKb <= BUDGET_GZIP_KB,
    `${status.entry} is gzip ${gzipKb.toFixed(1)} KiB, budget ${BUDGET_GZIP_KB} KiB.`);
});
