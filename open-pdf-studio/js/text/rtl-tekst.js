// Rechts-naar-links tekst (Arabisch, Hebreeuws) bij PDF-tekst bewerken (#1607).
//
// Een PDF bewaart glyfen op hun plek, dus in weergavevolgorde (links naar
// rechts op het scherm), vaak als losse glyfen en als gevormde
// presentatievormen. De editor heeft de leesvolgorde nodig, de saver weer de
// weergavevolgorde. Deze module doet beide met een beperkte vorm van het
// bidi-algoritme (geen expliciete inbeddingen): letters, cijfers en neutrale
// tekens. Puur: geen DOM, geen PDF.

const RTL_BEREIK = /[\u0590-\u08FF\uFB1D-\uFDFF\uFE70-\uFEFF]/;
const PRESENTATIEVORM = /[\uFB1D-\uFDFF\uFE70-\uFEFC]/gu;
const CIJFER = /[0-9\u0660-\u0669\u06F0-\u06F9]/;
const SPIEGEL = { '(': ')', ')': '(', '[': ']', ']': '[', '{': '}', '}': '{', '<': '>', '>': '<', '«': '»', '»': '«' };

/** Staat er een rechts-naar-links letter in de tekst? */
export function heeftRtl(tekst) {
  for (const c of String(tekst ?? '')) {
    if (RTL_BEREIK.test(c) && !CIJFER.test(c)) return true;
  }
  return false;
}

/** Presentatievormen (losse en gebonden glyfvormen) terug naar de letters. */
export function zonderPresentatievormen(tekst) {
  return String(tekst ?? '').replace(PRESENTATIEVORM, (c) => c.normalize('NFKC'));
}

export function spiegel(tekst) {
  return [...String(tekst ?? '')].map(c => SPIEGEL[c] || c).join('');
}

// Tekens met hun combinatietekens (harakat, niqqud) blijven één eenheid.
export function tekenClusters(tekst) {
  const uit = [];
  for (const c of String(tekst ?? '')) {
    if (uit.length && /\p{M}/u.test(c)) uit[uit.length - 1] += c;
    else uit.push(c);
  }
  return uit;
}

function soortVan(cluster) {
  const c = String.fromCodePoint(cluster.codePointAt(0));
  if (CIJFER.test(c)) return 'D';
  if (RTL_BEREIK.test(c)) return 'R';
  if (/\p{L}/u.test(c)) return 'L';
  return 'N';
}

/**
 * De basisrichting van een regel: rechts-naar-links zodra de rechts-naar-
 * links letters niet in de minderheid zijn.
 */
export function basisRichting(tekst) {
  let r = 0;
  let l = 0;
  for (const c of tekenClusters(tekst)) {
    const s = soortVan(c);
    if (s === 'R') r++;
    else if (s === 'L') l++;
  }
  return r > 0 && r >= l ? 'rtl' : 'ltr';
}

// Bidi-niveau per eenheid: 0 = links-naar-rechts in een LTR-regel, 1 =
// rechts-naar-links, 2 = links-naar-rechts binnen rechts-naar-links.
function niveaus(clusters, basis) {
  const soort = clusters.map(soortVan);
  // Scheidingsteken tussen twee cijfers hoort bij het getal.
  for (let i = 1; i < soort.length - 1; i++) {
    if (/^[.,:/\-\u066B\u066C]$/.test(clusters[i]) && soort[i - 1] === 'D' && soort[i + 1] === 'D') soort[i] = 'D';
  }
  // Cijfers na Latijnse letters horen daarbij; in een LTR-regel horen ze ook
  // bij de basisrichting zolang er geen RTL-letter voor staat.
  let sterk = null;
  for (let i = 0; i < soort.length; i++) {
    if (soort[i] === 'R' || soort[i] === 'L') sterk = soort[i];
    else if (soort[i] === 'D' && (sterk === 'L' || (sterk === null && basis === 'ltr'))) soort[i] = 'L';
  }
  const basisSoort = basis === 'rtl' ? 'R' : 'L';
  const buur = (i, stap) => {
    for (let j = i + stap; j >= 0 && j < soort.length; j += stap) {
      if (soort[j] !== 'N') return soort[j] === 'D' ? 'R' : soort[j];
    }
    return basisSoort;
  };
  const vast = soort.map((s, i) => {
    if (s !== 'N') return s;
    const a = buur(i, -1);
    return a === buur(i, 1) ? a : basisSoort;
  });
  return vast.map((s) => {
    if (s === 'R') return 1;
    if (s === 'D') return 2;
    return basis === 'rtl' ? 2 : 0;
  });
}

