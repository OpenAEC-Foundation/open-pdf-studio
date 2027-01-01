// #1410/#1411/#1434/#1462: generated one-page PDFs, no user files or downloads.
import { monitorPdf } from './pdfjs-monitor-fixtures.mjs';

const stream = (dict, data) => `<< ${dict} /Length ${data.length} >>\nstream\n${data}\nendstream`;
const latin1 = hex => hex.match(/../g).map(h => String.fromCharCode(parseInt(h, 16))).join('');
const utf16 = text => `<FEFF${[...Array(text.length).keys()].map(i => text.charCodeAt(i).toString(16).padStart(4, '0')).join('')}>`;

export function textPdf(content, { fonts, resources = '', extra = [] } = {}) {
  fonts ??= '/F1 << /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>';
  return monitorPdf([
    '<< /Type /Catalog /Pages 2 0 R >>', '<< /Type /Pages /Count 1 /Kids [3 0 R] >>',
    `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 400 200] /Resources << /Font << ${fonts} >> ${resources} >> /Contents 4 0 R >>`,
    stream('', content), ...extra,
  ]);
}

const span = (text, body) => `/Span << /ActualText ${utf16(text)} >> BDC ${body} EMC`;
const inText = body => `BT /F1 20 Tf 40 100 Td ${body} ET`;
const form = '/XObject << /X1 << >> /Fm 5 0 R >>';
export const ACTUAL_TEXT_CASES = {
  outside: { pdf: () => textPdf(span('RIGHT', inText('(WRONG) Tj'))), text: 'RIGHT' },
  inside: { pdf: () => textPdf(inText(span('RIGHT', '(WRONG) Tj'))), text: 'RIGHT' },
  pieces: { pdf: () => textPdf(inText(span('RIGHT', '[(WR) -400 (ON)] TJ 0 -4 Td (G) Tj'))), text: 'RIGHT' },
  named: { pdf: () => textPdf(`/Span /P1 BDC ${inText('(WRONG) Tj')} EMC`, { resources: `/Properties << /P1 << /ActualText (RIGHT) >> >>` }), text: 'RIGHT' },
  nested: { pdf: () => textPdf(span('RIGHT', `/ReversedChars BMC ${inText(`(WR) Tj ${span('INNER', '(ONG) Tj')}`)} EMC`)), text: 'RIGHT' },
  partOfWord: { pdf: () => textPdf(inText(`(of) Tj ${span('fi', '(#) Tj')} (ce room) Tj`)), text: 'office room' },
  betweenWords: { pdf: () => textPdf(inText(`(one ) Tj ${span('two', '(WRONG) Tj')} ( three) Tj`)), text: 'one two three' },
  whitespace: { pdf: () => textPdf(inText(`(one) Tj ${span('\t', '(....) Tj')} (two) Tj`)), text: 'one two' },
  blankGlyph: { pdf: () => textPdf(inText(`(one) Tj ${span('-', '( ) Tj')} (two) Tj`)), text: 'one-two' },
  empty: { pdf: () => textPdf(inText(`(one ) Tj ${span('', '(WRONG) Tj')} ( two) Tj`)), text: 'one two' },
  ligature: { pdf: () => textPdf(inText(span('\ufb01n', '(WRONG) Tj'))), text: 'fin' },
  controls: { pdf: () => textPdf(inText(span('RI\u0000GHT', '(WRONG) Tj'))), text: 'RIGHT' },
  arabic: { pdf: () => textPdf(inText(span('\u0645\u0631\u062d\u0628\u0627 7', '(ABCDEF) Tj'))), text: '\u0645\u0631\u062d\u0628\u0627 7', dir: 'rtl' },
  softHyphen: { pdf: () => textPdf(inText(`(exam) Tj ${span('\u00ad', '(-) Tj')} 0 -24 Td (ple) Tj`)), text: 'exam-ple' },
  unclosedInText: { pdf: () => textPdf(`BT /F1 20 Tf 40 100 Td /Span << /ActualText (RIGHT) >> BDC (WRONG) Tj ET BT /F1 20 Tf 40 60 Td (next) Tj ET`), text: 'RIGHTnext' },
  formKeepsText: { pdf: () => textPdf(span('ALT', '/Fm Do'), { resources: form, extra: [stream('/Type /XObject /Subtype /Form /BBox [0 0 400 200] /Resources << /Font << /F1 << /Type /Font /Subtype /Type1 /BaseFont /Helvetica >> >> >>', inText('(form) Tj'))] }), text: 'form' },
  ordinary: { pdf: () => textPdf(`/P << /MCID 0 >> BDC ${inText('(plain text) Tj')} EMC`), text: 'plain text' },
};

