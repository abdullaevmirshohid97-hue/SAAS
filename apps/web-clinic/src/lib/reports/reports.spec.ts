import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import type { JournalFeedEntry } from '@clary/api-client';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { buildDoctorReport, buildDoctorsReport, buildServicesReport } from './analytics-reports';
import { buildJournalReport } from './journal-report';
import { fileSafe, fmtInt, sheetTitle, totalsFor, type ReportDoc, type ReportTable } from './model';
import { fontCoverage, renderPdf } from './pdf';
import { renderXlsx } from './xlsx';

const FONTS = fileURLToPath(new URL('./fonts/', import.meta.url));

let seq = 0;
const entry = (over: Partial<JournalFeedEntry>): JournalFeedEntry => ({
  id: `e${++seq}`,
  source: 'transaction',
  ref_id: `r${seq}`,
  occurred_at: new Date(2026, 10, 10, 9, seq).toISOString(),
  patient_id: `p${seq}`,
  patient_name: `Bemor ${seq}`,
  patient_phone: '+998901234567',
  doctor_name: 'Karimova Dilnoza',
  diagnosis: null,
  amount_uzs: 0,
  status: 'paid',
  payment_method: 'cash',
  description: null,
  note: null,
  cashier_name: 'Qabulxona',
  is_void: false,
  department: 'Qabulxona',
  items: [],
  ...over,
});

function sampleEntries() {
  seq = 0;
  return [
    entry({
      amount_uzs: 150_000,
      items: [{ name: 'УЗИ общий', quantity: 1, amount_uzs: 150_000 }],
    }),
    entry({
      amount_uzs: 200_000,
      items: [
        { name: 'Konsultatsiya', quantity: 1, amount_uzs: 100_000 },
        { name: 'УЗИ почек', quantity: 1, amount_uzs: 100_000 },
      ],
    }),
    entry({
      amount_uzs: 0,
      status: 'debt',
      payment_method: 'debt',
      items: [{ name: 'УЗИ общий', quantity: 1, amount_uzs: 150_000 }],
    }),
    entry({ amount_uzs: -50_000, status: 'refund', doctor_name: null }),
    entry({
      source: 'expense',
      amount_uzs: -30_000,
      status: 'expense',
      patient_id: null,
      patient_name: null,
      patient_phone: null,
      doctor_name: null,
      diagnosis: 'Kommunal',
    }),
    entry({
      source: 'shift_closed',
      amount_uzs: 1_000_000,
      status: 'paid',
      patient_id: null,
      patient_name: null,
      patient_phone: null,
      doctor_name: null,
      description: "Kassada: 1 000 000 so'm",
    }),
    entry({
      amount_uzs: 999_999,
      is_void: true,
      items: [{ name: 'UZI', quantity: 1, amount_uzs: 1 }],
    }),
    entry({
      source: 'pharmacy_sale',
      amount_uzs: 80_000,
      doctor_name: null,
      diagnosis: 'Dorixona savdosi',
      department: null,
    }),
  ];
}

const labels = {
  sourceLabel: (e: JournalFeedEntry) =>
    ({ transaction: 'Kassa', expense: 'Rasxot', shift_closed: 'Smena', pharmacy_sale: 'Dorixona' })[
      e.source as string
    ] ?? e.source,
  methodLabel: (m: string | null) =>
    ({ cash: 'Naqd', debt: 'Qarz', card: 'Karta' })[m ?? ''] ?? (m || '—'),
  statusLabel: (s: JournalFeedEntry['status']) =>
    ({ paid: "To'langan", debt: 'Qarzdor', refund: 'Qaytarilgan', expense: 'Rasxot' })[
      s as string
    ] ?? s,
};

