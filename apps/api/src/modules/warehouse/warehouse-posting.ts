// =============================================================================
// CLARY Sklad — o'tkazish (posting) matematikasi. SOF funksiyalar, testlanadi.
// =============================================================================
// Oracle Inventory tamoyillari:
//   • Har amal — hujjat → o'tkazish → O'ZGARMAS jurnal (stock_ledger).
//   • Qoldiq (stock_onhand) jurnaldan triggerda hisoblanadi — bu fayldagi
//     applyMovement() o'sha trigger formulasining aynan nusxasi (testda solishtiriladi).
//   • Tannarx — harakatlanuvchi o'rtacha (moving weighted average). Chiqimda
//     tannarx O'SHA PAYTDA muzlatiladi (jurnal qatorida) — foyda hisoboti keyin
//     "siljimaydi".
// =============================================================================

/** Miqdor (3 xona), tannarx (4 xona), pul (2 xona) — NUMERIC ustunlari bilan bir xil. */
export const q3 = (n: number) => Math.round(n * 1000) / 1000;
export const c4 = (n: number) => Math.round(n * 10000) / 10000;
export const m2 = (n: number) => Math.round(n * 100) / 100;
const EPS = 1e-9;

export const INBOUND_TYPES = new Set([
  'opening',
  'receipt',
  'transfer_in',
  'return_in',
  'adjustment',
  'adjustment_in',
  'reversal_in',
]);

export const LEDGER_TYPES = [
  'opening',
  'receipt',
  'issue',
  'transfer_in',
  'transfer_out',
  'adjustment',
  'adjustment_in',
  'adjustment_out',
  'return_in',
  'return_out',
  'sale',
  'reversal_in',
  'reversal_out',
] as const;

export function movementSign(type: string): 1 | -1 {
  return INBOUND_TYPES.has(type) ? 1 : -1;
}

export type OnhandState = { qty: number; avg: number };

/**
 * Bitta jurnal qatorining qoldiqqa ta'siri (DB trigger `stock_ledger_apply` bilan bir xil):
 *   kirim:  avg' = (qty·avg + q·c) / (qty + q)
 *   chiqim: avg' = (qty·avg − q·c) / (qty − q)   (c = avg bo'lsa avg o'zgarmaydi;
 *           storno kirimni o'sha narxda olib tashlaydi). qty' = 0 bo'lsa avg saqlanadi.
 */
export function applyMovement(
  s: OnhandState,
  type: string,
  q: number,
  unitCost: number,
): OnhandState {
  if (movementSign(type) > 0) {
    const nq = s.qty + q;
    const na = nq > EPS ? (s.qty * s.avg + q * unitCost) / nq : s.avg;
    return { qty: q3(nq), avg: Math.max(0, c4(na)) };
  }
  const nq = s.qty - q;
  if (nq < -EPS) throw new Error('INSUFFICIENT_STOCK');
  const na = nq > EPS ? (s.qty * s.avg - q * unitCost) / nq : s.avg;
  return { qty: q3(Math.max(0, nq)), avg: Math.max(0, c4(na)) };
}

// -----------------------------------------------------------------------------
// Partiya (lot) — FEFO: muddati eng yaqin birinchi chiqadi
// -----------------------------------------------------------------------------
export type LotStock = { lot_id: string; qty: number; expiry_date: string | null };

export function allocateFefo(
  lots: LotStock[],
  need: number,
  opts: { today: string; allowExpired?: boolean } = { today: '9999-12-31' },
): { alloc: Array<{ lot_id: string; qty: number }>; short: number; expiredSkipped: number } {
  const sorted = [...lots]
    .filter((l) => l.qty > EPS)
    .sort((a, b) => (a.expiry_date ?? '9999-12-31').localeCompare(b.expiry_date ?? '9999-12-31'));
  let left = need;
  let expiredSkipped = 0;
  const alloc: Array<{ lot_id: string; qty: number }> = [];
  for (const l of sorted) {
    if (left <= EPS) break;
    const expired = l.expiry_date !== null && l.expiry_date < opts.today;
    if (expired && !opts.allowExpired) {
      expiredSkipped = q3(expiredSkipped + l.qty);
      continue;
    }
    const take = Math.min(l.qty, left);
    alloc.push({ lot_id: l.lot_id, qty: q3(take) });
    left = q3(left - take);
  }
  return { alloc, short: Math.max(0, q3(left)), expiredSkipped };
}

// -----------------------------------------------------------------------------
// Hujjat summalari
// -----------------------------------------------------------------------------
export function lineAmount(qty: number, price: number, discount = 0): number {
  return Math.max(0, m2(qty * price - discount));
}

