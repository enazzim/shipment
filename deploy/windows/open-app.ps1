# Opens the app as an Edge app window sized to the screen (centered, not fullscreen).
# Size: up to 1520x1060, but never larger than the work area minus a small margin, so it also fits small screens.
# -Url / -UserDataDir are only for testing.
param([string]$Url = 'http://127.0.0.1:18080/', [string]$UserDataDir = '')
try {
    Add-Type -AssemblyName System.Windows.Forms
    $a = [System.Windows.Forms.Screen]::PrimaryScreen.WorkingArea
    $w = [Math]::Min(1520, $a.Width - 16)
    $h = [Math]::Min(1060, $a.Height - 16)
    $x = $a.X + [Math]::Floor(($a.Width - $w) / 2)
    $y = $a.Y + [Math]::Floor(($a.Height - $h) / 2)
} catch {
    $w = 1280; $h = 800; $x = 20; $y = 20
}
$edgeArgs = @("--app=$Url", "--window-size=$w,$h", "--window-position=$x,$y")
if ($UserDataDir -ne '') { $edgeArgs += "--user-data-dir=$UserDataDir" }
Start-Process -FilePath 'msedge' -ArgumentList $edgeArgs
