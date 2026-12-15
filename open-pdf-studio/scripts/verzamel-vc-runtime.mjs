// Verzamelt de Visual C++-runtime-DLL's voor de Windows-bundel (#1480) en
// schrijft de Tauri-configuratie die ze als resource naast de exe zet.
//
//   node scripts/verzamel-vc-runtime.mjs [--arch x64|arm64] [--redist <map>]
//
// Waarom: de OCR-bibliotheek (tesseract-rs) compileert Tesseract en Leptonica
// met /MD, dus open-pdf-studio.exe importeert MSVCP140.dll. Windows 11 IoT
// Enterprise LTSC en schone installaties hebben die niet. De DLL's worden uit
// de Visual Studio-redist van de bouwmachine gehaald (dezelfde toolset als de
// bouw, dus nooit ouder dan de code die ze nodig heeft) en liggen naast de exe:
// "app-local deployment", door Microsoft toegestaan voor deze bestanden.
//
// Uitvoer (beide buiten git, zie .gitignore):
//   src-tauri/binaries/vcruntime/*.dll
//   src-tauri/tauri.vcruntime.conf.json   { bundle: { resources: { ... } } }
// De releaseworkflow geeft het configbestand als extra --config aan de
// Tauri-bouw en scripts/draagbare-zip.mjs leest het mee.
//
// De redist-map komt uit --redist, de omgevingsvariabele VC_REDIST_DIR, of
// vswhere (Visual Studio met de C++-werklast): de nieuwste
// VC\Redist\MSVC\<versie>\<arch>\Microsoft.VC*.CRT. --arch is x64 (standaard)
// of arm64 (de ARM64-bouw, windows-arm64.yml).

import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';

const APP = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const SRC_TAURI = path.join(APP, 'src-tauri');
export const DOELMAP = 'binaries/vcruntime';
export const CONFIG_NAAM = 'tauri.vcruntime.conf.json';

/** Altijd nodig: msvcp140 en wat die zelf importeert. */
export const VERPLICHT = ['msvcp140.dll', 'vcruntime140.dll'];
/** Mee als de redist ze heeft: nieuwere STL-onderdelen en de x64-uitzonderingsafhandeling. */
export const OPTIONEEL = ['msvcp140_1.dll', 'vcruntime140_1.dll'];
export const DLLS = [...VERPLICHT.slice(0, 1), OPTIONEEL[0], VERPLICHT[1], OPTIONEEL[1]];
export const ARCHITECTUREN = ['x64', 'arm64'];

function versieSleutel(naam) {
  return naam.split('.').map((d) => Number(d) || 0);
}
function vergelijk(a, b) {
  const x = versieSleutel(a);
  const y = versieSleutel(b);
  for (let i = 0; i < Math.max(x.length, y.length); i++) {
    if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) - (y[i] || 0);
  }
  return 0;
}

/** De map met de CRT-DLL's van `arch` onder een VC\Redist\MSVC-map, of null. */
export function crtMapIn(redistMsvc, arch = 'x64') {
  if (!fs.existsSync(redistMsvc)) return null;
  const versies = fs.readdirSync(redistMsvc, { withFileTypes: true })
    .filter((e) => e.isDirectory() && /^\d+\./.test(e.name))
    .map((e) => e.name)
    .sort(vergelijk)
    .reverse();
  for (const v of versies) {
    const archMap = path.join(redistMsvc, v, arch);
    if (!fs.existsSync(archMap)) continue;
    const crt = fs.readdirSync(archMap, { withFileTypes: true })
      .find((e) => e.isDirectory() && /^Microsoft\.VC\d+\.CRT$/i.test(e.name));
    if (crt) return path.join(archMap, crt.name);
  }
  return null;
}

function viaVswhere(arch) {
  const pf86 = process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)';
  const vswhere = path.join(pf86, 'Microsoft Visual Studio', 'Installer', 'vswhere.exe');
  if (!fs.existsSync(vswhere)) return null;
  // Eerst een installatie met de C++-werklast, dan elke installatie (op een
  // ARM64-runner heet die component anders).
  for (const eisen of [['-requires', 'Microsoft.VisualStudio.Component.VC.Tools.x86.x64'], []]) {
    const r = spawnSync(vswhere, ['-latest', '-products', '*', ...eisen, '-property', 'installationPath'], { encoding: 'utf8' });
    const install = String(r.stdout || '').trim().split(/\r?\n/)[0];
    const crt = install ? crtMapIn(path.join(install, 'VC', 'Redist', 'MSVC'), arch) : null;
    if (crt) return crt;
  }
  return null;
}

/** De architectuur uit --arch (standaard x64). */
export function leesArch(argv = []) {
  const i = argv.indexOf('--arch');
  const arch = i >= 0 ? argv[i + 1] : 'x64';
  if (!ARCHITECTUREN.includes(arch)) throw new Error(`--arch must be one of: ${ARCHITECTUREN.join(', ')}`);
  return arch;
}

export function zoekCrtMap(argv = [], env = process.env) {
  const arch = leesArch(argv);
  const i = argv.indexOf('--redist');
  const gegeven = i >= 0 ? argv[i + 1] : env.VC_REDIST_DIR;
  if (gegeven) {
    // Een CRT-map zelf, of de MSVC-map erboven.
    return VERPLICHT.every((d) => fs.existsSync(path.join(gegeven, d))) ? gegeven : crtMapIn(gegeven, arch);
  }
  return viaVswhere(arch);
}

/** Kopieert de DLL's en schrijft de configuratie; geeft de bronmap. */
export function verzamel({ crtMap, srcTauri = SRC_TAURI }) {
  const ontbreekt = VERPLICHT.filter((d) => !fs.existsSync(path.join(crtMap, d)));
  if (ontbreekt.length) throw new Error(`Missing in ${crtMap}: ${ontbreekt.join(', ')}`);
  const doel = path.join(srcTauri, DOELMAP);
  fs.mkdirSync(doel, { recursive: true });
  const resources = {};
  const mee = [...VERPLICHT, ...OPTIONEEL.filter((d) => fs.existsSync(path.join(crtMap, d)))];
  for (const d of mee) {
    fs.copyFileSync(path.join(crtMap, d), path.join(doel, d));
    resources[`${DOELMAP}/${d}`] = d;
  }
  fs.writeFileSync(path.join(srcTauri, CONFIG_NAAM), `${JSON.stringify({ bundle: { resources } }, null, 2)}\n`);
  return crtMap;
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  const crt = zoekCrtMap(process.argv.slice(2));
  if (!crt) {
    console.error('Visual C++ redistributable folder not found (VC\\Redist\\MSVC\\<version>\\<arch>\\Microsoft.VC*.CRT). Pass --arch and --redist, or set VC_REDIST_DIR.');
    process.exit(1);
  }
  verzamel({ crtMap: crt });
  console.log(`VC++ runtime DLLs copied from ${crt}`);
}
