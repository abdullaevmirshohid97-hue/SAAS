// =============================================================================
// Hisobot modeli — Excel (xlsx.ts) va PDF (pdf.ts) bir xil hujjatdan chiziladi.
// Sahifalar (jurnal, analitika) faqat ReportDoc quradi; formatlash, sarlavha,
// "Jami" qatori, ranglar va sahifalash renderlarda — hamma hisobot bir xil
// ko'rinadi.
// =============================================================================

export type CellValue = string | number | Date | null | undefined;
export type ColKind = 'text' | 'int' | 'money' | 'pct' | 'date' | 'datetime';
export type Tone = 'success' | 'danger' | 'warning' | 'info' | 'muted';

export interface ReportColumn {
  key: string;
  header: string;
  kind?: ColKind;
  /** Excel ustun kengligi (belgi); PDF'da ustunlar shu nisbatda bo'linadi. */
  width?: number;
  /** "Jami" qatorida yig'indi */
  total?: 'sum';
  /** Faqat bitta formatda (PDF'ga sig'maydigan ustunlar — 'xlsx') */
  only?: 'xlsx' | 'pdf';
}

export interface ReportRow {
  v: Record<string, CellValue>;
  /** Oraliq jami (masalan shifokor bo'yicha) — qalin, "Jami"ga qo'shilmaydi */
  bold?: boolean;
  /** Kulrang (bekor qilingan) — "Jami"ga qo'shilmaydi */
  muted?: boolean;
  /**
   * Pul harakati emas (smena qoldig'i, to'lanmagan qabul, ichki ko'chirma):
   * summasi ko'rinadi, lekin "Jami"ga qo'shilmaydi. Excel'da matn bo'lib
   * yoziladi — SUBTOTAL uni o'zi tashlab ketadi, filtr bilan ham to'g'ri.
   */
  noTotal?: boolean;
  /** Ustun bo'yicha rang (holat, qarz...) */
  tones?: Partial<Record<string, Tone>>;
}

export interface ReportTable {
  title?: string;
  columns: ReportColumn[];
  rows: ReportRow[];
  /** "Jami" qatori: total:'sum' ustunlar yig'indisi (+ qo'lda berilgan qiymatlar) */
  totals?: boolean | { label?: string; values?: Record<string, CellValue> };
  /** Qator bo'lmasa ko'rsatiladigan matn */
  empty?: string;
  /** Varaqdagi asosiy jadval: Excel'da avtofiltr + sarlavha qotadi */
  main?: boolean;
  /** PDF'da jadval kengligi (sahifa kengligidan ulush, masalan 0.6) — ixcham jadvallar */
  pdfWidth?: number;
}

export interface ReportKpi {
  label: string;
  value: CellValue;
  kind?: ColKind;
  hint?: string;
  tone?: Tone;
}

export type ReportBlock =
  | { type: 'kpis'; items: ReportKpi[] }
  | { type: 'table'; table: ReportTable }
  | { type: 'heading'; text: string; sub?: string }
  | { type: 'note'; text: string; tone?: 'warning' | 'info' };

export interface ReportSheet {
  name: string;
  blocks: ReportBlock[];
}

export interface ReportDoc {
  /** Kengaytmasiz fayl nomi */
  fileName: string;
  title: string;
  clinic: string;
  /** Odam o'qiydigan davr: "01.11.2026 — 30.11.2026" */
  period: string;
  filters: Array<{ label: string; value: string }>;
  author?: string | null;
  generatedAt: Date;
  /** Excel varaqlari (tartib bilan) */
  sheets: ReportSheet[];
  /** PDF tarkibi; berilmasa varaqlar ketma-ket chiziladi */
  pdf?: { blocks: ReportBlock[]; landscape?: boolean };
}

export type ReportFormat = 'xlsx' | 'pdf';

// ---------------------------------------------------------------------------
// Formatlash (PDF va fayl nomlari uchun; Excel o'z raqam formatlari bilan)
// ---------------------------------------------------------------------------

