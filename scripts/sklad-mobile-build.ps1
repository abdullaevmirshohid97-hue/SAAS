<#
  CLARY Sklad - Android ilova (APK) ni shu kompyuterda yig'ish (EAS shart emas)
  ----------------------------------------------------------------------------
  Ishlatish (PowerShell, D:\SAAS ichida):
    powershell -ExecutionPolicy Bypass -File scripts\sklad-mobile-build.ps1
    ... -Upload          tayyor APK ni serverga yuklaydi (root paroli so'raladi):
                         https://sklad.clary.uz/download/CLARY-Sklad.apk
    ... -UploadOnly      yig'masdan, dist\CLARY-Sklad.apk ni serverga yuklaydi
    ... -SkipPrebuild    android\ papkasi allaqachon yaratilgan bo'lsa (tezroq)
    ... -Abis "arm64-v8a,armeabi-v7a,x86_64"   emulyatorda sinash uchun (standart: faqat telefonlar)

  Natija: apps\mobile-sklad\dist\CLARY-Sklad-<versiya>.apk  (+ CLARY-Sklad.apk nusxasi)

  Kerak: JDK 17, Android SDK (ANDROID_HOME), NDK (26+), imzo kaliti:
    D:\1997\clary-sklad-android.properties  (storeFile/storePassword/keyAlias/keyPassword)
  Kalit REPODA EMAS. U yo'qolsa yangi APK eskisi ustidan o'rnatilmaydi - zaxira qiling.

  Gradle: RN 0.74 (Expo SDK 51) faqat Gradle 8.x bilan yig'iladi. IDE (VS Code Java /
  Android Studio) "Gradle wrapper'ni yangilash" taklifi uni 9.x ga o'tkazsa build
  "Unresolved reference 'serviceOf'" bilan yiqiladi - skript versiyani o'zi qaytaradi.
#>
param(
  [switch]$Upload,
  [switch]$UploadOnly,
  [switch]$SkipPrebuild,
  [string]$Abis = 'arm64-v8a,armeabi-v7a',
  [string]$KeyProps = 'D:\1997\clary-sklad-android.properties',
  [string]$GradleVersion = '8.8',
  [string]$Server = '72.61.88.214',
  [string]$User = 'root'
)

$ErrorActionPreference = 'Stop'
function Fail([string]$msg) { Write-Host "XATO: $msg" -ForegroundColor Red; exit 1 }
function Step([string]$msg) { Write-Host "`n>> $msg" -ForegroundColor Cyan }

$repo = Split-Path -Parent $PSScriptRoot
$app = Join-Path $repo 'apps\mobile-sklad'
if (-not (Test-Path (Join-Path $app 'app.json'))) { Fail "Topilmadi: $app" }

# Tayyor APK ni serverga yuklash (root paroli so'raladi)
function Send-Apk {
  $apk = Join-Path $app 'dist\CLARY-Sklad.apk'
  if (-not (Test-Path $apk)) { Fail "APK topilmadi: $apk (avval yig'ing: -Upload siz ishga tushiring)" }
  $ssh = Get-Command ssh -ErrorAction SilentlyContinue
  $scp = Get-Command scp -ErrorAction SilentlyContinue
  if (-not $ssh -or -not $scp) { Fail 'OpenSSH Client (ssh/scp) topilmadi' }
  $mb = [math]::Round((Get-Item $apk).Length / 1MB, 1)
  Step "${User}@${Server}:/var/www/sklad/download/ ga yuklanmoqda ($mb MB, root paroli)"
  & $ssh.Source "${User}@${Server}" 'mkdir -p /var/www/sklad/download'
  if ($LASTEXITCODE -ne 0) { Fail 'ssh xato' }
  & $scp.Source -q $apk "${User}@${Server}:/var/www/sklad/download/CLARY-Sklad.apk"
  if ($LASTEXITCODE -ne 0) { Fail "scp xato (kod $LASTEXITCODE)" }
  Write-Host 'Yuklab olish: https://sklad.clary.uz/download/CLARY-Sklad.apk' -ForegroundColor Green
}

