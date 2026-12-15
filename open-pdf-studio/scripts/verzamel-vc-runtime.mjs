// Verzamelt de Visual C++-runtime-DLL's voor de Windows-bundel (#1480) en
// schrijft de Tauri-configuratie die ze als resource naast de exe zet.
//
//   node scripts/verzamel-vc-runtime.mjs [--redist <map>]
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
// VC\Redist\MSVC\<versie>\x64\Microsoft.VC*.CRT.

import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';

const APP = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const SRC_TAURI = path.join(APP, 'src-tauri');
export const DOELMAP = 'binaries/vcruntime';
export const CONFIG_NAAM = 'tauri.vcruntime.conf.json';

/** msvcp140 heeft de andere twee nodig; msvcp140_1 dekt nieuwere STL-onderdelen. */
export const DLLS = ['msvcp140.dll', 'msvcp140_1.dll', 'vcruntime140.dll', 'vcruntime140_1.dll'];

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

/** De map met de x64-CRT-DLL's onder een VC\Redist\MSVC-map, of null. */
export function crtMapIn(redistMsvc) {
  if (!fs.existsSync(redistMsvc)) return null;
  const versies = fs.readdirSync(redistMsvc, { withFileTypes: true })
    .filter((e) => e.isDirectory() && /^\d+\./.test(e.name))
    .map((e) => e.name)
    .sort(vergelijk)
    .reverse();
  for (const v of versies) {
    const x64 = path.join(redistMsvc, v, 'x64');
    if (!fs.existsSync(x64)) continue;
    const crt = fs.readdirSync(x64, { withFileTypes: true })
      .find((e) => e.isDirectory() && /^Microsoft\.VC\d+\.CRT$/i.test(e.name));
    if (crt) return path.join(x64, crt.name);
  }
  return null;
}

function viaVswhere() {
  const pf86 = process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)';
  const vswhere = path.join(pf86, 'Microsoft Visual Studio', 'Installer', 'vswhere.exe');
  if (!fs.existsSync(vswhere)) return null;
  const r = spawnSync(vswhere, ['-latest', '-products', '*', '-requires', 'Microsoft.VisualStudio.Component.VC.Tools.x86.x64', '-property', 'installationPath'], { encoding: 'utf8' });
  const install = String(r.stdout || '').trim().split(/\r?\n/)[0];
  return install ? crtMapIn(path.join(install, 'VC', 'Redist', 'MSVC')) : null;
}

export function zoekCrtMap(argv = [], env = process.env) {
  const i = argv.indexOf('--redist');
  const gegeven = i >= 0 ? argv[i + 1] : env.VC_REDIST_DIR;
  if (gegeven) {
    // Een CRT-map zelf, of de MSVC-map erboven.
    return DLLS.every((d) => fs.existsSync(path.join(gegeven, d))) ? gegeven : crtMapIn(gegeven);
  }
  return viaVswhere();
}

/** Kopieert de DLL's en schrijft de configuratie; geeft de bronmap. */
export function verzamel({ crtMap, srcTauri = SRC_TAURI }) {
  const ontbreekt = DLLS.filter((d) => !fs.existsSync(path.join(crtMap, d)));
  if (ontbreekt.length) throw new Error(`Missing in ${crtMap}: ${ontbreekt.join(', ')}`);
  const doel = path.join(srcTauri, DOELMAP);
  fs.mkdirSync(doel, { recursive: true });
  const resources = {};
  for (const d of DLLS) {
    fs.copyFileSync(path.join(crtMap, d), path.join(doel, d));
    resources[`${DOELMAP}/${d}`] = d;
  }
  fs.writeFileSync(path.join(srcTauri, CONFIG_NAAM), `${JSON.stringify({ bundle: { resources } }, null, 2)}\n`);
  return crtMap;
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  const crt = zoekCrtMap(process.argv.slice(2));
  if (!crt) {
    console.error('Visual C++ redistributable folder not found (VC\\Redist\\MSVC\\<version>\\x64\\Microsoft.VC*.CRT). Pass --redist or set VC_REDIST_DIR.');
    process.exit(1);
  }
  verzamel({ crtMap: crt });
  console.log(`VC++ runtime DLLs copied from ${crt}`);
}
