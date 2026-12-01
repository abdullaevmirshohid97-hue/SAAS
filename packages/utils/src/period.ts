// =============================================================================
// YOPISH DAVRI (moliyaviy sikl) — veb va API uchun YAGONA matematika
// =============================================================================
// Klinika oyni kalendar bo'yicha emas, masalan har oyning 10-sanasida yopadi.
// Unda davr = o'tgan oyning 11-sanasidan shu oyning 10-sanasigacha.
//
// NEGA `Date` EMAS, SATR: API Asia/Tashkent bo'yicha "bugun" ni satr sifatida
// hisoblaydi, brauzer esa mahalliy vaqt zonasida ishlaydi. `Date` obyektini
// ikki tomonga uzatsak, server yarim kechadan keyin boshqa kunni ko'rsatib,
// veb va Telegram bot BIR XIL tugma uchun turli davr chiqarardi. Shuning
// uchun kirish ham, chiqish ham YYYY-MM-DD satri va hisob sof butun sonlarda.
// =============================================================================

/** Yopish kuni 1..28 oralig'ida bo'ladi — 29/30/31 har oyda mavjud emas. */
export const MIN_CLOSING_DAY = 1;
export const MAX_CLOSING_DAY = 28;
export const DEFAULT_CLOSING_DAY = 10;

export function clampClosingDay(day: unknown): number {
  const n = Math.trunc(Number(day));
  if (!Number.isFinite(n)) return DEFAULT_CLOSING_DAY;
  return Math.min(MAX_CLOSING_DAY, Math.max(MIN_CLOSING_DAY, n));
}

