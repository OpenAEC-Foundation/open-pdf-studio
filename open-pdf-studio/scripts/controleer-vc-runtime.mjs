// Controleert dat een Windows-bundel zelfvoorzienend is voor de Visual C++-
// runtime (#1480): elke .exe en .dll in de map die een VC-runtime-DLL
// (MSVCP140.dll, VCRUNTIME140.dll, ...) importeert, moet die DLL naast zich
// hebben liggen. Windows 11 IoT Enterprise LTSC en schone installaties hebben
// de redistributable niet; de app start dan niet ("MSVCP140.dll was not
// found"). De releaserunners hebben hem wel, dus een gewone startproef ziet dit
// niet.
//
//   node scripts/controleer-vc-runtime.mjs <map> [<map> ...]
//
// Leest de importtabel (gewoon en delay-load) van elke PE in de map zelf, zonder
// dumpbin. De UCRT (api-ms-win-crt-*, ucrtbase.dll) hoort bij Windows 10 en
// nieuwer en telt niet mee.
//
// Verzamelen van de DLL's: scripts/verzamel-vc-runtime.mjs. Aangeroepen vanuit
// .github/workflows/release.yml. Tests: scripts/controleer-vc-runtime.test.mjs.

import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

/** De DLL's van de Visual C++-runtime die niet bij Windows horen. */
export const VC_RUNTIME_DLL = /^(msvcp\d+(_\d+)?|vcruntime\d+(_\d+)?|concrt\d+|vcomp\d+|msvcr\d+|vccorlib\d+|mfc\d+\w*|atl\d+)\.dll$/i;

/** DLL-namen die een PE importeert (gewoon en delay-load), kleine letters. */
export function leesImports(buf) {
  if (buf.length < 0x40 || buf.readUInt16LE(0) !== 0x5a4d) return [];
  const pe = buf.readUInt32LE(0x3c);
  if (pe + 24 > buf.length || buf.readUInt32LE(pe) !== 0x00004550) return [];
  const aantalSecties = buf.readUInt16LE(pe + 6);
  const optGrootte = buf.readUInt16LE(pe + 20);
  const opt = pe + 24;
  const magic = buf.readUInt16LE(opt);
  const mapStart = opt + (magic === 0x20b ? 112 : magic === 0x10b ? 96 : -1);
  if (mapStart < opt) return [];
  const aantalMappen = buf.readUInt32LE(mapStart - 4);

  const secties = [];
  for (let i = 0; i < aantalSecties; i++) {
    const s = opt + optGrootte + i * 40;
    if (s + 40 > buf.length) break;
    secties.push({
      va: buf.readUInt32LE(s + 12),
      grootte: Math.max(buf.readUInt32LE(s + 8), buf.readUInt32LE(s + 16)),
      raw: buf.readUInt32LE(s + 20),
    });
  }
  const naarOffset = (rva) => {
    const s = secties.find((x) => rva >= x.va && rva < x.va + x.grootte);
    return s ? s.raw + (rva - s.va) : -1;
  };
  const leesNaam = (rva) => {
    const o = naarOffset(rva);
    if (o < 0) return null;
    let e = o;
    while (e < buf.length && buf[e] !== 0) e++;
    return buf.toString('latin1', o, e).toLowerCase();
  };
  const map = (index) => (index < aantalMappen ? { rva: buf.readUInt32LE(mapStart + index * 8) } : { rva: 0 });

  const namen = new Set();
  // Importtabel: descriptors van 20 bytes, naam-RVA op +12, afgesloten met nullen.
  const imp = naarOffset(map(1).rva);
  if (map(1).rva && imp >= 0) {
    for (let o = imp; o + 20 <= buf.length; o += 20) {
      const naam = buf.readUInt32LE(o + 12);
      if (!naam) break;
      const n = leesNaam(naam);
      if (n) namen.add(n);
    }
  }
  // Delay-load: descriptors van 32 bytes, naam-RVA op +4.
  const del = naarOffset(map(13).rva);
  if (map(13).rva && del >= 0) {
    for (let o = del; o + 32 <= buf.length; o += 32) {
      const naam = buf.readUInt32LE(o + 4);
      if (!naam) break;
      const n = leesNaam(naam);
      if (n) namen.add(n);
    }
  }
  return [...namen];
}

/**
 * Bestanden in de map (niet dieper) die een VC-runtime-DLL importeren die er
 * niet naast ligt. Geeft [{ bestand, dll }].
 */
export function ontbrekendeRuntime(map) {
  const aanwezig = new Set(fs.readdirSync(map).map((n) => n.toLowerCase()));
  const fouten = [];
  for (const naam of fs.readdirSync(map)) {
    if (!/\.(exe|dll)$/i.test(naam)) continue;
    const pad = path.join(map, naam);
    if (!fs.statSync(pad).isFile()) continue;
    for (const dll of leesImports(fs.readFileSync(pad))) {
      if (VC_RUNTIME_DLL.test(dll) && !aanwezig.has(dll)) fouten.push({ bestand: naam, dll });
    }
  }
  return fouten;
}

function hoofd(argv) {
  const mappen = argv.filter((a) => !a.startsWith('--'));
  if (!mappen.length) {
    console.error('Usage: node scripts/controleer-vc-runtime.mjs <folder> [<folder> ...]');
    return 2;
  }
  let fout = false;
  for (const map of mappen) {
    const lijst = ontbrekendeRuntime(map);
    if (lijst.length) {
      fout = true;
      for (const { bestand, dll } of lijst) {
        console.error(`${map}: ${bestand} needs ${dll}, which is not next to it`);
      }
    } else {
      console.log(`${map}: every Visual C++ runtime DLL that is imported ships with the app`);
    }
  }
  return fout ? 1 : 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  process.exit(hoofd(process.argv.slice(2)));
}
