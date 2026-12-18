# Runs the real installer and the real printer actions (printer-installer.yml).
# It adds and removes printers, so it refuses to run outside GitHub Actions.
param([string]$PrinterExe = '')  # the bare printer program: compare with the old script only
if ($env:GITHUB_ACTIONS -ne 'true') { throw 'Only for a disposable GitHub Actions runner: this adds and removes printers.' }
$ErrorActionPreference = 'Stop'
$name = 'Open PDF Printer'; $driver = 'Microsoft Print To PDF'
$dir = "$env:ProgramFiles\Open PDF Studio"; $exe = "$dir\open-pdf-studio.exe"
$script:failed = 0
function Check([string]$what, [bool]$ok, $detail = '') {
  if ($ok) { "PASS  $what" } else { $script:failed++; "FAIL  $what  [$detail]" }
}
function Run([string]$file, [string[]]$arguments) {
  $p = Start-Process -FilePath $file -ArgumentList $arguments -PassThru
  if (-not $p.WaitForExit(300000)) { $p.Kill(); throw "timed out: $file $arguments" }
  $p.ExitCode
}
function Printer { Get-Printer -Name $name -ErrorAction SilentlyContinue }

# Check the actual registry written by NSIS, not just its template (#1525).
# The workflow builds the per-machine x64 installer and uses 64-bit PowerShell.
$shellVerbs = @(@{ Ext = '.pdf'; Verb = 'CombineHere'; Flag = '--combine-here' })
$shellVerbs += '.pdf', '.jpg', '.jpeg', '.jpe', '.jfif', '.png', '.bmp', '.gif', '.webp' | ForEach-Object {
  @{ Ext = $_; Verb = 'Combine'; Flag = $(if ($_ -eq '.pdf') { '--combine' } else { '--convert-combine' }) }
}
$shellVerbs += '.jpg', '.jpeg', '.jpe', '.jfif', '.png', '.bmp', '.gif', '.webp', '.dwg', '.dxf' | ForEach-Object {
  @{ Ext = $_; Verb = 'ConvertToPdf'; Flag = '--convert-to-pdf' }
}
function Check-ShellRegistration([string]$label) {
  # Get-Item returns live RegistryKey handles. Close every one before the next
  # uninstall/install: a deleted key cannot be recreated while a reader holds it.
  foreach ($registration in @('OpenPDFStudio.pdf', 'Applications\open-pdf-studio.exe')) {
    $shell = Get-Item "HKLM:\Software\Classes\$registration\shell" -ErrorAction SilentlyContinue
    try {
      Check "$label`: $registration defaults to open" ($null -ne $shell -and $shell.GetValue('') -eq 'open')
    } finally {
      if ($null -ne $shell) { $shell.Dispose() }
    }
    $command = Get-Item "HKLM:\Software\Classes\$registration\shell\open\command" -ErrorAction SilentlyContinue
    try {
      Check "$label`: $registration opens only the filename" ($null -ne $command -and $command.GetValue('') -eq "`"$exe`" `"%1`"")
    } finally {
      if ($null -ne $command) { $command.Dispose() }
    }
  }
  foreach ($v in $shellVerbs) {
    $path = "HKLM:\Software\Classes\SystemFileAssociations\$($v.Ext)\shell\OpenPDFStudio.$($v.Verb)"
    $key = Get-Item $path -ErrorAction SilentlyContinue
    try {
      Check "$label`: $($v.Ext) $($v.Verb) cannot be default" ($null -ne $key -and $key.GetValueNames() -contains 'NeverDefault' -and $key.GetValueKind('NeverDefault') -eq [Microsoft.Win32.RegistryValueKind]::String -and $key.GetValue('NeverDefault') -eq '')
    } finally {
      if ($null -ne $key) { $key.Dispose() }
    }
    $command = Get-Item "$path\command" -ErrorAction SilentlyContinue
    try {
      Check "$label`: $($v.Ext) $($v.Verb) keeps its explicit command" ($null -ne $command -and $command.GetValue('') -eq "`"$exe`" $($v.Flag) `"%1`"")
    } finally {
      if ($null -ne $command) { $command.Dispose() }
    }
  }
}

Add-Type -AssemblyName System.Drawing
function Form-Names { $s = New-Object System.Drawing.Printing.PrinterSettings; $s.PrinterName = $name; @($s.PaperSizes | ForEach-Object PaperName) }
# What we added to the print server, and the paper a new job starts with.
function Added-Forms { $k = Get-Item 'HKLM:\SOFTWARE\OpenPDFPrinter\Forms' -ErrorAction SilentlyContinue; if ($k) { ($k.GetValueNames() | Sort-Object | ForEach-Object { "$_=$($k.GetValue($_))" }) -join ';' } else { '' } }
function Default-Paper { "$((Get-PrintConfiguration -PrinterName $name).PaperSize)" }
function Action([string]$file, [string]$action) { $log = "$env:RUNNER_TEMP\printer.log"; Remove-Item $log -ErrorAction SilentlyContinue; $code = Run $file @('--printer', $action, '--log', $log); if (Test-Path $log) { Get-Content $log | ForEach-Object { "      $_" } | Out-Host }; $code }
function Others { (Get-Printer | Where-Object Name -ne $name | ForEach-Object Name | Sort-Object) -join ';' }
# A real job through the printer, to a file instead of the Save As window.
function Print-Test([string]$label) {
  $out = "$env:RUNNER_TEMP\$label.pdf"; Remove-Item $out -ErrorAction SilentlyContinue
  $port = (Printer).PortName
  Add-PrinterPort -Name $out; Set-Printer -Name $name -PortName $out
  "Open PDF Printer test $label" | Out-Printer -Name $name
  for ($i = 0; $i -lt 60 -and -not ((Test-Path $out) -and (Get-Item $out).Length -gt 500); $i++) { Start-Sleep 1 }
  $head = if (Test-Path $out) { [Text.Encoding]::ASCII.GetString([IO.File]::ReadAllBytes($out)[0..4]) } else { 'no file' }
  Set-Printer -Name $name -PortName $port
  Check "$label`: a print job gives a PDF" ($head -eq '%PDF-') $head
}

Start-Service Spooler
if (-not (Get-PrinterDriver -Name $driver -ErrorAction SilentlyContinue)) { Add-PrinterDriver -Name $driver }
"Windows: $((Get-CimInstance Win32_OperatingSystem).Caption)"
Add-Printer -Name 'Printer of the user' -DriverName $driver -PortName 'PORTPROMPT:'
$others = Others

if ($PrinterExe) {
  '=== old script'
  & powershell.exe -NoProfile -ExecutionPolicy Bypass -File old/install-printer.ps1 | Out-Host
  $paper = Default-Paper; $added = Added-Forms; "old script: paper $paper, added $added"
  Check 'remove what the old script made' ((Action $PrinterExe 'remove') -eq 0 -and -not (Printer) -and (Added-Forms) -eq '') (Added-Forms)
  '=== new program'
  Check 'install' ((Action $PrinterExe 'install') -eq 0)
  Check 'same default paper as the old script' ((Default-Paper) -eq $paper) (Default-Paper)
  Check 'A4' ((Default-Paper) -eq 'A4') (Default-Paper)
  Check 'same added paper sizes as the old script' ((Added-Forms) -eq $added) (Added-Forms)
  Print-Test 'quick'
  Check 'paper is still A4 after printing' ((Default-Paper) -eq 'A4') (Default-Paper)
  '=== capture port, as the app sets it, under a user name with a space'
  $catch = "C:\Users\Public\Jan de Vries\OpenPDFStudio\print-catch.pdf"; New-Item -ItemType Directory -Force (Split-Path $catch) | Out-Null
  Check 'switch to the capture port' ((Run $PrinterExe @('--printer', 'install', '--port', "`"$catch`"", '--replace')) -eq 0)
  Check 'the printer is on the capture port' ((Printer).PortName -eq $catch) (Printer).PortName
  Check 'still A4' ((Default-Paper) -eq 'A4') (Default-Paper)
  'capture test' | Out-Printer -Name $name; for ($i = 0; $i -lt 60 -and -not ((Test-Path $catch) -and (Get-Item $catch).Length -gt 500); $i++) { Start-Sleep 1 }
  Check 'a print job lands in the capture file' ((Test-Path $catch) -and (Get-Item $catch).Length -gt 500)
  Check 'an update keeps the capture port' ((Action $PrinterExe 'upgrade') -eq 0 -and (Printer).PortName -eq $catch) (Printer).PortName
  Check 'remove' ((Action $PrinterExe 'remove') -eq 0 -and -not (Printer) -and (Added-Forms) -eq '')
  Check 'other printers are untouched' ((Others) -eq $others) (Others)
  "=== $script:failed failed"; if ($script:failed) { exit 1 }; exit 0
}
$new = (Get-ChildItem target/release/bundle/nsis/*-setup.exe | Select-Object -First 1).FullName
$old = (Get-ChildItem old/*-setup.exe | Select-Object -First 1).FullName
'=== 1. update over the last release, with the printer its script made'
Check 'old release installs' ((Run $old @('/S')) -eq 0)
& powershell.exe -NoProfile -ExecutionPolicy Bypass -File old/install-printer.ps1 | Out-Host
Check 'the old script made the printer' ([bool](Printer))
$oldForms = Form-Names; $oldAdded = Added-Forms; $oldPaper = Default-Paper; $oldPort = (Printer).PortName
$assoc = (Get-ItemProperty 'HKLM:\Software\Classes\.pdf' -ErrorAction SilentlyContinue).'(default)'
$version = (Get-Item $exe).VersionInfo.ProductVersion
# What the updater of the app does: passive, with a progress window.
Check 'update runs' ((Run $new @('/P', '/UPDATE')) -eq 0)
Check-ShellRegistration 'passive update'
Check 'the program is replaced' ((Get-Item $exe).VersionInfo.ProductVersion -ne $version) $version
Check 'the printer is still there' ([bool](Printer))
Check 'on the same port' ((Printer).PortName -eq $oldPort) (Printer).PortName
Check 'with the same driver' ((Printer).DriverName -eq $driver) (Printer).DriverName
$missing = $oldForms | Where-Object { $_ -notin (Form-Names) }
Check 'no paper size is lost' (-not $missing) ($missing -join ',')
Check 'the added paper sizes are still listed as ours' ((Added-Forms) -eq $oldAdded) (Added-Forms)
Check 'the default paper is unchanged' ((Default-Paper) -eq $oldPaper) (Default-Paper)
Check 'the default app for .pdf is untouched' ((Get-ItemProperty 'HKLM:\Software\Classes\.pdf' -ErrorAction SilentlyContinue).'(default)' -eq $assoc)
Print-Test 'after-update'
Check 'a silent update runs too' ((Run $new @('/S', '/UPDATE')) -eq 0 -and [bool](Printer) -and (Printer).PortName -eq $oldPort) (Printer).PortName
Check-ShellRegistration 'silent update'

'=== 2. uninstall'
Check 'uninstaller runs' ((Run "$dir\uninstall.exe" @('/S', "_?=$dir")) -eq 0)
Start-Sleep 5
Check 'the printer is gone' (-not (Printer))
foreach ($v in $shellVerbs) {
  Check "uninstall removes $($v.Ext) $($v.Verb) including NeverDefault" (-not (Test-Path "HKLM:\Software\Classes\SystemFileAssociations\$($v.Ext)\shell\OpenPDFStudio.$($v.Verb)"))
}
Check 'other printers are untouched' ((Others) -eq $others) (Others)
Check 'the list of added paper sizes is gone' (-not (Test-Path 'HKLM:\SOFTWARE\OpenPDFPrinter\Forms'))
Remove-Item $dir -Recurse -Force -ErrorAction SilentlyContinue

'=== 3. from scratch'
Check 'new version installs' ((Run $new @('/S')) -eq 0)
Check-ShellRegistration 'fresh install'
Check 'no printer without asking' (-not (Printer))
Check 'printer install' ((Action $exe 'install') -eq 0)
Check 'the printer is there' ([bool](Printer))
Check 'on the Save As port' ((Printer).PortName -eq 'PORTPROMPT:') (Printer).PortName
Check 'with the same extra paper sizes as before' ((Added-Forms) -eq $oldAdded) (Added-Forms)
Check 'A4 is the default paper' ((Default-Paper) -eq 'A4') (Default-Paper)
Check 'installing twice is fine' ((Run $exe @('--printer', 'install')) -eq 0)
Check 'and leaves one printer' (@(Get-Printer | Where-Object Name -like "$name*").Count -eq 1)
Print-Test 'fresh'
Check 'printer remove' ((Run $exe @('--printer', 'remove')) -eq 0)
Check 'the printer is gone again' (-not (Printer))
Check 'removing twice is fine' ((Run $exe @('--printer', 'remove')) -eq 0)
Check 'upgrade without a printer adds none' ((Run $exe @('--printer', 'upgrade')) -eq 0 -and -not (Printer))
Check 'other printers are still untouched' ((Others) -eq $others) (Others)

"=== $script:failed failed"
if ($script:failed) { exit 1 }
