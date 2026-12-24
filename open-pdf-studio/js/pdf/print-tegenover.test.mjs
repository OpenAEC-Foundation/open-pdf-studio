// Tegenoverliggende pagina's (#1586): twee opeenvolgende pagina's naast elkaar
// op één vel op ware grootte, zonder tussenruimte; kaft, losse laatste pagina,
// rug rechts, gemengde maten, te klein papier. Het voorbeeld en de afdruk
// gebruiken dezelfde regels (tegenoverVellen, tegenoverIndeling).

import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import test from 'node:test';
import { PDFDocument, StandardFonts, PDFName, PDFDict, PDFRawStream, decodePDFRawStream } from 'pdf-lib';

import {
  TEGENOVER, isTegenover, tegenoverVellen, tegenoverIndeling, tegenoverFormaat, voorbeeldTegenover, maakTegenover,
} from './print-tegenover.js';
import { bronKeuzes } from './print-meerperblad.js';
import { herstelPrintInstellingen, printModus, naarModus, PRINT_KEUZES } from '../solid/stores/print-instellingen.js';

const PT = 72 / 25.4;
const mm = (breedte, hoogte) => ({ breedte: breedte * PT, hoogte: hoogte * PT });
const pagina = (b, h) => ({ breedtePt: b * PT, hoogtePt: h * PT });
const A4 = mm(210, 297);
const A3_VEL = { breedteMm: 297, hoogteMm: 420 };
const A4_VEL = { breedteMm: 210, hoogteMm: 297 };
const bijna = (a, b, tekst = '') => assert.ok(Math.abs(a - b) < 1e-6, `${tekst} ${a} != ${b}`);
const nummers = (vellen) => vellen.map((v) => v.map((i) => (i === null ? 0 : i + 1)));

test('paren: zonder kaft 1-2, 3-4; met kaft 1 alleen rechts en dan 2-3, 4-5', () => {
  assert.deepEqual(nummers(tegenoverVellen(4)), [[1, 2], [3, 4]]);
  assert.deepEqual(nummers(tegenoverVellen(5)), [[1, 2], [3, 4], [5, 0]]);
  assert.deepEqual(nummers(tegenoverVellen(5, { kaft: true })), [[0, 1], [2, 3], [4, 5]]);
  assert.deepEqual(nummers(tegenoverVellen(4, { kaft: true })), [[0, 1], [2, 3], [4, 0]]);
  assert.deepEqual(nummers(tegenoverVellen(1, { kaft: true })), [[0, 1]]);
  assert.deepEqual(tegenoverVellen(0, { kaft: true }), []);
});

test('rug rechts spiegelt elk vel; omgekeerde volgorde draait de vellen om, niet de paren', () => {
  assert.deepEqual(nummers(tegenoverVellen(4, { kaft: true, binding: 'right' })), [[1, 0], [3, 2], [0, 4]]);
  assert.deepEqual(nummers(tegenoverVellen(4, { kaft: true, omgekeerd: true })), [[4, 0], [2, 3], [0, 1]]);
});

test('zonder papier is het vel precies het paar: 2 x A4 staand = A3 liggend, op 100 %', () => {
  const v = tegenoverIndeling({ maten: [A4, A4] });
  bijna(v.bladB, 420 * PT);
  bijna(v.bladH, 297 * PT);
  assert.equal(v.schaal, 1);
  const [l, r] = v.cellen;
  bijna(l.x, 0);
  bijna(l.y, 0);
  bijna(l.x + l.breedte, r.x, 'geen tussenruimte');
  bijna(r.x + r.breedte, v.bladB);
});

test('een kaft staat op de rechterhelft van een even groot vel, een losse laatste pagina links', () => {
  const kaft = tegenoverIndeling({ maten: [null, A4] });
  bijna(kaft.bladB, 420 * PT);
  bijna(kaft.cellen[0].x, 210 * PT);
  assert.equal(kaft.cellen[0].k, 1);
  const laatste = tegenoverIndeling({ maten: [A4, null] });
  bijna(laatste.bladB, 420 * PT);
  bijna(laatste.cellen[0].x, 0);
  assert.equal(tegenoverIndeling({ maten: [null, null] }), null);
});

