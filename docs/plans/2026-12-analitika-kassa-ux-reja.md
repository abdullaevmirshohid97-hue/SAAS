# Reja: Analitika (yagona modul), Kassa, Statsionar, Qabulxona, Bemorlar, Ilovalar, Mavzular

Sana: 2026-12-02 · Holat: **kod tayyor (main), deploy kutmoqda** — `scripts/deploy-ux-2026-12.ps1`
Maketlar (namuna ma’lumot bilan): https://claude.ai/artifact/RYrFyrxC7htSE3KD2YdfCn

---

## 0. Hozirgi holat — tekshiruvda topilganlar

### Pul raqamlari bir-biriga mos kelmaydi (eng muhimi)

| Ekran | "Oy" nima | "Foyda" formulasi |
|---|---|---|
| Kassa (`/cashier`) | kalendar oy (1-sanadan) | tushum − rasxot − **hisoblangan** ulush + dorixona foydasi |
| Pul markazi (`/money`) | moliyaviy oy (yopish kuni bo‘yicha) | tushum − rasxot − **to‘langan** maosh |
| Analitika (`/analytics`) | kalendar oy | tushum − rasxot − to‘langan maosh |

Natija: uchta ekranda uchta xil "oylik foyda". Manba: `apps/api/src/modules/cashier/cashier.module.ts:120-341`, `apps/api/src/modules/finance-report/money-center.ts:70-95`.

### Solishtiruvlar noto‘g‘ri asosda
- `previousPeriod()` (`money-center.ts:139`) — oldingi davr = shuncha kun **oldin**. "Shu oy" (01.12–02.12) o‘tgan oyning 01.11–02.11 bilan emas, 29.11–30.11 bilan solishtiriladi.
- `cycleRange()` aslida **oxirgi yopilgan** moliyaviy oyni qaytaradi (joriy, hali yopilmagan oy umuman tanlanmasdi). Yopilgan oy kun soni bo‘yicha solishtirilardi: 11.10–10.11 (31 kun) ↔ 10.09–10.10 — bir kun siljigan. *(Tuzatish: rejaning birinchi nusxasida "kelajak kunlar" deyilgan edi — noto‘g‘ri.)* Endi: "Moliyaviy oy" = joriy sikl bugungacha, "O‘tgan moliyaviy oy" = yopilgan sikl.

### Seyf qoldig‘i ikki joyda ikki xil hisoblanadi
- Kassa kartasi: `safeBalance()` JS'da, inkasatsiyani **izoh matnida "inkasatsiya" so‘zi bor-yo‘qligi** bo‘yicha aniqlaydi, 5 ta sahifasiz so‘rov (1000 qator chegarasi xavfi).
- Pul markazi: `finance_balances_asof` RPC.
- Hozircha MAGNUS'da qatorlar kam, lekin kelajakda ikki raqam ajralib ketadi.

### Kassa ekranida "qachondan qachongacha" yo‘q
- Kartalar butun tarix bo‘yicha qoldiq ko‘rsatadi, davr filtri faqat pastdagi ro‘yxatga ta’sir qiladi.
- "Oxirgi marta seyfga qachon o‘tgan" degan ma’lumot hech qayerda yo‘q.
- Tepada 7 ta tugma + 8–10 ta karta; hech bir amal oldidan "nima bo‘ladi" ko‘rsatilmaydi.

### Analitika
- "Oraliq" tanlanib sanalar to‘liq kiritilmasa, API jimgina **bugungi** ma’lumotni qaytaradi (`presetRange` fallback) — filtr "ishlamayapti" degan taassurot.
- Heatmap yakshanbadan boshlanadi, 0–23 soat (bo‘sh tungi soatlar ham), legend va jami yo‘q.
- Shifokor/xizmatni bosganda alohida sahifaga o‘tadi; kunma-kun bemorlar soni yo‘q.
- Pul markazi, Hisobotlar, Hisobot quruvchi, Analitika — 4 ta alohida menyu bandi, har birida o‘z davr tanlovi.

