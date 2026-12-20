import assert from 'node:assert/strict';
import test from 'node:test';

import {
  overlayVolgtViewport,
  bepaalOverlayMaat,
  pasOverlayMaatToe,
} from './overlay-canvas-size.js';

// Venster uit de melding: container 855×697 CSS-px op dpr 1,5. #pdf-canvas
// krijgt dan backing round(855·1,5)×round(697·1,5) = 1283×1046; de viewport
// in CSS-px is backing / dpr (fractioneel).
const DPR = 1.5;
const VP_W = 1283 / DPR; // 855,333…
const VP_H = 1046 / DPR; // 697,333…

// NKE2D2_opm_aw.pdf: p1 staand, p2–p4 liggend.
const P1 = { w: 1191, h: 1684 };
const P2 = { w: 5156, h: 2384 };
const P3 = { w: 5156, h: 2384 };

function fitZoom(p) {
  return Math.min(VP_W / p.w, VP_H / p.h);
}

// Canvas-nabootsing: width/height worden afgerond zoals een <canvas> doet
// (unsigned long) en elke toewijzing telt als wis van de backing store.
function nepCanvas(width = 300, height = 150, cssWidth = '', cssHeight = '') {
  let w = width;
  let h = height;
  return {
    wissen: 0,
    get width() { return w; },
    set width(v) { w = Math.trunc(v); this.wissen++; },
    get height() { return h; },
    set height(v) { h = Math.trunc(v); this.wissen++; },
    dataset: {},
    style: { width: cssWidth, height: cssHeight },
  };
}

const VIEWPORT_MAAT = { bron: 'viewport', width: 1283, height: 1046, cssWidth: '855px', cssHeight: '697px' };

test('overlay volgt de viewport alleen met actieve viewport én bestandspad', () => {
  assert.equal(overlayVolgtViewport({ viewportActief: true, heeftBestandspad: true }), true);
  assert.equal(overlayVolgtViewport({ viewportActief: true, heeftBestandspad: false }), false);
  assert.equal(overlayVolgtViewport({ viewportActief: false, heeftBestandspad: true }), false);
  assert.equal(overlayVolgtViewport({ viewportActief: false, heeftBestandspad: false }), false);
});

test('viewport bezit de pagina: overlay = viewportmaat, ongeacht de paginamaat', () => {
  for (const p of [P1, P2, P3]) {
    for (const scale of [fitZoom(P1), fitZoom(P2), 1, 3.5]) {
      const maat = bepaalOverlayMaat({
        viewportActief: true,
        heeftBestandspad: true,
        viewportCssW: VP_W,
        viewportCssH: VP_H,
        paginaCssW: p.w * scale,
        paginaCssH: p.h * scale,
        dpr: DPR,
      });
      assert.deepEqual(maat, VIEWPORT_MAAT);
    }
  }
});

test('oude beslissing reproduceert de gemeten foute overlay (1283×593, CSS 855×395)', () => {
  // renderPage() op p3 met doc.scale = fit-zoom van p2 (gelijk aan die van p3)
  // zette de overlay op de paginamaat. Dit is precies die paginamaat-tak.
  const s = fitZoom(P2);
  const paginaMaat = bepaalOverlayMaat({
    viewportActief: false,
    heeftBestandspad: true,
    paginaCssW: P3.w * s,
    paginaCssH: P3.h * s,
    dpr: DPR,
  });
  assert.deepEqual(paginaMaat, {
    bron: 'pagina', width: 1283, height: 593, cssWidth: '855px', cssHeight: '395px',
  });
});

test('regressie p1 → p2 → p3: overlay staat na elke navigatie op de viewportmaat', () => {
  const ann = nepCanvas();
  const hl = nepCanvas();
  let scale = fitZoom(P1); // document geopend op p1, fit-page
  for (const p of [P1, P2, P3]) {
    // Einde van renderPage(): één beslissing voor beide overlay-canvassen.
    const maat = bepaalOverlayMaat({
      viewportActief: true,
      heeftBestandspad: true,
      viewportCssW: VP_W,
      viewportCssH: VP_H,
      paginaCssW: p.w * scale,
      paginaCssH: p.h * scale,
      dpr: DPR,
    });
    pasOverlayMaatToe(ann, maat);
    pasOverlayMaatToe(hl, maat);
    for (const c of [ann, hl]) {
      assert.equal(c.width, 1283);
      assert.equal(c.height, 1046);
      assert.equal(c.style.width, '855px');
      assert.equal(c.style.height, '697px');
    }
    // Fit-page na de navigatie; op p3 is dit exact de zoom van p2, dus er
    // volgt geen _render()-frame meer. De overlay mag daar niet op leunen.
    scale = fitZoom(p);
  }
  assert.equal(fitZoom(P2), fitZoom(P3));
});

test('een op paginamaat blijven hangende overlay wordt hersteld', () => {
  const ann = nepCanvas(1283, 593, '855px', '395px');
  assert.equal(pasOverlayMaatToe(ann, VIEWPORT_MAAT), true);
  assert.equal(ann.width, 1283);
  assert.equal(ann.height, 1046);
  assert.equal(ann.style.width, '855px');
  assert.equal(ann.style.height, '697px');
});

test('alleen een achtergebleven inline CSS-maat telt ook als afwijking', () => {
  const ann = nepCanvas(1283, 1046, '855px', '395px');
  assert.equal(pasOverlayMaatToe(ann, VIEWPORT_MAAT), true);
  assert.equal(ann.wissen, 0, 'backing store ongemoeid als alleen CSS afwijkt');
  assert.equal(ann.style.height, '697px');
});