if ($UploadOnly) {
  Send-Apk
  exit 0
}

# --- 1) JDK 17 (RN 0.74 / AGP 8 uchun tavsiya etilgan) ------------------------------
Step 'JDK 17 qidirilmoqda'
$jdkCands = @()
if ($env:SKLAD_JDK) { $jdkCands += $env:SKLAD_JDK }
if ($env:GRADLE_USER_HOME) { $jdkCands += Get-ChildItem (Join-Path $env:GRADLE_USER_HOME 'jdks') -Directory -ErrorAction SilentlyContinue | Where-Object { $_.Name -match '17' } | ForEach-Object { $_.FullName } }
$jdkCands += Get-ChildItem 'C:\Program Files\Eclipse Adoptium', 'C:\Program Files\Java', 'C:\Program Files\Microsoft' -Directory -ErrorAction SilentlyContinue | Where-Object { $_.Name -match 'jdk-?17' } | ForEach-Object { $_.FullName }
if ($env:JAVA_HOME) { $jdkCands += $env:JAVA_HOME }
$jdk = $jdkCands | Where-Object { $_ -and (Test-Path (Join-Path $_ 'bin\java.exe')) } | Select-Object -First 1
if (-not $jdk) { Fail 'JDK topilmadi (JAVA_HOME yoki SKLAD_JDK ni JDK 17 ga qarating)' }
$env:JAVA_HOME = $jdk
$env:Path = "$jdk\bin;$env:Path"
Write-Host "   JDK: $jdk"

