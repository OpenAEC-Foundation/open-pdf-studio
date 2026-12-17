// A callout, text box and typewriter text through the real saver and loader:
// the dictionary says the same as the appearance, so that another PDF editor
// that rebuilds the appearance keeps the colours and the direction of the
// text, and a file that such an editor saved again reads back the way that
// editor showed it. See tekstvak-interop.js.

import assert from 'node:assert/strict';
import test from 'node:test';
import { PDFName, PDFString, PDFHexString, PDFArray, PDFNumber, PDFRawStream, decodePDFRawStream } from 'pdf-lib';

import { opslaan, laad, leegBlad, woordenboeken, state } from './rondgang.testhulp.mjs';
import { apSom } from './tekstvak-interop.js';

const BLADEN = [0, 90, 180, 270];
const TOL = 0.02;

const basis = {
  page: 1, text: 'Note', fontSize: 12, fontFamily: 'Arial', opacity: 1, rotation: 0,
  textColor: '#0000ff', strokeColor: '#ff0000', color: '#ff0000', fillColor: '#ffff00',
  lineWidth: 2, borderStyle: 'solid',
};
const callout = (extra = {}) => ({
  ...basis, id: 'co', type: 'callout', x: 300, y: 200, width: 170, height: 60,
  arrowX: 120, arrowY: 380, kneeX: 270, kneeY: 230, armOriginX: 300, armOriginY: 230, ...extra,
});
const vak = (extra = {}) => ({ ...basis, id: 'tb', type: 'textbox', x: 100, y: 100, width: 170, height: 60, ...extra });
const typemachine = (extra = {}) => ({
  ...basis, id: 'tw', type: 'textbox', noWrap: true, x: 100, y: 300, width: 80, height: 20,
  strokeColor: 'none', fillColor: null, lineWidth: 0, ...extra,
});

// ── The dictionary as it is in the file ─────────────────────────────────────

const tekst = (o) => (o instanceof PDFString || o instanceof PDFHexString ? o.decodeText() : o === undefined ? undefined : String(o));
const getallen = (o) => (o instanceof PDFArray ? o.asArray().map((n) => n.asNumber()) : undefined);

/** The FreeText of a saved file, with the keys a test looks at. */
async function freeText(bytes) {
  const lijst = await woordenboeken(bytes);
  const ctx = lijst.doc.context;
  const item = lijst.find((l) => String(l.dict.get(PDFName.of('Subtype'))) === '/FreeText');
  const d = item.dict;
  const zoek = (naam) => ctx.lookup(d.get(PDFName.of(naam)));
  const ap = ctx.lookup(ctx.lookup(d.get(PDFName.of('AP'))).get(PDFName.of('N')));
  const bs = zoek('BS');
  const getal = (naam) => { const v = zoek(naam); return v instanceof PDFNumber ? v.asNumber() : undefined; };
  return {
    doc: lijst.doc, ctx, dict: d,
    rect: getallen(zoek('Rect')), da: tekst(zoek('DA')), ds: tekst(zoek('DS')),
    c: getallen(zoek('C')), ic: getallen(zoek('IC')), rand: getallen(zoek('OPS_BorderColor')),
    rd: getallen(zoek('RD')), cl: getallen(zoek('CL')),
    rotate: getal('Rotate') ?? 0, q: getal('Q'), som: getal('OPS_APSum'), opsRotation: getal('OPS_Rotation'),
    le: tekst(zoek('LE')), it: tekst(zoek('IT')),
    w: bs ? ctx.lookup(bs.get(PDFName.of('W'))).asNumber() : undefined,
    heeft: (naam) => d.get(PDFName.of(naam)) !== undefined,
    ap: new TextDecoder().decode(ap instanceof PDFRawStream ? decodePDFRawStream(ap).decode() : ap.getContents()),
  };
}

const kleur = (m) => String(m).toLowerCase();
function zelfdeVorm(a, b, bericht) {
  for (const k of ['x', 'y', 'width', 'height', 'rotation', 'arrowX', 'arrowY', 'kneeX', 'kneeY', 'armOriginX', 'armOriginY']) {
    if (b[k] === undefined) continue;
    assert.ok(Math.abs(a[k] - b[k]) <= TOL, `${bericht}: ${k} ${a[k]} is not ${b[k]}`);
  }
}
function zelfdeKleuren(a, b, bericht) {
  assert.equal(kleur(a.strokeColor), kleur(b.strokeColor), `${bericht}: border`);
  assert.equal(a.fillColor ? kleur(a.fillColor) : null, b.fillColor ? kleur(b.fillColor) : null, `${bericht}: fill`);
  assert.equal(kleur(a.textColor), kleur(b.textColor), `${bericht}: text`);
}

// ── What the saver writes ───────────────────────────────────────────────────

