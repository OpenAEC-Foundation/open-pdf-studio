import assert from 'node:assert/strict';
import test from 'node:test';
import { bouwElementen, runsVoorRegel, stijlVanFontNaam, naarXhtml, verwijderKopVoet, tekstVanXhtml, splitsOpLinks, bereikOnderHorizontaal, tekstBruikbaar, rtlAandeel, splitsRtlPaginas, lijktOpKolommen } from './pdf-tekst.js';

// Een regel tekst op hoogte y (punten, van boven), lettergrootte h, vanaf x.
const regel = (text, y, { h = 12, x = 72, vet = false, cursief = false, link } = {}) => ({
  text, x, y, width: text.length * h * 0.5, height: h, vet, cursief, ...(link ? { link } : {}),
});
const pagina = (nummer, boxen, extra = {}) => ({ nummer, breedte: 595, hoogte: 842, boxen, ...extra });
const soorten = (r) => r.elementen.map((e) => e.soort);
const tekst = (e) => e.runs.map((r) => r.t).join('');

test('stijlVanFontNaam: vet en cursief uit de naam', () => {
  assert.deepEqual(stijlVanFontNaam('ABCDEF+Arial-BoldMT'), { vet: true, cursief: false });
  assert.deepEqual(stijlVanFontNaam('Times-BoldItalic'), { vet: true, cursief: true });
  assert.deepEqual(stijlVanFontNaam('Garamond-Oblique'), { vet: false, cursief: true });
  assert.deepEqual(stijlVanFontNaam('Helvetica'), { vet: false, cursief: false });
});

test('alinea\'s worden uit regels opgebouwd, een afbreekstreepje aan het eind van de regel valt weg', () => {
  const r = bouwElementen([pagina(1, [
    regel('Dit is de eerste regel van een lange op-', 200),
    regel('gedeelde alinea die verder gaat.', 214.4),
    regel('Een tweede alinea begint hier.', 262),
  ])]);
  assert.deepEqual(soorten(r), ['alinea', 'alinea']);
  assert.equal(tekst(r.elementen[0]), 'Dit is de eerste regel van een lange opgedeelde alinea die verder gaat.');
  assert.equal(tekst(r.elementen[1]), 'Een tweede alinea begint hier.');
});

test('een streepje voor een hoofdletter of cijfer blijft staan (samenstelling)', () => {
  const r = bouwElementen([pagina(1, [regel('de tekst staat in Noord-', 200), regel('Holland en verder.', 214.4)])]);
  assert.equal(tekst(r.elementen[0]), 'de tekst staat in Noord- Holland en verder.');
});

test('koppen worden herkend aan grootte; een kop over twee regels is één kop', () => {
  const r = bouwElementen([pagina(1, [
    regel('Een grote titel', 100, { h: 24 }),
    regel('Een tussenkop', 150, { h: 17 }),
    regel('Gewone tekst van het boek, een flinke zin met woorden.', 190),
    regel('En nog een regel erbij.', 204.4),
    regel('Een heel lange titel die over twee', 300, { h: 24 }),
    regel('regels loopt', 328, { h: 24 }),
    regel('Meer tekst na de kop, ook weer een zin.', 380),
  ])]);
  assert.deepEqual(soorten(r), ['kop', 'kop', 'alinea', 'kop', 'alinea']);
  assert.deepEqual(r.elementen.filter((e) => e.soort === 'kop').map((e) => e.niveau), [1, 2, 1]);
  assert.equal(tekst(r.elementen[3]), 'Een heel lange titel die over twee regels loopt');
  assert.deepEqual(r.elementen.filter((e) => e.soort === 'kop').map((e) => e.kopSleutel), ['k1', 'k2', 'k3']);
});

test('titels uit de bladwijzers maken van een gewone regel een kop met dat niveau', () => {
  const r = bouwElementen([pagina(1, [
    regel('Inleiding', 100), regel('Tekst van de inleiding, zin één.', 140), regel('Methode', 400), regel('Tekst van de methode, zin twee.', 440),
  ])], { koppen: [{ titel: 'Inleiding', niveau: 1 }, { titel: 'Methode', niveau: 2 }] });
  assert.deepEqual(soorten(r), ['kop', 'alinea', 'kop', 'alinea']);
  assert.deepEqual(r.elementen.filter((e) => e.soort === 'kop').map((e) => e.niveau), [1, 2]);
});

