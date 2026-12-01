// Analitika hisobotlari: xizmatlar bo'yicha, shifokorlar bo'yicha, bitta
// shifokor (cheklari bilan) va umumiy ko'rsatkichlar — Excel va PDF.
import type { AnalyticsDoctorReport, AnalyticsServicesReport } from '@clary/api-client';

import {
  dayToDate,
  fileSafe,
  fmtDateTime,
  periodLabel,
  type ReportBlock,
  type ReportDoc,
  type ReportKpi,
  type ReportRow,
  type ReportTable,
} from './model';

type Common = { clinic: string; author?: string | null; generatedAt?: Date };

const pct = (part: number, total: number) => (total > 0 ? part / total : 0);
const avg = (sum: number, n: number) => (n > 0 ? Math.round(sum / n) : 0);
const tb = (table: ReportTable): ReportBlock => ({ type: 'table', table });

function rangeInfo(range: { from: string; to: string }) {
  const from = dayToDate(range.from);
  const to = dayToDate(range.to);
  return { period: periodLabel(from, to), tag: `${range.from}_${range.to}` };
}

function base(
  c: Common,
  title: string,
  range: { from: string; to: string },
  file: string,
  filters: ReportDoc['filters'] = [],
) {
  const r = rangeInfo(range);
  return {
    fileName: fileSafe(`${file} ${r.tag}`),
    title,
    clinic: c.clinic,
    period: r.period,
    filters,
    author: c.author,
    generatedAt: c.generatedAt ?? new Date(),
  };
}

