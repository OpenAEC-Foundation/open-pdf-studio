import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { register } from 'node:module';
import { onthoudOpgeslagenVersie } from './opgeslagen-versie.js';
import {
  pdfDatum, foutMelding, isTijdstempelFout, weergaveRegels, vakNaarPdf, weergaveMaat, normaliseerKeuzes,
  STANDAARD_KEUZES, geldigeTijdstempelUrl,
} from './ondertekenen-regels.js';

const hier = dirname(fileURLToPath(import.meta.url));
const bron = (pad) => readFileSync(join(hier, pad), 'utf8').replace(/\r\n/g, '\n');

test('pdfDatum: lokale tijd met tijdzone in PDF-notatie', () => {
  const d = new Date(2026, 9, 27, 21, 30, 5);
  const m = /^D:(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})([+-])(\d{2})'(\d{2})'$/.exec(pdfDatum(d));
  assert.ok(m, pdfDatum(d));
  assert.deepEqual(m.slice(1, 7), ['2026', '10', '27', '21', '30', '05']);
  const verschil = -d.getTimezoneOffset();
  assert.equal(m[7], verschil >= 0 ? '+' : '-');
  assert.equal(Number(m[8]) * 60 + Number(m[9]), Math.abs(verschil));
});

test('foutMelding: bekende codes krijgen een eigen sleutel, de rest "intern"', () => {
  assert.deepEqual(foutMelding({ code: 'verkeerd-wachtwoord' }), {
    sleutel: 'digitalSign.errors.wrongPassword', opties: { detail: 'verkeerd-wachtwoord' },
  });
  assert.equal(foutMelding({ code: 'tijdstempel', detail: 'HTTP 500' }).opties.detail, 'HTTP 500');
  assert.equal(foutMelding({ code: 'afgebroken' }).sleutel, 'digitalSign.cancelled');
  assert.deepEqual(foutMelding({ code: 'sleutelprovider', detail: 'token' }), {
    sleutel: 'digitalSign.providerError', opties: { detail: 'token' },
  });
  assert.equal(foutMelding({ code: 'onbekend-nieuw' }).sleutel, 'digitalSign.errors.internal');
  assert.equal(foutMelding('kapot').sleutel, 'digitalSign.errors.internal');
  assert.equal(foutMelding('kapot').opties.detail, 'kapot');
  assert.equal(foutMelding(null).sleutel, 'digitalSign.errors.internal');
  assert.equal(isTijdstempelFout({ code: 'tijdstempel' }), true);
  assert.equal(isTijdstempelFout({ code: 'intern' }), false);
  assert.equal(isTijdstempelFout('tijdstempel'), false);
});

test('weergaveRegels: naam altijd, datum/reden/plaats alleen als ze er zijn', () => {
  const v = (k, o) => `${k}:${Object.values(o || {}).join(',')}`;
  assert.deepEqual(weergaveRegels({ naam: 'A. Tekenaar', datum: '27-10-2026', reden: ' Akkoord ', plaats: '' }, v), [
    'signedBy:A. Tekenaar', 'dateLine:27-10-2026', 'reasonLine:Akkoord',
  ]);
  assert.deepEqual(weergaveRegels({ naam: 'B' }, v), ['signedBy:B']);
});

test('vakNaarPdf: hoeken gesorteerd, ook als de y-as omdraait', () => {
  // Pagina van 842 hoog zonder draaiing: pdf.js zet y om (y_pdf = 842 - y).
  const naarPdf = (x, y) => [x, 842 - y];
  assert.deepEqual(vakNaarPdf({ x: 100, y: 700, width: 200, height: 60 }, naarPdf), [100, 82, 300, 142]);
  // Gedraaid (90°): x en y wisselen.
  const gedraaid = (x, y) => [y, x];
  assert.deepEqual(vakNaarPdf({ x: 10, y: 20, width: 30, height: 40 }, gedraaid), [20, 10, 60, 40]);
});

test('weergaveMaat: ~4 px per punt, lange zijde hooguit 2400', () => {
  assert.deepEqual(weergaveMaat(200, 60), { breedte: 800, hoogte: 240, schaal: 4 });
  const groot = weergaveMaat(1200, 300);
  assert.equal(groot.breedte, 2400);
  assert.equal(groot.hoogte, 600);
  assert.ok(weergaveMaat(0.1, 0.1).breedte >= 1);
});

