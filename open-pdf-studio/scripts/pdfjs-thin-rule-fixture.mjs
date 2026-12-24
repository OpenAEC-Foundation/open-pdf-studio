// #1639: zelfgemaakte PDF's met dunne lijnen binnen een functieverloop
// (ShadingType 1). De functie legt plaats en breedte van elke lijn vast, dus de
// verwachting volgt uit de getallen hieronder en niet uit een andere weergave.
import { monitorPdf } from './pdfjs-monitor-fixtures.mjs';

const stream = (dict, data) => `<< ${dict} /Length ${data.length} >>\nstream\n${data}\nendstream`;

// De twee bestanden van het issue: 33 lijnen op een hele pagina, en het
// controlebestand met een herhaalde tegel van 56 pt.
export const PAGE_RULES = { width: 534, height: 775, spacing: 23.25, rule: 0.75, color: [0.35, 0.5, 0.72] };
export const TILE_RULES = { width: 224, height: 224, tile: 56, spacing: 8, rule: 1, color: [0.2, 0.2, 0.2] };

export function thinRuleFixture(route = 'mask', options = {}) {
  const { width, height, tile = 0, spacing, rule, color, rotate = 0, angle = 0, background = null, far = 1 } = { ...PAGE_RULES, ...options };
  const w = tile || width, h = tile || height;
  const mask = route === 'mask';
  // In het masker is een lijn 1 (dekkend); elders tekent de functie de kleur zelf.
  const on = mask ? '1' : color.join(' '), off = mask ? '0' : '1 1 1';
  const fn = stream(`/FunctionType 4 /Domain [0 ${far} 0 1] /Range [${mask ? '0 1' : '0 1 0 1 0 1'}]`,
    `{ exch pop ${h} mul ${spacing} div dup floor sub 0.5 sub abs ${rule / spacing / 2} lt { ${on} } { ${off} } ifelse }`);
  const unit = `[${w} 0 0 ${h} 0 0]`;
  const matrix = route === 'matrix' ? unit : '[1 0 0 1 0 0]';
  const shading = `<< /ShadingType 1 /ColorSpace /Device${mask ? 'Gray' : 'RGB'} /Domain [0 ${far} 0 1] /Matrix ${matrix} ${background ? `/Background [${background.join(' ')}]` : ''} /Function 4 0 R >>`;
  const whole = `0 0 ${width} ${height} re f`;
  const cos = Math.cos(angle * Math.PI / 180), sin = Math.sin(angle * Math.PI / 180);
  const turn = angle ? `1 0 0 1 ${width / 2} ${height / 2} cm ${cos} ${sin} ${-sin} ${cos} 0 0 cm 1 0 0 1 ${-width / 2} ${-height / 2} cm ` : '';
  const contents = {
    mask: `1 g ${whole} /Mask gs ${color.join(' ')} rg ${whole}`,
    direct: `q ${turn}${w} 0 0 ${h} 0 0 cm /Sh1 sh Q`,
    matrix: '/Sh1 sh',
    form: '/F1 Do',
    pattern: `/Pattern cs /P2 scn ${whole}`,
    stroke: `/Pattern CS /P2 SCN ${width} w ${width / 2} 0 m ${width / 2} ${height} l S`,
    tiling: `/Pattern cs /P1 scn ${whole}`,
    // Een deels doorzichtige tegel loopt over een eigen tegelcanvas.
    isolated: `/Half gs /Pattern cs /P1 scn ${whole}`,
    repeat: Array(6).fill(`q ${w} 0 0 ${h} 0 0 cm /Sh1 sh Q`).join(' '),
  }[route];
  if (contents === undefined) throw new Error('Unknown fixture route');
  return monitorPdf([
    '<< /Type /Catalog /Pages 2 0 R >>', '<< /Type /Pages /Count 1 /Kids [3 0 R] >>',
    `<< /Type /Page /Parent 2 0 R /Rotate ${rotate} /MediaBox [0 0 ${width} ${height}] /Contents 7 0 R /Resources << /Shading << /Sh1 5 0 R >> /Pattern << /P1 6 0 R /P2 10 0 R >> /XObject << /F1 8 0 R >> /ExtGState << /Half << /ca 0.5 >> /Mask << /SMask << /S /Luminosity /BC [0] /G 9 0 R >> >> >> >> >>`,
    fn, shading,
    stream(`/Type /Pattern /PatternType 1 /PaintType 1 /TilingType 1 /BBox [0 0 1 1] /XStep 1 /YStep 1 /Matrix ${unit} /Resources << /Shading << /Sh1 5 0 R >> >>`, '/Sh1 sh'),
    stream('', contents),
    stream(`/Type /XObject /Subtype /Form /BBox [0 0 1 1] /Matrix ${unit} /Resources << /Shading << /Sh1 5 0 R >> >>`, '/Sh1 sh'),
    stream(`/Type /XObject /Subtype /Form /BBox [0 0 ${width} ${height}] /Group << /S /Transparency /CS /DeviceGray /I true >> /Resources << /Pattern << /P1 6 0 R >> >>`, `/Pattern cs /P1 scn ${whole}`),
    `<< /Type /Pattern /PatternType 2 /Matrix ${unit} /Shading 5 0 R >>`,
  ]);
}

// Meet elke verwachte lijn langs een doorsnede: zwaartepunt en breedte (uit de
// hoeveelheid inkt) in pixels, plus het aantal losse banden onder rood 192.
export function measureThinRules(line, { height, spacing, rule, color, scale, reverse = true, strength = 1 }) {
  const full = 255 * (1 - color[0]) * strength;
  const rules = [];
  const count = Math.floor(height / spacing);
  for (let k = 0; k < count; k++) {
    const at = (k + 0.5) * spacing, expected = (reverse ? height - at : at) * scale;
    let ink = 0, moment = 0;
    for (let y = Math.max(0, Math.floor(expected - spacing * scale / 2)); y < Math.min(line.length, expected + spacing * scale / 2); y++) {
      const value = (255 - line[y][0]) / full;
      ink += value; moment += value * (y + 0.5);
    }
    rules.push({ shift: ink ? moment / ink - expected : NaN, width: ink });
  }
  let bands = 0;
  line.forEach((pixel, y) => { if (pixel[0] < 192 && !(line[y - 1]?.[0] < 192)) bands++; });
  const widths = rules.map(r => r.width);
  return { count, bands, expectedWidth: rule * scale, shift: Math.max(...rules.map(r => Math.abs(r.shift))),
    minWidth: Math.min(...widths), maxWidth: Math.max(...widths), meanWidth: widths.reduce((a, b) => a + b, 0) / count };
}
