// The virtual printer in the installer: what hooks.nsh promises. What the
// printer actions do for every starting state is tested in the crate
// open-pdf-printer, against a simulated print server (cargo test -p
// open-pdf-printer).

import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const tauri = path.join(here, '..', 'src-tauri');
const nsis = path.join(tauri, 'nsis');
const read = (name) => readFileSync(path.join(nsis, name), 'utf8');

test('installer installs the printer as "Open PDF Printer" through the installed program', () => {
  const hooks = read('hooks.nsh');
  // No printer is added or removed from inside the NSIS script.
  assert.doesNotMatch(hooks, /Add-Printer/);
  assert.doesNotMatch(hooks, /Remove-Printer/);
  assert.match(hooks, /OPDS_RUN_PRINTER_ACTION "install"/);
  assert.match(hooks, /OPDS_RUN_PRINTER_ACTION "upgrade"/);
  assert.match(hooks, /OPDS_RUN_PRINTER_ACTION "remove"/);
  // The options page (texts in strings.nsh) tells the user the real name and
  // the paper sizes, in every language the installer has.
  const strings = read('strings.nsh');
  const hints = strings.split('\n').filter((line) => line.includes('LangString opdsPrinterHint '));
  assert.ok(hints.length >= 2, 'the printer hint exists in English and Dutch');
  for (const hint of hints) {
    assert.match(hint, /'Open PDF Printer'/);
    for (const size of ['A1', 'A0', 'A3L', 'A2L', 'A1L']) {
      assert.match(hint, new RegExp(`\\b${size}\\b`), `${size} is not mentioned on the page`);
    }
  }
  assert.doesNotMatch(strings, /'Open PDF Studio'/);
});

test('installer carries and runs no script: the printer action is the signed main binary', () => {
  const hooks = read('hooks.nsh');
  const installer = read('installer.nsi');
  for (const source of [hooks, installer]) {
    assert.doesNotMatch(source, /powershell/i);
    assert.doesNotMatch(source, /ExecutionPolicy/i);
    assert.doesNotMatch(source, /\.ps1\b/i);
  }
  assert.ok(!existsSync(path.join(nsis, 'install-printer.ps1')));
  assert.ok(!existsSync(path.join(nsis, 'uninstall-printer.ps1')));
  // By full path in the install folder, never through the search path (this
  // installer runs elevated from a downloads folder).
  assert.match(hooks, /nsExec::ExecToLog '"\$INSTDIR\\\$\{MAINBINARYNAME\}\.exe" --printer \$\{_ACTION\}'/);
  // The app answers that command line before anything else starts.
  const main = readFileSync(path.join(tauri, 'src', 'main.rs'), 'utf8');
  const start = main.indexOf('fn main()');
  const action = main.indexOf('app_lib::printer_opdracht(', start);
  assert.ok(action > start, 'main handles the printer action');
  for (const later of ['app_lib::draagbaar::activeer()', 'app_lib::run(']) {
    assert.ok(action < main.indexOf(later, start), `the printer action comes before ${later}`);
  }
  assert.match(main.slice(action, action + 200), /std::process::exit\(code\)/);
});

test('the app installs and removes the printer through the same program, not through a script', () => {
  const lib = readFileSync(path.join(tauri, 'src', 'lib.rs'), 'utf8');
  assert.doesNotMatch(lib, /run_elevated_ps_script/);
  assert.match(lib, /run_elevated_printer_action\(\s*"install",/);
  assert.match(lib, /run_elevated_printer_action\("remove", &\[\]\)/);
  const formulieren = readFileSync(path.join(tauri, 'src', 'print_formulieren.rs'), 'utf8');
  assert.doesNotMatch(formulieren, /Add-Type|ExecutionPolicy|DllImport/);
});

test('an upgrade that uninstalls the previous version first keeps the printer', () => {
  const hooks = read('hooks.nsh');
  const installer = read('installer.nsi');
  assert.match(installer, /\$\{IfThen\} \$R0 <> 0 \$\{\|\} StrCpy \$R1 "\$R1 \/KEEPPRINTER" \$\{\|\}/);
  // The flag has to come before the uninstall directory, which must stay last.
  assert.ok(installer.indexOf('/KEEPPRINTER') < installer.indexOf('StrCpy $R1 "$R1 _?=$4"'));
  assert.match(hooks, /\$\{GetOptions\} \$CMDLINE "\/KEEPPRINTER" \$R0/);
  const keep = hooks.indexOf('"/KEEPPRINTER"');
  const remove = hooks.indexOf('OPDS_RUN_PRINTER_ACTION "remove"');
  assert.ok(keep > 0 && keep < remove, 'the flag is checked before anything is removed');
});

test('the printer is removed while the program that does it is still there', () => {
  const installer = read('installer.nsi');
  const hook = installer.indexOf('!insertmacro NSIS_HOOK_PREUNINSTALL');
  const deleted = installer.indexOf('Delete "$INSTDIR\\${MAINBINARYNAME}.exe"');
  assert.ok(hook > 0 && deleted > 0 && hook < deleted, 'the uninstall hook runs before the main binary is deleted');
});

// #1516: the thumbnail surrogate holds both DLLs after the main app closes.
// Real LoadLibrary / rename / replacement is exercised by dll-update-ci.ps1.
test('updates prepare PDFium as well as the shell DLL before copying resources', () => {
  const hooks = read('hooks.nsh');
  const pre = hooks.match(/!macro NSIS_HOOK_PREINSTALL([\s\S]*?)!macroend/)[1];
  assert.match(pre, /!insertmacro OPDS_DLL_MOVE_ASIDE "pdfium\.dll"/);
  assert.match(pre, /!insertmacro OPDS_THUMB_MOVE_ASIDE/);
  const installer = read('installer.nsi');
  const section = installer.slice(installer.indexOf('Section Install'));
  const prepare = section.indexOf('!insertmacro NSIS_HOOK_PREINSTALL');
  const checkRunning = section.indexOf('!insertmacro CheckIfAppIsRunning');
  assert.ok(checkRunning >= 0 && checkRunning < prepare, 'cancelling app shutdown leaves installed DLLs untouched');
  assert.ok(prepare < section.indexOf('File "${MAINBINARYSRCPATH}"'));
  assert.ok(prepare < section.indexOf('{{#each resources}}'));
});

test('DLL replacement stays local and leaves the thumbnail uninstall contract intact', () => {
  const hooks = read('hooks.nsh');
  const move = hooks.match(/!macro OPDS_DLL_MOVE_ASIDE _DLL([\s\S]*?)!macroend/)[1];
  assert.match(move, /Rename "\$INSTDIR\\\$\{_DLL\}" "\$INSTDIR\\\$\{_DLL\}\.old\$R9"/);
  assert.doesNotMatch(move, /REBOOTOK|KillProcess|taskkill|ExecWait|WriteReg/);
  assert.match(hooks, /!macro OPDS_THUMB_MOVE_ASIDE\s+!insertmacro OPDS_DLL_MOVE_ASIDE "\$\{OPDS_THUMB_DLL\}"\s+!macroend/);
});