### Bemorlar daftari (MAGNUS, prod, 2026-12-01)
- ~4.8 ming bemor; telefoni bor — **~30%**; tug‘ilgan sanasi bor — **~7%**.
- Ismi to‘liq bir xil guruhlar — **600+** (hammasi dublikat emas, ko‘rib chiqish kerak).
- Bemor kartasida "Qarzni to‘lash / Pul qaytarish" tugmasi yo‘q.
- `patient_logins` jadvali **prod'da yo‘q** (migratsiya 20260527000140 qo‘llanmagan) → bemor kartasidagi "Login" bloki prod'da ishlamaydi.
- Bemor portali bemorni **telefonning oxirgi 9 raqami** bo‘yicha topadi (`patient-portal.service.ts:688`) — 71% bemorda telefon yo‘q, bo‘lsa ham boshqa odamga tushib qolishi mumkin. Aniq bog‘lash kerak.

### Statsionar va Qabulxona
- Statsionar: 4 ta katta KPI karta + faol bemorlar ro‘yxati + 120px balandlikdagi xona plitkalari; har bemor qatorida 7 ta tugma.
- Qabulxona: katta sarlavha (eyebrow + title + description), 3 ta raqamlangan bo‘lim, xizmatlar katta kartochkalarda, savatchada barcha qo‘shimchalar doim ochiq; pastda to‘liq jurnal.

### Ko‘rinish
- Yuqori panelda 4 tugmali rejim almashtirgich (Light / Ice / Dark / System). Sozlamalar → Ko‘rinishda faqat fon presetlari (5 ta, faqat yorug‘ fonlar).

---

## Fazalar

Har faza oxirida: typecheck + test + commit/push. Migratsiyani o‘zim qo‘llamayman — alohida deploy skripti bilan beraman.
Belgilar: 🟢 faqat web · 🟡 api+web · 🔴 migratsiya bor · 📱 mobil (APK).

### FAZA 1 — Pul mantiqi: bitta davr, bitta formula, bitta manba (asos)
Bu fazasiz keyingi ekranlar yana har xil raqam ko‘rsatadi.

- **1-1 Yagona davr tanlagich** 🟢 — `PeriodPicker`: Bugun · Kecha · 7 kun · Shu oy · O‘tgan oy · Moliyaviy oy · Yil · Oraliq. Tanlangan sanalar doim yozuvda ("01.11.2026 — 30.11.2026"), URL'da saqlanadi. "Oraliq" ikkala sana tanlanmaguncha so‘rov yubormaydi. Kassa, Analitika, Pul, Hisobotlar — hammasi shu komponentda.
- **1-2 Solishtiruv qoidasi** 🟡 — like-for-like: shu oy ↔ o‘tgan oyning shu kunlari; moliyaviy oy ↔ o‘tgan davrning shuncha kuni; bugun ↔ o‘tgan haftaning shu kuni; kelajakdagi kunlar hisobga kirmaydi. Solishtirilgan sanalar ekranda yoziladi. `@clary/utils` period + `money-center.spec.ts` testlari.
- **1-3 Foyda ta’rifi** 🟡 — ikki aniq nom: "Kassa foydasi" (tushum − rasxot − to‘langan maosh) va "Hisoblangan foyda" (… − hisoblangan ulush). Kassa KPI'lari `finance_period_flows`'dan; aralash formula olib tashlanadi. Dorixona foydasi alohida qator.
- **1-4 Qoldiqlar bitta manbadan + "oxirgi harakat"** 🔴 — Kassa kartalari ham `finance_balances_asof`. Yangi RPC `finance_balance_movements(clinic, register, from, to)`: har joy (kassa/seyf/yo‘lda/bank) uchun davr boshi qoldig‘i, kirdi, chiqdi, oxiri; oxirgi kirim/chiqim (sana, summa, kim, sabab). Eski `safeBalance` (izohdan "inkasatsiya" qidirish) o‘chiriladi.
- **1-5 Sverka** 🟡 — unit + pgTAP: bir sana uchun Kassa = Pul = Oylik hisobot. Analitika → Pul tabida "Sverka ✓ / farq bor" belgisi.

