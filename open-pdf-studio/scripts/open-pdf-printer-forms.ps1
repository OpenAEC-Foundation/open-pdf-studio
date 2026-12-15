# Maintained by hand. The installer and the app do not use this script: they add and remove the
# printer and the paper sizes through the program itself (crate open-pdf-printer). Keep the paper
# size table below equal to FORMULIEREN in open-pdf-printer/src/lib.rs.
# Paper sizes for the virtual printer 'Open PDF Printer': show, add or remove them.
#
# The sizes are added to the Windows print server as forms. A printer offers a form to other
# programs only when its driver accepts user-defined paper sizes; the status shows, per size,
# whether the printer lists it (DC_PAPERNAMES). The built-in 'Microsoft Print to PDF' driver has
# a fixed paper list: check the status after 'add' to see whether it takes these sizes at all.
#
#   .\open-pdf-printer-forms.ps1                 status only, changes nothing
#   .\open-pdf-printer-forms.ps1 -Action add     add the missing sizes   (elevated PowerShell)
#   .\open-pdf-printer-forms.ps1 -Action remove  remove the sizes added  (elevated PowerShell)
#
# 'add' never changes an existing form; 'remove' only removes what 'add', the installer or the
# app added. Both can be repeated safely. The printer itself is never touched.
param(
    [ValidateSet('status', 'add', 'remove')]
    [string]$Action = 'status',
    [string]$Printer = 'Open PDF Printer'
)

$ErrorActionPreference = 'Stop'

$OpdsPrinterName = 'Open PDF Printer'
$OpdsLegacyName = 'Open PDF Studio'
$OpdsDriverName = 'Microsoft Print to PDF'
$OpdsMarkerKey = 'SOFTWARE\OpenPDFPrinter\Forms'

# Paper sizes in thousandths of a millimetre (portrait: width x height).
$OpdsForms = @(
    @{ Name = 'A1'; Width = 594000; Height = 841000; Standard = $true },
    @{ Name = 'A0'; Width = 841000; Height = 1189000; Standard = $true },
    @{ Name = 'A3L'; Width = 297000; Height = 630000; Standard = $false },
    @{ Name = 'A2L'; Width = 420000; Height = 804000; Standard = $false },
    @{ Name = 'A1L'; Width = 594000; Height = 1051000; Standard = $false },
    @{ Name = 'A0L'; Width = 841000; Height = 1399000; Standard = $false }
)

$OpdsSource = @'
using System;
using System.Runtime.InteropServices;

namespace OpdsPrint
{
    public static class Spooler
    {
        [StructLayout(LayoutKind.Sequential)]
        private struct FormInfo1
        {
            public uint Flags;
            public IntPtr Name;
            public int Width;
            public int Height;
            public int Left;
            public int Top;
            public int Right;
            public int Bottom;
        }

        [StructLayout(LayoutKind.Sequential)]
        private struct PrinterDefaults
        {
            public IntPtr Datatype;
            public IntPtr DevMode;
            public uint DesiredAccess;
        }

        private const uint PrinterAllAccess = 0x000F000C;
        private const uint ServerAccessAdminister = 0x00000001;

        [DllImport("winspool.drv", EntryPoint = "OpenPrinterW", CharSet = CharSet.Unicode, SetLastError = true)]
        private static extern bool OpenPrinterWith(string name, out IntPtr handle, ref PrinterDefaults defaults);

        [DllImport("winspool.drv", EntryPoint = "OpenPrinterW", CharSet = CharSet.Unicode, SetLastError = true)]
        private static extern bool OpenPrinterPlain(string name, out IntPtr handle, IntPtr defaults);

        [DllImport("winspool.drv", SetLastError = true)]
        private static extern bool ClosePrinter(IntPtr handle);

        [DllImport("winspool.drv", EntryPoint = "AddFormW", SetLastError = true)]
        private static extern bool AddForm(IntPtr handle, uint level, ref FormInfo1 form);

        [DllImport("winspool.drv", EntryPoint = "DeleteFormW", CharSet = CharSet.Unicode, SetLastError = true)]
        private static extern bool DeleteForm(IntPtr handle, string name);

