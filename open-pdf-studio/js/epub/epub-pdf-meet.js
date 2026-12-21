// Een hoofdstuk uitleggen in een verborgen iframe en opmeten voor de PDF:
// elke regel tekst (met plaats, lettergrootte, opmaak en kleur), afbeeldingen,
// lijnen, links, markeringen en de plaats van elk anker (id). De pagina's
// breken later (epub-pdf-pagina.js) op de gemeten posities.
//
// Het iframe heeft alleen `allow-same-origin`: er loopt geen script uit het
// boek, en het document is dezelfde opgeschoonde HTML als bij het afdrukken.
// Browser-only (DOM).

/** Lettertype van de PDF dat bij een element hoort (de lay-out gebruikt Times en Courier New). */
const MONO = /^(PRE|CODE|KBD|SAMP|TT)$/;

/** De verhouding basislijn / hoogte van het tekstvak, per familie. */
const BASISLIJN = { times: 0.805, courier: 0.735 };

/** CSS voor het opmeten: dezelfde lettertypen als in het PDF-bestand, zodat de breedtes kloppen. */
export function meetCss(breedtePx, hoogtePx, { lettertypen = true } = {}) {
  // Met `lettertypen: false` houdt het boek zijn eigen lettertypen (de uitleg voor de terugval met paginabeelden).
  const fonts = lettertypen ? `
#druk, #druk * { font-family: "Times New Roman", Times, "Liberation Serif", serif !important; }
#druk pre, #druk code, #druk kbd, #druk samp, #druk tt, #druk pre * , #druk code * { font-family: "Courier New", Courier, "Liberation Mono", monospace !important; }` : '';
  return `
html, body { margin: 0 !important; padding: 0 !important; }
#druk { width: ${breedtePx}px; }${fonts}
#druk img, #druk svg { max-width: 100% !important; max-height: ${Math.max(50, hoogtePx - 8)}px !important; }
`;
}

const RTL_TEKEN = /[\u0590-\u08ff\ufb1d-\ufdff\ufe70-\ufeff]/;

function kleurNaarRgb(css) {
  const m = /rgba?\(([^)]+)\)/.exec(css || '');
  if (!m) return [0, 0, 0];
  const [r, g, b] = m[1].split(',').map((x) => parseFloat(x));
  return [(r || 0) / 255, (g || 0) / 255, (b || 0) / 255];
}

function tekstTransformatie(tekst, regel) {
  if (regel === 'uppercase') return tekst.toUpperCase();
  if (regel === 'lowercase') return tekst.toLowerCase();
  if (regel === 'capitalize') return tekst.replace(/(^|\s)(\p{L})/gu, (m, a, b) => a + b.toUpperCase());
  return tekst;
}

/**
 * Meet het hoofdstuk in `d` (het document in het iframe) op.
 * Alle plaatsen zijn pixels vanaf de linkerbovenhoek van het document; lettergroottes in punten.
 * @param {Document} d
 * @param {Window} w
 */