### FAZA 2 — Analitika yagona modul
- **2-1 Hub** 🟢 — `/analytics` ichida tablar: Umumiy · Pul · Shifokorlar · Xizmatlar · Hisobotlar · Quruvchi. Bitta davr paneli hamma tabga. `/money`, `/reports`, `/analytics/builder`, `/analytics/doctors`, `/analytics/services` → yangi tablarga yo‘naltiriladi (eski havolalar buzilmaydi). Menyuda bitta "Analitika".
- **2-2 Pul tabi** 🟢 — Pul markazi (Faza 1 raqamlari bilan) + amallar shu yerning o‘zida dialog bilan: inkasatsiya, bankka tushdi, maosh, oyni yopish. Nazorat limitlari kartasi saqlanadi.
- **2-3 Hisobotlar tabi** 🟢 — 1 tugmali katalog (PDF/Excel/Telegram) + Moliyaviy hisobot quruvchi + Grafik quruvchi + Telegram jadvali — hammasi tanlangan davr bilan.
- **2-4 Shifokor paneli** 🟡 — qatorni bosish → o‘ng panel: tushum, ulush, to‘langan maosh, bemorlar, kunlik o‘rtacha, o‘rtacha chek; kunma-kun grafik (qaysi kuni nechta bemor); kunlar jadvali; xizmatlar kesimi; o‘tgan davr bilan farq; Excel/PDF; bemorlar ro‘yxati. API: `GET analytics/doctor/:id` (kunlik qator).
- **2-5 Xizmat paneli** 🟡 — xuddi shunday: kunma-kun soni/summa, kim bajargan, chegirmalar, takroriy bemorlar ulushi. API: `GET analytics/service/:id`.
- **2-6 Heatmap 2.0** 🟡 — Dushanbadan; faqat ish soatlari (bo‘shlari avtomatik qirqiladi); 6 pog‘onali ko‘k palitra + legend; katakda raqam; qator/ustun jami; sarlavhada xulosa "Eng gavjum: Dushanba 11:00–12:00 — 42 bemor"; Bemorlar/Tushum almashtirgich; katak bosilsa — o‘sha soat qabullari. Shifokor panelida ham shu heatmap.
- **2-7 Umumiy tab tozalash** 🟢 — 9 karta → 7 ixcham karta, har birida o‘zgarish foizi; statsionar bloki "hozirgi holat (davrga bog‘liq emas)" deb belgilanadi.

### FAZA 3 — Kassa qayta dizayn
- **3-1 Sarlavha** 🟢 — registr + davr + 2 asosiy tugma (Rasxot qo‘shish, Naqdni seyfga o‘tkazish) + "Boshqa amallar" menyusi (Z-hisobot, naqdsiz pulni olish, vozvrat, depozit qaytarish, tuzatish, Excel).
- **3-2 "Pul hozir qayerda" 4 karta** 🟡 — Kassada / Seyfda / O‘tkazmada (bankka tushmagan) / Bankda. Har birida: summa, davr boshidagi va bugungi qoldiq ("11.11 — 9 380 000 → bugun 27 480 000"), kichik grafik, davrda kirdi/chiqdi, **oxirgi kirim va chiqim (sana · summa · kim)**, eskirish belgisi ("1 kundan beri yig‘ilmoqda", "o‘tkazma 5 kundan beri bankka tushmagan"). Faza 1-4 RPC'siga tayanadi.
- **3-3 Davr kartasi** 🟢 — "Davr: 11.11 — 10.12 · 21 kun o‘tdi": Tushum · Rasxot · Maosh · Kassa foydasi (PIN bilan), o‘tgan davr bilan solishtiruv sanasi bilan, to‘lov usullari bitta chiziqda.
- **3-4 "Nima bo‘ladi" oynasi** 🟢 — har pul amali oldidan: oldin → keyin (Kassada 3 650 000 → 0, Seyfda 27 480 000 → 31 130 000, jami pul o‘zgarmaydi), foydaga ta’siri, jurnalga nima yoziladi, qanday bekor qilinadi. Inkasatsiya, naqdsiz olish, rasxot, vozvrat, tuzatish, depozit qaytarish.
- **3-5 Diqqat qatori + ro‘yxat** 🟢 — ochiq smenalar, dorixona/statsionar qarzi, eskirgan pul — kichik chiplar; pastda tablar: To‘lovlar · Rasxotlar · Seyf harakati · Qarzdorlar.
- **3-6 Kassa auditi davr bilan** 🟡 — `/cashier/audit`: tanlangan davr bo‘yicha (hozir butun tarix) + har bo‘limda "oxirgi harakat" va kunma-kun tarix.