for (const blad of BLADEN) {
  test(`blad ${blad}: a callout with fill and border says so in the standard keys`, async () => {
    const ft = await freeText(await opslaan(await leegBlad({ rotatie: blad }), [callout()]));
    // The colour of /DA is the border and the callout line; the text colour is in /DS.
    assert.match(ft.da, /^1 0 0 RG 1 0 0 rg \/\S+ 12 Tf$/, ft.da);
    assert.match(ft.ds, /(^|;)color:#0000ff;/, ft.ds);
    // /C is the background of a FreeText.
    assert.deepEqual(ft.c, [1, 1, 0]);
    // The border colour once more in a key of the app's own, and never in
    // /IC: that is the interior colour of a line or shape, and a program that
    // applies it to a FreeText would fill the box with the border colour.
    assert.deepEqual(ft.rand, [1, 0, 0]);
    assert.equal(ft.heeft('IC'), false, 'no /IC on a FreeText');
    assert.equal(ft.w, 2);
    assert.equal(ft.it, '/FreeTextCallout');
    assert.equal(ft.le, '/ClosedArrow');
    // Upright on screen: /Rotate is the rotation of the page.
    assert.equal(ft.rotate, blad);
    assert.equal(ft.opsRotation, 0);
    // The appearance draws exactly those colours.
    assert.match(ft.ap, /(^|\n)1 0 0 RG(\n| )/);
    assert.match(ft.ap, /(^|\n)1 1 0 rg\n/);
    assert.match(ft.ap, /\n0 0 1 rg 0 Tc/);
    assert.equal(ft.som, apSom(ft.ap), '/OPS_APSum is the checksum of the appearance');
    assert.ok(Number.isInteger(ft.som) && ft.som >= 0 && ft.som <= 0x7fffffff, 'within the range of an integer in a PDF file');
    // /RD leaves the box: 170 x 60 on screen, so 60 x 170 in the page space of a quarter-turned page.
    const [bx, by] = [ft.rect[2] - ft.rd[2] - (ft.rect[0] + ft.rd[0]), ft.rect[3] - ft.rd[3] - (ft.rect[1] + ft.rd[1])];
    const kwart = blad === 90 || blad === 270;
    assert.ok(Math.abs(bx - (kwart ? 60 : 170)) < TOL && Math.abs(by - (kwart ? 170 : 60)) < TOL, `box inside /RD: ${bx} x ${by}`);
    // /CL: tip, knee, box; all inside /Rect.
    assert.equal(ft.cl.length, 6);
    for (let i = 0; i < 6; i += 2) {
      assert.ok(ft.cl[i] >= ft.rect[0] && ft.cl[i] <= ft.rect[2] && ft.cl[i + 1] >= ft.rect[1] && ft.cl[i + 1] <= ft.rect[3], `/CL point ${i / 2} inside /Rect`);
    }
  });

  test(`blad ${blad}: no fill is no /C, no border is width 0, and both come back that way`, async () => {
    const bron = await leegBlad({ rotatie: blad });
    const zonderVul = await opslaan(bron, [callout({ fillColor: null })]);
    const ftVul = await freeText(zonderVul);
    assert.equal(ftVul.heeft('C'), false);
    assert.doesNotMatch(ftVul.ap, /\nre\nB\n|\nf\n/);
    const [terugVul] = await laad(zonderVul);
    assert.equal(terugVul.type, 'callout');
    assert.equal(terugVul.fillColor ?? null, null, 'a callout without fill stays without fill');
    assert.equal(kleur(terugVul.strokeColor), '#ff0000');

    const zonderRand = await opslaan(bron, [callout({ strokeColor: 'none' })]);
    const ftRand = await freeText(zonderRand);
    assert.equal(ftRand.w, 0);
    assert.equal(ftRand.heeft('IC'), false);
    assert.equal(ftRand.heeft('OPS_BorderColor'), false);
    assert.equal(ftVul.heeft('IC'), false);
    assert.deepEqual(ftVul.rand, [1, 0, 0]);
    // The callout line stays, in the colour of the annotation.
    assert.match(ftRand.da, /^1 0 0 RG 1 0 0 rg /, ftRand.da);
    assert.deepEqual(ftRand.c, [1, 1, 0]);
    const [terugRand] = await laad(zonderRand);
    assert.equal(terugRand.strokeColor, 'none');
    assert.equal(terugRand.lineWidth, 2);
    assert.equal(kleur(terugRand.fillColor), '#ffff00');
  });

  test(`blad ${blad}: /Rotate follows a turned callout and a turned text box`, async () => {
    const bron = await leegBlad({ rotatie: blad });
    for (const [rotatie, verwacht] of [[90, (blad + 270) % 360], [-90, (blad + 90) % 360], [180, (blad + 180) % 360], [30, blad]]) {
      for (const model of [callout({ rotation: rotatie }), vak({ rotation: rotatie })]) {
        const ft = await freeText(await opslaan(bron, [model]));
        assert.equal(ft.rotate, verwacht, `${model.type} turned ${rotatie}`);
        assert.equal(ft.opsRotation, rotatie, 'the exact angle stays in the own key');
      }
    }
  });

  test(`blad ${blad}: a text box and a typewriter text`, async () => {
    const bron = await leegBlad({ rotatie: blad });
    const ft = await freeText(await opslaan(bron, [vak()]));
    assert.match(ft.da, /^1 0 0 RG 1 0 0 rg /, ft.da);
    assert.match(ft.ds, /(^|;)color:#0000ff;/);
    assert.deepEqual(ft.c, [1, 1, 0]);
    assert.deepEqual(ft.rand, [1, 0, 0]);
    assert.equal(ft.heeft('IC'), false, 'no /IC on a text box');
    assert.equal(ft.rotate, blad);
    assert.equal(ft.heeft('IT'), false);
    assert.equal(ft.heeft('RD'), false);
    assert.equal(ft.som, apSom(ft.ap));

    const tw = await freeText(await opslaan(bron, [typemachine()]));
    assert.equal(tw.it, '/FreeTextTypewriter');
    // No border and no callout line: /DA keeps the text colour.
    assert.match(tw.da, /^0 0 1 rg /, tw.da);
    assert.equal(tw.w, 0);
    assert.equal(tw.heeft('C'), false);
    assert.equal(tw.heeft('IC'), false, 'no /IC on a typewriter text');
    assert.equal(tw.rotate, blad);
  });

  test(`blad ${blad}: alignment is in /Q and in /DS`, async () => {
    const bron = await leegBlad({ rotatie: blad });
    for (const [textAlign, q] of [['center', 1], ['right', 2]]) {
      for (const model of [callout({ textAlign }), vak({ textAlign })]) {
        const bytes = await opslaan(bron, [model]);
        const ft = await freeText(bytes);
        assert.equal(ft.q, q);
        assert.match(ft.ds, new RegExp(`(^|;)text-align:${textAlign};`), ft.ds);
        const [terug] = await laad(bytes);
        assert.equal(terug.textAlign, textAlign);
      }
    }
    const links = await freeText(await opslaan(bron, [vak()]));
    assert.equal(links.q, undefined);
    assert.doesNotMatch(links.ds, /text-align/);
  });

  test(`blad ${blad}: save, load, save and load again changes nothing`, async () => {
    const bron = await leegBlad({ rotatie: blad });
    const modellen = [
      callout(), callout({ fillColor: null }), callout({ strokeColor: 'none' }), callout({ rotation: 90 }),
      callout({ rotation: -90, textAlign: 'right' }), vak(), vak({ rotation: 90 }), vak({ rotation: 30 }),
      vak({ fillColor: null, textAlign: 'center' }), typemachine(),
    ];
    for (const model of modellen) {
      const naam = `${model.type}${model.noWrap ? ' typewriter' : ''} rotation ${model.rotation}`;
      const eerste = await opslaan(bron, [structuredClone(model)]);
      const [geladen] = await laad(eerste);
      assert.equal(geladen.type, model.type, naam);
      zelfdeVorm(geladen, model, `${naam}, first load`);
      zelfdeKleuren(geladen, { ...model, fillColor: model.fillColor }, `${naam}, first load`);
      const tweede = await opslaan(bron, [structuredClone(geladen)]);
      const [nogEens] = await laad(tweede);
      zelfdeVorm(nogEens, geladen, `${naam}, second load`);
      zelfdeKleuren(nogEens, geladen, `${naam}, second load`);
      assert.equal(nogEens.textAlign, geladen.textAlign);
      const [a, b] = [await freeText(eerste), await freeText(tweede)];
      for (const k of ['da', 'ds', 'c', 'rand', 'rotate', 'q', 'w', 'le', 'it', 'opsRotation']) {
        assert.deepEqual(b[k], a[k], `${naam}: /${k} of the second save`);
      }
      assert.equal(a.heeft('IC') || b.heeft('IC'), false, `${naam}: no /IC`);
      for (const k of ['rect', 'rd', 'cl']) {
        if (!a[k]) { assert.equal(b[k], undefined); continue; }
        a[k].forEach((v, i) => assert.ok(Math.abs(v - b[k][i]) <= TOL, `${naam}: /${k}[${i}] ${b[k][i]} is not ${v}`));
      }
      assert.equal(b.ap, a.ap, `${naam}: the appearance of the second save`);
    }
  });
}

test('an empty text box or callout keeps its text colour', async () => {
  for (const blad of [0, 90]) {
    const bron = await leegBlad({ rotatie: blad });
    for (const model of [vak({ text: '' }), callout({ text: '' }), vak({ text: '', fillColor: null })]) {
      const [geladen] = await laad(await opslaan(bron, [structuredClone(model)]));
      assert.equal(kleur(geladen.textColor), '#0000ff', `${model.type} on blad ${blad}: not the background or black`);
      zelfdeKleuren(geladen, model, model.type);
    }
  }
});

test('text with coloured runs keeps the colour of the box, not that of its first run', async () => {
  const textRuns = [[{ text: 'red', bold: false, italic: false, color: '#ff0000' }, { text: ' and plain', bold: false, italic: false }]];
  const [geladen] = await laad(await opslaan(await leegBlad(), [vak({ text: 'red and plain', textRuns })]));
  assert.equal(kleur(geladen.textColor), '#0000ff');
});

// ── Files saved by earlier versions ─────────────────────────────────────────

/** Change the FreeText of a saved file and save it with pdf-lib. */
async function bewerk(bytes, wijzig) {
  const ft = await freeText(bytes);
  wijzig(ft);
  return ft.doc.save();
}
const zet = (ft, naam, waarde) => ft.dict.set(PDFName.of(naam), waarde);
const weg = (ft, ...namen) => namen.forEach((naam) => ft.dict.delete(PDFName.of(naam)));

/** The border colour where earlier versions kept it: in /IC. */
const randkleurInIc = (ft) => {
  const rand = ft.dict.get(PDFName.of('OPS_BorderColor'));
  if (rand === undefined) return;
  zet(ft, 'IC', rand);
  weg(ft, 'OPS_BorderColor');
};

/**
 * The dictionary as an earlier version wrote it: text colour in /DA, the
 * border colour in /IC, no /Rotate, no checksum.
 */
const alsEerder = (da) => (ft) => {
  zet(ft, 'DA', PDFString.of(ft.da.replace(/^.* rg (\/\S+ \S+ Tf)$/, `${da} $1`)));
  zet(ft, 'DS', PDFString.of(ft.ds.replace(/text-align:[a-z]+;/, '')));
  weg(ft, 'Rotate', 'OPS_APSum');
  randkleurInIc(ft);
};

for (const [versie, da] of [['text colour only', '0 0 1 rg'], ['border as stroking colour', '1 0 0 RG 0 0 1 rg']]) {
  for (const blad of BLADEN) {
    test(`a file of an earlier version (${versie} in /DA) on blad ${blad} loads as it was saved`, async () => {
      const bron = await leegBlad({ rotatie: blad });
      const modellen = [callout(), callout({ strokeColor: 'none' }), callout({ rotation: 90 }), vak(), vak({ rotation: -90 }),
        vak({ rotation: 30, textAlign: 'right' }), typemachine()];
      for (const model of modellen) {
        const oud = await bewerk(await opslaan(bron, [structuredClone(model)]), alsEerder(da));
        const ft = await freeText(oud);
        assert.equal(ft.som, undefined);
        assert.equal(ft.rotate, 0);
        assert.equal(ft.heeft('OPS_BorderColor'), false);
        assert.equal(ft.heeft('IC'), model.strokeColor !== 'none', 'the border colour of before is in /IC');
        const [geladen] = await laad(oud);
        const naam = `${model.type} rotation ${model.rotation}`;
        assert.equal(geladen.type, model.type, naam);
        zelfdeVorm(geladen, model, naam);
        zelfdeKleuren(geladen, model, naam);
        assert.equal(geladen.textAlign, model.textAlign, naam);
        assert.equal(geladen.lineWidth, model.strokeColor === 'none' && !model.noWrap ? 2 : model.lineWidth, naam);
      }
    });
  }
}

// ── Saving on top of the file that was opened ───────────────────────────────

const dictTekst = (ft) => ft.dict.toString();

for (const blad of BLADEN) {
  test(`blad ${blad}: an untouched text box of this version keeps its dictionary on the next save`, async () => {
    const bron = await leegBlad({ rotatie: blad });
    for (const model of [callout(), vak({ rotation: 90 }), typemachine()]) {
      const eerste = await opslaan(bron, [structuredClone(model)]);
      const tweede = await opslaan(eerste, await laad(eerste));
      const [a, b] = [await freeText(eerste), await freeText(tweede)];
      assert.equal(dictTekst(b), dictTekst(a), model.type);
      assert.equal(b.ap, a.ap);
    }
  });

  test(`blad ${blad}: an untouched text box of an earlier version gets the standard keys, its appearance stays`, async () => {
    const bron = await leegBlad({ rotatie: blad });
    for (const model of [callout(), callout({ strokeColor: 'none' }), callout({ rotation: 90 }), vak({ textAlign: 'right' }), vak({ rotation: -90 }), typemachine()]) {
      const naam = `${model.type} rotation ${model.rotation}`;
      const nieuw = await freeText(await opslaan(bron, [structuredClone(model)]));
      const oud = await bewerk(await opslaan(bron, [structuredClone(model)]), alsEerder('0 0 1 rg'));
      const voor = await freeText(oud);
      const geladen = await laad(oud);
      const opnieuw = await opslaan(oud, geladen);
      const na = await freeText(opnieuw);
      assert.equal(na.ap, voor.ap, `${naam}: the appearance is untouched`);
      assert.deepEqual(na.rect, voor.rect, naam);
      assert.equal(na.da, nieuw.da, `${naam}: /DA as this version writes it`);
      assert.equal(na.rotate, nieuw.rotate, `${naam}: /Rotate`);
      assert.equal(na.ds, nieuw.ds, `${naam}: /DS`);
      assert.equal(na.som, apSom(na.ap), `${naam}: /OPS_APSum`);
      // The border colour moved out of /IC into the own key.
      assert.equal(na.heeft('IC'), false, `${naam}: /IC is gone`);
      assert.deepEqual(na.rand, voor.ic, `${naam}: /OPS_BorderColor is what /IC was`);
      assert.deepEqual(na.rand, nieuw.rand, naam);
      // And it is the same annotation when opened again, also on the save after that.
      const [terug] = await laad(opnieuw);
      zelfdeVorm(terug, model, naam);
      zelfdeKleuren(terug, model, naam);
      const derde = await freeText(await opslaan(opnieuw, await laad(opnieuw)));
      assert.equal(dictTekst(derde), dictTekst(na), `${naam}: nothing more changes on the next save`);
    }
  });

  test(`blad ${blad}: turning a text box in the app moves /Rotate along, for a file of this and of an earlier version`, async () => {
    const bron = await leegBlad({ rotatie: blad });
    for (const eerder of [false, true]) {
      for (const model of [vak(), callout()]) {
        let bytes = await opslaan(bron, [structuredClone(model)]);
        if (eerder) bytes = await bewerk(bytes, alsEerder('0 0 1 rg'));
        const [geladen] = await laad(bytes);
        geladen.rotation = 90;
        const gedraaid = await opslaan(bytes, [geladen]);
        const ft = await freeText(gedraaid);
        const naam = `${model.type}${eerder ? ' of an earlier version' : ''}`;
        assert.equal(ft.rotate, (blad + 270) % 360, naam);
        assert.equal(ft.opsRotation, 90, naam);
        assert.equal(ft.som, apSom(ft.ap), `${naam}: the checksum is that of the new appearance`);
        assert.match(ft.da, /^1 0 0 RG 1 0 0 rg /, naam);
        const [terug] = await laad(gedraaid);
        assert.equal(terug.rotation, 90, naam);
        zelfdeVorm(terug, { ...model, rotation: 90 }, naam);
        zelfdeKleuren(terug, model, naam);
      }
    }
  });
}

test('an incremental save leaves an untouched text box of an earlier version as it is', async () => {
  const oud = await bewerk(await opslaan(await leegBlad(), [vak()]), alsEerder('0 0 1 rg'));
  const voor = await freeText(oud);
  const voorkeuren = state.preferences;
  state.preferences = { ...(voorkeuren || {}), incrementalSave: true };
  try {
    // Something else changes, so there is something to save.
    const modellen = await laad(oud);
    modellen.push({ id: 'bx', type: 'box', page: 1, x: 300, y: 300, width: 60, height: 40, rotation: 0,
      color: '#000000', strokeColor: '#000000', fillColor: null, lineWidth: 1, borderStyle: 'solid', opacity: 1 });
    const opnieuw = await opslaan(oud, modellen);
    assert.deepEqual([...opnieuw.subarray(0, oud.length)], [...oud], 'the bytes of the file are still there, with an addition behind them');
    const na = await freeText(opnieuw);
    assert.equal(dictTekst(na), dictTekst(voor));
    assert.equal(na.som, undefined);
    assert.deepEqual(na.ic, [1, 0, 0], '/IC stays where it was');
  } finally {
    state.preferences = voorkeuren;
  }
});

test('resizing a text box of an earlier version also brings its dictionary up to date', async () => {
  for (const blad of [0, 90]) {
    const bron = await leegBlad({ rotatie: blad });
    const oud = await bewerk(await opslaan(bron, [vak()]), alsEerder('0 0 1 rg'));
    const [geladen] = await laad(oud);
    geladen.width += 30;
    const groter = await opslaan(oud, [geladen]);
    const ft = await freeText(groter);
    assert.match(ft.da, /^1 0 0 RG 1 0 0 rg /, ft.da);
    assert.equal(ft.rotate, blad);
    assert.equal(ft.som, apSom(ft.ap), 'the checksum of the new appearance');
    assert.equal(ft.heeft('IC'), false);
    assert.deepEqual(ft.rand, [1, 0, 0]);
    const [terug] = await laad(groter);
    assert.ok(Math.abs(terug.width - 200) < TOL, `width ${terug.width}`);
    zelfdeKleuren(terug, vak(), `blad ${blad}`);
  }
});

test('a text box with a checksum that still has its border colour in /IC loses /IC on the next save', async () => {
  // As a build between two versions wrote it: the standard keys and the
  // checksum are there, the border colour is still in /IC.
  for (const blad of [0, 90]) {
    const bron = await leegBlad({ rotatie: blad });
    // That build wrote the checksum in 32 bits; another program may have
    // wrapped a large one to a negative number.
    for (const somErbij of [0, 0x80000000, -0x80000000]) {
      for (const model of [callout(), vak({ rotation: 90 })]) {
        const tussen = await bewerk(await opslaan(bron, [structuredClone(model)]), (ft) => {
          randkleurInIc(ft);
          zet(ft, 'OPS_APSum', ft.ctx.obj(ft.som + somErbij));
        });
        const voor = await freeText(tussen);
        assert.deepEqual([voor.ic, voor.rand, voor.som], [[1, 0, 0], undefined, apSom(voor.ap) + somErbij]);
        // Read as it always was: still the appearance of the app.
        const geladen = await laad(tussen);
        zelfdeKleuren(geladen[0], model, model.type);
        zelfdeVorm(geladen[0], model, model.type);
        const na = await freeText(await opslaan(tussen, geladen));
        assert.equal(na.heeft('IC'), false);
        assert.deepEqual(na.rand, [1, 0, 0]);
        assert.equal(na.ap, voor.ap);
        assert.equal(na.da, voor.da);
        assert.equal(na.som, apSom(na.ap), 'the checksum in the range of a PDF integer');
      }
    }
  }
});

test('a text box of an earlier version whose appearance another editor rebuilt is not marked as the app\'s', async () => {
  const bron = await leegBlad();
  const oud = await bewerk(await opslaan(bron, [vak()]), alsEerder('0 0 1 rg'));
  const ander = await bewerk(oud, herbouwd({ lijn: [0, 0, 1] }));
  const opnieuw = await opslaan(ander, await laad(ander));
  const ft = await freeText(opnieuw);
  assert.equal(ft.som, undefined);
  assert.equal(ft.da, '0 0 1 rg /Helv 12 Tf', 'the dictionary of the other editor stays');
  // Only the border colour of the app leaves /IC; it is as out of date in the own key as it was there.
  assert.equal(ft.heeft('IC'), false);
  assert.deepEqual(ft.rand, [1, 0, 0]);
  const [terug] = await laad(opnieuw);
  assert.equal(kleur(terug.strokeColor), '#0000ff', 'and the border is still what the appearance strokes with');
});

// ── A file that another PDF editor saved again ──────────────────────────────

const CM = { 0: '1 0 0 1 0 0', 90: '0 1 -1 0 0 0', 180: '-1 0 0 -1 0 0', 270: '0 -1 1 0 0 0' };
/** A point of page space in the space inside `cm` for /Rotate r. */
function inCm(r, x, y) {
  if (r === 90) return [y, -x];
  if (r === 180) return [-x, -y];
  if (r === 270) return [-y, x];
  return [x, y];
}
const g = (v) => Math.round(v * 1000) / 1000;

/**
 * The appearance another editor builds from the dictionary: no /Matrix, the
 * /BBox is /Rect, and everything inside one `cm` that turns with /Rotate.
 * @param {{binnen:number[], rotate:number, vul:number[]|null, lijn:number[]|null, lijndikte:number,
 *   tekstkleur:number[], cl?:number[]}} o  binnen: the box [x1, y1, x2, y2] in page space
 */
function apAnderProgramma({ binnen, rotate, vul, lijn, lijndikte, tekstkleur, cl }) {
  const [ax, ay] = inCm(rotate, binnen[0], binnen[1]);
  const [bx, by] = inCm(rotate, binnen[2], binnen[3]);
  const x = Math.min(ax, bx), y = Math.min(ay, by), w = Math.abs(bx - ax), h = Math.abs(by - ay);
  let s = `q ${CM[rotate]} cm\n`;
  if (vul) s += `${vul.join(' ')} rg\n`;
  if (lijn) s += `${lijn.join(' ')} RG\n${lijndikte} w\n`;
  if (cl && lijn) {
    const p = [];
    for (let i = cl.length - 2; i >= 0; i -= 2) p.push(inCm(rotate, cl[i], cl[i + 1]).map(g).join(' '));
    s += `${p[0]} m\n${p.slice(1).map((q) => `${q} l`).join('\n')}\nS\n`;
  }
  const verf = vul && lijn && lijndikte > 0 ? 'B' : vul ? 'f' : lijn && lijndikte > 0 ? 'S' : 'n';
  s += `${g(x)} ${g(y)} ${g(w)} ${g(h)} re\n${verf}\n`;
  s += `BT\n${tekstkleur.join(' ')} rg\n/Helv 12 Tf\n1 0 0 1 ${g(x + 3)} ${g(y + h - 14)} Tm\n(Note) Tj\nET\nQ\n`;
  return s;
}

/** The box of a FreeText in page space: /Rect without /RD. */
const binnenVan = (ft) => (ft.rd
  ? [ft.rect[0] + ft.rd[0], ft.rect[1] + ft.rd[1], ft.rect[2] - ft.rd[2], ft.rect[3] - ft.rd[3]] : ft.rect);

/**
 * Save the file again the way another editor does after the user touched the
 * annotation: the standard keys changed, the appearance rebuilt from them, and
 * every key the editor does not know left where it was.
 */
function herbouwd({ lijn = [1, 0, 0], vul = [1, 1, 0], tekstkleur = [0, 0, 1], lijndikte = 2, rotate, uitlijning } = {}) {
  return (ft) => {
    const r = rotate ?? ft.rotate;
    const ctx = ft.ctx;
    zet(ft, 'DA', PDFString.of(`${(lijn || tekstkleur).join(' ')} rg /Helv 12 Tf`));
    const hex = tekstkleur.map((v) => Math.round(v * 255).toString(16).padStart(2, '0')).join('');
    zet(ft, 'DS', PDFString.of(`font: Helvetica 12pt; text-align:${uitlijning || 'left'}; margin:3pt; line-height:13.8pt; color:#${hex}`));
    if (vul) zet(ft, 'C', ctx.obj(vul)); else weg(ft, 'C');
    if (r) zet(ft, 'Rotate', ctx.obj(r)); else weg(ft, 'Rotate');
    weg(ft, 'Q');
    zet(ft, 'BS', ctx.obj({ Type: 'Border', W: lijndikte, S: 'S' }));
    const inhoud = apAnderProgramma({ binnen: binnenVan(ft), rotate: r, vul, lijn, lijndikte, tekstkleur, cl: ft.cl });
    const stroom = ctx.stream(inhoud, {
      Type: 'XObject', Subtype: 'Form', FormType: 1, BBox: ft.rect,
      Resources: { Font: { Helv: { Type: 'Font', Subtype: 'Type1', BaseFont: 'Helvetica', Encoding: 'WinAnsiEncoding' } } },
    });
    zet(ft, 'AP', ctx.obj({ N: ctx.register(stroom) }));
  };
}

for (const blad of BLADEN) {
  test(`blad ${blad}: a callout another editor saved again without changing it reads back the same`, async () => {
    const bron = await leegBlad({ rotatie: blad });
    const model = callout();
    const eigen = await opslaan(bron, [structuredClone(model)]);
    const ander = await bewerk(eigen, herbouwd());
    const ft = await freeText(ander);
    assert.ok(ft.heeft('OPS_Rotation') && ft.heeft('OPS_BorderColor') && ft.heeft('OPS_APSum'), 'the keys of the app are still there');
    assert.notEqual(ft.som, apSom(ft.ap), 'but the appearance is no longer the one the app wrote');
    const [geladen] = await laad(ander);
    assert.equal(geladen.type, 'callout');
    zelfdeVorm(geladen, model, 'rebuilt');
    zelfdeKleuren(geladen, model, 'rebuilt');
    assert.equal(geladen.lineWidth, 2);
  });

  test(`blad ${blad}: colours changed in another editor come back as that editor showed them`, async () => {
    const bron = await leegBlad({ rotatie: blad });
    for (const model of [callout(), vak()]) {
      const eigen = await opslaan(bron, [structuredClone(model)]);
      // Green border, cyan background, black text, a thinner border.
      const ander = await bewerk(eigen, herbouwd({ lijn: [0, 0.5, 0], vul: [0, 1, 1], tekstkleur: [0, 0, 0], lijndikte: 1 }));
      const [geladen] = await laad(ander);
      assert.equal(geladen.type, model.type);
      assert.equal(kleur(geladen.strokeColor), '#008000', `${model.type}: the border follows the appearance, not the old own key`);
      assert.equal(kleur(geladen.fillColor), '#00ffff', `${model.type}: fill`);
      assert.equal(kleur(geladen.textColor), '#000000', `${model.type}: text`);
      assert.equal(geladen.lineWidth, 1);
      zelfdeVorm(geladen, model, model.type);

      // No fill and no border there.
      const kaal = await bewerk(eigen, herbouwd({ lijn: null, vul: null, lijndikte: 0 }));
      const [leeg] = await laad(kaal);
      assert.equal(leeg.fillColor ?? null, null, `${model.type}: no fill`);
      assert.equal(leeg.strokeColor, 'none', `${model.type}: no border`);
      assert.equal(kleur(leeg.textColor), '#0000ff');
    }
  });

  test(`blad ${blad}: a file from before /OPS_APSum that another editor rebuilt drops the old border colour`, async () => {
    const bron = await leegBlad({ rotatie: blad });
    for (const model of [callout(), vak()]) {
      const oud = await bewerk(await opslaan(bron, [structuredClone(model)]), alsEerder('0 0 1 rg'));
      // That editor took the border from the colour in /DA: the text colour.
      const ander = await bewerk(oud, (ft) => { herbouwd({ lijn: [0, 0, 1], rotate: blad })(ft); });
      const ft = await freeText(ander);
      assert.deepEqual(ft.ic, [1, 0, 0]);
      assert.equal(ft.som, undefined);
      const [geladen] = await laad(ander);
      assert.equal(kleur(geladen.strokeColor), '#0000ff', `${model.type}: what the appearance strokes with`);
      assert.equal(kleur(geladen.fillColor), '#ffff00');
    }
  });
}

test('text turned in another editor comes back turned, with the box it has there', async () => {
  const bron = await leegBlad();
  const model = vak();
  const eigen = await opslaan(bron, [structuredClone(model)]);
  // /Rotate 90: the text reads upwards inside the same /Rect.
  const [op] = await laad(await bewerk(eigen, herbouwd({ rotate: 90 })));
  assert.equal(op.rotation, -90);
  assert.ok(Math.abs(op.width - 60) < TOL && Math.abs(op.height - 170) < TOL, `box ${op.width} x ${op.height}`);
  assert.ok(Math.abs(op.x + op.width / 2 - 185) < TOL && Math.abs(op.y + op.height / 2 - 130) < TOL, 'same centre');
  const [neer] = await laad(await bewerk(eigen, herbouwd({ rotate: 270 })));
  assert.equal(neer.rotation, 90);
  const [om] = await laad(await bewerk(eigen, herbouwd({ rotate: 180 })));
  assert.equal(Math.abs(om.rotation), 180);
  assert.ok(Math.abs(om.width - 170) < TOL && Math.abs(om.height - 60) < TOL);

  // A box the app saved turned, set upright again there.
  const gedraaid = await opslaan(bron, [vak({ rotation: 90 })]);
  assert.equal((await freeText(gedraaid)).rotate, 270);
  const [recht] = await laad(await bewerk(gedraaid, herbouwd({ rotate: 0 })));
  assert.equal(recht.rotation, 0, 'the old /OPS_Rotation no longer counts');
  assert.ok(Math.abs(recht.width - 60) < TOL && Math.abs(recht.height - 170) < TOL);
});

test('a text box of another editor turned in the app keeps its turn', async () => {
  for (const blad of [0, 90]) {
    const bron = await leegBlad({ rotatie: blad });
    // As another editor has it: its own appearance, none of the keys of the app.
    const ander = await bewerk(await opslaan(bron, [vak()]), (ft) => {
      herbouwd()(ft);
      weg(ft, 'IC', 'OPS_BorderColor', 'OPS_Rotation', 'OPS_APSum');
    });
    const [geladen] = await laad(ander);
    assert.equal(geladen.rotation, 0);
    geladen.rotation = 90;
    const gedraaid = await opslaan(ander, [geladen]);
    assert.equal((await freeText(gedraaid)).rotate, (blad + 270) % 360);
    const [terug] = await laad(gedraaid);
    assert.equal(terug.rotation, 90, `blad ${blad}`);
    assert.ok(Math.abs(terug.width - 170) < TOL && Math.abs(terug.height - 60) < TOL, `blad ${blad}: ${terug.width} x ${terug.height}`);
  }
});

test('another editor that keeps the alignment in /DS only', async () => {
  const eigen = await opslaan(await leegBlad(), [vak()]);
  const [rechts] = await laad(await bewerk(eigen, herbouwd({ uitlijning: 'right' })));
  assert.equal(rechts.textAlign, 'right');
  const [midden] = await laad(await bewerk(eigen, herbouwd({ uitlijning: 'center' })));
  assert.equal(midden.textAlign, 'center');
  const [links] = await laad(await bewerk(eigen, herbouwd()));
  assert.equal(links.textAlign, undefined);
});

test('the keys of the app that have no standard counterpart stay after another editor saved the file', async () => {
  const eigen = await opslaan(await leegBlad(), [callout({ startHead: 'circle', endHead: 'closed', headSize: 11, leaderStyle: 'curved' })]);
  const [geladen] = await laad(await bewerk(eigen, herbouwd()));
  assert.deepEqual([geladen.startHead, geladen.endHead, geladen.headSize, geladen.leaderStyle], ['circle', 'closed', 11, 'curved']);
});

test('a file saved again after another editor changed it is the file of the app again', async () => {
  const bron = await leegBlad({ rotatie: 90 });
  const ander = await bewerk(await opslaan(bron, [callout()]), herbouwd({ lijn: [0, 0.5, 0], vul: [0, 1, 1] }));
  const [geladen] = await laad(ander);
  const opnieuw = await opslaan(bron, [structuredClone(geladen)]);
  const ft = await freeText(opnieuw);
  assert.match(ft.da, /^0 0\.50\d* 0 RG 0 0\.50\d* 0 rg /, ft.da);
  assert.deepEqual(ft.c, [0, 1, 1]);
  assert.equal(ft.rotate, 90);
  assert.equal(ft.som, apSom(ft.ap));
  const [terug] = await laad(opnieuw);
  zelfdeVorm(terug, geladen, 'saved again');
  zelfdeKleuren(terug, geladen, 'saved again');
});

// #1520: de dekkings-/mengmodus-kop wordt ná de FreeText-appearance toegevoegd.
for (const blad of BLADEN) {
  for (const stijl of [{ opacity: 0.9 }, { opacity: 1, blendMode: 'multiply' }]) {
    test(`blad ${blad}: gedraaid tekstvak met ${JSON.stringify(stijl)} houdt checksum en hoek`, async () => {
      const model = vak({ rotation: 30, ...stijl });
      const bytes = await opslaan(await leegBlad({ rotatie: blad }), [model]);
      const ft = await freeText(bytes);
      assert.match(ft.ap, /^\/GSo gs\n/);
      assert.equal(ft.som, apSom(ft.ap), 'checksum beschrijft de definitieve appearance');
      const [terug] = await laad(bytes);
      zelfdeVorm(terug, model, 'heropend');
      zelfdeKleuren(terug, model, 'heropend');
      assert.equal(terug.opacity, model.opacity);
    });
  }
}

test('oude save met dekking herstelt eigen hoek; echte appearance-wijziging blijft extern', async () => {
  const model = vak({ rotation: 33, opacity: 0.9 });
  const bytes = await opslaan(await leegBlad(), [model]);
  const ft = await freeText(bytes);
  assert.match(ft.ap, /^\/GSo gs\n/);
  ft.dict.set(PDFName.of('OPS_APSum'), ft.ctx.obj(apSom(ft.ap.slice(8))));
  const legacy = await ft.doc.save();
  const [terug] = await laad(legacy);
  zelfdeVorm(terug, model, 'oude checksum vóór dekking');
  zelfdeKleuren(terug, model, 'oude checksum vóór dekking');
  const opnieuw = await freeText(await opslaan(legacy, [terug]));
  assert.equal(opnieuw.som, apSom(opnieuw.ap), 'hersave herstelt definitieve checksum');

  // Zelfde kop maar gewijzigde inhoud mag de oude eigen sleutels niet vertrouwen.
  const n = ft.dict.lookup(PDFName.of('AP')).lookup(PDFName.of('N'));
  ft.dict.lookup(PDFName.of('AP')).set(PDFName.of('N'), ft.ctx.register(ft.ctx.flateStream(ft.ap + '\n0 0 m\n', Object.fromEntries(n.dict.entries().filter(([k]) => !['/Filter', '/Length'].includes(k.asString())).map(([k, v]) => [k.asString().slice(1), v])))));
  const { extractAnnotationColors } = await import('./loader/color-extraction.js');
  const extras = await extractAnnotationColors(1, ft.doc);
  const extra = [...extras.values()][0];
  assert.equal(extra.apVanApp, false);
  assert.equal(extra.rotation, undefined);
});