function journalDoc(search?: string): ReportDoc {
  return buildJournalReport({
    entries: sampleEntries(),
    truncated: false,
    maxRows: 20_000,
    clinic: 'Shifo Plus',
    author: 'Aliyev Vali',
    from: new Date(2026, 10, 1),
    to: new Date(2026, 10, 30, 23, 59, 59),
    filters: search ? [{ label: 'Qidiruv', value: `«${search}»` }] : [],
    search,
    generatedAt: new Date(2026, 10, 30, 12, 0),
    ...labels,
  });
}

const tables = (doc: ReportDoc, sheet: string): ReportTable[] =>
  (doc.sheets.find((s) => s.name === sheet)?.blocks ?? []).flatMap((b) =>
    b.type === 'table' ? [b.table] : [],
  );

describe('model', () => {
  it('raqam, fayl va varaq nomlari', () => {
    expect(fmtInt(1234567)).toBe('1 234 567');
    expect(fmtInt(-50000)).toBe('−50 000');
    expect(fileSafe('Jurnal 2026-11-01_2026-11-30 uzi/ekg?')).toBe(
      'Jurnal 2026-11-01_2026-11-30 uzi ekg',
    );
    const used = new Set<string>();
    expect(sheetTitle('Xizmatlar', used)).toBe('Xizmatlar');
    expect(sheetTitle('Xizmatlar', used)).toBe('Xizmatlar (2)');
    expect(sheetTitle('A'.repeat(40), used)).toHaveLength(31);
  });

  it('Jami: oraliq jami, bekor va pul bo‘lmagan qatorlar qo‘shilmaydi', () => {
    const t: ReportTable = {
      columns: [
        { key: 'name', header: 'Nomi' },
        { key: 'sum', header: 'Summa', kind: 'money', total: 'sum' },
      ],
      rows: [
        { v: { name: 'a', sum: 100 } },
        { v: { name: 'b', sum: 50 }, bold: true },
        { v: { name: 'c', sum: 70 }, muted: true },
        { v: { name: 'd', sum: 900 }, noTotal: true },
        { v: { name: 'e', sum: 25 } },
      ],
      totals: true,
    };
    expect(totalsFor(t, t.columns)?.values.sum).toBe(125);
  });
});

describe('Jurnal hisoboti', () => {
  it('"uzi" qidiruvi: chekdagi faqat UZI xizmatlari, jami — faqat pul yozuvlari', () => {
    const doc = journalDoc('uzi');
    expect(doc.fileName).toBe('Jurnal 2026-11-01_2026-11-30 uzi');
    expect(doc.period).toBe('01.11.2026 — 30.11.2026');
    expect(doc.sheets.map((s) => s.name)).toEqual([
      'Jurnal',
      'Xizmatlar',
      'Xulosa',
      'Bekor qilinganlar',
    ]);

    const [detail] = tables(doc, 'Jurnal');
    expect(detail!.rows).toHaveLength(7); // bekor qilingan alohida varaqda
    // 150 000 + 200 000 + 0 (qarz) − 50 000 − 30 000 + 80 000; smena qoldig'i qo'shilmaydi
    expect(totalsFor(detail!, detail!.columns)?.values.amount).toBe(350_000);
    const shift = detail!.rows.find((r) => r.v.dept === 'Smena')!;
    expect(shift.noTotal).toBe(true);
    // Konsultatsiya + UZI chekidan faqat UZI
    expect(detail!.rows[1]!.v.items).toBe('УЗИ почек');

    const [items] = tables(doc, 'Xizmatlar');
    expect(items!.rows.map((r) => r.v.service)).toEqual(['УЗИ общий', 'УЗИ почек', 'УЗИ общий']);
    expect(totalsFor(items!, items!.columns)?.values).toMatchObject({ qty: 3, amount: 400_000 });

    const summary = tables(doc, 'Xulosa');
    const svc = summary.find((t) => t.title === "Xizmatlar bo'yicha")!;
    expect(svc.rows.map((r) => [r.v.name, r.v.qty, r.v.sum])).toEqual([
      ['УЗИ общий', 2, 300_000],
      ['УЗИ почек', 1, 100_000],
    ]);
    const kpis = doc.sheets[2]!.blocks.find((b) => b.type === 'kpis');
    const k = Object.fromEntries(
      (kpis?.type === 'kpis' ? kpis.items : []).map((x) => [x.label, x.value]),
    );
    expect(k).toMatchObject({
      Yozuvlar: 7,
      Tushum: 430_000,
      Qaytarilgan: 50_000,
      Rasxot: 30_000,
      Sof: 350_000,
      'Xizmatlar qiymati': 400_000,
    });
  });

  it('qidiruvsiz — chekdagi barcha xizmatlar', () => {
    const doc = journalDoc();
    const [detail] = tables(doc, 'Jurnal');
    expect(detail!.rows[1]!.v.items).toBe('Konsultatsiya\nУЗИ почек');
  });
});

