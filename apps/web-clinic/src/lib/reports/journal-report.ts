// Jurnal hisoboti: filtrlangan yozuvlar → Excel (Jurnal / Xizmatlar / Xulosa /
// Bekor qilinganlar varaqlari) va PDF (ko'rsatkichlar, ro'yxat, xulosa).
import type { JournalFeedEntry } from '@clary/api-client';
import { searchNorm, searchTokens } from '@clary/utils';

import {
  fileSafe,
  periodLabel,
  type ReportBlock,
  type ReportColumn,
  type ReportDoc,
  type ReportRow,
  type ReportTable,
  type Tone,
} from './model';

type Status = JournalFeedEntry['status'];

export interface JournalReportInput {
  entries: JournalFeedEntry[];
  truncated: boolean;
  maxRows: number;
  clinic: string;
  author?: string | null;
  from: Date;
  to: Date;
  /** Odam o'qiydigan filtrlar (sahifa quradi) */
  filters: Array<{ label: string; value: string }>;
  search?: string;
  sourceLabel: (e: JournalFeedEntry) => string;
  methodLabel: (m: string | null) => string;
  statusLabel: (s: Status) => string;
  generatedAt?: Date;
}

/** PDF'da batafsil ro'yxat chegarasi (to'liq ro'yxat — Excel'da) */
export const PDF_DETAIL_LIMIT = 3000;

const STATUS_TONE: Record<Status, Tone> = {
  paid: 'success',
  debt: 'danger',
  partial: 'warning',
  refund: 'warning',
  expense: 'muted',
  pending: 'info',
  transfer: 'info',
};

/** Pul harakati bo'lgan manbalar (smena, qabul, statsionar hodisalari emas) */
const MONEY_SOURCES = new Set<JournalFeedEntry['source']>([
  'transaction',
  'pharmacy_sale',
  'inpatient_ledger',
  'inpatient_discharge',
  'expense',
]);

const isMoney = (e: JournalFeedEntry) =>
  MONEY_SOURCES.has(e.source) && e.status !== 'transfer' && e.status !== 'pending';

type Item = { name: string; raw: string; quantity: number; amount: number };

function cleanItem(it: { name: string; quantity: number; amount_uzs: number }): Item {
  // Qabulxona "Dori bilan" — dori qatorlari 💊 bilan keladi
  const isMed = /^\s*💊/u.test(it.name);
  const name = it.name.replace(/^\s*💊\s*/u, '').trim() || '—';
  return {
    name: isMed ? `Dori: ${name}` : name,
    raw: name,
    quantity: Math.max(1, Number(it.quantity) || 1),
    amount: Number(it.amount_uzs) || 0,
  };
}

/**
 * Qidiruv xizmat nomiga tegishli bo'lsa ("uzi") — cheklardagi faqat mos
 * xizmatlar olinadi (chekda UZI + konsultatsiya bo'lsa, UZI hisobotiga faqat
 * UZI kiradi). Qidiruv bemor/shifokor bo'yicha bo'lsa — chekdagi hammasi.
 */
function itemPicker(search?: string) {
  const tokens = search ? searchTokens(search) : [];
  const textual = tokens.some((t) => /[a-z]/.test(t));
  return (e: JournalFeedEntry): Item[] => {
    const items = (e.items ?? []).map(cleanItem);
    if (!textual || items.length === 0) return items;
    const ctx = searchNorm(
      [
        e.patient_name,
        e.diagnosis,
        e.doctor_name,
        e.description,
        e.note,
        e.cashier_name,
        e.department,
      ]
        .filter(Boolean)
        .join(' '),
    );
    const hits = items.filter((it) => {
      const n = searchNorm(it.raw);
      return (
        tokens.some((t) => n.includes(t)) && tokens.every((t) => n.includes(t) || ctx.includes(t))
      );
    });
    return hits.length ? hits : items;
  };
}

