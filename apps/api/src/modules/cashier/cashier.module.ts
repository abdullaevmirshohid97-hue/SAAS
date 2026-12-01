import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  ForbiddenException,
  Get,
  Injectable,
  Module,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { z } from 'zod';

import { Audit } from '../../common/decorators/audit.decorator';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { Roles } from '../../common/decorators/roles.decorator';
import { emitReportEvent } from '../../common/events/report-events';
import { assertWithinApprovalLimit } from '../../common/approval-limits';
import { SupabaseService } from '../../common/services/supabase.service';
import { fetchAllRows } from '../../common/fetch-all';
import { networkPatientScope } from '../../common/network/network-scope';
import { isIsoDay, presetRange } from '../../common/tashkent-range';
import { comparisonRange, type PeriodPreset } from '@clary/utils';

const PERIOD_PRESETS = new Set<string>([
  'today',
  'yesterday',
  'week',
  'month',
  'prev_month',
  'cycle_current',
  'cycle',
  'year',
  'custom',
]);

// -----------------------------------------------------------------------------
// Schemas
// -----------------------------------------------------------------------------
// Pul manbai — kassa drawer (bugungi tushum) yoki seyf (encashment qoldig'i).
// Default cash_drawer eski xulq saqlash uchun.
const CASHIER_SOURCE = z.enum(['cash_drawer', 'safe']);
export type CashierSource = z.infer<typeof CASHIER_SOURCE>;

const ExpenseSchema = z.object({
  category_id: z.string().uuid().optional(),
  amount_uzs: z.number().int().positive(),
  description: z.string().optional(),
  supplier_id: z.string().uuid().optional(),
  payment_method: z
    .enum(['cash', 'card', 'transfer', 'click', 'payme', 'uzum', 'kaspi', 'humo', 'uzcard'])
    .optional(),
  expense_date: z.string().optional(),
  receipt_url: z.string().url().optional(),
  source: CASHIER_SOURCE.optional(),
  register: z.enum(['reception', 'inpatient']).optional(),
});

const EXPENSE_METHODS = [
  'cash',
  'card',
  'transfer',
  'click',
  'payme',
  'uzum',
  'kaspi',
  'humo',
  'uzcard',
] as const;

const PAYMENT_METHOD = z.enum([
  'cash',
  'card',
  'transfer',
  'click',
  'payme',
  'humo',
  'uzcard',
  'uzum',
  'kaspi',
]);

// Vozvrat (mijozga pul qaytarish — bemorga emas, masalan, xizmat berilmadi)
const RefundSchema = z.object({
  patient_id: z.string().uuid(),
  amount_uzs: z.number().int().positive(),
  payment_method: PAYMENT_METHOD,
  reason: z.string().min(1).max(500),
  // Asl tranzaksiya (qaysi tx uchun refund) — ixtiyoriy
  refund_of_transaction_id: z.string().uuid().optional(),
  source: CASHIER_SOURCE.optional(),
});

// Bemor depozitidan naqd pul chiqarish (depozit qoldig'ini qaytarish)
const DepositWithdrawSchema = z.object({
  patient_id: z.string().uuid(),
  amount_uzs: z.number().int().positive(),
  payment_method: PAYMENT_METHOD,
  reason: z.string().max(500).optional(),
  source: CASHIER_SOURCE.optional(),
});

// Qarz to'lash — qarzdor bemor pul keltirdi
const DebtPaymentSchema = z.object({
  patient_id: z.string().uuid(),
  amount_uzs: z.number().int().positive(),
  payment_method: PAYMENT_METHOD,
  notes: z.string().max(500).optional(),
});

// -----------------------------------------------------------------------------
// Service
// -----------------------------------------------------------------------------
@Injectable()
export class CashierService {
  constructor(private readonly supabase: SupabaseService) {}

  // KPIs for today / yesterday / this month — used on the cashier dashboard.
  async kpis(clinicId: string, register: string = 'reception') {
    const admin = this.supabase.admin();
    // Kun/oy chegarasi TOSHKENT bo'yicha (server local emas) — analitika viewlar
    // bilan izchil. O'zbekiston UTC+5, DST yo'q → '+05:00' ofset bilan.
    const tk = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Tashkent' }); // YYYY-MM-DD
    const yd = new Date(`${tk}T00:00:00Z`);
    yd.setUTCDate(yd.getUTCDate() - 1);
    const tkYesterday = yd.toISOString().slice(0, 10);
    const todayStart = new Date(`${tk}T00:00:00+05:00`);
    const yesterdayStart = new Date(`${tkYesterday}T00:00:00+05:00`);
    const monthStart = new Date(`${tk.slice(0, 7)}-01T00:00:00+05:00`);
    // expense_date — DATE ustun; Toshkent oy boshi sana-stringi (toISOString
    // slice UTC siljishi bilan oldingi oyni berib qo'yardi).
    const monthStartDate = `${tk.slice(0, 7)}-01`;

    // Faol smena — bugungi kassa shu smena bo'yicha hisoblanadi. Smena
    // yopilganda kassa avtomatik 0 ga tushadi (yangi smena ochilmaguncha).
    const { data: activeShiftRow } = await admin
      .from('shifts')
      .select('id')
      .eq('clinic_id', clinicId)
      .is('closed_at', null)
      .order('opened_at', { ascending: false })
      .limit(1)
      .maybeSingle();
    const activeShiftId = (activeShiftRow as { id?: string } | null)?.id ?? null;

    // Barcha so'rovlar SAHIFALAB (PostgREST 1000 qator chegarasi oylik tushumni
    // jimgina kesardi) va to'lov oyoqlari bo'yicha (aralash to'lovda qarz qismi
    // ajraladi).
    const legs = (build: (q: ReturnType<typeof legsBase>) => ReturnType<typeof legsBase>) =>
      fetchAllRows<{ amount_uzs: number; kind: string; method: string }>((a, b) =>
        build(legsBase()).order('created_at').order('transaction_id').order('method').range(a, b),
      );
    const legsBase = () =>
      admin
        .from('transaction_payment_legs')
        .select('amount_uzs, kind, method, created_at, transaction_id')
        .eq('clinic_id', clinicId)
        .eq('register', register)
        .eq('is_void', false);

    // Bugungi va kechagi tushum kun bo'yicha (smena ahamiyatsiz) — dashboard
    // 'Bugungi tushum' karti shu raqamlarni ko'rsatadi. Smenadagi tushum
    // alohida `today` da (cashier.tsx sahifasi uchun).
    const [
      todayData,
      yesterdayData,
      monthData,
      monthExpenses,
      openShifts,
      todayTotalData,
      monthPayoutRows,
    ] = await Promise.all([
      // Faol smena tushumi (smena yo'q bo'lsa bo'sh)
      activeShiftId ? legs((q) => q.eq('shift_id', activeShiftId)) : Promise.resolve([]),
      legs((q) =>
        q
          .gte('created_at', yesterdayStart.toISOString())
          .lt('created_at', todayStart.toISOString()),
      ),
      legs((q) => q.gte('created_at', monthStart.toISOString())),
      fetchAllRows<{ amount_uzs: number }>((a, b) =>
        admin
          .from('expenses')
          .select('id, amount_uzs')
          .eq('clinic_id', clinicId)
          .eq('register', register)
          .eq('is_void', false)
          .gte('expense_date', monthStartDate)
          .order('id')
          .range(a, b),
      ),
      admin.from('shifts').select('id').eq('clinic_id', clinicId).is('closed_at', null),
      legs((q) => q.gte('created_at', todayStart.toISOString())),
      // Oylik maosh to'lovi (paid payouts) — informativ (foydaga kirmaydi).
      register === 'reception'
        ? fetchAllRows<{ net_uzs: number }>((a, b) =>
            admin
              .from('doctor_payouts')
              .select('id, net_uzs')
              .eq('clinic_id', clinicId)
              .eq('status', 'paid')
              .gte('paid_at', monthStart.toISOString())
              .order('id')
              .range(a, b),
          )
        : Promise.resolve([] as Array<{ net_uzs: number }>),
    ]);
    const todayRows = { data: todayData };
    const yesterdayRows = { data: yesterdayData };
    const monthRows = { data: monthData };
    const todayTotalRows = { data: todayTotalData };
    // kecha jami — `yesterday` bilan bir xil manba (legacy maydon)
    const yesterdayTotalRows = yesterdayRows;

    const sum = (rows: unknown[] | null | undefined) => {
      let total = 0;
      const byMethod: Record<string, number> = {};
      for (const r of rows ?? []) {
        const row = r as {
          amount_uzs: number;
          kind: string;
          payment_method?: string;
          method?: string;
        };
        // DAROMAD = faqat to'lov (payment) − vozvrat (refund). Inkasatsiya/tuzatish
        // (kind='adjustment') ICHKI naqd ko'chirish — daromad EMAS, hisobga olinmaydi.
        // (Seyfga pul olinsa "tushum"/"foyda" kamayib ketmasligi uchun.)
        if (row.kind === 'adjustment') continue;
        const raw = Number(row.amount_uzs ?? 0);
        // refund — har doim CHIQIM (saqlangan belgidan qat'i nazar manfiy);
        // payment o'z belgisi bilan (manfiy payment ham chiqim). Avval
        // sign=−1 manfiy refundga qo'shilib double-negative (daromad oshardi).
        const v = row.kind === 'refund' ? -Math.abs(raw) : raw;
        // View'da 'method', transactions'da 'payment_method' (mixed → legs).
        const pm = row.payment_method ?? row.method;
        // Qarzga berilgan summa kassaga tushmagan — TUSHUM EMAS (qarz to'langanda
        // naqd/karta bo'lib tushadi; aks holda ikki marta sanalardi). Usullar
        // kesimida "debt" alohida ko'rinib turadi.
        if (pm !== 'debt') total += v;
        if (pm) byMethod[pm] = (byMethod[pm] ?? 0) + v;
      }
      return { total, byMethod };
    };

    const today = sum(todayRows.data);
    const yesterday = sum(yesterdayRows.data);
    const month = sum(monthRows.data);
    const todayTotal = sum(todayTotalRows.data);
    const yesterdayTotal = sum(yesterdayTotalRows.data);
    const monthExpTotal = monthExpenses.reduce(
      (a: number, r: { amount_uzs: number }) => a + Number(r.amount_uzs ?? 0),
      0,
    );
    const monthPayroll = monthPayoutRows.reduce(
      (a: number, r: { net_uzs: number }) => a + Number(r.net_uzs ?? 0),
      0,
    );

    const admin2 = this.supabase.admin();
    const [pharmDebtRows, ledgerDebtRows, monthPharmRows] = await Promise.all([
      fetchAllRows<{ debt_uzs: number }>((a, b) =>
        admin2
          .from('pharmacy_sales')
          .select('id, debt_uzs')
          .eq('clinic_id', clinicId)
          .eq('is_void', false)
          .gt('debt_uzs', 0)
          .order('id')
          .range(a, b),
      ),
      fetchAllRows<{ patient_id: string; amount_uzs: number }>((a, b) =>
        admin2
          .from('patient_ledger')
          .select('id, patient_id, amount_uzs')
          .eq('clinic_id', clinicId)
          .order('id')
          .range(a, b),
      ),
      // Oylik dorixona sof foydasi (profit_uzs) — umumiy foydaga qo'shiladi.
      // Dorixona reception tomonda; statsionar registri uchun hisobga olinmaydi.
      register === 'reception'
        ? fetchAllRows<{ items: Array<{ profit_uzs: number }> | null }>((a, b) =>
            admin2
              .from('pharmacy_sales')
              .select('id, items:pharmacy_sale_items(profit_uzs)')
              .eq('clinic_id', clinicId)
              .eq('is_void', false)
              .gte('created_at', monthStart.toISOString())
              .order('id')
              .range(a, b),
          )
        : Promise.resolve([] as Array<{ items: Array<{ profit_uzs: number }> | null }>),
    ]);
    const monthPharmacyProfit = monthPharmRows.reduce(
      (a, s) => a + (s.items ?? []).reduce((b, it) => b + Number(it.profit_uzs ?? 0), 0),
      0,
    );

    // Oylik ishlangan komissiya (ACCRUAL mehnat xarajati) — foydadan ayriladi.
    // Maosh TO'LOVI emas: doktor ulushi xizmat ko'rsatilganda hisoblanadi.
    // Statsionar registri uchun reception komissiyasi hisobga olinmaydi.
    const monthCommissionAccrued =
      register === 'reception'
        ? (
            await fetchAllRows<{ amount_uzs: number }>((a, b) =>
              admin2
                .from('doctor_commissions')
                .select('id, amount_uzs')
                .eq('clinic_id', clinicId)
                .neq('status', 'reversed')
                .gte('created_at', monthStart.toISOString())
                .order('id')
                .range(a, b),
            )
          ).reduce((a, r) => a + Number(r.amount_uzs ?? 0), 0)
        : 0;

    const pharmacy_debt = pharmDebtRows.reduce(
      (a: number, r: { debt_uzs: number }) => a + Number(r.debt_uzs ?? 0),
      0,
    );

    // Group ledger by patient, sum amounts; negative balance = debt
    const patientBalances = new Map<string, number>();
    for (const r of ledgerDebtRows) {
      patientBalances.set(
        r.patient_id,
        (patientBalances.get(r.patient_id) ?? 0) + Number(r.amount_uzs),
      );
    }
    const inpatient_debt = Array.from(patientBalances.values())
      .filter((b) => b < 0)
      .reduce((a, b) => a + Math.abs(b), 0);

    return {
      // Smena bo'yicha (legacy — cashier.tsx ishlatadi)
      today: today.total,
      yesterday: yesterday.total,
      // Kun bo'yicha jami (dashboard.tsx 'Bugungi tushum' ishlatadi)
      today_total: todayTotal.total,
      yesterday_total: yesterdayTotal.total,
      month_revenue: month.total,
      month_expenses: monthExpTotal,
      // month_payroll — maosh TO'LOVI (pul harakati), informativ. Foydaga KIRMAYDI.
      month_payroll: monthPayroll,
      month_commission_accrued: monthCommissionAccrued,
      month_pharmacy_profit: monthPharmacyProfit,
      // ACCRUAL: foyda = daromad − rasxot − ishlangan komissiya + dorixona foydasi.
      // (Maosh to'lovi emas — aks holda yig'ilgan maosh to'langan oy foydasi qulardi.)
      month_profit: month.total - monthExpTotal - monthCommissionAccrued + monthPharmacyProfit,
      by_payment_method_today: today.byMethod,
      by_payment_method_today_total: todayTotal.byMethod,
      open_shifts: (openShifts.data ?? []).length,
      pharmacy_debt,
      inpatient_debt,
    };
  }

