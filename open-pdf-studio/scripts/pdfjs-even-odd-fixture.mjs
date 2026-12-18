// Generated fixtures: same-direction nested rectangles have a solid center
// with nonzero fill, and a white center with even-odd fill. No user PDF data.
export const fillCases = [
  { name: 'clipped', prefix: '0 0 10 10 re f*' },
  { name: 'consecutive', prefix: '0 0 10 10 re f* 2 2 5 5 re f* 1 1 4 4 re f' },
  { name: 'hidden', prefix: '/OC /Hidden BDC 0 0 10 10 re f* EMC' },
  { name: 'fill-stroke', prefix: '0 0 10 10 re B*', operator: 'B' },
  { name: 'close-fill-stroke', prefix: '0 0 10 10 re b*', operator: 'b' },
  { name: 'intentional-hole', prefix: '0 0 10 10 re f*', operator: 'f*', hole: true },
  { name: 'pattern', prefix: '0 0 10 10 re f*', pattern: 5 },
  { name: 'pattern-hole', prefix: '', pattern: 5, operator: 'f*', hole: true },
  { name: 'pattern-fast', prefix: '', pattern: 100 },
  { name: 'pattern-fast-hole', prefix: '', pattern: 100, operator: 'f*', hole: true },
];
export function evenOddFixture({ prefix = '0 0 10 10 re f*', operator = 'f', pattern = 0 } = {}) {
  const stream = (dict, data) => `<< ${dict} /Length ${data.length} >>\nstream\n${data}\nendstream`;
  const content = `0 g 1 w ${prefix} ${pattern ? '/Pattern cs /P scn' : ''} 40 20 40 60 re 50 30 20 40 re ${operator} 0 g 85 40 10 10 re f`;
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R /OCProperties << /OCGs [5 0 R] /D << /OFF [5 0 R] /Order [5 0 R] >> >> >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 100 100] /Resources << /Properties << /Hidden 5 0 R >> /Pattern << /P 6 0 R >> >> /Contents 4 0 R >>',
    stream('', content),
    '<< /Type /OCG /Name (Hidden) >>',
    stream(`/Type /Pattern /PatternType 1 /PaintType 1 /TilingType 1 /BBox [0 0 ${pattern || 5} ${pattern || 5}] /XStep ${pattern || 5} /YStep ${pattern || 5} /Resources << >>`, `0 g 0 0 ${pattern || 5} ${pattern || 5} re f`),
  ];
  let pdf = '%PDF-1.7\n'; const offsets = [0];
  objects.forEach((obj, i) => { offsets.push(pdf.length); pdf += `${i+1} 0 obj\n${obj}\nendobj\n`; });
  const xref = pdf.length;
  pdf += `xref\n0 ${offsets.length}\n0000000000 65535 f \n`;
  for (const n of offsets.slice(1)) pdf += `${String(n).padStart(10,'0')} 00000 n \n`;
  pdf += `trailer\n<< /Root 1 0 R /Size ${offsets.length} >>\nstartxref\n${xref}\n%%EOF\n`;
  return new TextEncoder().encode(pdf);
}
