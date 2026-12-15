// Issue 1399: pages copied and pasted in the thumbnail view keep what the user
// saw on the source page. Measures every annotation type in the situations
// a-g (see the table printed with --table) in the real app.
//   node scripts/test-page-copy-browser.mjs [--table]
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { createServer } from 'vite';
import { PDFDocument } from 'pdf-lib';

const root = fileURLToPath(new URL('../', import.meta.url));
process.chdir(root);
const tabel = process.argv.includes('--table');
const cache = await mkdtemp(path.join(tmpdir(), 'opds-paginakopie-'));
const server = await createServer({ root, cacheDir: cache, logLevel: 'error', server: { host: '127.0.0.1', port: 18509, strictPort: false, hmr: false } });
let browser;
try {
  await server.listen();
  browser = await chromium.launch({ headless: true });
  const page = await browser.newPage({ viewport: { width: 1300, height: 800 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/`, { timeout: 120000 });
  await page.waitForSelector('[data-tab="view"]', { timeout: 120000 });

  const pdf = await PDFDocument.create();
  for (let i = 0; i < 3; i++) pdf.addPage([842, 595]);
  const bytes = Array.from(await pdf.save());

  // Helpers in the page. Each scenario gets a fresh document.
  await page.evaluate(() => {
    const H = (window.__H = {});
    const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAYAAABytg0kAAAAFElEQVR4nGP8z8Dwn4EIwESMolGFpCoEAIqXAgyvfTRqAAAAAElFTkSuQmCC';
    const pts = (...p) => p.map(([x, y]) => ({ x, y }));
    // Every type the saver writes, with props that make a visible, saveable shape.
    const sx = (n) => 40 + (n % 6) * 130;
    const sy = (n) => 40 + Math.floor(n / 6) * 90;
    H.typen = () => {
      const lijst = [];
      const add = (naam, props) => lijst.push({ naam, props });
      const vorm = (n, extra = {}) => ({ x: sx(n), y: sy(n), width: 90, height: 50, strokeColor: '#cc0000', color: '#cc0000', lineWidth: 2, ...extra });
      let n = 0;
      add('box', vorm(n++, { type: 'box', fillColor: '#ffee00' }));
      add('circle', vorm(n++, { type: 'circle', fillColor: '#00ccff' }));
      add('line', { type: 'line', startX: sx(n), startY: sy(n), endX: sx(n) + 80, endY: sy(n++) + 40, strokeColor: '#0044cc', color: '#0044cc', lineWidth: 3 });
      add('arrow', { type: 'arrow', startX: sx(n), startY: sy(n), endX: sx(n) + 80, endY: sy(n++) + 40, strokeColor: '#00aa44', color: '#00aa44', lineWidth: 2, endHead: 'closed' });
      add('polyline', { type: 'polyline', points: pts([sx(n), sy(n)], [sx(n) + 40, sy(n) + 40], [sx(n) + 80, sy(n++)]), strokeColor: '#aa00aa', color: '#aa00aa', lineWidth: 2 });
      add('polygon', vorm(n++, { type: 'polygon', sides: 5, fillColor: '#99ff99' }));
      add('cloud', vorm(n++, { type: 'cloud' }));
      add('cloudPolyline', { type: 'cloudPolyline', points: pts([sx(n), sy(n)], [sx(n) + 80, sy(n)], [sx(n) + 80, sy(n) + 50], [sx(n++), sy(n) + 50]), strokeColor: '#cc0000', color: '#cc0000', lineWidth: 2 });
      add('draw', { type: 'draw', path: pts([sx(n), sy(n)], [sx(n) + 20, sy(n) + 30], [sx(n) + 50, sy(n) + 10], [sx(n++) + 80, sy(n) + 40]), strokeColor: '#222222', color: '#222222', lineWidth: 3 });
      add('textbox', vorm(n++, { type: 'textbox', text: 'Textbox content', fontSize: 14, textColor: '#000000' }));
      add('callout', vorm(n, { type: 'callout', text: 'Callout content', fontSize: 12, arrowX: sx(n) - 20, arrowY: sy(n) + 80, kneeX: sx(n) - 20, kneeY: sy(n++) + 25 }));
      add('comment', { type: 'comment', x: sx(n), y: sy(n++), text: 'Sticky note text', icon: 'comment', color: '#ffcc00', strokeColor: '#ffcc00' });
      add('highlight', vorm(n++, { type: 'highlight', color: '#ffff00', fillColor: '#ffff00', opacity: 0.3 }));
      add('textHighlight', { type: 'textHighlight', color: '#ffff00', opacity: 0.4, quadPoints: [[{ x: sx(n), y: sy(n) }, { x: sx(n) + 80, y: sy(n) }, { x: sx(n), y: sy(n) + 14 }, { x: sx(n++) + 80, y: sy(n) + 14 }]], text: 'markup note' });
      add('textUnderline', { type: 'textUnderline', color: '#00aa00', quadPoints: [[{ x: sx(n), y: sy(n) }, { x: sx(n) + 80, y: sy(n) }, { x: sx(n), y: sy(n) + 14 }, { x: sx(n++) + 80, y: sy(n) + 14 }]] });
      add('textStrikethrough', { type: 'textStrikethrough', color: '#cc0000', quadPoints: [[{ x: sx(n), y: sy(n) }, { x: sx(n) + 80, y: sy(n) }, { x: sx(n), y: sy(n) + 14 }, { x: sx(n++) + 80, y: sy(n) + 14 }]] });
      add('textSquiggly', { type: 'textSquiggly', color: '#0000cc', quadPoints: [[{ x: sx(n), y: sy(n) }, { x: sx(n) + 80, y: sy(n) }, { x: sx(n), y: sy(n) + 14 }, { x: sx(n++) + 80, y: sy(n) + 14 }]] });
      add('stamp', vorm(n++, { type: 'stamp', stampType: 'approved', text: 'APPROVED' }));
      add('stampImage', vorm(n++, { type: 'stamp', stampType: 'custom', imageData: PNG, text: '' }));
      add('image', vorm(n++, { type: 'image', imageData: PNG }));
      add('count', { type: 'count', x: sx(n), y: sy(n++), number: 3, color: '#e11d48', subject: 'Doors', text: 'count note' });
      add('measureDistance', { type: 'measureDistance', startX: sx(n), startY: sy(n), endX: sx(n) + 90, endY: sy(n), leaderStartX: sx(n), leaderStartY: sy(n), leaderEndX: sx(n) + 90, leaderEndY: sy(n++), startHead: 'openCircle', endHead: 'openCircle', headSize: 8, color: '#ff0000', strokeColor: '#ff0000', lineWidth: 1, measureText: '160 in', measureValue: 160, subject: 'Length' });
      add('measureArea', { type: 'measureArea', points: pts([sx(n), sy(n)], [sx(n) + 80, sy(n)], [sx(n) + 80, sy(n) + 50], [sx(n++), sy(n) + 50]), measureText: '12 m2', strokeColor: '#0000ff', lineWidth: 1 });
      add('measurePerimeter', { type: 'measurePerimeter', points: pts([sx(n), sy(n)], [sx(n) + 80, sy(n)], [sx(n) + 80, sy(n) + 50], [sx(n++), sy(n) + 50]), measureText: '14 m', strokeColor: '#0000ff', lineWidth: 1 });
      add('measureAngle', { type: 'measureAngle', point1: { x: sx(n), y: sy(n) }, vertex: { x: sx(n) + 40, y: sy(n) + 40 }, point2: { x: sx(n++) + 80, y: sy(n) }, measureText: '90 deg', strokeColor: '#0000ff', lineWidth: 1 });
      add('arc', { type: 'arc', centerX: sx(n) + 40, centerY: sy(n++) + 40, radius: 30, startAngle: 0.2, endAngle: 1.9, strokeColor: '#cc0000', color: '#cc0000', lineWidth: 2 });
      add('spline', { type: 'spline', points: pts([sx(n), sy(n)], [sx(n) + 40, sy(n) + 40], [sx(n) + 80, sy(n++)]), strokeColor: '#cc0000', color: '#cc0000', lineWidth: 2 });
      add('redaction', vorm(n++, { type: 'redaction', overlayText: 'X' }));
      add('link', vorm(n++, { type: 'link', linkTarget: { kind: 'uri', uri: 'https://example.org/' } }));
      add('scaleBar', { type: 'scaleBar', x: sx(n), y: sy(n++), pixelsPerUnit: 0.5, unit: 'm', width: 100, height: 20, strokeColor: '#000000' });
      add('betonbalk', { type: 'betonbalk', startX: sx(n), startY: sy(n), endX: sx(n++) + 100, endY: sy(n) });
      add('stavenreeks', { type: 'stavenreeks', startX: sx(n), startY: sy(n), endX: sx(n++) + 100, endY: sy(n) });
      return lijst;
    };

    H.maak = (def, pageNum) => {
      const props = { ...def.props, page: pageNum, author: 'Tester' };
      return props;
    };

    H.velden = ['type', 'text', 'strokeColor', 'color', 'fillColor', 'lineWidth', 'opacity', 'x', 'y', 'width', 'height',
      'startX', 'startY', 'endX', 'endY', 'arrowX', 'arrowY', 'kneeX', 'kneeY', 'number', 'subject', 'measureText', 'stampType',
      'centerX', 'centerY', 'radius', 'fontSize', 'layer'];
    H.sig = (a) => {
      const s = {};
      for (const k of H.velden) if (a[k] !== undefined && a[k] !== null && a[k] !== '') s[k] = a[k];
      for (const k of ['points', 'path', 'quadPoints', 'replies', 'leaders']) if (Array.isArray(a[k]) && a[k].length) s[k + '#'] = a[k].length;
      if (a.points?.length) s['p0'] = [a.points[0].x, a.points[0].y];
      if (a.imageData) s.imageData = 'img';
      if (a.inReplyTo) s.inReplyTo = 'yes';
      if (a.linkTarget) s.linkTarget = 'yes';
      return s;
    };
    const gelijk = (x, y) => {
      if (typeof x === 'number' && typeof y === 'number') return Math.abs(x - y) <= 1.5;
      if (Array.isArray(x) && Array.isArray(y)) return x.length === y.length && x.every((v, i) => gelijk(v, y[i]));
      if (typeof x === 'string' && typeof y === 'string') return x.toLowerCase() === y.toLowerCase();
      return x === y;
    };
    // verschil(bron-sig, kopie-sig): keys that differ, '-' prefix = lost
    H.verschil = (bron, kopie) => {
      const d = [];
      for (const k of Object.keys(bron)) {
        if (!(k in kopie)) d.push('-' + k);
        else if (!gelijk(bron[k], kopie[k])) d.push('~' + k);
      }
      return d;
    };
    // Match source and copy annotations of a page by type (+ order of appearance).
    H.vergelijk = (bronLijst, kopieLijst) => {
      const uit = {};
      const perType = (l) => { const m = {}; for (const a of l) (m[a.type] ||= []).push(a); return m; };
      const b = perType(bronLijst); const k = perType(kopieLijst);
      for (const t of new Set([...Object.keys(b), ...Object.keys(k)])) {
        const bl = b[t] || []; const kl = k[t] || [];
        if (!bl.length) { uit[t] = 'EXTRA' + kl.length; continue; }
        if (!kl.length) { uit[t] = 'MISSING'; continue; }
        let verschillen = [];
        const gebruikt = new Set();
        for (const bs of bl) {
          const bsig = H.sig(bs);
          let beste = null; let besteAantal = 1e9;
          kl.forEach((ka, i) => {
            if (gebruikt.has(i)) return;
            const dd = H.verschil(bsig, H.sig(ka));
            if (dd.length < besteAantal) { beste = i; besteAantal = dd.length; verschillen = dd; }
          });
          if (beste != null) gebruikt.add(beste);
        }
        const extra = kl.length - bl.length;
        const delen = [];
        if (verschillen.length) delen.push(verschillen.join(','));
        if (extra > 0) delen.push('EXTRA' + extra);
        if (extra < 0) delen.push('MISSING' + (-extra));
        uit[t] = delen.length ? delen.join(' ') : 'ok';
      }
      return uit;
    };
  });

  const scen = await page.evaluate(async ({ bytes, kopieerPad }) => {
    const H = window.__H;
    const { getActiveDocument, state } = await import('/js/core/state.ts');
    const { createAnnotation } = await import('/js/annotations/factory.js');
    const { createTab, switchToTab } = await import('/js/ui/chrome/tabs.js');
    const { loadPDF } = await import('/js/pdf/loader.js');
    const { bouwMomentopname } = await import('/js/pdf/saver.js');
    const pm = await import('/js/pdf/page-manager.js');
    const um = await import('/js/core/undo-manager.js');
    const pauze = (ms) => new Promise((r) => setTimeout(r, ms));
    let teller = 0;
    const open = async (b, naam) => {
      const pad = `/pk-${naam}-${teller++}.pdf`;
      const { index } = createTab(pad);
      await loadPDF(pad, index, new Uint8Array(b));
      await pauze(500);
      const doc = getActiveDocument();
      await doc._annotationCompletion;
      return doc;
    };
    const voeg = (doc, pageNum, lijst) => {
      for (const def of lijst) doc.annotations.push(createAnnotation(H.maak(def, pageNum)));
      doc.modified = true;
    };
    const op = (doc, p) => doc.annotations.filter((a) => a.page === p);
    const klon = (l) => JSON.parse(JSON.stringify(l));
    const definities = H.typen();
    const uit = {};
    const echteBytes = async (doc) => new Uint8Array(await bouwMomentopname(doc));

    // Copy page `van`, paste after `na` in the active document at paste time.
    const kopieerPlak = async (van, na) => {
      await pm.copyPages([van]);
      await pm.pastePage(na);
      await pauze(300);
    };

    // a. never saved
    {
      const doc = await open(bytes, 'a');
      voeg(doc, 1, definities);
      const bron = klon(op(doc, 1));
      await kopieerPlak(1, 1);
      uit['a-nooit-opgeslagen'] = H.vergelijk(bron, op(getActiveDocument(), 2));
      uit.__typen = [...new Set(bron.map((x) => x.type))];
    }
    // control: save + reload of the source (what a save cycle itself loses)
    {
      const doc = await open(bytes, 'ctrl');
      voeg(doc, 1, definities);
      const bron = klon(op(doc, 1));
      const b = await echteBytes(doc);
      const doc2 = await open(b, 'ctrl2');
      uit['ctrl-opslaan-heropenen'] = H.vergelijk(bron, op(doc2, 1));
    }
    // b. saved, file opened, page copied
    let opgeslagen;
    {
      const doc = await open(bytes, 'b0');
      voeg(doc, 1, definities);
      opgeslagen = await echteBytes(doc);
      const doc2 = await open(opgeslagen, 'b');
      const bron = klon(op(doc2, 1));
      await kopieerPlak(1, 1);
      uit['b-opgeslagen-heropend'] = H.vergelijk(bron, op(getActiveDocument(), 2));
    }
    // c. saved, then moved / recoloured / text changed, not saved
    {
      const doc = await open(opgeslagen, 'c');
      for (const a of op(doc, 1)) {
        if (a.x !== undefined) a.x += 30;
        if (a.startX !== undefined) { a.startX += 30; a.endX += 30; }
        if (a.strokeColor) a.strokeColor = '#123456';
        if (a.type === 'textbox' || a.type === 'comment') a.text = 'CHANGED';
      }
      doc.modified = true;
      const bron = klon(op(doc, 1));
      await kopieerPlak(1, 1);
      uit['c-gewijzigd-niet-opgeslagen'] = H.vergelijk(bron, op(getActiveDocument(), 2));
    }
    // d. deleted since the last save: must not come back
    {
      const doc = await open(opgeslagen, 'd');
      const weg = doc.annotations.filter((a) => a.page === 1 && ['box', 'stamp', 'count', 'textbox'].includes(a.type));
      for (const a of weg) doc.annotations.splice(doc.annotations.indexOf(a), 1);
      doc.modified = true;
      const bron = klon(op(doc, 1));
      await kopieerPlak(1, 1);
      uit['d-verwijderd'] = H.vergelijk(bron, op(getActiveDocument(), 2));
    }
    // e1. into another open document
    {
      const docA = await open(bytes, 'e-bron');
      voeg(docA, 1, definities);
      const bron = klon(op(docA, 1));
      await pm.copyPages([1]);
      const docB = await open(bytes, 'e-doel');
      await pm.pastePage(1);
      await pauze(300);
      uit['e1-ander-document'] = H.vergelijk(bron, op(getActiveDocument(), 2));
    }
    // f. source page never visited (annotations load lazily): page 3 of a saved file.
    // Small files load every page at once, so the lazy state is made by hand: the
    // page leaves the model and the ready sets, as for a big file whose page is not loaded.
    for (const [naam, gewijzigd] of [['f-pagina-niet-bezocht', false], ['f2-niet-bezocht+gewijzigd', true]]) {
      const doc = await open(bytes, 'f0');
      voeg(doc, 3, definities);
      const b = await echteBytes(doc);
      const bron = klon(doc.annotations.filter((a) => a.page === 3));
      const doc2 = await open(b, 'f');
      for (let i = doc2.annotations.length - 1; i >= 0; i--) if (doc2.annotations[i].page === 3) doc2.annotations.splice(i, 1);
      doc2._annotationPagesReady?.delete(3);
      doc2._loadedAnnotationPages?.delete(3);
      if (gewijzigd) {
        doc2.annotations.push(createAnnotation({ type: 'box', page: 1, x: 5, y: 5, width: 20, height: 20, strokeColor: '#00ff00', color: '#00ff00' }));
        doc2.modified = true;
      }
      const voor = op(doc2, 3).length;
      await kopieerPlak(3, 1);
      const nu = getActiveDocument();
      uit[naam] = H.vergelijk(bron, op(nu, 2));
      // save and reload: the pasted page and the never visited page keep theirs, without doubles
      const b2 = await echteBytes(nu);
      const doc3 = await open(b2, 'f3');
      uit[naam + '-heropend'] = { modelVoorKopie: voor, p2: op(doc3, 2).length, p4: op(doc3, 4).length, totaal: doc3.annotations.length, bron: bron.length };
    }
    // g. undo, redo, save and reload after a paste of unsaved content
    {
      const doc = await open(bytes, 'g');
      voeg(doc, 1, definities);
      const bron = klon(op(doc, 1));
      await kopieerPlak(1, 1);
      const na = klon(op(getActiveDocument(), 2));
      const totaalNa = getActiveDocument().annotations.length;
      await um.undo(); await pauze(400);
      const totaalUndo = getActiveDocument().annotations.length;
      await um.redo(); await pauze(400);
      const totaalRedo = getActiveDocument().annotations.length;
      const redoP2 = H.vergelijk(bron, op(getActiveDocument(), 2));
      const b = await echteBytes(getActiveDocument());
      const doc2 = await open(b, 'g2');
      uit['g-na-redo'] = redoP2;
      uit['g-opslaan-heropenen-p2'] = H.vergelijk(bron, op(doc2, 2));
      uit.__g = { totaalVoorPlakken: bron.length, totaalNa, totaalUndo, totaalRedo, heropenTotaal: doc2.annotations.length, p1: op(doc2, 1).length, p2: op(doc2, 2).length };
      // ids unique across the document?
      const ids = doc2.annotations.map((a) => a.id);
      uit.__g.dubbeleIds = ids.length - new Set(ids).size;
      const naPlakIds = getActiveDocument().annotations.map((a) => a.id);
      uit.__g.dubbeleIdsInModel = naPlakIds.length - new Set(naPlakIds).size;
    }
    // h. relations on the page: replies, reply group, leaders, layer, link to a page,
    // page scale, count group; copied while never saved, same document and other document
    {
      const { addLayer } = await import('/js/annotations/annotatie-lagen.js');
      const { zetPaginaSchalen } = await import('/js/pdf/pagina-schalen-app.js');
      const maakRelaties = (doc) => {
        const laag = addLayer(doc, { name: 'Laag-1' }).layer;
        const mk = (p) => doc.annotations.push(createAnnotation({ page: 1, author: 'Tester', ...p }));
        mk({ id: 'rel-box', type: 'box', x: 40, y: 40, width: 90, height: 50, strokeColor: '#cc0000', color: '#cc0000', lineWidth: 2,
          replies: [{ id: 'rel-r1', author: 'Tester', text: 'first reply', createdAt: new Date().toISOString() }, { id: 'rel-r2', author: 'Tester', text: 'second reply', createdAt: new Date().toISOString() }] });
        mk({ id: 'rel-note', type: 'comment', x: 200, y: 40, text: 'group note', inReplyTo: 'rel-box', replyType: 'group', icon: 'comment' });
        mk({ id: 'rel-tb', type: 'textbox', x: 300, y: 200, width: 120, height: 40, text: 'with leaders', strokeColor: '#000000', color: '#000000',
          leaders: [{ id: 'rel-l1', kneeX: 250, kneeY: 150, tipX: 200, tipY: 140 }, { id: 'rel-l2', kneeX: 260, kneeY: 260, tipX: 210, tipY: 280 }] });
        mk({ id: 'rel-laag', type: 'box', x: 450, y: 40, width: 60, height: 40, strokeColor: '#0000cc', color: '#0000cc', lineWidth: 1, layer: laag.id });
        mk({ id: 'rel-link', type: 'link', x: 450, y: 120, width: 80, height: 20, linkTarget: { kind: 'page', page: 2, fit: 'xyz', left: 0, top: 500, zoom: 0 } });
        mk({ id: 'rel-c1', type: 'count', x: 450, y: 200, number: 1, subject: 'Doors', color: '#e11d48' });
        mk({ id: 'rel-c2', type: 'count', x: 480, y: 200, number: 2, subject: 'Doors', color: '#e11d48' });
        mk({ id: 'rel-meet', type: 'measureDistance', startX: 100, startY: 400, endX: 400, endY: 400, leaderStartX: 100, leaderStartY: 400, leaderEndX: 400, leaderEndY: 400, startHead: 'openCircle', endHead: 'openCircle', headSize: 8, color: '#ff0000', strokeColor: '#ff0000', lineWidth: 1, measureText: '300 mm', measureValue: 300, subject: 'Length' });
        doc.modified = true;
        zetPaginaSchalen(doc, [1], '1:50');
      };
      const toon = (doc, p) => {
        const l = op(doc, p);
        const ids = new Set(l.map((a) => a.id));
        const van = (t) => l.filter((a) => a.type === t);
        const box = l.find((a) => a.type === 'box' && a.replies?.length);
        const noot = l.find((a) => a.type === 'comment' && a.inReplyTo);
        const tb = l.find((a) => a.type === 'textbox' && a.leaders?.length);
        const laagBox = l.find((a) => a.type === 'box' && a.layer);
        const link = l.find((a) => a.type === 'link');
        const meet = l.find((a) => a.type === 'measureDistance');
        return {
          aantal: l.length,
          ids: l.map((a) => a.id),
          replies: box ? box.replies.map((r) => r.text) : null,
          replyIds: box ? box.replies.map((r) => r.id) : null,
          groepNootVerwijstNaarKopieBox: !!(noot && box && noot.inReplyTo === box.id),
          groepNootVerwijstNaarBron: !!(noot && noot.inReplyTo === 'rel-box'),
          leaders: tb ? tb.leaders.length : null,
          laag: laagBox ? laagBox.layer : null,
          linkDoel: link ? JSON.stringify(link.linkTarget) : null,
          tellingen: van('count').map((a) => `${a.subject}#${a.number}`),
          meet: meet ? meet.measureText : null,
          paginaSchaal: doc.pageScales?.[p]?.scaleRatio ?? null,
          pdfViewport: doc.pdfViewports?.[p] ? 'ja' : null,
        };
      };
      const doc = await open(bytes, 'h');
      maakRelaties(doc);
      const bronToon = toon(doc, 1);
      await kopieerPlak(1, 1);
      const nu = getActiveDocument();
      uit.__h = { bron: bronToon, zelfde: toon(nu, 2), bronNa: toon(nu, 1), alleIds: nu.annotations.length - new Set(nu.annotations.map((a) => a.id)).size };
      // other document
      const doc3 = await open(bytes, 'h2');
      await pm.pastePage(1);
      await pauze(300);
      uit.__h.anderDoc = toon(getActiveDocument(), 2);
      uit.__h.anderDocLagen = (getActiveDocument().annotationLayers || []).map((l) => l.name);
      // save and reload of the document with the paste
      const b = await echteBytes(nu);
      const doc4 = await open(b, 'h3');
      uit.__h.heropend = { p1: toon(doc4, 1), p2: toon(doc4, 2), dubbeleIds: doc4.annotations.length - new Set(doc4.annotations.map((a) => a.id)).size };
    }
    // i. a page the user turned in the app: what does the pasted page look like
    {
      const doc = await open(bytes, 'i');
      voeg(doc, 1, [definities[0], definities[9]]);
      doc.pageRotations = { ...(doc.pageRotations || {}), 1: 90 };
      doc.modified = true;
      await kopieerPlak(1, 1);
      const nu = getActiveDocument();
      const p2 = await nu.pdfDoc.getPage(2);
      uit.__i = { rotatiesModel: nu.pageRotations, pdfRotatiePagina2: p2.rotate, annotatiesP2: op(nu, 2).map((a) => `${a.type}@${Math.round(a.x)},${Math.round(a.y)}`) };
    }
    return uit;
  }, { bytes, kopieerPad: null });

  const typen = scen.__typen;
  const kolommen = Object.keys(scen).filter((k) => !k.startsWith('__') && !k.startsWith('f') || k.startsWith('f-pagina') && !k.endsWith('heropend'));
  if (tabel) {
    const tabelKolommen = kolommen.filter((k) => typeof scen[k][typen[0]] === 'string');
    console.log('type'.padEnd(18) + tabelKolommen.map((k) => k.slice(0, 22).padEnd(24)).join(''));
    for (const t of typen) {
      console.log(t.padEnd(18) + tabelKolommen.map((k) => String(scen[k][t] ?? '-').slice(0, 22).padEnd(24)).join(''));
    }
    console.log(JSON.stringify({ f: scen['f-pagina-niet-bezocht-heropend'], f2: scen['f2-niet-bezocht+gewijzigd-heropend'], g: scen.__g, i: scen.__i }));
    console.log(JSON.stringify(scen.__h));
  }

  // What a save and reload of the source itself gives is the best a copy can be: the
  // pasted page must match that, in every situation, for every type.
  const ctrl = scen['ctrl-opslaan-heropenen'];
  for (const k of ['a-nooit-opgeslagen', 'e1-ander-document', 'f-pagina-niet-bezocht', 'f2-niet-bezocht+gewijzigd', 'g-na-redo', 'g-opslaan-heropenen-p2']) {
    for (const t of typen) assert.equal(scen[k][t], ctrl[t], `${k}: ${t} arrives as after a save and reload of the source (got ${scen[k][t]}, expected ${ctrl[t]})`);
  }
  for (const t of typen) {
    assert.equal(scen['b-opgeslagen-heropend'][t] === undefined || scen['b-opgeslagen-heropend'][t] === 'ok' || ctrl[t] !== 'ok', true, `b: ${t} of a saved file`);
    const c = String(scen['c-gewijzigd-niet-opgeslagen'][t] ?? '');
    assert.ok((!/strokeColor/.test(c) || !['box', 'circle', 'line', 'arrow', 'polyline', 'cloud', 'draw', 'textbox', 'callout'].includes(t)) && !/~text/.test(c) && !/MISSING/.test(c) && !/~startX/.test(c), `c: the changes made since the save arrive (${t}: ${c})`);
    assert.ok(!/EXTRA/.test(String(scen['d-verwijderd'][t] ?? '')), `d: what was deleted since the save does not come back (${t})`);
  }
  for (const t of ['box', 'stamp', 'count', 'textbox']) assert.equal(scen['d-verwijderd'][t], undefined, `d: no ${t} on the pasted page`);
  // f: the pages and annotations around the pasted page keep what they had, nothing doubles
  for (const k of ['f-pagina-niet-bezocht-heropend', 'f2-niet-bezocht+gewijzigd-heropend']) {
    const r = scen[k];
    assert.equal(r.p2, r.p4, `${k}: the pasted page has as many as its source page`);
  }
  const g = scen.__g;
  assert.equal(g.totaalUndo, g.totaalVoorPlakken, 'g: undo takes the pasted annotations away');
  assert.equal(g.totaalRedo, g.totaalNa, 'g: redo brings them back');
  assert.equal(g.p1, g.p2, 'g: after save and reload both pages have the same number');
  assert.equal(g.dubbeleIds, 0, 'g: no double ids after reload');
  assert.equal(g.dubbeleIdsInModel, 0, 'g: no double ids in the model');
  const h = scen.__h;
  assert.equal(h.zelfde.aantal, h.bron.aantal, 'h: all annotations arrive');
  assert.ok(h.zelfde.ids.every((id) => !h.bron.ids.includes(id)), 'h: pasted annotations have their own ids');
  assert.deepEqual(h.zelfde.replies, h.bron.replies, 'h: replies arrive');
  assert.ok(h.zelfde.replyIds.every((id) => !h.bron.replyIds.includes(id)), 'h: the replies of the copy have their own ids');
  assert.equal(h.zelfde.groepNootVerwijstNaarKopieBox, true, 'h: the note of the reply group points at the copy');
  assert.equal(h.zelfde.groepNootVerwijstNaarBron, false, 'h: and not at the original');
  assert.equal(h.zelfde.leaders, 2, 'h: both leaders arrive');
  assert.equal(h.zelfde.laag, h.bron.laag, 'h: the layer stays');
  assert.equal(h.zelfde.paginaSchaal, '1:50', 'h: the page scale arrives');
  assert.deepEqual(h.zelfde.tellingen, h.bron.tellingen, 'h: the count markers arrive');
  assert.equal(h.zelfde.meet, h.bron.meet, 'h: the measurement arrives');
  assert.equal(JSON.parse(h.zelfde.linkDoel).page, JSON.parse(h.bronNa.linkDoel).page, 'h: the link to a page points at the same page as the original');
  assert.equal(h.anderDoc.aantal, h.bron.aantal, 'h: into another document all arrive');
  assert.equal(h.anderDoc.paginaSchaal, '1:50', 'h: and the page scale');
  assert.ok(h.anderDocLagen.includes('Laag-1'), 'h: and the layer');
  assert.equal(h.alleIds, 0, 'h: no double ids');
  assert.equal(h.heropend.dubbeleIds, 0, 'h: no double ids after reload');
  assert.equal(h.heropend.p2.aantal, h.bron.aantal, 'h: after reload the pasted page has all');
  assert.equal(h.heropend.p2.paginaSchaal, '1:50', 'h: and its page scale');
  assert.deepEqual(errors, [], 'no page errors');
  console.log('OK: a pasted page shows what the source page showed at the moment of copying');
} finally {
  if (browser) await browser.close();
  await server.close();
  await rm(cache, { recursive: true, force: true }).catch(() => {});
}
