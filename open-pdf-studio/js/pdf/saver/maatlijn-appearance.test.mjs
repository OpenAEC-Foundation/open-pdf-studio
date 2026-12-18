// #1491: vergelijk de werkelijk gerenderde /AP met de canvasmaatlijn.
// Geen /LE-inspectie: een lezer gebruikt de aanwezige appearance en tekent
// ontbrekende punten niet zelf. Grote punten zonder tekst testen ook clipping.
import assert from 'node:assert/strict';
import test from 'node:test';
import { PDFDocument, PDFName } from 'pdf-lib';
import { maatlijnAnnotatie } from './maatlijn-opslaan.js';
import { drawDimension } from '../../annotations/rendering/measurements.js';

const canvasModule = await import('@napi-rs/canvas').catch(() => null);
const KOPPEN = ['none', 'openCircle', 'circle', 'square', 'diamond', 'slash',
  'butt', 'open', 'stealth', 'closed', 'openReversed', 'closedReversed'];
const MAAT = 300, SCHAAL = 3;

for (const kop of KOPPEN) {
  test(`appearance tekent ${kop} zoals de app, ook groot en gedraaid`, {
    skip: canvasModule ? false : '@napi-rs/canvas ontbreekt',
  }, async () => {
    const { createCanvas } = canvasModule;
    for (const hoek of [0, Math.PI / 2, 0.7]) {
      const ann = { type: 'measureDistance', startX: 85, startY: 85,
        endX: 85 + Math.cos(hoek) * 130, endY: 85 + Math.sin(hoek) * 130,
        startHead: kop, endHead: kop, headSize: 40, lineWidth: 3,
        strokeColor: '#000000', dimExtension: false, measureText: '' };
      for (const headFill of (['closed', 'closedReversed', 'circle', 'square', 'diamond'].includes(kop) ? [true, false] : [true])) {
        ann.headFill = headFill;
        const doc = await PDFDocument.create();
        const page = doc.addPage([MAAT, MAAT]);
        const dict = maatlijnAnnotatie({ ann, context: doc.context,
          convertX: x => x, convertY: y => MAAT - y, opacity: 1, borderWidth: 3 });
        page.node.set(PDFName.of('Annots'), doc.context.obj([doc.context.register(dict)]));
        const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
        const pdf = await pdfjs.getDocument({ data: (await doc.save()).slice(), verbosity: 0 }).promise;
        const actual = createCanvas(MAAT * SCHAAL, MAAT * SCHAAL);
        try {
          const p = await pdf.getPage(1);
          await p.render({ canvas: actual, viewport: p.getViewport({ scale: SCHAAL }) }).promise;
        } finally { await pdf.loadingTask.destroy(); }
        const expected = createCanvas(MAAT * SCHAAL, MAAT * SCHAAL);
        const ctx = expected.getContext('2d');
        ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, expected.width, expected.height);
        ctx.scale(SCHAAL, SCHAAL); ctx.strokeStyle = '#000000'; ctx.lineWidth = 3;
        drawDimension(ctx, { ...ann, color: '#000000', extension: false });
        const breedte = actual.width, hoogte = actual.height;
        const a = actual.getContext('2d').getImageData(0, 0, actual.width, actual.height).data;
        const e = ctx.getImageData(0, 0, expected.width, expected.height).data;
        // Tolereer uitsluitend rasterisatie aan de rand (1 pixel bij 3x).
        // Controleer beide richtingen: geen ontbrekende of extra gevulde punten.
        for (const [bron, doel] of [[e, a], [a, e]]) {
          let inkt = 0, ontbreekt = 0;
          for (let y = 1; y < hoogte - 1; y++) for (let x = 1; x < breedte - 1; x++) {
            if (bron[(y * breedte + x) * 4] > 100) continue;
            inkt++;
            let gevonden = false;
            for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
              if (doel[((y + dy) * breedte + x + dx) * 4] < 180) gevonden = true;
            }
            if (!gevonden) ontbreekt++;
          }
          assert.ok(inkt > 500, 'zichtbare lijn');
          assert.ok(ontbreekt / inkt < 0.005,
            `${kop}, hoek ${hoek}, gevuld ${headFill}: ${ontbreekt}/${inkt} pixels missen`);
        }
      }
    }
  });
}
