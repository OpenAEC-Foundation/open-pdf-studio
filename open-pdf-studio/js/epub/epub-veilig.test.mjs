import assert from 'node:assert/strict';
import test from 'node:test';
import { maakVeilig, schoonCss, cssBronnen, htmlBronnen, htmlNaarTekst, CSP } from './epub-veilig.js';

const basis = 'OEBPS/tekst/h1.xhtml';
const v = (html, extra = {}) => maakVeilig(html, { basisPad: basis, ...extra });

test('scripts, event-handlers en javascript:-links verdwijnen', () => {
  const r = v(`<html><head><script>alert(1)</script></head><body onload="x()"><p onclick="x()" class="a">Tekst</p>
    <script type="text/javascript">document.write('<script>')</script>
    <a href="javascript:alert(1)">kwaad</a><a href=" JaVaScRiPt:alert(1)">kwaad2</a><script src="x.js"/><img src="x" onerror="y()"/></body></html>`);
  assert.ok(!/script/i.test(r.lichaam + r.kop), r.lichaam);
  assert.ok(!/onclick|onerror|onload|javascript/i.test(r.lichaam), r.lichaam);
  assert.match(r.lichaam, /<p class="a">Tekst<\/p>/);
});

test('geneste truc met half script-tag kan geen nieuw script vormen', () => {
  const r = v('<body><scr<script>ipt>alert(1)</scr</script>ipt><p>ok</p></body>');
  assert.ok(!/<script/i.test(r.lichaam), r.lichaam);
  assert.match(r.lichaam, /ok/);
});

test('iframe, object, embed, base, form, meta en link met http verdwijnen', () => {
  const r = v(`<head><meta http-equiv="refresh" content="0;url=http://x"/><base href="http://x/"/><link rel="stylesheet" href="http://evil/a.css"/></head>
    <body><iframe src="http://x">fallback</iframe><object data="x.swf"><p>binnen</p></object><embed src="x"/><form action="http://x"><input name="a"/><p>vorm</p></form></body>`);
  assert.ok(!/iframe|object|embed|<base|<meta|<link|<form|<input|http/i.test(r.lichaam + r.kop), r.lichaam + r.kop);
  assert.match(r.lichaam, /vorm/);
  assert.ok(!/binnen|fallback/.test(r.lichaam));
});

test('afbeeldingen: alleen blob-adressen uit het boek, rest valt weg', () => {
  const urls = new Map([['OEBPS/afb/a.png', 'blob:http://x/1']]);
  const r = v('<body><img src="../afb/a.png" alt="een"/><img src="http://evil/t.png"/><img src="../afb/ontbreekt.png"/><img src="data:image/png;base64,AAAA"/><img src="data:text/html;base64,AAAA"/><img srcset="http://evil/a 2x" src="../afb/a.png"/></body>', { urls });
  assert.match(r.lichaam, /<img src="blob:http:\/\/x\/1" alt="een">/);
  assert.ok(!/evil/.test(r.lichaam));
  assert.match(r.lichaam, /<img src="data:image\/png;base64,AAAA">/);
  assert.ok(!/text\/html/.test(r.lichaam));
  assert.ok(!/srcset/.test(r.lichaam));
  assert.equal((r.lichaam.match(/<img>/g) || []).length, 3); // ontbrekend, http en data:text/html: zonder src
});

test('links: intern, fragment, extern en onbekend schema', () => {
  const r = v('<body><a href="h2.xhtml#x">a</a><a href="#kop">b</a><a href="https://example.org/p?q=1&amp;r=2">c</a><a href="file:///c:/x">d</a><a href="mailto:a@b.nl">e</a><a href="../../../buiten">f</a></body>', { spineVan: (p) => (p === 'OEBPS/tekst/h2.xhtml' ? 1 : -1) });
  assert.match(r.lichaam, /<a href="#" data-pad="OEBPS\/tekst\/h2.xhtml" data-frag="x" data-spine="1">a<\/a>/);
  assert.match(r.lichaam, /<a href="#" data-frag="kop">b<\/a>/);
  assert.match(r.lichaam, /data-extern="https:\/\/example.org\/p\?q=1&amp;r=2"/);
  assert.match(r.lichaam, /<a>d<\/a>/);
  assert.match(r.lichaam, /data-extern="mailto:a@b.nl"/);
  assert.match(r.lichaam, /<a>f<\/a>/);
});

