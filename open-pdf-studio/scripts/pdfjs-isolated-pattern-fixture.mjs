// Generated equivalents of PDF.js #22029 and proposal #22801 fixtures.
// Apache-2.0, Copyright Mozilla Foundation; no user document data.
export const patternCases = [
  { name: 'original', scales: [1, 5, 6, 10] },
  { name: 'origin', origin: [17, -23], matrix: [1,0,0,1,-17,23], scales: [6] },
  { name: 'translated', matrix: [1,0,0,1,25,-40], scales: [6] },
  { name: 'rotated', matrix: [0,1,-1,0,600,0], scales: [6] },
  { name: 'sheared', size: 1200, matrix: [1,0.2,0.3,1,-400,-400], scales: [6] },
  { name: 'sheared-repeated-control', matrix: [1,0.2,0.3,1,-30,-40], baselineFull: true, scales: [6] },
  { name: 'outer-alpha', alpha: 0.5, isolated: false, background: 0.8, scales: [6] },
  { name: 'outer-blend', blend: 'Multiply', isolated: false, background: 0.8, scales: [6] },
  { name: 'even-odd-clip', hole: true, scales: [6] },
  { name: 'direct', isolated: false, scales: [6] },
  { name: 'repeated', size: 100, scales: [6] },
  { name: 'thin-second-cell', thin: true, scales: [1, 2] },
];
export function isolatedPatternFixture({ origin = [0,0], matrix = [1,0,0,1,0,0], size = 600, isolated = true, alpha = 1, blend = 'Normal', hole = false, thin = false, background = 1 } = {}) {
  const [x,y] = origin;
  const w = thin ? 200 : 600, h = thin ? 100 : 600;
  const stream = (dict,data) => `<< ${dict} /Length ${data.length} >>\nstream\n${data}\nendstream`;
  const content = ` ${background} ${background} ${background} rg 0 0 ${w} ${h} re f /G gs ${hole ? '0 0 600 600 re 490 230 40 140 re W* n ' : ''}/Pattern cs /P scn 0 0 ${w} ${h} re f`;
  const paints = thin ? '1 0 0 rg 0 0 8100 100 re f 0 0 1 rg 8100 0 3900 100 re f 0 g 8099 0 2 100 re f' :
    `${isolated ? '/I gs ' : ''}${[[1,0,0],[0,1,0],[0,0,1],[0,0,0]].map((c,i) => `${c.join(' ')} rg ${x+i*size/4} ${y} ${size/4} ${size} re f`).join(' ')}`;
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${w} ${h}] /Resources << /Pattern << /P 5 0 R >> /ExtGState << /G << /ca ${alpha} /BM /${thin ? 'Multiply' : blend} >> >> >> /Contents 4 0 R >>`,
    stream('',content),
    stream(`/Type /Pattern /PatternType 1 /PaintType 1 /TilingType 1 /BBox [${thin?'0 0 12000 100':`${x} ${y} ${x+size} ${y+size}`}] /XStep ${thin?12000:size} /YStep ${thin?100:size} /Matrix [${thin?'1 0 0 1 -20000 0':matrix.join(' ')}] /Resources << /ExtGState << /I << /BM /Multiply >> >> >>`,paints),
  ];
  let pdf='%PDF-1.7\n'; const offsets=[0];
  objects.forEach((obj,i)=>{offsets.push(pdf.length);pdf+=`${i+1} 0 obj\n${obj}\nendobj\n`;});
  const xref=pdf.length;
  pdf+=`xref\n0 ${offsets.length}\n0000000000 65535 f \n`;
  for(const n of offsets.slice(1))pdf+=`${String(n).padStart(10,'0')} 00000 n \n`;
  pdf+=`trailer\n<< /Root 1 0 R /Size ${offsets.length} >>\nstartxref\n${xref}\n%%EOF\n`;
  return new TextEncoder().encode(pdf);
}