describe('Analitika hisobotlari', () => {
  const range = { from: '2026-11-01', to: '2026-11-30' };

  it('xizmatlar: tannarx yashirin bo‘lsa foyda ustunlari chiqmaydi', () => {
    const svc = {
      service_id: 's1',
      service_name: 'УЗИ общий',
      count: 4,
      revenue_uzs: 600_000,
      doctors: [{ name: 'Karimova', times: 4 }],
      daily: [{ day: '2026-11-02', count: 4, revenue: 600_000 }],
    };
    const hidden = buildServicesReport(
      { range, truncated: false, services: [{ ...svc, cost_uzs: null, cost_uzs_hidden: true }] },
      { clinic: 'K' },
    );
    const keys = tables(hidden, 'Xizmatlar')[0]!.columns.map((c) => c.key);
    expect(keys).not.toContain('profit');
    const shown = buildServicesReport(
      { range, truncated: false, services: [{ ...svc, cost_uzs: 100_000 }] },
      { clinic: 'K' },
    );
    const t = tables(shown, 'Xizmatlar')[0]!;
    expect(t.rows[0]!.v).toMatchObject({ profit: 500_000, avg: 150_000 });
  });

  it('shifokorlar va bitta shifokor (cheklar bilan)', () => {
    const doctors = [
      {
        doctor_id: 'd1',
        doctor_name: 'Karimova Dilnoza',
        visits: 2,
        patients: 2,
        revenue_uzs: 450_000,
        commission_uzs: 45_000,
        services: [{ service_name: 'УЗИ общий', count: 3, revenue_uzs: 450_000 }],
      },
    ];
    const all = buildDoctorsReport({ range, truncated: false, doctors }, { clinic: 'K' });
    expect(tables(all, 'Xizmatlar kesimida')[0]!.rows[0]!.v).toMatchObject({
      doctor: 'Karimova Dilnoza',
      count: 3,
      share: 1,
    });
    const one = buildDoctorReport(
      {
        range,
        truncated: false,
        doctors,
        visits: [
          {
            at: '2026-11-03T05:00:00Z',
            patient_name: 'Vali',
            services: [{ name: 'УЗИ общий', quantity: 2, amount_uzs: 300_000 }],
            amount_uzs: 300_000,
          },
        ],
      },
      { clinic: 'K' },
    );
    expect(one.fileName).toBe('Shifokor Karimova Dilnoza 2026-11-01_2026-11-30');
    expect(tables(one, 'Cheklar')[0]!.rows[0]!.v.services).toBe('УЗИ общий ×2');
  });
});

