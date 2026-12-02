<#
  CLARY - Android ilovasini (xodim / hamshira / bemor) clary.uz ga joylash (UX reja 7-4)
  -----------------------------------------------------------------------------------
  QR (Sozlamalar -> Ilovalar) -> https://clary.uz/ilova?r=...  -> /download/Clary.apk

  Ishlatish (PowerShell, D:\SAAS ichida):
    powershell -ExecutionPolicy Bypass -File scripts\mobile-apk-publish.ps1 -Apk C:\Users\...\Downloads\clary-2.1.0.apk
    ... -Apk yo'q bo'lsa: apps\mobile\dist\*.apk, so'ng Yuklamalar papkasidagi eng yangi *clary*.apk olinadi
    ... -DryRun  serverga ulanmaydi, nima qilinishini ko'rsatadi

  APK ni yig'ish: EAS (apps\mobile\BUILD.md) yoki lokal Gradle - bu skript faqat JOYLAYDI.
  Serverda: /var/www/download/Clary.apk (doimiy nom, QR shu nomga ishora qiladi)
            /var/www/download/Clary-<sana>.apk (zaxira nusxa)
  Caddy /download/*.apk ni beradi (infra/caddy/Caddyfile, deploy-ux-2026-12.sh tekshiradi).
#>
param(
  [string]$Apk = '',
  [switch]$DryRun,
  [string]$Server = '72.61.88.214',
  [string]$User = 'root',
  [string]$RemoteDir = '/var/www/download'
)

$ErrorActionPreference = 'Stop'
function Fail([string]$msg) { Write-Host "XATO: $msg" -ForegroundColor Red; exit 1 }
function Step([string]$msg) { Write-Host "`n>> $msg" -ForegroundColor Cyan }

$repo = Split-Path -Parent $PSScriptRoot
if (-not $Apk) {
  $cands = @()
  $dist = Join-Path $repo 'apps\mobile\dist'
  if (Test-Path $dist) { $cands += Get-ChildItem $dist -Filter *.apk -ErrorAction SilentlyContinue }
  $dl = Join-Path $env:USERPROFILE 'Downloads'
  if (Test-Path $dl) { $cands += Get-ChildItem $dl -Filter '*clary*.apk' -ErrorAction SilentlyContinue }
  $pick = $cands | Sort-Object LastWriteTime -Descending | Select-Object -First 1
  if (-not $pick) { Fail "APK topilmadi. -Apk bilan yo'lini bering (EAS build'dan yuklab olingan .apk)" }
  $Apk = $pick.FullName
}
if (-not (Test-Path $Apk)) { Fail "Fayl yo'q: $Apk" }
$mb = [math]::Round((Get-Item $Apk).Length / 1MB, 1)
if ($mb -lt 5) { Fail "Fayl juda kichik ($mb MB) - bu haqiqiy APK emasga o'xshaydi" }
$stamp = Get-Date -Format 'yyyyMMdd-HHmm'

Step "APK: $Apk ($mb MB)"
if ($DryRun) {
  Write-Host "ssh ${User}@${Server} mkdir -p $RemoteDir"
  Write-Host "scp $Apk ${User}@${Server}:$RemoteDir/Clary-$stamp.apk"
  Write-Host "ssh ... cp Clary-$stamp.apk Clary.apk"
  exit 0
}

$ssh = Get-Command ssh -ErrorAction SilentlyContinue
$scp = Get-Command scp -ErrorAction SilentlyContinue
if (-not $ssh -or -not $scp) { Fail 'OpenSSH Client (ssh/scp) topilmadi' }

Step "${User}@${Server}:$RemoteDir ga yuklanmoqda (root paroli so'raladi)"
# Windows OpenSSH 9.x scp standart holatda SFTP protokolidan foydalanadi. Serverda
# sftp quyi tizimi ishlamasa parol to'g'ri bo'lsa ham "Connection closed" (kod 255)
# bilan uziladi. -O = eski SCP protokoli (ssh orqali, sftp shart emas).
$sshOpts = @('-o', 'ServerAliveInterval=15', '-o', 'ConnectTimeout=20')
& $scp.Source -O @sshOpts $Apk "${User}@${Server}:/tmp/Clary-$stamp.apk"
if ($LASTEXITCODE -ne 0) {
  Write-Host "   scp -O bo'lmadi (kod $LASTEXITCODE) - SFTP rejimida qayta urinilmoqda (parol yana so'raladi)" -ForegroundColor Yellow
  & $scp.Source @sshOpts $Apk "${User}@${Server}:/tmp/Clary-$stamp.apk"
  if ($LASTEXITCODE -ne 0) {
    Fail ("scp xato (kod $LASTEXITCODE). Parol noto'g'ri bo'lsa 'Permission denied' chiqadi; " +
      "'Connection closed' bo'lsa server SSH ni vaqtincha bloklagan bo'lishi mumkin (fail2ban) - 5-10 daqiqadan keyin qayta urining.")
  }
}
$remote = "set -e; mkdir -p $RemoteDir; mv /tmp/Clary-$stamp.apk $RemoteDir/Clary-$stamp.apk; " +
  "cp -f $RemoteDir/Clary-$stamp.apk $RemoteDir/Clary.apk; chmod 644 $RemoteDir/Clary*.apk; " +
  "ls -la $RemoteDir/Clary.apk; curl -sI https://clary.uz/download/Clary.apk | head -5"
& $ssh.Source "${User}@${Server}" $remote
if ($LASTEXITCODE -ne 0) { Fail "Serverda joylashda xato (kod $LASTEXITCODE)" }

Write-Host ''
Write-Host 'TAYYOR: https://clary.uz/download/Clary.apk' -ForegroundColor Green
Write-Host "Tekshirish: telefonda https://clary.uz/ilova?r=bemor ni oching -> 'Yuklab olish'." -ForegroundColor Green
Write-Host "Agar 404 bo'lsa: Caddy'da /download/*.apk qoidasi yo'q - bash scripts/deploy-ux-2026-12.sh uni qo'shadi." -ForegroundColor Yellow
