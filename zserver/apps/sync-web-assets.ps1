# Sync Z-Server Pro shared web UI assets into all 3 native app packages
$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $PSScriptRoot
$webFiles = @(
  "index.html",
  "styles.css",
  "app.js",
  "qrcode.js",
  "zip-utils.js",
  "manifest.json",
  "sw.js",
  "icon-192.png",
  "icon-512.png",
  "icon-maskable-512.png",
  "apple-touch-icon.png"
)

$pcDist = Join-Path $root "dist\pc-windows"
$androidWww = Join-Path $root "apps\android\app\src\main\assets\www"
$iosWww = Join-Path $root "apps\ios\ZServerPro\Resources\www"

foreach ($dir in @($pcDist, $androidWww, $iosWww)) {
  New-Item -ItemType Directory -Force -Path $dir | Out-Null
}

foreach ($f in $webFiles) {
  $src = Join-Path $root $f
  if (-not (Test-Path $src)) {
    throw "Missing web asset: $src"
  }
  Copy-Item -Path $src -Destination (Join-Path $pcDist $f) -Force
  Copy-Item -Path $src -Destination (Join-Path $androidWww $f) -Force
  Copy-Item -Path $src -Destination (Join-Path $iosWww $f) -Force
}

# PC Windows portable package also needs zserver-agent.js & README
Copy-Item -Path (Join-Path $root "zserver-agent.js") -Destination (Join-Path $pcDist "zserver-agent.js") -Force
Copy-Item -Path (Join-Path $root "README.md") -Destination (Join-Path $pcDist "README.md") -Force

$exeSrc = Join-Path $root "apps\pc-windows\target\release\ZServerPro.exe"
$exeDst = Join-Path $pcDist "ZServerPro.exe"
if (Test-Path $exeSrc) {
  try {
    Copy-Item -Path $exeSrc -Destination $exeDst -Force -ErrorAction Stop
  } catch {
    Write-Host "[INFO] ZServerPro.exe dang chay, bo qua ghi de file .exe (web UI va zserver-agent.js da duoc cap nhat)."
  }
}

Write-Host "[OK] Synced web assets to PC, Android, and iOS 18."