        [DllImport("winspool.drv", EntryPoint = "GetFormW", CharSet = CharSet.Unicode, SetLastError = true)]
        private static extern bool GetForm(IntPtr handle, string name, uint level, IntPtr buffer, uint size, out uint needed);

        [DllImport("winspool.drv", EntryPoint = "DeviceCapabilitiesW", CharSet = CharSet.Unicode, SetLastError = true)]
        private static extern int DeviceCapabilities(string device, string port, ushort capability, IntPtr output, IntPtr devMode);

        // An empty printer name opens the local print server itself.
        private static IntPtr Open(string printer, bool administer)
        {
            string name = String.IsNullOrEmpty(printer) ? null : printer;
            IntPtr handle;
            if (administer)
            {
                PrinterDefaults defaults = new PrinterDefaults();
                defaults.DesiredAccess = name == null ? ServerAccessAdminister : PrinterAllAccess;
                if (OpenPrinterWith(name, out handle, ref defaults)) return handle;
            }
            if (OpenPrinterPlain(name, out handle, IntPtr.Zero)) return handle;
            return IntPtr.Zero;
        }

        // null when no form has this name, else { flags, width, height } in
        // thousandths of a millimetre. Flags 0 = added by a user or a program.
        public static int[] Find(string printer, string name)
        {
            IntPtr handle = Open(printer, false);
            if (handle == IntPtr.Zero) throw new System.ComponentModel.Win32Exception(Marshal.GetLastWin32Error());
            try
            {
                uint needed;
                GetForm(handle, name, 1, IntPtr.Zero, 0, out needed);
                if (needed == 0) return null;
                IntPtr buffer = Marshal.AllocHGlobal((int)needed);
                try
                {
                    if (!GetForm(handle, name, 1, buffer, needed, out needed)) return null;
                    FormInfo1 form = (FormInfo1)Marshal.PtrToStructure(buffer, typeof(FormInfo1));
                    return new int[] { (int)form.Flags, form.Width, form.Height };
                }
                finally { Marshal.FreeHGlobal(buffer); }
            }
            finally { ClosePrinter(handle); }
        }

        private static int AddOn(string printer, string name, int width, int height)
        {
            IntPtr handle = Open(printer, true);
            if (handle == IntPtr.Zero) return Marshal.GetLastWin32Error();
            IntPtr namePtr = Marshal.StringToHGlobalUni(name);
            try
            {
                FormInfo1 form = new FormInfo1();
                form.Flags = 0;
                form.Name = namePtr;
                form.Width = width;
                form.Height = height;
                form.Left = 0;
                form.Top = 0;
                form.Right = width;
                form.Bottom = height;
                if (AddForm(handle, 1, ref form)) return 0;
                int error = Marshal.GetLastWin32Error();
                return error == 0 ? -1 : error;
            }
            finally
            {
                Marshal.FreeHGlobal(namePtr);
                ClosePrinter(handle);
            }
        }

        public static bool IsExists(int error)
        {
            return error == 80 || error == 183;
        }

        // 0 = added, else the Win32 error. Tried on the printer first and,
        // when that is refused, on the print server.
        public static int Add(string printer, string name, int width, int height)
        {
            int error = AddOn(printer, name, width, height);
            if (error != 0 && !IsExists(error) && !String.IsNullOrEmpty(printer))
            {
                int onServer = AddOn(null, name, width, height);
                if (onServer == 0 || IsExists(onServer)) return onServer;
            }
            return error;
        }

        private static int DeleteOn(string printer, string name)
        {
            IntPtr handle = Open(printer, true);
            if (handle == IntPtr.Zero) return Marshal.GetLastWin32Error();
            try
            {
                if (DeleteForm(handle, name)) return 0;
                int error = Marshal.GetLastWin32Error();
                return error == 0 ? -1 : error;
            }
            finally { ClosePrinter(handle); }
        }

        // 0 = removed, else the Win32 error.
        public static int Delete(string printer, string name)
        {
            int error = DeleteOn(printer, name);
            if (error != 0 && !String.IsNullOrEmpty(printer))
            {
                if (DeleteOn(null, name) == 0) return 0;
            }
            return error;
        }