// =============================================================================
// Xizmatlar bo'yicha
// =============================================================================
export function buildServicesReport(data: AnalyticsServicesReport, c: Common): ReportDoc {
  const s = data.services;
  // Tannarx himoyalangan maydon: ruxsati yo'q xodimga null keladi — foyda ham ko'rsatilmaydi
  const costVisible = s.length > 0 && s.every((x) => x.cost_uzs != null && !x.cost_uzs_hidden);
  const qty = s.reduce((a, x) => a + x.count, 0);
  const revenue = s.reduce((a, x) => a + x.revenue_uzs, 0);
  const cost = costVisible ? s.reduce((a, x) => a + (x.cost_uzs ?? 0), 0) : 0;

  const kpis: ReportKpi[] = [
    { label: 'Xizmat turlari', value: s.length, kind: 'int' },
    { label: 'Bajarilgan xizmatlar', value: qty, kind: 'int' },
    { label: 'Jami summa', value: revenue, kind: 'money', tone: 'success' },
    { label: "O'rtacha narx", value: avg(revenue, qty), kind: 'money' },
    ...(costVisible
      ? [
          { label: 'Tannarx', value: cost, kind: 'money' as const },
          {
            label: 'Foyda',
            value: revenue - cost,
            kind: 'money' as const,
            tone: revenue - cost >= 0 ? ('success' as const) : ('danger' as const),
            hint: `marja ${(pct(revenue - cost, revenue) * 100).toFixed(1)}%`,
          },
        ]
      : []),
  ];

  const main: ReportTable = {
    columns: [
      { key: 'n', header: '№', kind: 'int', width: 6 },
      { key: 'name', header: 'Xizmat', width: 38 },
      { key: 'count', header: 'Soni', kind: 'int', width: 9, total: 'sum' },
      { key: 'revenue', header: "Summa, so'm", kind: 'money', width: 16, total: 'sum' },
      { key: 'avg', header: "O'rtacha narx", kind: 'money', width: 14 },
      ...(costVisible
        ? [
            {
              key: 'cost',
              header: "Tannarx, so'm",
              kind: 'money' as const,
              width: 15,
              total: 'sum' as const,
            },
            {
              key: 'profit',
              header: "Foyda, so'm",
              kind: 'money' as const,
              width: 15,
              total: 'sum' as const,
            },
            { key: 'margin', header: 'Marja', kind: 'pct' as const, width: 9 },
          ]
        : []),
      { key: 'share', header: 'Ulush', kind: 'pct', width: 9 },
      { key: 'doctors', header: "Ko'rsatgan shifokorlar", width: 34 },
    ],
    rows: s.map((x, i) => {
      const profit = (x.revenue_uzs ?? 0) - (x.cost_uzs ?? 0);
      return {
        v: {
          n: i + 1,
          name: x.service_name,
          count: x.count,
          revenue: x.revenue_uzs,
          avg: avg(x.revenue_uzs, x.count),
          cost: x.cost_uzs ?? null,
          profit: costVisible ? profit : null,
          margin: costVisible ? pct(profit, x.revenue_uzs) : null,
          share: pct(x.revenue_uzs, revenue),
          doctors: x.doctors
            .slice(0, 4)
            .map((d) => `${d.name} (${d.times})`)
            .concat(x.doctors.length > 4 ? [`+${x.doctors.length - 4}`] : [])
            .join(', '),
        },
        tones: { profit: costVisible && profit < 0 ? 'danger' : undefined },
      };
    }),
    totals: {
      values: {
        share: revenue > 0 ? 1 : 0,
        avg: avg(revenue, qty),
        ...(costVisible ? { margin: pct(revenue - cost, revenue) } : {}),
      },
    },
    empty: 'Bu davrda xizmat ko‘rsatilmagan',
    main: true,
  };

  const byDoctorRows: ReportRow[] = [];
  for (const x of s) {
    const total = x.doctors.reduce((a, d) => a + d.times, 0);
    for (const d of x.doctors) {
      byDoctorRows.push({
        v: { service: x.service_name, doctor: d.name, times: d.times, share: pct(d.times, total) },
      });
    }
    if (x.doctors.length === 0) {
      byDoctorRows.push({
        v: {
          service: x.service_name,
          doctor: 'Shifokor biriktirilmagan',
          times: x.count,
          share: null,
        },
        tones: { doctor: 'muted' },
      });
    }
  }
  const byDoctor: ReportTable = {
    title: "Xizmat × shifokor (necha marta ko'rsatgan)",
    columns: [
      { key: 'service', header: 'Xizmat', width: 38 },
      { key: 'doctor', header: 'Shifokor', width: 28 },
      { key: 'times', header: 'Soni', kind: 'int', width: 9 },
      { key: 'share', header: 'Xizmatdagi ulushi', kind: 'pct', width: 12 },
    ],
    rows: byDoctorRows,
    main: true,
  };

  const dailyRows: ReportRow[] = [];
  const dayTotals = new Map<string, { count: number; revenue: number }>();
  for (const x of s) {
    for (const d of x.daily) {
      dailyRows.push({
        v: { day: dayToDate(d.day), service: x.service_name, count: d.count, revenue: d.revenue },
      });
      const t = dayTotals.get(d.day) ?? { count: 0, revenue: 0 };
      t.count += d.count;
      t.revenue += d.revenue;
      dayTotals.set(d.day, t);
    }
  }
  dailyRows.sort(
    (a, b) =>
      (a.v.day as Date).getTime() - (b.v.day as Date).getTime() ||
      Number(b.v.revenue) - Number(a.v.revenue),
  );
  const daily: ReportTable = {
    title: 'Kunlik dinamika (xizmatlar kesimida)',
    columns: [
      { key: 'day', header: 'Sana', kind: 'date', width: 13 },
      { key: 'service', header: 'Xizmat', width: 38 },
      { key: 'count', header: 'Soni', kind: 'int', width: 9, total: 'sum' },
      { key: 'revenue', header: "Summa, so'm", kind: 'money', width: 16, total: 'sum' },
    ],
    rows: dailyRows,
    totals: true,
    main: true,
  };
  const dayTable: ReportTable = {
    title: 'Kunlik dinamika',
    columns: [
      { key: 'day', header: 'Sana', kind: 'date', width: 13 },
      { key: 'count', header: 'Xizmatlar soni', kind: 'int', width: 12, total: 'sum' },
      { key: 'revenue', header: "Summa, so'm", kind: 'money', width: 16, total: 'sum' },
    ],
    rows: [...dayTotals.entries()]
      .sort((a, b) => (a[0] < b[0] ? -1 : 1))
      .map(([d, t]) => ({ v: { day: dayToDate(d), count: t.count, revenue: t.revenue } })),
    totals: true,
    pdfWidth: 0.55,
  };

  const notes: ReportBlock[] = data.truncated
    ? [
        {
          type: 'note',
          tone: 'warning',
          text: "Xizmat turlari juda ko'p — summasi eng katta 200 tasi ko'rsatildi.",
        },
      ]
    : [];

  return {
    ...base(c, "Xizmatlar bo'yicha hisobot", data.range, 'Xizmatlar hisoboti'),
    sheets: [
      { name: 'Xizmatlar', blocks: [{ type: 'kpis', items: kpis }, ...notes, tb(main)] },
      { name: 'Shifokorlar kesimida', blocks: [tb(byDoctor)] },
      ...(dailyRows.length ? [{ name: 'Kunlik', blocks: [tb(daily)] }] : []),
    ],
    pdf: {
      landscape: true,
      blocks: [
        { type: 'kpis', items: kpis },
        ...notes,
        tb(main),
        ...(dayTotals.size > 1 ? [tb(dayTable)] : []),
      ],
    },
  };
}