test('normaliseerKeuzes: alleen bekende velden met het goede type, nooit een wachtwoord', () => {
  assert.deepEqual(normaliseerKeuzes(null), { ...STANDAARD_KEUZES });
  const k = normaliseerKeuzes({
    p12: '/pad/naar/id.p12', wachtwoord: 'geheim', zichtbaar: false, afbeelding: 2,
    windows: true, vingerafdruk: 'a'.repeat(64), certificaat: { naam: 'Test' },
    reden: 'Akkoord', subfilter: 'adbe.pkcs7.detached', tijdstempelUrl: 'https://tsa.example/tsr',
  });
  assert.equal(k.wachtwoord, undefined);
  assert.equal(k.windows, undefined);
  assert.equal(k.vingerafdruk, undefined);
  assert.equal(k.certificaat, undefined);
  assert.equal(k.p12, '/pad/naar/id.p12');
  assert.equal(k.zichtbaar, false);
  assert.equal(k.afbeelding, 2);
  assert.equal(k.subfilter, 'adbe.pkcs7.detached');
  assert.equal(normaliseerKeuzes({ subfilter: 'adbe.x509.rsa_sha1' }).subfilter, 'ETSI.CAdES.detached');
  assert.equal(normaliseerKeuzes({ afbeelding: 1.5 }).afbeelding, -1);
  assert.equal(normaliseerKeuzes({ zichtbaar: 'ja' }).zichtbaar, true);
});

test('geldigeTijdstempelUrl: leeg of http(s)', () => {
  assert.equal(geldigeTijdstempelUrl(''), true);
  assert.equal(geldigeTijdstempelUrl('  '), true);
  assert.equal(geldigeTijdstempelUrl('https://freetsa.org/tsr'), true);
  assert.equal(geldigeTijdstempelUrl('http://tsa.example:8080/'), true);
  assert.equal(geldigeTijdstempelUrl('file:///etc/passwd'), false);
  assert.equal(geldigeTijdstempelUrl('geen url'), false);
});

test('bedrading: knop, dialoog, Tauri-commando en optienamen passen bij Rust', () => {
  const lint = bron('../../solid/components/ribbon/CommentTab.jsx');
  assert.match(lint, /id="btn-digital-sign"/);
  assert.match(lint, /startDigitaalOndertekenen/);
  assert.match(bron('../../solid/components/DialogHost.jsx'), /'digital-sign': DigitaalOndertekenenDialog/);
  const lib = bron('../../../src-tauri/src/lib.rs');
  for (const cmd of ['pdf_sign', 'pdf_certificate_info', 'pdf_signature_list', 'pdf_signed_revision', 'pdf_windows_certificates', 'pdf_sign_windows']) {
    assert.match(lib, new RegExp(`handtekening::${cmd},`), cmd);
  }
  // De JS-opties (camelCase) horen bij de serde-namen van Ondertekenopties en ZichtbaarVeld.
  const rust = bron('../../../../open-pdf-signatures/src/onderteken.rs');
  assert.match(rust, /pub struct ZichtbaarVeld \{[^}]*pub pagina: u32,[^}]*pub rechthoek: \[f64; 4\],[^}]*pub weergave_base64:/s);
  assert.match(rust, /#\[serde\(rename = "ETSI\.CAdES\.detached"\)\]/);
  assert.match(rust, /#\[serde\(rename = "adbe\.pkcs7\.detached"\)\]/);
  const flow = bron('./ondertekenen.js');
  assert.match(flow, /zichtbaar = \{ pagina: keuze\.page, rechthoek, weergaveBase64 \}/);
  assert.match(flow, /invoke\('pdf_sign', args\)/);
  assert.match(bron('../../../src-tauri/src/handtekening.rs'), /pub async fn pdf_sign\([^)]*bron: String,[^)]*doel: String,[^)]*p12: String,[^)]*wachtwoord: String,[^)]*opties: Ondertekenopties,[^)]*tijdstempel_url: Option<String>,/s);
});

// De echte ondertekenstappen en documentstate, zonder bestanden of certificaatopslag.
register('../../core/app-test-hooks.mjs', import.meta.url, { data: { extraStubs: [
  '/js/core/platform.js', '/js/ui/chrome/tabs.js', '/js/pdf/loader.js', '/js/tools/tools/label-gebied-tool.js',
] } });
const { installeerBrowserStubs } = await import('../../core/app-test-hooks.mjs');
installeerBrowserStubs();
const { state, getActiveDocument } = await import('../../core/state.ts');
const { leesWindowsCertificaten, voerOndertekeningUit } = await import('./ondertekenen.js');

