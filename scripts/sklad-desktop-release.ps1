<#
  CLARY Sklad - Windows desktop ilovasini yig'ish va serverga joylash
  --------------------------------------------------------------------
  Ishlatish (PowerShell, D:\SAAS ichida):
    powershell -ExecutionPolicy Bypass -File scripts\sklad-desktop-release.ps1
    ... -Upload            yig'ib, serverga yuklaydi (root paroli so'raladi)
    ... -SkipBuild -Upload avval yig'ilganini yuklaydi

  Natija: https://sklad.clary.uz/download/CLARY-Sklad-setup.exe
  (Sozlamalar -> Desktop ilova tugmasi shu faylni beradi.)

  Kerak: Rust (rustup) + VS Build Tools "Desktop development with C++".
  Auto-update yo'q va imzo kaliti SHART EMAS: interfeys serverdan yuklanadi,
  web deploy desktop'ga ham darhol yetadi. Qobiq kamdan-kam yangilanadi.
#>
param(
  [switch]$Upload,
  [switch]$SkipBuild,
  [string]$Server = '72.61.88.214',
  [string]$User = 'root'
)

$ErrorActionPreference = 'Stop'
function Fail([string]$msg) { Write-Host "XATO: $msg" -ForegroundColor Red; exit 1 }

$repo = Split-Path -Parent $PSScriptRoot
$app = Join-Path $repo 'apps\desktop-sklad'
$tauriDir = Join-Path $app 'src-tauri'
if (-not (Test-Path $tauriDir)) { Fail "Topilmadi: $tauriDir" }

if (-not $SkipBuild) {
  if (-not (Get-Command cargo -ErrorAction SilentlyContinue)) { Fail 'cargo topilmadi - https://rustup.rs' }
  Write-Host "1/3: yig'ilmoqda (birinchi marta 5-15 daqiqa)..." -ForegroundColor Cyan
  Push-Location $app
  try {
    & pnpm exec tauri build
    if ($LASTEXITCODE -ne 0) { Fail "tauri build xato (kod $LASTEXITCODE)" }
  } finally { Pop-Location }
}

$nsis = Join-Path $tauriDir 'target\release\bundle\nsis'
$exe = Get-ChildItem -Path $nsis -Filter '*-setup.exe' -ErrorAction SilentlyContinue | Sort-Object LastWriteTime -Descending | Select-Object -First 1
if (-not $exe) { Fail "O'rnatuvchi topilmadi: $nsis" }
$out = Join-Path $tauriDir 'target\release\bundle\CLARY-Sklad-setup.exe'
Copy-Item -Force $exe.FullName $out
$sizeMb = [math]::Round((Get-Item $out).Length / 1MB, 1)
Write-Host "2/3: tayyor - $out ($sizeMb MB)" -ForegroundColor Green

if (-not $Upload) {
  Write-Host 'Serverga yuklash uchun: -Upload (yoki -SkipBuild -Upload)' -ForegroundColor DarkGray
  exit 0
}
$scp = Get-Command scp -ErrorAction SilentlyContinue
$ssh = Get-Command ssh -ErrorAction SilentlyContinue
if (-not $scp -or -not $ssh) { Fail 'OpenSSH Client (ssh/scp) topilmadi' }
Write-Host "3/3: ${User}@${Server}:/var/www/sklad/download/ ga yuklanmoqda (root paroli)..." -ForegroundColor Cyan
& $ssh.Source "${User}@${Server}" 'mkdir -p /var/www/sklad/download'
if ($LASTEXITCODE -ne 0) { Fail 'ssh xato' }
& $scp.Source -q $out "${User}@${Server}:/var/www/sklad/download/CLARY-Sklad-setup.exe"
if ($LASTEXITCODE -ne 0) { Fail "scp xato (kod $LASTEXITCODE)" }
Write-Host 'TAYYOR: https://sklad.clary.uz/download/CLARY-Sklad-setup.exe' -ForegroundColor Green
