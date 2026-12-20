// De leesweergave van een EPUB-tabblad: een balk met bediening, een zijpaneel
// (inhoud, zoeken) en één hoofdstuk tegelijk in een iframe zonder scripts.
//
// Het boek is onbetrouwbare inhoud (epub-veilig.js): de iframe heeft alleen
// `allow-same-origin` (zodat de lezer er klikken, toetsen en scrollen kan
// volgen) en geen `allow-scripts`; er loopt dus geen script uit het boek.
// Tekst uit het boek komt in de lezer altijd via textContent, nooit als HTML.
//
// Eén weergave voor alle EPUB-tabbladen; per tabblad een sessie met het boek
// en de leesstand. Het tabblad zelf (doc.epub) bevat alleen lichte gegevens;
// het boek staat hier, buiten de reactieve opslag.

import i18next from '../i18n/config.js';
import { vlakInhoud, inhoudsItemVoorSpine } from './epub-boek.js';
import { maakVeilig, htmlBronnen, cssBronnen, htmlNaarTekst, escapeAttr, CSP } from './epub-veilig.js';
import { zoekInBoek, vindTreffers } from './epub-zoek.js';
import { isExterneLink } from './epub-pad.js';
import {
  leesStand, bewaarStand, standaardInstellingen, normaliseerInstellingen, normaliseerStand,
  stapTekst, BREEDTES, THEMAS,
} from './epub-stand.js';
import { LEZER_CSS } from './epub-lezerstijl.js';

const t = (sleutel, opties) => i18next.t(`epub.${sleutel}`, { ns: 'dialogs', ...opties });

const MAX_BRONNEN = 400;
const MAX_TREFFERS = 300;
const MIME = {
  png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp',
  svg: 'image/svg+xml', avif: 'image/avif', bmp: 'image/bmp',
  woff: 'font/woff', woff2: 'font/woff2', ttf: 'font/ttf', otf: 'font/otf',
};
const RTL = new Set(['ar', 'he', 'fa', 'ur']);

/** @type {Map<string, any>} doc.id -> sessie */
const sessies = new Map();
let ui = null;
let actief = null;       // de sessie die nu getoond wordt
let laadTeller = 0;
let huidigeUrls = [];    // blob-adressen van het getoonde hoofdstuk
let geladen = false;     // staat het hoofdstuk in de iframe?
let bewaarTimer = null;
let voortgangFrame = 0;
let zoekTimer = null;
let zoekTeller = 0;
let doelFractie = null;  // tot de lezer zelf scrolt: de plek die we terugzetten

const klem = (n, lo, hi) => Math.min(hi, Math.max(lo, n));
const klemRond = (i, n) => ((i % n) + n) % n;

// ── Sessies ────────────────────────────────────────────────────────────────

/**
 * Meld een geopend boek aan voor een tabblad.
 * @param {{id: string, filePath: string|null}} doc
 * @param {import('./epub-boek.js').Book} boek
 */
export function registreerBoek(doc, boek) {
  const sleutel = doc.filePath || doc.id;
  const bewaard = leesStand(sleutel);
  const stand = normaliseerStand(bewaard || {}, boek.spine.length);
  sessies.set(doc.id, {
    doc, boek, sleutel, zoekTeksten: [],
    hoofdstuk: stand.hoofdstuk, fractie: stand.fractie,
    instellingen: bewaard ? bewaard.instellingen : standaardInstellingen(),
    inhoud: vlakInhoud(boek.toc),
    naarSpine: new Map(boek.spine.map((s, i) => [s.pad, i])),
    zoek: { vraag: '', treffers: [], index: -1, actiefNummer: null, actiefSpine: -1 },
    paneel: null,
  });
}

export function heeftSessie(doc) { return !!doc && sessies.has(doc.id); }

/** Voor het scenario en foutopsporing: wat staat er nu in de lezer? */
export function lezerStand() {
  if (!actief) return null;
  return { hoofdstuk: actief.hoofdstuk, fractie: actief.fractie, instellingen: { ...actief.instellingen }, aantal: actief.boek.spine.length };
}

/** Het tabblad sluit: stand bewaren, adressen vrijgeven, sessie weg. */
export function sluitEpubDocument(doc) {
  const s = doc && sessies.get(doc.id);
  if (!s) return;
  bewaarNu(s);
  if (actief === s) verbergWeergave();
  sessies.delete(doc.id);
}

/** Toon het boek van dit tabblad, of (null) verberg de leesweergave. */
export function zetEpubDocument(doc) {
  const s = doc ? sessies.get(doc.id) : null;
  if (!s) { verbergWeergave(); return; }
  toonWeergave(s);
}

