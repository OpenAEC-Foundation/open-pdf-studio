import { monitorPdf } from './pdfjs-monitor-fixtures.mjs';

// #1702: triangle, lattice and flat patches with the same horizontal ramp.
export function meshFixture(type = 4, { power = 2, reverse = false, clip = false } = {}) {
  const values = t => power ? [t] : [255 - t, 0, t];
  const points = [0, 0, 0, 85, 0, 170, 0, 255, 85, 255, 170, 255,
    255, 255, 255, 170, 255, 85, 255, 0, 170, 0, 85, 0];
  const data = type === 4 ? [0, 0, 0, ...values(0), 0, 255, 0, ...values(255), 0, 0, 255, ...values(0)]
    : type === 5 ? [0, 0, ...values(0), 255, 0, ...values(255), 0, 255, ...values(0), 255, 255, ...values(255)]
    : [0, ...points, ...(type === 7 ? [85, 85, 85, 170, 170, 170, 170, 85] : []),
      ...values(0), ...values(0), ...values(255), ...values(255)];
  const content = clip ? 'q 20 0 60 100 re W n -1 0 0 1 100 0 cm /S1 sh Q' : '/S1 sh';
  const decode = !power ? '0 1 0 1 0 1' : reverse ? '2 0' : '0 1';
  const flag = type === 5 ? '/VerticesPerRow 2' : '/BitsPerFlag 8';
  const pdf = monitorPdf([
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 100 100] /Resources << /Shading << /S1 5 0 R >> >> /Contents 4 0 R >>',
    `<< /Length ${content.length} >>\nstream\n${content}\nendstream`,
    `<< /ShadingType ${type} /ColorSpace /DeviceRGB ${power ? '/Function 6 0 R ' : ''}/BitsPerCoordinate 8 /BitsPerComponent 8 ${flag} /Decode [0 100 0 100 ${decode}] /Length ${data.length} >>\nstream\n${String.fromCharCode(...data)}\nendstream`,
    `<< /FunctionType 2 /Domain [0 ${reverse ? 2 : 1}] /C0 [1 0 0] /C1 [${reverse ? '0.75 0 0.25' : '0 0 1'}] /N ${power || 1} >>`,
  ]);
  pdf[7] = 52; // PDF 1.4, byte-identical to the reported Type 4 fixture.
  return pdf;
}