  // Cash flow report — har payment_method bo'yicha kirim/chiqim balansi.
  // Kirim: payment kind tx
  // Chiqim: refund kind tx + adjustment (manfiy) + expenses cash
  async cashFlow(clinicId: string, from: string, to: string, register: string = 'reception') {
    const admin = this.supabase.admin();
    const [txRes, expRes] = await Promise.all([
      // Aralash to'lovlarni usul bo'yicha to'g'ri ko'rsatish uchun legs view'idan.
      admin
        .from('transaction_payment_legs')
        .select('method, kind, amount_uzs, notes')
        .eq('clinic_id', clinicId)
        .eq('register', register)
        .eq('is_void', false)
        .gte('created_at', from)
        .lte('created_at', to),
      admin
        .from('expenses')
        .select('payment_method, amount_uzs')
        .eq('clinic_id', clinicId)
        .eq('register', register)
        .eq('is_void', false)
        .gte('expense_date', from.slice(0, 10))
        .lte('expense_date', to.slice(0, 10)),
    ]);

    const methods: Record<
      string,
      { method: string; in_uzs: number; out_uzs: number; net_uzs: number }
    > = {};
    const m = (key: string) => {
      if (!methods[key]) {
        methods[key] = { method: key, in_uzs: 0, out_uzs: 0, net_uzs: 0 };
      }
      return methods[key]!;
    };

    for (const r of (txRes.data ?? []) as Array<{
      method: string;
      kind: string;
      amount_uzs: number;
      notes: string | null;
    }>) {
      const amount = Number(r.amount_uzs ?? 0);
      // Inkassatsiya (kassadan seyfga) — ichki ko'chirma, to'lov usuli oqimi
      // EMAS. Alohida '__transfer__' qatorida (aks holda 'Naqd' chiqimiga
      // qo'shilib, vozvrat bilan aralashib ketardi — audit A2).
      if (r.kind === 'adjustment' && (r.notes ?? '').toLowerCase().includes('inkasatsiya')) {
        m('__transfer__').out_uzs += Math.abs(amount);
        continue;
      }
      const row = m(r.method);
      if (r.kind === 'refund' || amount < 0) {
        row.out_uzs += Math.abs(amount);
      } else {
        row.in_uzs += amount;
      }
    }
    for (const r of (expRes.data ?? []) as Array<{
      payment_method: string | null;
      amount_uzs: number;
    }>) {
      const row = m(r.payment_method ?? 'cash');
      row.out_uzs += Number(r.amount_uzs ?? 0);
    }
    for (const row of Object.values(methods)) {
      row.net_uzs = row.in_uzs - row.out_uzs;
    }
    return Object.values(methods).sort((a, b) => b.in_uzs - a.in_uzs);
  }

  // Seyf yozuvlari to'liq ro'yxat — kirim (encashment + manual deposit) va
  // chiqim (source='safe' bo'lgan tx/expense). Har yozuv: sana, summa,
  // sabab, kim qildi, edit/delete uchun ref_id.
  async safeEntries(clinicId: string, params: { limit?: number; register?: string } = {}) {
    const admin = this.supabase.admin();
    const limit = params.limit ?? 200;
    const register = params.register ?? 'reception';

    const [encashRes, txOutRes, expOutRes, manualDepRes, payoutOutRes] = await Promise.all([
      // 1) Encashment kirim — kassadan seyfga (notes LIKE 'Inkasatsiya%')
      admin
        .from('transactions')
        .select(
          'id, amount_uzs, notes, created_at, kind, payment_method, ' +
            'cashier:profiles!transactions_cashier_id_fkey(full_name)',
        )
        .eq('clinic_id', clinicId)
        .eq('register', register)
        .eq('is_void', false)
        .eq('kind', 'adjustment')
        .eq('payment_method', 'cash')
        .lt('amount_uzs', 0)
        .order('created_at', { ascending: false })
        .limit(limit),
      // 2) Seyfdan chiqim — source='safe' transactions
      admin
        .from('transactions')
        .select(
          'id, amount_uzs, kind, notes, created_at, payment_method, ' +
            'patient:patients(id, full_name), ' +
            'cashier:profiles!transactions_cashier_id_fkey(full_name)',
        )
        .eq('clinic_id', clinicId)
        .eq('register', register)
        .eq('is_void', false)
        .eq('source', 'safe')
        .order('created_at', { ascending: false })
        .limit(limit),
      // 3) Seyfdan chiqim — source='safe' expenses
      admin
        .from('expenses')
        .select(
          'id, amount_uzs, description, created_at, expense_date, payment_method, ' +
            'category:expense_categories(id, name_i18n), ' +
            'recorder:profiles!expenses_recorded_by_fkey(full_name)',
        )
        .eq('clinic_id', clinicId)
        .eq('register', register)
        .eq('is_void', false)
        .eq('source', 'safe')
        .order('created_at', { ascending: false })
        .limit(limit),
      // 4) Manual deposit — safe_deposits jadvali (yangi)
      admin
        .from('safe_deposits')
        .select(
          'id, amount_uzs, reason, created_at, ' +
            'recorder:profiles!safe_deposits_recorded_by_fkey(full_name)',
        )
        .eq('clinic_id', clinicId)
        .eq('register', register)
        .eq('is_void', false)
        .order('created_at', { ascending: false })
        .limit(limit),
      // 5) Payroll payouts seyfdan — faqat reception registriga.
      register === 'reception'
        ? admin
            .from('doctor_payouts')
            .select(
              'id, net_uzs, paid_at, method, doctor:profiles!doctor_payouts_doctor_id_fkey(full_name), payer:profiles!doctor_payouts_paid_by_fkey(full_name)',
            )
            .eq('clinic_id', clinicId)
            .eq('source', 'safe')
            .eq('status', 'paid')
            .order('paid_at', { ascending: false })
            .limit(limit)
        : Promise.resolve({ data: [] as unknown[] }),
    ]);

    type Entry = {
      id: string;
      ref_type:
        | 'encashment'
        | 'manual_deposit'
        | 'safe_refund'
        | 'safe_expense'
        | 'safe_adjustment'
        | 'safe_payroll';
      ref_id: string;
      direction: 'in' | 'out';
      amount_uzs: number;
      reason: string;
      created_at: string;
      author: string | null;
      editable: boolean;
    };

    const entries: Entry[] = [];

    // Encashment kirim (notes LIKE 'Inkasatsiya')
    for (const r of (encashRes.data ?? []) as unknown as Array<{
      id: string;
      amount_uzs: number;
      notes: string | null;
      created_at: string;
      cashier: { full_name: string } | null;
    }>) {
      if ((r.notes ?? '').toLowerCase().includes('inkasatsiya')) {
        entries.push({
          id: `enc-${r.id}`,
          ref_type: 'encashment',
          ref_id: r.id,
          direction: 'in',
          amount_uzs: Math.abs(Number(r.amount_uzs ?? 0)),
          reason: r.notes ?? 'Inkasatsiya',
          created_at: r.created_at,
          author: r.cashier?.full_name ?? null,
          editable: true,
        });
      }
    }

    // Seyfdan chiqim — refund/adjustment
    for (const r of (txOutRes.data ?? []) as unknown as Array<{
      id: string;
      amount_uzs: number;
      kind: string;
      notes: string | null;
      created_at: string;
      payment_method: string;
      patient: { id: string; full_name: string } | null;
      cashier: { full_name: string } | null;
    }>) {
      const amt = Number(r.amount_uzs ?? 0);
      const refType = r.kind === 'refund' ? 'safe_refund' : 'safe_adjustment';
      entries.push({
        id: `tx-${r.id}`,
        ref_type: refType,
        ref_id: r.id,
        direction: 'out',
        amount_uzs: Math.abs(amt),
        reason: r.notes ?? (r.patient?.full_name ? `Vozvrat: ${r.patient.full_name}` : 'Chiqim'),
        created_at: r.created_at,
        author: r.cashier?.full_name ?? null,
        editable: true,
      });
    }

    // Seyfdan chiqim — expenses
    for (const r of (expOutRes.data ?? []) as unknown as Array<{
      id: string;
      amount_uzs: number;
      description: string | null;
      created_at: string;
      category: { name_i18n: Record<string, string> } | null;
      recorder: { full_name: string } | null;
    }>) {
      const catName =
        r.category?.name_i18n?.['uz-Latn'] ?? r.category?.name_i18n?.['en'] ?? 'Rasxot';
      entries.push({
        id: `exp-${r.id}`,
        ref_type: 'safe_expense',
        ref_id: r.id,
        direction: 'out',
        amount_uzs: Number(r.amount_uzs ?? 0),
        reason: r.description ? `${catName}: ${r.description}` : catName,
        created_at: r.created_at,
        author: r.recorder?.full_name ?? null,
        editable: true,
      });
    }

    // Manual deposit kirim
    for (const r of (manualDepRes.data ?? []) as unknown as Array<{
      id: string;
      amount_uzs: number;
      reason: string | null;
      created_at: string;
      recorder: { full_name: string } | null;
    }>) {
      entries.push({
        id: `dep-${r.id}`,
        ref_type: 'manual_deposit',
        ref_id: r.id,
        direction: 'in',
        amount_uzs: Number(r.amount_uzs ?? 0),
        reason: r.reason ?? "Seyfga pul qo'shish",
        created_at: r.created_at,
        author: r.recorder?.full_name ?? null,
        editable: true,
      });
    }

    // Payroll seyfdan to'langan
    for (const r of (payoutOutRes.data ?? []) as unknown as Array<{
      id: string;
      net_uzs: number;
      paid_at: string;
      method: string | null;
      doctor: { full_name: string } | null;
      payer: { full_name: string } | null;
    }>) {
      entries.push({
        id: `pay-${r.id}`,
        ref_type: 'safe_payroll',
        ref_id: r.id,
        direction: 'out',
        amount_uzs: Number(r.net_uzs ?? 0),
        reason: `Maosh: ${r.doctor?.full_name ?? '—'}`,
        created_at: r.paid_at,
        author: r.payer?.full_name ?? null,
        editable: false,
      });
    }

    // Vaqt bo'yicha sortlash (yangi birinchi)
    entries.sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());