/** 1234567 → "1 234 567" (oddiy bo'sh joy — har qanday shriftda bor) */
export function fmtInt(n: number): string {
  const s = Math.round(Math.abs(n))
    .toString()
    .replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
  return n < 0 && Math.round(Math.abs(n)) !== 0 ? `−${s}` : s;
}

const pad = (n: number) => String(n).padStart(2, '0');

export function fmtDate(d: Date): string {
  return `${pad(d.getDate())}.${pad(d.getMonth() + 1)}.${d.getFullYear()}`;
}

export function fmtDateTime(d: Date): string {
  return `${fmtDate(d)} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/** "YYYY-MM-DD" (kalendar kuni, TZ'siz) → Date (mahalliy yarim tun) */
export function dayToDate(day: string): Date {
  const [y, m, d] = day.slice(0, 10).split('-').map(Number);
  return new Date(y!, (m ?? 1) - 1, d ?? 1);
}

/** Davr matni: bir kun bo'lsa bitta sana */
export function periodLabel(from: Date, to: Date): string {
  const a = fmtDate(from);
  const b = fmtDate(to);
  return a === b ? a : `${a} — ${b}`;
}

export function fmtCell(v: CellValue, kind: ColKind = 'text'): string {
  if (v == null || v === '') return '';
  if (v instanceof Date) return kind === 'date' ? fmtDate(v) : fmtDateTime(v);
  if (typeof v === 'number') {
    if (!Number.isFinite(v)) return '';
    if (kind === 'pct') return `${(v * 100).toFixed(1)}%`;
    if (kind === 'int' || kind === 'money') return fmtInt(v);
    return String(v);
  }
  return v;
}

/** Fayl nomiga yaroqli qism (Windows taqiqlagan belgilarsiz, qisqa) */
export function fileSafe(s: string): string {
  const printable = [...s.normalize('NFC')].filter((ch) => ch.charCodeAt(0) >= 32).join('');
  return (
    printable
      .replace(/[\\/:*?"<>|]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 60)
      .replace(/[ .]+$/, '') || 'hisobot'
  );
}

/** Excel varaq nomi: ≤31 belgi, []:*?/\ taqiqlangan, takrorlanmasin */
export function sheetTitle(name: string, used: Set<string>): string {
  const base = (name.replace(/[[\]:*?/\\]/g, ' ').trim() || 'Varaq').slice(0, 31);
  let out = base;
  for (let i = 2; used.has(out.toLowerCase()); i++) {
    const suffix = ` (${i})`;
    out = base.slice(0, 31 - suffix.length) + suffix;
  }
  used.add(out.toLowerCase());
  return out;
}

/** Jadvalning formatdagi ustunlari */
export function columnsFor(t: ReportTable, fmt: ReportFormat): ReportColumn[] {
  return t.columns.filter((c) => !c.only || c.only === fmt);
}

/** "Jami" qatori qiymatlari: total:'sum' ustunlar (oddiy qatorlar bo'yicha) + qo'lda berilganlar */
export function totalsFor(
  t: ReportTable,
  cols: ReportColumn[],
): { label: string; values: Record<string, CellValue> } | null {
  if (!t.totals) return null;
  const extra = typeof t.totals === 'object' ? t.totals : {};
  const values: Record<string, CellValue> = {};
  for (const c of cols) {
    if (c.total !== 'sum') continue;
    let s = 0;
    for (const r of t.rows) {
      if (r.bold || r.muted || r.noTotal) continue;
      const v = r.v[c.key];
      if (typeof v === 'number' && Number.isFinite(v)) s += v;
    }
    values[c.key] = s;
  }
  Object.assign(values, extra.values ?? {});
  return { label: extra.label ?? 'Jami', values };
}

/** Brauzerda faylni yuklab olish */
export function saveBlob(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.rel = 'noopener';
  document.body.appendChild(a);
  a.click();
  a.remove();
  // Ba'zi brauzerlar yuklashni boshlab ulgurguncha URL tirik qolsin
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