test('een boek kan geen eigen data-attributen voor de lezer meegeven', () => {
  const r = v('<body><a href="x.xhtml" data-extern="javascript:alert(1)" data-pad="../../x">a</a><span data-extern="http://x">b</span></body>');
  assert.ok(!/javascript/.test(r.lichaam));
  assert.ok(!/<span data-/.test(r.lichaam));
  assert.match(r.lichaam, /data-pad="OEBPS\/tekst\/x.xhtml"/);
});

test('zelfsluitende niet-lege elementen worden open + dicht', () => {
  const r = v('<body><div class="x"/><a id="anker"/><p>na</p><br/><hr/></body>');
  assert.match(r.lichaam, /<div class="x"><\/div><a id="anker"><\/a><p>na<\/p><br><hr>/);
});

test('CSS: geen @import, geen netwerk, geen uitvoer; url() alleen naar blob', () => {
  const urls = new Map([['OEBPS/afb/a.png', 'blob:http://x/1'], ['OEBPS/f/font.woff', 'blob:http://x/2']]);
  const css = `@import url(http://evil/a.css); @import "b.css";
    @font-face { font-family: F; src: url("../f/font.woff"); }
    p { background: url(http://evil/t.png); } q { background-image: url('../afb/a.png'); width: expression(alert(1)); behavior: url(x.htc); -moz-binding: url(x); }
    /* </style><script> */ i { content: "</style><script>alert(1)</script>"; }`;
  const s = schoonCss(css, 'OEBPS/stijl/s.css', urls);
  assert.ok(!/@import|evil|expression\(|behavior|-moz-binding|<\/style/i.test(s), s);
  assert.match(s, /url\("blob:http:\/\/x\/2"\)/);
  assert.match(s, /url\("\"?\)?/);
  assert.ok(!s.includes('http://evil'));
});

test('stijlbladen worden ingebed en onder de lezerstijl gezet; inline style wordt gezuiverd', () => {
  const stijlen = new Map([['OEBPS/stijl.css', 'p { color: red; background: url(http://x/y); }']]);
  const r = v('<html><head><title>Titel &amp; zo</title><link rel="stylesheet" href="../stijl.css"/><style>h1{margin:0}</style></head><body class="boek"><p style="background:url(http://x/z)">t</p></body></html>', { stijlen });
  assert.equal(r.titel, 'Titel & zo');
  assert.equal(r.lichaamKlasse, 'boek');
  assert.match(r.kop, /color: red/);
  assert.match(r.kop, /h1\{margin:0\}/);
  assert.ok(!/http/.test(r.kop + r.lichaam));
});

test('htmlBronnen en cssBronnen verzamelen interne paden', () => {
  const b = htmlBronnen('<head><link rel="stylesheet" href="../s.css"/><style>p{background:url(x.png)}</style></head><body><img src="../afb/a.png"/><img src="http://x/y.png"/><svg><image xlink:href="../afb/b.svg"/></svg><p style="background:url(../afb/c.png)"></p></body>', basis);
  assert.deepEqual([...b.afbeeldingen].sort(), ['OEBPS/afb/a.png', 'OEBPS/afb/b.svg']);
  assert.deepEqual([...b.stijlbladen], ['OEBPS/s.css']);
  assert.deepEqual([...b.css].sort(), ['OEBPS/afb/c.png', 'OEBPS/tekst/x.png']);
  assert.deepEqual([...cssBronnen('a{b:url("../f/x.woff")} c{d:url(data:image/png;base64,AA)} e{f:url(http://x)}', 'OEBPS/stijl/s.css')], ['OEBPS/f/x.woff']);
});

test('htmlNaarTekst: tags weg, entiteiten gedecodeerd, blokgrenzen als regeleinde, geen script', () => {
  const t = htmlNaarTekst('<head><title>T</title></head><body><h1>Kop</h1><p>Een &amp; twee<br/>drie</p><script>x()</script><style>p{}</style><p>vier&nbsp;vijf</p></body>');
  assert.equal(t.replace(/\n+/g, '|'), '|Kop|Een & twee|drie|vier\u00a0vijf|');
});

test('de CSP sluit netwerk en script uit', () => {
  assert.match(CSP, /default-src 'none'/);
  assert.ok(!/script-src|http/.test(CSP));
});
