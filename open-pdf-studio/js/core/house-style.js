// The house style of the company (#1628): name, colours, fonts and logos for
// stamps, headers and footers, watermarks and the cover page of a merge.
//
// Two sources, one shape:
//   - a folder with brand.yaml (desktop). The choice is shared by the OpenAEC
//     tools on this computer: actief.json, { "dir": folder }, in the cache
//     folder of the user. A fetched house style is such a folder too, with
//     JSON in brand.yaml (JSON is valid YAML).
//   - the hosting site: huisstijl() of the host contract, the same call that
//     gives the drawing frames (pdf/huisstijl-kaders.js). Colours, fonts and
//     logos are used when the site gives them; else the logo of a frame.
//
// Without a house style nothing changes. Pure: the app parts are in
// house-style-app.js.

const LOGO_ORDER = ['main', 'main_hires', 'tagline', 'dark', 'symbol'];
const isObject = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const str = (v) => (typeof v === 'string' && v.trim() ? v.trim() : null);

// ── brand.yaml ──────────────────────────────────────────────────────────────

/** The text of a scalar: quoted, or plain up to a comment. */
function scalar(raw) {
  const s = raw.trim();
  if (s[0] === '"') {
    const m = /^"((?:[^"\\]|\\.)*)"/.exec(s);
    if (!m) return null;
    try { return JSON.parse(`"${m[1]}"`); } catch { return m[1]; }
  }
  if (s[0] === "'") {
    const m = /^'((?:[^']|'')*)'/.exec(s);
    return m ? m[1].replace(/''/g, "'") : null;
  }
  const plain = s.replace(/(^|\s)#.*$/, '').trim();
  return /^[[{&*!|>%@`]/.test(plain) ? null : plain;
}

/**
 * The part of YAML a brand.yaml uses: mappings by indentation with text
 * values. Lists and block texts are skipped. JSON is read as JSON.
 */
export function parseBrand(text) {
  const source = String(text ?? '').replace(/^\ufeff/, '');
  if (/^\s*\{/.test(source)) return JSON.parse(source);
  const root = {};
  const stack = [{ indent: -1, node: root }];
  let skipBelow = null;   // indentation of a key whose value is a list or block text
  for (const line of source.split(/\r?\n/)) {
    if (!line.trim() || /^\s*#/.test(line) || /^(---|\.\.\.|%)/.test(line)) continue;
    const indent = /^ */.exec(line)[0].length;
    if (skipBelow !== null) { if (indent > skipBelow) continue; skipBelow = null; }
    const m = /^ *("(?:[^"\\]|\\.)*"|'(?:[^']|'')*'|[^\s"'#:-][^:#]*?)\s*:(?:\s+(.*))?$/.exec(line);
    if (!m) { if (/^ *-/.test(line)) continue; throw new Error('brand.yaml'); }
    while (stack[stack.length - 1].indent >= indent) stack.pop();
    const parent = stack[stack.length - 1].node, key = scalar(m[1]);
    if (key === '__proto__') { skipBelow = indent; continue; }
    const value = (m[2] || '').replace(/^#.*$/, '').trim();
    if (!value) {
      parent[key] = {};
      stack.push({ indent, node: parent[key] });
    } else {
      const v = scalar(value);
      if (v === null) skipBelow = indent; else parent[key] = v;
    }
  }
  return root;
}

const colours = (section) => Object.fromEntries(Object.entries(isObject(section) ? section : {})
  .map(([k, v]) => [k, String((isObject(v) ? v.hex : v) ?? '').trim().toLowerCase()])
  .filter(([, v]) => /^#[0-9a-f]{6}$/.test(v)));
const texts = (section) => Object.fromEntries(Object.entries(isObject(section) ? section : {}).filter(([, v]) => str(v)));

/** A path from brand.yaml that stays inside its folder, or null. */
export function insideFolder(path) {
  const p = str(path)?.replace(/\\/g, '/');
  return p && !/^\/|:/.test(p) && !p.split('/').includes('..') ? p : null;
}

const inOrder = (logos) => [...LOGO_ORDER, ...Object.keys(logos)].filter((k, i, all) => k in logos && all.indexOf(k) === i);

/** The house style of a folder, or null when brand.yaml has no name. */
export function styleFromBrand(brand, folder) {
  const name = str(brand?.brand?.name);
  if (!name) return null;
  const logos = texts(brand.logos);
  return {
    source: 'folder', folder, name, tagline: str(brand.brand.tagline) || '',
    colors: colours(brand.colors), fonts: texts(brand.fonts),
    fontFiles: Object.fromEntries(Object.entries(texts(brand.font_files)).map(([k, v]) => [k, insideFolder(v)]).filter(([, v]) => v)),
    logos: inOrder(logos).map((k) => insideFolder(logos[k])).filter((p) => p && /\.(svg|png|jpe?g)$/i.test(p)).map((path) => ({ path })),
  };
}

/** The house style the hosting site gives, or null when it has none. */
export function styleFromHost(data) {
  const name = str(isObject(data?.merk) ? data.merk.naam : data?.merk);
  if (!name) return null;
  const usable = (l) => l?.bytes && /^(svg|png|jpe?g)$/.test(l.soort || '');
  const logos = isObject(data.logos) ? data.logos : {};
  const frames = Array.isArray(data.kaders) ? data.kaders : [];
  const style = {
    source: 'host', folder: null, name, tagline: str(data.merk?.tagline) || '',
    colors: colours(data.kleuren), fonts: texts(data.fonts?.rollen), fontFiles: {},
    logos: [...inOrder(logos).map((k) => logos[k]), ...frames.map((k) => k?.logo)].filter(usable).map((l) => ({ bytes: l.bytes, type: l.soort })),
  };
  // Only a name: nothing to apply.
  return style.logos.length || Object.keys(style.colors).length || Object.keys(style.fonts).length ? style : null;
}

// ── What the dialogs use ────────────────────────────────────────────────────

/** The colour for marks and accents, or null. */
export const accentColour = (style) => style?.colors.primary || style?.colors.accent || Object.values(style?.colors || {})[0] || null;
/** The colour for text, or null. */
export const textColour = (style) => style?.colors.text_dark || style?.colors.text || style?.colors.secondary || accentColour(style);
const headingFont = (style) => style?.fonts.heading || style?.fonts.kop || null;
const bodyFont = (style) => style?.fonts.body || style?.fonts.tekst || headingFont(style);

/** "SpaceGrotesk-Bold" and "Space Grotesk" are the same family. */
const familyKey = (name) => String(name || '').replace(/[-_ ]?(regular|medium|semibold|extrabold|bold|light|italic|book|black|thin)\b.*$/i, '').replace(/[^a-z0-9]/gi, '').toLowerCase();

/**
 * The font of the house style among the fonts a dialog offers: the family
 * itself, else the standard font of its kind; null without a font.
 */
export function offeredFont(style, offered, role = 'body') {
  const name = role === 'heading' ? headingFont(style) || bodyFont(style) : bodyFont(style);
  if (!name) return null;
  const key = familyKey(name);
  const same = offered.find((f) => familyKey(f) === key);
  if (same) return same;
  const kind = /mono|courier|consol|code/.test(key) ? 'Courier'
    : /times|georgia|garamond|serif|roman|merriweather|playfair|baskerville|lora|cambria/.test(key) && !/sans/.test(key) ? 'Times New Roman' : 'Helvetica';
  return offered.includes(kind) ? kind : null;
}

/** The font files of the headings and of the text, for a file that embeds them. */
export function fontFiles(style) {
  const file = (name) => (name && style.fontFiles[name]) || null;
  return { heading: file(headingFont(style)), body: file(bodyFont(style)) };
}

/** The logo as an image mark at the top of the pages, beside the header text. */
export function headerLogo(id, header, logo, { maxWidth = 120, maxHeight = 34 } = {}) {
  const k = Math.min(maxWidth / logo.width, maxHeight / logo.height);
  return {
    id, type: 'imageWatermark', imageData: logo.dataUrl, width: logo.width * k, height: logo.height * k, scale: 1,
    opacity: 1, rotation: 0, position: header.headerLeft && !header.headerRight ? 'top-right' : 'top-left', layer: 'infront',
    pageRange: header.pageRange, customPages: header.customPages, enabled: true, uitBestand: false,
  };
}

// ── The choice, shared with the other tools ─────────────────────────────────

export const CHOICE_FILE = 'actief.json';
const withoutPrefix = (path) => path.replace(/^\\\\\?\\(UNC\\)?/, (_, unc) => (unc ? '\\\\' : ''));
export const joinPath = (folder, path) => {
  const sep = folder.includes('\\') ? '\\' : '/';
  return folder.replace(/[\\/]+$/, '') + sep + path.replace(/\//g, sep);
};

/**
 * @param {object} io  root(): Promise<string|null> the shared folder (null: no
 *   folders here), read(path): Promise<Uint8Array>, write(path, bytes),
 *   remove(path), host(): Promise<object|null>
 */
export function createHouseStyles(io) {
  const readFolder = async (folder) => styleFromBrand(parseBrand(new TextDecoder().decode(await io.read(joinPath(folder, 'brand.yaml')))), folder);
  return {
    /** The active house style, or null. Read again each time: the folder may have changed. */
    async active() {
      try {
        const hosted = await io.host();
        if (hosted) return styleFromHost(hosted);
      } catch { return null; }
      const root = await io.root();
      if (!root) return null;
      try {
        const choice = JSON.parse(new TextDecoder().decode(await io.read(joinPath(root, CHOICE_FILE))));
        return str(choice?.dir) ? await readFolder(withoutPrefix(choice.dir)) : null;
      } catch { return null; }
    },
    /** Take a folder with brand.yaml; throws NO_HOUSE_STYLE when it has none. */
    async choose(folder) {
      let style = null;
      try { style = await readFolder(folder); } catch { /* reported below */ }
      if (!style) throw new Error('NO_HOUSE_STYLE');
      await io.write(joinPath(await io.root(), CHOICE_FILE), new TextEncoder().encode(JSON.stringify({ dir: folder }, null, 2)));
      return style;
    },
    /** Back to no house style; the folder itself stays. */
    async clear() { await io.remove(joinPath(await io.root(), CHOICE_FILE)); },
    async file(style, path) { return io.read(joinPath(style.folder, path)); },
  };
}
