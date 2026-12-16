import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { VC_RUNTIME_DLL, isArm64Hybride, leesImports, leesMachine, ontbrekendeRuntime, verkeerdeArchitectuur } from './controleer-vc-runtime.mjs';
import { crtMapIn, leesArch, verzamel, zoekCrtMap, DLLS, DOELMAP, CONFIG_NAAM, VERPLICHT } from './verzamel-vc-runtime.mjs';
import { leesBundelConfig } from './draagbare-zip.mjs';

// Een minimale PE32+ met één sectie waarin de importtabel (en optioneel de
// delay-importtabel) staat.
function maakPe({ imports = [], delay = [], machine = 0x8664, hybride = false }) {
  const SECTIE_VA = 0x1000;
  const SECTIE_RAW = 0x400;
  const PE = 0x80;
  const opt = PE + 24;
  const optGrootte = 112 + 16 * 8;
  const koppen = opt + optGrootte + 40;
  const buf = Buffer.alloc(SECTIE_RAW + 0x400);
  buf.writeUInt16LE(0x5a4d, 0);
  buf.writeUInt32LE(PE, 0x3c);
  buf.writeUInt32LE(0x00004550, PE);
  buf.writeUInt16LE(machine, PE + 4);
  buf.writeUInt16LE(1, PE + 6);
  buf.writeUInt16LE(optGrootte, PE + 20);
  buf.writeUInt16LE(0x20b, opt);
  buf.writeUInt32LE(16, opt + 108);
  const s = opt + optGrootte;
  buf.writeUInt32LE(0x400, s + 8);
  buf.writeUInt32LE(SECTIE_VA, s + 12);
  buf.writeUInt32LE(0x400, s + 16);
  buf.writeUInt32LE(SECTIE_RAW, s + 20);
  assert.ok(koppen <= SECTIE_RAW);

  let schrijfPos = 0x200; // namen
  const rvaVan = (raw) => SECTIE_VA + (raw - SECTIE_RAW);
  const naam = (n) => {
    const raw = SECTIE_RAW + schrijfPos;
    buf.write(`${n}\0`, raw, 'latin1');
    schrijfPos += n.length + 1;
    return rvaVan(raw);
  };
  if (imports.length) {
    const tabel = SECTIE_RAW;
    imports.forEach((n, i) => buf.writeUInt32LE(naam(n), tabel + i * 20 + 12));
    buf.writeUInt32LE(rvaVan(tabel), opt + 112 + 1 * 8);
  }
  if (delay.length) {
    const tabel = SECTIE_RAW + 0x100;
    delay.forEach((n, i) => {
      buf.writeUInt32LE(1, tabel + i * 32);
      buf.writeUInt32LE(naam(n), tabel + i * 32 + 4);
    });
    buf.writeUInt32LE(rvaVan(tabel), opt + 112 + 13 * 8);
  }
  if (hybride) {
    // Load-config met CHPE-metadata, zoals in ARM64EC/ARM64X-bestanden.
    const lc = SECTIE_RAW + 0x300;
    buf.writeUInt32LE(0x100, lc);
    buf.writeBigUInt64LE(0x180001000n, lc + 0xc8);
    buf.writeUInt32LE(rvaVan(lc), opt + 112 + 10 * 8);
    buf.writeUInt32LE(0x100, opt + 112 + 10 * 8 + 4);
  }
  return buf;
}

const tijdelijk = () => fs.mkdtempSync(path.join(os.tmpdir(), 'opds-vc-'));

test('importtabel: gewone en delay-load imports worden gelezen', () => {
  const pe = maakPe({ imports: ['KERNEL32.dll', 'MSVCP140.dll'], delay: ['VCRUNTIME140_1.dll'] });
  assert.deepEqual(leesImports(pe).sort(), ['kernel32.dll', 'msvcp140.dll', 'vcruntime140_1.dll']);
});

test('een bestand dat geen PE is, heeft geen imports', () => {
  assert.deepEqual(leesImports(Buffer.from('geen programma')), []);
  assert.deepEqual(leesImports(Buffer.alloc(0)), []);
});