function scenario() {
  const certificaat = { naam: 'Test', ondersteund: true, vingerafdruk: 'AB'.repeat(32) };
  const keuzes = { ...STANDAARD_KEUZES, p12: 'test.p12', zichtbaar: false, reden: 'Test' };
  state.documents = [{ filePath: 'in.pdf', pdfDoc: {} }];
  state.activeDocumentIndex = 0;
  const doc = getActiveDocument();
  const bytes = new Uint8Array([1, 2, 3]);
  onthoudOpgeslagenVersie(doc, bytes);
  const oproepen = [];
  const nep = globalThis.__nep = {
    getCachedPdfBytes: () => bytes,
    isTauri: () => true, isMobile: () => false, saveFileDialog: () => 'uit.pdf',
    invoke: (...args) => { oproepen.push(args); },
    createTab: () => ({ index: 1 }),
  };
  window.__TAURI__ = { os: { type: () => 'windows' }, dialog: {} };
  const teken = (extra) => voerOndertekeningUit({ doc, keuzes, certificaat, windows: true, wachtwoord: 'test', ...extra });
  return { certificaat, keuzes, doc, oproepen, nep, teken };
}

test('alleen op Windows-desktop uitlezen, ook bij gelijke namen de gekozen vingerafdruk gebruiken', async () => {
  const { nep, certificaat, teken, oproepen } = scenario();
  const tweede = { ...certificaat, vingerafdruk: 'cd'.repeat(32) };
  nep.invoke = (...args) => {
    oproepen.push(args);
    return [certificaat, tweede, { ...certificaat, vingerafdruk: 'ongeldig' },
      { ...certificaat, ondersteund: false }, { ...certificaat, sleutelgebruikOndertekenen: false }];
  };
  for (const [tauri, mobiel, os] of [[false, false, 'windows'], [true, true, 'windows'], [true, false, 'linux']]) {
    nep.isTauri = () => tauri;
    nep.isMobile = () => mobiel;
    window.__TAURI__.os.type = () => os;
    assert.deepEqual(await leesWindowsCertificaten(), []);
    assert.equal((await teken()).ok, false);
  }
  nep.isTauri = () => true;
  nep.isMobile = () => false;
  window.__TAURI__.os.type = () => 'windows';
  assert.equal((await teken({ certificaat: null })).ok, false);
  assert.equal((await teken({ certificaat: { ...certificaat, vingerafdruk: '' } })).ok, false);
  assert.deepEqual(await leesWindowsCertificaten(), [certificaat, tweede]);
  assert.deepEqual(oproepen, [['pdf_windows_certificates']]);
  assert.equal((await teken({ certificaat: tweede })).ok, true);
  const [cmd, args] = oproepen[1];
  assert.equal(cmd, 'pdf_sign_windows');
  assert.match(args.opties.tijdstip, /^D:\d{14}/);
  assert.deepEqual(args, {
    bronHash: [...new Uint8Array(await crypto.subtle.digest('SHA-256', new Uint8Array([1, 2, 3])))], taal: 'en',
    bron: 'in.pdf', doel: 'uit.pdf', vingerafdruk: tweede.vingerafdruk, tijdstempelUrl: null,
    opties: { subfilter: 'ETSI.CAdES.detached', zichtbaar: null, reden: 'Test', plaats: null, contact: null, tijdstip: args.opties.tijdstip },
  });
});

test('een werkkopie mag niet de versie uit een ander tabblad ondertekenen', async () => {
  const { doc, teken, nep, oproepen } = scenario();
  doc.saveTargetPath = doc.filePath;
  doc.filePath = 'werkkopie.pdf';
  state.documents.push({ filePath: doc.saveTargetPath, pdfDoc: {} });
  const tweede = state.documents[1];
  const vervanging = new Uint8Array([4, 5, 6]);
  onthoudOpgeslagenVersie(tweede, vervanging);
  nep.getCachedPdfBytes = (pad) => pad === tweede.filePath ? vervanging : null;
  assert.equal((await teken()).reden, 'fout');
  assert.deepEqual(oproepen, []);

  // Een nieuwe geslaagde opslag van het eerste tabblad maakt het weer tekenbaar.
  const eigen = new Uint8Array([7, 8, 9]);
  onthoudOpgeslagenVersie(doc, eigen);
  nep.getCachedPdfBytes = (pad) => pad === doc.saveTargetPath ? eigen : null;
  assert.equal((await teken()).ok, true);
  assert.equal(oproepen[0][1].bron, 'in.pdf');
  assert.deepEqual(oproepen[0][1].bronHash, [...new Uint8Array(await crypto.subtle.digest('SHA-256', eigen))]);
});

