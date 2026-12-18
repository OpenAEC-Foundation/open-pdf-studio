import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import i18next from 'i18next';
import LanguageDetector from 'i18next-browser-languagedetector';
import { initialLanguage, supportedLanguage } from './initial-language.js';

// Execute the real startup module with Vite's glob and browser storage supplied
// by the harness. Locale JSON and both i18next libraries are real.
async function start(t, browser, stored) {
  const descriptor = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  Object.defineProperty(globalThis, 'navigator', { configurable: true, value: browser });
  t.after(() => {
    if (descriptor) Object.defineProperty(globalThis, 'navigator', descriptor);
    else delete globalThis.navigator;
  });
  const loaded = new Set();
  const modules = new Proxy({}, { get: (_, path) => async () => {
    loaded.add(path.split('/')[2]);
    return { default: JSON.parse(await readFile(new URL(path, import.meta.url), 'utf8')) };
  } });
  const regionalModules = { './regional/es-MX.json': async () => {
    loaded.add('es-MX');
    return { default: JSON.parse(await readFile(new URL('./regional/es-MX.json', import.meta.url), 'utf8')) };
  } };
  const source = (await readFile(new URL('./config.js', import.meta.url), 'utf8'))
    .replace(/^import .*;\r?\n/gm, '')
    .replace("import.meta.glob('./locales/*/*.json')", 'modules')
    .replace("import.meta.glob('./regional/*.json')", 'regionalImporters')
    .replace(/export default i18next;/, '')
    .replace(/export /g, '');
  const instance = i18next.createInstance();
  const storage = () => {
    if (stored instanceof Error) throw stored;
    return stored;
  };
  const AsyncFunction = Object.getPrototypeOf(async function () {}).constructor;
  const api = await new AsyncFunction('i18next', 'LanguageDetector', 'leesOpslag', 'modules', 'regionalImporters', 'initialLanguage', 'supportedLanguage', source + '\nreturn { loadLocale };')(
    instance, LanguageDetector, storage, modules, regionalModules, initialLanguage, supportedLanguage,
  );
  return { instance, loaded, ...api };
}

test('Italian preference is loaded even when navigator.language says English', async t => {
  const { instance, loaded } = await start(t, { languages: ['it-IT', 'en-US'], language: 'en-US' });
  assert.equal(instance.t('cancel'), 'Annulla');
  assert.deepEqual([...loaded].sort(), ['en', 'it']);
});

test('unsupported first preference falls through to the next supported language', async t => {
  const { instance, loaded } = await start(t, { languages: ['zz-ZZ', 'it-IT'], language: 'zz-ZZ' });
  assert.equal(instance.t('cancel'), 'Annulla');
  assert.deepEqual([...loaded].sort(), ['en', 'it']);
});

test('stored regional language overrides the browser preferences', async t => {
  const { instance, loaded } = await start(t, { languages: ['en-US'], language: 'en-US' }, 'it-CH');
  assert.equal(instance.t('cancel'), 'Annulla');
  assert.deepEqual([...loaded].sort(), ['en', 'it']);
});

test('unavailable storage still permits Italian startup', async t => {
  const { instance } = await start(t, { languages: ['it-IT'], language: 'it-IT' }, new Error('Storage blocked'));
  assert.equal(instance.t('cancel'), 'Annulla');
});

test('unknown saved preference does not hide a supported browser preference', async t => {
  const { instance } = await start(t, { languages: ['it-IT'], language: 'it-IT' }, 'unknown');
  assert.equal(instance.t('cancel'), 'Annulla');
});

test('without a supported preference startup falls back to English only', async t => {
  const { instance, loaded } = await start(t, { languages: ['zz-ZZ'], language: 'zz-ZZ' });
  assert.equal(instance.t('cancel'), 'Cancel');
  assert.deepEqual([...loaded], ['en']);
});

test('resolver handles auto, regional codes, old browser fields and absent navigator', () => {
  const supported = ['en', 'it', 'nl'];
  assert.equal(initialLanguage('auto', { languages: ['IT-it'] }, supported), 'it');
  assert.equal(initialLanguage(null, { userLanguage: 'nl-NL', language: 'en-US' }, supported), 'nl');
  assert.equal(initialLanguage(null, undefined, supported), 'en');
});