test('opsommingen worden lijstitems; een nieuwe alinea na witruimte', () => {
  const r = bouwElementen([pagina(1, [
    regel('Een lijst:', 100),
    regel('• eerste punt', 130),
    regel('• tweede punt dat wat langer is', 144.4),
    regel('Daarna gewone tekst.', 220),
  ])]);
  assert.deepEqual(soorten(r), ['alinea', 'lijstitem', 'lijstitem', 'alinea']);
  assert.equal(tekst(r.elementen[1]), 'eerste punt');
});

test('een alinea loopt door over een paginagrens? nee: elke pagina begint een nieuw element, met een paginaanker', () => {
  const r = bouwElementen([
    pagina(1, [regel('Eerste pagina met tekst die niet eindigt', 700)]),
    pagina(2, [regel('en op de tweede pagina doorgaat.', 100)]),
  ]);
  assert.equal(r.elementen[0].paginaStart, 1);
  assert.equal(r.elementen.at(-1).paginaStart, 2);
});

test('tabellen komen als tabel mee', () => {
  const r = bouwElementen([pagina(1, [
    regel('Naam', 100, { x: 72 }), regel('Prijs', 100, { x: 300 }),
    regel('Appel', 114.4, { x: 72 }), regel('1,00', 114.4, { x: 300 }),
    regel('Peer', 128.8, { x: 72 }), regel('2,00', 128.8, { x: 300 }),
  ])]);
  const tabel = r.elementen.find((e) => e.soort === 'tabel');
  assert.ok(tabel);
  assert.deepEqual(tabel.rijen[0], ['Naam', 'Prijs']);
});

test('afbeeldingen komen op hun plaats tussen de tekst', () => {
  const r = bouwElementen([pagina(1, [regel('Voor het plaatje.', 100), regel('Na het plaatje.', 400)], {
    afbeeldingen: [{ x: 72, y: 200, breedte: 300, hoogte: 150, naam: 'afb/p1-1.png' }],
  })]);
  assert.deepEqual(soorten(r), ['alinea', 'beeld', 'alinea']);
});

test('opmaak per stuk tekst: vet, cursief en links blijven bewaard', () => {
  const boxen = [
    { text: 'Gewoon ', x: 72, vet: false, cursief: false },
    { text: 'vet', x: 120, vet: true, cursief: false },
    { text: ' en ', x: 140, vet: false, cursief: false },
    { text: 'link', x: 170, vet: false, cursief: true, link: { url: 'https://example.org/' } },
  ];
  const runs = runsVoorRegel('Gewoon vet en link', boxen);
  assert.deepEqual(runs.map((r) => [r.t, r.vet, r.cursief, !!r.link]), [['Gewoon ', false, false, false], ['vet ', true, false, false], ['en ', false, false, false], ['link', false, true, true]]);
  // Past de tekst niet op de boxen, dan blijft er gewone tekst over.
  assert.deepEqual(runsVoorRegel('iets anders', boxen).map((r) => r.t), ['iets anders']);
});

test('naarXhtml: opgemaakte tekst, veilige links, paginaankers en de tekst zoals de lezer hem ziet', () => {
  const elementen = [
    { soort: 'kop', niveau: 1, kopSleutel: 'k1', paginaStart: 1, runs: [{ t: 'Titel & zo', vet: false, cursief: false }] },
    { soort: 'alinea', runs: [{ t: 'Gewoon ', vet: false, cursief: false }, { t: 'vet', vet: true, cursief: false }, { t: ' en ', vet: false, cursief: false },
      { t: 'extern', vet: false, cursief: false, link: { url: 'https://example.org/a?b=1&c=2' } }, { t: ' ', vet: false, cursief: false },
      { t: 'gevaar', vet: false, cursief: false, link: { url: 'javascript:alert(1)' } }, { t: ' ', vet: false, cursief: false },
      { t: 'intern', vet: false, cursief: false, link: { pagina: 4 } }] },
    { soort: 'lijstitem', runs: [{ t: 'punt', vet: false, cursief: false }], paginaStart: 2 },
    { soort: 'tabel', rijen: [['a', 'b']] },
    { soort: 'beeld', naam: 'afb/p1-1.png' },
  ];
  const r = naarXhtml(elementen, { hrefVoorPagina: (p) => `h002.xhtml#p${p}` });
  assert.match(r.html, /<h1 id="k1"><span id="p1"><\/span>Titel &amp; zo<\/h1>/);
  assert.match(r.html, /<strong>vet<\/strong>/);
  assert.match(r.html, /<a href="https:\/\/example.org\/a\?b=1&amp;c=2">extern<\/a>/);
  assert.ok(!/javascript/.test(r.html));
  assert.match(r.html, /<a href="h002.xhtml#p4">intern<\/a>/);
  assert.match(r.html, /<ul><li><span id="p2"><\/span>punt<\/li><\/ul>/);
  assert.match(r.html, /<table><tbody><tr><td>a<\/td><td>b<\/td><\/tr><\/tbody><\/table>/);
  assert.match(r.html, /<img src="afb\/p1-1.png" alt=""\/>/);
  assert.equal(r.tekst, 'Titel & zoGewoon vet en extern gevaar internpuntab');
  assert.equal(tekstVanXhtml(r.html), r.tekst, 'de tekst klopt met de tags weggehaald');
  assert.deepEqual([...r.paginaStart], [[1, 0], [2, r.tekst.indexOf('punt')]]);
});

