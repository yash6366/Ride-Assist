<#
.SYNOPSIS
  Captures REAL ride-request notifications from a USB-connected Android phone, independently of RideAssist's parser.

.DESCRIPTION
  Polls `adb shell dumpsys notification --noredact` and appends each new notification from the ride apps to a
  tab-separated fixture file that RideAssistRealNotificationReplayTest replays against the parsers.
  The expected columns are written as "?": fill them in from what the ride app's screen showed
  (fare in rupees, pickup km, trip km), or "-" in the fare column for notifications that are NOT ride offers.

  Requirements: USB debugging enabled, `adb devices` shows the phone, the phone unlocked once after connecting.
  Notes: --noredact needs Android 9+; on Android 8 text may be redacted (the script records that it was).
  Remove rider names / phone numbers before committing a fixture file.

.EXAMPLE
  .\capture-ride-notifications.ps1 -Device "Samsung-A54-Android14" -Minutes 120
#>
param(
  [Parameter(Mandatory = $true)][string]$Device,
  [int]$Minutes = 60,
  [string]$OutDir = (Join-Path $PSScriptRoot "..\..\android\app\src\test\resources\real-notifications"),
  [string[]]$Packages = @("com.ubercab.driver", "com.olacabs.oladriver", "com.rapido.rider", "com.rapido.captain")
)

$ErrorActionPreference = "Stop"
if (-not (Get-Command adb -ErrorAction SilentlyContinue)) { throw "adb not found on PATH." }
$state = (adb get-state 2>$null)
if ($state -ne "device") { throw "No authorised device. Run 'adb devices' and accept the USB debugging prompt." }

$model = (adb shell getprop ro.product.model).Trim()
$brand = (adb shell getprop ro.product.brand).Trim()
$release = (adb shell getprop ro.build.version.release).Trim()
$sdk = (adb shell getprop ro.build.version.sdk).Trim()
New-Item -ItemType Directory -Force -Path $OutDir | Out-Null
$safe = ($Device -replace '[^A-Za-z0-9_.-]', '_')
$file = Join-Path $OutDir ("{0}_{1}.tsv" -f $safe, (Get-Date -Format "yyyyMMdd-HHmm"))
$installed = foreach ($p in $Packages) {
  $v = (adb shell dumpsys package $p | Select-String -Pattern "versionName=" | Select-Object -First 1)
  if ($v) { "$p " + ($v.ToString().Trim()) }
}

function Escape-Field([string]$s) {
  if ($null -eq $s) { return "" }
  return $s.Replace("\", "\\").Replace("`t", "\t").Replace("`r", "").Replace("`n", "\n")
}

@(
  "# RideAssist REAL notification capture. Columns: package, title, text, bigText, subText, summaryText, expectedFareInr, expectedPickupKm, expectedTripKm, note",
  "# device=$Device brand=$brand model=$model android=$release sdk=$sdk captured=$(Get-Date -Format o)",
  "# installed: $($installed -join '; ')",
  "# Fill expected* from the ride app's own screen. '?' = not checked (not asserted). '-' in fare = not a ride offer."
) | Set-Content -Encoding utf8 $file

$seen = @{}
$deadline = (Get-Date).AddMinutes($Minutes)
Write-Host "Capturing to $file until $deadline. Ctrl+C to stop."
while ((Get-Date) -lt $deadline) {
  $dump = adb shell dumpsys notification --noredact 2>$null
  $pkg = $null; $fields = @{}
  foreach ($line in ($dump + "NotificationRecord(END")) {
    if ($line -match 'NotificationRecord\(') {
      if ($pkg -and $Packages -contains $pkg -and ($fields.Count -gt 0)) {
        $key = "$pkg|$($fields['title'])|$($fields['text'])|$($fields['bigText'])|$($fields['subText'])"
        if (-not $seen.ContainsKey($key)) {
          $seen[$key] = $true
          $row = @($pkg, $fields['title'], $fields['text'], $fields['bigText'], $fields['subText'], $fields['summaryText'], "?", "?", "?", "") | ForEach-Object { Escape-Field $_ }
          Add-Content -Encoding utf8 -Path $file -Value ($row -join "`t")
          Write-Host ("[{0}] {1} | {2}" -f (Get-Date -Format HH:mm:ss), $pkg, $fields['title'])
        }
      }
      $pkg = if ($line -match 'pkg=([A-Za-z0-9_.]+)') { $Matches[1] } else { $null }
      $fields = @{}
      continue
    }
    if ($line -match 'android\.(title|text|bigText|subText|summaryText)=\w+ \((.*)\)\s*$') { $fields[$Matches[1]] = $Matches[2] }
  }
  Start-Sleep -Milliseconds 800
}
Write-Host "Done. $($seen.Count) notifications captured in $file"