function group<K extends string>(
  rows: JournalFeedEntry[],
  key: (e: JournalFeedEntry) => K | null,
): Map<K, { n: number; sum: number; patients: Set<string> }> {
  const m = new Map<K, { n: number; sum: number; patients: Set<string> }>();
  for (const e of rows) {
    const k = key(e);
    if (k == null) continue;
    const g = m.get(k) ?? { n: 0, sum: 0, patients: new Set<string>() };
    g.n += 1;
    g.sum += Number(e.amount_uzs) || 0;
    if (e.patient_id) g.patients.add(e.patient_id);
    m.set(k, g);
  }
  return m;
}

const pct = (part: number, total: number) => (total > 0 ? part / total : 0);
const day = (iso: string) => {
  const d = new Date(iso);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate());
};
const isoDay = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

export function buildJournalReport(input: JournalReportInput): ReportDoc {
  const { entries, sourceLabel, methodLabel, statusLabel } = input;
  const valid = entries.filter((e) => !e.is_void);
  const voided = entries.filter((e) => e.is_void);
  const pick = itemPicker(input.search);
  const itemsOf = new Map(valid.map((e) => [e.id, pick(e)] as const));

  const dept = (e: JournalFeedEntry) =>
    e.source === 'transaction' && e.department ? e.department : sourceLabel(e);
  const comment = (e: JournalFeedEntry) => {
    const diag = e.diagnosis_hidden ? '•••' : (e.diagnosis ?? null);
    return [diag, e.description, e.note].filter((x, i, a) => x && a.indexOf(x) === i).join(' · ');
  };
  const itemsText = (items: Item[]) =>
    items.map((it) => (it.quantity > 1 ? `${it.name} ×${it.quantity}` : it.name)).join('\n');

  // ---------------------------------------------------------------- ko'rsatkichlar
  const money = valid.filter(isMoney);
  const income = money
    .filter((e) => e.status !== 'refund' && e.status !== 'expense' && e.amount_uzs > 0)
    .reduce((s, e) => s + e.amount_uzs, 0);
  const refunds = money
    .filter((e) => e.status === 'refund')
    .reduce((s, e) => s + Math.abs(e.amount_uzs), 0);
  const expenses = money
    .filter((e) => e.status === 'expense')
    .reduce((s, e) => s + Math.abs(e.amount_uzs), 0);
  const patients = new Set(valid.map((e) => e.patient_id).filter(Boolean)).size;
  const allItems = valid.flatMap((e) => itemsOf.get(e.id) ?? []);
  const itemQty = allItems.reduce((s, it) => s + it.quantity, 0);
  const itemSum = allItems.reduce((s, it) => s + it.amount, 0);

  const kpis: ReportBlock = {
    type: 'kpis',
    items: [
      {
        label: 'Yozuvlar',
        value: valid.length,
        kind: 'int',
        hint: voided.length ? `+${voided.length} bekor qilingan` : undefined,
      },
      { label: 'Bemorlar', value: patients, kind: 'int' },
      { label: 'Tushum', value: income, kind: 'money', tone: 'success' },
      ...(refunds
        ? [
            {
              label: 'Qaytarilgan',
              value: refunds,
              kind: 'money' as const,
              tone: 'warning' as const,
            },
          ]
        : []),
      ...(expenses
        ? [{ label: 'Rasxot', value: expenses, kind: 'money' as const, tone: 'danger' as const }]
        : []),
      ...(refunds || expenses
        ? [{ label: 'Sof', value: income - refunds - expenses, kind: 'money' as const }]
        : []),
      ...(allItems.length
        ? [
            {
              label: 'Xizmatlar qiymati',
              value: itemSum,
              kind: 'money' as const,
              hint: `${itemQty} ta xizmat`,
            },
          ]
        : []),
    ],
  };

  // ---------------------------------------------------------------- ro'yxat
  const detailCols: ReportColumn[] = [
    { key: 'n', header: '№', kind: 'int', width: 5 },
    { key: 'at', header: 'Sana va vaqt', kind: 'datetime', width: 19 },
    { key: 'dept', header: "Bo'lim", width: 13 },
    { key: 'patient', header: 'Bemor', width: 25 },
    { key: 'phone', header: 'Telefon', width: 17 },
    { key: 'items', header: 'Xizmatlar / izoh', width: 38 },
    { key: 'doctor', header: 'Shifokor', width: 21 },
    { key: 'cashier', header: 'Kassir', width: 16 },
    { key: 'method', header: "To'lov", width: 11 },
    { key: 'amount', header: "Summa, so'm", kind: 'money', width: 15, total: 'sum' },
    { key: 'status', header: 'Holat', width: 12 },
    { key: 'note', header: 'Izoh', width: 32, only: 'xlsx' },
  ];
  const detailRow = (e: JournalFeedEntry, n: number, muted = false): ReportRow => {
    const items = itemsOf.get(e.id) ?? (e.items ?? []).map(cleanItem);
    const text = items.length ? itemsText(items) : comment(e);
    return {
      v: {
        n,
        at: new Date(e.occurred_at),
        dept: dept(e),
        patient: e.patient_name ?? '',
        phone: e.patient_phone ?? '',
        items: text,
        doctor: e.doctor_name ?? '',
        cashier: e.cashier_name ?? '',
        method: e.payment_method ? methodLabel(e.payment_method) : '',
        amount: Number(e.amount_uzs) || 0,
        status: statusLabel(e.status),
        note: items.length ? comment(e) : '',
      },
      muted,
      noTotal: !muted && !isMoney(e),
      tones: {
        status: STATUS_TONE[e.status],
        amount: e.amount_uzs < 0 || e.status === 'debt' ? 'danger' : undefined,
      },
    };
  };
  const detail: ReportTable = {
    columns: detailCols,
    rows: valid.map((e, i) => detailRow(e, i + 1)),
    totals: { label: 'Jami' },
    empty: 'Filtrga mos yozuv topilmadi',
    main: true,
  };

  // ---------------------------------------------------------------- xizmatlar
  const itemRows: ReportRow[] = [];
  for (const e of valid) {
    for (const it of itemsOf.get(e.id) ?? []) {
      itemRows.push({
        v: {
          n: itemRows.length + 1,
          at: new Date(e.occurred_at),
          patient: e.patient_name ?? '',
          phone: e.patient_phone ?? '',
          service: it.name,
          qty: it.quantity,
          amount: it.amount,
          doctor: e.doctor_name ?? '',
          method: e.payment_method ? methodLabel(e.payment_method) : '',
          status: statusLabel(e.status),
        },
        tones: { status: STATUS_TONE[e.status] },
      });
    }
  }
  const itemTable: ReportTable = {
    columns: [
      { key: 'n', header: '№', kind: 'int', width: 6 },
      { key: 'at', header: 'Sana va vaqt', kind: 'datetime', width: 16 },
      { key: 'patient', header: 'Bemor', width: 26 },
      { key: 'phone', header: 'Telefon', width: 16 },
      { key: 'service', header: 'Xizmat', width: 36 },
      { key: 'qty', header: 'Soni', kind: 'int', width: 8, total: 'sum' },
      { key: 'amount', header: "Summa, so'm", kind: 'money', width: 15, total: 'sum' },
      { key: 'doctor', header: 'Shifokor', width: 22 },
      { key: 'method', header: "To'lov", width: 12 },
      { key: 'status', header: 'Holat', width: 12 },
    ],
    rows: itemRows,
    totals: true,
    empty: 'Xizmat qatorlari yo‘q',
    main: true,
  };

  // ---------------------------------------------------------------- xulosa
  const svc = new Map<string, { qty: number; sum: number; n: number }>();
  for (const it of allItems) {
    const g = svc.get(it.name) ?? { qty: 0, sum: 0, n: 0 };
    g.qty += it.quantity;
    g.sum += it.amount;
    g.n += 1;
    svc.set(it.name, g);
  }
  const svcTable: ReportTable = {
    title: "Xizmatlar bo'yicha",
    columns: [
      { key: 'name', header: 'Xizmat', width: 40 },
      { key: 'qty', header: 'Soni', kind: 'int', width: 9, total: 'sum' },
      { key: 'sum', header: "Summa, so'm", kind: 'money', width: 16, total: 'sum' },
      { key: 'avg', header: "O'rtacha narx", kind: 'money', width: 14 },
      { key: 'share', header: 'Ulush', kind: 'pct', width: 9 },
    ],
    rows: [...svc.entries()]
      .sort((a, b) => b[1].sum - a[1].sum || b[1].qty - a[1].qty)
      .map(([name, g]) => ({
        v: {
          name,
          qty: g.qty,
          sum: g.sum,
          avg: g.qty ? Math.round(g.sum / g.qty) : 0,
          share: pct(g.sum, itemSum),
        },
      })),
    totals: { values: { share: itemSum > 0 ? 1 : 0 } },
    empty: 'Xizmatlar yo‘q',
    pdfWidth: 0.75,
  };

  const countSumTable = (
    title: string,
    head: string,
    m: Map<string, { n: number; sum: number; patients: Set<string> }>,
    withPatients = false,
  ): ReportTable => {
    const total = [...m.values()].reduce((s, g) => s + g.sum, 0);
    return {
      title,
      columns: [
        { key: 'name', header: head, width: 30 },
        { key: 'n', header: 'Yozuvlar', kind: 'int', width: 10, total: 'sum' },
        ...(withPatients
          ? [{ key: 'p', header: 'Bemorlar', kind: 'int' as const, width: 10 }]
          : []),
        { key: 'sum', header: "Summa, so'm", kind: 'money', width: 16, total: 'sum' },
        { key: 'share', header: 'Ulush', kind: 'pct', width: 9 },
      ],
      rows: [...m.entries()]
        .sort((a, b) => b[1].sum - a[1].sum || b[1].n - a[1].n)
        .map(([name, g]) => ({
          v: { name, n: g.n, p: g.patients.size, sum: g.sum, share: pct(g.sum, total) },
          tones: { sum: g.sum < 0 ? 'danger' : undefined },
        })),
      totals: { values: { share: total !== 0 ? 1 : 0 } },
      empty: "Ma'lumot yo'q",
      pdfWidth: withPatients ? 0.7 : 0.6,
    };
  };

  const byMethod = countSumTable(
    "To'lov usullari bo'yicha",
    "To'lov usuli",
    group(money, (e) => (e.payment_method ? methodLabel(e.payment_method) : "Ko'rsatilmagan")),
  );
  const byStatus = countSumTable(
    "Holat bo'yicha",
    'Holat',
    group(valid, (e) => statusLabel(e.status)),
  );
  // Holatlar turli ma'nodagi summalar (qaytarish manfiy, smena qoldig'i) — jami faqat soni
  byStatus.columns = byStatus.columns.map((c) =>
    c.key === 'sum' ? { ...c, total: undefined } : c,
  );
  byStatus.totals = { values: { share: null } };
  const byDept = countSumTable("Bo'limlar bo'yicha", "Bo'lim", group(money, dept));
  const byDoctor = countSumTable(
    "Shifokorlar bo'yicha",
    'Shifokor',
    group(money, (e) => e.doctor_name ?? null),
    true,
  );
  const byCashier = countSumTable(
    "Kassirlar bo'yicha",
    'Kassir',
    group(money, (e) => e.cashier_name ?? null),
  );

  const days = new Map<string, { n: number; income: number; out: number }>();
  for (const e of money) {
    const k = isoDay(day(e.occurred_at));
    const g = days.get(k) ?? { n: 0, income: 0, out: 0 };
    g.n += 1;
    if (e.amount_uzs >= 0) g.income += e.amount_uzs;
    else g.out += Math.abs(e.amount_uzs);
    days.set(k, g);
  }
  const byDay: ReportTable = {
    title: "Kunlar bo'yicha",
    columns: [
      { key: 'day', header: 'Sana', kind: 'date', width: 13 },
      { key: 'n', header: 'Yozuvlar', kind: 'int', width: 10, total: 'sum' },
      { key: 'income', header: "Kirim, so'm", kind: 'money', width: 16, total: 'sum' },
      { key: 'out', header: "Chiqim, so'm", kind: 'money', width: 16, total: 'sum' },
      { key: 'net', header: "Sof, so'm", kind: 'money', width: 16, total: 'sum' },
    ],
    rows: [...days.entries()]
      .sort((a, b) => (a[0] < b[0] ? -1 : 1))
      .map(([d, g]) => {
        const [y, m, dd] = d.split('-').map(Number);
        return {
          v: {
            day: new Date(y!, m! - 1, dd),
            n: g.n,
            income: g.income,
            out: g.out,
            net: g.income - g.out,
          },
          tones: { out: g.out ? 'danger' : undefined },
        };
      }),
    totals: true,
    pdfWidth: 0.75,
  };
  const multiDay = days.size > 1;

  const voidTable: ReportTable = {
    title: `Bekor qilingan yozuvlar (${voided.length}) — hisobga kirmaydi`,
    columns: detailCols,
    rows: voided.map((e, i) => detailRow(e, i + 1, true)),
    main: true,
  };

  const notes: ReportBlock[] = [];
  if (input.truncated) {
    notes.push({
      type: 'note',
      tone: 'warning',
      text: `Yozuvlar juda ko'p — har bo'limdan ko'pi bilan ${input.maxRows.toLocaleString('ru-RU')} tasi olindi. To'liq hisobot uchun davrni qisqartiring.`,
    });
  }

  const pdfRows = detail.rows.length > PDF_DETAIL_LIMIT;
  const pdfDetail: ReportTable = pdfRows
    ? {
        ...detail,
        rows: detail.rows.slice(0, PDF_DETAIL_LIMIT),
        // Jami — hamma yozuvlar bo'yicha (kesilganlari ham)
        totals: {
          label: 'Jami (hammasi)',
          values: {
            amount: detail.rows
              .filter((r) => !r.noTotal)
              .reduce((s, r) => s + (Number(r.v.amount) || 0), 0),
          },
        },
      }
    : detail;

  const sheets = [
    { name: 'Jurnal', blocks: [...notes, { type: 'table' as const, table: detail }] },
    ...(itemRows.length
      ? [{ name: 'Xizmatlar', blocks: [{ type: 'table' as const, table: itemTable }] }]
      : []),
    {
      name: 'Xulosa',
      blocks: [
        kpis,
        ...notes,
        ...(svc.size ? [{ type: 'table' as const, table: svcTable }] : []),
        { type: 'table' as const, table: byMethod },
        { type: 'table' as const, table: byStatus },
        { type: 'table' as const, table: byDept },
        ...(byDoctor.rows.length ? [{ type: 'table' as const, table: byDoctor }] : []),
        ...(byCashier.rows.length ? [{ type: 'table' as const, table: byCashier }] : []),
        ...(multiDay ? [{ type: 'table' as const, table: byDay }] : []),
      ],
    },
    ...(voided.length
      ? [{ name: 'Bekor qilinganlar', blocks: [{ type: 'table' as const, table: voidTable }] }]
      : []),
  ];

  const pdfBlocks: ReportBlock[] = [
    kpis,
    ...notes,
    { type: 'heading', text: "Batafsil ro'yxat", sub: `${valid.length} ta yozuv` },
    ...(pdfRows
      ? [
          {
            type: 'note' as const,
            tone: 'info' as const,
            text: `PDF'da birinchi ${PDF_DETAIL_LIMIT} ta yozuv ko'rsatildi; to'liq ro'yxat — Excel faylida.`,
          },
        ]
      : []),
    { type: 'table', table: pdfDetail },
    ...(svc.size ? [{ type: 'table' as const, table: svcTable }] : []),
    { type: 'table', table: byMethod },
    ...(byDoctor.rows.length ? [{ type: 'table' as const, table: byDoctor }] : []),
    ...(multiDay ? [{ type: 'table' as const, table: byDay }] : []),
    ...(voided.length ? [{ type: 'table' as const, table: { ...voidTable, main: false } }] : []),
  ];

  const tag = input.search?.trim() ? ` ${input.search.trim()}` : '';
  return {
    fileName: fileSafe(`Jurnal ${isoDay(input.from)}_${isoDay(input.to)}${tag}`),
    title: 'Jurnal hisoboti',
    clinic: input.clinic,
    period: periodLabel(input.from, input.to),
    filters: input.filters,
    author: input.author,
    generatedAt: input.generatedAt ?? new Date(),
    sheets,
    pdf: { blocks: pdfBlocks, landscape: true },
  };
}