    return entries.slice(0, limit);
  }

  // Seyfga qo'lda pul qo'shish (encashment'dan tashqari).
  // Masalan, klinika egasi eski naqd pulni seyfga qo'yadi.
  async addSafeDeposit(
    clinicId: string,
    userId: string,
    body: { amount_uzs: number; reason: string; register?: string },
  ) {
    const { data, error } = await this.supabase
      .admin()
      .from('safe_deposits')
      .insert({
        clinic_id: clinicId,
        amount_uzs: body.amount_uzs,
        reason: body.reason,
        register: body.register ?? 'reception',
        recorded_by: userId,
      })
      .select('id, amount_uzs, reason, created_at')
      .single();
    if (error) throw new BadRequestException(error.message);
    return data;
  }

  // Manual deposit edit (sabab/summa o'zgartirish)
  async updateSafeDeposit(
    clinicId: string,
    id: string,
    body: { amount_uzs?: number; reason?: string },
  ) {
    const patch: Record<string, unknown> = {};
    if (body.amount_uzs != null) patch.amount_uzs = body.amount_uzs;
    if (body.reason != null) patch.reason = body.reason;
    if (Object.keys(patch).length === 0) {
      throw new BadRequestException("Hech narsa o'zgartirilmadi");
    }
    const { error } = await this.supabase
      .admin()
      .from('safe_deposits')
      .update(patch)
      .eq('clinic_id', clinicId)
      .eq('id', id);
    if (error) throw new BadRequestException(error.message);
    return { ok: true };
  }

  // Manual deposit delete (soft — is_void=true)
  async deleteSafeDeposit(clinicId: string, userId: string, id: string) {
    const { error } = await this.supabase
      .admin()
      .from('safe_deposits')
      .update({
        is_void: true,
        voided_at: new Date().toISOString(),
        voided_by: userId,
      })
      .eq('clinic_id', clinicId)
      .eq('id', id);
    if (error) throw new BadRequestException(error.message);
    return { ok: true };
  }

  // Seyf balansi — encashment yig'indisi minus seyfdan chiqarilgan
  // (refund/expense source='safe').
  // Encashment = tx kind='adjustment' + amount<0 + payment_method='cash' +
  //              notes LIKE 'Inkasatsiya%' (yoki source='cash_drawer' + kind='adjustment')
  // Aslida har encashment kassadan seyfga pul ko'chiradi.
  async safeBalance(clinicId: string, register: string = 'reception') {
    const admin = this.supabase.admin();
    const [encashRes, manualDepRes, txOutRes, expOutRes, payoutOutRes] = await Promise.all([
      admin
        .from('transactions')
        .select('amount_uzs, notes')
        .eq('clinic_id', clinicId)
        .eq('register', register)
        .eq('is_void', false)
        .eq('kind', 'adjustment')
        .eq('payment_method', 'cash')
        .lt('amount_uzs', 0),
      admin
        .from('safe_deposits')
        .select('amount_uzs')
        .eq('clinic_id', clinicId)
        .eq('register', register)
        .eq('is_void', false),
      admin
        .from('transactions')
        .select('amount_uzs, kind')
        .eq('clinic_id', clinicId)
        .eq('register', register)
        .eq('is_void', false)
        .eq('source', 'safe'),
      admin
        .from('expenses')
        .select('amount_uzs')
        .eq('clinic_id', clinicId)
        .eq('register', register)
        .eq('is_void', false)
        .eq('source', 'safe'),
      // Payroll payouts seyfdan to'langan — faqat reception registriga.
      register === 'reception'
        ? admin
            .from('doctor_payouts')
            .select('net_uzs')
            .eq('clinic_id', clinicId)
            .eq('source', 'safe')
            .eq('status', 'paid')
        : Promise.resolve({ data: [] as Array<{ net_uzs: number }> }),
    ]);

    let encashed = 0;
    for (const r of (encashRes.data ?? []) as Array<{ amount_uzs: number; notes: string | null }>) {
      if ((r.notes ?? '').toLowerCase().includes('inkasatsiya')) {
        encashed += Math.abs(Number(r.amount_uzs ?? 0));
      }
    }
    let manualDeposited = 0;
    for (const r of (manualDepRes.data ?? []) as Array<{ amount_uzs: number }>) {
      manualDeposited += Number(r.amount_uzs ?? 0);
    }
    // Naqdsiz to'lovdan SEYFGA olingan pul ham seyfda turadi (bankomat/kassadan
    // naqd yechib seyfga qo'yilgan). Busiz seyfdagi haqiqiy pul tizimdagidan
    // ko'p bo'lib qolardi.
    const { data: n2s } = await admin.rpc('cashier_noncash_to_safe', {
      p_clinic: clinicId,
      p_register: register,
    });
    const noncashToSafe = Number((Array.isArray(n2s) ? n2s[0] : n2s) ?? 0) || 0;
    let outFromSafe = 0;
    for (const r of (txOutRes.data ?? []) as Array<{ amount_uzs: number; kind: string }>) {
      outFromSafe += Math.abs(Number(r.amount_uzs ?? 0));
    }
    for (const r of (expOutRes.data ?? []) as Array<{ amount_uzs: number }>) {
      outFromSafe += Number(r.amount_uzs ?? 0);
    }
    for (const r of (payoutOutRes.data ?? []) as Array<{ net_uzs: number }>) {
      outFromSafe += Number(r.net_uzs ?? 0);
    }

    const totalIn = encashed + manualDeposited + noncashToSafe;
    return {
      encashed_total_uzs: encashed,
      manual_deposited_uzs: manualDeposited,
      noncash_to_safe_uzs: noncashToSafe,
      total_in_uzs: totalIn,
      withdrawn_from_safe_uzs: outFromSafe,
      safe_balance_uzs: totalIn - outFromSafe,
    };
  }

  // Seyfga o'tmagan naqd (drawer cash on hand) — kassada yig'ilgan, lekin hali
  // inkasatsiya qilinmagan (seyfga o'tmagan) naqd pul.
  // = naqd kirim − naqd chiqim(drawer: refund/expense/maosh) − inkasatsiya(seyfga).
  // Eslatma: boshlang'ich float (smena opening_cash) bu hisobga KIRMAYDI —
  // faqat operatsiyalardan yig'ilgan naqd. drawer + safe = jami operatsion naqd.
  async cashOnHand(clinicId: string, register: string = 'reception') {
    const admin = this.supabase.admin();

    // ⚠️ KRITIK: yig'indi BAZADA hisoblanadi (cashier_cash_on_hand RPC).
    // Ilgari bu yerda `transaction_payment_legs` JS'ga to'liq o'qilardi, lekin
    // PostgREST javobni STANDART 1000 QATOR bilan cheklaydi va bu haqda hech
    // qanday ogohlantirish bermaydi. MAGNUS'da 1613 ta naqd yozuv bor edi →
    // ekranda 5 650 000 ko'rinardi, haqiqiy raqam esa 28 260 000 (22 610 000
    // so'm kam!). Bundan tashqari `assertCashOut` shu raqamga qarab
    // inkasatsiyani bloklardi — kassir bor pulni seyfga o'tkaza olmasdi.
    const { data: rpc, error: rpcErr } = await admin.rpc('cashier_cash_on_hand', {
      p_clinic: clinicId,
      p_register: register,
    });
    const row = (Array.isArray(rpc) ? rpc[0] : rpc) as
      | {
          cash_in_uzs: number;
          refunds_uzs: number;
          encashed_uzs: number;
          adjustments_uzs: number;
          expenses_uzs: number;
          payroll_uzs: number;
          cash_on_hand_uzs: number;
        }
      | undefined;
    if (!rpcErr && row) {
      return {
        cash_on_hand_uzs: Number(row.cash_on_hand_uzs ?? 0),
        cash_in_uzs: Number(row.cash_in_uzs ?? 0),
        encashed_to_safe_uzs: Number(row.encashed_uzs ?? 0),
        cash_out_uzs:
          Number(row.refunds_uzs ?? 0) +
          Number(row.expenses_uzs ?? 0) +
          Number(row.payroll_uzs ?? 0),
        adjustments_uzs: Number(row.adjustments_uzs ?? 0),
      };
    }
    // RPC hali qo'llanmagan bo'lsa (eski baza) — eski yo'l bilan hisoblaymiz.
    // DIQQAT: bu yo'lda 1000 qator cheklovi qaytadi, lekin butunlay ishlamay
    // qolgandan ko'ra yaxshiroq. Migratsiya qo'llansa bu yerga tushilmaydi.
    console.warn(
      `[cashier] cashier_cash_on_hand RPC ishlamadi (${rpcErr?.message ?? 'bo‘sh javob'}) — ` +
        'eski (1000 qator bilan cheklangan) yo‘lga tushildi. Migratsiya qo‘llanganini tekshiring.',
    );
    const [txRes, expRes, payoutRes] = await Promise.all([
      // Naqd oyoqlar (mixed payment'ning naqd qismi ham) — view'dan, register bo'yicha.
      admin
        .from('transaction_payment_legs')
        .select('amount_uzs, kind, tx_source, notes')
        .eq('clinic_id', clinicId)
        .eq('register', register)
        .eq('is_void', false)
        .eq('method', 'cash'),
      admin
        .from('expenses')
        .select('amount_uzs, source, payment_method')
        .eq('clinic_id', clinicId)
        .eq('register', register)
        .eq('is_void', false),
      // Maosh klinika darajasida (reception kassasidan) — faqat reception registriga.
      register === 'reception'
        ? admin
            .from('doctor_payouts')
            .select('net_uzs, source, method')
            .eq('clinic_id', clinicId)
            .eq('status', 'paid')
        : Promise.resolve({
            data: [] as Array<{ net_uzs: number; source: string | null; method: string | null }>,
          }),
    ]);

    let cashIn = 0; // payment cash (kirim)
    let refundsOut = 0; // drawer cash refunds
    let encashed = 0; // inkasatsiya (seyfga o'tdi)
    let adjOther = 0; // boshqa naqd tuzatishlar (signed)
    for (const r of (txRes.data ?? []) as Array<{
      amount_uzs: number;
      kind: string;
      tx_source: string | null;
      notes: string | null;
    }>) {
      if (r.tx_source === 'safe') continue; // seyf harakatlari drawer'ga ta'sir qilmaydi
      const amt = Number(r.amount_uzs ?? 0);
      if (r.kind === 'payment') cashIn += amt;
      else if (r.kind === 'refund') refundsOut += Math.abs(amt);
      else if (r.kind === 'adjustment') {
        if ((r.notes ?? '').toLowerCase().includes('inkasatsiya')) encashed += Math.abs(amt);
        else adjOther += amt; // cash_correction (+/-)
      }
    }

    let cashExpenses = 0;
    for (const e of (expRes.data ?? []) as Array<{
      amount_uzs: number;
      source: string | null;
      payment_method: string | null;
    }>) {
      if (e.source === 'safe') continue;
      if ((e.payment_method ?? 'cash') !== 'cash') continue;
      cashExpenses += Number(e.amount_uzs ?? 0);
    }

    let cashPayroll = 0;
    for (const p of (payoutRes.data ?? []) as Array<{
      net_uzs: number;
      source: string | null;
      method: string | null;
    }>) {
      if (p.source === 'safe') continue;
      if ((p.method ?? 'cash') !== 'cash') continue;
      cashPayroll += Number(p.net_uzs ?? 0);
    }

    const cashOnHand = cashIn - refundsOut - encashed + adjOther - cashExpenses - cashPayroll;
    return {
      cash_on_hand_uzs: cashOnHand,
      cash_in_uzs: cashIn,
      encashed_to_safe_uzs: encashed,
      cash_out_uzs: refundsOut + cashExpenses + cashPayroll,
      adjustments_uzs: adjOther,
    };
  }

  // Pul chiqimini (inkassatsiya/vozvrat/rasxot) tekshirish — kassa/seyf MANFIYga
  // ketmasin (buxgalteriya standarti). Faqat NAQD harakatlar tekshiriladi:
  //   • source='safe' → seyf balansidan oshmasin
  //   • source=drawer + method=cash → (smena boshlang'ich puli + yig'ilgan naqd)dan
  //     oshmasin. Karta/bank chiqimi drawer/safe naqdiga tegmaydi — tekshirilmaydi.
  private async assertCashOut(
    clinicId: string,
    register: string,
    source: CashierSource,
    amountUzs: number,
    method: string = 'cash',
  ): Promise<void> {
    const fmtUzs = (n: number) => Number(n ?? 0).toLocaleString('uz-UZ');
    if (source === 'safe') {
      const bal = await this.safeBalance(clinicId, register);
      const avail = Number(bal.safe_balance_uzs ?? 0);
      if (amountUzs > avail) {
        throw new BadRequestException(
          `Seyfda yetarli mablag' yo'q. Mavjud: ${fmtUzs(avail)} so'm, so'ralgan: ${fmtUzs(amountUzs)} so'm`,
        );
      }
      return;
    }
    if ((method ?? 'cash') !== 'cash') return; // karta/bank — kassa naqdiga tegmaydi
    const coh = await this.cashOnHand(clinicId, register);
    const { data: sh } = await this.supabase
      .admin()
      .from('shifts')
      .select('opening_cash_uzs')
      .eq('clinic_id', clinicId)
      .is('closed_at', null)
      .order('opened_at', { ascending: false })
      .limit(1)
      .maybeSingle();
    const opening = Number((sh as { opening_cash_uzs?: number } | null)?.opening_cash_uzs ?? 0);
    const avail = opening + Number(coh.cash_on_hand_uzs ?? 0);
    if (amountUzs > avail) {
      throw new BadRequestException(
        `Kassada yetarli naqd yo'q. Mavjud: ${fmtUzs(avail)} so'm, so'ralgan: ${fmtUzs(amountUzs)} so'm`,
      );
    }
  }

  /**
   * Yopilgan davrga ORQAGA SANA bilan yozuv kiritishni bloklaydi.
   *
   * Bank qoidasi: davr yopilgach, o'sha davrga yangi hujjat kiritilmaydi —
   * xato topilsa JORIY davrda tuzatuv yozuvi bilan to'g'rilanadi. Aks holda
   * imzolangan hisobot "o'zidan-o'zi" o'zgarib ketadi.
   *
   * BUGUNGI KUN har doim ochiq qoladi (davr bugungi sana bilan yopilgan bo'lsa
   * ham) — aks holda oyni kunduzi yopgan klinika kechgacha ishlay olmasdi.
   */
  private async assertPeriodOpen(
    clinicId: string,
    register: string,
    dateIso: string,
  ): Promise<void> {
    const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Tashkent' });
    if (!dateIso || dateIso >= today) return; // bugun va kelajak — doim ochiq
    const { data, error } = await this.supabase.admin().rpc('finance_period_locked', {
      p_clinic: clinicId,
      p_date: dateIso,
      p_register: register,
    });
    // RPC hali qo'llanmagan bo'lsa (eski baza) — bloklamaymiz, ish to'xtamasin.
    if (error) return;
    if (data === true) {
      throw new BadRequestException(
        `${dateIso} sanasi YOPILGAN davrga tegishli — unga orqaga yozuv kiritib bo'lmaydi. ` +
          "Tuzatish kerak bo'lsa: (a) bugungi sana bilan tuzatuv yozuvi kiriting, yoki " +
          "(b) Hisobot quruvchi → Yopilgan davrlar bo'limidan o'sha davrni qayta oching.",
      );
    }
  }

  // ===========================================================================
  // NAQDSIZ PUL (karta / o'tkazma / Click / Payme) — naqd bilan bir xil model
  // ===========================================================================
  //     naqd:     kassa    → inkasatsiya  → seyf  → chiqim
  //     naqdsiz:  terminal → hisob-kitob  → bank  → chiqim
  // "Bankka o'tmagan" = tushgan naqdsiz pul, lekin bank hisobiga kelgani hali
  // tasdiqlanmagan. Tasdiqlash = `bank_settlements` yozuvi (inkasatsiyaning
  // naqdsiz muqobili). Yig'indi BAZADA hisoblanadi — 1000 qator cheklovi
  // tufayli JS'da hisoblash noto'g'ri natija berardi (naqd tomondagi hodisa).
  async noncashBalance(clinicId: string, register: string = 'reception') {
    const { data, error } = await this.supabase.admin().rpc('cashier_noncash_balance', {
      p_clinic: clinicId,
      p_register: register,
    });
    if (error) throw new BadRequestException(error.message);
    const r = (Array.isArray(data) ? data[0] : data) as Record<string, number> | undefined;
    return {
      received_uzs: Number(r?.received_uzs ?? 0),
      refunds_uzs: Number(r?.refunds_uzs ?? 0),
      settled_uzs: Number(r?.settled_uzs ?? 0),
      to_bank_uzs: Number(r?.to_bank_uzs ?? 0),
      to_safe_uzs: Number(r?.to_safe_uzs ?? 0),
      pending_uzs: Number(r?.pending_uzs ?? 0),
      expenses_uzs: Number(r?.expenses_uzs ?? 0),
      payroll_uzs: Number(r?.payroll_uzs ?? 0),
      bank_uzs: Number(r?.bank_uzs ?? 0),
    };
  }

  /**
   * Naqdsiz pul SINF kesimida: plastik / o'tkazma / boshqa alohida.
   * Ilgari kassada ular bitta "Naqdsiz to'lovdagi pul" kartasida edi va
   * "qaysi biri kelmayapti?" degan savolga javob yo'q edi. Sinflar hisobot
   * bilan bir xil (finance_method_class) — ikki ekran ajralib ketmaydi.
   */
  async noncashByClass(clinicId: string, register: string = 'reception') {
    const { data, error } = await this.supabase.admin().rpc('cashier_noncash_by_class', {
      p_clinic: clinicId,
      p_register: register,
    });
    // Migratsiya hali qo'llanmagan bo'lsa kassa sahifasi buzilmasin — bo'sh
    // ro'yxat qaytadi va UI eski yagona kartaga qaytadi.
    if (error) return [];
    return ((data ?? []) as Array<Record<string, unknown>>).map((r) => ({
      cls: String(r.cls ?? 'other') as 'card' | 'transfer' | 'other' | 'unassigned',
      received_uzs: Number(r.received_uzs ?? 0),
      refunds_uzs: Number(r.refunds_uzs ?? 0),
      settled_uzs: Number(r.settled_uzs ?? 0),
      pending_uzs: Number(r.pending_uzs ?? 0),
      count: Number(r.cnt ?? 0),
    }));
  }

  /**
   * Naqdsiz qoldiq ANIQ USUL kesimida (card / humo / click / payme / ...).
   *
   * Nega `noncashByClass` yetarli emas: `finance_method_class` Click, Payme,
   * Uzum, Kaspi ni bitta 'other' sinfiga qo'shib yuboradi — ya'ni sinf
   * darajasida "Click pulini bank A ga, Payme pulini seyfga" deb ajratib
   * bo'lmaydi. Oy yopishda aynan shu kerak.
   *
   * Qatorlar yig'indisi `noncashBalance().pending_uzs` ga TENG. Migratsiya
   * hali qo'llanmagan bo'lsa bo'sh ro'yxat qaytadi va chaqiruvchi eski yagona
   * yo'nalishga tushadi — `noncashByClass` dagi kabi himoya.
   */
  // ===========================================================================
  // KASSA OVERVIEW (UX reja 1-3 / 1-4 / 3-2) — bitta so'rovda:
  //   places  — kassa/seyf/yo'lda/bank: davr boshi, kirdi, chiqdi, oxiri,
  //             oxirgi kirim/chiqim/o'tkazma (finance_place_movements);
  //   current / previous — davr aylanmasi (finance_period_flows, Pul markazi va
  //             oylik hisobot bilan BIR manba) + ikki aniq foyda:
  //               cash_profit    = tushum − rasxot − TO'LANGAN maosh
  //               accrued_profit = tushum − rasxot − HISOBLANGAN ulush
  //             Ilgari Kassa "oylik sof foyda"ni kalendar oy bo'yicha va
  //             aralash formulada (ulush + dorixona) hisoblardi — Pul markazi
  //             bilan hech qachon mos kelmasdi.
  // Migratsiya (20261202000001) hali qo'llanmagan bazada places "degraded":
  // faqat boshi/oxiri qoldig'i (finance_balances_asof), harakatsiz.
  // ===========================================================================
  async overview(
    clinicId: string,
    register: string,
    range: { from: string; to: string },
    cmp: { from: string; to: string },
  ) {
    const admin = this.supabase.admin();
    const num = (v: unknown) => Number(v ?? 0) || 0;
    const dayBefore = (iso: string) => {
      const d = new Date(`${iso}T00:00:00Z`);
      d.setUTCDate(d.getUTCDate() - 1);
      return d.toISOString().slice(0, 10);
    };

    const flows = async (from: string, to: string) => {
      const { data, error } = await admin.rpc('finance_period_flows', {
        p_clinic: clinicId,
        p_from: from,
        p_to: to,
        p_register: register,
      });
      if (error) throw new BadRequestException(`Aylanma hisoblanmadi: ${error.message}`);
      const r = (Array.isArray(data) ? data[0] : data) as Record<string, unknown> | undefined;
      const g = (k: string) => num(r?.[k]);
      const revenue = g('rev_total_uzs') - g('ref_total_uzs');
      const expenses = g('exp_total_uzs');
      const payroll = g('pay_total_uzs');
      const commission = g('commission_uzs');
      return {
        revenue,
        revenue_count: g('rev_count'),
        by_method: {
          cash: g('rev_cash_uzs'),
          card: g('rev_card_uzs'),
          transfer: g('rev_transfer_uzs'),
          other: g('rev_other_uzs'),
        },
        refunds: g('ref_total_uzs'),
        refunds_count: g('ref_count'),
        expenses,
        expenses_count: g('exp_count'),
        payroll,
        payroll_count: g('pay_count'),
        commission,
        encashed: g('encashed_uzs'),
        encash_count: g('encash_count'),
        pharmacy_revenue: g('pharm_revenue_uzs'),
        pharmacy_profit: g('pharm_profit_uzs'),
        cash_profit: revenue - expenses - payroll,
        accrued_profit: revenue - expenses - commission,
      };
    };

    const balances = async (asof: string) => {
      const { data, error } = await admin.rpc('finance_balances_asof', {
        p_clinic: clinicId,
        p_asof: asof,
        p_register: register,
      });
      if (error) throw new BadRequestException(`Qoldiq hisoblanmadi: ${error.message}`);
      const r = (Array.isArray(data) ? data[0] : data) as Record<string, unknown> | undefined;
      return {
        cash: num(r?.cash_uzs),
        safe: num(r?.safe_uzs),
        pending: num(r?.pending_uzs),
        bank: num(r?.bank_uzs),
      };
    };

    type Last = {
      at: string;
      amount: number;
      label: string;
      by: string | null;
      subject: string | null;
      note: string | null;
    } | null;
    type Place = {
      place: 'cash' | 'safe' | 'pending' | 'bank';
      opening: number;
      inflow: number | null;
      outflow: number | null;
      in_count: number | null;
      out_count: number | null;
      closing: number;
      last_in: Last;
      last_out: Last;
      last_transfer: Last;
    };

    const places = async (): Promise<{
      degraded: boolean;
      places: Place[];
      daily: Array<{ d: string; cash: number; safe: number; pending: number; bank: number }>;
    }> => {
      const { data, error } = await admin.rpc(
        'finance_place_movements' as never,
        {
          p_clinic: clinicId,
          p_register: register,
          p_from: range.from,
          p_to: range.to,
        } as never,
      );
      if (!error && data) {
        const j = data as { places?: Place[]; daily?: Array<Record<string, unknown>> | null };
        return {
          degraded: false,
          places: (j.places ?? []).map((p) => ({
            ...p,
            opening: num(p.opening),
            inflow: num(p.inflow),
            outflow: num(p.outflow),
            in_count: num(p.in_count),
            out_count: num(p.out_count),
            closing: num(p.closing),
          })),
          daily: (j.daily ?? []).map((d) => ({
            d: String(d.d),
            cash: num(d.cash),
            safe: num(d.safe),
            pending: num(d.pending),
            bank: num(d.bank),
          })),
        };
      }
      // Migratsiyasiz baza: faqat boshi va oxiri.
      const [open, close] = await Promise.all([
        balances(dayBefore(range.from)),
        balances(range.to),
      ]);
      const mk = (place: Place['place']): Place => ({
        place,
        opening: open[place],
        inflow: null,
        outflow: null,
        in_count: null,
        out_count: null,
        closing: close[place],
        last_in: null,
        last_out: null,
        last_transfer: null,
      });
      return {
        degraded: true,
        places: [mk('cash'), mk('safe'), mk('pending'), mk('bank')],
        daily: [],
      };
    };

    const [cur, prev, pl, pending] = await Promise.all([
      flows(range.from, range.to),
      flows(cmp.from, cmp.to),
      places(),
      this.noncashPendingByMethod(clinicId, register),
    ]);

    const pct = (a: number, b: number) =>
      b ? Math.round(((a - b) / Math.abs(b)) * 1000) / 10 : null;

    return {
      register,
      period: { from: range.from, to: range.to, cmp_from: cmp.from, cmp_to: cmp.to },
      degraded: pl.degraded,
      places: pl.places,
      daily: pl.daily,
      pending_by_class: ['card', 'transfer', 'other'].map((cls) => {
        const rows = pending.filter((p) => p.cls === cls);
        return {
          cls,
          pending_uzs: rows.reduce((s, r) => s + r.pending_uzs, 0),
          methods: rows.filter((r) => r.pending_uzs !== 0).map((r) => r.method),
        };
      }),
      current: cur,
      previous: prev,
      delta_pct: {
        revenue: pct(cur.revenue, prev.revenue),
        expenses: pct(cur.expenses, prev.expenses),
        payroll: pct(cur.payroll, prev.payroll),
        cash_profit: pct(cur.cash_profit, prev.cash_profit),
        accrued_profit: pct(cur.accrued_profit, prev.accrued_profit),
      },
    };
  }

  async noncashPendingByMethod(clinicId: string, register: string = 'reception') {
    const { data, error } = await this.supabase
      .admin()
      .rpc('cashier_noncash_pending_by_method', { p_clinic: clinicId, p_register: register });
    if (error) return [];
    return ((data ?? []) as Array<Record<string, unknown>>).map((r) => ({
      method: String(r.method ?? 'unknown'),
      cls: String(r.cls ?? 'other') as 'card' | 'transfer' | 'other',
      received_uzs: Number(r.received_uzs ?? 0),
      refunds_uzs: Number(r.refunds_uzs ?? 0),
      settled_uzs: Number(r.settled_uzs ?? 0),
      pending_uzs: Number(r.pending_uzs ?? 0),
      count: Number(r.cnt ?? 0),
    }));
  }

  /** Naqdsiz kirim va hisob-kitob — usul bo'yicha (karta/o'tkazma alohida). */
  async noncashByMethod(clinicId: string, register: string = 'reception') {
    const { data } = await this.supabase.admin().rpc('cashier_noncash_by_method', {
      p_clinic: clinicId,
      p_register: register,
    });
    return ((data ?? []) as Array<Record<string, string | number>>).map((r) => ({
      method: String(r.method ?? 'unknown'),
      count: Number(r.cnt ?? 0),
      received_uzs: Number(r.received_uzs ?? 0),
      settled_uzs: Number(r.settled_uzs ?? 0),
    }));
  }

  /** Hisob-kitob yozuvlari ro'yxati (kim, qachon, qancha, qaysi bank). */
  async bankSettlements(clinicId: string, register: string = 'reception') {
    const { data } = await this.supabase
      .admin()
      .from('bank_settlements')
      .select(
        'id, amount_uzs, method, destination, bank_name, reference, notes, created_at, ' +
          'recorder:profiles!bank_settlements_recorded_by_fkey(full_name)',
      )
      .eq('clinic_id', clinicId)
      .eq('register', register)
      .eq('is_void', false)
      .order('created_at', { ascending: false })
      .limit(300);
    return ((data ?? []) as unknown as Array<Record<string, unknown>>).map((r) => ({
      id: String(r.id),
      date: String(r.created_at),
      amount_uzs: Number(r.amount_uzs ?? 0),
      method: (r.method as string | null) ?? null,
      destination: ((r.destination as string | null) ?? 'bank') as 'bank' | 'safe',
      bank_name: (r.bank_name as string | null) ?? null,
      reference: (r.reference as string | null) ?? null,
      notes: (r.notes as string | null) ?? null,
      who: ((r.recorder as { full_name?: string } | null)?.full_name ?? null) as string | null,
    }));
  }

  /**
   * "Bankka tushdi" — naqdsiz pulni bank balansiga o'tkazish (inkasatsiyaning
   * naqdsiz muqobili). Kutilayotgan summadan ortiq o'tkazib bo'lmaydi.
   */
  async settleToBank(
    clinicId: string,
    userId: string,
    body: {
      amount_uzs: number;
      /** 'bank' — hisobda qoladi; 'safe' — naqd yechib seyfga qo'yiladi. */
      destination?: 'bank' | 'safe';
      method?: string | null;
      /** Qaysi bank hisobiga (bank_accounts). Berilsa bank_name shundan to'ladi. */
      bank_account_id?: string | null;
      /** "Boshqa kategoriya" yorlig'i — destination'ni O'ZGARTIRMAYDI (bank tomonida qoladi). */
      category?: string | null;
      bank_name?: string;
      reference?: string;
      notes?: string;
      register?: string;
    },
  ) {
    const register = body.register ?? 'reception';
    const amount = Math.abs(Math.round(body.amount_uzs));
    const f = (n: number) => Number(n ?? 0).toLocaleString('uz-UZ');

    // 1) Umumiy chegara — butun naqdsiz qoldiqdan ortiq olib bo'lmaydi.
    const bal = await this.noncashBalance(clinicId, register);
    if (amount > bal.pending_uzs) {
      throw new BadRequestException(
        `Bankka o'tmagan summa yetarli emas. Mavjud: ${f(bal.pending_uzs)} so'm, ` +
          `so'ralgan: ${f(amount)} so'm`,
      );
    }

    // 2) USUL chegarasi. Ilgari faqat (1) tekshirilardi — ya'ni "click" bo'yicha
    // qoldiq 0 bo'lsa ham, umumiy qoldiq hisobidan click nomi bilan yozib
    // yuborish mumkin edi. Natijada o'sha usul bo'yicha qoldiq MANFIY bo'lib,
    // "qaysi pul kelmayapti?" degan savol yana javobsiz qolardi.
    if (body.method) {
      const rows = await this.noncashPendingByMethod(clinicId, register);
      // Bo'sh ro'yxat = migratsiya qo'llanmagan → (1) bilan cheklanamiz.
      if (rows.length > 0) {
        const row = rows.find((r) => r.method === body.method);
        const avail = row?.pending_uzs ?? 0;
        if (amount > avail) {
          throw new BadRequestException(
            `"${body.method}" bo'yicha bankka o'tmagan summa yetarli emas. ` +
              `Mavjud: ${f(avail)} so'm, so'ralgan: ${f(amount)} so'm`,
          );
        }
      }
    }

    // 3) Bank hisobi berilgan bo'lsa nomini o'sha yerdan olamiz — operator
    // qo'lda yozgan nom bilan hisob nomi bir-biriga zid bo'lmasin.
    let bankName = body.bank_name ?? null;
    if (body.bank_account_id) {
      const { data: acc } = await this.supabase
        .admin()
        .from('bank_accounts')
        .select('id, name')
        .eq('clinic_id', clinicId)
        .eq('id', body.bank_account_id)
        .maybeSingle();
      if (!acc) throw new BadRequestException('Bank hisobi topilmadi');
      bankName = (acc as { name: string }).name;
    }

    const { data, error } = await this.supabase
      .admin()
      .from('bank_settlements')
      .insert({
        clinic_id: clinicId,
        register,
        destination: body.destination ?? 'bank',
        method: body.method ?? null,
        amount_uzs: amount,
        bank_account_id: body.bank_account_id ?? null,
        category: body.category ?? null,
        bank_name: bankName,
        reference: body.reference ?? null,
        notes: body.notes ?? null,
        recorded_by: userId,
      } as never)
      .select('id, amount_uzs')
      .single();
    if (error) throw new BadRequestException(error.message);
    return {
      ok: true,
      id: (data as { id: string }).id,
      amount_uzs: amount,
      destination: body.destination ?? 'bank',
      bank_name: bankName,
      category: body.category ?? null,
    };
  }

  // Seyfga o'tmagan naqd YOZUVLARI ro'yxati (drawer harakatlari) — "Seyfga o'tmagan
  // naqd" kartasi bosilganda ko'rsatiladi. Naqd to'lovlar (kirim), vozvrat/rasxot
  // (chiqim) va inkasatsiya (seyfga o'tdi). Mixed to'lovning naqd qismi ham.
  //
  // ⚠️ KRITIK TUZATISH (2026-08-08, MAGNUS hodisasi):
  // Ilgari bu ro'yxat oxirgi 300 tranzaksiya + 200 rasxot bilan CHEKLANGAN edi,
  // sarlavhadagi jami (`cashOnHand`) esa BUTUN TARIX bo'yicha hisoblanardi.
  // MAGNUS'da 1612 ta naqd yozuv bor: sarlavha 28 260 000 so'm ko'rsatardi,
  // pastdagi qatorlar esa 13 565 000 ga yig'ilardi — ekranda 14 695 000 so'mlik
  // farq. Kassir buni hech qanday yo'l bilan solishtira olmasdi.
  // Yechim: (a) maosh to'lovlari ham ro'yxatga qo'shildi (ular jamida bor edi,
  // ro'yxatda yo'q); (b) ro'yxatga sig'magan qism "oldingi davrdan qoldiq"
  // satri sifatida qo'shiladi — natijada qatorlar YIG'INDISI HAR DOIM
  // sarlavhadagi jamiga teng bo'ladi.
  async cashOnHandEntries(clinicId: string, register: string = 'reception') {
    const admin = this.supabase.admin();
    const [txRes, expRes, legRes, payoutRes] = await Promise.all([
      admin
        .from('transactions')
        .select(
          'id, amount_uzs, kind, payment_method, source, notes, created_at, ' +
            'patient:patients(full_name), cashier:profiles!transactions_cashier_id_fkey(full_name)',
        )
        .eq('clinic_id', clinicId)
        .eq('register', register)
        .eq('is_void', false)
        .in('payment_method', ['cash', 'mixed'])
        .order('created_at', { ascending: false })
        .limit(500),
      admin
        .from('expenses')
        .select(
          'id, amount_uzs, source, payment_method, description, created_at, ' +
            'category:expense_categories(name_i18n), recorder:profiles!expenses_recorded_by_fkey(full_name)',
        )
        .eq('clinic_id', clinicId)
        .eq('register', register)
        .eq('is_void', false)
        .order('created_at', { ascending: false })
        .limit(300),
      admin
        .from('transaction_payments')
        .select('transaction_id, amount_uzs')
        .eq('clinic_id', clinicId)
        .eq('method', 'cash'),
      // Maosh to'lovlari — `cashOnHand` jamida hisobga olinadi, shuning uchun
      // ro'yxatda ham bo'lishi SHART (aks holda qatorlar jamiga yetmaydi).
      register === 'reception'
        ? admin
            .from('doctor_payouts')
            .select(
              'id, net_uzs, source, method, paid_at, created_at, ' +
                'doctor:profiles!doctor_payouts_doctor_id_fkey(full_name)',
            )
            .eq('clinic_id', clinicId)
            .eq('status', 'paid')
            .order('created_at', { ascending: false })
            .limit(200)
        : Promise.resolve({ data: [] as Array<Record<string, unknown>> }),
    ]);

    // Mixed to'lovlarning naqd oyog'i summasi (tx_id -> cash amount).
    const cashLeg = new Map<string, number>();
    for (const l of (legRes.data ?? []) as Array<{ transaction_id: string; amount_uzs: number }>) {
      cashLeg.set(
        l.transaction_id,
        (cashLeg.get(l.transaction_id) ?? 0) + Number(l.amount_uzs ?? 0),
      );
    }

    type Entry = {
      id: string;
      ref_type:
        | 'cash_payment'
        | 'cash_refund'
        | 'encashment'
        | 'cash_adjustment'
        | 'cash_expense'
        | 'cash_payroll'
        | 'carry_forward';
      direction: 'in' | 'out';
      amount_uzs: number;
      reason: string;
      created_at: string;
      author: string | null;
    };
    const entries: Entry[] = [];

    for (const r of (txRes.data ?? []) as unknown as Array<{
      id: string;
      amount_uzs: number;
      kind: string;
      payment_method: string;
      source: string | null;
      notes: string | null;
      created_at: string;
      patient: { full_name: string } | null;
      cashier: { full_name: string } | null;
    }>) {
      if (r.source === 'safe') continue; // seyf harakatlari drawer emas
      const cashAmt =
        r.payment_method === 'mixed' ? (cashLeg.get(r.id) ?? 0) : Number(r.amount_uzs ?? 0);
      if (!cashAmt) continue;
      const author = r.cashier?.full_name ?? null;
      if (r.kind === 'payment') {
        // amount manfiy bo'lsa (masalan statsionar refund kind=payment) — chiqim.
        const isOut = cashAmt < 0;
        entries.push({
          id: `tx-${r.id}`,
          ref_type: isOut ? 'cash_refund' : 'cash_payment',
          direction: isOut ? 'out' : 'in',
          amount_uzs: Math.abs(cashAmt),
          reason:
            r.notes ?? (r.patient?.full_name ? `Naqd: ${r.patient.full_name}` : "Naqd to'lov"),
          created_at: r.created_at,
          author,
        });
      } else if (r.kind === 'refund') {
        entries.push({
          id: `tx-${r.id}`,
          ref_type: 'cash_refund',
          direction: 'out',
          amount_uzs: Math.abs(cashAmt),
          reason: r.notes ?? 'Vozvrat',
          created_at: r.created_at,
          author,
        });
      } else if (r.kind === 'adjustment') {
        const isEncash = (r.notes ?? '').toLowerCase().includes('inkasatsiya');
        entries.push({
          id: `tx-${r.id}`,
          ref_type: isEncash ? 'encashment' : 'cash_adjustment',
          direction: cashAmt < 0 ? 'out' : 'in',
          amount_uzs: Math.abs(cashAmt),
          reason: r.notes ?? 'Tuzatish',
          created_at: r.created_at,
          author,
        });
      }
    }

    for (const e of (expRes.data ?? []) as unknown as Array<{
      id: string;
      amount_uzs: number;
      source: string | null;
      payment_method: string | null;
      description: string | null;
      created_at: string;
      category: { name_i18n: Record<string, string> } | null;
      recorder: { full_name: string } | null;
    }>) {
      if (e.source === 'safe') continue;
      if ((e.payment_method ?? 'cash') !== 'cash') continue;
      const catName =
        e.category?.name_i18n?.['uz-Latn'] ?? e.category?.name_i18n?.['en'] ?? 'Rasxot';
      entries.push({
        id: `exp-${e.id}`,
        ref_type: 'cash_expense',
        direction: 'out',
        amount_uzs: Number(e.amount_uzs ?? 0),
        reason: e.description ? `${catName}: ${e.description}` : catName,
        created_at: e.created_at,
        author: e.recorder?.full_name ?? null,
      });
    }

    for (const p of (payoutRes.data ?? []) as unknown as Array<{
      id: string;
      net_uzs: number;
      source: string | null;
      method: string | null;
      paid_at: string | null;
      created_at: string;
      doctor: { full_name: string } | null;
    }>) {
      if (p.source === 'safe') continue;
      if ((p.method ?? 'cash') !== 'cash') continue;
      entries.push({
        id: `pay-${p.id}`,
        ref_type: 'cash_payroll',
        direction: 'out',
        amount_uzs: Number(p.net_uzs ?? 0),
        reason: `Maosh: ${p.doctor?.full_name ?? '—'}`,
        created_at: p.paid_at ?? p.created_at,
        author: null,
      });
    }

    entries.sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());

    // --- SOLISHTIRISH: qatorlar yig'indisi = sarlavhadagi jami ----------------
    // Ro'yxat cheklangan (500/300/200), jami esa butun tarix bo'yicha. Farqni
    // yashirmasdan, ochiq "oldingi davrdan qoldiq" satri sifatida ko'rsatamiz —
    // shunda kassir ro'yxatni jamiga solishtira oladi.
    const shown = entries.reduce(
      (s, e) => s + (e.direction === 'in' ? e.amount_uzs : -e.amount_uzs),
      0,
    );
    const { cash_on_hand_uzs: total } = await this.cashOnHand(clinicId, register);
    const carry = Math.round(Number(total ?? 0) - shown);
    if (Math.abs(carry) >= 1) {
      const oldest = entries[entries.length - 1]?.created_at ?? new Date().toISOString();
      entries.push({
        id: 'carry-forward',
        ref_type: 'carry_forward',
        direction: carry >= 0 ? 'in' : 'out',
        amount_uzs: Math.abs(carry),
        reason: "Oldingi davrdan qoldiq (ro'yxatga sig'magan eski yozuvlar)",
        created_at: oldest,
        author: null,
      });
    }
    return entries;
  }

  // ===========================================================================
  // KASSA AUDITI — "Seyfga o'tmagan naqd" ortidagi TO'LIQ manzara
  // ===========================================================================
  // Savol: "kassada shuncha pul qayerdan yig'ildi?" — bitta jami raqam bunga
  // javob bermaydi. Bu metod uni bo'laklarga ajratadi:
  //   - davr (oy) bo'yicha: kirim / inkasatsiya / rasxot / maosh / oy oxiridagi
  //     qoldiq (running balance) — ya'ni qoldiq QANDAY o'sgani ko'rinadi;
  //   - to'lov usuli bo'yicha: naqd / plastik / o'tkazma alohida;
  //   - seyf kirim-chiqimi: qachon, qancha, KIM, qaysi smena, SABABI;
  //   - rasxotlar: kategoriya, izoh, kim yozgan, qaysi smena;
  //   - maosh: kimga, qancha, qaysi davr uchun, qaysi manbadan (kassa/seyf).
  //
  // MUHIM: `totals` aynan `cashOnHand`/`safeBalance` dan olinadi — audit sahifasi
  // va kassa kartasi HAR DOIM bir xil raqamni ko'rsatishi uchun (ikkita mustaqil
  // hisob-kitob bo'lsa, ular albatta bir kun ajralib ketadi).
  async cashAudit(clinicId: string, register: string = 'reception') {
    const admin = this.supabase.admin();

    // Oylik taqsimot va usul bo'yicha jami BAZADA hisoblanadi — 1000 qator
    // cheklovi tufayli JS'da hisoblash noto'g'ri natija berardi (yuqoridagi
    // cashOnHand izohiga qarang). `legsRes` faqat seyf kirimlari ro'yxati
    // uchun kerak (inkasatsiya yozuvlari — ular kam, cheklovga tushmaydi).
    const [
      coh,
      safe,
      noncash,
      noncashMethods,
      settlements,
      periodsRes,
      methodsRes,
      legsRes,
      expRes,
      payoutRes,
      depRes,
    ] = await Promise.all([
      this.cashOnHand(clinicId, register),
      this.safeBalance(clinicId, register),
      this.noncashBalance(clinicId, register),
      this.noncashByMethod(clinicId, register),
      this.bankSettlements(clinicId, register),
      admin.rpc('cashier_cash_periods', { p_clinic: clinicId, p_register: register }),
      admin.rpc('cashier_method_totals', { p_clinic: clinicId, p_register: register }),
      admin
        .from('transaction_payment_legs')
        .select('created_at, kind, method, amount_uzs, tx_source, notes, shift_id')
        .eq('clinic_id', clinicId)
        .eq('register', register)
        .eq('is_void', false)
        .eq('kind', 'adjustment')
        .order('created_at', { ascending: false })
        .limit(500),
      admin
        .from('expenses')
        .select(
          'id, amount_uzs, description, payment_method, source, expense_date, created_at, shift_id, ' +
            'category:expense_categories(name_i18n), recorder:profiles!expenses_recorded_by_fkey(full_name)',
        )
        .eq('clinic_id', clinicId)
        .eq('register', register)
        .eq('is_void', false)
        .order('created_at', { ascending: false })
        .limit(500),
      register === 'reception'
        ? admin
            .from('doctor_payouts')
            .select(
              'id, net_uzs, method, source, paid_at, created_at, period_label, notes, ' +
                'doctor:profiles!doctor_payouts_doctor_id_fkey(full_name), ' +
                'payer:profiles!doctor_payouts_paid_by_fkey(full_name)',
            )
            .eq('clinic_id', clinicId)
            .eq('status', 'paid')
            .order('created_at', { ascending: false })
            .limit(500)
        : Promise.resolve({ data: [] as Array<Record<string, unknown>> }),
      admin
        .from('safe_deposits')
        .select(
          'id, amount_uzs, reason, created_at, recorder:profiles!safe_deposits_recorded_by_fkey(full_name)',
        )
        .eq('clinic_id', clinicId)
        .eq('register', register)
        .eq('is_void', false)
        .order('created_at', { ascending: false })
        .limit(300),
    ]);

    // --- Smena → operator ismi (yozuvlar "kimning smenasida" ekanini ko'rsatadi)
    const legs = (legsRes.data ?? []) as Array<{
      created_at: string;
      kind: string;
      method: string | null;
      amount_uzs: number;
      tx_source: string | null;
      notes: string | null;
      shift_id: string | null;
    }>;
    const shiftIds = [
      ...new Set(
        [
          ...legs.map((l) => l.shift_id),
          ...((expRes.data ?? []) as unknown as Array<{ shift_id: string | null }>).map(
            (e) => e.shift_id,
          ),
        ].filter((v): v is string => !!v),
      ),
    ];
    const shiftName = new Map<string, { operator: string | null; opened_at: string | null }>();
    if (shiftIds.length > 0) {
      const { data: sh } = await admin
        .from('shifts')
        .select(
          'id, opened_at, operator:shift_operators(full_name), user:profiles!shifts_user_id_fkey(full_name)',
        )
        .in('id', shiftIds);
      for (const s of (sh ?? []) as unknown as Array<{
        id: string;
        opened_at: string | null;
        operator: { full_name: string } | null;
        user: { full_name: string } | null;
      }>) {
        shiftName.set(s.id, {
          operator: s.operator?.full_name ?? s.user?.full_name ?? null,
          opened_at: s.opened_at,
        });
      }
    }

    // Oy chegarasi Toshkent vaqti bo'yicha — kechqurun 23:00 dagi to'lov
    // ertangi oyga tushib qolmasin.
    // --- Davr (oy) bo'yicha taqsimot + usul bo'yicha jami --------------------
    type Period = {
      period: string;
      cash_in_uzs: number;
      card_in_uzs: number;
      transfer_in_uzs: number;
      other_in_uzs: number;
      encashed_uzs: number;
      refunds_uzs: number;
      adjustments_uzs: number;
      expenses_uzs: number;
      payroll_uzs: number;
      net_cash_uzs: number;
      running_cash_uzs: number;
    };
    // Oylik qatorlar RPC'dan keladi (baza hisoblagan) — 1000 qator cheklovidan
    // xoli. Rasxot va maosh ham RPC ichida oy bo'yicha jamlangan.
    const periods = new Map<string, Period>();
    for (const r of (periodsRes.data ?? []) as Array<Record<string, number | string>>) {
      const key = String(r.period);
      periods.set(key, {
        period: key,
        cash_in_uzs: Number(r.cash_in_uzs ?? 0),
        card_in_uzs: Number(r.card_in_uzs ?? 0),
        transfer_in_uzs: Number(r.transfer_in_uzs ?? 0),
        other_in_uzs: Number(r.other_in_uzs ?? 0),
        encashed_uzs: Number(r.encashed_uzs ?? 0),
        refunds_uzs: Number(r.refunds_uzs ?? 0),
        adjustments_uzs: Number(r.adjustments_uzs ?? 0),
        expenses_uzs: Number(r.expenses_uzs ?? 0),
        payroll_uzs: Number(r.payroll_uzs ?? 0),
        net_cash_uzs: 0,
        running_cash_uzs: 0,
      });
    }

    const byMethod = new Map<string, { method: string; count: number; total_uzs: number }>();
    for (const m of (methodsRes.data ?? []) as Array<{
      method: string;
      cnt: number;
      total_uzs: number;
    }>) {
      byMethod.set(m.method, {
        method: m.method,
        count: Number(m.cnt ?? 0),
        total_uzs: Number(m.total_uzs ?? 0),
      });
    }

    // --- Rasxotlar ------------------------------------------------------------
    const expenses = (
      (expRes.data ?? []) as unknown as Array<{
        id: string;
        amount_uzs: number;
        description: string | null;
        payment_method: string | null;
        source: string | null;
        expense_date: string | null;
        created_at: string;
        shift_id: string | null;
        category: { name_i18n: Record<string, string> } | null;
        recorder: { full_name: string } | null;
      }>
    ).map((e) => {
      // Oylik jamiga QO'SHILMAYDI — u RPC ichida hisoblangan (aks holda ikki
      // marta sanalardi). Bu ro'yxat faqat ko'rsatish uchun.
      const when = e.expense_date ?? e.created_at;
      return {
        id: e.id,
        date: when,
        amount_uzs: Number(e.amount_uzs ?? 0),
        category:
          e.category?.name_i18n?.['uz-Latn'] ?? e.category?.name_i18n?.['en'] ?? 'Kategoriyasiz',
        description: e.description,
        method: e.payment_method ?? 'cash',
        source: e.source ?? 'cash_drawer',
        who: e.recorder?.full_name ?? null,
        shift_operator: e.shift_id ? (shiftName.get(e.shift_id)?.operator ?? null) : null,
      };
    });

    // --- Maosh to'lovlari -----------------------------------------------------
    const payouts = (
      (payoutRes.data ?? []) as unknown as Array<{
        id: string;
        net_uzs: number;
        method: string | null;
        source: string | null;
        paid_at: string | null;
        created_at: string;
        period_label: string | null;
        notes: string | null;
        doctor: { full_name: string } | null;
        payer: { full_name: string } | null;
      }>
    ).map((p) => {
      // Oylik jamiga QO'SHILMAYDI — RPC hisoblagan (yuqoridagi izohga qarang).
      const when = p.paid_at ?? p.created_at;
      return {
        id: p.id,
        date: when,
        amount_uzs: Number(p.net_uzs ?? 0),
        doctor: p.doctor?.full_name ?? null,
        method: p.method ?? 'cash',
        source: p.source ?? 'cash_drawer',
        period_label: p.period_label,
        notes: p.notes,
        who: p.payer?.full_name ?? null,
      };
    });

    // --- Seyf kirim/chiqim ----------------------------------------------------
    const safeIn: Array<{
      date: string;
      amount_uzs: number;
      kind: 'encashment' | 'manual_deposit';
      reason: string | null;
      who: string | null;
      shift_operator: string | null;
    }> = [];
    for (const l of legs) {
      if ((l.method ?? '') !== 'cash') continue;
      if (l.kind !== 'adjustment') continue;
      if (!(l.notes ?? '').toLowerCase().includes('inkasatsiya')) continue;
      safeIn.push({
        date: l.created_at,
        amount_uzs: Math.abs(Number(l.amount_uzs ?? 0)),
        kind: 'encashment',
        reason: l.notes,
        who: null,
        shift_operator: l.shift_id ? (shiftName.get(l.shift_id)?.operator ?? null) : null,
      });
    }
    for (const d of (depRes.data ?? []) as unknown as Array<{
      amount_uzs: number;
      reason: string | null;
      created_at: string;
      recorder: { full_name: string } | null;
    }>) {
      safeIn.push({
        date: d.created_at,
        amount_uzs: Number(d.amount_uzs ?? 0),
        kind: 'manual_deposit',
        reason: d.reason,
        who: d.recorder?.full_name ?? null,
        shift_operator: null,
      });
    }
    safeIn.sort((a, b) => b.date.localeCompare(a.date));

    // Seyfdan chiqim — rasxot/maosh manbasi 'safe' bo'lganlar.
    const safeOut = [
      ...expenses
        .filter((e) => e.source === 'safe')
        .map((e) => ({
          date: e.date,
          amount_uzs: e.amount_uzs,
          kind: 'expense' as const,
          reason: e.description ?? e.category,
          who: e.who,
        })),
      ...payouts
        .filter((p) => p.source === 'safe')
        .map((p) => ({
          date: p.date,
          amount_uzs: p.amount_uzs,
          kind: 'payroll' as const,
          reason: `Maosh: ${p.doctor ?? '—'}`,
          who: p.who,
        })),
    ].sort((a, b) => b.date.localeCompare(a.date));

    // --- Davrlarni tartiblab, o'suvchi qoldiqni hisoblash ---------------------
    const periodList = [...periods.values()].sort((a, b) => a.period.localeCompare(b.period));
    let running = 0;
    for (const p of periodList) {
      p.net_cash_uzs =
        p.cash_in_uzs -
        p.refunds_uzs -
        p.encashed_uzs +
        p.adjustments_uzs -
        p.expenses_uzs -
        p.payroll_uzs;
      running += p.net_cash_uzs;
      p.running_cash_uzs = running;
    }

    return {
      totals: {
        cash_on_hand_uzs: coh.cash_on_hand_uzs,
        safe_balance_uzs: safe.safe_balance_uzs,
        cash_in_uzs: coh.cash_in_uzs,
        encashed_to_safe_uzs: coh.encashed_to_safe_uzs,
        cash_out_uzs: coh.cash_out_uzs,
        adjustments_uzs: coh.adjustments_uzs,
        safe_in_uzs: safe.total_in_uzs,
        safe_out_uzs: safe.withdrawn_from_safe_uzs,
        // Naqdsiz tomon — naqd bilan bir xil mantiqda.
        noncash_pending_uzs: noncash.pending_uzs,
        noncash_bank_uzs: noncash.bank_uzs,
        noncash_received_uzs: noncash.received_uzs,
        noncash_settled_uzs: noncash.settled_uzs,
      },
      // Oxirgi davr qoldig'i `totals.cash_on_hand_uzs` bilan mos kelishi kerak —
      // farq bo'lsa UI ogohlantiradi (ma'lumot yaxlitligi nazorati).
      periods: periodList,
      by_method: [...byMethod.values()].sort((a, b) => b.total_uzs - a.total_uzs),
      noncash_by_method: noncashMethods,
      settlements,
      safe_in: safeIn,
      safe_out: safeOut,
      expenses,
      payouts,
    };
  }

  // Manual adjustment — admin tomonidan kassa/balansga to'g'rilash kiritish.
  // 2 tip:
  //   cash_correction — kassa farqi (xato pul ko'p/kam kiritilgan)
  //   patient_balance_correction — bemor balansiga to'g'rilash
  // Audit log to'liq saqlanadi (kim, qachon, qancha, sabab).
  async adjustment(
    clinicId: string,
    userId: string,
    body: {
      type: 'cash_correction' | 'patient_balance_correction';
      amount_uzs: number;
      payment_method: string;
      reason: string;
      patient_id?: string;
    },
  ) {
    const admin = this.supabase.admin();
    if (body.type === 'patient_balance_correction' && !body.patient_id) {
      throw new BadRequestException('patient_id majburiy (patient_balance_correction)');
    }

    // Faol smena (agar bo'lsa)
    const { data: shift } = await admin
      .from('shifts')
      .select('id')
      .eq('clinic_id', clinicId)
      .is('closed_at', null)
      .order('opened_at', { ascending: false })
      .limit(1)
      .maybeSingle();
    const shiftId = (shift as { id?: string } | null)?.id ?? null;

    const typeLabel = body.type === 'cash_correction' ? 'Kassa tuzatish' : 'Bemor balansi tuzatish';
    const notes = `${typeLabel}: ${body.reason}`;

    // 1) transactions(kind='adjustment')
    const { data: trx, error: trxErr } = await admin
      .from('transactions')
      .insert({
        clinic_id: clinicId,
        cashier_id: userId,
        shift_id: shiftId,
        patient_id: body.patient_id ?? null,
        kind: 'adjustment',
        amount_uzs: body.amount_uzs,
        payment_method: body.payment_method,
        notes,
      })
      .select('id')
      .single();
    if (trxErr) throw new BadRequestException(trxErr.message);

    // 2) Bemor balansiga to'g'rilash bo'lsa, patient_ledger entry ham yoziladi
    if (body.type === 'patient_balance_correction' && body.patient_id) {
      await admin.from('patient_ledger').insert({
        clinic_id: clinicId,
        patient_id: body.patient_id,
        transaction_id: (trx as { id: string }).id,
        entry_kind: 'adjustment',
        amount_uzs: body.amount_uzs,
        description: body.reason,
        recorded_by: userId,
      });
    }

    return {
      ok: true,
      transaction_id: (trx as { id: string }).id,
      amount_uzs: body.amount_uzs,
      type: body.type,
    };
  }

  // Inkasatsiya — kassadan seyf/bank'ga naqd pul olib qo'yish.
  // transactions(kind='adjustment', amount=-N, payment_method='cash')
  async encash(
    clinicId: string,
    userId: string,
    body: { amount_uzs: number; destination: string; notes?: string; register?: string },
  ) {
    const admin = this.supabase.admin();
    const register = body.register ?? 'reception';
    // Kassada yetarli naqd bo'lmasa — bloklaymiz (drawer manfiyga ketmasin).
    await this.assertCashOut(clinicId, register, 'cash_drawer', Math.abs(body.amount_uzs), 'cash');
    // Faol smenani topamiz (encashment har doim smena ichida)
    const { data: shift } = await admin
      .from('shifts')
      .select('id')
      .eq('clinic_id', clinicId)
      .is('closed_at', null)
      .order('opened_at', { ascending: false })
      .limit(1)
      .maybeSingle();
    const shiftId = (shift as { id?: string } | null)?.id ?? null;

    const note = `Inkasatsiya: ${body.destination}${body.notes ? ` — ${body.notes}` : ''}`;
    const { data, error } = await admin
      .from('transactions')
      .insert({
        clinic_id: clinicId,
        cashier_id: userId,
        shift_id: shiftId,
        register: body.register ?? 'reception',
        kind: 'adjustment',
        amount_uzs: -Math.abs(body.amount_uzs),
        payment_method: 'cash',
        notes: note,
      })
      .select('id, amount_uzs')
      .single();
    if (error) throw new BadRequestException(error.message);
    return {
      ok: true,
      transaction_id: (data as { id: string }).id,
      amount_uzs: Math.abs(body.amount_uzs),
      destination: body.destination,
    };
  }

  // TOP qarzdor bemorlar — patient_ledger jadvalidan balansi manfiy
  // bo'lganlarni grupplab top N ni qaytaradi.
  async topDebtors(clinicId: string, limit = 5) {
    const admin = this.supabase.admin();
    const { data } = await admin
      .from('patient_ledger')
      .select('patient_id, amount_uzs, patient:patients(id, full_name, phone)')
      .eq('clinic_id', clinicId);
    if (!data) return [];

    // Per-patient summa
    const balances = new Map<
      string,
      { patient_id: string; full_name: string | null; phone: string | null; balance: number }
    >();
    for (const r of data as unknown as Array<{
      patient_id: string;
      amount_uzs: number;
      patient: { id: string; full_name: string | null; phone: string | null } | null;
    }>) {
      const cur = balances.get(r.patient_id) ?? {
        patient_id: r.patient_id,
        full_name: r.patient?.full_name ?? null,
        phone: r.patient?.phone ?? null,
        balance: 0,
      };
      cur.balance += Number(r.amount_uzs ?? 0);
      balances.set(r.patient_id, cur);
    }

    return Array.from(balances.values())
      .filter((b) => b.balance < 0)
      .sort((a, b) => a.balance - b.balance) // eng manfiy birinchi
      .slice(0, limit)
      .map((b) => ({
        patient_id: b.patient_id,
        full_name: b.full_name,
        phone: b.phone,
        debt_uzs: Math.abs(b.balance),
      }));
  }

  // Transactions list with filter + pagination
  async transactions(
    clinicId: string,
    params: {
      from?: string;
      to?: string;
      method?: string;
      kind?: string;
      limit?: number;
      include_void?: boolean;
      amount?: number;
      search?: string;
      register?: string;
    } = {},
  ) {
    const admin = this.supabase.admin();
    let q = admin
      .from('transactions')
      .select(
        '*, patient:patients(id, full_name, phone), items:transaction_items(id, service_name_snapshot, quantity, final_amount_uzs)',
      )
      .eq('clinic_id', clinicId)
      .eq('register', params.register ?? 'reception')
      .order('created_at', { ascending: false })
      .limit(params.limit ?? 200);
    if (!params.include_void) q = q.eq('is_void', false);
    if (params.from) q = q.gte('created_at', params.from);
    if (params.to) q = q.lte('created_at', params.to);
    if (params.method && params.method !== 'undefined') q = q.eq('payment_method', params.method);
    if (params.kind) q = q.eq('kind', params.kind);
    if (params.amount && Number.isFinite(params.amount)) q = q.eq('amount_uzs', params.amount);
    const { data, error } = await q;
    if (error) throw new BadRequestException(error.message);

    // Bemor ismi/telefon orqali frontend-side filter (Supabase join orqali
    // textga qidiruv sekin va xato — kichik client-side filter yaxshiroq).
    let rows = data ?? [];
    if (params.search && params.search.trim()) {
      const term = params.search.trim().toLowerCase();
      rows = rows.filter((r) => {
        const p = (r as { patient: { full_name?: string; phone?: string } | null }).patient;
        return (
          (p?.full_name?.toLowerCase() ?? '').includes(term) ||
          (p?.phone ?? '').includes(term) ||
          (r as { id: string }).id.toLowerCase().startsWith(term)
        );
      });
    }
    return rows;
  }

  // Expenses list
  async expenses(
    clinicId: string,
    params: {
      from?: string;
      to?: string;
      category?: string;
      limit?: number;
      register?: string;
    } = {},
  ) {
    const admin = this.supabase.admin();
    let q = admin
      .from('expenses')
      .select('*, category:expense_categories(id, name_i18n, icon, color)')
      .eq('clinic_id', clinicId)
      .eq('register', params.register ?? 'reception')
      .eq('is_void', false)
      .order('expense_date', { ascending: false })
      .order('created_at', { ascending: false })
      .limit(params.limit ?? 200);
    if (params.from) q = q.gte('expense_date', params.from);
    if (params.to) q = q.lte('expense_date', params.to);
    if (params.category) q = q.eq('category_id', params.category);
    const { data, error } = await q;
    if (error) throw new BadRequestException(error.message);
    return data ?? [];
  }

  async createExpense(clinicId: string, userId: string, input: z.infer<typeof ExpenseSchema>) {
    // Rahbar tasdig'i: limitdan katta rasxotni faqat owner/admin kiritadi (A3).
    await assertWithinApprovalLimit(this.supabase.admin(), clinicId, 'expense', input.amount_uzs);
    // Rasxot — faol smena MAJBURIY (smena yo'q bo'lsa BadRequestException).
    const shiftId = await this.supabase.requireActiveShift(clinicId);
    // Yopilgan davrga orqaga sana bilan rasxot yozib bo'lmaydi (bank qoidasi).
    await this.assertPeriodOpen(
      clinicId,
      input.register ?? 'reception',
      input.expense_date ?? new Date().toISOString().slice(0, 10),
    );
    // Yetarli mablag' tekshiruvi (naqd/seyf manfiyga ketmasin).
    await this.assertCashOut(
      clinicId,
      input.register ?? 'reception',
      input.source ?? 'cash_drawer',
      input.amount_uzs,
      input.payment_method ?? 'cash',
    );
    const { data, error } = await this.supabase
      .admin()
      .from('expenses')
      .insert({
        clinic_id: clinicId,
        category_id: input.category_id ?? null,
        amount_uzs: input.amount_uzs,
        description: input.description ?? null,
        supplier_id: input.supplier_id ?? null,
        payment_method: input.payment_method ?? 'cash',
        receipt_url: input.receipt_url ?? null,
        expense_date: input.expense_date ?? new Date().toISOString().slice(0, 10),
        source: input.source ?? 'cash_drawer',
        register: input.register ?? 'reception',
        shift_id: shiftId,
        recorded_by: userId,
      })
      .select('*, category:expense_categories(id, name_i18n, icon, color)')
      .single();
    if (error) throw new BadRequestException(error.message);
    return data;
  }

  async voidExpense(clinicId: string, userId: string, id: string) {
    // Soft-delete — audit izi saqlansin (transactions.is_void patterni).
    const { error } = await this.supabase
      .admin()
      .from('expenses')
      .update({ is_void: true, voided_at: new Date().toISOString(), voided_by: userId })
      .eq('clinic_id', clinicId)
      .eq('id', id)
      .eq('is_void', false);
    if (error) throw new BadRequestException(error.message);
    return { ok: true };
  }

  // Shift reconciliation breakdown
  async shiftBreakdown(clinicId: string, shiftId: string) {
    const admin = this.supabase.admin();
    const { data: trx } = await admin
      .from('transactions')
      .select('amount_uzs, kind, payment_method, is_void')
      .eq('clinic_id', clinicId)
      .eq('shift_id', shiftId)
      .eq('is_void', false);
    const { data: exp } = await admin
      .from('expenses')
      .select('amount_uzs, payment_method')
      .eq('clinic_id', clinicId)
      .eq('shift_id', shiftId)
      .eq('is_void', false);

    const breakdown: Record<string, { in: number; out: number; net: number }> = {};
    for (const r of (trx as Array<{
      amount_uzs: number;
      kind: string;
      payment_method: string;
    }> | null) ?? []) {
      const m = r.payment_method;
      breakdown[m] ??= { in: 0, out: 0, net: 0 };
      const v = Number(r.amount_uzs ?? 0);
      if (r.kind === 'refund') {
        breakdown[m]!.out += v;
      } else {
        breakdown[m]!.in += v;
      }
      breakdown[m]!.net = breakdown[m]!.in - breakdown[m]!.out;
    }
    for (const r of (exp as Array<{ amount_uzs: number; payment_method: string }> | null) ?? []) {
      const m = r.payment_method ?? 'cash';
      breakdown[m] ??= { in: 0, out: 0, net: 0 };
      breakdown[m]!.out += Number(r.amount_uzs ?? 0);
      breakdown[m]!.net = breakdown[m]!.in - breakdown[m]!.out;
    }
    return breakdown;
  }

  // ===========================================================================
  // VOZVRAT — mijozga pul qaytarish (xizmat berilmadi yoki sifatsiz)
  // ===========================================================================
  async refund(clinicId: string, userId: string, input: z.infer<typeof RefundSchema>) {
    const admin = this.supabase.admin();
    // Rahbar tasdig'i: limitdan katta vozvratni faqat owner/admin qiladi (A3).
    await assertWithinApprovalLimit(admin, clinicId, 'refund', input.amount_uzs);
    // Vozvrat — faol smena MAJBURIY (smena yo'q bo'lsa BadRequestException).
    const shiftId = await this.supabase.requireActiveShift(clinicId);

    // Manba (default cash_drawer = bugungi tushum). 'safe' bo'lsa, encashment
    // qoldig'idan yechiladi va kassa balansiga ta'sir qilmaydi.
    const source = input.source ?? 'cash_drawer';

    // Yetarli mablag' tekshiruvi (naqd/seyf manfiyga ketmasin).
    await this.assertCashOut(clinicId, 'reception', source, input.amount_uzs, input.payment_method);

    // 1) transactions ga refund yozish (amount NEGATIVE — bu kassadan chiqim)
    const { data: trx, error } = await admin
      .from('transactions')
      .insert({
        clinic_id: clinicId,
        patient_id: input.patient_id,
        cashier_id: userId,
        shift_id: shiftId,
        kind: 'refund',
        amount_uzs: -Math.abs(input.amount_uzs),
        payment_method: input.payment_method,
        source,
        notes: `Vozvrat (${source === 'safe' ? 'seyfdan' : 'kassadan'}): ${input.reason}${input.refund_of_transaction_id ? ` (tx: ${input.refund_of_transaction_id})` : ''}`,
      })
      .select('id')
      .single();
    if (error) throw new BadRequestException(error.message);
    return { id: (trx as { id: string }).id };
  }

  // ===========================================================================
  // DEPOZIT QAYTARISH — bemor depozitidan naqd pul chiqarish (statsionar)
  // patient_ledger.refund yoziladi (ledger balansi kamayadi), va kassadan chiqim
  // (transactions.refund) ham yoziladi.
  // ===========================================================================
  async depositWithdraw(
    clinicId: string,
    userId: string,
    input: z.infer<typeof DepositWithdrawSchema>,
  ) {
    const admin = this.supabase.admin();

    // 1) Bemor depozit balansi (patient_ledger sum) yetarlimi tekshir
    const { data: ledger } = await admin
      .from('patient_ledger')
      .select('amount_uzs')
      .eq('clinic_id', clinicId)
      .eq('patient_id', input.patient_id);
    const balance = (ledger ?? []).reduce(
      (s: number, r: { amount_uzs: number }) => s + Number(r.amount_uzs ?? 0),
      0,
    );
    if (balance < input.amount_uzs) {
      throw new BadRequestException(
        `Bemor depozit balansi yetarli emas: ${balance} so'm bor, ${input.amount_uzs} so'm so'raldi`,
      );
    }

    // 2) Aktiv smena — MAJBURIY
    const shiftId = await this.supabase.requireActiveShift(clinicId);

    const source = input.source ?? 'cash_drawer';

    // 3) Transactions refund (kassadan chiqim)
    const { data: trx, error: trxErr } = await admin
      .from('transactions')
      .insert({
        clinic_id: clinicId,
        patient_id: input.patient_id,
        cashier_id: userId,
        shift_id: shiftId,
        kind: 'refund',
        amount_uzs: -Math.abs(input.amount_uzs),
        payment_method: input.payment_method,
        source,
        notes: `Depozit qaytarish (${source === 'safe' ? 'seyfdan' : 'kassadan'})${input.reason ? `: ${input.reason}` : ''}`,
      })
      .select('id')
      .single();
    if (trxErr) throw new BadRequestException(trxErr.message);
    const trxId = (trx as { id: string }).id;

    // 4) patient_ledger ga refund (negativ — balans kamayadi)
    await admin.from('patient_ledger').insert({
      clinic_id: clinicId,
      patient_id: input.patient_id,
      transaction_id: trxId,
      entry_kind: 'refund',
      amount_uzs: -Math.abs(input.amount_uzs),
      description: `Depozit qaytarish${input.reason ? `: ${input.reason}` : ''}`,
      recorded_by: userId,
    });

    return { id: trxId, new_balance_uzs: balance - input.amount_uzs };
  }

  // ===========================================================================
  // QARZDORLAR RO'YXATI — patient_ledger balansi MANFIY bo'lgan bemorlar
  // (qarz = ledger.sum < 0). Statsionar va boshqa qarzlar shu yerda jamlanadi.
  // ===========================================================================
  async debtors(clinicId: string) {
    const admin = this.supabase.admin();
    const { data: ledger } = await admin
      .from('patient_ledger')
      .select('patient_id, amount_uzs')
      .eq('clinic_id', clinicId);

    // Per-patient balance
    const balances = new Map<string, number>();
    for (const r of (ledger ?? []) as Array<{ patient_id: string; amount_uzs: number }>) {
      balances.set(r.patient_id, (balances.get(r.patient_id) ?? 0) + Number(r.amount_uzs ?? 0));
    }
    const debtorIds = Array.from(balances.entries())
      .filter(([, bal]) => bal < 0)
      .map(([pid]) => pid);

    if (debtorIds.length === 0) return [];

    // Bemor ma'lumotini olish (tarmoqda bemor boshqa filialda ochilgan bo'lishi mumkin)
    const scope = await networkPatientScope(admin, clinicId);
    const { data: patients } = await admin
      .from('patients')
      .select('id, full_name, phone, dob')
      .in('clinic_id', scope)
      .in('id', debtorIds);

    return (
      (patients ?? []) as Array<{
        id: string;
        full_name: string;
        phone: string | null;
        dob: string | null;
      }>
    )
      .map((p) => ({
        ...p,
        debt_uzs: Math.abs(balances.get(p.id) ?? 0),
      }))
      .sort((a, b) => b.debt_uzs - a.debt_uzs);
  }

  // ===========================================================================
  // QARZ TO'LASH — qarzdor bemor pul keltirdi
  // transactions(payment) + patient_ledger(deposit) — balans + ga ko'tariladi
  // ===========================================================================
  async debtPayment(clinicId: string, userId: string, input: z.infer<typeof DebtPaymentSchema>) {
    const admin = this.supabase.admin();

    const { data: shift } = await admin
      .from('shifts')
      .select('id')
      .eq('clinic_id', clinicId)
      .is('closed_at', null)
      .order('opened_at', { ascending: false })
      .limit(1)
      .maybeSingle();

    // 1) Transactions payment (kassaga kirim)
    const { data: trx, error: trxErr } = await admin
      .from('transactions')
      .insert({
        clinic_id: clinicId,
        patient_id: input.patient_id,
        cashier_id: userId,
        shift_id: (shift as { id: string } | null)?.id ?? null,
        kind: 'payment',
        amount_uzs: input.amount_uzs,
        payment_method: input.payment_method,
        notes: `Qarz to'lash${input.notes ? `: ${input.notes}` : ''}`,
      })
      .select('id')
      .single();
    if (trxErr) throw new BadRequestException(trxErr.message);
    const trxId = (trx as { id: string }).id;

    // 2) patient_ledger deposit (musbat — balans yaxshilanadi)
    await admin.from('patient_ledger').insert({
      clinic_id: clinicId,
      patient_id: input.patient_id,
      transaction_id: trxId,
      entry_kind: 'deposit',
      amount_uzs: input.amount_uzs,
      description: `Qarz to'lash${input.notes ? `: ${input.notes}` : ''}`,
      recorded_by: userId,
    });

    // 3) To'lovdan keyingi balans (chekda qoldiq qarzni ko'rsatish uchun).
    const after = await this.patientBalance(clinicId, input.patient_id);
    return { id: trxId, balance_after_uzs: after.balance_uzs };
  }

  // ===========================================================================
  // Bemor balansi (depozit qoldig'i ko'rsatish uchun)
  // ===========================================================================
  async patientBalance(clinicId: string, patientId: string) {
    const { data } = await this.supabase
      .admin()
      .from('patient_ledger')
      .select('amount_uzs')
      .eq('clinic_id', clinicId)
      .eq('patient_id', patientId);
    const balance = (data ?? []).reduce(
      (s: number, r: { amount_uzs: number }) => s + Number(r.amount_uzs ?? 0),
      0,
    );
    return { patient_id: patientId, balance_uzs: balance };
  }

  // ===========================================================================
  // QARZINI BERGANLAR — qarz to'lovlari tarixi (debtPayment marker'i bo'yicha)
  // ===========================================================================
  async debtPayments(
    clinicId: string,
    params: { limit?: number; from?: string; to?: string } = {},
  ) {
    const admin = this.supabase.admin();
    let q = admin
      .from('transactions')
      .select(
        'id, amount_uzs, payment_method, created_at, notes, patient:patients(id, full_name, phone)',
      )
      .eq('clinic_id', clinicId)
      .eq('kind', 'payment')
      .eq('is_void', false)
      .ilike('notes', "Qarz to'lash%")
      .order('created_at', { ascending: false })
      .limit(params.limit ?? 100);
    if (params.from) q = q.gte('created_at', params.from);
    if (params.to) q = q.lte('created_at', params.to);
    const { data } = await q;
    return (
      (data ?? []) as unknown as Array<{
        id: string;
        amount_uzs: number;
        payment_method: string;
        created_at: string;
        notes: string | null;
        patient: { id: string; full_name: string | null; phone: string | null } | null;
      }>
    ).map((t) => ({
      transaction_id: t.id,
      patient_id: t.patient?.id ?? null,
      full_name: t.patient?.full_name ?? null,
      phone: t.patient?.phone ?? null,
      amount_uzs: Number(t.amount_uzs ?? 0),
      payment_method: t.payment_method,
      created_at: t.created_at,
      notes: t.notes,
    }));
  }
}

