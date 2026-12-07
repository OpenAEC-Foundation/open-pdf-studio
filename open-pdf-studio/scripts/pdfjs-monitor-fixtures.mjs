// Zelfgemaakte minimale PDF's: geen gebruikersbestanden of downloads nodig.
export function monitorPdf(objects) {
  let s = '%PDF-1.7\n';
  const offsets = [];
  for (const [i, obj] of objects.entries()) {
    offsets.push(s.length); s += `${i + 1} 0 obj\n${obj}\nendobj\n`;
  }
  const xref = s.length;
  s += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  s += offsets.map(n => `${String(n).padStart(10, '0')} 00000 n \n`).join('');
  s += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Uint8Array.from(s, c => c.charCodeAt(0));
}
const stream = (dict, data) => `<< ${dict} /Length ${data.length} >>\nstream\n${data}\nendstream`;
export function functionShadingFixture(route = 'direct') {
  const matrix = route === 'matrix' ? '[100 0 0 100 0 0]' : '[1 0 0 1 0 0]';
  const contents = {
    direct: 'q 100 0 0 100 0 0 cm /Sh1 sh Q', matrix: '/Sh1 sh',
    form: '/F1 Do', pattern: '/Pattern cs /P1 scn 0 0 100 100 re f',
    tiling: '/Pattern cs /P1 scn 0 0 100 100 re f', annotation: '',
    reuse: 'q 1 0 0 1 0 0 cm /Sh1 sh Q q 100 0 0 100 0 0 cm /Sh1 sh Q q 100 0 0 100 0 0 cm /Sh1 sh Q',
  }[route];
  if (contents === undefined) throw new Error('Unknown fixture route');
  return monitorPdf([
    '<< /Type /Catalog /Pages 2 0 R >>', '<< /Type /Pages /Count 1 /Kids [3 0 R] >>',
    `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 100 100] /Resources << /Shading << /Sh1 5 0 R >> /Pattern << /P1 6 0 R >> /XObject << /F1 8 0 R >> >> /Contents 7 0 R ${route === 'annotation' ? '/Annots [9 0 R]' : ''} >>`,
    stream('/FunctionType 4 /Domain [0 1 0 1] /Range [0 1 0 1 0 1]', '{ add 0.5 mul dup dup }'),
    `<< /ShadingType 1 /ColorSpace /DeviceRGB /Domain [0 1 0 1] /Matrix ${matrix} /Function 4 0 R >>`,
    route === 'tiling' ? stream('/Type /Pattern /PatternType 1 /PaintType 1 /TilingType 1 /BBox [0 0 1 1] /XStep 1 /YStep 1 /Matrix [100 0 0 100 0 0] /Resources << /Shading << /Sh1 5 0 R >> >>', '/Sh1 sh')
      : '<< /Type /Pattern /PatternType 2 /Matrix [100 0 0 100 0 0] /Shading 5 0 R >>',
    stream('', contents),
    stream(`/Type /XObject /Subtype /Form /BBox [0 0 1 1] /Matrix ${route === 'annotation' ? '[1 0 0 1 0 0]' : '[100 0 0 100 0 0]'} /Resources << /Shading << /Sh1 5 0 R >> >>`, '/Sh1 sh'),
    '<< /Type /Annot /Subtype /Square /Rect [0 0 100 100] /F 4 /AP << /N 8 0 R >> >>',
  ]);
}
export function axialFixture({ matrix = [400, 0, 0, -100, 0, 100], bbox = null, radial = false } = {}) {
  return monitorPdf([
    '<< /Type /Catalog /Pages 2 0 R >>', '<< /Type /Pages /Count 1 /Kids [3 0 R] >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 400 100] /Resources << /Pattern << /P0 4 0 R >> >> /Contents 6 0 R >>',
    `<< /Type /Pattern /PatternType 2 /Matrix [${matrix.join(' ')}] /Shading << /ShadingType ${radial ? 3 : 2} /ColorSpace /DeviceRGB /Coords [${radial ? '0 0 0 0 0 1' : '0 0 1 1'}] /Extend [true true] ${bbox ? `/BBox [${bbox.join(' ')}]` : ''} /Function 5 0 R >> >>`,
    '<< /FunctionType 2 /Domain [0 1] /C0 [0 0 1] /C1 [1 1 0] /N 1 >>',
    stream('', '/Pattern cs /P0 scn 0 0 400 100 re f'),
  ]);
}
export function sharedBranchFixture() {
  return monitorPdf([
    '<< /Type /Catalog /Pages 2 0 R >>', '<< /Type /Pages /Count 1 /Kids [3 0 R] >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 220 85] /Resources << /ColorSpace << /CS0 [/Separation /Spot0 /DeviceGray 4 0 R] >> >> /Contents 5 0 R >>',
    stream('/FunctionType 4 /Domain [0 1] /Range [0 1]', '{ dup 0.5 mul exch 0.5 gt { 0.2 add } if }'),
    stream('', [0.25, 0.5, 0.75, 1].map((v, i) => `/CS0 cs ${v} scn ${10 + i * 50} 10 40 40 re f`).join('\n')),
  ]);
}
export function mappedSpaceFixture({ adjustment = -165, tc = 0, widths = [611, 722, 667, 722, 667, 278], explicitSpaces = true, toUnicode = true, initials = false } = {}) {
  const codes = initials ? [1, 6, 2, 6, 3, 6, 4, 6, 5] : explicitSpaces ? [1, 2, 3, 4, 5, 6, 1, 3, 4, 5] : [1, 2, 3, 4, 5];
  const tj = codes.map(n => `<${n.toString(16).padStart(2, '0')}>`).join(`${adjustment} `);
  return monitorPdf([
    '<< /Type /Catalog /Pages 2 0 R >>', '<< /Type /Pages /Count 1 /Kids [3 0 R] >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 5 0 R >> >> /Contents 4 0 R >>',
    stream('', `BT /F1 12 Tf ${tc} Tc 50 700 Td [${tj}] TJ ET`),
    `<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /FirstChar 1 /LastChar 6 /Widths [${widths.join(' ')}] /Encoding << /Type /Encoding /Differences [1 /T /R /A /C /K /space] >> ${toUnicode ? '/ToUnicode 6 0 R' : ''} >>`,
    stream('', '/CIDInit /ProcSet findresource begin 12 dict begin begincmap\n/CIDSystemInfo << /Registry (Adobe) /Ordering (UCS) /Supplement 0 >> def\n/CMapName /Test def /CMapType 2 def\n1 begincodespacerange <00> <FF> endcodespacerange\n6 beginbfchar <01> <0054> <02> <0052> <03> <0041> <04> <0043> <05> <004B> <06> <0020> endbfchar\nendcmap CMapName currentdict /CMap defineresource pop end end'),
  ]);
}
