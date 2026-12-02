<#
  CLARY - bitta buyruq bilan RELIZ: Android ilova (eng yangi versiya) + server deploy
  -------------------------------------------------------------------------------
  Ishlatish (PowerShell, kompyuterdan, KECHQURUN - klinikalar yopilganda):
    powershell -ExecutionPolicy Bypass -File D:\SAAS\scripts\release.ps1

  Nima qiladi:
    1) apps\mobile\app.json versiyasini oshiradi: 2.1.0 -> 2.1.1, versionCode 210 -> 211
       (telefondagi ilova ustidan YANGILANADI - o'chirish shart emas, kalit bir xil)
    2) APK ni shu kompyuterda yig'adi (scripts\mobile-build.ps1, 10-15 daqiqa)
    3) versiya o'zgarishini commit + push qiladi (faqat app.json)
    4) APK ni serverga yuboradi (root paroli - 1-marta)
    5) serverda: APK ni /var/www/download/Clary.apk qiladi (QR doim eng yangisini beradi),
       git pull va deploy skripti (root paroli - 2-marta)

  Bayroqlar:
    -Bump minor        2.1.x -> 2.2.0 (standart: patch)
    -SkipApk           APK yig'ilmaydi/yuklanmaydi - faqat server deploy
    -SkipDeploy        faqat APK (yig'ish + yuklash), server deploy yo'q
    -SkipBuild         versiya oshirilmaydi, mavjud apps\mobile\dist\Clary.apk yuboriladi
    -Remote "bash scripts/deploy.sh all"   serverdagi deploy buyrug'i
                       (standart: bash scripts/deploy-ux-2026-12.sh - migratsiya + sverka, takroriy ishga tushirish xavfsiz)
#>
param(
  [ValidateSet('patch', 'minor')][string]$Bump = 'patch',
  [switch]$SkipApk,
  [switch]$SkipDeploy,
  [switch]$SkipBuild,
  [string]$Remote = 'bash scripts/deploy-ux-2026-12.sh',
  [string]$Server = '72.61.88.214',
  [string]$User = 'root',
  [string]$RemoteDir = '/var/www/download'
)

$ErrorActionPreference = 'Stop'
function Fail([string]$msg) { Write-Host "XATO: $msg" -ForegroundColor Red; exit 1 }
function Step([string]$msg) { Write-Host "`n>> $msg" -ForegroundColor Cyan }

$repo = Split-Path -Parent $PSScriptRoot
$appJson = Join-Path $repo 'apps\mobile\app.json'
$dist = Join-Path $repo 'apps\mobile\dist'
$ssh = Get-Command ssh -ErrorAction SilentlyContinue
$scp = Get-Command scp -ErrorAction SilentlyContinue
if (-not $ssh -or -not $scp) { Fail 'OpenSSH Client (ssh/scp) topilmadi' }
$utf8 = New-Object System.Text.UTF8Encoding $false

function Get-AppVersion {
  $t = [System.IO.File]::ReadAllText($appJson)
  $v = [regex]::Match($t, '"version"\s*:\s*"(\d+)\.(\d+)\.(\d+)"')
  $c = [regex]::Match($t, '"versionCode"\s*:\s*(\d+)')
  if (-not $v.Success -or -not $c.Success) { Fail "app.json da version/versionCode topilmadi" }
  return @{
    text = $t; major = [int]$v.Groups[1].Value; minor = [int]$v.Groups[2].Value
    patch = [int]$v.Groups[3].Value; code = [int]$c.Groups[1].Value
    name = "$($v.Groups[1].Value).$($v.Groups[2].Value).$($v.Groups[3].Value)"
  }
}

$apkVersion = $null
if (-not $SkipApk) {
  if (-not $SkipBuild) {
    # --- 1) Versiyani oshirish ------------------------------------------------------
    $cur = Get-AppVersion
    if ($Bump -eq 'minor') { $new = "$($cur.major).$($cur.minor + 1).0" }
    else { $new = "$($cur.major).$($cur.minor).$($cur.patch + 1)" }
    $newCode = $cur.code + 1
    Step "Versiya: $($cur.name) ($($cur.code)) -> $new ($newCode)"
    # Faqat BIRINCHI moslik (expo.version va android.versionCode).
    $t = ([regex]'("version"\s*:\s*)"\d+\.\d+\.\d+"').Replace($cur.text, "`${1}`"$new`"", 1)
    $t = ([regex]'("versionCode"\s*:\s*)\d+').Replace($t, "`${1}$newCode", 1)
    [System.IO.File]::WriteAllText($appJson, $t, $utf8)

    # --- 2) APK yig'ish -------------------------------------------------------------
    Step 'APK yig`ilmoqda (scripts\mobile-build.ps1)'
    & powershell -NoProfile -ExecutionPolicy Bypass -File (Join-Path $PSScriptRoot 'mobile-build.ps1')
    if ($LASTEXITCODE -ne 0) {
      [System.IO.File]::WriteAllText($appJson, $cur.text, $utf8)
      Fail "APK yig'ilmadi (kod $LASTEXITCODE) - app.json eski versiyaga qaytarildi"
    }

    # --- 3) Versiyani commit + push ---------------------------------------------------
    Step "git: app.json ($new) commit + push"
    Push-Location $repo
    try {
      & git add -- 'apps/mobile/app.json'
      & git commit -q -m "release(mobile): Android $new (versionCode $newCode)" -- 'apps/mobile/app.json'
      if ($LASTEXITCODE -ne 0) { Write-Host '   commit bo''lmadi - davom etamiz' -ForegroundColor Yellow }
      & git push -q origin main
      if ($LASTEXITCODE -ne 0) { Write-Host '   push bo''lmadi - keyin qo''lda: git push origin main' -ForegroundColor Yellow }
    } finally { Pop-Location }
    $apkVersion = $new
  } else {
    $apkVersion = (Get-AppVersion).name
  }

  $apk = Join-Path $dist 'Clary.apk'
  if (-not (Test-Path $apk)) { Fail "APK topilmadi: $apk" }
  $mb = [math]::Round((Get-Item $apk).Length / 1MB, 1)
  if ($mb -lt 5) { Fail "APK juda kichik ($mb MB)" }

  # --- 4) APK ni serverga yuborish (eski SCP protokoli: -O) ---------------------------
  Step "APK $apkVersion ($mb MB) serverga yuborilmoqda - root paroli (1/2)"
  $tmp = "/tmp/Clary-$apkVersion.apk"
  & $scp.Source -O -o ServerAliveInterval=15 -o ConnectTimeout=20 $apk "${User}@${Server}:$tmp"
  if ($LASTEXITCODE -ne 0) { Fail "scp xato (kod $LASTEXITCODE). Parol? 5-10 daqiqadan keyin qayta: ... -SkipBuild" }
}

# --- 5) Serverda: APK joyiga + deploy (bitta SSH, bitta parol) ---------------------------
$parts = @('set -e')
if (-not $SkipApk) {
  $parts += "mkdir -p $RemoteDir"
  $parts += "mv -f /tmp/Clary-$apkVersion.apk $RemoteDir/Clary-$apkVersion.apk"
  $parts += "cp -f $RemoteDir/Clary-$apkVersion.apk $RemoteDir/Clary.apk"
  $parts += "chmod 644 $RemoteDir/Clary*.apk"
  $parts += "echo APK: $RemoteDir/Clary.apk = $apkVersion; ls -la $RemoteDir/Clary.apk"
}
if (-not $SkipDeploy) {
  $parts += 'cd /opt/clary'
  $parts += 'git fetch -q origin main && git checkout -q main && git pull --ff-only -q origin main'
  $parts += $Remote
}
if ($parts.Count -le 1) { Write-Host 'Bajariladigan ish yo''q.'; exit 0 }
$cmd = $parts -join '; '

Step "Server: $(if (-not $SkipApk) { 'APK joyiga' }) $(if (-not $SkipDeploy) { "+ deploy ($Remote)" }) - root paroli (2/2)"
& $ssh.Source -t "${User}@${Server}" $cmd
if ($LASTEXITCODE -ne 0) { Fail "Serverda xato (kod $LASTEXITCODE) - yuqoridagi qizil qatorni ko'ring" }

Write-Host ''
if (-not $SkipApk) {
  Write-Host "ANDROID: https://clary.uz/download/Clary.apk = $apkVersion (QR shu faylni beradi)" -ForegroundColor Green
  Write-Host '  Telefonda: QR -> yuklab olish -> "Yangilash" (eski 2.1.x ustidan, o''chirish shart emas)' -ForegroundColor Green
}
if (-not $SkipDeploy) {
  Write-Host 'SERVER: deploy tugadi - brauzerda Ctrl+Shift+R' -ForegroundColor Green
}