// -----------------------------------------------------------------------------
// Controller
// -----------------------------------------------------------------------------
@ApiTags('cashier')
@Controller({ path: 'cashier', version: '1' })
class CashierController {
  constructor(private readonly svc: CashierService) {}

  @Get('kpis')
  kpis(@CurrentUser() u: { clinicId: string | null }, @Query('register') register?: string) {
    if (!u.clinicId) throw new ForbiddenException();
    return this.svc.kpis(u.clinicId, register ?? 'reception');
  }

  /**
   * Kassa ekrani: pul qayerda (davr boshi → oxiri, oxirgi o'tkazma) + davr
   * aylanmasi va solishtiruv. Sanalar YYYY-MM-DD (Toshkent); solishtiruv
   * davri berilmasa — @clary/utils comparisonRange (like-for-like).
   */
  @Get('overview')
  overview(
    @CurrentUser() u: { clinicId: string | null },
    @Query('register') register?: string,
    @Query('from') from?: string,
    @Query('to') to?: string,
    @Query('cmp_from') cmpFrom?: string,
    @Query('cmp_to') cmpTo?: string,
    @Query('preset') preset?: string,
  ) {
    if (!u.clinicId) throw new ForbiddenException();
    const reg = register === 'inpatient' ? 'inpatient' : 'reception';
    const range = presetRange(undefined, from, to, 'today');
    const cmp =
      isIsoDay(cmpFrom) && isIsoDay(cmpTo)
        ? { from: cmpFrom, to: cmpTo }
        : comparisonRange(
            range,
            PERIOD_PRESETS.has(preset ?? '') ? (preset as PeriodPreset) : undefined,
          );
    return this.svc.overview(u.clinicId, reg, range, cmp);
  }

