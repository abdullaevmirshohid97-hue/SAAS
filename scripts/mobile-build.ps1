<#
  CLARY - asosiy Android ilova (xodim / hamshira / bemor) APK ni SHU KOMPYUTERDA yig'ish
  ----------------------------------------------------------------------------------
  (EAS shart emas. Sklad ilovasi bilan bir xil usul: scripts/sklad-mobile-build.ps1)

  Ishlatish (PowerShell, D:\SAAS ichida):
    powershell -ExecutionPolicy Bypass -File scripts\mobile-build.ps1
    ... -Upload         tayyor APK ni clary.uz ga joylaydi (scripts\mobile-apk-publish.ps1, root paroli)
    ... -SkipPrebuild   android\ papkasi allaqachon yaratilgan bo'lsa (tezroq)
    ... -Abis "arm64-v8a,armeabi-v7a,x86_64"   emulyator uchun (standart: faqat telefonlar)

  Natija: apps\mobile\dist\Clary-<versiya>.apk (+ Clary.apk nusxasi)

  Kerak: JDK 17, Android SDK (ANDROID_HOME), NDK (26+), imzo kaliti (.properties:
  storeFile/storePassword/keyAlias/keyPassword). Standart: D:\1997\clary-mobile-android.properties,
  u bo'lmasa Sklad kaliti (D:\1997\clary-sklad-android.properties) — bitta tuzuvchi kaliti.
  DIQQAT: EAS orqali o'rnatilgan eski Clary ilovasi boshqa kalit bilan imzolangan bo'lishi
  mumkin — u holda telefonda avval eskisini o'chirib, keyin o'rnatiladi (bir marta).

  Muhit (EXPO_PUBLIC_*) eas.json "preview" profilidan olinadi — prod API va Supabase.
#>
param(
  [switch]$Upload,
  [switch]$SkipPrebuild,
  [string]$Abis = 'arm64-v8a,armeabi-v7a',
  [string]$KeyProps = '',
  [string]$GradleVersion = '8.8'
)

$ErrorActionPreference = 'Stop'
function Fail([string]$msg) { Write-Host "XATO: $msg" -ForegroundColor Red; exit 1 }
function Step([string]$msg) { Write-Host "`n>> $msg" -ForegroundColor Cyan }

$repo = Split-Path -Parent $PSScriptRoot
$app = Join-Path $repo 'apps\mobile'
if (-not (Test-Path (Join-Path $app 'app.json'))) { Fail "Topilmadi: $app" }

# --- 0) Imzo sozlamasi -----------------------------------------------------------------
if (-not $KeyProps) {
  $own = 'D:\1997\clary-mobile-android.properties'
  $sklad = 'D:\1997\clary-sklad-android.properties'
  if (Test-Path $own) { $KeyProps = $own }
  elseif (Test-Path $sklad) {
    $KeyProps = $sklad
    Write-Host "   Imzo: Sklad kaliti ishlatiladi ($sklad) — alohida kalit kerak bo'lsa $own yarating" -ForegroundColor DarkGray
  } else { Fail "Imzo sozlamasi topilmadi: $own (yoki $sklad)" }
}

# --- 1) JDK 17 -------------------------------------------------------------------------
Step 'JDK 17 qidirilmoqda'
$jdkCands = @()
if ($env:CLARY_JDK) { $jdkCands += $env:CLARY_JDK }
if ($env:SKLAD_JDK) { $jdkCands += $env:SKLAD_JDK }
if ($env:GRADLE_USER_HOME) { $jdkCands += Get-ChildItem (Join-Path $env:GRADLE_USER_HOME 'jdks') -Directory -ErrorAction SilentlyContinue | Where-Object { $_.Name -match '17' } | ForEach-Object { $_.FullName } }
$jdkCands += Get-ChildItem 'C:\Program Files\Eclipse Adoptium', 'C:\Program Files\Java', 'C:\Program Files\Microsoft' -Directory -ErrorAction SilentlyContinue | Where-Object { $_.Name -match 'jdk-?17' } | ForEach-Object { $_.FullName }
if ($env:JAVA_HOME) { $jdkCands += $env:JAVA_HOME }
$jdk = $jdkCands | Where-Object { $_ -and (Test-Path (Join-Path $_ 'bin\java.exe')) } | Select-Object -First 1
if (-not $jdk) { Fail 'JDK topilmadi (JAVA_HOME yoki CLARY_JDK ni JDK 17 ga qarating)' }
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
$kp = @{}
Get-Content $KeyProps | ForEach-Object { if ($_ -match '^\s*([^#=]+?)\s*=\s*(.*)$') { $kp[$Matches[1]] = $Matches[2] } }
foreach ($k in 'storeFile', 'storePassword', 'keyAlias', 'keyPassword') { if (-not $kp[$k]) { Fail "$KeyProps ichida $k yo'q" } }
if (-not (Test-Path $kp.storeFile)) { Fail "Kalit fayli topilmadi: $($kp.storeFile)" }