// ── Opbouw van de weergave ─────────────────────────────────────────────────

function el(tag, klasse, tekst) {
  const e = document.createElement(tag);
  if (klasse) e.className = klasse;
  if (tekst != null) e.textContent = tekst;
  return e;
}

function knop(klasse, tekst, klik) {
  const b = el('button', `epub-knop ${klasse}`, tekst);
  b.type = 'button';
  b.addEventListener('click', klik);
  return b;
}

function keuze(klasse, waarden, verander) {
  const s = el('select', `epub-keuze ${klasse}`);
  for (const waarde of waarden) {
    const o = document.createElement('option');
    o.value = waarde;
    s.appendChild(o);
  }
  s.addEventListener('change', () => verander(s.value));
  return s;
}

function etiket(e, tekst) {
  e.title = tekst;
  e.setAttribute('aria-label', tekst);
}

function bouwUi() {
  if (ui) return ui;
  const root = el('div', 'epub-view');
  root.id = 'epub-view';
  root.tabIndex = -1;

  const hotspot = el('div', 'epub-hotspot');
  const balk = el('div', 'epub-bar');
  balk.setAttribute('role', 'toolbar');
  const inhoudKnop = knop('epub-knop-inhoud', '☰', () => zetPaneel(actief?.paneel === 'inhoud' ? null : 'inhoud'));
  const vorig = knop('epub-knop-vorig', '◀', () => gaHoofdstuk(-1));
  const volgend = knop('epub-knop-volgend', '▶', () => gaHoofdstuk(1));
  const titel = el('span', 'epub-titel');
  const hoofdstukLabel = el('span', 'epub-hoofdstuk');
  const ruimte = el('span', 'epub-ruimte');
  const voortgang = el('span', 'epub-voortgang');
  const kleiner = knop('epub-knop-kleiner', 'A−', () => verandertekst(-1));
  const groter = knop('epub-knop-groter', 'A+', () => verandertekst(1));
  const breedte = keuze('epub-keuze-breedte', Object.keys(BREEDTES), (w) => zetInstelling({ breedte: w }));
  const thema = keuze('epub-keuze-thema', THEMAS, (w) => zetInstelling({ thema: w }));
  const zoekKnop = knop('epub-knop-zoek', '⌕', () => openZoek());
  const schermKnop = knop('epub-knop-scherm', '⛶', () => wisselVolScherm());
  balk.append(inhoudKnop, vorig, volgend, titel, hoofdstukLabel, ruimte, voortgang, kleiner, groter, breedte, thema, zoekKnop, schermKnop);

  const lijf = el('div', 'epub-lijf');
  const zijpaneel = el('div', 'epub-zijpaneel');
  zijpaneel.hidden = true;
  const paneelKop = el('div', 'epub-paneelkop');
  const paneelTitel = el('span', 'epub-paneeltitel');
  const paneelSluit = knop('epub-paneel-sluit', '✕', () => zetPaneel(null));
  paneelKop.append(paneelTitel, paneelSluit);

  const inhoudLijst = el('div', 'epub-inhoudlijst');
  const zoekBlok = el('div', 'epub-zoekblok');
  const zoekInvoer = el('input', 'epub-zoekinvoer');
  zoekInvoer.type = 'text';
  zoekInvoer.setAttribute('autocomplete', 'off');
  const zoekStatus = el('div', 'epub-zoekstatus');
  const zoekLijst = el('div', 'epub-zoeklijst');
  zoekBlok.append(zoekInvoer, zoekStatus, zoekLijst);
  zijpaneel.append(paneelKop, inhoudLijst, zoekBlok);

  const frame = document.createElement('iframe');
  frame.className = 'epub-frame';
  frame.setAttribute('sandbox', 'allow-same-origin');
  frame.setAttribute('referrerpolicy', 'no-referrer');

  lijf.append(zijpaneel, frame);
  root.append(hotspot, balk, lijf);
  (document.querySelector('.main-view') || document.body).appendChild(root);

  ui = {
    root, balk, hotspot, titel, hoofdstukLabel, voortgang, vorig, volgend, kleiner, groter,
    breedte, thema, schermKnop, zijpaneel, paneelTitel, paneelSluit, inhoudLijst, zoekBlok,
    zoekInvoer, zoekStatus, zoekLijst, frame, inhoudKnop, zoekKnop,
  };

  hotspot.addEventListener('mouseenter', () => balk.classList.add('epub-bar-zichtbaar'));
  balk.addEventListener('mouseleave', () => { if (!balk.contains(document.activeElement)) balk.classList.remove('epub-bar-zichtbaar'); });
  balk.addEventListener('focusin', () => balk.classList.add('epub-bar-zichtbaar'));
  balk.addEventListener('focusout', () => { if (!balk.matches(':hover')) balk.classList.remove('epub-bar-zichtbaar'); });
  zoekInvoer.addEventListener('input', () => {
    clearTimeout(zoekTimer);
    zoekTimer = setTimeout(() => voerZoekUit(zoekInvoer.value), 300);
  });
  zoekInvoer.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter') return;
    e.preventDefault();
    e.stopPropagation();
    clearTimeout(zoekTimer);
    const s = actief;
    if (!s) return;
    if (s.zoek.vraag !== zoekInvoer.value.trim() || s.zoek.treffers.length === 0) voerZoekUit(zoekInvoer.value);
    else gaNaarTreffer(klemRond(s.zoek.index + (e.shiftKey ? -1 : 1), s.zoek.treffers.length), { focusInvoer: true });
  });
  new MutationObserver(werkSchermKnopBij).observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });
  window.addEventListener('pagehide', () => { if (actief) bewaarNu(actief); });
  i18next.on?.('languageChanged', werkTekstenBij);
  werkTekstenBij();
  return ui;
}