test('welke DLL\'s tellen als VC-runtime', () => {
  for (const d of ['MSVCP140.dll', 'msvcp140_1.dll', 'VCRUNTIME140.dll', 'vcruntime140_1.dll', 'concrt140.dll', 'vcomp140.dll']) {
    assert.match(d, VC_RUNTIME_DLL, d);
  }
  for (const d of ['kernel32.dll', 'ucrtbase.dll', 'api-ms-win-crt-runtime-l1-1-0.dll', 'pdfium.dll', 'WebView2Loader.dll']) {
    assert.doesNotMatch(d, VC_RUNTIME_DLL, d);
  }
});

test('de map: een ontbrekende runtime-DLL wordt gemeld, een meegeleverde niet', () => {
  const map = tijdelijk();
  fs.writeFileSync(path.join(map, 'app.exe'), maakPe({ imports: ['KERNEL32.dll', 'MSVCP140.dll'] }));
  fs.writeFileSync(path.join(map, 'andere.dll'), maakPe({ imports: ['KERNEL32.dll'] }));
  assert.deepEqual(ontbrekendeRuntime(map), [{ bestand: 'app.exe', dll: 'msvcp140.dll' }]);

  // De DLL ligt ernaast (hoofdletters maken niet uit), en haar eigen
  // afhankelijkheid wordt ook gecontroleerd.
  fs.writeFileSync(path.join(map, 'MSVCP140.dll'), maakPe({ imports: ['VCRUNTIME140.dll'] }));
  assert.deepEqual(ontbrekendeRuntime(map), [{ bestand: 'MSVCP140.dll', dll: 'vcruntime140.dll' }]);
  fs.writeFileSync(path.join(map, 'vcruntime140.dll'), maakPe({ imports: ['KERNEL32.dll'] }));
  assert.deepEqual(ontbrekendeRuntime(map), []);
});

test('verzamelen: de nieuwste redist wordt gekozen en de DLL\'s worden resources', () => {
  const redist = tijdelijk();
  const crtVan = (versie) => {
    const crt = path.join(redist, versie, 'x64', 'Microsoft.VC145.CRT');
    fs.mkdirSync(crt, { recursive: true });
    for (const d of DLLS) fs.writeFileSync(path.join(crt, d), versie);
    return crt;
  };
  crtVan('14.9.1');
  const nieuwste = crtVan('14.10.2');
  assert.equal(crtMapIn(redist), nieuwste);
  assert.equal(crtMapIn(path.join(redist, 'bestaat-niet')), null);

  const srcTauri = tijdelijk();
  verzamel({ crtMap: nieuwste, srcTauri });
  for (const d of DLLS) assert.equal(fs.readFileSync(path.join(srcTauri, DOELMAP, d), 'utf8'), '14.10.2');
  const conf = JSON.parse(fs.readFileSync(path.join(srcTauri, CONFIG_NAAM), 'utf8'));
  assert.equal(conf.bundle.resources[`${DOELMAP}/msvcp140.dll`], 'msvcp140.dll');

  // Ontbreekt er een DLL, dan stopt het.
  fs.rmSync(path.join(nieuwste, 'msvcp140.dll'));
  assert.throws(() => verzamel({ crtMap: nieuwste, srcTauri: tijdelijk() }), /msvcp140\.dll/);
});

test('de draagbare zip krijgt dezelfde runtime-resources als de installer', () => {
  const srcTauri = tijdelijk();
  fs.writeFileSync(path.join(srcTauri, 'tauri.conf.json'), JSON.stringify({ bundle: { resources: { 'a.txt': 'a.txt' } } }));
  assert.deepEqual(leesBundelConfig(srcTauri).resources, { 'a.txt': 'a.txt' });
  fs.writeFileSync(path.join(srcTauri, CONFIG_NAAM), JSON.stringify({ bundle: { resources: { [`${DOELMAP}/msvcp140.dll`]: 'msvcp140.dll' } } }));
  assert.equal(leesBundelConfig(srcTauri).resources[`${DOELMAP}/msvcp140.dll`], 'msvcp140.dll');
  assert.equal(leesBundelConfig(srcTauri).resources['a.txt'], 'a.txt');
});