test('choosing "auto" later uses the same resolver as startup', async () => {
  const source = (await readFile(new URL('./useTranslation.js', import.meta.url), 'utf8')).replace(/\r\n/g, '\n');
  const auto = source.slice(source.indexOf("if (lang === 'auto') {"), source.indexOf('await loadLocale(finalLang);'));
  assert.match(auto, /finalLang = initialLanguage\(undefined, /);
  assert.doesNotMatch(auto, /detected\[0\]/);
});

test('supported regional preferences keep their region and canonical spelling', () => {
  const supported = ['en', 'es', 'es-MX'];
  for (const candidate of ['es-MX', 'ES-mx', ' es-MX ']) {
    assert.equal(initialLanguage(candidate, { languages: ['en-US'] }, supported), 'es-MX');
  }
  assert.equal(initialLanguage('auto', { languages: ['es-MX', 'en-US'] }, supported), 'es-MX');
  assert.equal(initialLanguage(undefined, { language: 'es-AR' }, supported), 'es');
  assert.equal(initialLanguage('es', { language: 'es-MX' }, supported), 'es');
});

test('Mexican first start loads regional overrides plus Spanish and English fallback', async t => {
  const { instance, loaded } = await start(t, { languages: ['es-MX'], language: 'es-MX' });
  assert.equal(instance.language, 'es-MX');
  assert.deepEqual(instance.languages, ['es-MX', 'es', 'en']);
  assert.equal(instance.t('cancel'), 'Cancelar');
  assert.equal(instance.t('schedules.tpl.bendingSchedule', { ns: 'properties' }), 'Despiece de acero');
  assert.deepEqual([...loaded].sort(), ['en', 'es', 'es-MX']);
  instance.addResource('en', 'common', 'regionalFallbackTest', 'English fallback');
  assert.equal(instance.t('regionalFallbackTest'), 'English fallback');
});

test('stored Mexican preference wins over an English system', async t => {
  const { instance } = await start(t, { languages: ['en-US'], language: 'en-US' }, 'es-MX');
  assert.equal(instance.language, 'es-MX');
});

test('switching lazily to Mexico loads Spanish fallback without changing Spain', async t => {
  const { instance, loaded, loadLocale } = await start(t, { language: 'en-US' });
  await loadLocale('es-MX');
  await instance.changeLanguage('es-MX');
  const overrides = JSON.parse(await readFile(new URL('./regional/es-MX.json', import.meta.url), 'utf8'));
  const leafKeys = (obj, prefix = '') => Object.entries(obj).flatMap(([k, v]) => {
    const path = prefix ? `${prefix}.${k}` : k;
    return typeof v === 'object' && v !== null ? leafKeys(v, path) : [path];
  });
  for (const ns of instance.options.ns) {
    const spanish = JSON.parse(await readFile(new URL(`./locales/es/${ns}.json`, import.meta.url), 'utf8'));
    const changed = new Set(leafKeys(overrides[ns] || {}));
    assert.deepEqual(instance.getResourceBundle('es', ns), spanish, 'base resources stay intact');
    for (const key of leafKeys(spanish)) {
      if (!changed.has(key)) assert.deepEqual(instance.t(key, { ns }), instance.t(key, { ns, lng: 'es' }), `${ns}:${key}`);
    }
    for (const key of changed) assert.ok(leafKeys(spanish).includes(key), `override uses an existing key: ${ns}:${key}`);
  }
  await loadLocale('es-MX'); // idempotent
  assert.deepEqual([...loaded].sort(), ['en', 'es', 'es-MX']);
  await instance.changeLanguage('es');
  assert.equal(instance.t('schedules.tpl.bendingSchedule', { ns: 'properties' }), 'Planilla de doblado');
  assert.equal(instance.language, 'es');
});

test('active Mexican region drives measurements, number input and schedule CSV', async t => {
  const { instance, loadLocale } = await start(t, { language: 'es-MX' });
  const { stelNotatieBronIn, formatMaat, formatGetal } = await import('../core/maat-notatie.js');
  const { leesGetal } = await import('../core/getal-invoer.js');
  const { scheduleResultToCsv } = await import('../quantities/schedule-csv.js');
  let groeperen = true;
  stelNotatieBronIn(() => ({ taal: instance.language, groeperen }));
  t.after(() => stelNotatieBronIn(null));
  const csv = () => scheduleResultToCsv({ itemize: true,
    columns: [{ key: 'name', label: 'Zona' }, { key: 'area', label: 'Área', kind: 'number', unit: 'm²', decimals: 2 }],
    groups: [{ key: null, rows: [{ vals: { name: 'A', area: 1234.5 } }], subtotals: { area: 1234.5 } }],
    grandTotals: { area: 1234.5 },
  });
  assert.equal(formatMaat(1234.5, 'm²', 2), '1,234.50 m²');
  assert.equal(formatGetal(12345678.9, 2), '12,345,678.90');
  assert.equal(csv().split('\n')[1], 'A,"1,234.50"');
  for (const s of ['1234.5', '1,234.5']) assert.equal(leesGetal(s), 1234.5);
  groeperen = false;
  assert.equal(formatMaat(1234.5, 'm²', 2), '1234.50 m²');
  assert.equal(csv().split('\n')[1], 'A,1234.50');
  await loadLocale('es'); await instance.changeLanguage('es');
  assert.equal(formatMaat(1234.5, 'm²', 2), '1234,50 m²');
  groeperen = true;
  assert.equal(formatGetal(12345678.9, 2), '12.345.678,90');
});