/** Zet alle vaste teksten van de weergave in de huidige taal. */
function werkTekstenBij() {
  if (!ui) return;
  ui.balk.setAttribute('aria-label', t('bar'));
  etiket(ui.inhoudKnop, t('contents'));
  etiket(ui.vorig, t('previousChapter'));
  etiket(ui.volgend, t('nextChapter'));
  etiket(ui.kleiner, t('smallerText'));
  etiket(ui.groter, t('largerText'));
  etiket(ui.zoekKnop, t('find'));
  etiket(ui.breedte, t('lineWidth'));
  etiket(ui.thema, t('theme'));
  const namen = { smal: 'widthNarrow', normaal: 'widthNormal', breed: 'widthWide', licht: 'themeLight', sepia: 'themeSepia', donker: 'themeDark' };
  for (const o of ui.breedte.options) o.textContent = t(namen[o.value]);
  for (const o of ui.thema.options) o.textContent = t(namen[o.value]);
  ui.zoekInvoer.placeholder = t('findPlaceholder');
  ui.zoekInvoer.setAttribute('aria-label', t('findPlaceholder'));
  ui.frame.title = t('readerLabel');
  etiket(ui.paneelSluit, t('closePanel'));
  if (ui.zijpaneel.hidden === false) ui.paneelTitel.textContent = t(actief?.paneel === 'zoek' ? 'findTitle' : 'contents');
  werkSchermKnopBij();
}

function inVolScherm() { return document.documentElement.classList.contains('presentation-mode'); }

function werkSchermKnopBij() {
  if (!ui) return;
  const aan = inVolScherm();
  etiket(ui.schermKnop, t(aan ? 'exitFullscreen' : 'fullscreen'));
  const veranderd = ui.schermKnop.getAttribute('aria-pressed') !== String(aan);
  ui.schermKnop.setAttribute('aria-pressed', String(aan));
  if (!aan) ui.balk.classList.remove('epub-bar-zichtbaar');
  // Net schermvullend geworden: de balk gaat weg tot de muis de bovenrand raakt.
  if (aan && veranderd) {
    ui.balk.classList.remove('epub-bar-zichtbaar');
    if (ui.balk.contains(document.activeElement)) document.activeElement.blur();
  }
}

// ── Tonen en verbergen ─────────────────────────────────────────────────────

function toonWeergave(s) {
  bouwUi();
  if (actief === s && ui.root.classList.contains('epub-aan')) return;
  if (actief && actief !== s) { bewaarNu(actief); wisFrame(); }
  actief = s;
  ui.root.classList.add('epub-aan');
  document.documentElement.classList.add('epub-tab-actief');
  werkTekstenBij();
  zetPaneel(s.paneel, { focus: false });
  werkBar();
  window.addEventListener('keydown', opToets, true);
  laadHoofdstuk(s.hoofdstuk, { fractie: s.fractie });
}

function verbergWeergave() {
  if (!ui || !ui.root.classList.contains('epub-aan')) { actief = null; return; }
  if (actief) bewaarNu(actief);
  window.removeEventListener('keydown', opToets, true);
  ui.root.classList.remove('epub-aan');
  document.documentElement.classList.remove('epub-tab-actief');
  ui.balk.classList.remove('epub-bar-zichtbaar');
  wisFrame();
  actief = null;
}

function wisFrame() {
  laadTeller++;
  geladen = false;
  clearTimeout(bewaarTimer);
  cancelAnimationFrame(voortgangFrame);
  if (ui) ui.frame.srcdoc = '';
  vrijgeven();
}