for (const dpr of [1, 1.25, 1.5, 2]) {
  test(`viewport op dpr ${dpr}: zelfde pixelraster en CSS-maat als het paginacanvas`, () => {
    const width = Math.round(855 * dpr);
    const height = Math.round(697 * dpr);
    const maat = bepaalOverlayMaat({
      viewportActief: true, heeftBestandspad: true, dpr,
      viewportCssW: width / dpr, viewportCssH: height / dpr,
    });
    assert.deepEqual(maat, { bron: 'viewport', width, height, cssWidth: '855px', cssHeight: '697px' });
    const ann = nepCanvas();
    ann.dataset.backingScale = '0.5';
    assert.equal(pasOverlayMaatToe(ann, maat), true);
    assert.equal('backingScale' in ann.dataset, false);
    const na1 = ann.wissen;
    for (let frame = 0; frame < 5; frame++) {
      assert.equal(pasOverlayMaatToe(ann, maat), false);
    }
    assert.equal(ann.wissen, na1);
  });
}

test('geen viewport (leeg document of webversie): paginamaat × dpr zoals voorheen', () => {
  const blanco = bepaalOverlayMaat({
    viewportActief: true, // achtergebleven van een eerder echt PDF
    heeftBestandspad: false,
    viewportCssW: VP_W,
    viewportCssH: VP_H,
    paginaCssW: 595.5,
    paginaCssH: 842.25,
    dpr: 2,
  });
  assert.deepEqual(blanco, {
    bron: 'pagina', width: 1191, height: 1684, cssWidth: '595px', cssHeight: '842px',
  });
  const web = bepaalOverlayMaat({
    viewportActief: false,
    heeftBestandspad: true,
    paginaCssW: 600,
    paginaCssH: 800,
    dpr: DPR,
  });
  assert.equal(web.bron, 'pagina');
  assert.equal(web.width, 900);
  assert.equal(web.height, 1200);
});

test('viewport bezit de overlay maar maat onbekend: nooit terugvallen op paginamaat', () => {
  const maat = bepaalOverlayMaat({
    viewportActief: true,
    heeftBestandspad: true,
    viewportCssW: 0,
    viewportCssH: VP_H,
    paginaCssW: 855.33,
    paginaCssH: 395.48,
    dpr: DPR,
  });
  assert.equal(maat, null);
  const ann = nepCanvas(855, 697);
  assert.equal(pasOverlayMaatToe(ann, maat), false);
  assert.equal(ann.width, 855);
  assert.equal(ann.height, 697);
  assert.equal(pasOverlayMaatToe(null, VIEWPORT_MAAT), false);
});

test('ongeldige dpr valt in paginamodus terug op 1', () => {
  for (const dpr of [0, -1, NaN, undefined]) {
    const maat = bepaalOverlayMaat({
      viewportActief: false, heeftBestandspad: false, paginaCssW: 400.7, paginaCssH: 300.2, dpr,
    });
    assert.deepEqual(maat, { bron: 'pagina', width: 400, height: 300, cssWidth: '400px', cssHeight: '300px' });
  }
});

// #1247: ver ingezoomd werd de overlay paginamaat × dpr, honderden
// megapixels per canvas; WebKit gaf de pagina daarna geen canvasgeheugen meer.
test('paginamodus: de backing store blijft onder de grens, CSS-maat blijft de pagina', () => {
  // A1-blad op 2400 % (CSS-px) op dpr 2.
  const maat = bepaalOverlayMaat({
    viewportActief: false, heeftBestandspad: false, paginaCssW: 76288, paginaCssH: 53888, dpr: 2,
  });
  assert.equal(maat.bron, 'pagina');
  assert.ok(maat.width * maat.height <= 16 * 1024 * 1024, `${maat.width}x${maat.height}`);
  assert.equal(maat.cssWidth, '76288px');
  assert.equal(maat.cssHeight, '53888px');
  assert.ok(maat.backingScale > 0 && maat.backingScale < 2);
  assert.ok(Math.abs(maat.width - 76288 * maat.backingScale) <= 1);
  const klein = bepaalOverlayMaat({
    viewportActief: false, heeftBestandspad: false, paginaCssW: 76288, paginaCssH: 53888, dpr: 2, maxPixels: 1e6,
  });
  assert.ok(klein.width * klein.height <= 1e6);
});

test('pasOverlayMaatToe zet de begrensde schaal op het canvas en haalt hem weer weg', () => {
  const ann = nepCanvas(10, 10);
  const groot = bepaalOverlayMaat({
    viewportActief: false, heeftBestandspad: false, paginaCssW: 76288, paginaCssH: 53888, dpr: 2,
  });
  assert.equal(pasOverlayMaatToe(ann, groot), true);
  assert.equal(ann.dataset.backingScale, String(groot.backingScale));
  assert.equal(pasOverlayMaatToe(ann, groot), false, 'tweede keer: niets te doen');
  const gewoon = bepaalOverlayMaat({
    viewportActief: false, heeftBestandspad: false, paginaCssW: 800, paginaCssH: 600, dpr: 2,
  });
  assert.equal(gewoon.backingScale, undefined);
  assert.equal(pasOverlayMaatToe(ann, gewoon), true);
  assert.equal('backingScale' in ann.dataset, false);
});
