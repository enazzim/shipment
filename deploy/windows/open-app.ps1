# Opens the app as an Edge app window, maximized from the very first frame.
#
# Why a dedicated Edge profile (user data dir):
#   When the regular Edge is already running in the background (the normal state on Windows) and remembers an app
#   window size, it ignores window flags and opens the app at the remembered (often small) size.
#   The app therefore runs in its own Edge profile, which has no such state, so --start-maximized is honored at once.
#   Maximizing after launch (and enlarging an already-open small window) stays as a safety net.
#
# -Url / -UserDataDir / -TitleStart are only for testing (keep the source file ASCII only).
# The ?v=2 part: older versions sent no Cache-Control, so this dedicated Edge profile kept an old index.html (heuristic cache) and kept
# showing the old screen after an update. A new address is a new cache entry, so the stale copy is skipped once; since v1.7.5 the server
# sends Cache-Control: no-cache, so later updates show up at once. (Do not remove it just to tidy up the address.)
param([string]$Url = 'http://127.0.0.1:18080/?v=2', [string]$UserDataDir = '', [string]$TitleStart = '')

if ($UserDataDir -eq '') { $UserDataDir = Join-Path $env:LOCALAPPDATA 'HwangsoSettle\edge' }

# App window title starts with these 5 Korean characters (U+D669 U+C18C U+C791 U+BAA9 U+BC18)
if ($TitleStart -eq '') { $TitleStart = -join ([char]0xD669, [char]0xC18C, [char]0xC791, [char]0xBAA9, [char]0xBC18) }

$placer = $true
try {
    Add-Type -TypeDefinition @'
using System;
using System.Text;
using System.Collections.Generic;
using System.Runtime.InteropServices;
public static class HwWin {
    delegate bool EnumProc(IntPtr h, IntPtr l);
    [DllImport("user32.dll")] static extern bool EnumWindows(EnumProc p, IntPtr l);
    [DllImport("user32.dll")] static extern int GetWindowText(IntPtr h, StringBuilder s, int n);
    [DllImport("user32.dll")] static extern int GetClassName(IntPtr h, StringBuilder s, int n);
    [DllImport("user32.dll")] static extern bool GetWindowRect(IntPtr h, out RECT r);
    [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr h);
    [DllImport("user32.dll")] static extern bool IsZoomed(IntPtr h);
    [DllImport("user32.dll")] static extern bool IsIconic(IntPtr h);
    [DllImport("user32.dll")] static extern bool ShowWindow(IntPtr h, int cmd);
    [DllImport("user32.dll")] static extern bool SetForegroundWindow(IntPtr h);
    [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
    [StructLayout(LayoutKind.Sequential)] struct RECT { public int L, T, R, B; }

    // Visible top-level Edge windows (class Chrome_WidgetWin_1) of the given processes
    public static List<IntPtr> Windows(HashSet<uint> pids) {
        var res = new List<IntPtr>();
        EnumWindows((h, l) => {
            if (!IsWindowVisible(h)) return true;
            uint pid; GetWindowThreadProcessId(h, out pid);
            if (!pids.Contains(pid)) return true;
            var cls = new StringBuilder(64); GetClassName(h, cls, 64);
            if (cls.ToString() != "Chrome_WidgetWin_1") return true;
            RECT r; GetWindowRect(h, out r);
            if (r.R - r.L < 500 || r.B - r.T < 300) return true;   // skip small helper/popup windows
            res.Add(h); return true;
        }, IntPtr.Zero);
        return res;
    }
    public static string Title(IntPtr h) { var sb = new StringBuilder(256); GetWindowText(h, sb, 256); return sb.ToString(); }
    public static bool Maximized(IntPtr h) { return IsZoomed(h); }
    public static void Front(IntPtr h) { if (IsIconic(h)) ShowWindow(h, 9); SetForegroundWindow(h); }
    public static void Maximize(IntPtr h) {
        if (IsIconic(h)) ShowWindow(h, 9);   // SW_RESTORE
        if (!IsZoomed(h)) ShowWindow(h, 3);  // SW_MAXIMIZE
        SetForegroundWindow(h);
    }
}
'@
} catch {
    $placer = $false
}

function Get-EdgePids {
    $q = Get-CimInstance Win32_Process -Filter "Name='msedge.exe'" -ErrorAction SilentlyContinue
    $q = $q | Where-Object { $_.CommandLine -and $_.CommandLine.Contains($UserDataDir) }
    $set = New-Object 'System.Collections.Generic.HashSet[uint32]'
    foreach ($p in $q) { [void]$set.Add([uint32]$p.ProcessId) }
    return ,$set
}

# 1) An app window is already open?  Maximize it if it is not, bring it to the front, and stop.
if ($placer) {
    try {
        $open = [HwWin]::Windows((Get-EdgePids)) | Where-Object { [HwWin]::Title($_).StartsWith($TitleStart) }
        if ($open) {
            foreach ($win in $open) {
                if ([HwWin]::Maximized($win)) { [HwWin]::Front($win) } else { [HwWin]::Maximize($win) }
            }
            exit 0
        }
    } catch { }
}

# 2) Launch maximized, then make sure the new window really is maximized (the flag is only a hint for a fresh Edge process).
$before = @()
if ($placer) { try { $before = @([HwWin]::Windows((Get-EdgePids))) } catch { } }
$edgeArgs = @("--app=$Url", '--start-maximized', "--user-data-dir=`"$UserDataDir`"", '--no-first-run', '--no-default-browser-check')
Start-Process -FilePath 'msedge' -ArgumentList $edgeArgs

if ($placer) {
    try {
        for ($i = 0; $i -lt 40; $i++) {   # up to ~12 s
            Start-Sleep -Milliseconds 300
            $new = @([HwWin]::Windows((Get-EdgePids)) | Where-Object { $before -notcontains $_ })
            if ($new.Count -gt 0) {
                Start-Sleep -Milliseconds 700   # let Edge finish its own placement first
                foreach ($win in $new) { [HwWin]::Maximize($win) }
                break
            }
        }
    } catch { }
}
exit 0