function vrijgeven() {
  for (const u of huidigeUrls) URL.revokeObjectURL(u);
  huidigeUrls = [];
}

function bewaarNu(s) {
  clearTimeout(bewaarTimer);
  bewaarStand(s.sleutel, { hoofdstuk: s.hoofdstuk, fractie: s.fractie, instellingen: s.instellingen });
}

function planBewaren() {
  clearTimeout(bewaarTimer);
  const s = actief;
  bewaarTimer = setTimeout(() => { if (s && actief === s) bewaarNu(s); }, 500);
}

// ── Hoofdstukken laden ─────────────────────────────────────────────────────

function mimeVan(boek, pad) {
  const ext = pad.split('.').pop().toLowerCase();
  return MIME[ext] || boek.mediaTypeVan(pad) || 'application/octet-stream';
}

async function bouwPagina(s, index) {
  const { boek } = s;
  const item = boek.spine[index];
  const html = await boek.leesTekst(item.pad);
  const bron = htmlBronnen(html, item.pad);
  const stijlen = new Map();
  const paden = new Set([...bron.afbeeldingen, ...bron.css]);
  for (const p of bron.stijlbladen) {
    if (!boek.heeft(p)) continue;
    const css = await boek.leesTekst(p);
    stijlen.set(p, css);
    for (const q of cssBronnen(css, p)) paden.add(q);
  }
  const urls = new Map();
  const gemaakt = [];
  try {
    for (const p of paden) {
      if (urls.size >= MAX_BRONNEN) break;
      if (boek.verborgen.has(p) || !boek.heeft(p)) continue;
      const bytes = await boek.lees(p);
      const url = URL.createObjectURL(new Blob([bytes], { type: mimeVan(boek, p) }));
      urls.set(p, url);
      gemaakt.push(url);
    }
    const veilig = maakVeilig(html, { basisPad: item.pad, urls, stijlen, spineVan: (p) => (s.naarSpine.has(p) ? s.naarSpine.get(p) : -1) });
    const i = s.instellingen;
    const taal = (boek.metadata.taal || '').split('-')[0].toLowerCase();
    const pagina = `<!DOCTYPE html><html lang="${escapeAttr(boek.metadata.taal || 'en')}"${RTL.has(taal) ? ' dir="rtl"' : ''} data-thema="${i.thema}" style="--schaal:${i.tekst / 100};--breedte:${BREEDTES[i.breedte]}px">`
      + `<head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${CSP}"><title>${escapeAttr(veilig.titel || boek.metadata.titel || '')}</title>`
      + `${veilig.kop}<style>${LEZER_CSS}</style></head>`
      + `<body><div id="epub-inhoud"${veilig.lichaamKlasse ? ` class="${escapeAttr(veilig.lichaamKlasse)}"` : ''}>${veilig.lichaam}</div></body></html>`;
    return { html: pagina, urls: gemaakt };
  } catch (e) {
    for (const u of gemaakt) URL.revokeObjectURL(u);
    throw e;
  }
}

async function laadHoofdstuk(index, { fractie = 0, fragment = '' } = {}) {
  const s = actief;
  if (!s) return;
  index = klem(index, 0, s.boek.spine.length - 1);
  const token = ++laadTeller;
  geladen = false;
  s.hoofdstuk = index;
  s.fractie = fractie;
  werkBar();
  markeerInhoud();
  let pakket;
  try {
    pakket = await bouwPagina(s, index);
  } catch (e) {
    if (token !== laadTeller) return;
    console.warn('[epub] hoofdstuk niet te tonen:', e);
    ui.frame.srcdoc = `<!DOCTYPE html><meta charset="utf-8"><body style="padding:24px">${escapeAttr(t('chapterFailed', { error: e?.message || String(e) }))}</body>`;
    return;
  }
  if (token !== laadTeller || actief !== s) {
    for (const u of pakket.urls) URL.revokeObjectURL(u);
    return;
  }
  vrijgeven();
  huidigeUrls = pakket.urls;
  ui.frame.addEventListener('load', () => naLaden(token, fractie, fragment), { once: true });
  ui.frame.srcdoc = pakket.html;
}

