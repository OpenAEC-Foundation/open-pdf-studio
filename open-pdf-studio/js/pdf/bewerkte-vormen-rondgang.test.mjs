// Vormen die als groep gedraaid en geschaald zijn (#1384, #1632), of waarvan
// een zijde, meer hoekpunten of het schaalkader versleept is (#1380, #1381,
// #1383): na opslaan met de echte saver en heropenen met de echte lader staan
// ze waar ze stonden, twee rondgangen lang, ook op een blad met /Rotate.
import test from 'node:test';
import assert from 'node:assert/strict';
import { leegBlad, opslaan } from './rondgang.testhulp.mjs';
import { laadMetBeelden as laad, pngDataUrl } from './stempel-rondgang.testhulp.mjs';
import { figuren, merkpunten, afwijking } from '../annotations/figuren.testhulp.mjs';

const { applyFiguur } = await import('../annotations/transforms.js');
const { groepsvak, groepMidden } = await import('../annotations/groepsvak.js');
const { verschuifZijde, verplaatsHoekpunten, schaalMetVak } = await import('../annotations/contour-bewerken.js');

const TOL = 0.06;

async function rondgang(modellen, rotatie, controle) {
  let bytes = await leegBlad({ rotatie });
  let huidig = modellen;
  for (let ronde = 1; ronde <= 2; ronde++) {
    bytes = await opslaan(bytes, huidig);
    huidig = await laad(bytes);
    controle(huidig, `ronde ${ronde}, /Rotate ${rotatie}`);
  }
}

const BEWEGINGEN = {
  'gedraaid over 37 graden': { hoek: 37 },
  'een kwartslag gedraaid': { hoek: 90 },
  'gehalveerd en gedraaid': { factor: 0.5, hoek: -70 },
  'vergroot': { factor: 1.25 },
};

for (const [wat, beweging] of Object.entries(BEWEGINGEN)) {
  for (const rotatie of [0, 90]) {
    test(`een groep van alle soorten, ${wat}, /Rotate ${rotatie}`, async () => {
      const f = figuren();
      f.afbeelding.imageData = pngDataUrl(60, 40);
      const modellen = Object.values(f);
      const t = { ...groepMidden(groepsvak(modellen)), ...beweging };
      for (const m of modellen) assert.equal(applyFiguur(m, t), true, m.id);
      const verwacht = modellen.map((m) => ({ id: m.id, type: m.type, punten: merkpunten(m), fontSize: m.fontSize }));
      await rondgang(modellen, rotatie, (na, ronde) => {
        const over = [...na], fouten = [];
        for (const v of verwacht) {
          if (v.type === 'spline') {
            // Een spline staat als gewone polylijn in het bestand: haar uiteinden
            // liggen op het eerste en laatste stuurpunt.
            const uiteinden = [v.punten[0], v.punten.at(-1)];
            const terug = over.find((m) => m.type === 'polyline'
              && afwijking([m.points[0], m.points.at(-1)], uiteinden) < TOL);
            if (terug) over.splice(over.indexOf(terug), 1);
            else fouten.push(`${v.id} kwam niet terug`);
            continue;
          }
          // De lader geeft nieuwe id's: zoek de best passende van de soort.
          const kandidaten = over.filter((m) => m.type === v.type)
            .map((m) => ({ m, d: afwijking(merkpunten(m), v.punten) })).sort((p, q) => p.d - q.d);
          if (!kandidaten.length) { fouten.push(`${v.id} kwam niet terug (wel: ${over.map((m) => m.type)})`); continue; }
          const [{ m, d }] = kandidaten;
          if (!(d < TOL)) fouten.push(`${v.id} ${d}: ${JSON.stringify(merkpunten(m))} i.p.v. ${JSON.stringify(v.punten)}`);
          if (v.fontSize && !(Math.abs(m.fontSize - v.fontSize) < TOL)) fouten.push(`${v.id}: tekstgrootte ${m.fontSize} i.p.v. ${v.fontSize}`);
          over.splice(over.indexOf(m), 1);
        }
        assert.deepEqual(fouten, [], ronde);
      });
    });
  }
}

for (const naam of ['veelhoek', 'vlak', 'meetvlak', 'kromme']) {
  test(`${naam}: een zijde, meer hoekpunten en het schaalkader`, async () => {
    const m = figuren()[naam];
    const stappen = [
      naam === 'kromme' ? null : verschuifZijde(m, 'edge_move_-1_1', 12, 5) || verschuifZijde(m, 'edge_move_0_1', 12, 5),
      (a) => verplaatsHoekpunten(a, ['polyline_node_0', 'polyline_node_1'], 7, -9),
      naam === 'kromme' ? null : (a) => schaalMetVak(a, 'vak_br', 30, 20, { vasteVerhouding: false }),
    ];
    const voor = merkpunten(m);
    for (const s of stappen) {
      const patch = typeof s === 'function' ? s(m) : s;
      if (patch) Object.assign(m, patch);
    }
    assert.ok(afwijking(merkpunten(m), voor) > 5, 'de vorm is veranderd');
    const verwacht = merkpunten(m);
    for (const rotatie of [0, 90]) {
      await rondgang([JSON.parse(JSON.stringify(m))], rotatie, (na, ronde) => {
        assert.equal(na.length, 1);
        assert.equal(na[0].type, m.type);
        const d = afwijking(merkpunten(na[0]), verwacht);
        assert.ok(d < TOL, `${ronde}: ${d}\n${JSON.stringify(merkpunten(na[0]))}\n${JSON.stringify(verwacht)}`);
      });
    }
  });
}
