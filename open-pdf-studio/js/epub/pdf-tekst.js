// Van de tekst van een PDF naar een boek dat meebeweegt met het venster:
// alinea's uit regels, koppen, lijsten, tabellen, opmaak per stuk tekst en
// links. De PDF-tekst zelf komt van dezelfde herkenning als de export naar
// kantoorbestanden (pdf/office-layout.js: textItemsToBoxes en recoverLayout);
// hier komt alleen bij wat een boek anders nodig heeft.
//
// Puur: geen DOM, geen pdf.js. De invoer is wat de uitlezing per pagina geeft.
//
// Grenzen: kolommen worden door de bestaande herkenning als tabel gelezen (een
// PDF met twee tekstkolommen levert dus een tabel met twee kolommen, geen
// doorlopende tekst); formules, rechts-naar-links-tekst en bijzondere
// lettertypen worden alleen zo goed meegenomen als de uitlezing ze levert.

import { recoverLayout } from '../pdf/office-layout.js';
import { decodeEntiteiten } from './xml-mini.js';

/** Vet en cursief uit de naam van een lettertype ("ABCDEF+Arial-BoldItalicMT"). */
export function stijlVanFontNaam(naam) {
  const n = String(naam || '');
  return {
    vet: /bold|black|heavy|semibold|demi(?!tasse)|extrabold/i.test(n),
    cursief: /italic|oblique|ital(?![a-z])|kursiv/i.test(n),
  };
}