function naLaden(token, fractie, fragment) {
  if (token !== laadTeller || !actief) return;
  const s = actief;
  const d = ui.frame.contentDocument;
  if (!d || !d.body) return;
  geladen = true;
  koppelDocument(d);
  const zoekHier = s.zoek.vraag && s.zoek.actiefSpine === s.hoofdstuk;
  if (s.zoek.vraag) markeerTreffers(d, s.zoek.vraag, s.zoek.actiefNummer, zoekHier);
  const actiefMark = zoekHier ? d.querySelector('mark.epub-actief') : null;
  if (fragment) {
    scrollNaarFragment(d, fragment);
  } else if (actiefMark) {
    actiefMark.scrollIntoView({ block: 'center' });
  } else {
    doelFractie = fractie;
    zetFractie(d, fractie);
    // Afbeeldingen veranderen de hoogte nog: de plek blijft kloppen tot de lezer zelf scrolt.
    setTimeout(() => { if (doelFractie === fractie && token === laadTeller) doelFractie = null; }, 1500);
  }
  werkVoortgang();
}

function scrollEl(d) { return d.scrollingElement || d.documentElement; }

function zetFractie(d, fractie) {
  const e = scrollEl(d);
  const max = Math.max(0, e.scrollHeight - e.clientHeight);
  e.scrollTop = Math.round(klem(fractie, 0, 1) * max);
}

function leesFractie(d) {
  const e = scrollEl(d);
  const max = e.scrollHeight - e.clientHeight;
  return max > 0 ? klem(e.scrollTop / max, 0, 1) : 0;
}

function scrollNaarFragment(d, frag) {
  if (!frag) { scrollEl(d).scrollTop = 0; return; }
  let doel = null;
  try { doel = d.getElementById(frag) || d.getElementsByName(frag)[0]; } catch { /* ongeldige naam */ }
  if (doel) doel.scrollIntoView({ block: 'start' });
}

/** Koppel klikken, toetsen en scrollen van het getoonde hoofdstuk aan de lezer. */
function koppelDocument(d) {
  d.addEventListener('keydown', opToets, true);
  const gebruiker = () => { doelFractie = null; };
  for (const naam of ['wheel', 'mousedown', 'touchstart']) d.addEventListener(naam, gebruiker, { passive: true });
  d.addEventListener('scroll', () => {
    cancelAnimationFrame(voortgangFrame);
    voortgangFrame = requestAnimationFrame(() => {
      if (!actief) return;
      actief.fractie = leesFractie(d);
      werkVoortgang();
      planBewaren();
    });
  }, { passive: true });
  // Afbeeldingen die later laden schuiven de tekst: zolang de lezer niet zelf scrolde, de plek vasthouden.
  d.addEventListener('load', () => { if (doelFractie !== null) zetFractie(d, doelFractie); }, true);
  d.addEventListener('mousemove', (e) => { if (inVolScherm() && e.clientY < 8) ui.balk.classList.add('epub-bar-zichtbaar'); });
  d.addEventListener('click', (e) => {
    const a = e.target && e.target.closest ? e.target.closest('a') : null;
    if (!a) return;
    e.preventDefault();
    const extern = a.getAttribute('data-extern');
    if (extern) {
      if (isExterneLink(extern)) import('../core/extern-openen.js').then((m) => m.openExtern(extern)).catch(() => {});
      return;
    }
    const spine = a.getAttribute('data-spine');
    const frag = a.getAttribute('data-frag') || '';
    if (spine !== null && spine !== '') gaNaar(Number(spine), { fragment: frag });
    else if (a.hasAttribute('data-frag')) scrollNaarFragment(d, frag);
  });
}

// ── Navigeren ──────────────────────────────────────────────────────────────

function gaNaar(index, opties = {}) {
  const s = actief;
  if (!s || !Number.isInteger(index) || index < 0 || index >= s.boek.spine.length) return;
  if (index === s.hoofdstuk && geladen) {
    const d = ui.frame.contentDocument;
    if (d) { doelFractie = null; scrollNaarFragment(d, opties.fragment || ''); return; }
  }
  laadHoofdstuk(index, opties);
  bewaarNu(s);
}

function gaHoofdstuk(richting, { naarEinde = false } = {}) {
  const s = actief;
  if (!s) return;
  const doel = s.hoofdstuk + richting;
  if (doel < 0 || doel >= s.boek.spine.length) return;
  laadHoofdstuk(doel, { fractie: naarEinde ? 1 : 0 });
  bewaarNu(s);
}

/** Een scherm vooruit of terug; aan het eind naar het volgende of vorige hoofdstuk. */
function scrollScherm(richting) {
  const d = ui?.frame.contentDocument;
  if (!d || !geladen) return;
  const e = scrollEl(d);
  const stap = Math.max(40, Math.round(e.clientHeight * 0.9));
  const max = e.scrollHeight - e.clientHeight;
  doelFractie = null;
  if (richting > 0) {
    if (e.scrollTop >= max - 2) gaHoofdstuk(1);
    else e.scrollTop = Math.min(max, e.scrollTop + stap);
  } else if (e.scrollTop <= 1) gaHoofdstuk(-1, { naarEinde: true });
  else e.scrollTop = Math.max(0, e.scrollTop - stap);
}