test('gemengde maten: elke pagina op ware grootte tegen de rug, de kleinste verticaal gecentreerd', () => {
  const v = tegenoverIndeling({ maten: [A4, mm(148, 210)] });
  bijna(v.bladB, 358 * PT);
  bijna(v.bladH, 297 * PT);
  assert.equal(v.schaal, 1);
  bijna(v.cellen[1].x, 210 * PT);
  bijna(v.cellen[1].y, (297 - 210) / 2 * PT);
});

test('gekozen papier: 100 % als het past, in de stand die past, gecentreerd', () => {
  const a3 = tegenoverIndeling({ maten: [A4, A4], papier: A3_VEL });
  assert.equal(a3.schaal, 1);
  bijna(a3.bladB, 420 * PT);
  bijna(a3.cellen[0].x, 0);
  // Een marge van de printer verkleint niet: het paar past op het vel.
  const rand = { links: 5, boven: 5, rechts: 5, onder: 5 };
  const metRand = { ...A3_VEL, bedrukbaar: { staand: rand, liggend: rand } };
  assert.equal(tegenoverIndeling({ maten: [A4, A4], papier: metRand }).schaal, 1);
  const a2 = tegenoverIndeling({ maten: [A4, A4], papier: { breedteMm: 420, hoogteMm: 594 } });
  assert.equal(a2.schaal, 1);
  bijna(a2.bladB, 594 * PT);
  bijna(a2.rug, 297 * PT);
  // Twee liggende A4's (594 x 210) op A2: alleen liggend past dat.
  const breed = tegenoverIndeling({ maten: [mm(297, 210), mm(297, 210)], papier: { breedteMm: 420, hoogteMm: 594 } });
  assert.equal(breed.schaal, 1);
  bijna(breed.bladB, 594 * PT);
});

test('afgeronde papiermaten kosten geen 100 %: twee Letter-pagina\'s op Tabloid', () => {
  const letter = { breedte: 612, hoogte: 792 };
  assert.equal(tegenoverIndeling({ maten: [letter, letter], papier: { breedteMm: 279, hoogteMm: 432 } }).schaal, 1);
});

test('te klein papier: verkleind tot het bedrukbare gebied, nog steeds zonder tussenruimte', () => {
  const kaal = tegenoverIndeling({ maten: [A4, A4], papier: A4_VEL });
  bijna(kaal.schaal, 210 / 297);
  bijna(kaal.cellen[0].x + kaal.cellen[0].breedte, kaal.cellen[1].x);
  const rand = { links: 5, boven: 5, rechts: 5, onder: 5 };
  const met = tegenoverIndeling({ maten: [A4, A4], papier: { ...A4_VEL, bedrukbaar: { staand: rand, liggend: rand } } });
  // De hoogte is hier de krapste: 210 - 2 x 5 mm voor 297 mm.
  bijna(met.schaal, 200 / 297);
  bijna(met.cellen[0].y, 5 * PT);
});

test('het papier dat gevraagd wordt: het formaat van het paar dat het vaakst voorkomt', () => {
  const a4 = pagina(210, 297);
  assert.equal(tegenoverFormaat([a4, a4, a4]), 'a3');
  assert.equal(tegenoverFormaat([{ breedtePt: 595, hoogtePt: 842 }, { breedtePt: 595, hoogtePt: 842 }]), 'a3');
  assert.equal(tegenoverFormaat([pagina(148, 210), pagina(148, 210)]), 'a4');
  assert.equal(tegenoverFormaat([{ breedtePt: 612, hoogtePt: 792 }]), 'tabloid');
  assert.equal(tegenoverFormaat([a4, a4, a4, pagina(420, 297), a4, a4]), 'a3');
  assert.equal(tegenoverFormaat([pagina(297, 210), pagina(297, 210)]), null);
  assert.equal(tegenoverFormaat([]), null);
});