test('terugkerende kop- en voetregels en paginanummers gaan eruit', () => {
  const p = (n) => ({ nummer: n, hoogte: 800, regels: [
    { tekst: 'Mijn boek', y: 20, bottom: 32 }, { tekst: String(n), y: 770, bottom: 782 },
    { tekst: `Echte tekst op pagina ${n}`, y: 300, bottom: 312 },
  ] });
  const paginas = [p(1), p(2), p(3), p(4)];
  const weg = verwijderKopVoet(paginas);
  assert.equal(weg, 8);
  assert.deepEqual(paginas[2].regels.map((r) => r.tekst), ['Echte tekst op pagina 3']);
});

test('lege invoer geeft een leeg boek, geen fout', () => {
  assert.deepEqual(bouwElementen([pagina(1, [])]).elementen, []);
});

test('een link onder een deel van een hele regel (pdf.js voegt stukken samen): alleen dat deel wordt de link', () => {
  const b = { text: 'A second paragraph follows here with other words.', x: 72, y: 100, width: 250, height: 12 };
  const x1 = 72 + 250 * (2 / 50);
  const x2 = 72 + 250 * (18 / 50);
  const stukken = splitsOpLinks([b], [{ x: x1, y: 98, breedte: x2 - x1, hoogte: 14, link: { url: 'https://example.org/' } }]);
  assert.deepEqual(stukken.map((s) => [s.text.trim(), !!s.link]), [['A', false], ['second paragraph', true], ['follows here with other words.', false]]);
  assert.deepEqual(bereikOnderHorizontaal(b, 0, 10), null);
  assert.deepEqual(bereikOnderHorizontaal(b, 0, 1000), [0, b.text.length]);
  // Zonder links of op een andere regel blijft alles zoals het was.
  assert.deepEqual(splitsOpLinks([b], []), [b]);
  assert.deepEqual(splitsOpLinks([b], [{ x: 72, y: 300, breedte: 250, hoogte: 14, link: { url: 'x' } }]), [b]);
});

test('bouwElementen: links van een pagina komen als link in de alinea', () => {
  const b = { text: 'Lees hier meer over het onderwerp.', x: 72, y: 100, width: 170, height: 12 };
  const r = bouwElementen([{ nummer: 1, breedte: 595, hoogte: 842, boxen: [b], links: [{ x: 72 + 170 * (5 / 34), y: 98, breedte: 170 * (4 / 34), hoogte: 14, link: { url: 'https://example.org/meer' } }] }]);
  const html = naarXhtml(r.elementen).html;
  assert.match(html, /Lees <a href="https:\/\/example\.org\/meer">hier<\/a> meer over het onderwerp\./);
});