// =============================================================================
// Shifokorlar bo'yicha (hammasi)
// =============================================================================
export function buildDoctorsReport(data: AnalyticsDoctorReport, c: Common): ReportDoc {
  const d = data.doctors;
  const visits = d.reduce((a, x) => a + x.visits, 0);
  const revenue = d.reduce((a, x) => a + x.revenue_uzs, 0);
  const commission = d.reduce((a, x) => a + x.commission_uzs, 0);
  const active = d.filter((x) => x.visits > 0 || x.revenue_uzs > 0).length;

  const kpis: ReportKpi[] = [
    { label: 'Shifokorlar', value: d.length, kind: 'int', hint: `${active} tasi faol ishlagan` },
    { label: 'Qabullar', value: visits, kind: 'int' },
    { label: 'Xizmatlar summasi', value: revenue, kind: 'money', tone: 'success' },
    { label: "O'rtacha (1 qabul)", value: avg(revenue, visits), kind: 'money' },
    { label: 'Shifokorlar ulushi', value: commission, kind: 'money', tone: 'info' },
  ];

  const main: ReportTable = {
    columns: [
      { key: 'n', header: '№', kind: 'int', width: 6 },
      { key: 'name', header: 'Shifokor', width: 30 },
      { key: 'visits', header: 'Qabullar', kind: 'int', width: 10, total: 'sum' },
      { key: 'patients', header: 'Bemorlar', kind: 'int', width: 10 },
      { key: 'revenue', header: "Xizmatlar summasi, so'm", kind: 'money', width: 18, total: 'sum' },
      { key: 'avg', header: "O'rtacha (1 qabul)", kind: 'money', width: 15 },
      {
        key: 'commission',
        header: "Ulush (komissiya), so'm",
        kind: 'money',
        width: 18,
        total: 'sum',
      },
      { key: 'rate', header: 'Komissiya %', kind: 'pct', width: 11 },
      { key: 'share', header: 'Tushumdagi ulushi', kind: 'pct', width: 12 },
    ],
    rows: d.map((x, i) => ({
      v: {
        n: i + 1,
        name: x.doctor_name,
        visits: x.visits,
        patients: x.patients,
        revenue: x.revenue_uzs,
        avg: avg(x.revenue_uzs, x.visits),
        commission: x.commission_uzs,
        rate: pct(x.commission_uzs, x.revenue_uzs),
        share: pct(x.revenue_uzs, revenue),
      },
      tones: { name: x.visits === 0 && x.revenue_uzs === 0 ? 'muted' : undefined },
    })),
    totals: {
      values: {
        avg: avg(revenue, visits),
        rate: pct(commission, revenue),
        share: revenue > 0 ? 1 : 0,
      },
    },
    empty: 'Shifokorlar topilmadi',
    main: true,
  };

  const svcRows: ReportRow[] = [];
  for (const x of d) {
    for (const s of x.services) {
      svcRows.push({
        v: {
          doctor: x.doctor_name,
          service: s.service_name,
          count: s.count,
          revenue: s.revenue_uzs,
          share: pct(s.revenue_uzs, x.revenue_uzs),
        },
      });
    }
  }
  const svcTable: ReportTable = {
    columns: [
      { key: 'doctor', header: 'Shifokor', width: 28 },
      { key: 'service', header: 'Xizmat', width: 38 },
      { key: 'count', header: 'Soni', kind: 'int', width: 9, total: 'sum' },
      { key: 'revenue', header: "Summa, so'm", kind: 'money', width: 16, total: 'sum' },
      { key: 'share', header: 'Shifokor tushumidagi ulushi', kind: 'pct', width: 14 },
    ],
    rows: svcRows,
    totals: true,
    empty: 'Xizmatlar yo‘q',
    main: true,
  };

  const notes: ReportBlock[] = data.truncated
    ? [
        {
          type: 'note',
          tone: 'warning',
          text: "Davrda cheklar juda ko'p — xizmatlar kesimi to'liq emas, davrni qisqartiring.",
        },
      ]
    : [];

  const perDoctor: ReportBlock[] = d
    .filter((x) => x.services.length > 0)
    .flatMap((x) => [
      {
        type: 'heading' as const,
        text: x.doctor_name,
        sub: `${x.visits} qabul · ${x.patients} bemor · ulush ${x.commission_uzs.toLocaleString('ru-RU')} so'm`,
      },
      tb({
        columns: [
          { key: 'service', header: 'Xizmat', width: 40 },
          { key: 'count', header: 'Soni', kind: 'int', width: 9, total: 'sum' },
          { key: 'revenue', header: "Summa, so'm", kind: 'money', width: 16, total: 'sum' },
          { key: 'share', header: 'Ulush', kind: 'pct', width: 9 },
        ],
        rows: x.services.map((s) => ({
          v: {
            service: s.service_name,
            count: s.count,
            revenue: s.revenue_uzs,
            share: pct(s.revenue_uzs, x.revenue_uzs),
          },
        })),
        totals: { values: { share: x.revenue_uzs > 0 ? 1 : 0 } },
        pdfWidth: 0.75,
      }),
    ]);

  return {
    ...base(c, "Shifokorlar bo'yicha hisobot", data.range, 'Shifokorlar hisoboti'),
    sheets: [
      { name: 'Shifokorlar', blocks: [{ type: 'kpis', items: kpis }, ...notes, tb(main)] },
      { name: 'Xizmatlar kesimida', blocks: [...notes, tb(svcTable)] },
    ],
    pdf: {
      landscape: true,
      blocks: [
        { type: 'kpis', items: kpis },
        ...notes,
        tb(main),
        ...(perDoctor.length
          ? [
              { type: 'heading' as const, text: 'Har bir shifokor — xizmatlar kesimida' },
              ...perDoctor,
            ]
          : []),
      ],
    },
  };
}

