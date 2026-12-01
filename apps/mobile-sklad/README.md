# CLARY Sklad — Android ilova

Ombor xodimi uchun telefon ilovasi: kamera skaneri, **tovar suratlari**, kirim /
inventarizatsiya / ko‘chirish / chiqim, oflayn ishlash. Server — `sklad.clary.uz`
(Sklad API 2.1), kirish — CLARY akkaunti (email+parol yoki Google).

## Suratlar qanday saqlanadi

| Qayerda           | Nima                                                                           |
| ----------------- | ------------------------------------------------------------------------------ |
| **Server**        | Asosiy nusxa: `SKLAD_MEDIA_DIR/<kompaniya>/<aa>/<sha256>.jpg` (+ kichik nusxa) |
| **Har telefonda** | Kesh: `documentDirectory/media/<sha256>.img` — internetsiz ko‘rinadi           |

- Fayl nomi = mazmun xeshi (sha256): surat o‘zgarmaydi → kesh hech qachon eskirmaydi,
  bir xil surat ikki marta yuklanmaydi (server ham, telefon ham).
- Kamerada olingan surat telefonda kichraytiriladi (1600 px + 400 px), **navbatga**
  yoziladi va internet bo‘lganda o‘zi yuboriladi; yuborilgach shu fayl keshga ko‘chadi.
- Joy chegarasi (standart 1 GB) — oshsa eng uzoq ochilmaganlari o‘chadi (serverda qoladi).
- **Oflayn katalog** (Ko‘proq → Oflayn va xotira): mahsulotlar + suratlar oldindan
  yuklanadi; Wi-Fi’da 12 soatda bir marta avtomatik yangilanadi.

## Oflayn kirim

Kirim/inventarizatsiya qoralamasi telefonda avtomatik saqlanadi. Internet bo‘lmasa
hujjat navbatga tushadi (`idempotency_key` bilan) — qayta yuborilganda server ikkinchi
hujjat yaratmaydi.

## APK yig‘ish (Windows, EAS shart emas)

```powershell
powershell -ExecutionPolicy Bypass -File scripts\sklad-mobile-build.ps1          # yig'ish
powershell -ExecutionPolicy Bypass -File scripts\sklad-mobile-build.ps1 -UploadOnly  # tayyor APK -> server
powershell -ExecutionPolicy Bypass -File scripts\sklad-mobile-build.ps1 -SkipPrebuild -Upload  # yig'ish + server
```

Gradle **8.8** (RN 0.74 / Expo SDK 51). VS Code Java yoki Android Studio "Gradle wrapper'ni
yangilash" taklifiga rozi bo'lmang — 9.x da build `Unresolved reference 'serviceOf'` bilan
yiqiladi. Skript `android/gradle/wrapper/gradle-wrapper.properties` ni har safar 8.8 ga qaytaradi.

Kerak: JDK 17, Android SDK + NDK, imzo kaliti `D:\1997\clary-sklad-android.properties`
(repoda emas). Natija: `apps/mobile-sklad/dist/CLARY-Sklad-<versiya>.apk`.
Yuklab olish havolasi: `https://sklad.clary.uz/download/CLARY-Sklad.apk`
(veb: Sozlamalar → Ilovalar — QR kod bilan).

Yangi versiya: `app.json` → `expo.version` va `android.versionCode` (+1) ni oshiring.

## Lokal sinov (emulyator)

```bash
cd apps/api && ./node_modules/.bin/tsc -p tsconfig.json --outDir dist-dev
SKLAD_DEV_PG_URL=postgresql://postgres@127.0.0.1:55432/postgres SKLAD_DEV_SEED=1 \
  node dist-dev/modules/warehouse/testing/dev-server.js
```

Ilovada: kirish ekranidagi logotipni **uzoq bosing** → Server: `http://10.0.2.2:4100`
(API va Auth). Kirish: `owner@demo.uz` / `demo1234`.

## Texnik

Expo SDK 51 (RN 0.74, monorepodagi `apps/mobile` bilan bir xil), expo-router,
expo-camera (skaner + kamera), expo-image, expo-image-manipulator, expo-file-system,
React Query. Native kod `expo prebuild` bilan yaratiladi (`android/` gitda emas).