const eindeZin = /[.!?:;»”"')\]]\s*$/;
const opsomming = /^\s*([•·▪■◦●○‣–-])\s+/;

const mediaan = (lijst) => {
  if (!lijst.length) return 0;
  const s = [...lijst].sort((a, b) => a - b);
  return s[Math.floor(s.length / 2)];
};

/**
 * Welk deel van de tekst van één box ligt onder het horizontale bereik
 * [links, rechts]? Een box is vaak een hele regel (pdf.js voegt aansluitende
 * stukken tekst samen): het deel wordt geschat naar de breedte en afgerond op
 * hele woorden. Null als er niets onder ligt.
 * @returns {[number, number]|null}  tekenbereik [van, tot)
 */
export function bereikOnderHorizontaal(box, links, rechts) {
  const van = Math.max(box.x, links);
  const tot = Math.min(box.x + box.width, rechts);
  const tekst = String(box.text || '');
  if (tot <= van || !tekst) return null;
  const f1 = (van - box.x) / box.width;
  const f2 = (tot - box.x) / box.width;
  if (f1 <= 0.04 && f2 >= 0.96) return [0, tekst.length];
  let s = Math.round(f1 * tekst.length);
  let e = Math.round(f2 * tekst.length);
  const woord = (i) => {
    let a = i; let z = i;
    while (a > 0 && !/\s/.test(tekst[a - 1])) a--;
    while (z < tekst.length && !/\s/.test(tekst[z])) z++;
    return [a, z];
  };
  if (s > 0 && s < tekst.length && !/\s/.test(tekst[s - 1]) && !/\s/.test(tekst[s])) {
    const [a, z] = woord(s);
    s = s - a <= (z - a) / 2 ? a : z;
  }
  if (e > 0 && e < tekst.length && !/\s/.test(tekst[e - 1]) && !/\s/.test(tekst[e])) {
    const [a, z] = woord(e);
    e = e - a > (z - a) / 2 ? z : a;
  }
  return e > s ? [s, e] : null;
}

/**
 * Knip de boxen van een regel op de plaatsen waar een link begint of eindigt,
 * en geef elk stuk onder een link die link mee.
 * @param {Array<{text: string, x: number, y: number, width: number, height: number}>} boxen
 * @param {Array<{x: number, y: number, breedte: number, hoogte: number, link: any}>} links  rechthoeken in weergavepunten
 */
export function splitsOpLinks(boxen, links) {
  if (!links || !links.length) return boxen;
  const uit = [];
  for (const b of boxen) {
    const my = b.y + b.height / 2;
    const bereiken = [];
    for (const l of links) {
      if (my < l.y || my > l.y + l.hoogte) continue;
      const r = bereikOnderHorizontaal(b, l.x, l.x + l.breedte);
      if (r) bereiken.push({ s: r[0], e: r[1], link: l.link });
    }
    if (!bereiken.length) { uit.push(b); continue; }
    bereiken.sort((a, c) => a.s - c.s);
    const tekst = String(b.text);
    const stuk = (s, e, link) => {
      if (e <= s || !tekst.slice(s, e).trim()) return;
      uit.push({ ...b, text: tekst.slice(s, e), x: b.x + (s / tekst.length) * b.width, width: ((e - s) / tekst.length) * b.width, ...(link ? { link } : {}) });
    };
    let pos = 0;
    for (const r of bereiken) {
      if (r.s < pos) continue;
      // Witruimte aan de randen hoort niet bij de link.
      let s = r.s; let e = r.e;
      while (s < e && /\s/.test(tekst[s])) s++;
      while (e > s && /\s/.test(tekst[e - 1])) e--;
      stuk(pos, s, null);
      stuk(s, e, r.link);
      pos = e;
    }
    stuk(pos, tekst.length, null);
  }
  return uit;
}

/**
 * Stukken tekst met eigen opmaak binnen één regel.
 * @param {string} tekst  de tekst van de regel (zoals recoverLayout hem gaf)
 * @param {Array<{text: string, x: number, vet?: boolean, cursief?: boolean, link?: any}>} boxen  de losse stukken, op x gesorteerd
 * @returns {Array<{t: string, vet: boolean, cursief: boolean, link?: any}>}
 */
export function runsVoorRegel(tekst, boxen) {
  const gewoon = [{ t: tekst, vet: false, cursief: false }];
  if (!boxen.length) return gewoon;
  const runs = [];
  let pos = 0;
  let voor = ''; // witruimte die voor het volgende stuk komt (niet in een link)
  for (const b of boxen) {
    const bt = String(b.text || '').trim();
    if (!bt) continue;
    const i = tekst.indexOf(bt, pos);
    if (i < 0) return gewoon;
    const tussen = tekst.slice(pos, i);
    if (tussen) {
      if (runs.length && !runs.at(-1).link) runs.at(-1).t += tussen; else voor += tussen;
    }
    runs.push({ t: voor + bt, vet: !!b.vet, cursief: !!b.cursief, ...(b.link ? { link: b.link } : {}) });
    if (b.link && voor) { runs.at(-1).t = bt; runs.splice(-1, 0, { t: voor, vet: !!b.vet, cursief: !!b.cursief }); }
    voor = '';
    pos = i + bt.length;
  }
  if (pos < tekst.length && runs.length) {
    if (runs.at(-1).link) runs.push({ t: tekst.slice(pos), vet: false, cursief: false }); else runs.at(-1).t += tekst.slice(pos);
  }
  // Aangrenzende stukken met dezelfde opmaak worden één stuk.
  const samen = [];
  for (const r of runs) {
    const vorige = samen.at(-1);
    if (vorige && vorige.vet === r.vet && vorige.cursief === r.cursief && JSON.stringify(vorige.link) === JSON.stringify(r.link)) vorige.t += r.t;
    else samen.push({ ...r });
  }
  return samen.length ? samen : gewoon;
}

/**
 * Is er bruikbare tekst om er een boek van te maken? Een scan heeft geen tekst,
 * en een tekening heeft alleen losse labels: die geven geen leesbaar boek.
 * @param {Array<{ tekens: number, breedte: number, hoogte: number }>} paginas  een steekproef van de eerste pagina's
 * @returns {{ bruikbaar: boolean, reden: 'geen-tekst'|'weinig-tekst'|'tekening'|null }}
 */
export function tekstBruikbaar(paginas) {
  if (!paginas.length) return { bruikbaar: false, reden: 'geen-tekst' };
  const totaal = paginas.reduce((n, p) => n + p.tekens, 0);
  if (totaal === 0) return { bruikbaar: false, reden: 'geen-tekst' };
  const perPagina = totaal / paginas.length;
  // Een groot blad (tekening) heeft veel tekens maar weinig per A4: de dichtheid telt, niet het aantal.
  const a4 = paginas.reduce((n, p) => n + (p.breedte * p.hoogte) / (595 * 842), 0);
  const groot = paginas.some((p) => Math.max(p.breedte, p.hoogte) > 1000);
  if (groot && totaal / Math.max(1, a4) < 900) return { bruikbaar: false, reden: 'tekening' };
  if (perPagina < 60) return { bruikbaar: false, reden: 'weinig-tekst' };
  return { bruikbaar: true, reden: null };
}

const RTL_LETTER = /[\u0590-\u08ff\ufb1d-\ufdff\ufe70-\ufeff]/;

/** Welk deel van de letters in deze tekst is rechts-naar-links-schrift (Arabisch, Hebreeuws, ...)? */
export function rtlAandeel(tekst) {
  let letters = 0;
  let rtl = 0;
  for (const ch of String(tekst)) {
    if (!/\p{L}/u.test(ch)) continue;
    letters++;
    if (RTL_LETTER.test(ch)) rtl++;
  }
  return letters ? rtl / letters : 0;
}

/**
 * Pagina's in rechts-naar-links-schrift worden geen tekst (de uitlezing geeft
 * die in beeldvolgorde, letters achterstevoren) maar paginabeelden in een eigen
 * hoofdstuk. Een omkeerboek (twee voorkanten: de Arabische helft staat achter
 * in het bestand, van achteren naar voren) herkennen we aan: de RTL-pagina's
 * vormen het slot van het document en een bladwijzer met RTL-titel wijst naar
 * de laatste pagina; dan gaat die helft in omgekeerde volgorde.
 * @param {Array<{ nummer: number, rtl: boolean }>} paginas
 * @param {Array<{ title: string, page: number, parentId: string|null }>} bladwijzers
 * @returns {{ tekstPaginas: number[], rtlPaginas: number[], omgekeerd: boolean, titel: string }}
 */
export function splitsRtlPaginas(paginas, bladwijzers = []) {
  const rtl = paginas.filter((p) => p.rtl).map((p) => p.nummer);
  if (!rtl.length) return { tekstPaginas: paginas.map((p) => p.nummer), rtlPaginas: [], omgekeerd: false, titel: '' };
  const laatste = paginas.at(-1).nummer;
  const eerste = rtl[0];
  // Het slot van het document: de RTL-pagina's lopen tot de laatste pagina en vullen (op lege pagina's of afbeeldingen na) het stuk vanaf de eerste.
  const stuk = paginas.filter((p) => p.nummer >= eerste);
  const slot = rtl.at(-1) === laatste && rtl.length / stuk.length >= 0.8;
  const rtlBladwijzer = bladwijzers.find((b) => !b.parentId && RTL_LETTER.test(b.title) && b.page >= eerste);
  const omgekeerd = slot && !!bladwijzers.find((b) => !b.parentId && RTL_LETTER.test(b.title) && b.page === laatste);
  // Bij een omkeerboek hoort het hele slot (ook de lege pagina's ertussen) bij de Arabische helft.
  const rtlLijst = slot ? stuk.map((p) => p.nummer) : rtl;
  const rtlSet = new Set(rtlLijst);
  return {
    tekstPaginas: paginas.filter((p) => !rtlSet.has(p.nummer)).map((p) => p.nummer),
    rtlPaginas: omgekeerd ? [...rtlLijst].reverse() : rtlLijst,
    omgekeerd,
    titel: rtlBladwijzer?.title || '',
  };
}

/** Het cijfergedeelte weg, zodat "Pagina 3" en "Pagina 4" als dezelfde kop gelden. */
const kopSleutel = (t) => String(t).replace(/\d+/g, '#').replace(/\s+/g, ' ').trim().toLowerCase();

/**
 * Verwijdert terugkerende kop- en voetregels en losse paginanummers.
 * Een regel telt als kop/voet als hij in de boven- of onderrand staat
 * (8% van de paginahoogte) en op minstens de helft van de pagina's
 * (en op minstens drie) met dezelfde tekst terugkomt (cijfers genegeerd),
 * of als hij alleen uit een paginanummer bestaat.
 * @param {Array<{ nummer: number, hoogte: number, regels: Array<{tekst: string, y: number, bottom: number}> }>} paginas
 */
export function verwijderKopVoet(paginas) {
  const telling = new Map();
  const rand = (p, r) => r.y < p.hoogte * 0.08 || r.bottom > p.hoogte * 0.92;
  for (const p of paginas) {
    const gezien = new Set();
    for (const r of p.regels) {
      if (!rand(p, r)) continue;
      const k = kopSleutel(r.tekst);
      if (!k || gezien.has(k)) continue;
      gezien.add(k);
      telling.set(k, (telling.get(k) || 0) + 1);
    }
  }
  const drempel = Math.max(3, Math.ceil(paginas.length / 2));
  const terug = new Set([...telling].filter(([, n]) => n >= drempel).map(([k]) => k));
  // Een lopende kop die per hoofdstuk wisselt ("ROMEINEN 1:1–7"): dezelfde tekst (cijfers genegeerd) op dezelfde hoogte
  // op minstens drie pagina's, ook al is dat minder dan de helft van het boek.
  const hoogtes = new Map();
  for (const p of paginas) {
    for (const r of p.regels) {
      if (!rand(p, r)) continue;
      const k = kopSleutel(r.tekst);
      if (!k) continue;
      if (!hoogtes.has(k)) hoogtes.set(k, new Map());
      const rij = hoogtes.get(k);
      const sleutel = Math.round(r.y / 4);
      rij.set(sleutel, new Set([...(rij.get(sleutel) || []), p.nummer]));
    }
  }
  for (const [k, rij] of hoogtes) {
    if ([...rij.values()].some((pp) => pp.size >= 3)) terug.add(k);
  }
  let weggehaald = 0;
  for (const p of paginas) {
    p.regels = p.regels.filter((r) => {
      if (!rand(p, r)) return true;
      const t = r.tekst.trim();
      const weg = terug.has(kopSleutel(r.tekst)) || /^[-–—\s]*(\d{1,4}|[ivxlcdm]{1,6})[-–—\s]*$/i.test(t) && paginas.length > 2;
      if (weg) weggehaald++;
      return !weg;
    });
  }
  return weggehaald;
}

/**
 * Lijkt deze "tabel" op tekst in kolommen? Veel rijen, twee tot vier kolommen en cellen
 * met doorlopende tekst (geen korte waarden).
 */
export function lijktOpKolommen(rijen) {
  if (rijen.length < 6) return false;
  const kolommen = Math.max(...rijen.map((r) => r.length));
  if (kolommen < 2 || kolommen > 4) return false;
  let gevuld = 0; let lengte = 0; let cellen = 0;
  for (const r of rijen) for (const c of r) { cellen++; if (String(c).trim()) { gevuld++; lengte += String(c).trim().length; } }
  return gevuld > 0 && lengte / gevuld >= 28 && gevuld / cellen >= 0.5;
}

/**
 * Een tabel in de boven- of onderrand die op minstens drie pagina's op dezelfde plek terugkomt
 * (met alleen andere cijfers) is een paginakop of -voet, geen inhoud.
 */
export function verwijderKopVoetTabellen(paginas) {
  const rand = (p, t) => t.y < p.hoogte * 0.08 || t.bottom > p.hoogte * 0.92;
  const groepen = new Map();
  for (const p of paginas) {
    for (const t of p.tabellen) {
      if (!rand(p, t)) continue;
      const sleutel = `${kopSleutel(t.rijen.map((r) => r.join('|')).join('/'))}@${Math.round(t.y / 4)}`;
      if (!groepen.has(sleutel)) groepen.set(sleutel, new Set());
      groepen.get(sleutel).add(p.nummer);
    }
  }
  const terug = new Set([...groepen].filter(([, pp]) => pp.size >= 3).map(([k]) => k));
  for (const p of paginas) {
    p.tabellen = p.tabellen.filter((t) => !(rand(p, t) && terug.has(`${kopSleutel(t.rijen.map((r) => r.join('|')).join('/'))}@${Math.round(t.y / 4)}`)));
  }
}

/**
 * De elementen van het boek.
 *
 * @param {Array<{
 *   nummer: number, breedte: number, hoogte: number,
 *   boxen: Array<{text: string, x: number, y: number, width: number, height: number, vet?: boolean, cursief?: boolean, link?: any}>,
 *   afbeeldingen?: Array<{ x: number, y: number, breedte: number, hoogte: number, naam: string }>,
 * }>} paginas
 * @param {{ koppen?: Array<{titel: string, niveau: number}> }} [opties]  titels uit de bladwijzers: een regel met zo'n titel is een kop
 * @returns {{ elementen: object[], bodyHoogte: number, aantalTekens: number }}
 */
export function bouwElementen(paginas, { koppen = [] } = {}) {
  // 1. Regels en tabellen per pagina, via de bestaande herkenning.
  const perPagina = paginas.flatMap((p) => {
    const blokken = recoverLayout(p.boxen, { meta: true });
    const regels = [];
    const tabellen = [];
    for (const b of blokken) {
      if (b.type === 'table') {
        const m = b.meta || [];
        // Koppen met het nummer in een eigen kolom ("1" | "Inleiding") leest de herkenning als tabel van twee kolommen.
        const nummerKop = (r) => r.length === 2 && /^\d{1,2}(\.\d{1,2}){0,3}$/.test(r[0].trim()) && r[1].trim().length > 0 && r[1].trim().length <= 90;
        if (b.rows.length <= 4 && b.rows.length === m.length && b.rows.every(nummerKop)) {
          b.rows.forEach((rij, k) => {
            const band = p.boxen.filter((x) => x.y >= m[k].y - 1 && x.y + x.height <= m[k].bottom + 1).sort((a2, c) => a2.x - c.x);
            regels.push({ tekst: `${rij[0].trim()} ${rij[1].trim()}`, y: m[k].y, bottom: m[k].bottom, hoogte: m[k].height, x: m[k].x ?? band[0]?.x ?? 0, band: splitsOpLinks(band, p.links) });
          });
          continue;
        }
        tabellen.push({ rijen: b.rows, y: m[0]?.y ?? 0, bottom: m.at(-1)?.bottom ?? 0, meta: m });
      } else {
        const m = b.meta?.[0];
        if (!m) continue;
        const band = splitsOpLinks(p.boxen.filter((x) => x.y >= m.y - 1 && x.y + x.height <= m.bottom + 1 && x.x >= m.x - 1)
          .sort((a, c) => a.x - c.x), p.links);
        regels.push({ tekst: b.text, y: m.y, bottom: m.bottom, hoogte: m.height, x: m.x, band });
      }
    }
    // Tekst in kolommen leest de herkenning als een tabel met een rij per regel. Zo'n tabel
    // wordt per kolom van boven naar beneden gelezen, als een eigen stuk van de pagina.
    const kolomStukken = [];
    const gewoneTabellen = [];
    for (const tab of tabellen) {
      if (!lijktOpKolommen(tab.rijen) || tab.meta?.length !== tab.rijen.length) { gewoneTabellen.push(tab); continue; }
      const aantalKolommen = Math.max(...tab.rijen.map((r) => r.length));
      for (let c = 0; c < aantalKolommen; c++) {
        const kolomRegels = [];
        tab.rijen.forEach((rij, k) => {
          const tekst = String(rij[c] || '').trim();
          if (tekst) kolomRegels.push({ tekst, y: tab.meta[k].y, bottom: tab.meta[k].bottom, hoogte: tab.meta[k].height, x: 0, band: [] });
        });
        if (kolomRegels.length) kolomStukken.push({ nummer: p.nummer, breedte: p.breedte, hoogte: p.hoogte, regels: kolomRegels, tabellen: [], afbeeldingen: [], kolom: true });
      }
    }
    return [{ nummer: p.nummer, breedte: p.breedte, hoogte: p.hoogte, regels, tabellen: gewoneTabellen, afbeeldingen: p.afbeeldingen || [] }, ...kolomStukken];
  });

  const weg = verwijderKopVoet(perPagina);
  void weg;
  verwijderKopVoetTabellen(perPagina);

  // 2. Tekstgrootte van de lopende tekst: de mediaan, naar aantal tekens.
  const maten = [];
  for (const p of perPagina) for (const r of p.regels) for (let i = 0; i < Math.min(r.tekst.length, 200); i += 20) maten.push(Math.round(r.hoogte * 2) / 2);
  const bodyHoogte = mediaan(maten) || 12;
  const koppenMap = new Map(koppen.map((k) => [k.titel.trim().toLowerCase(), k.niveau]));

  const niveauVan = (r, vet) => {
    const bekend = koppenMap.get(r.tekst.trim().toLowerCase());
    if (bekend) return Math.min(3, Math.max(1, bekend));
    const ratio = r.hoogte / bodyHoogte;
    if (r.tekst.trim().length > 140) return 0;
    // Een genummerde kop ("1 Inleiding", "2.1 Wet- en regelgeving"): vet of groter dan de tekst, kort, geen zin.
    const genummerd = /^(\d{1,2})((?:\.\d{1,2}){0,3})\.?\s+\p{L}/u.exec(r.tekst.trim());
    if (genummerd && r.tekst.trim().length <= 90 && !/[.!?;,]$/.test(r.tekst.trim()) && (vet || ratio >= 1.12)) {
      const diepte = 1 + (genummerd[2].match(/\./g) || []).length;
      return Math.min(3, diepte);
    }
    if (ratio >= 1.6) return 1;
    if (ratio >= 1.3) return 2;
    if (ratio >= 1.12 && (vet || r.tekst.trim().length < 70)) return 3;
    if (ratio >= 0.98 && vet && r.tekst.trim().length < 60 && !eindeZin.test(r.tekst)) return 3;
    return 0;
  };

  const elementen = [];
  const gestartePaginas = new Set();
  let aantalTekens = 0;
  for (const p of perPagina) {
    const items = [
      ...p.regels.map((r) => ({ soort: 'regel', y: r.y, r })),
      ...p.tabellen.map((t) => ({ soort: 'tabel', y: t.y, t })),
      ...p.afbeeldingen.map((a) => ({ soort: 'beeld', y: a.y, a })),
    ].sort((a, b) => a.y - b.y);
    const markeer = (el) => { if (!gestartePaginas.has(p.nummer)) { el.paginaStart = p.nummer; gestartePaginas.add(p.nummer); } return el; };
    let huidig = null; // de alinea die nog groeit
    const sluit = () => { huidig = null; };
    let vorigeRegel = null;
    for (const it of items) {
      if (it.soort === 'tabel') {
        sluit(); vorigeRegel = null;
        elementen.push(markeer({ soort: 'tabel', rijen: it.t.rijen, pagina: p.nummer }));
        continue;
      }
      if (it.soort === 'beeld') {
        sluit(); vorigeRegel = null;
        elementen.push(markeer({ soort: 'beeld', naam: it.a.naam, breedte: it.a.breedte, hoogte: it.a.hoogte, pagina: p.nummer }));
        continue;
      }
      const r = it.r;
      const runs = runsVoorRegel(r.tekst, r.band);
      const tekens = runs.reduce((n, x) => n + x.t.length, 0) || 1;
      const vet = runs.reduce((n, x) => n + (x.vet ? x.t.length : 0), 0) / tekens > 0.7;
      const niveau = niveauVan(r, vet);
      aantalTekens += r.tekst.length;
      if (niveau) {
        // Een kop kan over twee regels staan: dezelfde grootte en vlak onder elkaar is één kop.
        const vorigeKop = huidig && huidig.soort === 'kop' && huidig.niveau === niveau
          && vorigeRegel && Math.abs(vorigeRegel.hoogte - r.hoogte) < 1 && r.y - vorigeRegel.bottom < r.hoogte * 0.6;
        if (vorigeKop) { huidig.runs.push({ t: ' ', vet: false, cursief: false }, ...runs); } else {
          huidig = markeer({ soort: 'kop', niveau, runs: [...runs], pagina: p.nummer });
          elementen.push(huidig);
        }
        vorigeRegel = r;
        continue;
      }
      const opsom = opsomming.exec(r.tekst);
      const afstand = vorigeRegel ? r.y - vorigeRegel.y : Infinity;
      const normaalPitch = (vorigeRegel ? vorigeRegel.hoogte : r.hoogte) * 1.5;
      const inspringing = vorigeRegel ? r.x - vorigeRegel.x : 0;
      // De titel nog eens in gespatieerde letters ("VO O RWO O R D") onder de kop: dubbel, weglaten.
      const zonderSpaties = (x) => String(x).replace(/\s+/g, '').toLowerCase();
      const laatste = elementen.at(-1);
      if (laatste && laatste.soort === 'kop' && laatste.pagina === p.nummer && zonderSpaties(r.tekst) === zonderSpaties(kopTekstVan(laatste))) { vorigeRegel = r; continue; }
      const nieuweAlinea = !huidig || huidig.soort === 'kop' || !vorigeRegel
        || !!opsom || huidig.soort === 'lijstitem' && !(r.x > vorigeRegel.x - 1 && !opsom && afstand <= normaalPitch)
        || (afstand > normaalPitch && !(afstand <= normaalPitch * 1.8 && !eindeZin.test(huidig.tekstEinde || '') && /^\p{Ll}/u.test(r.tekst.trim())))
        || (inspringing > r.hoogte * 0.8 && eindeZin.test(huidig.tekstEinde || ''))
        || vorigeRegel.x - r.x > r.hoogte * 2.5 && eindeZin.test(huidig.tekstEinde || '');
      if (nieuweAlinea) {
        const leden = opsom ? verwijderOpsomteken(runs) : runs;
        huidig = markeer({ soort: opsom ? 'lijstitem' : 'alinea', runs: [...leden], pagina: p.nummer });
        huidig.tekstEinde = r.tekst;
        elementen.push(huidig);
      } else {
        voegRegelToe(huidig, runs);
        huidig.tekstEinde = r.tekst;
      }
      vorigeRegel = r;
    }
  }
  let kopNummer = 0;
  for (const e of elementen) {
    delete e.tekstEinde;
    if (e.soort === 'kop') e.kopSleutel = `k${++kopNummer}`;
  }
  return { elementen, bodyHoogte, aantalTekens };
}

const kopTekstVan = (el) => el.runs.map((r) => r.t).join('');

function verwijderOpsomteken(runs) {
  const uit = runs.map((r) => ({ ...r }));
  if (uit[0]) uit[0].t = uit[0].t.replace(opsomming, '');
  return uit.filter((r, i) => r.t || i > 0);
}

/** Voeg een regel aan een alinea toe: een afbreekstreepje aan het eind van de vorige regel valt weg. */
function voegRegelToe(el, runs) {
  const laatste = el.runs.at(-1);
  const eerste = runs[0];
  if (laatste && eerste) {
    const tekst = laatste.t.replace(/\u00ad$/, '');
    if (/[\p{L}]-$/u.test(tekst) && /^[\p{Ll}]/u.test(eerste.t.trim())) {
      // "opge-" + "deeld": het streepje was een afbreking.
      laatste.t = tekst.slice(0, -1);
    } else if (/\u00ad$/.test(laatste.t)) {
      laatste.t = tekst;
    } else {
      laatste.t = `${laatste.t} `;
    }
  }
  el.runs.push(...runs);
}

// ── Naar XHTML ─────────────────────────────────────────────────────────────

export const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const escAttr = (s) => esc(s).replace(/"/g, '&quot;');

const veiligeUrl = (u) => (/^(https?:|mailto:)/i.test(String(u || '').trim()) ? String(u).trim() : null);

function runsNaarHtml(runs, hrefVoorPagina) {
  let html = '';
  let tekst = '';
  for (const r of runs) {
    if (!r.t) continue;
    let h = esc(r.t);
    tekst += r.t;
    if (r.vet) h = `<strong>${h}</strong>`;
    if (r.cursief) h = `<em>${h}</em>`;
    if (r.link) {
      const href = r.link.url ? veiligeUrl(r.link.url) : (Number.isInteger(r.link.pagina) ? hrefVoorPagina(r.link.pagina) : null);
      if (href) h = `<a href="${escAttr(href)}">${h}</a>`;
    }
    html += h;
  }
  return { html, tekst };
}

/**
 * XHTML (de inhoud van <body>) van een rij elementen, en de tekst zoals de
 * leesweergave hem ziet: alle tekstknopen achter elkaar (er staat bewust geen
 * witruimte tussen de tags). `paginaStart` per pagina geeft de tekenpositie
 * waar de pagina begint, voor het terugvinden van aantekeningen.
 * @param {object[]} elementen
 * @param {{ hrefVoorPagina?: (pagina: number) => string|null, afbeeldingPad?: (naam: string) => string }} [o]
 */
export function naarXhtml(elementen, { hrefVoorPagina = () => null, afbeeldingPad = (n) => n } = {}) {
  let html = '';
  let tekst = '';
  const paginaStart = new Map();
  let lijst = false;
  const sluitLijst = () => { if (lijst) { html += '</ul>'; lijst = false; } };
  for (const e of elementen) {
    if (e.soort !== 'lijstitem') sluitLijst();
    const anker = e.paginaStart ? `<span id="p${e.paginaStart}"></span>` : '';
    if (e.paginaStart && !paginaStart.has(e.paginaStart)) paginaStart.set(e.paginaStart, tekst.length);
    if (e.soort === 'kop') {
      const r = runsNaarHtml(e.runs.map((x) => ({ ...x, vet: false })), hrefVoorPagina);
      const id = e.kopSleutel || null;
      html += `<h${e.niveau}${id ? ` id="${escAttr(id)}"` : ''}>${anker}${r.html}</h${e.niveau}>`;
      tekst += r.tekst;
    } else if (e.soort === 'alinea') {
      const r = runsNaarHtml(e.runs, hrefVoorPagina);
      html += `<p>${anker}${r.html}</p>`;
      tekst += r.tekst;
    } else if (e.soort === 'lijstitem') {
      if (!lijst) { html += '<ul>'; lijst = true; }
      const r = runsNaarHtml(e.runs, hrefVoorPagina);
      html += `<li>${anker}${r.html}</li>`;
      tekst += r.tekst;
    } else if (e.soort === 'tabel') {
      html += `<table>${anker ? `<caption>${anker}</caption>` : ''}<tbody>`;
      for (const rij of e.rijen) {
        html += '<tr>';
        for (const cel of rij) { html += `<td>${esc(cel)}</td>`; tekst += cel; }
        html += '</tr>';
      }
      html += '</tbody></table>';
    } else if (e.soort === 'beeld') {
      html += `<p class="afb">${anker}<img src="${escAttr(afbeeldingPad(e.naam))}" alt=""/></p>`;
    }
  }
  sluitLijst();
  return { html, tekst, paginaStart };
}

/** Plat tekstveld van een XHTML-stuk (voor tests en het terugvinden van tekst). */
export function tekstVanXhtml(html) {
  return decodeEntiteiten(String(html).replace(/<[^>]*>/g, ''));
}
