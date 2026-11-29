# CLARY Sklad — Windows desktop

Tauri 2 qobig'i. Interfeys serverdan (`https://sklad.clary.uz`) yuklanadi — web deploy
desktop'ga ham darhol yetadi, qobiqni qayta o'rnatish shart emas.

## Nima beradi

- **So'rovsiz chop etish**: chek (58/80 mm, ESC/POS `GS v 0` rasm) va yorliq (TSPL `BITMAP`
  yoki ESC/POS) to'g'ridan Windows printeriga. Kirill, lotin, QR buzilmaydi.
- A4 (nakladnoy, akt sverka) — `--kiosk-printing`: standart printerga oynasiz.
- Google kirishi tizim brauzerida → `/desktop-auth.html` → `clary-sklad://auth-callback`.
- Oyna faqat `sklad.clary.uz` (va `*.sklad.clary.uz`) da; boshqa havolalar brauzerda.

Native buyruqlar (masofaviy sahifaga ACL bilan ochilgan): `list_printers`, `print_raw`,
`open_external`.

## Yig'ish va joylash

```powershell
# Rust + VS Build Tools ("Desktop development with C++") kerak
powershell -ExecutionPolicy Bypass -File scripts\sklad-desktop-release.ps1 -Upload
```

Natija: `https://sklad.clary.uz/download/CLARY-Sklad-setup.exe`
(`scripts/deploy-sklad.sh` web deploy'da `download/` papkasini saqlaydi).

Auto-update va imzo kaliti yo'q — qobiq kamdan-kam o'zgaradi, interfeys esa serverdan.

## Bir martalik sozlash

- Supabase → Authentication → Redirect URLs: `https://sklad.clary.uz/**`
- Ilovada: Sozlamalar → Bu qurilma → Chek printeri: **Desktop ilova** + printer → Saqlash →
  Sinov cheki. Yorliq printeri (Xprinter/TSC) — TSPL, o'lcham (masalan 58×40).
