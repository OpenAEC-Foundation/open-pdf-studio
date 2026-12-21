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
  for (const b of boxen) {
    const bt = String(b.text || '').trim();
    if (!bt) continue;
    const i = tekst.indexOf(bt, pos);
    if (i < 0) return gewoon;
    const tussen = tekst.slice(pos, i);
    if (tussen) {
      if (runs.length) runs.at(-1).t += tussen; else runs.push({ t: tussen, vet: !!b.vet, cursief: !!b.cursief, ...(b.link ? { link: b.link } : {}) });
    }
    runs.push({ t: bt, vet: !!b.vet, cursief: !!b.cursief, ...(b.link ? { link: b.link } : {}) });
    pos = i + bt.length;
  }
  if (pos < tekst.length && runs.length) runs.at(-1).t += tekst.slice(pos);
  // Aangrenzende stukken met dezelfde opmaak worden één stuk.
  const samen = [];
  for (const r of runs) {
    const vorige = samen.at(-1);
    if (vorige && vorige.vet === r.vet && vorige.cursief === r.cursief && JSON.stringify(vorige.link) === JSON.stringify(r.link)) vorige.t += r.t;
    else samen.push({ ...r });
  }
  return samen.length ? samen : gewoon;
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
  const perPagina = paginas.map((p) => {
    const blokken = recoverLayout(p.boxen, { meta: true });
    const regels = [];
    const tabellen = [];
    for (const b of blokken) {
      if (b.type === 'table') {
        const m = b.meta || [];
        tabellen.push({ rijen: b.rows, y: m[0]?.y ?? 0, bottom: m.at(-1)?.bottom ?? 0 });
      } else {
        const m = b.meta?.[0];
        if (!m) continue;
        const band = p.boxen.filter((x) => x.y >= m.y - 1 && x.y + x.height <= m.bottom + 1 && x.x >= m.x - 1)
          .sort((a, c) => a.x - c.x);
        regels.push({ tekst: b.text, y: m.y, bottom: m.bottom, hoogte: m.height, x: m.x, band });
      }
    }
    return { nummer: p.nummer, breedte: p.breedte, hoogte: p.hoogte, regels, tabellen, afbeeldingen: p.afbeeldingen || [] };
  });

  const weg = verwijderKopVoet(perPagina);
  void weg;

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
    if (ratio >= 1.6) return 1;
    if (ratio >= 1.3) return 2;
    if (ratio >= 1.12 && (vet || r.tekst.trim().length < 70)) return 3;
    if (ratio >= 0.98 && vet && r.tekst.trim().length < 60 && !eindeZin.test(r.tekst)) return 3;
    return 0;
  };

  const elementen = [];
  let aantalTekens = 0;
  for (const p of perPagina) {
    const items = [
      ...p.regels.map((r) => ({ soort: 'regel', y: r.y, r })),
      ...p.tabellen.map((t) => ({ soort: 'tabel', y: t.y, t })),
      ...p.afbeeldingen.map((a) => ({ soort: 'beeld', y: a.y, a })),
    ].sort((a, b) => a.y - b.y);
    let eersteVanPagina = true;
    const markeer = (el) => { if (eersteVanPagina) { el.paginaStart = p.nummer; eersteVanPagina = false; } return el; };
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
      const nieuweAlinea = !huidig || huidig.soort === 'kop' || !vorigeRegel
        || !!opsom || huidig.soort === 'lijstitem' && !(r.x > vorigeRegel.x - 1 && !opsom && afstand <= normaalPitch)
        || afstand > normaalPitch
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