  @Get('top-debtors')
  topDebtors(@CurrentUser() u: { clinicId: string | null }, @Query('limit') limit?: string) {
    if (!u.clinicId) throw new ForbiddenException();
    const lim = Math.min(50, Math.max(1, Number(limit ?? 5) || 5));
    return this.svc.topDebtors(u.clinicId, lim);
  }

  @Get('safe-balance')
  safeBalance(@CurrentUser() u: { clinicId: string | null }, @Query('register') register?: string) {
    if (!u.clinicId) throw new ForbiddenException();
    return this.svc.safeBalance(u.clinicId, register ?? 'reception');
  }

  @Get('cash-on-hand')
  cashOnHand(@CurrentUser() u: { clinicId: string | null }, @Query('register') register?: string) {
    if (!u.clinicId) throw new ForbiddenException();
    return this.svc.cashOnHand(u.clinicId, register ?? 'reception');
  }

  @Get('cash-on-hand-entries')
  cashOnHandEntries(
    @CurrentUser() u: { clinicId: string | null },
    @Query('register') register?: string,
  ) {
    if (!u.clinicId) throw new ForbiddenException();
    return this.svc.cashOnHandEntries(u.clinicId, register ?? 'reception');
  }

  // --- Naqdsiz pul (karta/o'tkazma) — naqd bilan bir xil boshqaruv ---
  @Get('noncash-balance')
  noncashBalance(
    @CurrentUser() u: { clinicId: string | null },
    @Query('register') register?: string,
  ) {
    if (!u.clinicId) throw new ForbiddenException();
    return this.svc.noncashBalance(u.clinicId, register ?? 'reception');
  }