test('een lopende kop die per hoofdstuk wisselt, wordt herkend aan tekst en hoogte op minstens drie pagina\'s', () => {
  const p = (n, kop) => ({ nummer: n, hoogte: 800, regels: [{ tekst: kop, y: 20, bottom: 32 }, { tekst: `Echte tekst op pagina ${n}`, y: 300, bottom: 312 }] });
  // 10 pagina's: "ROMEINEN 1:1–7" op 3 ervan (minder dan de helft), de rest heeft een andere kop
  const paginas = [p(1, 'ROMEINEN 1:1–7'), p(2, 'ROMEINEN 1:8–15'), p(3, 'ROMEINEN 1:16–17'), p(4, 'Andere kop A'), p(5, 'Andere kop B'), p(6, 'Andere kop C'), p(7, 'Andere kop D'), p(8, 'Andere kop E'), p(9, 'Andere kop F'), p(10, 'Andere kop G')];
  const weg = verwijderKopVoet(paginas);
  assert.equal(weg, 3, 'de drie ROMEINEN-koppen (cijfers genegeerd) gaan eruit, de losse koppen blijven');
  assert.deepEqual(paginas[0].regels.map((r) => r.tekst), ['Echte tekst op pagina 1']);
  assert.equal(paginas[5].regels.length, 2);
});

test('genummerde koppen ("1 Inleiding", "2.1 Wet- en regelgeving") worden koppen, genummerde zinnen niet', () => {
  const r = bouwElementen([pagina(1, [
    regel('Gewone tekst van het rapport, een flinke zin met woorden.', 100),
    regel('1 Inleiding', 160, { vet: true }),
    regel('Tekst onder de kop die doorloopt met nog meer woorden.', 190),
    regel('2.1 Wet- en regelgeving', 260, { vet: true }),
    regel('Een zin met een nummer erin, 3 maal herhaald en niet vet gedrukt en lang genoeg.', 300),
  ])]);
  assert.deepEqual(soorten(r), ['alinea', 'kop', 'alinea', 'kop', 'alinea']);
  assert.deepEqual(r.elementen.filter((e) => e.soort === 'kop').map((e) => e.niveau), [1, 2]);
});

test('dezelfde titel nog eens in gespatieerde letters onder de kop wordt weggelaten', () => {
  const r = bouwElementen([pagina(1, [
    regel('VOORWOORD', 100, { h: 24 }),
    regel('V O O R W O O R D', 140),
    regel('n.t.b. door de auteur.', 190),
  ])]);
  assert.deepEqual(soorten(r), ['kop', 'alinea']);
});

test('tekstBruikbaar: een scan, een tekening met losse labels en een gewoon boek', () => {
  const a4 = { breedte: 595, hoogte: 842 };
  assert.deepEqual(tekstBruikbaar([{ tekens: 0, ...a4 }, { tekens: 0, ...a4 }]), { bruikbaar: false, reden: 'geen-tekst' });
  assert.deepEqual(tekstBruikbaar([]), { bruikbaar: false, reden: 'geen-tekst' });
  assert.deepEqual(tekstBruikbaar([{ tekens: 350, breedte: 2384, hoogte: 1684 }]), { bruikbaar: false, reden: 'tekening' });
  assert.deepEqual(tekstBruikbaar([{ tekens: 30, ...a4 }, { tekens: 50, ...a4 }]), { bruikbaar: false, reden: 'weinig-tekst' });
  assert.deepEqual(tekstBruikbaar([{ tekens: 2500, ...a4 }, { tekens: 3100, ...a4 }]), { bruikbaar: true, reden: null });
  assert.equal(tekstBruikbaar([{ tekens: 2500, breedte: 1190, hoogte: 842 }]).bruikbaar, true, 'een groot formaat met veel tekst is een boek');
  assert.deepEqual(tekstBruikbaar([{ tekens: 7652, breedte: 2384, hoogte: 3969 }]), { bruikbaar: false, reden: 'tekening' }, 'een A0-tekening met duizenden labels blijft een tekening');
});