function ga(naarBegin, heelBoek) {
  const s = actief;
  if (!s) return;
  if (heelBoek) { laadHoofdstuk(naarBegin ? 0 : s.boek.spine.length - 1, { fractie: naarBegin ? 0 : 1 }); return; }
  const d = ui.frame.contentDocument;
  if (!d || !geladen) return;
  doelFractie = null;
  scrollEl(d).scrollTop = naarBegin ? 0 : scrollEl(d).scrollHeight;
}

// ── Balk en voortgang ──────────────────────────────────────────────────────

function hoofdstukNaam(s, index) {
  const i = inhoudsItemVoorSpine(s.inhoud, index);
  const label = i >= 0 ? s.inhoud[i].label : '';
  return label || t('untitledChapter', { n: index + 1 });
}

function werkBar() {
  const s = actief;
  if (!s || !ui) return;
  const n = s.boek.spine.length;
  ui.titel.textContent = s.boek.metadata.titel || s.doc.fileName || '';
  ui.titel.title = [s.boek.metadata.titel, s.boek.metadata.auteur].filter(Boolean).join(' – ');
  ui.hoofdstukLabel.textContent = hoofdstukNaam(s, s.hoofdstuk);
  ui.hoofdstukLabel.title = t('chapterOf', { n: s.hoofdstuk + 1, total: n });
  ui.vorig.disabled = s.hoofdstuk <= 0;
  ui.volgend.disabled = s.hoofdstuk >= n - 1;
  ui.breedte.value = s.instellingen.breedte;
  ui.thema.value = s.instellingen.thema;
  ui.root.dataset.thema = s.instellingen.thema;
  werkVoortgang();
}

function werkVoortgang() {
  const s = actief;
  if (!s || !ui) return;
  const n = s.boek.spine.length;
  const procent = Math.round(((s.hoofdstuk + s.fractie) / n) * 100);
  ui.voortgang.textContent = t('progress', { percent: klem(procent, 0, 100) });
  ui.voortgang.title = t('chapterOf', { n: s.hoofdstuk + 1, total: n });
}

// ── Instellingen ───────────────────────────────────────────────────────────

function zetInstelling(deel) {
  const s = actief;
  if (!s) return;
  s.instellingen = normaliseerInstellingen({ ...s.instellingen, ...deel });
  const d = ui.frame.contentDocument;
  if (d && geladen) {
    const fractie = leesFractie(d);
    const r = d.documentElement;
    r.dataset.thema = s.instellingen.thema;
    r.style.setProperty('--schaal', String(s.instellingen.tekst / 100));
    r.style.setProperty('--breedte', `${BREEDTES[s.instellingen.breedte]}px`);
    requestAnimationFrame(() => { if (actief === s) zetFractie(d, fractie); });
  }
  werkBar();
  bewaarNu(s);
}

function verandertekst(richting) {
  const s = actief;
  if (s) zetInstelling({ tekst: stapTekst(s.instellingen.tekst, richting) });
}

// ── Zijpaneel: inhoud en zoeken ────────────────────────────────────────────

function zetPaneel(naam, { focus = true } = {}) {
  const s = actief;
  if (s) s.paneel = naam;
  if (!ui) return;
  ui.zijpaneel.hidden = !naam;
  ui.inhoudLijst.hidden = naam !== 'inhoud';
  ui.zoekBlok.hidden = naam !== 'zoek';
  ui.paneelTitel.textContent = t(naam === 'zoek' ? 'findTitle' : 'contents');
  ui.root.classList.toggle('epub-paneel-open', !!naam);
  if (naam === 'inhoud') bouwInhoudLijst();
  if (naam === 'zoek' && focus) { ui.zoekInvoer.focus(); ui.zoekInvoer.select(); }
  if (!naam && s && s.zoek.vraag) wisZoek();
}

function bouwInhoudLijst() {
  const s = actief;
  if (!s) return;
  ui.inhoudLijst.textContent = '';
  const heeftInhoud = s.inhoud.length > 0;
  if (!heeftInhoud) ui.inhoudLijst.appendChild(el('div', 'epub-leeg', t('noContents')));
  const items = heeftInhoud
    ? s.inhoud
    : s.boek.spine.map((_, i) => ({ label: t('untitledChapter', { n: i + 1 }), spine: i, niveau: 0, fragment: '' }));
  for (const item of items) {
    const b = el('button', 'epub-inhoudsitem', item.label || t('untitledChapter', { n: item.spine + 1 }));
    b.type = 'button';
    b.style.paddingInlineStart = `${8 + (item.niveau || 0) * 14}px`;
    b.dataset.spine = String(item.spine);
    b.disabled = item.spine < 0;
    b.addEventListener('click', () => gaNaar(item.spine, { fragment: item.fragment || '' }));
    ui.inhoudLijst.appendChild(b);
  }
  markeerInhoud();
}

