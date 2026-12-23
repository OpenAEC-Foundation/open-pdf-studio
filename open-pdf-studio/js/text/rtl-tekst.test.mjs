// Rechts-naar-links regels bij PDF-tekst bewerken (#1607).
//   node --test js/text/rtl-tekst.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  heeftRtl, leesRtlRegel, visueleStukken, voorFontkit, rtlRechterkant,
} from './rtl-tekst.js';

// Losse glyfen op hun plek, zoals een PDF ze bewaart (presentatievormen).
function glyfen(woorden, maat = 20) {
  const items = [];
  for (const [x0, tekst] of woorden) {
    let x = x0;
    for (const c of tekst) {
      items.push({ text: c, dir: 'rtl', pdfX: x, pdfWidth: 6, fontSize: maat });
      x += 6;
    }
  }
  return items;
}

test('losse Arabische glyfen worden een regel in leesvolgorde met spaties', () => {
  // Weergave: links "في" (ي ف), rechts "بكم" (م ك ب), als vormen.
  const r = leesRtlRegel(glyfen([[100, '\uFEF2\uFED3'], [130, '\uFEE2\uFEDC\uFE91']]));
  assert.equal(r.text, 'بكم في');
  assert.equal(r.basis, 'rtl');
  assert.equal(r.kolommen, false);
  assert.equal(r.left, 100);
  assert.equal(r.right, 148);
  assert.ok(r.varianten.includes('\uFEF2\uFED3 \uFEE2\uFEDC\uFE91'), 'de weergavevolgorde is een variant');
});

test('gemengd met Latijn en cijfers, items al in leesvolgorde per stuk', () => {
  // Op de pagina van links naar rechts: ABC  مبنى  12  الطابق
  const r = leesRtlRegel([
    { text: 'الطابق', dir: 'rtl', pdfX: 200, pdfWidth: 40, fontSize: 20 },
    { text: 'ABC', dir: 'ltr', pdfX: 60, pdfWidth: 36, fontSize: 20 },
    { text: '12', dir: 'ltr', pdfX: 170, pdfWidth: 22, fontSize: 20 },
    { text: 'مبنى', dir: 'rtl', pdfX: 104, pdfWidth: 56, fontSize: 20 },
  ]);
  assert.equal(r.text, 'الطابق 12 مبنى ABC');
});

test('Hebreeuws met een getal', () => {
  const r = leesRtlRegel([
    { text: '2026', dir: 'ltr', pdfX: 100, pdfWidth: 44, fontSize: 20 },
    { text: 'שלום עולם', dir: 'rtl', pdfX: 152, pdfWidth: 90, fontSize: 20 },
  ]);
  assert.equal(r.text, 'שלום עולם 2026');
});

test('een Arabisch woord in een Engelse regel houdt de regel links-naar-rechts', () => {
  const r = leesRtlRegel([
    { text: 'Welcome to', dir: 'ltr', pdfX: 40, pdfWidth: 100, fontSize: 20 },
    { text: 'المكتب', dir: 'rtl', pdfX: 148, pdfWidth: 50, fontSize: 20 },
    { text: 'today', dir: 'ltr', pdfX: 206, pdfWidth: 50, fontSize: 20 },
  ]);
  assert.equal(r.text, 'Welcome to المكتب today');
  assert.equal(r.basis, 'ltr');
});

test('een groot gat in de regel telt als kolommen, onbruikbare codes als onleesbaar', () => {
  assert.equal(leesRtlRegel(glyfen([[100, 'אב'], [300, 'גד']])).kolommen, true);
  assert.equal(leesRtlRegel(glyfen([[100, 'א\uFFFD']])).onleesbaar, true);
});

test('schrijven: stukken van links naar rechts, cijfers en Latijn blijven in hun volgorde', () => {
  const stukken = visueleStukken([{ text: 'الطابق 12 مبنى ABC' }], 'rtl');
  assert.deepEqual(stukken.map(s => s.text.trim()).filter(Boolean), ['ABC', 'مبنى', '12', 'الطابق']);
  assert.deepEqual(stukken.filter(s => s.text.trim()).map(s => s.rtl), [false, true, false, true]);
});

test('schrijven: opmaak van een woord blijft bij dat woord', () => {
  const stukken = visueleStukken([{ text: 'שלום ' }, { text: 'עולם', bold: true }], 'rtl');
  assert.equal(stukken[0].text, 'עולם');
  assert.equal(stukken[0].bold, true);
  assert.equal(stukken.at(-1).text.trim(), 'שלום');
});

test('lezen en schrijven zijn elkaars omkering', () => {
  for (const zin of ['مرحبا بكم في المكتب', 'الطابق 12 مبنى ABC', 'שלום (עולם) 2026', 'المبلغ 1,250.50 يورو']) {
    let x = 0;
    const items = visueleStukken([{ text: zin }], 'rtl').map((s) => {
      const item = { text: s.text, dir: s.rtl ? 'rtl' : 'ltr', pdfX: x, pdfWidth: s.text.length * 8, fontSize: 16 };
      x += s.text.length * 8;
      return item;
    });
    assert.equal(leesRtlRegel(items).text, zin);
  }
});

test('fontkit krijgt gespiegelde haakjes en omgedraaide Arabische cijfers', () => {
  assert.equal(voorFontkit({ text: '(מ)', rtl: true }), ')מ(');
  assert.equal(voorFontkit({ text: ' - ', rtl: true }), ' - ');
  assert.equal(voorFontkit({ text: '١٢', rtl: false }), '٢١');
  assert.equal(voorFontkit({ text: 'ABC 12', rtl: false }), 'ABC 12');
});

test('heeftRtl en de rechterkant per regel', () => {
  assert.equal(heeftRtl('floor 12'), false);
  assert.equal(heeftRtl('floor ١٢'), false);
  assert.equal(heeftRtl('floor מ'), true);
  assert.equal(rtlRechterkant({ lineRtl: [{ right: 120 }] }, 3), 120);
  assert.equal(rtlRechterkant({}, 0), null);
});