test('rtlAandeel en splitsRtlPaginas: RTL-pagina\'s worden paginabeelden, een omkeerboek wordt omgedraaid', () => {
  assert.equal(rtlAandeel('Gewone Nederlandse tekst'), 0);
  assert.ok(rtlAandeel('هذا نص عربي') > 0.9);
  assert.ok(Math.abs(rtlAandeel('abc שלום') - 4 / 7) < 0.01);
  const p = (n, rtl) => ({ nummer: n, rtl });
  const gewoon = splitsRtlPaginas([p(1, false), p(2, false), p(3, true)], []);
  assert.deepEqual(gewoon, { tekstPaginas: [1, 2], rtlPaginas: [3], omgekeerd: false, titel: '' });
  const bw = [{ title: 'Nederlands', page: 1, parentId: null }, { title: 'العربية', page: 5, parentId: null }];
  const omkeer = splitsRtlPaginas([p(1, false), p(2, false), p(3, true), p(4, true), p(5, true)], bw);
  assert.deepEqual(omkeer, { tekstPaginas: [1, 2], rtlPaginas: [5, 4, 3], omgekeerd: true, titel: 'العربية' });
  // een lege pagina midden in de Arabische helft hoort er toch bij
  const metGat = splitsRtlPaginas([p(1, false), p(2, false), p(3, true), p(4, false), p(5, true), p(6, true), p(7, true), p(8, true), p(9, true)], [{ title: 'العربية', page: 9, parentId: null }]);
  assert.deepEqual(metGat.rtlPaginas, [9, 8, 7, 6, 5, 4, 3]);
  assert.deepEqual(metGat.tekstPaginas, [1, 2]);
  const middenin = splitsRtlPaginas([p(1, false), p(2, true), p(3, false)], [{ title: 'العربية', page: 2, parentId: null }]);
  assert.deepEqual([middenin.rtlPaginas, middenin.omgekeerd], [[2], false], 'een RTL-stuk midden in het boek wordt niet omgedraaid');
  assert.deepEqual(splitsRtlPaginas([p(1, false)], []).rtlPaginas, []);
});

test('tekst in twee kolommen wordt per kolom gelezen, geen tabel met een rij per regel', () => {
  const links = ['Dit is de eerste regel van de linkerkolom met tekst', 'en de tweede regel gaat daar gewoon mee verder.', 'Een derde regel met woorden erin, genoeg lang.', 'De vierde regel sluit de alinea van links af.', 'Vijfde regel van de linkerkolom, lang genoeg.', 'Zesde regel, de laatste van de linkerkolom hier.'];
  const rechts = ['Rechts begint een andere tekst over iets heel anders', 'die ook over meerdere regels loopt en doorgaat.', 'Een derde rechtse regel met vergelijkbare lengte.', 'De vierde regel rechts houdt het hier bij.', 'Vijfde regel van de rechterkolom, ook lang genoeg.', 'Zesde en laatste regel van de rechterkolom daar.'];
  const boxen = [];
  links.forEach((t, i) => boxen.push(regel(t, 100 + i * 14.4, { x: 72 })));
  rechts.forEach((t, i) => boxen.push(regel(t, 100 + i * 14.4, { x: 420 })));
  const r = bouwElementen([pagina(1, boxen)]);
  const tekstEl = r.elementen.filter((e) => e.soort === 'alinea').map((e) => tekst(e));
  assert.equal(r.elementen.filter((e) => e.soort === 'tabel').length, 0);
  assert.equal(tekstEl.length, 2, 'een stuk per kolom');
  assert.ok(tekstEl[0].startsWith('Dit is de eerste regel') && tekstEl[0].includes('Zesde regel, de laatste van de linkerkolom'));
  assert.ok(tekstEl[1].startsWith('Rechts begint een andere tekst'));
  assert.ok(!tekstEl[0].includes('Rechts'), 'de kolommen lopen niet door elkaar');
  assert.equal(r.elementen.filter((e) => e.paginaStart).length, 1, 'het paginaanker staat maar één keer');
  assert.equal(lijktOpKolommen([['a', '1'], ['b', '2']]), false);
  assert.equal(lijktOpKolommen(Array.from({ length: 8 }, () => ['Naam', '12,50', 'stuks'])), false, 'een tabel met korte waarden blijft een tabel');
});

test('een regel met een kleine letter na een regel zonder eindpunt hoort bij dezelfde alinea, ook bij ruimere regelafstand (voetnoten)', () => {
  const r = bouwElementen([pagina(1, [
    regel('Hij spreekt daar over de plaats waarheen Paulus werd weggevoerd. Bovendien', 200),
    regel('vereenzelvigt hij het met de rustplaats van de rechtvaardigen.', 222),
    regel('Een nieuwe alinea begint met een hoofdletter.', 244),
  ])]);
  assert.deepEqual(soorten(r), ['alinea', 'alinea']);
  assert.equal(tekst(r.elementen[0]), 'Hij spreekt daar over de plaats waarheen Paulus werd weggevoerd. Bovendien vereenzelvigt hij het met de rustplaats van de rechtvaardigen.');
});