  @Get('noncash-by-class')
  noncashByClass(
    @CurrentUser() u: { clinicId: string | null },
    @Query('register') register?: string,
  ) {
    if (!u.clinicId) throw new ForbiddenException();
    return this.svc.noncashByClass(u.clinicId, register ?? 'reception');
  }

  // Oy yopish sehrgari uchun: qoldiq ANIQ usul kesimida (click/payme alohida).
  @Get('noncash-pending-by-method')
  noncashPendingByMethod(
    @CurrentUser() u: { clinicId: string | null },
    @Query('register') register?: string,
  ) {
    if (!u.clinicId) throw new ForbiddenException();
    return this.svc.noncashPendingByMethod(u.clinicId, register ?? 'reception');
  }

  @Post('settle-to-bank')
  @Roles('clinic_admin', 'clinic_owner', 'super_admin', 'cashier')
  @Audit({ action: 'cashier.settle_to_bank', resourceType: 'bank_settlements' })
  settleToBank(
    @CurrentUser() u: { clinicId: string | null; userId: string | null },
    @Body() body: unknown,
  ) {
    if (!u.clinicId || !u.userId) throw new ForbiddenException();
    const schema = z.object({
      amount_uzs: z.number().int().positive(),
      destination: z.enum(['bank', 'safe']).optional(),
      method: z.string().max(30).nullish(),
      bank_account_id: z.string().uuid().nullish(),
      category: z.string().max(120).nullish(),
      bank_name: z.string().max(120).optional(),
      reference: z.string().max(120).optional(),
      notes: z.string().max(500).optional(),
      register: z.string().max(20).optional(),
    });
    return this.svc.settleToBank(u.clinicId, u.userId, schema.parse(body));
  }