test('voorbeeld: verkleind en buiten het bedrukbare gebied worden gemeld', () => {
  const paginas = [pagina(210, 297), pagina(210, 297)];
  const eigen = voorbeeldTegenover({ keuzes: { papier: 'pagina' }, paginas });
  assert.equal(eigen.bekend, true);
  assert.equal(eigen.vel.orientatie, 'landscape');
  bijna(eigen.vel.breedteMm, 420);
  bijna(eigen.schaal, 1);
  bijna(eigen.vouw, 210);
  assert.equal(eigen.verkleind || eigen.buitenBedrukbaar, false);
  const rand = { links: 5, boven: 5, rechts: 5, onder: 5 };
  const bedrukbaar = { staand: rand, liggend: rand };
  const a3 = voorbeeldTegenover({ keuzes: { papier: { ...A3_VEL, bedrukbaar } }, paginas });
  assert.equal(a3.verkleind, false);
  assert.equal(a3.buitenBedrukbaar, true);
  const a4 = voorbeeldTegenover({ keuzes: { papier: { ...A4_VEL, bedrukbaar } }, paginas });
  assert.equal(a4.verkleind, true);
  assert.equal(a4.buitenBedrukbaar, false);
  assert.equal(voorbeeldTegenover({ keuzes: { papier: null }, paginas }).bekend, false);
});

// --- De PDF zelf ---------------------------------------------------------------

async function bronPdf(maten) {
  const pdf = await PDFDocument.create();
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  maten.forEach((m, i) => {
    pdf.addPage([m.breedte, m.hoogte]).drawText(`${i + 1}`, { x: 40, y: 40, size: 24, font });
  });
  return pdf;
}

function streamTekst(stream) {
  const bytes = stream instanceof PDFRawStream ? decodePDFRawStream(stream).decode() : stream.getUnencodedContents();
  return Buffer.from(bytes).toString('latin1');
}

/** Per blad de maat en per geplaatste pagina haar nummer, plek en schaal. */
function lees(pdf) {
  const { context } = pdf;
  return pdf.getPages().map((page) => {
    const xobjects = page.node.Resources().lookup(PDFName.of('XObject'), PDFDict);
    const inhoud = page.node.Contents();
    const stromen = typeof inhoud.asArray === 'function' ? inhoud.asArray().map((r) => context.lookup(r)) : [inhoud];
    const tekst = stromen.map(streamTekst).join('\n');
    const plekken = [];
    // drawPage: verplaatsen, draaien (0), schalen en scheeftrekken (0), dan Do.
    const re = /1 0 0 1 ([-\d.]+) ([-\d.]+) cm([\s\S]*?)\/(\S+) Do/g;
    let m;
    while ((m = re.exec(tekst))) {
      const schalen = [...m[3].matchAll(/([\d.]+) 0 0 ([\d.]+) 0 0 cm/g)];
      const maal = (k) => schalen.reduce((p, s) => p * Number(s[k]), 1);
      const hex = /<([0-9A-Fa-f]+)> Tj/.exec(streamTekst(context.lookup(xobjects.get(PDFName.of(m[4])))))[1];
      plekken.push({
        nr: Number(Buffer.from(hex, 'hex').toString('latin1')), x: Number(m[1]), y: Number(m[2]), sx: maal(1), sy: maal(2),
      });
    }
    return { ...page.getSize(), plekken };
  });
}

const bouw = async (maten, opties) => lees(await PDFDocument.load(await (await maakTegenover(await bronPdf(maten), opties)).save()));

test('maakTegenover: 5 A4-pagina\'s met kaft worden 3 vellen A3 op schaal 1, geen tussenruimte', async () => {
  const bladen = await bouw(Array(5).fill(A4), { kaft: true });
  assert.equal(bladen.length, 3);
  for (const b of bladen) {
    bijna(b.width, 420 * PT);
    bijna(b.height, 297 * PT);
    for (const p of b.plekken) {
      bijna(p.sx, 1);
      bijna(p.sy, 1);
      bijna(p.y, 0);
    }
  }
  assert.deepEqual(bladen.map((b) => b.plekken.map((p) => [p.nr, Math.round(p.x / PT)])), [
    [[1, 210]], [[2, 0], [3, 210]], [[4, 0], [5, 210]],
  ]);
});