# --- 4) Muhit: eas.json "preview" profili (prod API + Supabase) -----------------------
Step 'Muhit (eas.json preview)'
$eas = Get-Content (Join-Path $app 'eas.json') -Raw | ConvertFrom-Json
$envObj = $eas.build.preview.env
foreach ($p in $envObj.PSObject.Properties) {
  Set-Item -Path "Env:$($p.Name)" -Value $p.Value
  Write-Host "   $($p.Name) = $(if ($p.Name -match 'KEY') { '***' } else { $p.Value })"
}
if (-not $env:EXPO_PUBLIC_SUPABASE_URL -or -not $env:EXPO_PUBLIC_API_URL) { Fail 'eas.json preview env to''liq emas' }

# --- 5) Umumiy paketlar ------------------------------------------------------------------
Step '@clary/utils yig`ilmoqda'
Push-Location $repo
try {
  & pnpm --filter '@clary/utils' build | Out-Null
  if ($LASTEXITCODE -ne 0) { Fail '@clary/utils build xato' }
} finally { Pop-Location }

Push-Location $app
try {
  # --- 6) Native loyiha (expo prebuild) -----------------------------------------------
  if (-not $SkipPrebuild -or -not (Test-Path 'android\gradlew.bat')) {
    Step 'expo prebuild (android)'
    & npx expo prebuild --platform android --no-install --clean
    if ($LASTEXITCODE -ne 0) { Fail 'expo prebuild xato' }
  }

  # --- 6b) Gradle versiyasi qat'iy (RN 0.74 gradle-plugin Gradle 9 da kompilyatsiya bo'lmaydi)
  $wrapperProps = 'android\gradle\wrapper\gradle-wrapper.properties'
  $wantUrl = "https\://services.gradle.org/distributions/gradle-$GradleVersion-all.zip"
  if (Test-Path $wrapperProps) {
    $lines = @(Get-Content $wrapperProps)
    $cur = @($lines | Where-Object { $_ -match '^distributionUrl=' }) -join ''
    if ($cur -ne "distributionUrl=$wantUrl") {
      Write-Host "   Gradle wrapper ($cur) -> $GradleVersion" -ForegroundColor Yellow
      $fixed = $lines | ForEach-Object { if ($_ -match '^distributionUrl=') { "distributionUrl=$wantUrl" } else { $_ } }
      Set-Content -Path $wrapperProps -Value $fixed -Encoding ASCII
    }
  }

  # --- 7) Gradle: release APK ---------------------------------------------------------
  Step "Gradle $GradleVersion assembleRelease ($Abis) - birinchi marta 10-20 daqiqa"
  $env:NODE_ENV = 'production'
  Push-Location 'android'
  try {
    & .\gradlew.bat assembleRelease "-PreactNativeArchitectures=$Abis" "-Pandroid.ndkVersion=$($ndk.Name)" --no-daemon --console=plain
    if ($LASTEXITCODE -ne 0) { Fail "Gradle build xato (kod $LASTEXITCODE)" }
  } finally { Pop-Location }

  $unsigned = Join-Path $app 'android\app\build\outputs\apk\release\app-release.apk'
  if (-not (Test-Path $unsigned)) { Fail "APK topilmadi: $unsigned" }

  # --- 8) Imzolash -----------------------------------------------------------------------
  Step 'APK imzolanmoqda'
  $version = (Get-Content 'app.json' -Raw | ConvertFrom-Json).expo.version
  New-Item -ItemType Directory -Force 'dist' | Out-Null
  $out = Join-Path $app "dist\Clary-$version.apk"
  $env:CLARY_KS_PASS = $kp.storePassword
  $env:CLARY_KEY_PASS = $kp.keyPassword
  & $apksigner sign --ks $kp.storeFile --ks-key-alias $kp.keyAlias --ks-pass env:CLARY_KS_PASS --key-pass env:CLARY_KEY_PASS --out $out $unsigned
  if ($LASTEXITCODE -ne 0) { Fail 'apksigner sign xato' }
  & $apksigner verify $out
  if ($LASTEXITCODE -ne 0) { Fail 'apksigner verify xato' }
  Remove-Item Env:\CLARY_KS_PASS, Env:\CLARY_KEY_PASS -ErrorAction SilentlyContinue
  Copy-Item -Force $out (Join-Path $app 'dist\Clary.apk')
  $mb = [math]::Round((Get-Item $out).Length / 1MB, 1)
  Write-Host "TAYYOR: $out ($mb MB)" -ForegroundColor Green
} finally { Pop-Location }

# --- 9) clary.uz ga joylash (ixtiyoriy) -----------------------------------------------
if ($Upload) {
  & (Join-Path $PSScriptRoot 'mobile-apk-publish.ps1') -Apk (Join-Path $app 'dist\Clary.apk')
} else {
  Write-Host "clary.uz ga joylash: powershell -ExecutionPolicy Bypass -File scripts\mobile-apk-publish.ps1 -Apk apps\mobile\dist\Clary.apk" -ForegroundColor DarkGray
}