test('ARM64: de arm64-redist wordt gekozen en alleen de verplichte DLL\'s hoeven er te zijn', () => {
  const redist = tijdelijk();
  const crt = (arch) => {
    const m = path.join(redist, '14.40.1', arch, 'Microsoft.VC143.CRT');
    fs.mkdirSync(m, { recursive: true });
    return m;
  };
  const x64 = crt('x64');
  const arm = crt('arm64');
  for (const d of VERPLICHT) fs.writeFileSync(path.join(arm, d), 'arm');
  assert.equal(crtMapIn(redist, 'x64'), x64);
  assert.equal(crtMapIn(redist, 'arm64'), arm);
  assert.equal(crtMapIn(redist), x64, 'x64 is de standaard');

  // Zonder de optionele DLL's gaat het goed; ze komen er alleen bij als ze er zijn.
  const srcTauri = tijdelijk();
  verzamel({ crtMap: arm, srcTauri });
  const conf = JSON.parse(fs.readFileSync(path.join(srcTauri, CONFIG_NAAM), 'utf8'));
  assert.deepEqual(Object.values(conf.bundle.resources).sort(), [...VERPLICHT].sort());
  fs.writeFileSync(path.join(arm, 'vcruntime140_1.dll'), 'arm');
  const srcTauri2 = tijdelijk();
  verzamel({ crtMap: arm, srcTauri: srcTauri2 });
  const conf2 = JSON.parse(fs.readFileSync(path.join(srcTauri2, CONFIG_NAAM), 'utf8'));
  assert.ok(Object.values(conf2.bundle.resources).includes('vcruntime140_1.dll'));

  // --redist wijst naar de MSVC-map erboven of naar de CRT-map zelf.
  assert.equal(zoekCrtMap(['--arch', 'arm64', '--redist', redist], {}), arm);
  assert.equal(zoekCrtMap(['--arch', 'arm64', '--redist', arm], {}), arm);
  assert.equal(leesArch([]), 'x64');
  assert.equal(leesArch(['--arch', 'arm64']), 'arm64');
  assert.throws(() => leesArch(['--arch', 'mips']), /--arch/);
});

test('machinetype: een DLL voor een andere processor wordt gemeld', () => {
  assert.equal(leesMachine(maakPe({ machine: 0xaa64 })), 0xaa64);
  assert.equal(leesMachine(Buffer.from('geen programma')), null);
  const map = tijdelijk();
  fs.writeFileSync(path.join(map, 'app.exe'), maakPe({ machine: 0xaa64 }));
  fs.writeFileSync(path.join(map, 'msvcp140.dll'), maakPe({ machine: 0x8664 }));
  fs.writeFileSync(path.join(map, 'notities.txt'), 'x');
  assert.deepEqual(verkeerdeArchitectuur(map, 'arm64'), [{ bestand: 'msvcp140.dll', machine: 0x8664 }]);
  assert.deepEqual(verkeerdeArchitectuur(map, 'x64'), [{ bestand: 'app.exe', machine: 0xaa64 }]);
  assert.throws(() => verkeerdeArchitectuur(map, 'mips'), /--machine/);
});

test('ARM64EC/ARM64X: x64-machinetype met CHPE-metadata telt als ARM64, een gewone x64-DLL niet', () => {
  assert.equal(isArm64Hybride(maakPe({ machine: 0x8664, hybride: true })), true);
  assert.equal(isArm64Hybride(maakPe({ machine: 0x8664 })), false);
  assert.equal(isArm64Hybride(Buffer.from('geen programma')), false);
  const map = tijdelijk();
  fs.writeFileSync(path.join(map, 'app.exe'), maakPe({ machine: 0xaa64 }));
  fs.writeFileSync(path.join(map, 'vcruntime140_1.dll'), maakPe({ machine: 0x8664, hybride: true }));
  fs.writeFileSync(path.join(map, 'msvcp140.dll'), maakPe({ machine: 0x8664 }));
  // uninstall.exe van NSIS is x86 en telt niet mee.
  fs.writeFileSync(path.join(map, 'uninstall.exe'), maakPe({ machine: 0x14c }));
  assert.deepEqual(verkeerdeArchitectuur(map, 'arm64'), [{ bestand: 'msvcp140.dll', machine: 0x8664 }]);
});