export function meetHoofdstuk(d, w) {
  const wortel = d.getElementById('druk');
  const runs = [];
  const beelden = [];
  const lijnen = [];
  const links = [];
  const ankers = new Map();
  const markeringen = new Map();
  let rtl = false;
  let aantalTekens = 0;

  const lopen = d.createTreeWalker(wortel, 4);
  for (let n = lopen.nextNode(); n; n = lopen.nextNode()) {
    const ouder = n.parentElement;
    if (!ouder) continue;
    const naam = ouder.nodeName;
    if (naam === 'SCRIPT' || naam === 'STYLE' || naam === 'TITLE') continue;
    const stijl = w.getComputedStyle(ouder);
    if (stijl.display === 'none' || stijl.visibility === 'hidden' || stijl.visibility === 'collapse') continue;
    const waarde = n.nodeValue;
    if (!waarde || !waarde.trim()) continue;
    if (RTL_TEKEN.test(waarde)) rtl = true;
    let mono = false;
    for (let e = ouder; e && e !== wortel; e = e.parentElement) if (MONO.test(e.nodeName)) { mono = true; break; }
    const gewicht = parseInt(stijl.fontWeight, 10);
    const eigen = {
      fs: parseFloat(stijl.fontSize) * 0.75,
      familie: mono ? 'courier' : 'times',
      vet: stijl.fontWeight === 'bold' || gewicht >= 600,
      cursief: stijl.fontStyle === 'italic' || stijl.fontStyle === 'oblique',
      kleur: kleurNaarRgb(stijl.color),
      onderstreept: /underline/.test(stijl.textDecorationLine || ''),
    };
    const transformatie = stijl.textTransform;
    const bereik = d.createRange();
    const woorden = [];
    for (const m of waarde.matchAll(/\S+/g)) {
      bereik.setStart(n, m.index);
      bereik.setEnd(n, m.index + m[0].length);
      const rects = [...bereik.getClientRects()].filter((r) => r.width > 0 && r.height > 0);
      if (!rects.length) continue;
      if (rects.length === 1) {
        woorden.push({ t: m[0], r: rects[0] });
      } else {
        // Een woord dat midden in het woord afbreekt: per teken.
        for (let k = 0; k < m[0].length; k++) {
          bereik.setStart(n, m.index + k);
          bereik.setEnd(n, m.index + k + 1);
          const rr = bereik.getClientRects()[0];
          if (rr && rr.width > 0) woorden.push({ t: m[0][k], r: rr, los: true });
        }
      }
    }
    // Woorden op dezelfde regel en vlak bij elkaar worden één stuk tekst.
    let huidig = null;
    const sluit = () => {
      if (!huidig) return;
      const t = tekstTransformatie(huidig.t, transformatie);
      aantalTekens += t.length;
      runs.push({
        ...eigen, tekst: t, x: huidig.links, top: huidig.top, bottom: huidig.bottom, breedte: huidig.rechts - huidig.links,
        basislijn: huidig.top + (huidig.bottom - huidig.top) * BASISLIJN[eigen.familie],
      });
      huidig = null;
    };
    for (const wd of woorden) {
      const r = wd.r;
      if (huidig && Math.abs(r.top - huidig.top) < 2 && r.left - huidig.rechts < eigen.fs * 1.333 * 0.6 && r.left >= huidig.rechts - 1) {
        const gap = r.left - huidig.rechts;
        const tussen = wd.los && huidig.laatsteLos ? '' : (gap > eigen.fs * 1.333 * 0.08 ? ' ' : '');
        huidig.t += tussen + wd.t;
        huidig.rechts = r.right;
        huidig.top = Math.min(huidig.top, r.top);
        huidig.bottom = Math.max(huidig.bottom, r.bottom);
        huidig.laatsteLos = !!wd.los;
      } else {
        sluit();
        huidig = { t: wd.t, links: r.left, rechts: r.right, top: r.top, bottom: r.bottom, laatsteLos: !!wd.los };
      }
    }
    sluit();
  }

  for (const img of wortel.querySelectorAll('img')) {
    const r = img.getBoundingClientRect();
    if (r.width < 1 || r.height < 1) continue;
    if (w.getComputedStyle(img).visibility === 'hidden') continue;
    beelden.push({ x: r.left, top: r.top, bottom: r.bottom, breedte: r.width, hoogte: r.height, element: img });
  }
  for (const hr of wortel.querySelectorAll('hr')) {
    const r = hr.getBoundingClientRect();
    lijnen.push({ x1: r.left, x2: r.right, y: r.top + r.height / 2, top: r.top, bottom: r.bottom });
  }
  for (const a of wortel.querySelectorAll('a[data-extern], a[data-spine], a[data-frag]')) {
    const doel = a.getAttribute('data-extern')
      ? { url: a.getAttribute('data-extern') }
      : { spine: a.hasAttribute('data-spine') ? Number(a.getAttribute('data-spine')) : null, frag: a.getAttribute('data-frag') || '' };
    for (const r of a.getClientRects()) if (r.width > 1 && r.height > 1) links.push({ x: r.left, top: r.top, breedte: r.width, hoogte: r.height, ...doel });
  }
  for (const e of wortel.querySelectorAll('[id]')) ankers.set(e.id, e.getBoundingClientRect().top);
  for (const s of wortel.querySelectorAll('span.epub-ann[data-ann]')) {
    const id = s.getAttribute('data-ann');
    if (!markeringen.has(id)) markeringen.set(id, []);
    for (const r of s.getClientRects()) if (r.width > 0.5 && r.height > 0.5) markeringen.get(id).push({ x: r.left, top: r.top, breedte: r.width, hoogte: r.height });
  }
  return { runs, beelden, lijnen, links, ankers, markeringen, rtl, aantalTekens, hoogte: Math.ceil(d.documentElement.scrollHeight), breedte: d.documentElement.scrollWidth };
}

/** Moet dit hoofdstuk als afbeeldingen? (rechts-naar-links, SVG, formules) */
export function vraagtBeeldTerugval(d, meting) {
  const wortel = d.getElementById('druk');
  if (meting.rtl) return 'rtl';
  if (wortel.querySelector('svg, math, canvas')) return 'svg';
  return null;
}
