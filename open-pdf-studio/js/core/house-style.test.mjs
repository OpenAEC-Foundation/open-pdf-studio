// The house style of the company (#1628): brand.yaml folder, hosting site, use.
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  accentColour, createHouseStyles, fontFiles, headerLogo, insideFolder, offeredFont, parseBrand, styleFromBrand, styleFromHost, textColour,
} from './house-style.js';

const YAML = `# made by hand
brand:
  name: "Bouwbureau \\"De Hoek\\""   # shown in the app
  tagline: 'Sinds ''98'
colors:
  primary: "#0055AA"
  text_dark: '#202020'   # ink
  wrong: rood
fonts:
  heading: SpaceGrotesk-Bold
  body: "Merriweather-Regular"
font_files:
  SpaceGrotesk-Bold: fonts/SpaceGrotesk-Bold.ttf
  Merriweather-Regular: ../../secret.ttf
gradient:
  strip: ["#D97706", "#F59E0B"]
  steps:
    - name: a
      at: 1
note: |
  primary: not a key
logos:
  symbol: logos/symbol.png
  main: logos/main.svg
  white: C:/elsewhere/white.png
`;

test('brand.yaml: comments, quotes, lists and block texts; JSON too', () => {
  const brand = parseBrand(YAML.replace(/\n/g, '\r\n'));
  assert.equal(brand.brand.name, 'Bouwbureau "De Hoek"');
  assert.equal(brand.brand.tagline, "Sinds '98");
  assert.equal(brand.primary, undefined);
  const style = styleFromBrand(brand, 'D:\\Huisstijl');
  assert.deepEqual(style.colors, { primary: '#0055aa', text_dark: '#202020' });
  assert.deepEqual(style.logos, [{ path: 'logos/main.svg' }, { path: 'logos/symbol.png' }], 'main first, nothing outside the folder');
  assert.deepEqual(fontFiles(style), { heading: 'fonts/SpaceGrotesk-Bold.ttf', body: null });
  assert.deepEqual(styleFromBrand(parseBrand(JSON.stringify(brand)), 'D:\\Huisstijl'), style);
  assert.equal(styleFromBrand(parseBrand('colors:\n  primary: "#000000"\n'), 'x'), null, 'no name, no house style');
  assert.throws(() => parseBrand('- a\nfoo bar'));
  for (const p of ['../a.png', '/a.png', 'C:\\a.png', 'a/../../b.png', '']) assert.equal(insideFolder(p), null, p);
});

test('colours and fonts for the dialogs', () => {
  const style = styleFromBrand(parseBrand(YAML), 'x'), offered = ['Helvetica', 'Arial', 'Times New Roman', 'Courier'];
  assert.equal(accentColour(style), '#0055aa');
  assert.equal(textColour(style), '#202020');
  assert.equal(offeredFont(style, offered, 'heading'), 'Helvetica');
  assert.equal(offeredFont(style, offered), 'Times New Roman');
  assert.equal(offeredFont(style, ['Arial', 'Space Grotesk'], 'heading'), 'Space Grotesk');
  assert.equal(offeredFont({ ...style, fonts: { body: 'JetBrainsMono-Regular' } }, offered), 'Courier');
  assert.equal(offeredFont({ ...style, fonts: {} }, offered), null);
  assert.equal(accentColour(null), null);
});

test('the hosting site: the logo of a frame works today, more when it is given', () => {
  const logo = { soort: 'png', bytes: new Uint8Array([1]) };
  const now = styleFromHost({ merk: 'Bureau', kaders: [{ naam: 'A1', logo: null }, { logo }] });
  assert.equal(now.name, 'Bureau');
  assert.deepEqual(now.logos, [{ bytes: logo.bytes, type: 'png' }]);
  const more = styleFromHost({ merk: { naam: 'Bureau' }, kleuren: { primary: { hex: '#AA0000' } }, fonts: { rollen: { body: 'Lato-Regular' } }, logos: { main: logo } });
  assert.equal(accentColour(more), '#aa0000');
  assert.equal(offeredFont(more, ['Helvetica']), 'Helvetica');
  assert.equal(styleFromHost({ merk: 'Bureau', kaders: [] }), null, 'only a name is nothing to apply');
  assert.equal(styleFromHost(null), null);
});

function store(files, { host = null } = {}) {
  return createHouseStyles({
    root: async () => 'C:\\Cache\\OpenAEC\\huisstijl', host: async () => host,
    read: async (p) => { if (!(p in files)) throw new Error('missing'); return new TextEncoder().encode(files[p]); },
    write: async (p, b) => { files[p] = new TextDecoder().decode(b); },
    remove: async (p) => { delete files[p]; },
  });
}

test('the choice is shared through actief.json and read again each time', async () => {
  const choice = 'C:\\Cache\\OpenAEC\\huisstijl\\actief.json';
  const files = { 'D:\\Stijl\\brand.yaml': YAML, 'D:\\Leeg\\brand.yaml': 'x: y' };
  const s = store(files);
  assert.equal(await s.active(), null);
  await assert.rejects(s.choose('D:\\Leeg'), /NO_HOUSE_STYLE/);
  await assert.rejects(s.choose('D:\\Nergens'), /NO_HOUSE_STYLE/);
  assert.equal(files[choice], undefined);
  await s.choose('D:\\Stijl');
  assert.deepEqual(JSON.parse(files[choice]), { dir: 'D:\\Stijl' });
  files['D:\\Stijl\\brand.yaml'] = 'brand:\n  name: Nieuw\n';
  assert.equal((await s.active()).name, 'Nieuw');
  files[choice] = JSON.stringify({ dir: '\\\\?\\D:\\Stijl' });   // as another tool writes it
  assert.equal((await s.active()).folder, 'D:\\Stijl');
  await s.clear();
  assert.equal(await s.active(), null);
  assert.equal((await store(files, { host: { merk: 'Site', kleuren: { primary: '#112233' } } }).active()).name, 'Site');
});

test('the logo goes beside the header text and keeps its proportions', () => {
  const logo = { dataUrl: 'data:', width: 1200, height: 300 };
  const mark = headerLogo('id', { headerLeft: '', headerRight: '', pageRange: 'custom', customPages: '2-3' }, logo);
  assert.deepEqual([mark.position, mark.width, mark.height, mark.customPages], ['top-left', 120, 30, '2-3']);
  assert.equal(headerLogo('id', { headerLeft: 'x', headerRight: '' }, logo).position, 'top-right');
});