function markeerInhoud() {
  const s = actief;
  if (!s || !ui) return;
  const huidig = s.inhoud.length ? inhoudsItemVoorSpine(s.inhoud, s.hoofdstuk) : s.hoofdstuk;
  const knoppen = [...ui.inhoudLijst.querySelectorAll('.epub-inhoudsitem')];
  const offset = knoppen.length - (s.inhoud.length || s.boek.spine.length);
  knoppen.forEach((b, i) => b.classList.toggle('epub-huidig', i - offset === huidig));
}

function openZoek() {
  zetPaneel('zoek');
}

function wisZoek() {
  const s = actief;
  if (!s) return;
  s.zoek = { vraag: '', treffers: [], index: -1, actiefNummer: null, actiefSpine: -1 };
  zoekTeller++;
  ui.zoekInvoer.value = '';
  ui.zoekStatus.textContent = '';
  ui.zoekLijst.textContent = '';
  const d = ui.frame.contentDocument;
  if (d && geladen) wisMarkeringen(d);
}

async function voerZoekUit(ruweVraag) {
  const s = actief;
  if (!s) return;
  const vraag = String(ruweVraag || '').trim();
  const token = ++zoekTeller;
  s.zoek = { vraag: '', treffers: [], index: -1, actiefNummer: null, actiefSpine: -1 };
  ui.zoekLijst.textContent = '';
  const d0 = ui.frame.contentDocument;
  if (d0 && geladen) wisMarkeringen(d0);
  if (vraag.length < 2) { ui.zoekStatus.textContent = ''; return; }
  ui.zoekStatus.textContent = t('searching');
  const n = s.boek.spine.length;
  for (let i = 0; i < n; i++) {
    if (s.zoekTeksten[i] === undefined) {
      try { s.zoekTeksten[i] = htmlNaarTekst(await s.boek.leesTekst(s.boek.spine[i].pad)); } catch { s.zoekTeksten[i] = ''; }
      if (i % 4 === 3) await new Promise((r) => setTimeout(r, 0));
    }
    if (token !== zoekTeller || actief !== s) return;
  }
  const treffers = zoekInBoek(s.zoekTeksten, vraag, { max: MAX_TREFFERS });
  s.zoek = { vraag, treffers, index: -1, actiefNummer: null, actiefSpine: -1 };
  ui.zoekStatus.textContent = treffers.length === 0 ? t('noResults')
    : (treffers.length >= MAX_TREFFERS ? t('resultsLimited', { count: MAX_TREFFERS }) : t('results', { count: treffers.length }));
  treffers.forEach((tr, i) => {
    const b = el('button', 'epub-treffer-item');
    b.type = 'button';
    const kop = el('span', 'epub-treffer-kop', hoofdstukNaam(s, tr.spine));
    const regel = el('span', 'epub-treffer-regel');
    regel.append(document.createTextNode(`…${tr.voor}`), el('strong', null, tr.treffer), document.createTextNode(`${tr.na}…`));
    b.append(kop, regel);
    b.addEventListener('click', () => gaNaarTreffer(i));
    ui.zoekLijst.appendChild(b);
  });
  const d = ui.frame.contentDocument;
  if (d && geladen) markeerTreffers(d, vraag, null, false);
  if (treffers.length) gaNaarTreffer(0, { focusInvoer: true });
}

function gaNaarTreffer(i, { focusInvoer = false } = {}) {
  const s = actief;
  if (!s || !s.zoek.treffers[i]) return;
  const tr = s.zoek.treffers[i];
  s.zoek.index = i;
  s.zoek.actiefNummer = tr.nummer;
  s.zoek.actiefSpine = tr.spine;
  [...ui.zoekLijst.children].forEach((b, k) => b.classList.toggle('epub-huidig', k === i));
  if (ui.zoekLijst.children[i]) ui.zoekLijst.children[i].scrollIntoView({ block: 'nearest' });
  const d = ui.frame.contentDocument;
  if (tr.spine === s.hoofdstuk && geladen && d) {
    markeerTreffers(d, s.zoek.vraag, tr.nummer, true);
    const m = d.querySelector('mark.epub-actief');
    if (m) m.scrollIntoView({ block: 'center' });
  } else {
    laadHoofdstuk(tr.spine, { fractie: 0 });
  }
  if (focusInvoer) ui.zoekInvoer.focus();
}

