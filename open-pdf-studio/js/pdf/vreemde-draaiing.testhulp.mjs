// Testhulp voor vreemde-draaiing-rondgang.test.mjs (#1330): een bestand met
// annotaties die een ander PDF-programma draaide zonder de punten te draaien.
// De hoek staat in een /Matrix van de appearance, in een `cm` vooraan de
// inhoud, of alleen in /Rotate.
//
// Geen *.test.mjs: dit bestand bevat zelf geen tests.

import { PDFDocument, PDFName } from 'pdf-lib';

const GRAD = Math.PI / 180;

/** Draaiing tegen de klok in om (cx, cy), als PDF-matrix. */
export function draaiMatrix(hoek, cx = 0, cy = 0) {
  const c = Math.cos(hoek * GRAD), s = Math.sin(hoek * GRAD);
  return [c, s, -s, c, cx - c * cx + s * cy, cy - s * cx - c * cy];
}

export const punt = (m, x, y) => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];
export const lijst = (m, l) => l.flatMap((_, i) => (i % 2 ? [] : punt(m, l[i], l[i + 1])));

function omhullende(l, marge = 0) {
  const xs = l.filter((_, i) => i % 2 === 0), ys = l.filter((_, i) => i % 2 === 1);
  return [Math.min(...xs) - marge, Math.min(...ys) - marge, Math.max(...xs) + marge, Math.max(...ys) + marge];
}
const midden = (l) => { const o = omhullende(l); return [(o[0] + o[2]) / 2, (o[1] + o[3]) / 2]; };
const pad = (l) => l.map((v, i) => (i % 2 === 0 ? `${v} ${l[i + 1]} ${i === 0 ? 'm' : 'l'}` : '')).filter(Boolean).join('\n');

/**
 * De gevallen: elk met de ongedraaide punten in het bestand, de hoek (tegen
 * de klok in) en de punten zoals de appearance ze op de pagina tekent.
 */
export const ZIGZAG = [100, 600, 160, 600, 175, 630, 190, 570, 205, 600, 260, 600];
export const VEELHOEK = [320, 560, 420, 560, 420, 620, 370, 650, 320, 620];
export const INKT = [100, 400, 130, 440, 160, 400, 190, 440];
export const LIJN = [320, 420, 460, 420];

/**
 * Bouw het bestand. `hoek` tegen de klok in.
 * @returns {Promise<{bytes: Uint8Array, verwacht: Record<string, number[]>}>}
 */
export async function bouwVreemdBestand({ hoek = 45, vakHoek = 30, paginaRotatie = 0, vakSleutel = 'Rotate' } = {}) {
  const doc = await PDFDocument.create();
  const pagina = doc.addPage([595, 842]);
  if (paginaRotatie) pagina.node.set(PDFName.of('Rotate'), doc.context.obj(paginaRotatie));
  const ctx = doc.context;
  const annots = [];
  const verwacht = {};
  const lw = 3;

  function voeg(nm, subtype, punten, sleutel, { manier, inhoud }) {
    const [cx, cy] = midden(punten);
    const R = draaiMatrix(hoek, cx, cy);
    const gedraaid = lijst(R, punten);
    verwacht[nm] = gedraaid;
    // /Rect: de omhullende van wat de appearance tekent. Met een /Matrix is
    // dat de gedraaide /BBox (12.5.5), anders de gedraaide punten met de rand.
    const bboxOngedraaid = omhullende(punten, lw);
    const rect = manier === 'matrix'
      ? omhullende(lijst(R, [bboxOngedraaid[0], bboxOngedraaid[1], bboxOngedraaid[2], bboxOngedraaid[1],
        bboxOngedraaid[2], bboxOngedraaid[3], bboxOngedraaid[0], bboxOngedraaid[3]]))
      : omhullende(gedraaid, lw);
    const dict = {
      Type: 'Annot', Subtype: subtype, Rect: rect, NM: nm, C: [0, 0, 1], F: 4,
      BS: ctx.obj({ W: lw, S: 'S' }), [sleutel]: subtype === 'Ink' ? [punten] : punten,
    };
    if (manier === 'matrix') {
      // /BBox om de ongedraaide punten, /Matrix de draaiing zonder verschuiving:
      // de lezer legt de omhullende van de gedraaide /BBox op /Rect.
      const bbox = bboxOngedraaid;
      const c = Math.cos(hoek * GRAD), s = Math.sin(hoek * GRAD);
      dict.AP = ctx.obj({ N: ctx.register(ctx.stream(inhoud, {
        Type: 'XObject', Subtype: 'Form', BBox: bbox, Matrix: [c, s, -s, c, 0, 0],
      })) });
    } else if (manier === 'cm') {
      dict.AP = ctx.obj({ N: ctx.register(ctx.stream(`q\n${R.join(' ')} cm\n${inhoud}Q\n`, {
        Type: 'XObject', Subtype: 'Form', BBox: rect,
      })) });
    } else if (manier === 'rotate') {
      dict.Rotate = hoek;
    }
    annots.push(ctx.register(ctx.obj(dict)));
  }

  const lijnInhoud = (p) => `${lw} w 0 0 1 RG\n${pad(p)}\nS\n`;
  voeg('polylijn-matrix', 'PolyLine', ZIGZAG, 'Vertices', { manier: 'matrix', inhoud: lijnInhoud(ZIGZAG) });
  voeg('polylijn-cm', 'PolyLine', ZIGZAG.map((v, i) => (i % 2 ? v - 120 : v)), 'Vertices',
    { manier: 'cm', inhoud: lijnInhoud(ZIGZAG.map((v, i) => (i % 2 ? v - 120 : v))) });
  voeg('veelhoek-rotate', 'Polygon', VEELHOEK, 'Vertices', { manier: 'rotate' });
  voeg('inkt-matrix', 'Ink', INKT, 'InkList', { manier: 'matrix', inhoud: lijnInhoud(INKT) });
  voeg('lijn-matrix', 'Line', LIJN, 'L', { manier: 'matrix', inhoud: lijnInhoud(LIJN) });

  // Rechthoek met de hoek alleen in /Rotate of /Rotation: /Rect is de
  // omhullende.
  {
    const w = 120, h = 40, cx = 400, cy = 250;
    // Niet 45°: daar is de maat uit alleen de omhullende niet te bepalen.
    const c = Math.abs(Math.cos(vakHoek * GRAD)), s = Math.abs(Math.sin(vakHoek * GRAD));
    const W = w * c + h * s, H = w * s + h * c;
    annots.push(ctx.register(ctx.obj({
      Type: 'Annot', Subtype: 'Square', NM: 'rechthoek-rotate', Rect: [cx - W / 2, cy - H / 2, cx + W / 2, cy + H / 2],
      C: [1, 0, 0], F: 4, BS: ctx.obj({ W: 0 }), [vakSleutel]: vakHoek,
    })));
    verwacht['rechthoek-rotate'] = { w, h, cx, cy };
  }
  pagina.node.set(PDFName.of('Annots'), ctx.obj(annots));
  return { bytes: await doc.save(), verwacht };
}

