// The file name check of the installer (src-tauri/nsis/filename.nsh, #1418).
// The functions are compiled with makensis into a small program that installs
// nothing, and run. Skipped where makensis is not available (not Windows, or
// no Tauri tools on this machine); the source checks always run.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const NSIS = fileURLToPath(new URL('../src-tauri/nsis/', import.meta.url));
const read = (name) => fs.readFileSync(path.join(NSIS, name), 'utf8').replace(/\r\n/g, '\n');

const OURS = [
  'Open.PDF.Studio_2026.52.4_x64-setup.exe',
  'Open.PDF.Studio_2026.52.4_x64_user-setup.exe',
  'Open PDF Studio_2026.52.4_x64-setup.exe',
  'Open.PDF.Studio_2026.52.4_x64-setup (1).exe',
  'open-pdf-studio.exe',
  'OPEN_PDF_STUDIO.EXE',
  'Open PDF Studio-2026.52.4-installer.exe',
  'OpenAEC.OpenPDFStudio_2026.52.4_Machine_X64_nullsoft_en-US.exe',
];
const NOT_OURS = [
  'PDFPageViewer.exe', 'PDFNovaViewer.exe', 'PDFStudioSetup.exe', 'pdf-sprint-1.0.0.exe',
  'setup.exe', 'open.exe', 'Open PDF.exe', 'Open PDF Stud.exe', 'Open my PDF Studio.exe', 'a.exe',
];

test('the check runs after the switches are read and before anything else', () => {
  const nsi = read('installer.nsi');
  const init = nsi.slice(nsi.indexOf('Function .onInit'));
  const at = init.indexOf('Call OpdsCheckFileName');
  assert.ok(at > init.indexOf('"/UPDATE"') && at < init.indexOf('SetContext'));
  assert.match(nsi, /VIAddVersionKey "CompanyName"/);
  assert.match(nsi, /VIAddVersionKey "OriginalFilename"/);
});

test('No is the default button and every language has the texts', () => {
  assert.match(read('filename.nsh'), /MB_YESNO\|MB_ICONEXCLAMATION\|MB_DEFBUTTON2 .* \/SD IDYES/);
  const strings = read('strings.nsh');
  const { languages } = JSON.parse(fs.readFileSync(path.join(NSIS, '../tauri.conf.json'), 'utf8')).bundle.windows.nsis;
  for (const taal of languages) {
    for (const naam of ['opdsRenamed', 'opdsMaker', 'opdsWelcomeCancel']) {
      assert.ok(strings.includes(`LangString ${naam} \${LANG_${taal.toUpperCase()}} `), `${naam} ${taal}`);
    }
  }
});

const makensis = [
  process.env.LOCALAPPDATA && path.join(process.env.LOCALAPPDATA, 'tauri/NSIS/makensis.exe'),
  process.env['ProgramFiles(x86)'] && path.join(process.env['ProgramFiles(x86)'], 'NSIS/makensis.exe'),
].find((p) => p && fs.existsSync(p));

test('compiled: names are recognised and unattended runs go on', { skip: !makensis && 'makensis not found' }, () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'opds-naam-'));
  try {
    const names = [...OURS, ...NOT_OURS];
    fs.writeFileSync(path.join(dir, 't.nsi'), `Unicode true
RequestExecutionLevel user
OutFile "PDFPageViewer.exe"
Name "test"
SilentInstall normal
Var PassiveMode
Var UpdateMode
!include "FileFunc.nsh"
!include "${path.join(NSIS, 'filename.nsh')}"
LangString opdsRenamed 1033 "test"
Function .onInit
  \${GetOptions} $CMDLINE "/P" $0
  \${IfNot} \${Errors}
    StrCpy $PassiveMode 1
  \${EndIf}
  \${GetOptions} $CMDLINE "/UPDATE" $0
  \${IfNot} \${Errors}
    StrCpy $UpdateMode 1
  \${EndIf}
  Call OpdsCheckFileName
  FileOpen $9 "$EXEDIR\\out.txt" w
${names.map((n) => `  Push "${n}"\n  Call OpdsNameIsOurs\n  Pop $0\n  FileWrite $9 "$0"`).join('\n')}
  FileClose $9
  SetErrorLevel 0
  Quit
FunctionEnd
Section
SectionEnd
`);
    const c = spawnSync(makensis, ['/V2', '/WX', 't.nsi'], { cwd: dir, encoding: 'utf8' });
    assert.equal(c.status, 0, c.stdout + c.stderr);
    const out = path.join(dir, 'out.txt');
    for (const sw of ['/S', '/P', '/UPDATE']) {
      fs.rmSync(out, { force: true });
      const r = spawnSync(path.join(dir, 'PDFPageViewer.exe'), [sw], { timeout: 20000 });
      assert.equal(r.status, 0, `${sw} must not ask`);
      assert.equal(fs.readFileSync(out, 'latin1'), '1'.repeat(OURS.length) + '0'.repeat(NOT_OURS.length), sw);
    }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