describe('Render (haqiqiy fayl)', () => {
  beforeAll(() => {
    // Shriftlar Vite'da URL bo'lib keladi — testda diskdan beriladi
    vi.stubGlobal('fetch', async (url: string) => {
      const name = String(url).split('?')[0]!.split('/').pop()!;
      return new Response(readFileSync(FONTS + name));
    });
  });
  afterAll(() => vi.unstubAllGlobals());

  it('Roboto: kirill bor, oʻ belgisi (U+02BB) yo‘q — o‘rnini bosuvchi kerak', () => {
    const buf = readFileSync(FONTS + 'Roboto-Regular.ttf');
    const cov = fontCoverage(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength));
    expect(cov.has('Ж'.codePointAt(0)!)).toBe(true);
    expect(cov.has('ў'.codePointAt(0)!)).toBe(true);
    expect(cov.has(0x02bb)).toBe(false);
    expect(cov.has(0x2018)).toBe(true);
  });

  it('Excel: varaqlar, sarlavha, jami formulasi (filtrga mos) va sanalar', async () => {
    const blob = await renderXlsx(journalDoc('uzi'));
    const mod = (await import('exceljs/dist/exceljs.bare.min.js')) as unknown as {
      default?: typeof import('exceljs');
    } & typeof import('exceljs');
    const ExcelJS = mod.default?.Workbook ? mod.default : mod;
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(await blob.arrayBuffer());
    expect(wb.worksheets.map((w) => w.name)).toEqual([
      'Jurnal',
      'Xizmatlar',
      'Xulosa',
      'Bekor qilinganlar',
    ]);
    const ws = wb.getWorksheet('Jurnal')!;
    expect(ws.getCell('A1').value).toBe('Shifo Plus');
    expect(ws.getCell('A2').value).toBe('Jurnal hisoboti');
    let headRow = 0;
    let totalRow = 0;
    ws.eachRow((row, n) => {
      if (row.getCell(2).value === 'Sana va vaqt') headRow = n;
      if (Object.values(row.values as unknown[]).includes('Jami')) totalRow = n;
    });
    expect(headRow).toBeGreaterThan(0);
    expect(totalRow).toBe(headRow + 8);
    const amountCol = 10;
    const total = ws.getRow(totalRow).getCell(amountCol).value as {
      formula: string;
      result: number;
    };
    expect(total.formula).toBe(`SUBTOTAL(109,J${headRow + 1}:J${headRow + 7})`);
    expect(total.result).toBe(350_000);
    // Birinchi yozuv: sana Date, summa son; smena qoldig'i — matn (jamiga kirmaydi)
    const first = ws.getRow(headRow + 1);
    expect(first.getCell(2).value).toBeInstanceOf(Date);
    expect(first.getCell(amountCol).value).toBe(150_000);
    const shiftRow = ws.getRow(headRow + 6);
    expect(shiftRow.getCell(amountCol).value).toBe('1 000 000');
    expect(ws.autoFilter).toBeTruthy();
    expect(ws.views[0]).toMatchObject({ state: 'frozen', ySplit: headRow });
  });

  it('PDF: ko‘p sahifali, shrift ichida', async () => {
    const many = Array.from({ length: 160 }, (_, i) =>
      entry({
        amount_uzs: 100_000 + i,
        patient_name: `Oʻgʻiloy ${i} — Жамшид`,
        items: [{ name: '💊 Paracetamol 500mg', quantity: 1, amount_uzs: 100_000 + i }],
      }),
    );
    const doc = buildJournalReport({
      entries: many,
      truncated: false,
      maxRows: 20_000,
      clinic: 'Shifo Plus',
      from: new Date(2026, 10, 1),
      to: new Date(2026, 10, 30),
      filters: [],
      ...labels,
    });
    const blob = await renderPdf(doc);
    const bytes = new Uint8Array(await blob.arrayBuffer());
    const head = new TextDecoder().decode(bytes.slice(0, 5));
    expect(head).toBe('%PDF-');
    const raw = new TextDecoder('latin1').decode(bytes);
    const pages = raw.match(/\/Type \/Page\b(?!s)/g)?.length ?? 0;
    expect(pages).toBeGreaterThanOrEqual(4);
    expect(raw).toContain('/FontFile2');
  }, 30_000);
});
