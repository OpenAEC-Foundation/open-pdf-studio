// Favoriete kleuren (#1433): omrekenen tussen hex, RGB en HSV, invoer
// controleren en de lijst bewerken. Zuivere functies zonder app-imports; de
// opslag in de voorkeuren staat in solid/stores/favorieteKleurenStore.js.
//
// Een favoriet is { color: '#rrggbb', name?: string }. Een kleur wordt altijd
// als kleine letters '#rrggbb' bewaard, zodat een gekozen favoriet exact
// dezelfde waarde op de annotatie zet.

import { leesGetal } from './getal-invoer.js';

export const MAX_FAVORIETEN = 200;
export const MAX_NAAM = 60;

const HEX = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i;

/** '#rrggbb' (kleine letters) uit '#RRGGBB', 'RRGGBB' of '#RGB'; anders null. */
export function parseHex(tekst) {
  if (typeof tekst !== 'string') return null;
  const m = HEX.exec(tekst.trim());
  if (!m) return null;
  let h = m[1].toLowerCase();
  if (h.length === 3) h = h[0] + h[0] + h[1] + h[1] + h[2] + h[2];
  return '#' + h;
}

const hex2 = (n) => n.toString(16).padStart(2, '0');

/** [r, g, b] (gehele getallen 0-255) naar '#rrggbb'; ongeldig geeft null. */
export function rgbNaarHex(r, g, b) {
  for (const v of [r, g, b]) {
    if (!Number.isInteger(v) || v < 0 || v > 255) return null;
  }
  return '#' + hex2(r) + hex2(g) + hex2(b);
}

