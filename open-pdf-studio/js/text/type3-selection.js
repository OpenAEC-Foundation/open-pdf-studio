// Some Type3 fonts draw a whole line in a small fraction of the nominal em.
// PDF.js measures its width correctly, but can use the full Tf for its height.
// Restrict the extra font lookup to unusually narrow, upright runs. In
// particular, leave matrices already scaled vertically by PDF.js alone.
function candidate(item) {
  const t = item.transform;
  return item.width > 0 && item.str && t?.[0] > 0 && t[1] === 0 && t[2] === 0
    && t[0] === t[3] && item.width < 0.2 * t[3] * item.str.length && item.str.trim().length > 0;
}

function lineScale(font) {
  if (!font?.isType3Font || font.vertical || !font.bbox || !font.fontMatrix) return 1;
  const [a, b, c, d, x, y] = font.fontMatrix;
  if (a !== d || b !== 0 || c !== 0 || x !== 0 || y !== 0) return 1;
  const height = (font.bbox[3] - font.bbox[1]) * d;
  return height > 0 && height < 0.5 ? height : 1;
}

// Only the selection layer receives adjusted copies. Keep the original text
// items (including the edit matrix), advances and baselines intact.
export async function selectionContent(content, page, resolveFonts) {
  const fonts = page.commonObjs;
  if (!fonts?.has) return content;
  const names = new Set();
  for (const item of content.items) {
    if (candidate(item)) names.add(item.fontName);
  }
  if (!names.size) return content;

  // Vector rendering can leave commonObjs empty. Avoid loading the operator
  // list for ordinary narrow text with known font metrics.
  if ([...names].some(name => !fonts.has(name) && !Number.isFinite(content.styles?.[name]?.ascent))) {
    try { await resolveFonts(page); } catch { /* use already resolved fonts */ }
  }
  const scales = new Map();
  for (const name of names) {
    if (!fonts.has(name)) continue;
    const scale = lineScale(fonts.get(name));
    if (scale !== 1) scales.set(name, scale);
  }
  if (!scales.size) return content;
  const items = content.items.map(item => {
    const scale = scales.get(item.fontName);
    if (!scale || !candidate(item) || item.height * scale < 0.01) return item;
    const transform = item.transform.slice();
    transform[3] *= scale;
    return { ...item, height: transform[3], transform };
  });
  return { ...content, items };
}