### FAZA 4 — Statsionar ixcham
- **4-1 Sarlavha bitta qatorda** 🟢 — 4 katta karta → bitta chip ("20/32 band · 12 bo‘sh · bugun +3 / −2").
- **4-2 Xonalar xaritasi** 🟢 — 96×66 px plitkalar, har joy uchun nuqta (band/bo‘sh), qavat — qator; xona bosilganda kichik oyna (bemorlar + "Qabul").
- **4-3 Faol bemorlar jadvali** 🟢 — Bemor · Xona/joy · Kun · Shifokor · **Balans** (qarz qizil / depozit yashil) · "Hisob" + "⋯" menyu (7 tugma o‘rniga).
- **4-4 Bemor (stay) sahifasi** 🟢 — chapda yopishqoq xulosa (kun, balans, xona, shifokor), o‘ngda tablar (Xizmatlar · Hisob · Ovqat · Xodimlar · Chiqarish).
- **4-5 Statsionar Kassa/Jurnal/Qarzdorlar** 🟢 — Faza 3 komponentlari qayta ishlatiladi (bir xil ko‘rinish va raqam).

### FAZA 5 — Qabulxona (maket tasdiqlangandan keyin)
- **5-0 Maket tasdig‘i** — yuqoridagi havoladagi "Qabulxona" artboardi.
- **5-1 Yuqori qator** 🟢 — katta sarlavha olib tashlanadi; parallel qabul tablari + F1/F2 + smena bitta ingichka qatorda.
- **5-2 Bemor bloki** 🟢 — qidiruv ("/" bilan fokus) + "Yangi bemor (F4)"; tanlangan bemor bitta chiziqda: yosh, telefon, nechanchi tashrif, oxirgi tashrif, **qarz + "Qarzni shu chekka qo‘shish"**; oxirgi 3 tashrif chip (bosilsa xizmat/shifokor qayta tanlanadi).
- **5-3 Shifokor va xizmatlar** 🟢 — shifokor chiplari (navbatdagi bemorlar soni bilan); xizmatlar ixcham ro‘yxatda (kategoriya tablari, tez-tez ishlatiladiganlar tepada, F3 qidiruv, klaviatura bilan tanlash).
- **5-4 Savatcha va to‘lov** 🟢 — 6 usul 3×2 tugmada, To‘langan/Qarzga, izoh-sug‘urta-dori "Qo‘shimcha" ichida yopiq, "Qabulni yakunlash" Ctrl+Enter.
- **5-5 Jurnal yig‘ilgan** 🟢 — pastda bir qator: "Bugungi qabullar — 34 ta · 4 820 000"; bosilsa ochiladi. Qabul vaqti o‘lchanadi (oldin/keyin solishtirish uchun).

### FAZA 6 — Bemorlar daftari va bemor kabineti
- **6-1 Ma’lumot sifati** 🔴 — dublikat qidiruv (ism + telefon + tug‘ilgan sana, o‘xshashlik bali), **birlashtirish RPC** (tashrif, to‘lov, ledger — append-only qoidasi bilan, statsionar, tahlil, retsept ko‘chadi; arxivga yoziladi, qaytarsa bo‘ladi). MAGNUS'ning 617 guruhi ro‘yxat bilan ko‘rib chiqiladi — avtomatik birlashtirish yo‘q.
- **6-2 Bemor kartasi** 🟢 — tepada balans (qarz / depozit / ortiqcha to‘lov) va tugmalar: Qarzni to‘lash · Pul qaytarish · Depozit · Qabulga yuborish · Ilova akkaunti. Chek/to‘lovlar tarixi.
- **6-3 Daftar ro‘yxati** 🟢 — tez filtrlar: bugun kelganlar · qarzdorlar · statsionarda · telefoni yo‘q · tug‘ilgan sanasi yo‘q; qatorda qarz va oxirgi tashrif.
- **6-4 Bemor akkaunti (qabulxonada)** 🔴 — qabulxonachi email (Gmail) + parol (yoki avto-parol) kiritadi → bemor portal akkaunti yaratiladi va shu `patient_id`ga **aniq bog‘lanadi** (telefon taxminisiz). Kirish varag‘i chop etiladi (QR + login + vaqtinchalik parol). Eski `patient_logins` (Telegram bot) bilan birlashtiriladi yoki uning migratsiyasi qo‘llanadi.
- **6-5 Portal API** 🟡 — email+parol kirish (+ Google, o‘sha Gmail bilan); bog‘langan bemor bo‘yicha: tashriflar, cheklar (QR chek havolasi), xizmatlar, shifokorlar, retseptlar, statsionar, to‘lovlar va qarz, tahlil natijalari, oldindan navbat. Telefon bo‘yicha moslash faqat zaxira sifatida, tasdiq bilan.
- **6-6 Mobil "Mening klinikam"** 📱 — bemor bo‘limida MAGNUS sahifasi: tashrif kunlari taqvimi, cheklar, tahlillar, retseptlar, statsionar, to‘lovlar, navbat olish.