        // Largest custom paper { width, length } in tenths of a millimetre,
        // or null when the driver does not report one.
        public static int[] MaxExtent(string printer)
        {
            int packed = DeviceCapabilities(printer, null, 5, IntPtr.Zero, IntPtr.Zero);
            if (packed == -1) return null;
            uint value = unchecked((uint)packed);
            int width = (int)(value & 0xFFFF);
            int length = (int)(value >> 16);
            if (width == 0 || length == 0) return null;
            return new int[] { width, length };
        }

        // Paper sizes the driver offers, flattened: width, length, width, ...
        // in tenths of a millimetre.
        public static int[] PaperSizes(string printer)
        {
            int count = DeviceCapabilities(printer, null, 3, IntPtr.Zero, IntPtr.Zero);
            if (count <= 0) return new int[0];
            IntPtr buffer = Marshal.AllocHGlobal(count * 8);
            try
            {
                count = Math.Min(count, DeviceCapabilities(printer, null, 3, buffer, IntPtr.Zero));
                if (count <= 0) return new int[0];
                int[] sizes = new int[count * 2];
                Marshal.Copy(buffer, sizes, 0, count * 2);
                return sizes;
            }
            finally { Marshal.FreeHGlobal(buffer); }
        }

        // Paper names the driver offers (what other programs show).
        public static string[] PaperNames(string printer)
        {
            int count = DeviceCapabilities(printer, null, 16, IntPtr.Zero, IntPtr.Zero);
            if (count <= 0) return new string[0];
            IntPtr buffer = Marshal.AllocHGlobal(count * 64 * 2);
            try
            {
                count = Math.Min(count, DeviceCapabilities(printer, null, 16, buffer, IntPtr.Zero));
                if (count <= 0) return new string[0];
                string[] names = new string[count];
                for (int i = 0; i < count; i++)
                {
                    string name = Marshal.PtrToStringUni(new IntPtr(buffer.ToInt64() + i * 128), 64);
                    int end = name.IndexOf('\0');
                    names[i] = (end >= 0 ? name.Substring(0, end) : name).Trim();
                }
                return names;
            }
            finally { Marshal.FreeHGlobal(buffer); }
        }
    }
}
'@

function Initialize-OpdsSpooler {
    if (-not ('OpdsPrint.Spooler' -as [type])) { Add-Type -TypeDefinition $OpdsSource -Language CSharp }
}

# The registry key that lists the forms this program added. Mode 'read',
# 'write' (null when the key is not there) or 'create'. Always the 64-bit
# view, also from the 32-bit installer.
function Open-OpdsMarker([string]$Mode) {
    $base = [Microsoft.Win32.RegistryKey]::OpenBaseKey([Microsoft.Win32.RegistryHive]::LocalMachine, [Microsoft.Win32.RegistryView]::Registry64)
    if ($Mode -eq 'create') { return $base.CreateSubKey($OpdsMarkerKey) }
    return $base.OpenSubKey($OpdsMarkerKey, ($Mode -eq 'write'))
}

function Get-OpdsSizeText($Form) {
    return "$($Form.Name) ($($Form.Width / 1000) x $($Form.Height / 1000) mm)"
}

# Does the form fit the largest custom paper of the driver? An unknown
# maximum counts as fitting: the driver then decides for itself.
function Test-OpdsFits($MaxExtent, $Form) {
    if ($null -eq $MaxExtent) { return $true }
    return (($Form.Width / 100) -le $MaxExtent[0]) -and (($Form.Height / 100) -le $MaxExtent[1])
}

# Positions in the paper list of the driver that have this size (under any
# name), within 1 mm. $Sizes = width, length, width, ... in tenths of a mm.
function Get-OpdsDriverMatches($Sizes, $Form) {
    $w = $Form.Width / 100
    $h = $Form.Height / 100
    $hits = @()
    for ($i = 0; $i + 1 -lt $Sizes.Length; $i += 2) {
        $a = [Math]::Min($Sizes[$i], $Sizes[$i + 1])
        $b = [Math]::Max($Sizes[$i], $Sizes[$i + 1])
        if (([Math]::Abs($a - $w) -le 10) -and ([Math]::Abs($b - $h) -le 10)) { $hits += ($i / 2) }
    }
    return ,$hits
}