test('maakTegenover: elk vel de maat van zijn paar, en gelijk aan het voorbeeld', async () => {
  const maten = [A4, A4, mm(297, 210), mm(148, 210)];
  const bladen = await bouw(maten, {});
  assert.deepEqual(bladen.map((b) => [Math.round(b.width / PT), Math.round(b.height / PT)]), [[420, 297], [445, 210]]);
  for (const [papier, vel] of [['pagina', null], [A4_VEL, A4_VEL]]) {
    const afdruk = await bouw(maten, { papier: vel });
    tegenoverVellen(4).forEach((paar, n) => {
      const v = voorbeeldTegenover({
        keuzes: { papier }, paginas: paar.map((i) => ({ breedtePt: maten[i].breedte, hoogtePt: maten[i].hoogte })),
      });
      assert.ok(Math.abs(v.vel.breedteMm * PT - afdruk[n].width) < 1e-3);
      v.cellen.forEach((c, k) => {
        const p = afdruk[n].plekken[k];
        assert.ok(Math.abs(c.opVel.x * PT - p.x) < 1e-3, `x ${c.opVel.x * PT} ${p.x}`);
        assert.ok(Math.abs((v.vel.hoogteMm - c.opVel.y - c.opVel.hoogte) * PT - p.y) < 1e-3);
        assert.ok(Math.abs(c.schaal - p.sx) < 1e-6);
      });
    });
  }
});

test('de printpagina\'s: elke pagina op haar eigen maat, los van schaal en stand', () => {
  const b = bronKeuzes({
    tegenover: { kaft: false }, vel: A3_VEL, schaling: 'custom-scale', zoom: 50, centreren: false, orientatie: 'portrait',
  });
  assert.deepEqual(b, { vel: 'pagina', meerPerBlad: null, schaling: 'fit', zoom: 100, centreren: true, orientatie: 'auto' });
});

// --- Instellingen, dialoog en talen ---------------------------------------------

test('de keuze, de kaft en de rug worden onthouden; rommel valt terug op de standaard', () => {
  assert.ok(isTegenover(TEGENOVER) && !isTegenover('2'));
  assert.ok(PRINT_KEUZES.perSheet.includes(TEGENOVER));
  const s = herstelPrintInstellingen({ perSheet: 'facing', facingCover: true, facingBinding: 'right' });
  assert.deepEqual([s.perSheet, s.facingCover, s.facingBinding], ['facing', true, 'right']);
  const rommel = herstelPrintInstellingen({ facingCover: 'ja', facingBinding: 'boven' });
  assert.deepEqual([rommel.facingCover, rommel.facingBinding], [false, 'left']);
  assert.equal(printModus({ scaling: 'fit', perSheet: 'facing' }), 'facing');
  assert.deepEqual(naarModus('facing', { scaling: 'poster', perSheet: '4' }, { schaling: 'actual' }), { scaling: 'actual', perSheet: 'facing' });
  assert.deepEqual(naarModus('multiple', { scaling: 'fit', perSheet: 'facing' }), { scaling: 'fit', perSheet: '2' });
});

test('de dialoog geeft de keuze aan beide uitvoerwegen en toont het gedeelde voorbeeld', () => {
  const lees_ = (pad) => readFileSync(new URL(pad, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
  const dialoog = lees_('../solid/components/dialogs/PrintDialog.jsx');
  assert.equal((dialoog.match(/tegenover: tegenoverKeuze,/g) || []).length, 2);
  assert.match(dialoog, /voorbeeldTegenover\(\{ keuzes, paginas: maten \}\)/);
  assert.match(dialoog, /facingCover: facingCover\(\),\n\s+facingBinding: facingBinding\(\),/);
  const job = lees_('./print-job.js');
  assert.equal((job.match(/await metTegenover\(/g) || []).length, 2);
});

test('alle talen hebben de teksten, vertaald en gebruikt', () => {
  const map = new URL('../i18n/locales/', import.meta.url);
  const teksten = (taal) => JSON.parse(readFileSync(new URL(`${taal}/dialogs.json`, map), 'utf8')).print;
  const sleutels = ['modeFacing', 'facingCover', 'facingNote', 'facingShrunk'];
  const en = teksten('en');
  const talen = readdirSync(map);
  assert.equal(talen.length, 40);
  for (const taal of talen) {
    const p = teksten(taal);
    for (const s of sleutels) {
      assert.ok(typeof p[s] === 'string' && p[s].trim(), `${taal} print.${s} ontbreekt`);
      if (taal !== 'en') assert.notEqual(p[s], en[s], `${taal} print.${s} is niet vertaald`);
    }
  }
  const dialoog = readFileSync(new URL('../solid/components/dialogs/PrintDialog.jsx', import.meta.url), 'utf8');
  for (const s of sleutels) assert.ok(dialoog.includes(`'print.${s}'`), `${s} niet gebruikt`);
});