export function docTotals(lines: Array<{ quantity: number; price: number; discount?: number }>): {
  subtotal: number;
  discount_total: number;
  total: number;
} {
  let subtotal = 0;
  let discount = 0;
  for (const l of lines) {
    subtotal += m2(l.quantity * l.price);
    discount += l.discount ?? 0;
  }
  subtotal = m2(subtotal);
  discount = m2(discount);
  return { subtotal, discount_total: discount, total: Math.max(0, m2(subtotal - discount)) };
}

/** Chegirma foizi (qator yalpi summasiga nisbatan). */
export function discountPct(qty: number, price: number, discount: number): number {
  const gross = qty * price;
  if (gross <= EPS) return discount > EPS ? 100 : 0;
  return (discount / gross) * 100;
}

/**
 * Qo'shimcha xarajat (transport, bojxona) tannarxga summa ulushida taqsimlanadi.
 * Yaxlitlash qoldig'i oxirgi qatorga — jami AYNAN `extra` ga teng.
 */
export function distributeExtraCost(weights: number[], extra: number): number[] {
  if (!weights.length || extra <= 0) return weights.map(() => 0);
  const total = weights.reduce((a, b) => a + Math.max(0, b), 0);
  const base =
    total > EPS
      ? weights.map((w) => Math.max(0, w) / total)
      : weights.map(() => 1 / weights.length);
  const out = base.map((b) => m2(extra * b));
  const diff = m2(extra - out.reduce((a, b) => a + b, 0));
  out[out.length - 1] = m2(out[out.length - 1]! + diff);
  return out;
}

/**
 * Kirim qatorining bir birlik tannarxi (asosiy valyutada):
 * (narx·kurs·miqdor − chegirma·kurs + qo'shimcha ulush) / miqdor.
 */
export function receiptUnitCost(
  qty: number,
  price: number,
  discount: number,
  rate: number,
  extraShare: number,
): number {
  if (qty <= EPS) return 0;
  return Math.max(0, c4((lineAmount(qty, price, discount) * rate + extraShare) / qty));
}

// -----------------------------------------------------------------------------
// To'lov
// -----------------------------------------------------------------------------
/** To'lovlar yig'indisi: to'langan (hujjatga), qaytim (naqddan), qarz. */
export function settle(
  total: number,
  payments: Array<{ amount: number; cash: boolean }>,
): { paid: number; change: number; debt: number } {
  const sum = m2(payments.reduce((a, p) => a + p.amount, 0));
  if (sum <= total + 0.004) return { paid: sum, change: 0, debt: m2(total - sum) };
  // Ortiqcha — faqat naqddan qaytim bo'ladi (karta/Click ortiqcha bo'lmaydi).
  const over = m2(sum - total);
  const cash = m2(payments.filter((p) => p.cash).reduce((a, p) => a + p.amount, 0));
  if (over > cash + 0.004) throw new Error('OVERPAY_NON_CASH');
  return { paid: m2(total), change: over, debt: 0 };
}

// -----------------------------------------------------------------------------
// Hujjat raqami
// -----------------------------------------------------------------------------
export const DOC_PREFIX: Record<string, string> = {
  receipt: 'KR',
  issue: 'CH',
  transfer: 'KO',
  return_out: 'QY',
  count: 'INV',
  opening: 'BQ',
  sale: 'S',
  return_in: 'VZ',
  payment: 'TL',
  shift: 'SM',
};

export function formatDocNumber(prefix: string, year: number, n: number): string {
  return `${prefix}-${year}-${String(n).padStart(6, '0')}`;
}

// -----------------------------------------------------------------------------
// Qarz yoshi (aging) — FIFO: to'lovlar eng eski qarzni yopadi
// -----------------------------------------------------------------------------
export function agingBuckets(
  entries: Array<{ date: string; amount: number }>,
  today: string,
): {
  balance: number;
  current: number;
  d30: number;
  d60: number;
  d90: number;
  oldest: string | null;
} {
  const debts: Array<{ date: string; left: number }> = [];
  let credit = 0;
  for (const e of [...entries].sort((a, b) => a.date.localeCompare(b.date))) {
    if (e.amount > 0) {
      let amt = e.amount;
      if (credit > EPS) {
        const use = Math.min(credit, amt);
        credit -= use;
        amt -= use;
      }
      if (amt > EPS) debts.push({ date: e.date, left: amt });
    } else {
      let pay = -e.amount;
      while (pay > EPS && debts.length) {
        const d = debts[0]!;
        const use = Math.min(d.left, pay);
        d.left -= use;
        pay -= use;
        if (d.left <= EPS) debts.shift();
      }
      credit += pay;
    }
  }
  const out = { balance: 0, current: 0, d30: 0, d60: 0, d90: 0, oldest: null as string | null };
  const t = Date.parse(today);
  for (const d of debts) {
    const days = Math.floor((t - Date.parse(d.date)) / 86_400_000);
    if (days > 90) out.d90 += d.left;
    else if (days > 60) out.d60 += d.left;
    else if (days > 30) out.d30 += d.left;
    else out.current += d.left;
    out.oldest ??= d.date;
  }
  out.current = m2(out.current);
  out.d30 = m2(out.d30);
  out.d60 = m2(out.d60);
  out.d90 = m2(out.d90);
  out.balance = m2(out.current + out.d30 + out.d60 + out.d90 - credit);
  return out;
}