# The same size within 1 mm? Forms that come from a driver are often rounded.
function Test-OpdsSameSize($Found, $Form) {
    return ([Math]::Abs($Found[1] - $Form.Width) -le 1000) -and ([Math]::Abs($Found[2] - $Form.Height) -le 1000)
}

# Adds the missing forms. Never changes or replaces an existing form.
# Returns the number of forms that could not be added.
function Add-OpdsForms([string]$Printer) {
    $failed = 0
    $max = [OpdsPrint.Spooler]::MaxExtent($Printer)
    $sizes = [OpdsPrint.Spooler]::PaperSizes($Printer)
    foreach ($form in $OpdsForms) {
        $text = Get-OpdsSizeText $form
        if (-not (Test-OpdsFits $max $form)) {
            Write-Host "Paper size ${text}: skipped, larger than the maximum of '$Printer' ($($max[0] / 10) x $($max[1] / 10) mm)."
            continue
        }
        $found = [OpdsPrint.Spooler]::Find($Printer, $form.Name)
        if ($null -ne $found) {
            if (Test-OpdsSameSize $found $form) {
                Write-Host "Paper size ${text}: already present."
            } else {
                Write-Host "Paper size ${text}: a form named '$($form.Name)' with another size ($($found[1] / 1000) x $($found[2] / 1000) mm) exists; left unchanged."
            }
            continue
        }
        if ($form.Standard -and ((Get-OpdsDriverMatches $sizes $form).Length -gt 0)) {
            Write-Host "Paper size ${text}: the driver already offers this size."
            continue
        }
        $err = [OpdsPrint.Spooler]::Add($Printer, $form.Name, $form.Width, $form.Height)
        if ($err -eq 0) {
            $key = Open-OpdsMarker 'create'
            $key.SetValue($form.Name, "$($form.Width)x$($form.Height)")
            $key.Close()
            Write-Host "Paper size ${text}: added."
        } elseif ([OpdsPrint.Spooler]::IsExists($err)) {
            Write-Host "Paper size ${text}: already exists."
        } else {
            $failed++
            Write-Host "Paper size ${text}: could not be added (Windows error $err)."
        }
    }
    return $failed
}

# Removes only the forms this program added itself (listed in the registry)
# and only while they still are what was added. Returns the number of forms
# that could not be removed.
function Remove-OpdsForms([string]$Printer) {
    $failed = 0
    $key = Open-OpdsMarker 'write'
    if ($null -eq $key) {
        Write-Host "No paper sizes were added by Open PDF Studio."
        return 0
    }
    foreach ($form in $OpdsForms) {
        $text = Get-OpdsSizeText $form
        $mark = $key.GetValue($form.Name, $null)
        if ($null -eq $mark) { continue }
        $found = [OpdsPrint.Spooler]::Find($Printer, $form.Name)
        if ($null -eq $found) {
            $key.DeleteValue($form.Name, $false)
            continue
        }
        if (($found[0] -ne 0) -or ($found[1] -ne $form.Width) -or ($found[2] -ne $form.Height) -or ($mark -ne "$($form.Width)x$($form.Height)")) {
            $key.DeleteValue($form.Name, $false)
            Write-Host "Paper size ${text}: changed since it was added; left in place."
            continue
        }
        $err = [OpdsPrint.Spooler]::Delete($Printer, $form.Name)
        if ($err -eq 0) {
            $key.DeleteValue($form.Name, $false)
            Write-Host "Paper size ${text}: removed."
        } else {
            $failed++
            Write-Host "Paper size ${text}: could not be removed (Windows error $err)."
        }
    }
    $left = $key.ValueCount
    $key.Close()
    if ($left -eq 0) {
        $base = [Microsoft.Win32.RegistryKey]::OpenBaseKey([Microsoft.Win32.RegistryHive]::LocalMachine, [Microsoft.Win32.RegistryView]::Registry64)
        $base.DeleteSubKey($OpdsMarkerKey, $false)
        $parent = Split-Path $OpdsMarkerKey -Parent
        $parentKey = $base.OpenSubKey($parent, $false)
        if (($null -ne $parentKey) -and ($parentKey.SubKeyCount -eq 0) -and ($parentKey.ValueCount -eq 0)) {
            $parentKey.Close()
            $base.DeleteSubKey($parent, $false)
        }
    }
    return $failed
}