/**
 * Volgorde van de eenheden na herordenen (bidi-regel L2), plus hun niveau.
 * Werkt beide kanten op: leesvolgorde -> weergave en terug.
 */
export function herorden(clusters, basis) {
  const niveau = niveaus(clusters, basis);
  const volgorde = clusters.map((_, i) => i);
  const hoogste = Math.max(0, ...niveau);
  for (let n = hoogste; n >= 1; n--) {
    for (let i = 0; i < volgorde.length; i++) {
      if (niveau[volgorde[i]] < n) continue;
      let j = i;
      while (j + 1 < volgorde.length && niveau[volgorde[j + 1]] >= n) j++;
      volgorde.splice(i, j - i + 1, ...volgorde.slice(i, j + 1).reverse());
      i = j;
    }
  }
  return { volgorde, niveau };
}

function herordenTekst(clusters, basis) {
  const { volgorde, niveau } = herorden(clusters, basis);
  return volgorde.map(i => (niveau[i] % 2 ? spiegel(clusters[i]) : clusters[i]));
}

/**
 * Runs van een regel (leesvolgorde) -> stukken in weergavevolgorde, links
 * naar rechts. Elk stuk heeft één richting en één opmaak; `text` staat in
 * leesvolgorde en `rtl` zegt hoe het getekend moet worden.
 */
export function visueleStukken(runs, basis) {
  const eenheden = [];
  for (const run of runs || []) {
    for (const c of tekenClusters(run?.text)) eenheden.push({ c, run });
  }
  const { volgorde, niveau } = herorden(eenheden.map(e => e.c), basis);
  const stukken = [];
  let vorige = null;
  for (const i of volgorde) {
    const rtl = niveau[i] % 2 === 1;
    const { c, run } = eenheden[i];
    if (vorige && vorige.rtl === rtl && vorige.run === run && vorige.index === i + (rtl ? 1 : -1)) {
      const stuk = stukken[stukken.length - 1];
      stuk.text = rtl ? c + stuk.text : stuk.text + c;
    } else {
      stukken.push({ ...run, text: c, rtl });
    }
    vorige = { rtl, run, index: i };
  }
  return stukken;
}

/**
 * Wat fontkit moet krijgen om `stuk` in de juiste weergave te tekenen. Fontkit
 * keert Arabisch en Hebreeuws schrift zelf om (en vormt het), maar spiegelt
 * geen haakjes, en behandelt Arabisch-Indische cijfers ook als
 * rechts-naar-links.
 */
export function voorFontkit(stuk) {
  const tekst = String(stuk?.text ?? '');
  if (stuk?.rtl) {
    return heeftRtl(tekst) ? spiegel(tekst) : tekenClusters(spiegel(tekst)).reverse().join('');
  }
  return /^[\u0660-\u0669\u06F0-\u06F9\u066B\u066C]+$/.test(tekst) ? [...tekst].reverse().join('') : tekst;
}