// Codes 1-5 are the glyphs that WinAnsi lacks or that need a fixed width.
const accentFont = (name = 'F1', base = 'Helvetica') => `/${name} << /Type /Font /Subtype /Type1 /BaseFont /${base} /FirstChar 0 /LastChar 255 /Widths [${
  Array.from({ length: 256 }, (_, c) => ({ 1: 333, 2: 278, 3: 278, 4: 333, 5: 333, 0x57: 944, 0x55: 722 })[c] ?? 556).join(' ')}] /Encoding << /Type /Encoding /BaseEncoding /WinAnsiEncoding /Differences [1 /dieresis /dotlessi /dotlessj /caron /cedilla] >> >>`;
const accents = body => () => textPdf(inText(body), { fonts: `${accentFont()} ${accentFont('F2', 'Times-Roman')}` });
export const ACCENT_CASES = {
  // As TeX does it: accent, back up, dotless letter.
  dotlessI: { pdf: accents('[(na) 28 <01> 305 <02> (ve word)] TJ'), text: 'na\u00efve word' },
  dotlessJ: { pdf: accents('[(a) 28 <04> 305 <03> (b)] TJ'), text: 'a\u01f0b' },
  letterFirst: { pdf: accents('[(caf) (e) 445 <04> -112 (s)] TJ'), text: 'caf\u011bs' },
  cedilla: { pdf: accents('[(gar) (c) 445 <05> -112 (on)] TJ'), text: 'gar\u00e7on' },
  // A wide capital: the accent is raised and starts well right of the letter.
  capital: { pdf: accents('(X) Tj 11.1 0 Td 3.9 6 Td <01> Tj -3.9 -6 Td (U) Tj 14.4 0 Td (Y) Tj'), text: 'X\u00dcY' },
  wideLetter: { pdf: accents('(X) Tj 11.1 0 Td 6.1 0 Td <01> Tj -6.1 0 Td (W) Tj 18.9 0 Td (Y) Tj'), text: 'X\u1e84Y' },
  wordBefore: { pdf: accents('(to ) Tj 33.4 0 Td <01> Tj -2.2 0 Td (e) Tj'), text: 'to \u00eb' },
  twoAccents: { pdf: accents('[(e) 445 <04> 333 <05>] TJ'), text: '\u011b\u0327'.normalize('NFC') },
  rotated: { pdf: accents('0 1 -1 0 200 40 Tm 90 Tz [(na) 28 <01> 305 <02> (ve)] TJ'), text: 'na\u00efve' },
  noOverlap: { pdf: accents('[(a) <01> (b)] TJ'), text: 'a\u00a8b' },
  punctuation: { pdf: accents('[<01> 305 (.)] TJ'), text: '\u00a8.' },
  otherFont: { pdf: accents('<01> Tj 0.5 0 Td /F2 20 Tf (e) Tj'), text: '\u00a8e' },
  lineAbove: { pdf: accents('<01> Tj 0 -24 Td (e) Tj'), text: '\u00a8e' },
  precomposed: { pdf: accents('(na\u00efve caf\u00e9) Tj'), text: 'na\u00efve caf\u00e9' },
};

// A symbolic Type1C font, from the PDF.js test suite (#22721, Apache-2.0). Its
// built-in encoding has 0-4: parenleftbig parenrightbig unknownGlyph
// bracketleftbig bracketrightbig, and A9 AD AB: parenleftbig.1 parenleftexA parenleftbtA.
const MATH_FONT = '010004010001010109546573744d617468000101011e1d000000b30f1d000000a9101d000000c4111d000000001d0000000012000801010d1a263443515d69706172656e6c656674626967706172656e7269676874626967756e6b6e6f776e476c797068627261636b65746c656674626967627261636b65747269676874626967706172656e6c6566746269672e31706172656e6c656674627441706172656e6c656674657841000000080001020304a9abad00018701880189018a018b018c018d018e00090101020910171e252c333a0e8b8b15a98b050e8b8b15a98b050e8b8b15a98b050e8b8b15a98b050e8b8b15a98b050e8b8b15a98b050e8b8b15a98b050e8b8b15a98b050e00';
export function mathFontPdf(codes, bfChars) {
  return textPdf(`BT /F1 20 Tf 10 100 Td <${codes}> Tj ET`, {
    fonts: '/F1 5 0 R',
    extra: [
      `<< /Type /Font /Subtype /Type1 /BaseFont /TestMath /FirstChar 0 /LastChar 173 /Widths [${'500 '.repeat(174)}] /Encoding << /Differences [5 /plus] >> /FontDescriptor 6 0 R ${bfChars ? '/ToUnicode 7 0 R' : ''} >>`,
      '<< /Type /FontDescriptor /FontName /TestMath /Flags 4 /FontBBox [0 0 500 700] /Ascent 700 /Descent 0 /FontFile3 8 0 R >>',
      stream('', `1 begincodespacerange <00> <FF> endcodespacerange ${(bfChars || []).length} beginbfchar ${(bfChars || []).join(' ')} endbfchar`),
      stream('/Subtype /Type1C', latin1(MATH_FONT)),
    ],
  });
}
export const TYPE1_CASES = {
  partial: { pdf: () => mathFontPdf('0001030405A9ADAB', ['<04> <0058>']), text: '()[X+(\u239c\u239d' },
  unknownName: { pdf: () => mathFontPdf('000201', ['<04> <0058>']), text: '(\ufffd)' },
  explicitWins: { pdf: () => mathFontPdf('000102', ['<00> <0041>', '<01> <0042>', '<02> <0043>']), text: 'ABC' },
  absent: { pdf: () => mathFontPdf('000103', null), text: '()[' },
};

