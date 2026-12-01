import type { IconName } from '../ui/kit';
import type { DocStatus, DocType } from './types';

const group = (s: string) => s.replace(/\B(?=(\d{3})+(?!\d))/g, ' ');

/** 1234567.5 → "1 234 568" (so'm). */
export function money(v: unknown, digits = 0): string {
  const n = Number(v ?? 0);
  if (!Number.isFinite(n)) return '0';
  const [i, f] = Math.abs(n).toFixed(digits).split('.');
  return `${n < 0 ? '−' : ''}${group(i!)}${f ? `,${f}` : ''}`;
}

/** 12.000 → "12", 1.5 → "1,5". */
export function qty(v: unknown): string {
  const n = Number(v ?? 0);
  if (!Number.isFinite(n)) return '0';
  const r = Math.round(n * 1000) / 1000;
  const [i, f] = Math.abs(r).toString().split('.');
  return `${r < 0 ? '−' : ''}${group(i!)}${f ? `,${f}` : ''}`;
}

export const parseNum = (s: string | number | null | undefined): number => {
  if (typeof s === 'number') return Number.isFinite(s) ? s : 0;
  const n = Number(
    String(s ?? '')
      .replace(/\s/g, '')
      .replace(',', '.'),
  );
  return Number.isFinite(n) ? n : 0;
};

export const UNIT: Record<string, string> = {
  pcs: 'dona',
  kg: 'kg',
  g: 'g',
  l: 'l',
  ml: 'ml',
  m: 'm',
  m2: 'm²',
  box: 'quti',
  pack: 'pachka',
  set: 'to‘plam',
};
export const unit = (u: string | null | undefined) => (u ? (UNIT[u] ?? u) : '');

export const DOC: Record<
  DocType,
  {
    label: string;
    short: string;
    icon: IconName;
    tone: 'primary' | 'success' | 'warning' | 'danger' | 'neutral';
  }
> = {
  receipt: { label: 'Kirim', short: 'Kirim', icon: 'arrow-down-circle', tone: 'success' },
  issue: { label: 'Hisobdan chiqarish', short: 'Chiqim', icon: 'arrow-up-circle', tone: 'danger' },
  transfer: { label: 'Ko‘chirish', short: 'Ko‘chirish', icon: 'swap-horizontal', tone: 'primary' },
  return_out: {
    label: 'Yetkazib beruvchiga qaytarish',
    short: 'Qaytarish',
    icon: 'return-up-back',
    tone: 'warning',
  },
  count: { label: 'Inventarizatsiya', short: 'Sanoq', icon: 'clipboard', tone: 'primary' },
  opening: { label: 'Boshlang‘ich qoldiq', short: 'Boshlang‘ich', icon: 'flag', tone: 'neutral' },
  sale: { label: 'Sotuv', short: 'Sotuv', icon: 'cart', tone: 'success' },
  return_in: { label: 'Vozvrat', short: 'Vozvrat', icon: 'return-down-back', tone: 'warning' },
};

export const STATUS: Record<
  DocStatus,
  { label: string; tone: 'neutral' | 'primary' | 'success' | 'warning' | 'danger' }
> = {
  draft: { label: 'Qoralama', tone: 'neutral' },
  reserved: { label: 'Band', tone: 'primary' },
  in_transit: { label: 'Yo‘lda', tone: 'warning' },
  posted: { label: 'O‘tkazilgan', tone: 'success' },
  cancelled: { label: 'Bekor', tone: 'danger' },
};

/**
 * Telefon vaqti bo'yicha sana "YYYY-MM-DD". toISOString() UTC beradi — Toshkentda
 * (UTC+5) tungi 00:00–05:00 oralig'ida kechagi kun chiqib qolardi.
 */
export function localDay(d: Date = new Date()): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

const MONTHS = ['yan', 'fev', 'mar', 'apr', 'may', 'iyn', 'iyl', 'avg', 'sen', 'okt', 'noy', 'dek'];

/** "2026-11-30" → "30-noy" (bu yil) / "30-noy 2025". */
export function day(d: string | null | undefined): string {
  if (!d) return '';
  const [y, m, dd] = d.slice(0, 10).split('-').map(Number);
  if (!y || !m || !dd) return d;
  const thisYear = new Date().getFullYear() === y;
  return `${dd}-${MONTHS[m - 1]}${thisYear ? '' : ` ${y}`}`;
}

/** Nisbiy vaqt: "hozirgina", "5 daq oldin", "3 soat oldin", "kecha", "12-noy". */
export function ago(ts: number | string | null | undefined): string {
  if (!ts) return '';
  const t = typeof ts === 'number' ? ts : Date.parse(ts);
  const s = Math.round((Date.now() - t) / 1000);
  if (s < 45) return 'hozirgina';
  if (s < 3600) return `${Math.round(s / 60)} daq oldin`;
  if (s < 86_400) return `${Math.round(s / 3600)} soat oldin`;
  if (s < 2 * 86_400) return 'kecha';
  return day(localDay(new Date(t)));
}

export function bytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 ** 2) return `${(n / 1024).toFixed(0)} KB`;
  if (n < 1024 ** 3) return `${(n / 1024 ** 2).toFixed(1)} MB`;
  return `${(n / 1024 ** 3).toFixed(2)} GB`;
}

export function greeting(): string {
  const h = new Date().getHours();
  if (h < 5) return 'Xayrli tun';
  if (h < 11) return 'Xayrli tong';
  if (h < 17) return 'Xayrli kun';
  return 'Xayrli kech';
}