/**
 * Een regel uit de spans van de tekstlaag opbouwen in leesvolgorde.
 *
 * items: [{ text, dir, pdfX, pdfWidth, fontSize }] - `text` en `dir` zoals
 *        pdf.js ze geeft (per item al in leesvolgorde), in een willekeurige
 *        volgorde.
 * Retour: { text, pieces: [{ text, item }], basis, left, right, kolommen,
 *        onleesbaar, varianten } - `varianten` zijn de regel zoals de glyfen in
 *        het bestand kunnen staan (weergave- en leesvolgorde, ruwe vormen), om
 *        de oude tekst terug te vinden. `kolommen`: er zit een groot gat in de
 *        regel; `onleesbaar`: het lettertype heeft geen bruikbare tekencodes.
 */
export function leesRtlRegel(items) {
  const lijst = (items || []).map((it, item) => ({ ...it, item }))
    .filter(it => String(it.text ?? '') !== '')
    .sort((a, b) => (Number(a.pdfX) || 0) - (Number(b.pdfX) || 0));
  const eenheden = [];   // weergavevolgorde
  let kolommen = false;
  let eind = null;
  let links = Infinity;
  let rechts = -Infinity;
  for (const it of lijst) {
    const x = Number(it.pdfX) || 0;
    const fs = Number(it.fontSize) || 10;
    const leeg = !String(it.text).trim();
    let visueel = tekenClusters(it.text);
    // Binnen een item gaf pdf.js de leesvolgorde: terug naar de weergave.
    if (it.dir === 'rtl') visueel = herordenTekst(visueel, 'rtl');
    if (!leeg) {
      if (eind !== null) {
        const gat = x - eind;
        if (gat > 2.5 * fs) kolommen = true;
        if (gat > 0.15 * fs && eenheden.length && eenheden[eenheden.length - 1].c !== ' ') {
          eenheden.push({ c: ' ', item: it.item });
        }
      }
      links = Math.min(links, x);
      rechts = Math.max(rechts, x + (Number(it.pdfWidth) || 0));
      eind = x + (Number(it.pdfWidth) || 0);
    } else if (!eenheden.length || eenheden[eenheden.length - 1].c === ' ') {
      continue;
    }
    for (const c of visueel) eenheden.push({ c: leeg ? ' ' : c, item: it.item });
  }
  while (eenheden.length && eenheden[eenheden.length - 1].c === ' ') eenheden.pop();

  const ruw = eenheden.map(e => e.c).join('');
  const basis = basisRichting(ruw);
  const { volgorde, niveau } = herorden(eenheden.map(e => e.c), basis);
  const pieces = [];
  for (const i of volgorde) {
    const e = eenheden[i];
    const c = zonderPresentatievormen(niveau[i] % 2 ? spiegel(e.c) : e.c);
    const laatste = pieces[pieces.length - 1];
    if (laatste && laatste.item === e.item) laatste.text += c;
    else pieces.push({ text: c, item: e.item });
  }
  const text = pieces.map(p => p.text).join('');
  const rauwLees = volgorde.map(i => eenheden[i].c).join('');
  const invoer = (items || []).map(it => it.text ?? '').join('');
  return {
    text,
    pieces,
    basis,
    left: Number.isFinite(links) ? links : 0,
    right: Number.isFinite(rechts) ? rechts : 0,
    kolommen,
    onleesbaar: /[\uFFFD\uE000-\uF8FF\u0000-\u0008\u000E-\u001F]/.test(invoer),
    varianten: [...new Set([ruw, rauwLees, invoer])],
  };
}

/**
 * Staat de regelstand (`lineRtl`) voor regel i van een tekstbewerking: waar de
 * rechterkant ligt, als afstand langs de baseline vanaf het regelanker.
 */
export function rtlRechterkant(edit, lineIndex) {
  const lijst = edit?.lineRtl;
  if (!Array.isArray(lijst) || lijst.length === 0) return null;
  const item = lijst[Math.min(Math.max(0, lineIndex), lijst.length - 1)];
  return item && Number.isFinite(Number(item.right)) ? Number(item.right) : null;
}