export function gbkFontPdf({ descriptor = true, name = '#B7#C2#CB#CE_GB2312', widths = '/FirstChar 65 /LastChar 66 /Widths [500 600]' } = {}) {
  return textPdf('BT /F1 20 Tf 10 50 Td <41D6D042> Tj ET', {
    fonts: `/F1 << /Type /Font /Subtype /TrueType /BaseFont /${name} /Encoding /WinAnsiEncoding ${widths} ${
      descriptor ? `/FontDescriptor << /Type /FontDescriptor /FontName /${name} /Flags 32 /FontBBox [0 -200 1000 800] >>` : ''} >>`,
  });
}
export const GBK_CASES = {
  descriptor: { pdf: () => gbkFontPdf(), glyphs: [['A', 500], ['\u4e2d', 1000], ['B', 600]] },
  noDescriptor: { pdf: () => gbkFontPdf({ descriptor: false }), glyphs: [['A', 500], ['\u4e2d', 1000], ['B', 600]] },
  noWidths: { pdf: () => gbkFontPdf({ widths: '' }), glyphs: [['A', 1000], ['\u4e2d', 1000], ['B', 1000]] },
  latinName: { pdf: () => gbkFontPdf({ name: 'SomeLatinFont' }), glyphs: [['A', 500], ['\u00d6', 0], ['\u00d0', 0], ['B', 600]] },
};

// #1730: a single CID can represent several characters. ArialMT takes the
// standard-font fallback, Tahoma keeps the PDF's own map.
function cidTextPdf(name, values) {
  const codes = values.map((_, i) => (i + 1).toString(16).padStart(4, '0'));
  const pairs = values.map((text, i) => `<${codes[i]}> <${utf16(text).slice(5)}`);
  return textPdf(inText(`<${codes.join('')}> Tj`), {
    fonts: `/F1 << /Type /Font /Subtype /Type0 /BaseFont /${name} /Encoding /Identity-H /DescendantFonts [5 0 R] /ToUnicode 6 0 R >>`,
    extra: [
      `<< /Type /Font /Subtype /CIDFontType2 /BaseFont /${name} /DW 500 /CIDToGIDMap /Identity
        /CIDSystemInfo << /Registry (Adobe) /Ordering (Identity) /Supplement 0 >>
        /FontDescriptor << /Type /FontDescriptor /FontName /${name} /Flags 32 /FontBBox [0 -200 1000 800] /Ascent 800 /Descent -200 >> >>`,
      stream('', `1 begincodespacerange <0000> <FFFF> endcodespacerange ${pairs.length} beginbfchar ${pairs.join(' ')} endbfchar`),
    ],
  });
}
const measurement = ['3', '6', ' ', '1/2', '"', ' ', 'ffi'];
export const CID_CASES = {
  arial: { pdf: () => cidTextPdf('ArialMT', measurement), text: '36 1/2" ffi' },
  tahoma: { pdf: () => cidTextPdf('Tahoma', measurement), text: '36 1/2" ffi' },
  plain: { pdf: () => cidTextPdf('ArialMT', ['A', 'B']), text: 'AB' },
  sequence: { pdf: () => cidTextPdf('ArialMT', ['e\u0301', '\u{1f600}', 'X']), text: 'e\u0301\u{1f600}X' },
  embedded: { pdf: () => mathFontPdf('0001', ['<00> <006600660069>', '<01> <0031002F0032>']), text: 'ffi1/2' },
};
