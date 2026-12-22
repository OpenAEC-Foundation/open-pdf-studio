// The app has no IFCX format of its own (#1620): whatever it writes as IFCX is
// named .ifcx. This fails when a save dialog or a writer brings in a
// tool-specific extension again (.ifcreport, .IfcPdf, .report.ifcx.json, …).

import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync, readdirSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const APP = fileURLToPath(new URL('../../', import.meta.url));

// IFC itself and its standard forms, and IFCX. Anything else that starts with
// "ifc" is a format of our own.
const TOEGESTAAN = new Set(['ifc', 'ifcx', 'ifczip', 'ifcxml']);
// Text keys and field names that only look like an extension, exactly so spelt.
const GEEN_EXTENSIE = new Set(['ifcExport', 'ifcCategory', 'ifcPredefinedType']);
// Files that are only read, never written, may be listed here.
const UITZONDERINGEN = new Set();

/** The extensions a piece of source offers or writes that are not allowed. */
export function eigenExtensies(bron) {
  const uit = [];
  // In the text of a string: ".ifcreport", ".pdf.ifcpdf", ".ifcx.json". Code
  // outside strings (ann.ifcCategory) is no file name.
  for (const s of bron.matchAll(/'([^'\\\n]*)'|"([^"\\\n]*)"|`([^`\\]*)`/g)) {
    const inhoud = (s[1] ?? s[2] ?? s[3]).replace(/\$\{[^}]*\}/g, 'x');
    for (const m of inhoud.matchAll(/(?:\.[A-Za-z0-9_-]+)*?\.ifc[A-Za-z0-9_-]*(?:\.[A-Za-z0-9]+)*/gi)) {
      if (GEEN_EXTENSIE.has(m[0].split('.').pop())) continue;
      const delen = m[0].toLowerCase().split('.').filter(Boolean);
      const i = delen.findIndex((d) => d.startsWith('ifc'));
      if (!TOEGESTAAN.has(delen[i]) || i < delen.length - 1) uit.push(m[0]);
    }
  }
  // In a save dialog: extensions: ['ifcreport'].
  for (const m of bron.matchAll(/extensions\s*:\s*\[([^\]]*)\]/g)) {
    for (const e of m[1].matchAll(/['"`]\.?([^'"`]+)['"`]/g)) {
      const naam = e[1].toLowerCase();
      if (naam.includes('ifc') && !TOEGESTAAN.has(naam)) uit.push(e[1]);
    }
  }
  return uit;
}

function bestanden(map, uit = []) {
  for (const e of readdirSync(map, { withFileTypes: true })) {
    const pad = join(map, e.name);
    if (e.isDirectory()) bestanden(pad, uit);
    else if (/\.(js|jsx|ts|json|rs)$/.test(e.name) && !/\.test\./.test(e.name)) uit.push(pad);
  }
  return uit;
}

test('the guard sees tool-specific extensions, capitals and double ones included', () => {
  for (const fout of [
    "defaultPath: name + '.ifcreport'", "`${naam}.IfcReport`", "extensions: ['ifcreport']",
    "extensions: ['IFCPDF']", "'plan.ifcx.json'", "'.pdf.ifcpdf'",
  ]) {
    assert.notDeepEqual(eigenExtensies(fout), [], fout);
  }
  for (const goed of [
    "`${naam}.ifcx`", "'-report.ifcx'", "extensions: ['ifcx']", "'model.ifc'", "'model.IFC'",
    "import('../pdf/ifc-export.js')", "t('ifcExport.saveTitle')", "from './ifcx-export.js'",
    "'ifcx-export': IfcxExportDialog", 'bsi::ifc::class', "t('home.ifcExport')", 'ann.ifcCategory',
  ]) assert.deepEqual(eigenExtensies(goed), [], goed);
});

test('no save dialog or writer of the app uses an IFCX extension of its own', () => {
  const fout = [];
  const alle = [...bestanden(join(APP, 'js')), ...bestanden(join(APP, 'src-tauri', 'src')), join(APP, 'src-tauri', 'tauri.conf.json')];
  for (const pad of alle) {
    const naam = relative(APP, pad).replace(/\\/g, '/');
    if (UITZONDERINGEN.has(naam)) continue;
    for (const e of eigenExtensies(readFileSync(pad, 'utf8'))) fout.push(`${naam}: ${e}`);
  }
  assert.ok(alle.length > 500, 'the sources are read');
  assert.deepEqual(fout, []);
});
