# Exercise the real NSIS preinstall hook using loaded DLLs in disposable folders.
# No application, Explorer process, registry entry or printer is changed.
param([string]$MakeNsis = "${env:ProgramFiles(x86)}\NSIS\makensis.exe")
$ErrorActionPreference = 'Stop'
Set-StrictMode -Version Latest

Add-Type @'
using System;
using System.Runtime.InteropServices;
public static class DllUpdateTest {
    [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
    public static extern IntPtr LoadLibraryW(string path);
    [DllImport("kernel32.dll")]
    public static extern bool FreeLibrary(IntPtr module);
    [DllImport("kernel32.dll", CharSet = CharSet.Ansi, ExactSpelling = true)]
    public static extern IntPtr GetProcAddress(IntPtr module, string name);
}
'@

function Assert($Condition, [string]$Message) {
    if (-not $Condition) { throw $Message }
}
function Run-Installer([string]$Exe, [string]$Directory, [int]$ExpectedCode = 0) {
    # NSIS /D must be last; its value includes the remaining spaces verbatim.
    $process = Start-Process -FilePath $Exe -ArgumentList @('/S', "/D=$Directory") -PassThru -Wait
    Assert ($process.ExitCode -eq $ExpectedCode) "Installer returned $($process.ExitCode), expected $ExpectedCode"
}

$root = Join-Path ([IO.Path]::GetTempPath()) ('opds dll update ' + [guid]::NewGuid().ToString('N'))
$handles = [Collections.Generic.List[IntPtr]]::new()
$lockedStream = $null
try {
    New-Item -ItemType Directory $root | Out-Null
    $payload = Join-Path $root 'new-payload.bin'
    [IO.File]::WriteAllText($payload, 'replacement payload for installer regression')
    $newHash = (Get-FileHash $payload).Hash
    $hooks = Join-Path $PSScriptRoot '../src-tauri/nsis/hooks.nsh'
    $fixture = Join-Path $PSScriptRoot 'fixtures/dll-update.nsi'
    $fixed = Join-Path $root 'fixed.exe'
    $baseline = Join-Path $root 'baseline.exe'
    foreach ($exe in @($fixed, $baseline)) {
        $compilerArgs = @('/V2', "/DOUTPUT=$exe", "/DHOOKS=$hooks", "/DPAYLOAD=$payload")
        if ($exe -eq $baseline) { $compilerArgs += '/DOMIT_PREINSTALL' }
        & $MakeNsis @compilerArgs $fixture
        Assert ($LASTEXITCODE -eq 0) 'NSIS fixture compilation failed'
    }

    $names = @('pdfium.dll', 'open-pdf-thumbnails.dll')
    $install = Join-Path $root 'loaded install'
    New-Item -ItemType Directory $install | Out-Null
    $oldDll = Join-Path $env:SystemRoot 'System32/version.dll'
    $oldHash = (Get-FileHash $oldDll).Hash
    foreach ($name in $names) {
        $file = Join-Path $install $name
        Copy-Item $oldDll $file
        $handle = [DllUpdateTest]::LoadLibraryW($file)
        Assert ($handle -ne [IntPtr]::Zero) "Could not load disposable $name"
        $handles.Add($handle)
        $writeFailed = $false
        try { [IO.File]::WriteAllText($file, 'must not overwrite a loaded image') }
        catch [IO.IOException] { $writeFailed = $true }
        Assert $writeFailed "$name must really be locked by the Windows loader"
    }
    $sentinel = Join-Path $install 'user-document.txt'
    [IO.File]::WriteAllText($sentinel, 'untouched')

    # Control: the old copy path cannot replace a loaded PDFium image.
    Run-Installer $baseline $install 23
    Assert ((Get-FileHash (Join-Path $install 'pdfium.dll')).Hash -eq $oldHash) 'Control modified the loaded DLL'
    Write-Host 'PASS: control reproduces the locked PDFium write failure'

    # The production hook replaces both files without unloading their old images.
    Run-Installer $fixed $install
    foreach ($name in $names) {
        Assert ((Get-FileHash (Join-Path $install $name)).Hash -eq $newHash) "$name was not replaced"
        $backups = @(Get-ChildItem $install -Filter "$name.old*")
        Assert ($backups.Count -eq 1) "Expected one loaded backup for $name"
        Assert ((Get-FileHash $backups[0].FullName).Hash -eq $oldHash) 'Loaded backup was corrupted'
    }
    foreach ($handle in $handles) {
        Assert ([DllUpdateTest]::GetProcAddress($handle, 'GetFileVersionInfoW') -ne [IntPtr]::Zero) 'Loaded image lost its export'
    }
    Run-Installer $fixed $install
    Assert (@(Get-ChildItem $install -Filter '*.old*').Count -eq 2) 'A repeated update lost a loaded backup'
    Assert ([IO.File]::ReadAllText($sentinel) -eq 'untouched') 'Unrelated file changed'
    Write-Host 'PASS: loaded DLLs replaced; loaded backups and unrelated file preserved on repeated update'

    foreach ($handle in $handles) { Assert ([DllUpdateTest]::FreeLibrary($handle)) 'FreeLibrary failed' }
    $handles.Clear()
    Run-Installer $fixed $install
    Assert (@(Get-ChildItem $install -Filter '*.old*').Count -eq 0) 'Unlocked backups were not cleaned on the next update'
    Write-Host 'PASS: unlocked old files cleaned on the next update'

    $fresh = Join-Path $root 'fresh install'
    Run-Installer $fixed $fresh
    foreach ($name in $names) {
        Assert ((Get-FileHash (Join-Path $fresh $name)).Hash -eq $newHash) "Fresh install missing $name"
    }
    Run-Installer $fixed $fresh
    Assert (@(Get-ChildItem $fresh -Filter '*.old*').Count -eq 0) 'Unlocked update left backups'
    Write-Host 'PASS: fresh install and unlocked update'

    # A different lock can deny renaming too. It must still fail, not silently
    # succeed with the old file or schedule a reboot / terminate its owner.
    $denied = Join-Path $root 'rename denied'
    New-Item -ItemType Directory $denied | Out-Null
    $deniedFile = Join-Path $denied 'pdfium.dll'
    Copy-Item $oldDll $deniedFile
    $lockedStream = [IO.File]::Open($deniedFile, [IO.FileMode]::Open, [IO.FileAccess]::Read, [IO.FileShare]::Read)
    Run-Installer $fixed $denied 23
    Assert ((Get-FileHash $deniedFile).Hash -eq $oldHash) 'Rename-denied DLL changed'
    Assert (@(Get-ChildItem $denied -Filter '*.old*').Count -eq 0) 'Rename-denied DLL was moved'
    Write-Host 'PASS: rename-denied lock remains a write failure and preserves the file'
} finally {
    if ($null -ne $lockedStream) { $lockedStream.Dispose() }
    foreach ($handle in $handles) { [DllUpdateTest]::FreeLibrary($handle) | Out-Null }
    if (Test-Path $root) { Remove-Item -LiteralPath $root -Recurse -Force }
}