/** (yil, oy-indeksi, kun) → YYYY-MM-DD. Oy indeksi manfiy yoki >11 bo'lsa normallashadi. */
function ymd(year: number, monthIndex: number, day: number): string {
  const y = year + Math.floor(monthIndex / 12);
  const m = ((monthIndex % 12) + 12) % 12;
  return `${String(y).padStart(4, '0')}-${String(m + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

/** Oydagi kunlar soni (kabisa yili hisobga olinadi). */
function daysInMonth(year: number, monthIndex: number): number {
  const y = year + Math.floor(monthIndex / 12);
  const m = ((monthIndex % 12) + 12) % 12;
  return new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
}

/** Davr oxiri: yopish kuni, lekin oy qisqa bo'lsa — oyning oxirgi kuni. */
function periodEnd(year: number, monthIndex: number, d: number): string {
  return ymd(year, monthIndex, Math.min(d, daysInMonth(year, monthIndex)));
}

/** YYYY-MM-DD dan keyingi kun. */
function nextDay(iso: string): string {
  const t = new Date(`${iso}T00:00:00Z`);
  t.setUTCDate(t.getUTCDate() + 1);
  return t.toISOString().slice(0, 10);
}

/**
 * Yopish kuni `d` bo'lgan, `endMonth` oyida tugaydigan sikl.
 *
 * ⚠️ `from` ATAYLAB "oldingi davr oxiri + 1 kun" sifatida hisoblanadi, "d+1"
 * emas. Yopish kuni 28 bo'lsa "d+1" fevral uchun 29-sanani berardi — 2026 da
 * bunday sana YO'Q. U sana regex tekshiruvidan (`^\d{4}-\d{2}-\d{2}$`) bemalol
 * o'tib ketardi va bazaga yaroqsiz qiymat bo'lib tushardi. Fevral 28 da
 * tugagan bo'lsa, keyingi davr 1-martdan boshlanadi.
 */
function cycleForEndMonth(year: number, endMonth: number, d: number): { from: string; to: string } {
  return {
    from: nextDay(periodEnd(year, endMonth - 1, d)),
    to: periodEnd(year, endMonth, d),
  };
}

/**
 * Sikl qaysi oyda tugashini aniqlaydi (0-indeks, yil `year` ga nisbatan).
 * Bugun yopish kunidan KEYIN bo'lsa sikl shu oyda tugagan; aks holda (yopish
 * kunining o'zida ham) hali oldingi sikl davom etyapti.
 */
function endMonthFor(refIso: string, d: number): { year: number; endMonth: number } {
  const year = Number(refIso.slice(0, 4));
  const month = Number(refIso.slice(5, 7)) - 1; // 0-indeks
  const day = Number(refIso.slice(8, 10));
  return { year, endMonth: day > d ? month : month - 1 };
}

/**
 * Berilgan sanani o'z ichiga olgan yopish davri.
 *
 * Misol (closingDay = 10):
 *   2026-09-18 → 2026-08-11 … 2026-09-10   (10-sana o'tgan, joriy sikl shu)
 *   2026-09-05 → 2026-07-11 … 2026-08-10   (10-sana hali kelmagan)
 */
export function cycleRange(closingDay: number, refIso: string): { from: string; to: string } {
  const d = clampClosingDay(closingDay);
  const { year, endMonth } = endMonthFor(refIso, d);
  return cycleForEndMonth(year, endMonth, d);
}

/**
 * Joriy sikldan bir davr oldingisi.
 *
 * Oy indeksi to'g'ridan-to'g'ri bittaga siljitiladi. "Joriy sikl boshidan bir
 * kun oldingi sanani olib, `cycleRange` ni qayta chaqirish" yo'li NOTO'G'RI
 * bo'lardi: o'sha sana aynan yopish kuniga tushadi va yuqoridagi qoida
 * bo'yicha yana bir davr orqaga sirg'alib ketardi.
 */
export function prevCycleRange(closingDay: number, refIso: string): { from: string; to: string } {
  const d = clampClosingDay(closingDay);
  const { year, endMonth } = endMonthFor(refIso, d);
  return cycleForEndMonth(year, endMonth - 1, d);
}

// =============================================================================
// DAVR TANLAGICH + SOLISHTIRUV (UX reja 1-1 / 1-2, 2026-12)
// =============================================================================
// Hamma ekran (Kassa, Analitika, Pul, Hisobotlar) BIR XIL presetlardan va BIR
// XIL solishtiruv qoidasidan foydalanadi. Solishtiruv "like-for-like":
//   • bitta kun        → o'tgan haftaning shu kuni (dushanba ↔ dushanba)
//   • shu oy (1→bugun) → o'tgan oyning xuddi shu kunlari
//   • to'liq oy        → to'liq o'tgan oy
//   • joriy moliyaviy oy (sikl boshi→bugun) → o'tgan siklning shuncha kuni
//   • yopilgan moliyaviy oy → undan oldingi yopilgan sikl
//   • yil boshidan     → o'tgan yilning shu sanalari
//   • boshqa (7 kun, oraliq) → oldingi teng uzunlikdagi oraliq
// Ilgari oldingi davr har doim "shuncha kun orqaga" edi: "shu oy" (01–02.12)
// 29–30.11 bilan solishtirilardi — foiz ma'nosiz chiqardi.
// =============================================================================

export type PeriodPreset =
  | 'today'
  | 'yesterday'
  | 'week'
  | 'month'
  | 'prev_month'
  | 'cycle_current'
  | 'cycle'
  | 'year'
  | 'custom';

export type IsoRange = { from: string; to: string };

const DAY_MS = 86_400_000;

/** YYYY-MM-DD + n kun. */
export function addDaysIso(iso: string, n: number): string {
  const t = Date.parse(`${iso}T00:00:00Z`) + n * DAY_MS;
  return new Date(t).toISOString().slice(0, 10);
}

/** Ikki sana orasidagi kunlar soni (to − from), butun son. */
export function daysBetweenIso(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY_MS);
}

/** YYYY-MM-DD + n oy; kun yangi oyda bo'lmasa — oyning oxirgi kuni (31.03 − 1 oy = 28/29.02). */
export function addMonthsIso(iso: string, n: number): string {
  const y = Number(iso.slice(0, 4));
  const m = Number(iso.slice(5, 7)) - 1 + n;
  const d = Number(iso.slice(8, 10));
  return ymd(y, m, Math.min(d, daysInMonth(y, m)));
}

function isLastDayOfMonth(iso: string): boolean {
  return addDaysIso(iso, 1).slice(8, 10) === '01';
}

/**
 * Joriy (hali yopilmagan) moliyaviy oy: oxirgi yopilgan sikldan keyingi kundan
 * bugungacha. Yopish kunining o'zida — o'sha kun ham joriy siklning oxirgi kuni.
 */
export function currentCycleToDate(closingDay: number, todayIso: string): IsoRange {
  const last = cycleRange(closingDay, todayIso);
  return { from: nextDay(last.to), to: todayIso };
}

/** Preset → aniq sanalar (bugun Toshkent bo'yicha YYYY-MM-DD beriladi). */
export function presetToRange(
  preset: Exclude<PeriodPreset, 'custom'>,
  todayIso: string,
  closingDay: number = DEFAULT_CLOSING_DAY,
): IsoRange {
  switch (preset) {
    case 'today':
      return { from: todayIso, to: todayIso };
    case 'yesterday': {
      const y = addDaysIso(todayIso, -1);
      return { from: y, to: y };
    }
    case 'week':
      return { from: addDaysIso(todayIso, -6), to: todayIso };
    case 'month':
      return { from: `${todayIso.slice(0, 8)}01`, to: todayIso };
    case 'prev_month': {
      const first = addMonthsIso(`${todayIso.slice(0, 8)}01`, -1);
      return { from: first, to: addDaysIso(`${todayIso.slice(0, 8)}01`, -1) };
    }
    case 'cycle_current':
      return currentCycleToDate(closingDay, todayIso);
    case 'cycle':
      return cycleRange(closingDay, todayIso);
    case 'year':
      return { from: `${todayIso.slice(0, 4)}-01-01`, to: todayIso };
  }
}

/**
 * Solishtiriladigan davr. `preset` berilmasa sanalarning o'zidan taxmin qilinadi
 * (API'ga faqat from/to kelganda): bitta kun → −7 kun; 1-sanadan boshlangan
 * oy ichidagi oraliq → o'tgan oyning shu kunlari; aks holda oldingi teng oraliq.
 */
export function comparisonRange(
  range: IsoRange,
  preset?: PeriodPreset,
  closingDay: number = DEFAULT_CLOSING_DAY,
): IsoRange {
  const { from, to } = range;
  const span = daysBetweenIso(from, to);
  const equalBefore = (): IsoRange => ({
    from: addDaysIso(from, -(span + 1)),
    to: addDaysIso(from, -1),
  });
  const shiftMonth = (): IsoRange => {
    const pFrom = addMonthsIso(from, -1);
    // To'liq kalendar oy ↔ to'liq o'tgan oy (30.11 ↔ 31.10).
    if (from.slice(8, 10) === '01' && isLastDayOfMonth(to)) {
      return { from: pFrom, to: addDaysIso(from, -1) };
    }
    const pTo = addMonthsIso(to, -1);
    return { from: pFrom, to: pTo < pFrom ? pFrom : pTo };
  };

  switch (preset) {
    case 'today':
    case 'yesterday':
      return { from: addDaysIso(from, -7), to: addDaysIso(to, -7) };
    case 'week':
    case 'custom':
      return span === 0 ? { from: addDaysIso(from, -7), to: addDaysIso(to, -7) } : equalBefore();
    case 'month':
    case 'prev_month':
      return shiftMonth();
    case 'cycle_current': {
      // `from` — sikl boshi; cycleRange(from) aynan undan oldingi (yopilgan) sikl.
      // O'tgan sikl boshi + xuddi shuncha o'tgan kun (o'tgan sikl oxiridan oshmaydi).
      const prev = cycleRange(closingDay, from);
      const pTo = addDaysIso(prev.from, span);
      return { from: prev.from, to: pTo > prev.to ? prev.to : pTo };
    }
    case 'cycle':
      // Yopilgan sikl ↔ undan oldingi yopilgan sikl.
      return cycleRange(closingDay, from);
    case 'year':
      return { from: addMonthsIso(from, -12), to: addMonthsIso(to, -12) };
    default:
      if (span === 0) return { from: addDaysIso(from, -7), to: addDaysIso(to, -7) };
      if (from.slice(8, 10) === '01' && span <= 30) return shiftMonth();
      return equalBefore();
  }
}

/** 2026-11-01 → "01.11.2026". */
export function fmtIsoDay(iso: string): string {
  return `${iso.slice(8, 10)}.${iso.slice(5, 7)}.${iso.slice(0, 4)}`;
}

/** Davr yozuvi: "01.11.2026" yoki "01.11 — 30.11.2026" yoki "11.12.2025 — 10.01.2026". */
export function fmtIsoRange(r: IsoRange): string {
  if (r.from === r.to) return fmtIsoDay(r.from);
  if (r.from.slice(0, 4) === r.to.slice(0, 4)) {
    return `${r.from.slice(8, 10)}.${r.from.slice(5, 7)} — ${fmtIsoDay(r.to)}`;
  }
  return `${fmtIsoDay(r.from)} — ${fmtIsoDay(r.to)}`;
}