function wisMarkeringen(d) {
  for (const m of [...d.querySelectorAll('mark.epub-treffer')]) {
    const ouder = m.parentNode;
    if (!ouder) continue;
    while (m.firstChild) ouder.insertBefore(m.firstChild, m);
    ouder.removeChild(m);
    ouder.normalize();
  }
}

/** Markeer alle treffers van `vraag` in het getoonde hoofdstuk; treffer `actiefNummer` valt op. */
function markeerTreffers(d, vraag, actiefNummer, actiefHier) {
  wisMarkeringen(d);
  const wortel = d.getElementById('epub-inhoud');
  if (!wortel || !vraag) return;
  const knopen = [];
  let tekst = '';
  const lopen = d.createTreeWalker(wortel, 4 /* NodeFilter.SHOW_TEXT */);
  for (let n = lopen.nextNode(); n; n = lopen.nextNode()) {
    const naam = n.parentNode && n.parentNode.nodeName;
    if (naam === 'SCRIPT' || naam === 'STYLE') continue;
    knopen.push({ n, start: tekst.length });
    tekst += n.nodeValue;
  }
  const treffers = vindTreffers(tekst, vraag);
  for (let k = treffers.length - 1; k >= 0; k--) {
    const { start, lengte } = treffers[k];
    const einde = start + lengte;
    for (let j = knopen.length - 1; j >= 0; j--) {
      const { n, start: ns } = knopen[j];
      const ne = ns + n.nodeValue.length;
      if (ne <= start || ns >= einde) continue;
      const r = d.createRange();
      r.setStart(n, Math.max(0, start - ns));
      r.setEnd(n, Math.min(n.nodeValue.length, einde - ns));
      const m = d.createElement('mark');
      m.className = 'epub-treffer' + (actiefHier && actiefNummer === k ? ' epub-actief' : '');
      r.surroundContents(m);
    }
  }
}

// ── Volledig scherm ────────────────────────────────────────────────────────

function wisselVolScherm() {
  import('../ui/chrome/fullscreen.js').then((m) => m.toggleFullscreen()).catch((e) => console.warn('[epub] volledig scherm mislukt:', e));
}

function verlaatVolScherm() {
  import('../ui/chrome/fullscreen.js').then((m) => m.exitFullscreen()).catch((e) => console.warn('[epub] volledig scherm verlaten mislukt:', e));
}

// ── Toetsen ────────────────────────────────────────────────────────────────

function isTypend(e) {
  const tag = String(e.target?.tagName || '').toUpperCase();
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || !!e.target?.isContentEditable;
}

function stop(e) { e.preventDefault(); e.stopPropagation(); }

function opToets(e) {
  const s = actief;
  if (!s || !ui || !ui.root.classList.contains('epub-aan')) return;
  if (document.querySelector('.modal-overlay, .dialog-overlay, [role="dialog"]')) return;
  const ctrl = e.ctrlKey || e.metaKey;
  const k = e.key;
  if (k === 'F11' && !ctrl && !e.altKey) { stop(e); wisselVolScherm(); return; }
  if (k === 'Escape') {
    if (s.paneel) { stop(e); zetPaneel(null); return; }
    if (inVolScherm()) { stop(e); verlaatVolScherm(); }
    return;
  }
  if (ctrl && !e.altKey && (k === 'f' || k === 'F')) { stop(e); openZoek(); return; }
  if (ctrl && !e.altKey && (k === '+' || k === '=')) { stop(e); verandertekst(1); return; }
  if (ctrl && !e.altKey && (k === '-' || k === '_')) { stop(e); verandertekst(-1); return; }
  if (ctrl && !e.altKey && k === '0') { stop(e); zetInstelling({ tekst: 100 }); return; }
  if (isTypend(e)) return;
  if (ctrl && !e.altKey && (k === 'Home' || k === 'End')) { stop(e); ga(k === 'Home', true); return; }
  if (ctrl || e.altKey) return;
  switch (k) {
    case 'ArrowRight': case 'PageDown': stop(e); scrollScherm(1); break;
    case ' ': stop(e); scrollScherm(e.shiftKey ? -1 : 1); break;
    case 'ArrowLeft': case 'PageUp': stop(e); scrollScherm(-1); break;
    case 'Home': stop(e); ga(true, false); break;
    case 'End': stop(e); ga(false, false); break;
    case 'ArrowDown': case 'ArrowUp': {
      const d = ui.frame.contentDocument;
      if (d && geladen) { stop(e); doelFractie = null; scrollEl(d).scrollTop += k === 'ArrowDown' ? 60 : -60; }
      break;
    }
    default:
  }
}
