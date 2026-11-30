// Android build sozlamalari (prebuild --clean dan keyin ham saqlanadi):
//  1) NDK versiyasi gradle xususiyati bilan almashtiriladi:
//       ./gradlew assembleRelease -Pandroid.ndkVersion=27.1.12297006
//     (RN 0.74 shabloni 26.1 ni qattiq yozadi; kompyuterda boshqasi o'rnatilgan bo'lishi mumkin.)
//  2) APK ichidagi native kutubxonalar faqat tanlangan arxitekturalar uchun:
//       -PreactNativeArchitectures=arm64-v8a,armeabi-v7a   (telefonlar; x86 emulyator kerak emas)
//     Busiz tayyor AAR'lar (ML Kit, Hermes, libavif) hamma ABI'ni qo'shib, APK ~2x kattalashadi.
const { withAppBuildGradle, withProjectBuildGradle } = require('expo/config-plugins');

const ABI_MARK = '// clary-sklad: abiFilters';

module.exports = function withNdkOverride(config) {
  config = withProjectBuildGradle(config, (cfg) => {
    cfg.modResults.contents = cfg.modResults.contents.replace(
      /ndkVersion\s*=\s*"([^"]+)"/,
      (_m, v) => `ndkVersion = findProperty('android.ndkVersion') ?: "${v}"`,
    );
    return cfg;
  });
  return withAppBuildGradle(config, (cfg) => {
    if (!cfg.modResults.contents.includes(ABI_MARK)) {
      cfg.modResults.contents = cfg.modResults.contents.replace(
        /defaultConfig\s*\{/,
        (m) =>
          `${m}\n        ${ABI_MARK}\n        ndk { abiFilters(*((findProperty('reactNativeArchitectures') ?: 'armeabi-v7a,arm64-v8a,x86,x86_64').toString().split(','))) }`,
      );
    }
    return cfg;
  });
};