/**
 * Rechthoeken met de hoek alleen in /Rotation (#1456), een sleutel die andere
 * programma's schrijven. De appearance is ongedraaid (/Matrix identiteit) of
 * ontbreekt, zodat de /Rotation-sleutel de enige bron van de hoek is.
 */
export async function bouwRotatieSleutelVakken({ hoek = 45, hoekZonderBBox = 30 } = {}) {
  const doc = await PDFDocument.create();
  const pagina = doc.addPage([595, 842]);
  const ctx = doc.context;
  const annots = [];
  const w = 120, h = 80;

  // Met /BBox: de echte maat is bekend, ook bij 45°.
  {
    const c = Math.abs(Math.cos(hoek * GRAD)), s = Math.abs(Math.sin(hoek * GRAD));
    const W = w * c + h * s, H = w * s + h * c;
    const cx = 300, cy = 600;
    annots.push(ctx.register(ctx.obj({
      Type: 'Annot', Subtype: 'Square', NM: 'vak-rotation', C: [0, 0, 1], F: 4,
      Rect: [cx - W / 2, cy - H / 2, cx + W / 2, cy + H / 2],
      BS: ctx.obj({ W: 0 }), Rotation: hoek,
      AP: ctx.obj({ N: ctx.register(ctx.stream('', {
        Type: 'XObject', Subtype: 'Form', BBox: [cx - w / 2, cy - h / 2, cx + w / 2, cy + h / 2],
        Matrix: [1, 0, 0, 1, 0, 0],
      })) }),
    })));
  }

  // Zonder appearance en dus zonder /BBox: de maat komt uit de omhullende.
  {
    const bw = 120, bh = 40, cx = 300, cy = 400;
    const c = Math.abs(Math.cos(hoekZonderBBox * GRAD)), s = Math.abs(Math.sin(hoekZonderBBox * GRAD));
    const W = bw * c + bh * s, H = bw * s + bh * c;
    annots.push(ctx.register(ctx.obj({
      Type: 'Annot', Subtype: 'Square', NM: 'vak-rotation-zonder-bbox', C: [0, 0, 1], F: 4,
      Rect: [cx - W / 2, cy - H / 2, cx + W / 2, cy + H / 2],
      BS: ctx.obj({ W: 0 }), Rotation: hoekZonderBBox,
    })));
  }

  // Controle: dezelfde rechthoek zonder enige draaiing.
  {
    annots.push(ctx.register(ctx.obj({
      Type: 'Annot', Subtype: 'Square', NM: 'vak-controle', C: [0, 0, 1], F: 4,
      Rect: [100, 100, 160, 140], BS: ctx.obj({ W: 0 }),
    })));
  }

  pagina.node.set(PDFName.of('Annots'), ctx.obj(annots));
  return {
    bytes: await doc.save(),
    vak: { hoek, width: w, height: h },
    zonderBBox: { hoek: hoekZonderBBox, width: 120, height: 40 },
    controle: { width: 60, height: 40 },
  };
}