/** '#rrggbb' naar [r, g, b], of null. */
export function hexNaarRgb(hex) {
  const h = parseHex(hex);
  if (!h) return null;
  return [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
}

/** [r, g, b] (0-255) naar [h (0-360), s (0-100), v (0-100)], niet afgerond. */
export function rgbNaarHsv(r, g, b) {
  const rr = r / 255, gg = g / 255, bb = b / 255;
  const max = Math.max(rr, gg, bb), min = Math.min(rr, gg, bb), d = max - min;
  let h = 0;
  if (d !== 0) {
    if (max === rr) h = ((gg - bb) / d) % 6;
    else if (max === gg) h = (bb - rr) / d + 2;
    else h = (rr - gg) / d + 4;
    h *= 60;
    if (h < 0) h += 360;
  }
  return [h, max === 0 ? 0 : (d / max) * 100, max * 100];
}

/** [h (0-360), s (0-100), v (0-100)] naar de dichtstbijzijnde [r, g, b]. */
export function hsvNaarRgb(h, s, v) {
  const ss = s / 100, vv = v / 100;
  const c = vv * ss;
  const hh = (h % 360) / 60;
  const x = c * (1 - Math.abs((hh % 2) - 1));
  let r = 0, g = 0, b = 0;
  if (hh < 1) [r, g, b] = [c, x, 0];
  else if (hh < 2) [r, g, b] = [x, c, 0];
  else if (hh < 3) [r, g, b] = [0, c, x];
  else if (hh < 4) [r, g, b] = [0, x, c];
  else if (hh < 5) [r, g, b] = [x, 0, c];
  else [r, g, b] = [c, 0, x];
  const m = vv - c;
  return [r, g, b].map((k) => Math.round((k + m) * 255));
}

const GETAL = /^\d+(?:[.,]\d+)?$/;

// Drie getallen uit "a, b, c" (komma, puntkomma of spatie); optionele
// eenheidstekens (° en %) en een omhulling rgb(...)/hsv(...) worden genegeerd.
function driewaarden(tekst, naam) {
  if (typeof tekst !== 'string') return null;
  let t = tekst.trim();
  const m = new RegExp(`^${naam}\\s*\\((.*)\\)$`, 'i').exec(t);
  if (m) t = m[1];
  const delen = t.split(/[\s,;]+/).filter(Boolean).map((d) => d.replace(/[°%]$/, ''));
  if (delen.length !== 3 || !delen.every((d) => GETAL.test(d))) return null;
  return delen.map((d) => leesGetal(d));
}

/** '#rrggbb' uit "R, G, B" (elk een geheel getal 0-255), of null. */
export function parseRgb(tekst) {
  const w = driewaarden(tekst, 'rgb');
  if (!w || !w.every(Number.isInteger)) return null;
  return rgbNaarHex(w[0], w[1], w[2]);
}

/** Dichtstbijzijnde '#rrggbb' uit "H, S, V" (H 0-360, S en V 0-100), of null. */
export function parseHsv(tekst) {
  const w = driewaarden(tekst, 'hsv');
  if (!w) return null;
  const [h, s, v] = w;
  if (h > 360 || s > 100 || v > 100) return null;
  const [r, g, b] = hsvNaarRgb(h, s, v);
  return rgbNaarHex(r, g, b);
}

/** "R, G, B" voor een kleur, of ''. */
export function toonRgb(hex) {
  const rgb = hexNaarRgb(hex);
  return rgb ? rgb.join(', ') : '';
}

/** "H, S, V" (gehele getallen) voor een kleur, of ''. */
export function toonHsv(hex) {
  const rgb = hexNaarRgb(hex);
  if (!rgb) return '';
  const [h, s, v] = rgbNaarHsv(...rgb).map(Math.round);
  return `${h === 360 ? 0 : h}, ${s}, ${v}`;
}

/**
 * Invoer van één soort ('hex', 'rgb' of 'hsv') controleren.
 * Geeft { ok: true, hex } of { ok: false, fout: 'hex'|'rgb'|'hsv' }.
 */
export function kleurUitInvoer(soort, tekst) {
  const parse = soort === 'hex' ? parseHex : soort === 'rgb' ? parseRgb : soort === 'hsv' ? parseHsv : null;
  const hex = parse ? parse(tekst) : null;
  return hex ? { ok: true, hex } : { ok: false, fout: soort };
}

// ── De lijst ──────────────────────────────────────────────────────────────

/** Naam netjes: tekst, spaties samengevoegd, hoogstens MAX_NAAM tekens. */
export function schoonNaam(naam) {
  if (typeof naam !== 'string') return '';
  return naam.replace(/\s+/g, ' ').trim().slice(0, MAX_NAAM);
}

function maakFavoriet(hex, naam) {
  const n = schoonNaam(naam);
  return n ? { color: hex, name: n } : { color: hex };
}

/**
 * Een opgeslagen waarde (mogelijk beschadigd) omzetten naar een geldige lijst:
 * alleen items met een geldige kleur, zonder dubbelen, hoogstens
 * MAX_FAVORIETEN. Een waarde die geen lijst is geeft een lege lijst. Een kale
 * hex-tekst als item wordt ook geaccepteerd.
 */
export function schoonLijst(ruw) {
  if (!Array.isArray(ruw)) return [];
  const uit = [];
  const gezien = new Set();
  for (const item of ruw) {
    const kleur = parseHex(typeof item === 'string' ? item : item && typeof item === 'object' ? item.color : null);
    if (!kleur || gezien.has(kleur)) continue;
    gezien.add(kleur);
    uit.push(maakFavoriet(kleur, item && typeof item === 'object' ? item.name : ''));
    if (uit.length >= MAX_FAVORIETEN) break;
  }
  return uit;
}

/** Positie van een kleur in de lijst, of -1. */
export function zoekKleur(lijst, hex) {
  const h = parseHex(hex);
  return h ? lijst.findIndex((f) => f.color === h) : -1;
}

/**
 * Een kleur achteraan toevoegen. Geeft { lijst, resultaat } met resultaat
 * 'toegevoegd', 'dubbel' (staat er al), 'ongeldig' of 'vol'; bij alles behalve
 * 'toegevoegd' is de lijst ongewijzigd.
 */
export function voegToe(lijst, kleur, naam = '') {
  const hex = parseHex(kleur);
  if (!hex) return { lijst, resultaat: 'ongeldig' };
  if (zoekKleur(lijst, hex) >= 0) return { lijst, resultaat: 'dubbel' };
  if (lijst.length >= MAX_FAVORIETEN) return { lijst, resultaat: 'vol' };
  return { lijst: [...lijst, maakFavoriet(hex, naam)], resultaat: 'toegevoegd' };
}

/** De favoriet op een positie verwijderen. */
export function verwijderOp(lijst, index) {
  if (!Number.isInteger(index) || index < 0 || index >= lijst.length) return lijst;
  return lijst.filter((_, i) => i !== index);
}

/** Een favoriet van positie `van` naar positie `naar` verplaatsen. */
export function verplaats(lijst, van, naar) {
  const ok = (i) => Number.isInteger(i) && i >= 0 && i < lijst.length;
  if (!ok(van) || !ok(naar) || van === naar) return lijst;
  const kopie = [...lijst];
  const [item] = kopie.splice(van, 1);
  kopie.splice(naar, 0, item);
  return kopie;
}

/** De naam van een favoriet zetten (leeg haalt de naam weg). */
export function hernoemOp(lijst, index, naam) {
  if (!Number.isInteger(index) || index < 0 || index >= lijst.length) return lijst;
  return lijst.map((f, i) => (i === index ? maakFavoriet(f.color, naam) : f));
}

/**
 * De kleur van een favoriet vervangen (de naam blijft). 'dubbel' als een
 * andere favoriet die kleur al heeft; 'ongeldig' bij een slechte kleur of
 * positie.
 */
export function vervangKleurOp(lijst, index, kleur) {
  const hex = parseHex(kleur);
  if (!hex || !Number.isInteger(index) || index < 0 || index >= lijst.length) return { lijst, resultaat: 'ongeldig' };
  const al = zoekKleur(lijst, hex);
  if (al >= 0 && al !== index) return { lijst, resultaat: 'dubbel' };
  return { lijst: lijst.map((f, i) => (i === index ? maakFavoriet(hex, f.name) : f)), resultaat: 'vervangen' };
}

/** Tekst voor de tooltip van een swatch: naam en hex, of alleen de hex. */
export function favorietTitel(f) {
  const hex = f.color.toUpperCase();
  return f.name ? `${f.name} (${hex})` : hex;
}
