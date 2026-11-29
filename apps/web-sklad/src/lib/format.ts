// Ko'rinish: summa, miqdor, sana, nomlar (o'zbekcha).

export function fmt(n: number | string | null | undefined, digits = 0): string {
  const v = Number(n ?? 0);
  if (!Number.isFinite(v)) return '0';
  return v
    .toLocaleString('ru-RU', {
      minimumFractionDigits: digits,
      maximumFractionDigits: Math.max(digits, 2),
    })
    .replace(/ /g, ' ')
    .replace(',', '.');
}

export const money = (n: number | string | null | undefined) => `${fmt(n)} so‘m`;

export function qty(n: number | string | null | undefined): string {
  const v = Number(n ?? 0);
  return Number.isInteger(v) ? fmt(v) : fmt(Math.round(v * 1000) / 1000, 0);
}

export function dt(s: string | null | undefined): string {
  if (!s) return '—';
  const d = new Date(s);
  if (Number.isNaN(d.getTime())) return s;
  return d.toLocaleString('uz-UZ', {
    timeZone: 'Asia/Tashkent',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function dateOnly(s: string | null | undefined): string {
  if (!s) return '—';
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) {
    const [y, m, d] = s.split('-');
    return `${d}.${m}.${y}`;
  }
  return dt(s).split(',')[0] ?? s;
}

export const UNIT_LABEL: Record<string, string> = {
  pcs: 'dona',
  kg: 'kg',
  g: 'g',
  l: 'litr',
  ml: 'ml',
  m: 'metr',
  m2: 'm²',
  box: 'quti',
  pack: 'pachka',
  set: 'to‘plam',
};
export const unit = (u: string | null | undefined) => UNIT_LABEL[u ?? ''] ?? u ?? '';

export const DOC_TYPE: Record<string, { label: string; short: string; sign: 1 | -1 | 0 }> = {
  receipt: { label: 'Kirim (yetkazib beruvchidan)', short: 'Kirim', sign: 1 },
  opening: { label: 'Boshlang‘ich qoldiq', short: 'Boshlang‘ich', sign: 1 },
  issue: { label: 'Hisobdan chiqarish', short: 'Chiqim', sign: -1 },
  transfer: { label: 'Omborlararo ko‘chirish', short: 'Ko‘chirish', sign: 0 },
  return_out: { label: 'Yetkazib beruvchiga qaytarish', short: 'Qaytarish', sign: -1 },
  count: { label: 'Inventarizatsiya', short: 'Inventarizatsiya', sign: 0 },
  sale: { label: 'Sotuv', short: 'Sotuv', sign: -1 },
  return_in: { label: 'Vozvrat (xaridordan)', short: 'Vozvrat', sign: 1 },
};

export const STATUS: Record<
  string,
  { label: string; variant: 'secondary' | 'success' | 'warning' | 'destructive' | 'info' }
> = {
  draft: { label: 'Qoralama', variant: 'secondary' },
  reserved: { label: 'Band qilingan', variant: 'info' },
  in_transit: { label: 'Yo‘lda', variant: 'warning' },
  posted: { label: 'O‘tkazilgan', variant: 'success' },
  cancelled: { label: 'Bekor qilingan', variant: 'destructive' },
};

export const MOVE: Record<string, { label: string; sign: 1 | -1 }> = {
  opening: { label: 'Boshlang‘ich', sign: 1 },
  receipt: { label: 'Kirim', sign: 1 },
  issue: { label: 'Chiqim', sign: -1 },
  sale: { label: 'Sotuv', sign: -1 },
  transfer_in: { label: 'Ko‘chirish (kirdi)', sign: 1 },
  transfer_out: { label: 'Ko‘chirish (chiqdi)', sign: -1 },
  adjustment: { label: 'Tuzatish +', sign: 1 },
  adjustment_in: { label: 'Inventarizatsiya +', sign: 1 },
  adjustment_out: { label: 'Inventarizatsiya −', sign: -1 },
  return_in: { label: 'Vozvrat', sign: 1 },
  return_out: { label: 'Yetk. qaytarish', sign: -1 },
  reversal_in: { label: 'Storno +', sign: 1 },
  reversal_out: { label: 'Storno −', sign: -1 },
};

export const PAY_KIND: Record<string, string> = {
  sale: 'Sotuv',
  refund: 'Vozvrat puli',
  customer_payment: 'Xaridor to‘lovi',
  supplier_payment: 'Yetkazib beruvchiga to‘lov',
  expense: 'Xarajat',
  income: 'Boshqa kirim',
  transfer: 'Inkasatsiya / o‘tkazma',
};

export const ACCOUNT_KIND: Record<string, string> = {
  cash: 'Naqd',
  card: 'Plastik',
  bank: 'Bank',
  click: 'Click',
  payme: 'Payme',
  uzum: 'Uzum',
  other: 'Boshqa',
};

export const WH_KIND: Record<string, string> = {
  main: 'Asosiy',
  store: 'Do‘kon',
  transit: 'Tranzit',
  defect: 'Brak',
};

export function today(): string {
  return new Date(Date.now() + 5 * 3_600_000).toISOString().slice(0, 10);
}

export function addDays(d: string, n: number): string {
  const t = new Date(`${d}T00:00:00Z`);
  t.setUTCDate(t.getUTCDate() + n);
  return t.toISOString().slice(0, 10);
}

/** Kiritilgan raqam ("12 500,5") → son. */
export function parseNum(s: string | number | null | undefined): number {
  if (typeof s === 'number') return s;
  const v = Number(
    String(s ?? '')
      .replace(/\s/g, '')
      .replace(',', '.'),
  );
  return Number.isFinite(v) ? v : 0;
}

export function uid(): string {
  return (
    crypto.randomUUID?.() ?? `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`
  );
}