### FAZA 7 — Sozlamalar → Ilovalar (QR)
- **7-1 "Ilovalar" sahifasi** 🟢 — Windows desktop + Android bir joyda (hozir desktop kartasi Klinika sahifasida).
- **7-2 Uchta QR** 🟢 — Xodimlar · Hamshiralar · Bemorlar. "Katta ko‘rsatish" — qabulxonachi bemorga ekranda ko‘rsatadi.
- **7-3 Yuklab olish sahifasi** 🟡 — `clary.uz/ilova?r=bemor&c=<klinika>`: APK yuklash, o‘rnatish yo‘riqnomasi, ilovani ochish havolasi — ilova kerakli rol va klinika bilan ochiladi.
- **7-4 APK joylash** 📱 — `scripts/` ga APK'ni `clary.uz/download/Clary.apk` ga qo‘yuvchi skript + versiya tekshiruvi (desktop exe kabi).

### FAZA 8 — Ko‘rinish rejimlari
- **8-1 Rejim tugmasi tepadan olinadi** 🟢 — Sozlamalar → Ko‘rinish: Tizimga qarab · Har doim yorug‘ · Har doim qorong‘i (+ Ice).
- **8-2 5 ta yangi ko‘zga qulay mavzu** 🟢 — Sepiya (qog‘oz), Yashil choy, Tungi ko‘k (yumshoq qorong‘i), Kechki iliq (ko‘k nur kam), Yuqori kontrast. To‘liq rang to‘plami: fon, karta, matn, tugma, grafiklar, ogohlantirish ranglari.
- **8-3 Tekshiruv** 🟢 — har mavzu barcha asosiy sahifalarda kontrast (AA) bo‘yicha; oldindan ko‘rish kartochkalari.
- **8-4 Saqlash** 🔴 — tanlov xodim akkauntiga (boshqa kompyuterda ham), admin klinika standart mavzusini belgilaydi.

---

## Tavsiya etilgan tartib
1 → 2 → 3 → 4 → 5 → 6 → 7 → 8. Faza 7 va 8 mustaqil — xohlasangiz istalgan payt oldinroq qilinadi (kichik, tez natija).

## Ochiq savollar
1. "Oylik" deganda qaysi biri asosiy: **moliyaviy oy** (yopish kuni bo‘yicha) yoki **kalendar oy**? (Tavsiya: moliyaviy oy asosiy, kalendar oy tanlovda.)
2. Asosiy "foyda" qaysi: kassa foydasi (to‘langan maosh) yoki hisoblangan foyda (ulush)? (Tavsiya: ikkalasi ham, nom bilan; kartada kassa foydasi.)
3. Bemor akkaunti: email + parol + Google — to‘g‘rimi, yoki SMS kod ham kerakmi?
4. Mavzular: TV (Clary Cast) uchun ham alohida ko‘rinish sozlamasi kerakmi?

---

## Bajarildi (2026-12-02)

| Faza | Commit | Migratsiya |
|---|---|---|
| 1 — pul mantiqi | 3e12a48 | 20261202000001_finance_place_movements |
| 2 — Analitika yagona modul | 9da8033 | — |
| 3 — Kassa | 48b5c6e | (1 ga tayanadi) |
| 4 — Statsionar | c934959 | — |
| 5 — Qabulxona | 8ab4e1c | — |
| 6 — Bemorlar + bemor ilovasi | 2c24246 | 20261202000002_portal_patient_links, 20261202000003_merge_patients |
| 7 — Ilovalar QR | fff09a1 | — (Caddy: /download/*.apk) |
| 8 — Mavzular | 314bc0b | — (profiles.theme mavjud ustun) |

Qarorlar: oy = **moliyaviy oy** (asosiy), kalendar oy tanlovda; foyda — ikkalasi ham nomi bilan
(kassa foydasi kartada); bemor va xodim kirishi — **Google** (bemor uchun parol yo‘q).

Deploy: `powershell -ExecutionPolicy Bypass -File D:SAASscriptsdeploy-ux-2026-12.ps1`
APK: EAS build → `scriptsmobile-apk-publish.ps1 -Apk <fayl>`.