test('vervangende cache tijdens Opslaan als stopt voor de provider', async () => {
  const { teken, nep, oproepen } = scenario();
  nep.saveFileDialog = () => {
    nep.getCachedPdfBytes = () => new Uint8Array([4, 5, 6]);
    return 'uit.pdf';
  };
  assert.equal((await teken()).reden, 'fout');
  assert.deepEqual(oproepen, []);
});

test('bestandsroute blijft standaard en gebruikt geen Windows-gegevens', async () => {
  const { teken, oproepen } = scenario();
  assert.equal((await teken({ windows: undefined })).ok, true);
  const [cmd, args] = oproepen[0];
  assert.equal(cmd, 'pdf_sign');
  assert.equal(args.p12, 'test.p12');
  assert.equal(args.wachtwoord, 'test');
  assert.ok(!('vingerafdruk' in args));
});

test('tijdstempel alleen na toestemming weglaten, afbreken stil bij beide pogingen', async () => {
  for (const windows of [true, false]) {
    for (const toestemming of [null, false, true]) {
      const { keuzes, teken, nep, oproepen } = scenario();
      keuzes.tijdstempelUrl = 'https://tsa.example';
      let vragen = 0;
      window.__TAURI__.dialog.ask = () => { vragen++; return toestemming; };
      nep.invoke = (cmd, args) => {
        oproepen.push([cmd, args]);
        throw { code: toestemming !== null && args.tijdstempelUrl ? 'tijdstempel' : 'afgebroken' };
      };
      assert.deepEqual(await teken({ windows }), { ok: false, reden: 'afgebroken' });
      assert.equal(vragen, toestemming === null ? 0 : 1);
      assert.equal(oproepen.length, toestemming ? 2 : 1);
      const [cmd, args] = oproepen[0];
      assert.equal(cmd, windows ? 'pdf_sign_windows' : 'pdf_sign');
      assert.equal(args.tijdstempelUrl, keuzes.tijdstempelUrl);
      if (toestemming) assert.deepEqual(oproepen[1], [cmd, { ...args, tijdstempelUrl: null }]);
    }
  }
});

test('na wisselen, bewerken of afbreken in de bestandsdialoog wordt niet getekend', async () => {
  for (const wijzig of [
    () => { state.activeDocumentIndex = -1; },
    (doc) => { doc.modified = true; },
    (doc) => { doc.filePath = 'ander.pdf'; },
    (doc) => { doc.pdfDoc = {}; },
    () => null,
  ]) {
    const { teken, doc, nep, oproepen } = scenario();
    nep.saveFileDialog = () => wijzig(doc) === null ? null : 'uit.pdf';
    assert.deepEqual(await teken(), { ok: false, reden: 'afgebroken' });
    assert.deepEqual(oproepen, []);
  }
});

test('na wisselen tijdens de tijdstempelvraag geen tweede aanroep', async () => {
  const { teken, keuzes, nep, oproepen } = scenario();
  keuzes.tijdstempelUrl = 'https://tsa.example';
  nep.invoke = (cmd) => { oproepen.push(cmd); throw { code: 'tijdstempel' }; };
  window.__TAURI__.dialog.ask = () => { state.activeDocumentIndex = -1; return true; };
  assert.deepEqual(await teken(), { ok: false, reden: 'afgebroken' });
  assert.deepEqual(oproepen, ['pdf_sign_windows']);
});

test('een afgebroken vakkeuze alleen bij hetzelfde document herstellen', async () => {
  const { teken, keuzes, nep, oproepen } = scenario();
  keuzes.zichtbaar = true;
  nep.kiesLabelGebied = () => null;
  assert.deepEqual(await teken(), { ok: false, reden: 'vak-afgebroken' });
  nep.kiesLabelGebied = () => { state.activeDocumentIndex = -1; return null; };
  assert.deepEqual(await teken(), { ok: false, reden: 'afgebroken' });
  assert.deepEqual(oproepen, []);
});