// -----------------------------------------------------------------------------
// Aqlli qatlam: buyurtma taklifi, ABC/XYZ, o'xshash nom
// -----------------------------------------------------------------------------
/**
 * Min-max / buyurtma nuqtasi (ROP). min/max berilgan bo'lsa — min-max rejasi;
 * aks holda: ROP = kunlik o'rtacha × (yetkazish + zaxira kunlari),
 * buyurtma = 2·ROP gacha to'ldirish. Qaytadi: buyurtma miqdori (0 — shart emas).
 */
export function suggestReorder(p: {
  available: number;
  avgDaily: number;
  leadDays: number;
  safetyDays: number;
  min?: number | null;
  max?: number | null;
}): { reorder: boolean; qty: number; rop: number; daysLeft: number | null } {
  const daysLeft = p.avgDaily > EPS ? p.available / p.avgDaily : null;
  if (p.min != null && p.min > 0) {
    const target = p.max != null && p.max > p.min ? p.max : p.min * 2;
    const reorder = p.available <= p.min + EPS;
    return {
      reorder,
      qty: reorder ? Math.max(0, Math.ceil(target - p.available)) : 0,
      rop: p.min,
      daysLeft,
    };
  }
  if (p.avgDaily <= EPS) return { reorder: false, qty: 0, rop: 0, daysLeft };
  const rop = p.avgDaily * (p.leadDays + p.safetyDays);
  const reorder = p.available <= rop + EPS;
  const target = p.max != null && p.max > 0 ? p.max : rop * 2;
  return {
    reorder,
    qty: reorder ? Math.max(0, Math.ceil(target - p.available)) : 0,
    rop: q3(rop),
    daysLeft,
  };
}

/** ABC: tushum ulushi bo'yicha (A — 80%, B — keyingi 15%, C — qolgan 5%). */
export function classifyAbc(
  items: Array<{ id: string; value: number }>,
): Map<string, 'A' | 'B' | 'C'> {
  const sorted = [...items].filter((i) => i.value > 0).sort((a, b) => b.value - a.value);
  const total = sorted.reduce((a, b) => a + b.value, 0);
  const out = new Map<string, 'A' | 'B' | 'C'>();
  let acc = 0;
  for (const i of sorted) {
    const before = total > 0 ? acc / total : 1;
    acc += i.value;
    out.set(i.id, before < 0.8 ? 'A' : before < 0.95 ? 'B' : 'C');
  }
  for (const i of items) if (!out.has(i.id)) out.set(i.id, 'C');
  return out;
}

/** XYZ: haftalik sotuv barqarorligi (variatsiya koeffitsienti). */
export function classifyXyz(series: number[]): 'X' | 'Y' | 'Z' {
  if (series.length === 0) return 'Z';
  const mean = series.reduce((a, b) => a + b, 0) / series.length;
  if (mean <= EPS) return 'Z';
  const variance = series.reduce((a, b) => a + (b - mean) ** 2, 0) / series.length;
  const cv = Math.sqrt(variance) / mean;
  return cv <= 0.5 ? 'X' : cv <= 1 ? 'Y' : 'Z';
}

export function normalizeName(s: string): string {
  return s
    .toLowerCase()
    .replace(/[ʻʼ‘’`']/g, '')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
}

/** Ikki nom o'xshashligi 0..1 (trigram Dice). Dublikat mahsulotni ogohlantirish uchun. */
export function nameSimilarity(a: string, b: string): number {
  const grams = (s: string) => {
    const t = `  ${normalizeName(s)} `;
    const m = new Map<string, number>();
    for (let i = 0; i < t.length - 2; i++) {
      const g = t.slice(i, i + 3);
      m.set(g, (m.get(g) ?? 0) + 1);
    }
    return m;
  };
  const ga = grams(a);
  const gb = grams(b);
  let inter = 0;
  let na = 0;
  let nb = 0;
  for (const v of ga.values()) na += v;
  for (const v of gb.values()) nb += v;
  for (const [g, v] of ga) inter += Math.min(v, gb.get(g) ?? 0);
  return na + nb === 0 ? 0 : (2 * inter) / (na + nb);
}

/** Toshkent bo'yicha bugungi sana (YYYY-MM-DD). */
export function tashkentToday(now = new Date()): string {
  return new Date(now.getTime() + 5 * 3_600_000).toISOString().slice(0, 10);
}