// =============================================================================
// Bitta shifokor (cheklari bilan)
// =============================================================================
export function buildDoctorReport(data: AnalyticsDoctorReport, c: Common): ReportDoc {
  const x = data.doctors[0];
  if (!x) throw new Error('Shifokor topilmadi');
  const visits = data.visits ?? [];

  const kpis: ReportKpi[] = [
    { label: 'Qabullar', value: x.visits, kind: 'int', hint: `${visits.length} ta chek` },
    { label: 'Bemorlar', value: x.patients, kind: 'int' },
    { label: 'Xizmatlar summasi', value: x.revenue_uzs, kind: 'money', tone: 'success' },
    { label: "O'rtacha (1 qabul)", value: avg(x.revenue_uzs, x.visits), kind: 'money' },
    {
      label: 'Ulush (komissiya)',
      value: x.commission_uzs,
      kind: 'money',
      tone: 'info',
      hint:
        x.revenue_uzs > 0
          ? `${(pct(x.commission_uzs, x.revenue_uzs) * 100).toFixed(1)}%`
          : undefined,
    },
  ];

  const services: ReportTable = {
    title: 'Xizmatlar',
    columns: [
      { key: 'n', header: '№', kind: 'int', width: 6 },
      { key: 'service', header: 'Xizmat', width: 40 },
      { key: 'count', header: 'Soni', kind: 'int', width: 9, total: 'sum' },
      { key: 'revenue', header: "Summa, so'm", kind: 'money', width: 16, total: 'sum' },
      { key: 'avg', header: "O'rtacha narx", kind: 'money', width: 14 },
      { key: 'share', header: 'Ulush', kind: 'pct', width: 9 },
    ],
    rows: x.services.map((s, i) => ({
      v: {
        n: i + 1,
        service: s.service_name,
        count: s.count,
        revenue: s.revenue_uzs,
        avg: avg(s.revenue_uzs, s.count),
        share: pct(s.revenue_uzs, x.revenue_uzs),
      },
    })),
    totals: { values: { share: x.revenue_uzs > 0 ? 1 : 0 } },
    empty: 'Bu davrda xizmat yo‘q',
  };

  const checks: ReportTable = {
    title: 'Cheklar (bemorlar)',
    columns: [
      { key: 'n', header: '№', kind: 'int', width: 6 },
      { key: 'at', header: 'Sana va vaqt', kind: 'datetime', width: 16 },
      { key: 'patient', header: 'Bemor', width: 28 },
      { key: 'services', header: 'Xizmatlar', width: 44 },
      { key: 'amount', header: "Summa, so'm", kind: 'money', width: 16, total: 'sum' },
    ],
    rows: [...visits]
      .sort((a, b) => (a.at < b.at ? -1 : 1))
      .map((v, i) => ({
        v: {
          n: i + 1,
          at: new Date(v.at),
          patient: v.patient_name ?? '—',
          services: v.services
            .map((s) => (s.quantity > 1 ? `${s.name} ×${s.quantity}` : s.name))
            .join('\n'),
          amount: v.amount_uzs,
        },
      })),
    totals: true,
    empty: 'Cheklar yo‘q',
    main: true,
  };

  const notes: ReportBlock[] = data.truncated
    ? [
        {
          type: 'note',
          tone: 'warning',
          text: "Davrda cheklar juda ko'p — ro'yxat to'liq emas, davrni qisqartiring.",
        },
      ]
    : [];

  return {
    ...base(c, 'Shifokor hisoboti', data.range, `Shifokor ${x.doctor_name}`, [
      { label: 'Shifokor', value: x.doctor_name },
    ]),
    sheets: [
      { name: 'Xulosa', blocks: [{ type: 'kpis', items: kpis }, ...notes, tb(services)] },
      { name: 'Cheklar', blocks: [...notes, tb(checks)] },
    ],
    pdf: {
      landscape: false,
      blocks: [{ type: 'kpis', items: kpis }, ...notes, tb(services), tb(checks)],
    },
  };
}