# --- 2) Android SDK, NDK, build-tools ------------------------------------------------
$sdk = @($env:ANDROID_HOME, $env:ANDROID_SDK_ROOT, (Join-Path $env:LOCALAPPDATA 'Android\Sdk')) | Where-Object { $_ -and (Test-Path $_) } | Select-Object -First 1
if (-not $sdk) { Fail 'Android SDK topilmadi (ANDROID_HOME)' }
$env:ANDROID_HOME = $sdk
$ndks = Get-ChildItem (Join-Path $sdk 'ndk') -Directory -ErrorAction SilentlyContinue | Sort-Object { [version]($_.Name -replace '[^0-9.]', '') } -Descending
$ndk = ($ndks | Where-Object { $_.Name -eq '26.1.10909125' } | Select-Object -First 1)
if (-not $ndk) { $ndk = $ndks | Select-Object -First 1 }
if (-not $ndk) { Fail "NDK topilmadi: $sdk\ndk (sdkmanager `"ndk;26.1.10909125`")" }
$bt = Get-ChildItem (Join-Path $sdk 'build-tools') -Directory -ErrorAction SilentlyContinue | Sort-Object { [version]($_.Name -replace '[^0-9.]', '') } -Descending | Select-Object -First 1
$apksigner = if ($bt) { Join-Path $bt.FullName 'apksigner.bat' } else { $null }
if (-not $apksigner -or -not (Test-Path $apksigner)) { Fail 'apksigner topilmadi (build-tools)' }
Write-Host "   SDK: $sdk  NDK: $($ndk.Name)  build-tools: $($bt.Name)"

# --- 3) Imzo kaliti ------------------------------------------------------------------
if (-not (Test-Path $KeyProps)) { Fail "Imzo sozlamasi topilmadi: $KeyProps" }
$kp = @{}
Get-Content $KeyProps | ForEach-Object { if ($_ -match '^\s*([^#=]+?)\s*=\s*(.*)$') { $kp[$Matches[1]] = $Matches[2] } }
foreach ($k in 'storeFile', 'storePassword', 'keyAlias', 'keyPassword') { if (-not $kp[$k]) { Fail "$KeyProps ichida $k yo'q" } }
if (-not (Test-Path $kp.storeFile)) { Fail "Kalit fayli topilmadi: $($kp.storeFile)" }

# --- 4) Umumiy paket (@clary/utils - shtrix-kod tahlili) -----------------------------
Step '@clary/utils yig`ilmoqda'
Push-Location $repo
try {
  & pnpm --filter '@clary/utils' build | Out-Null
  if ($LASTEXITCODE -ne 0) { Fail '@clary/utils build xato' }
} finally { Pop-Location }

# --- 5) Native loyiha (expo prebuild) -------------------------------------------------
Push-Location $app
try {
  if (-not $SkipPrebuild -or -not (Test-Path 'android\gradlew.bat')) {
    Step 'expo prebuild (android)'
    & npx expo prebuild --platform android --no-install --clean
    if ($LASTEXITCODE -ne 0) { Fail 'expo prebuild xato' }
  }

  # --- 5b) Gradle versiyasi qat'iy (RN 0.74 gradle-plugin Gradle 9 da kompilyatsiya bo'lmaydi)
  $wrapperProps = 'android\gradle\wrapper\gradle-wrapper.properties'
  $wantUrl = "https\://services.gradle.org/distributions/gradle-$GradleVersion-all.zip"
  if (Test-Path $wrapperProps) {
    $lines = @(Get-Content $wrapperProps)
    $cur = @($lines | Where-Object { $_ -match '^distributionUrl=' }) -join ''
    if ($cur -ne "distributionUrl=$wantUrl") {
      Write-Host "   Gradle wrapper o'zgartirilgan ekan ($cur) - $GradleVersion ga qaytarildi" -ForegroundColor Yellow
      $fixed = $lines | ForEach-Object { if ($_ -match '^distributionUrl=') { "distributionUrl=$wantUrl" } else { $_ } }
      Set-Content -Path $wrapperProps -Value $fixed -Encoding ASCII
    }
  }

  # --- 6) Gradle: release APK ---------------------------------------------------------
  Step "Gradle $GradleVersion assembleRelease ($Abis) - birinchi marta 10-20 daqiqa"
  $env:NODE_ENV = 'production'
  Push-Location 'android'
  try {
    & .\gradlew.bat assembleRelease "-PreactNativeArchitectures=$Abis" "-Pandroid.ndkVersion=$($ndk.Name)" --no-daemon --console=plain
    if ($LASTEXITCODE -ne 0) { Fail "Gradle build xato (kod $LASTEXITCODE)" }
  } finally { Pop-Location }

  $unsigned = Join-Path $app 'android\app\build\outputs\apk\release\app-release.apk'
  if (-not (Test-Path $unsigned)) { Fail "APK topilmadi: $unsigned" }

  # --- 7) Imzolash (o'z kalitimiz) ----------------------------------------------------
  Step 'APK imzolanmoqda'
  $version = (Get-Content 'app.json' -Raw | ConvertFrom-Json).expo.version
  New-Item -ItemType Directory -Force 'dist' | Out-Null
  $out = Join-Path $app "dist\CLARY-Sklad-$version.apk"
  $env:CLARY_SKLAD_KS_PASS = $kp.storePassword
  $env:CLARY_SKLAD_KEY_PASS = $kp.keyPassword
  & $apksigner sign --ks $kp.storeFile --ks-key-alias $kp.keyAlias --ks-pass env:CLARY_SKLAD_KS_PASS --key-pass env:CLARY_SKLAD_KEY_PASS --out $out $unsigned
  if ($LASTEXITCODE -ne 0) { Fail 'apksigner sign xato' }
  & $apksigner verify $out
  if ($LASTEXITCODE -ne 0) { Fail 'apksigner verify xato' }
  Remove-Item Env:\CLARY_SKLAD_KS_PASS, Env:\CLARY_SKLAD_KEY_PASS -ErrorAction SilentlyContinue
  Copy-Item -Force $out (Join-Path $app 'dist\CLARY-Sklad.apk')
  $mb = [math]::Round((Get-Item $out).Length / 1MB, 1)
  Write-Host "TAYYOR: $out ($mb MB)" -ForegroundColor Green
} finally { Pop-Location }

# --- 8) Serverga yuklash (ixtiyoriy) ---------------------------------------------------
if ($Upload) {
  Send-Apk
} else {
  Write-Host "Serverga yuklash: ... -UploadOnly (yoki faylni telefonga to'g'ridan-to'g'ri yuboring)" -ForegroundColor DarkGray
}