  // Kassa auditi — "Seyfga o'tmagan naqd" ortidagi to'liq manzara.
  // Faqat rahbariyat: bu yerda maosh summalari va seyf harakati ko'rinadi.
  @Get('audit')
  @Roles('clinic_admin', 'clinic_owner', 'super_admin')
  cashAudit(@CurrentUser() u: { clinicId: string | null }, @Query('register') register?: string) {
    if (!u.clinicId) throw new ForbiddenException();
    return this.svc.cashAudit(u.clinicId, register ?? 'reception');
  }

  @Get('safe-entries')
  safeEntries(
    @CurrentUser() u: { clinicId: string | null },
    @Query('limit') limit?: string,
    @Query('register') register?: string,
  ) {
    if (!u.clinicId) throw new ForbiddenException();
    const lim = Math.min(500, Math.max(1, Number(limit ?? 200) || 200));
    return this.svc.safeEntries(u.clinicId, { limit: lim, register: register ?? 'reception' });
  }

  @Post('safe-deposit')
  @Audit({ action: 'safe.deposit_added', resourceType: 'safe_deposits' })
  async addSafeDeposit(
    @CurrentUser() u: { clinicId: string | null; userId: string | null },
    @Body() body: unknown,
  ) {
    if (!u.clinicId || !u.userId) throw new ForbiddenException();
    const schema = z.object({
      amount_uzs: z.number().int().positive(),
      reason: z.string().min(3).max(500),
      register: z.enum(['reception', 'inpatient']).optional(),
    });
    const input = schema.parse(body);
    const result = await this.svc.addSafeDeposit(u.clinicId, u.userId, input);
    emitReportEvent({
      type: 'safe_deposit',
      clinicId: u.clinicId,
      amountUzs: input.amount_uzs,
      notes: input.reason,
    });
    return result;
  }