// =============================================================================
// Umumiy (analitika bosh sahifasi)
// =============================================================================
export interface OverviewInput {
  range: { from: string; to: string };
  totals: Record<string, number | undefined>;
  daily: Array<{ day: string; revenue: number; expenses: number; pharmacy: number }>;
  doctors: Array<{ doctor_name: string; visits: number; patients: number; revenue: number }>;
  services: Array<{ service_name: string; count: number; revenue: number }>;
}

export function buildOverviewReport(o: OverviewInput, c: Common): ReportDoc {
  const t = o.totals;
  const k = (
    label: string,
    key: string,
    kind: 'money' | 'int' = 'money',
    tone?: ReportKpi['tone'],
    hint?: string,
  ) => (t[key] == null ? [] : [{ label, value: t[key] ?? 0, kind, tone, hint } as ReportKpi]);
  const kpis: ReportKpi[] = [
    ...k('Tushum', 'revenue_uzs', 'money', 'success', 'kassaga tushgan pul − vozvrat'),
    ...k('Rasxot', 'expenses_uzs', 'money', 'danger'),
    ...k('Maosh (to‘langan)', 'payroll_uzs'),
    ...k('Sof foyda', 'profit_uzs', 'money', (t.profit_uzs ?? 0) >= 0 ? 'success' : 'danger'),
    ...k("O'rtacha chek", 'avg_check_uzs'),
    ...k('Cheklar soni', 'transactions', 'int'),
    ...k('Yangi bemorlar', 'new_patients', 'int'),
    ...k('Qabullar', 'appointments', 'int'),
    ...k('Dorixona tushumi', 'pharmacy_revenue_uzs'),
    ...k('Dorixona foydasi', 'pharmacy_profit_uzs'),
    ...k('Qarzga berilgan', 'debt_given_uzs', 'money', 'warning'),
    ...k('Undirilgan qarz', 'debt_collected_uzs'),
    ...k("Qarz qoldig'i (davr oxiri)", 'debt_outstanding_uzs', 'money', 'danger'),
    ...k('Shifokorlar ulushi', 'commission_accrued_uzs', 'money', 'info'),
    ...k('Vozvrat', 'refunds_uzs', 'money', 'warning'),
  ];

  const daily: ReportTable = {
    title: 'Kunlik dinamika',
    columns: [
      { key: 'day', header: 'Sana', kind: 'date', width: 13 },
      { key: 'revenue', header: "Tushum, so'm", kind: 'money', width: 16, total: 'sum' },
      { key: 'expenses', header: "Rasxot, so'm", kind: 'money', width: 16, total: 'sum' },
      { key: 'pharmacy', header: "Dorixona, so'm", kind: 'money', width: 16, total: 'sum' },
    ],
    rows: o.daily.map((d) => ({
      v: { day: dayToDate(d.day), revenue: d.revenue, expenses: d.expenses, pharmacy: d.pharmacy },
    })),
    totals: true,
    main: true,
    pdfWidth: 0.8,
  };
  const docRevenue = o.doctors.reduce((a, d) => a + d.revenue, 0);
  const doctors: ReportTable = {
    title: 'Shifokorlar',
    columns: [
      { key: 'name', header: 'Shifokor', width: 30 },
      { key: 'visits', header: 'Qabullar', kind: 'int', width: 10, total: 'sum' },
      { key: 'patients', header: 'Bemorlar', kind: 'int', width: 10 },
      { key: 'revenue', header: "Xizmatlar summasi, so'm", kind: 'money', width: 18, total: 'sum' },
      { key: 'share', header: 'Ulush', kind: 'pct', width: 9 },
    ],
    rows: o.doctors.map((d) => ({
      v: {
        name: d.doctor_name,
        visits: d.visits,
        patients: d.patients,
        revenue: d.revenue,
        share: pct(d.revenue, docRevenue),
      },
    })),
    totals: { values: { share: docRevenue > 0 ? 1 : 0 } },
    empty: "Ma'lumot yo'q",
    pdfWidth: 0.85,
  };
  const services: ReportTable = {
    title: 'Eng ko‘p bajarilgan xizmatlar',
    columns: [
      { key: 'name', header: 'Xizmat', width: 38 },
      { key: 'count', header: 'Soni', kind: 'int', width: 9, total: 'sum' },
      { key: 'revenue', header: "Summa, so'm", kind: 'money', width: 16, total: 'sum' },
    ],
    rows: o.services.map((s) => ({
      v: { name: s.service_name, count: s.count, revenue: s.revenue },
    })),
    totals: true,
    empty: "Ma'lumot yo'q",
    pdfWidth: 0.75,
  };

  return {
    ...base(c, 'Analitika — umumiy hisobot', o.range, 'Analitika'),
    sheets: [
      { name: 'Umumiy', blocks: [{ type: 'kpis', items: kpis }] },
      { name: 'Kunlik', blocks: [tb(daily)] },
      { name: 'Shifokorlar', blocks: [tb(doctors)] },
      { name: 'Xizmatlar', blocks: [tb(services)] },
    ],
    pdf: {
      landscape: false,
      blocks: [
        { type: 'kpis', items: kpis },
        {
          type: 'note',
          tone: 'info',
          text: `Tushum — kassaga tushgan pul (qarzga ko'rsatilgan xizmat qarz to'langanda tushumga kiradi). Toshkent vaqti. Hisobot vaqti: ${fmtDateTime(c.generatedAt ?? new Date())}.`,
        },
        tb(daily),
        tb(doctors),
        tb(services),
      ],
    },
  };
}