# Which of our printers is there to talk to the print server through?
# Empty = the print server itself.
function Get-OpdsFormPrinter {
    foreach ($name in @($OpdsPrinterName, $OpdsLegacyName)) {
        if (Get-Printer -Name $name -ErrorAction SilentlyContinue) { return $name }
    }
    return ''
}

function Test-OpdsElevated {
    $identity = [Security.Principal.WindowsIdentity]::GetCurrent()
    return (New-Object Security.Principal.WindowsPrincipal($identity)).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
}

# What the print server and the driver know about each size. Read-only.
function Show-OpdsStatus([string]$Printer) {
    $target = $Printer
    if (-not (Get-Printer -Name $Printer -ErrorAction SilentlyContinue)) {
        Write-Host "Printer '$Printer' is not installed; only the print server is shown."
        $target = ''
    }
    $names = @()
    $sizes = @()
    $max = $null
    if ($target -ne '') {
        $names = [OpdsPrint.Spooler]::PaperNames($target)
        $sizes = [OpdsPrint.Spooler]::PaperSizes($target)
        $max = [OpdsPrint.Spooler]::MaxExtent($target)
        if ($null -ne $max) { Write-Host "Largest custom paper of '$target': $($max[0] / 10) x $($max[1] / 10) mm." }
        Write-Host "'$target' offers $($names.Length) paper sizes to other programs (DC_PAPERNAMES)."
    }
    $key = Open-OpdsMarker 'read'
    foreach ($form in $OpdsForms) {
        $found = [OpdsPrint.Spooler]::Find($target, $form.Name)
        if ($null -eq $found) { $server = 'no form' }
        else {
            $kind = @('added by a user or a program', 'built into Windows', 'from a printer driver')[[Math]::Min($found[0], 2)]
            $server = "form $($found[1] / 1000) x $($found[2] / 1000) mm, $kind"
        }
        $ours = ($null -ne $key) -and ($null -ne $key.GetValue($form.Name, $null))
        # What other programs see: the name in DC_PAPERNAMES, and under which
        # names the driver offers this size.
        $byName = $names -contains $form.Name
        $bySize = @((Get-OpdsDriverMatches $sizes $form) | Where-Object { $_ -lt $names.Length } | ForEach-Object { "'$($names[$_])'" }) -join ', '
        if ($bySize -eq '') { $bySize = 'not offered' }
        $fits = Test-OpdsFits $max $form
        Write-Host (Get-OpdsSizeText $form)
        Write-Host "    print server                    : $server"
        Write-Host "    added by Open PDF Studio        : $ours"
        Write-Host "    '$($form.Name)' in DC_PAPERNAMES of the printer: $byName"
        Write-Host "    this size in the printer's list : $bySize"
        Write-Host "    fits the largest custom paper   : $fits"
    }
    if ($null -ne $key) { $key.Close() }
}

Initialize-OpdsSpooler

if ($Action -eq 'status') {
    Show-OpdsStatus $Printer
    return
}

if (-not (Test-OpdsElevated)) {
    Write-Host "'$Action' changes the print server and needs an elevated PowerShell (Run as administrator). Nothing was changed."
    exit 1
}

if ($Action -eq 'add') {
    if (-not (Get-Printer -Name $Printer -ErrorAction SilentlyContinue)) {
        Write-Host "Printer '$Printer' is not installed. Nothing was changed."
        exit 1
    }
    $failed = Add-OpdsForms $Printer
} else {
    $target = $Printer
    if (-not (Get-Printer -Name $Printer -ErrorAction SilentlyContinue)) { $target = '' }
    $failed = Remove-OpdsForms $target
}
Write-Host ''
Show-OpdsStatus $Printer
if ($failed -gt 0) { exit 2 }