  @Patch('safe-deposit/:id')
  @Roles('clinic_admin', 'clinic_owner', 'super_admin')
  @Audit({ action: 'safe.deposit_updated', resourceType: 'safe_deposits' })
  updateSafeDeposit(
    @CurrentUser() u: { clinicId: string | null },
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: unknown,
  ) {
    if (!u.clinicId) throw new ForbiddenException();
    const schema = z.object({
      amount_uzs: z.number().int().positive().optional(),
      reason: z.string().min(3).max(500).optional(),
    });
    return this.svc.updateSafeDeposit(u.clinicId, id, schema.parse(body));
  }

  @Delete('safe-deposit/:id')
  @Roles('clinic_admin', 'clinic_owner', 'super_admin')
  @Audit({ action: 'safe.deposit_deleted', resourceType: 'safe_deposits' })
  deleteSafeDeposit(
    @CurrentUser() u: { clinicId: string | null; userId: string | null },
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    if (!u.clinicId || !u.userId) throw new ForbiddenException();
    return this.svc.deleteSafeDeposit(u.clinicId, u.userId, id);
  }

  @Get('cash-flow')
  cashFlow(
    @CurrentUser() u: { clinicId: string | null },
    @Query('from') from?: string,
    @Query('to') to?: string,
    @Query('register') register?: string,
  ) {
    if (!u.clinicId) throw new ForbiddenException();
    // Default: bugun (Asia/Tashkent)
    const now = new Date();
    const todayStart = new Date(now);
    todayStart.setHours(0, 0, 0, 0);
    const todayEnd = new Date(now);
    todayEnd.setHours(23, 59, 59, 999);
    return this.svc.cashFlow(
      u.clinicId,
      from ?? todayStart.toISOString(),
      to ?? todayEnd.toISOString(),
      register ?? 'reception',
    );
  }

  @Post('encash')
  @Audit({ action: 'cash.encashment', resourceType: 'transactions' })
  async encash(
    @CurrentUser() u: { clinicId: string | null; userId: string | null },
    @Body() body: unknown,
  ) {
    if (!u.clinicId || !u.userId) throw new ForbiddenException();
    const schema = z.object({
      amount_uzs: z.number().int().positive(),
      destination: z.string().min(1).max(120),
      notes: z.string().max(500).optional(),
      register: z.enum(['reception', 'inpatient']).optional(),
    });
    const input = schema.parse(body);
    const result = await this.svc.encash(u.clinicId, u.userId, input);
    emitReportEvent({
      type: 'encash',
      clinicId: u.clinicId,
      amountUzs: input.amount_uzs,
      destination: input.destination,
      notes: input.notes,
    });
    return result;
  }

  @Post('adjustment')
  @Roles('clinic_admin', 'clinic_owner', 'super_admin')
  @Audit({ action: 'cash.adjustment_created', resourceType: 'transactions' })
  async adjustment(
    @CurrentUser() u: { clinicId: string | null; userId: string | null },
    @Body() body: unknown,
  ) {
    if (!u.clinicId || !u.userId) throw new ForbiddenException();
    const schema = z.object({
      type: z.enum(['cash_correction', 'patient_balance_correction']),
      amount_uzs: z.number().int(),
      payment_method: z.string().min(1).max(40),
      reason: z.string().min(10).max(500),
      patient_id: z.string().uuid().optional(),
    });
    const input = schema.parse(body);
    const result = await this.svc.adjustment(u.clinicId, u.userId, input);
    emitReportEvent({
      type: 'adjustment',
      clinicId: u.clinicId,
      amountUzs: input.amount_uzs,
      notes: input.reason,
    });
    return result;
  }

  @Get('transactions')
  transactions(
    @CurrentUser() u: { clinicId: string | null },
    @Query('from') from?: string,
    @Query('to') to?: string,
    @Query('method') method?: string,
    @Query('kind') kind?: string,
    @Query('include_void') includeVoid?: string,
    @Query('amount') amount?: string,
    @Query('search') search?: string,
    @Query('limit') limit?: string,
    @Query('register') register?: string,
  ) {
    if (!u.clinicId) throw new ForbiddenException();
    return this.svc.transactions(u.clinicId, {
      from,
      to,
      method,
      kind,
      include_void: includeVoid === 'true',
      amount: amount ? Number(amount) : undefined,
      search,
      limit: limit ? Math.min(Number(limit), 2000) : undefined,
      register: register ?? 'reception',
    });
  }

  @Get('expenses')
  expenses(
    @CurrentUser() u: { clinicId: string | null },
    @Query('from') from?: string,
    @Query('to') to?: string,
    @Query('category') category?: string,
    @Query('register') register?: string,
  ) {
    if (!u.clinicId) throw new ForbiddenException();
    return this.svc.expenses(u.clinicId, { from, to, category, register: register ?? 'reception' });
  }

  @Post('expenses')
  @Audit({ action: 'expense.created', resourceType: 'expenses' })
  async createExpense(
    @CurrentUser() u: { clinicId: string | null; userId: string | null },
    @Body() body: unknown,
  ) {
    if (!u.clinicId || !u.userId) throw new ForbiddenException();
    const input = ExpenseSchema.parse(body);
    const result = await this.svc.createExpense(u.clinicId, u.userId, input);
    emitReportEvent({
      type: 'expense',
      clinicId: u.clinicId,
      amountUzs: input.amount_uzs,
      notes: input.description,
    });
    return result;
  }

  @Patch('expenses/:id/void')
  @Audit({ action: 'expense.voided', resourceType: 'expenses' })
  voidExpense(
    @CurrentUser() u: { clinicId: string | null; userId: string | null },
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    if (!u.clinicId || !u.userId) throw new ForbiddenException();
    return this.svc.voidExpense(u.clinicId, u.userId, id);
  }

  @Get('shifts/:id/breakdown')
  breakdown(@CurrentUser() u: { clinicId: string | null }, @Param('id', ParseUUIDPipe) id: string) {
    if (!u.clinicId) throw new ForbiddenException();
    return this.svc.shiftBreakdown(u.clinicId, id);
  }

  @Post('refund')
  @Audit({ action: 'cashier.refund', resourceType: 'transactions' })
  async refund(
    @CurrentUser() u: { clinicId: string | null; userId: string | null },
    @Body() body: unknown,
  ) {
    if (!u.clinicId || !u.userId) throw new ForbiddenException();
    const input = RefundSchema.parse(body);
    const result = await this.svc.refund(u.clinicId, u.userId, input);
    emitReportEvent({
      type: 'refund',
      clinicId: u.clinicId,
      amountUzs: input.amount_uzs,
      notes: input.reason,
    });
    return result;
  }

  @Post('deposit-withdraw')
  @Audit({ action: 'cashier.deposit_withdraw', resourceType: 'patient_ledger' })
  depositWithdraw(
    @CurrentUser() u: { clinicId: string | null; userId: string | null },
    @Body() body: unknown,
  ) {
    if (!u.clinicId || !u.userId) throw new ForbiddenException();
    return this.svc.depositWithdraw(u.clinicId, u.userId, DepositWithdrawSchema.parse(body));
  }

  @Get('debtors')
  debtors(@CurrentUser() u: { clinicId: string | null }) {
    if (!u.clinicId) throw new ForbiddenException();
    return this.svc.debtors(u.clinicId);
  }

  @Post('debt-payment')
  @Audit({ action: 'cashier.debt_payment', resourceType: 'transactions' })
  debtPayment(
    @CurrentUser() u: { clinicId: string | null; userId: string | null },
    @Body() body: unknown,
  ) {
    if (!u.clinicId || !u.userId) throw new ForbiddenException();
    return this.svc.debtPayment(u.clinicId, u.userId, DebtPaymentSchema.parse(body));
  }

  @Get('patients/:id/balance')
  patientBalance(
    @CurrentUser() u: { clinicId: string | null },
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    if (!u.clinicId) throw new ForbiddenException();
    return this.svc.patientBalance(u.clinicId, id);
  }

  @Get('debt-payments')
  debtPayments(
    @CurrentUser() u: { clinicId: string | null },
    @Query('limit') limit?: string,
    @Query('from') from?: string,
    @Query('to') to?: string,
  ) {
    if (!u.clinicId) throw new ForbiddenException();
    return this.svc.debtPayments(u.clinicId, {
      limit: limit ? Number(limit) : undefined,
      from,
      to,
    });
  }
}

@Module({
  controllers: [CashierController],
  providers: [CashierService, SupabaseService],
  exports: [CashierService],
})
export class CashierModule {}
