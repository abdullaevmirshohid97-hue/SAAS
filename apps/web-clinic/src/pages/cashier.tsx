import { useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Archive,
  ArrowDownRight,
  ChevronDown,
  ArrowUpRight,
  CalendarRange,
  CreditCard,
  Download,
  Eye,
  EyeOff,
  Lock,
  PiggyBank,
  Plus,
  Printer,
  Receipt,
  Search,
  Settings,
  Trash2,
  AlertCircle,
  X,
} from 'lucide-react';
import {
  Button,
  Card,
  CardContent,
  Dialog,
  DialogContent,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  EmptyState,
  Input,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@clary/ui-web';

import { toast } from 'sonner';

import { api } from '@/lib/api';
import { printPaymentReceipt } from '@/lib/print-receipt';
import { useAuth } from '@/providers/auth-provider';
import { EncashDialog } from '@/components/cashier/encash-dialog';
import { DayZReportDialog } from '@/components/cashier/day-z-report-dialog';
import { SettleBankDialog } from '@/components/cashier/settle-bank-dialog';
import { KpiDetailDialog, type KpiMetric } from '@/components/cashier/kpi-detail-dialog';
import { AdjustmentDialog } from '@/components/cashier/adjustment-dialog';
import { SourcePicker } from '@/components/cashier/source-picker';
import { methodLabel } from '@/components/cashier/payment-split-editor';
import { SafePanelDialog } from '@/components/cashier/safe-panel-dialog';
import { PlaceCard, daysSince } from '@/components/cashier/place-card';
import { WhatHappens } from '@/components/cashier/what-happens';
import { KpiTile } from '@/components/analytics/bits';
import { PeriodPicker, tashkentToday, usePeriod } from '@/components/period/period-picker';
import { fmtIsoDay } from '@clary/utils';

// Daromad maydonlari yashirin — PIN orqali ochiladi. 5 daqiqa davomida
// ochiq qoladi, keyin yana yashiriladi.
const REVEAL_KEY = 'cashier_revenue_revealed_until';
const REVEAL_TTL_MS = 5 * 60_000;
function isRevenueRevealed() {
  const v = sessionStorage.getItem(REVEAL_KEY);
  return v ? Number(v) > Date.now() : false;
}
function setRevenueRevealed() {
  sessionStorage.setItem(REVEAL_KEY, String(Date.now() + REVEAL_TTL_MS));
}
function lockRevenue() {
  sessionStorage.removeItem(REVEAL_KEY);
}

type TabId = 'transactions' | 'expenses';

const PAYMENT_METHODS = [
  { v: 'cash', label: 'Naqd' },
  { v: 'card', label: 'Plastik' },
  { v: 'transfer', label: "O'tkazma" },
  { v: 'click', label: 'Click' },
  { v: 'payme', label: 'Payme' },
  { v: 'humo', label: 'Humo' },
  { v: 'uzcard', label: 'Uzcard' },
] as const;
type PaymentMethod = (typeof PAYMENT_METHODS)[number]['v'];

const fmt = (n: number) => Number(n ?? 0).toLocaleString('uz-UZ');

// Tanlangan davr to'lovlarini CSV qilib yuklab beradi
async function exportCashierCsv(from: string, to: string, method: string, register: string) {
  try {
    const data = await api.cashier.transactions({
      from,
      to,
      method: method === 'all' ? undefined : method,
      include_void: true,
      limit: 1000,
      register,
    });
    const txs =
      (data as Array<{
        created_at: string;
        amount_uzs: number;
        kind: string;
        payment_method: string;
        is_void?: boolean;
        patient?: { full_name?: string; phone?: string | null } | null;
        items?: Array<{ service_name_snapshot: string; quantity: number }>;
      }>) ?? [];
    const header = [
      'Sana/Vaqt',
      'Bemor',
      'Telefon',
      'Xizmatlar',
      "To'lov usuli",
      'Tur',
      'Summa',
      'Holat',
    ];
    const rows = txs.map((t) => [
      new Date(t.created_at).toLocaleString('uz-UZ'),
      t.patient?.full_name ?? '',
      t.patient?.phone ?? '',
      (t.items ?? []).map((i) => `${i.service_name_snapshot} ×${i.quantity}`).join('; '),
      t.payment_method,
      t.kind,
      String(t.amount_uzs),
      t.is_void ? 'Bekor qilingan' : '',
    ]);
    const csv = [header, ...rows]
      .map((r) => r.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(','))
      .join('\n');
    const blob = new Blob(['﻿' + csv], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `kassa-${from.slice(0, 10)}_${to.slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    toast.success(`${txs.length} ta yozuv eksport qilindi`);
  } catch (e) {
    toast.error((e as Error).message || 'Eksport xatosi');
  }
}

export function CashierPage() {
  const [tab, setTab] = useState<TabId>('transactions');
  // Registr — qaysi kassa: qabulxona (xizmatlar) yoki statsionar.
  const [sp] = useSearchParams();
  const [register, setRegister] = useState<'reception' | 'inpatient'>(
    sp.get('reg') === 'inpatient' ? 'inpatient' : 'reception',
  );
  // Yagona davr tanlagich (UX 1-1): kartalar, davr natijasi va ro'yxat — bitta davr.
  const period = usePeriod({ defaultPreset: 'today' });
  const [method, setMethod] = useState<string>('all');
  const [expenseOpen, setExpenseOpen] = useState(false);
  const [encashOpen, setEncashOpen] = useState(false);
  const [settleOpen, setSettleOpen] = useState(false);
  const [kpiDetail, setKpiDetail] = useState<{
    metric: KpiMetric;
    from?: string;
    to?: string;
    label: string;
  } | null>(null);
  const [adjustmentOpen, setAdjustmentOpen] = useState(false);
  const [dayReportOpen, setDayReportOpen] = useState(false);
  const [safePanelOpen, setSafePanelOpen] = useState(false);
  const { role: userRole } = useAuth();
  const isAdminRole =
    userRole === 'clinic_admin' || userRole === 'clinic_owner' || userRole === 'super_admin';
  const [refundOpen, setRefundOpen] = useState(false);
  const [depositWdOpen, setDepositWdOpen] = useState(false);
  const navigate = useNavigate();
  const [revealed, setRevealed] = useState(isRevenueRevealed());
  const [pinDialog, setPinDialog] = useState(false);

  // Ro'yxatlar uchun Toshkent kuni chegaralari (ISO).
  const from = new Date(`${period.from}T00:00:00+05:00`).toISOString();
  const to = new Date(`${period.to}T23:59:59.999+05:00`).toISOString();

  const { data: kpis } = useQuery({
    queryKey: ['cashier', 'kpis', register],
    queryFn: () => api.cashier.kpis(register),
    refetchInterval: 30_000,
  });

  const { data: ov, isLoading: ovLoading } = useQuery({
    queryKey: ['cashier', 'overview', register, period.key],
    queryFn: () => api.cashier.overview({ register, ...period.params }),
    enabled: period.ready,
    refetchInterval: 30_000,
    placeholderData: keepPreviousData,
  });

  const place = (k: 'cash' | 'safe' | 'pending' | 'bank') => ov?.places.find((p) => p.place === k);
  const bal = {
    cash: place('cash')?.closing ?? 0,
    safe: place('safe')?.closing ?? 0,
    pending: place('pending')?.closing ?? 0,
    bank: place('bank')?.closing ?? 0,
  };
  const cur = ov?.current;
  const singleDay = period.from === period.to;
  // Tushum bir kunlik davrda ochiq; uzoq davr tushumi va foyda — PIN bilan.
  const showRevenue = revealed || singleDay;
  const hidden = '•••••••';
  // Eskirgan pul: turibdi, lekin uzoq vaqt o'tkazilmagan (days=null — hech qachon).
  const stale = (k: 'cash' | 'pending', minDays: number) => {
    const p = place(k);
    if (!p || p.closing <= 0 || p.inflow == null) return null;
    const d = daysSince(p.last_transfer?.at);
    return d == null || d >= minDays ? { days: d } : null;
  };
  const cashStale = stale('cash', 1);
  const pendingStale = stale('pending', 3);
  const methodsTotal = cur
    ? Math.max(
        1,
        cur.by_method.cash + cur.by_method.card + cur.by_method.transfer + cur.by_method.other,
      )
    : 1;

  return (
    <div className="space-y-3">
      {/* ---------- Sarlavha: registr + davr + 2 asosiy amal + boshqalar ---------- */}
      <div className="flex flex-wrap items-center gap-2">
        <h1 className="mr-1 text-2xl font-semibold tracking-tight">Kassa</h1>
        <div className="bg-muted/40 inline-flex rounded-lg border p-0.5">
          {(['reception', 'inpatient'] as const).map((r) => (
            <button
              key={r}
              type="button"
              onClick={() => setRegister(r)}
              className={
                'h-8 rounded-md px-3 text-sm font-medium transition ' +
                (register === r
                  ? 'bg-background shadow-sm'
                  : 'text-muted-foreground hover:text-foreground')
              }
            >
              {r === 'reception' ? 'Qabulxona' : 'Statsionar'}
            </button>
          ))}
        </div>
        <div className="flex-1" />
        <Button variant="outline" size="sm" onClick={() => setExpenseOpen(true)}>
          <Plus className="mr-1 h-4 w-4" /> Rasxot qo‘shish
        </Button>
        <Button size="sm" onClick={() => setEncashOpen(true)}>
          <Archive className="mr-1 h-4 w-4" /> Naqdni seyfga o‘tkazish
        </Button>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="outline" size="sm">
              Boshqa amallar <ChevronDown className="ml-1 h-4 w-4" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="min-w-[15rem]">
            <DropdownMenuItem onSelect={() => setDayReportOpen(true)}>
              <Receipt className="h-4 w-4" /> Z-hisobot (smena yakuni)
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={() => setSettleOpen(true)}>
              <CreditCard className="h-4 w-4" /> Naqdsiz pul bankka/seyfga tushdi
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={() => setSafePanelOpen(true)}>
              <Archive className="h-4 w-4" /> Seyf (kirim, chiqim, tarix)
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem onSelect={() => setRefundOpen(true)}>
              <ArrowUpRight className="h-4 w-4 rotate-180" /> Vozvrat (pul qaytarish)
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={() => setDepositWdOpen(true)}>
              <PiggyBank className="h-4 w-4" /> Depozitni qaytarish
            </DropdownMenuItem>
            {isAdminRole && (
              <DropdownMenuItem onSelect={() => setAdjustmentOpen(true)}>
                <Settings className="h-4 w-4" /> Tuzatish (kassa farqi)
              </DropdownMenuItem>
            )}
            <DropdownMenuSeparator />
            <DropdownMenuItem onSelect={() => exportCashierCsv(from, to, method, register)}>
              <Download className="h-4 w-4" /> Excel (tanlangan davr)
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={() => navigate('/cashier/audit')}>
              <CalendarRange className="h-4 w-4" /> Kassa auditi (kunma-kun tarix)
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>

      <div className="bg-card rounded-xl border px-3 py-2">
        <PeriodPicker
          period={period}
          presets={['today', 'yesterday', 'week', 'month', 'cycle_current', 'cycle', 'custom']}
        />
      </div>

      {/* ---------- Pul hozir qayerda ---------- */}
      <section aria-label="Pul qayerda" className="space-y-2">
        <div className="text-muted-foreground flex flex-wrap items-center gap-x-4 gap-y-1 text-xs">
          <span>
            Qoldiqlar <b className="text-foreground">{fmtIsoDay(period.to)}</b> kun oxiri holatiga
            {period.to === tashkentToday() ? ' (hozir)' : ''}
          </span>
          {ov?.degraded && (
            <span className="text-amber-700 dark:text-amber-400">
              Kirim/chiqim tafsiloti uchun baza yangilanishi kerak (migratsiya 20261202000001)
            </span>
          )}
        </div>
        {ovLoading && !ov ? (
          <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">
            {[0, 1, 2, 3].map((i) => (
              <div key={i} className="bg-muted/40 h-56 animate-pulse rounded-xl" />
            ))}
          </div>
        ) : ov ? (
          <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">
            {ov.places.map((p) => (
              <PlaceCard
                key={p.place}
                place={p}
                overview={ov}
                actions={
                  p.place === 'cash' ? (
                    <>
                      <Button
                        size="sm"
                        variant="outline"
                        className="h-7 text-xs"
                        onClick={() => setEncashOpen(true)}
                      >
                        Seyfga o‘tkazish
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        className="text-primary h-7 text-xs"
                        onClick={() => navigate('/cashier/audit')}
                      >
                        Kunma-kun tarix
                      </Button>
                    </>
                  ) : p.place === 'safe' ? (
                    <>
                      <Button
                        size="sm"
                        variant="outline"
                        className="h-7 text-xs"
                        onClick={() => setSafePanelOpen(true)}
                      >
                        Seyf harakati
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        className="text-primary h-7 text-xs"
                        onClick={() => navigate('/cashier/audit?tab=safe')}
                      >
                        Kunma-kun tarix
                      </Button>
                    </>
                  ) : p.place === 'pending' ? (
                    <>
                      <Button
                        size="sm"
                        variant="outline"
                        className="h-7 text-xs"
                        onClick={() => setSettleOpen(true)}
                      >
                        Bankka tushdi deb belgilash
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        className="text-primary h-7 text-xs"
                        onClick={() => navigate('/cashier/audit?tab=bank')}
                      >
                        Tarix
                      </Button>
                    </>
                  ) : (
                    <Button
                      size="sm"
                      variant="ghost"
                      className="text-primary h-7 text-xs"
                      onClick={() => navigate('/bank')}
                    >
                      Bank ko‘chirmasi
                    </Button>
                  )
                }
              />
            ))}
          </div>
        ) : null}
      </section>

      {/* ---------- Davr natijasi ---------- */}
      {cur && ov && (
        <section aria-label="Davr natijasi" className="bg-card space-y-3 rounded-xl border p-3.5">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 className="text-sm font-semibold">
              Davr: {period.label}{' '}
              <span className="text-muted-foreground font-normal">
                · solishtiruv {period.cmpLabel}
              </span>
            </h2>
            {revealed ? (
              <button
                type="button"
                onClick={() => {
                  lockRevenue();
                  setRevealed(false);
                  toast.success('Daromad maydonlari yashirildi');
                }}
                className="text-muted-foreground hover:text-foreground inline-flex items-center gap-1 text-xs"
              >
                <EyeOff className="h-3.5 w-3.5" /> Yashirish
              </button>
            ) : (
              <button
                type="button"
                onClick={() => setPinDialog(true)}
                className="text-muted-foreground hover:text-foreground inline-flex items-center gap-1 text-xs"
              >
                <Eye className="h-3.5 w-3.5" /> Daromadni ko‘rsatish (PIN)
              </button>
            )}
          </div>
          <div className="grid grid-cols-2 gap-2.5 md:grid-cols-3 xl:grid-cols-5">
            <KpiTile
              label={`Tushum${cur.refunds ? ' (vozvratsiz)' : ''}`}
              value={showRevenue ? fmt(cur.revenue) : hidden}
              delta={showRevenue ? ov.delta_pct.revenue : undefined}
              hint={showRevenue ? `${cur.revenue_count} to‘lov` : 'PIN bilan ochiladi'}
              onClick={
                showRevenue
                  ? () => setKpiDetail({ metric: 'revenue', from, to, label: period.label })
                  : () => setPinDialog(true)
              }
            />
            <KpiTile
              label="Rasxot"
              value={fmt(cur.expenses)}
              delta={ov.delta_pct.expenses}
              invert
              hint={`${cur.expenses_count} ta`}
              onClick={() => setKpiDetail({ metric: 'expenses', from, to, label: period.label })}
            />
            <KpiTile
              label="Maosh to‘landi"
              value={fmt(cur.payroll)}
              delta={ov.delta_pct.payroll}
              invert
              hint={`hisoblangan ulush ${fmt(cur.commission)}`}
            />
            <KpiTile
              label="Kassa foydasi"
              value={revealed ? fmt(cur.cash_profit) : hidden}
              delta={revealed ? ov.delta_pct.cash_profit : undefined}
              tone={revealed ? (cur.cash_profit >= 0 ? 'good' : 'bad') : undefined}
              hint="tushum − rasxot − to‘langan maosh"
              onClick={revealed ? undefined : () => setPinDialog(true)}
            />
            <KpiTile
              label="Hisoblangan foyda"
              value={revealed ? fmt(cur.accrued_profit) : hidden}
              delta={revealed ? ov.delta_pct.accrued_profit : undefined}
              hint="tushum − rasxot − hisoblangan ulush"
              onClick={revealed ? undefined : () => setPinDialog(true)}
            />
          </div>
          {showRevenue && cur.revenue > 0 && (
            <div>
              <div className="bg-muted flex h-2.5 overflow-hidden rounded-full">
                {[
                  ['bg-emerald-500', cur.by_method.cash],
                  ['bg-blue-600', cur.by_method.card],
                  ['bg-violet-600', cur.by_method.transfer],
                  ['bg-sky-500', cur.by_method.other],
                ].map(([c, v], i) => (
                  <div
                    key={i}
                    className={c as string}
                    style={{ width: `${(Number(v) / methodsTotal) * 100}%` }}
                  />
                ))}
              </div>
              <div className="mt-1.5 flex flex-wrap gap-x-4 gap-y-1 text-xs">
                {[
                  ['bg-emerald-500', 'Naqd', cur.by_method.cash],
                  ['bg-blue-600', 'Plastik', cur.by_method.card],
                  ['bg-violet-600', 'O‘tkazma', cur.by_method.transfer],
                  ['bg-sky-500', 'Click / Payme', cur.by_method.other],
                ]
                  .filter(([, , v]) => Number(v) !== 0)
                  .map(([c, l, v]) => (
                    <span key={l as string} className="inline-flex items-center gap-1.5">
                      <span className={`h-2.5 w-2.5 rounded-sm ${c as string}`} />
                      {l as string} <b className="font-semibold tabular-nums">{fmt(Number(v))}</b>
                      <span className="text-muted-foreground">
                        {Math.round((Number(v) / methodsTotal) * 100)}%
                      </span>
                    </span>
                  ))}
                {cur.refunds > 0 && (
                  <span className="text-rose-700 dark:text-rose-400">
                    Vozvrat −{fmt(cur.refunds)} ({cur.refunds_count})
                  </span>
                )}
              </div>
            </div>
          )}
        </section>
      )}

      {/* ---------- Diqqat ---------- */}
      {(() => {
        const chips: Array<{ text: string; tone: 'warn' | 'bad' | 'muted'; onClick?: () => void }> =
          [];
        if (cashStale)
          chips.push({
            text:
              cashStale.days == null
                ? 'Kassadagi naqd hali seyfga o‘tkazilmagan'
                : `Naqd ${cashStale.days} kundan beri seyfga o‘tmagan`,
            tone: 'warn',
            onClick: () => setEncashOpen(true),
          });
        if (pendingStale)
          chips.push({
            text:
              pendingStale.days == null
                ? 'Naqdsiz pul hali bankka o‘tkazilmagan'
                : `Naqdsiz pul ${pendingStale.days} kundan beri bankka tushmagan`,
            tone: 'warn',
            onClick: () => setSettleOpen(true),
          });
        if ((kpis?.open_shifts ?? 0) > 1)
          chips.push({ text: `${kpis?.open_shifts} ta smena ochiq`, tone: 'muted' });
        if ((kpis?.pharmacy_debt ?? 0) > 0)
          chips.push({
            text: `Dorixona qarzi ${fmt(kpis?.pharmacy_debt ?? 0)}`,
            tone: 'bad',
            onClick: () => setKpiDetail({ metric: 'pharmacy_debt', label: 'Dorixona qarzdorlari' }),
          });
        if ((kpis?.inpatient_debt ?? 0) > 0)
          chips.push({
            text: `Statsionar qarzi ${fmt(kpis?.inpatient_debt ?? 0)}`,
            tone: 'bad',
            onClick: () => setKpiDetail({ metric: 'inpatient_debt', label: 'Qarzdor bemorlar' }),
          });
        if (chips.length === 0) return null;
        return (
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="mr-1 inline-flex items-center gap-1 text-xs font-semibold">
              <AlertCircle className="h-3.5 w-3.5" /> Diqqat:
            </span>
            {chips.map((c) => (
              <button
                key={c.text}
                type="button"
                onClick={c.onClick}
                disabled={!c.onClick}
                className={
                  'rounded-full border px-2.5 py-1 text-xs font-medium ' +
                  (c.tone === 'warn'
                    ? 'border-amber-300 bg-amber-50 text-amber-800 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-300'
                    : c.tone === 'bad'
                      ? 'border-rose-300 bg-rose-50 text-rose-800 dark:border-rose-800 dark:bg-rose-950/40 dark:text-rose-300'
                      : 'text-muted-foreground')
                }
              >
                {c.text}
              </button>
            ))}
          </div>
        );
      })()}

      {pinDialog && (
        <RevenuePinDialog
          onClose={() => setPinDialog(false)}
          onVerified={() => {
            setRevenueRevealed();
            setRevealed(true);
            setPinDialog(false);
            toast.success('Daromad maydonlari ochildi (5 daqiqa)');
          }}
        />
      )}

      {/* ---------- Ro'yxat ---------- */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="bg-muted/30 inline-flex flex-wrap rounded-lg border p-1">
          <TabButton active={tab === 'transactions'} onClick={() => setTab('transactions')}>
            <Receipt className="mr-1 h-4 w-4" /> To‘lovlar
          </TabButton>
          <TabButton active={tab === 'expenses'} onClick={() => setTab('expenses')}>
            <ArrowDownRight className="mr-1 h-4 w-4" /> Rasxotlar
          </TabButton>
          <TabButton active={false} onClick={() => setSafePanelOpen(true)}>
            <Archive className="mr-1 h-4 w-4" /> Seyf harakati
          </TabButton>
          <TabButton active={false} onClick={() => navigate('/cashier/debtors')}>
            <AlertCircle className="mr-1 h-4 w-4" /> Qarzdorlar
          </TabButton>
        </div>
        {tab === 'transactions' && (
          <Select value={method} onValueChange={setMethod}>
            <SelectTrigger className="w-40">
              <SelectValue placeholder="To‘lov usuli" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Barcha usullar</SelectItem>
              <SelectItem value="cash">Naqd</SelectItem>
              <SelectItem value="card">Plastik</SelectItem>
              <SelectItem value="click">Click</SelectItem>
              <SelectItem value="payme">Payme</SelectItem>
              <SelectItem value="transfer">O‘tkazma</SelectItem>
            </SelectContent>
          </Select>
        )}
      </div>

      <div className="flex h-[min(70vh,640px)] min-h-[320px] flex-col">
        {tab === 'transactions' ? (
          <TransactionsList
            from={from}
            to={to}
            method={method === 'all' ? undefined : method}
            register={register}
          />
        ) : (
          <ExpensesList from={period.from} to={period.to} register={register} />
        )}
      </div>

      <ExpenseDialog
        open={expenseOpen}
        onOpenChange={setExpenseOpen}
        register={register}
        balances={ov ? bal : undefined}
      />
      {encashOpen && (
        <EncashDialog
          onClose={() => setEncashOpen(false)}
          defaultAmount={bal.cash > 0 ? bal.cash : undefined}
          availableCash={bal.cash}
          balances={ov ? { cash: bal.cash, safe: bal.safe } : undefined}
          register={register}
        />
      )}
      {settleOpen && (
        <SettleBankDialog
          onClose={() => setSettleOpen(false)}
          pendingUzs={bal.pending}
          balances={ov ? { pending: bal.pending, bank: bal.bank, safe: bal.safe } : undefined}
          register={register}
        />
      )}
      {kpiDetail && (
        <KpiDetailDialog
          metric={kpiDetail.metric}
          from={kpiDetail.from}
          to={kpiDetail.to}
          label={kpiDetail.label}
          onClose={() => setKpiDetail(null)}
        />
      )}
      {adjustmentOpen && <AdjustmentDialog onClose={() => setAdjustmentOpen(false)} />}
      {dayReportOpen && <DayZReportDialog onClose={() => setDayReportOpen(false)} />}
      {safePanelOpen && (
        <SafePanelDialog onClose={() => setSafePanelOpen(false)} register={register} />
      )}
      <RefundDialog
        open={refundOpen}
        onOpenChange={setRefundOpen}
        balances={ov ? bal : undefined}
      />
      <DepositWithdrawDialog open={depositWdOpen} onOpenChange={setDepositWdOpen} />
    </div>
  );
}

// ============================================================================
// PATIENT PICKER — qidiruv orqali bemor tanlash (refund/deposit/debt uchun)
// ============================================================================
function PatientPicker({
  selectedId,
  onSelect,
}: {
  selectedId: string | null;
  onSelect: (p: { id: string; full_name: string } | null) => void;
}) {
  const [q, setQ] = useState('');
  const { data } = useQuery({
    queryKey: ['cashier-patient-search', q],
    queryFn: () => api.patients.list({ q, pageSize: 10 }),
    enabled: q.length > 1,
  });
  const items =
    (data as { items?: Array<{ id: string; full_name: string }> } | undefined)?.items ?? [];
  return (
    <div className="space-y-1.5">
      <Input
        placeholder="Bemor F.I.O. yoki telefon..."
        value={q}
        onChange={(e) => setQ(e.target.value)}
      />
      {q.length > 1 && items.length > 0 && (
        <div className="max-h-40 overflow-y-auto rounded-md border">
          {items.map((p) => (
            <button
              key={p.id}
              type="button"
              onClick={() => {
                onSelect(p);
                setQ(p.full_name);
              }}
              className={
                'hover:bg-accent block w-full px-3 py-1.5 text-left text-sm ' +
                (selectedId === p.id ? 'bg-primary/10 text-primary' : '')
              }
            >
              {p.full_name}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

// ============================================================================
// VOZVRAT DIALOG
// ============================================================================
export function RefundDialog({
  open,
  onOpenChange,
  balances,
  initialPatient,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  balances?: { cash: number; safe: number; pending: number; bank: number };
  /** Bemor kartasidan ochilganda — bemor oldindan tanlangan. */
  initialPatient?: { id: string; full_name: string } | null;
}) {
  const qc = useQueryClient();
  const [patient, setPatient] = useState<{ id: string; full_name: string } | null>(
    initialPatient ?? null,
  );
  const [amount, setAmount] = useState('');
  const [method, setMethod] = useState<PaymentMethod>('cash');
  const [reason, setReason] = useState('');
  const [source, setSource] = useState<'cash_drawer' | 'safe'>('cash_drawer');
  const [pin, setPin] = useState('');

  const mut = useMutation({
    // Avval navbatchi PIN tasdiqlanadi, keyin vozvrat
    mutationFn: async () => {
      await api.shifts.verifyActivePin(pin);
      return api.cashier.refund({
        patient_id: patient!.id,
        amount_uzs: Number(amount) || 0,
        payment_method: method,
        reason,
        source,
      });
    },
    onSuccess: () => {
      toast.success('Vozvrat amalga oshirildi');
      qc.invalidateQueries({ queryKey: ['cashier'] });
      setPatient(null);
      setAmount('');
      setReason('');
      setPin('');
      setSource('cash_drawer');
      onOpenChange(false);
    },
    onError: (e: Error) => toast.error(e.message || "Noto'g'ri PIN"),
  });

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <ArrowUpRight className="h-5 w-5 rotate-180 text-amber-600" />
            Vozvrat — pul qaytarish
          </DialogTitle>
          <DialogDescription>
            Mijozga pul qaytarish (xizmat berilmaganda yoki sifatsiz bo'lganda). Kassadan chiqim
            sifatida yoziladi.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-3 py-1">
          <div>
            <div className="mb-1 text-xs font-medium">Bemor *</div>
            <PatientPicker selectedId={patient?.id ?? null} onSelect={setPatient} />
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div>
              <div className="mb-1 text-xs font-medium">Summa (so'm) *</div>
              <Input
                type="number"
                min={0}
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                placeholder="100000"
              />
            </div>
            <div>
              <div className="mb-1 text-xs font-medium">To'lov turi *</div>
              <Select value={method} onValueChange={(v) => setMethod(v as PaymentMethod)}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {PAYMENT_METHODS.map((p) => (
                    <SelectItem key={p.v} value={p.v}>
                      {p.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>
          <div>
            <div className="mb-1 text-xs font-medium">Sabab *</div>
            <Input
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="Masalan: xizmat sifatsiz, mijoz noroziligi"
            />
          </div>
          <SourcePicker value={source} onChange={setSource} amount={Number(amount) || undefined} />
          {Number(amount) > 0 && (
            <WhatHappens
              changes={
                balances
                  ? method === 'cash'
                    ? source === 'safe'
                      ? [
                          {
                            label: 'Seyfda',
                            before: balances.safe,
                            after: balances.safe - Number(amount),
                          },
                        ]
                      : [
                          {
                            label: 'Kassada (naqd)',
                            before: balances.cash,
                            after: balances.cash - Number(amount),
                          },
                        ]
                    : [
                        {
                          label: "O'tkazmada (bankka tushmagan)",
                          before: balances.pending,
                          after: balances.pending - Number(amount),
                        },
                      ]
                  : []
              }
              notes={[
                <>
                  Davr tushumi <b>{fmt(Number(amount))}</b> ga kamayadi (vozvrat manfiy tushum).
                </>,
                <>Bemor kartasida va jurnalda «Vozvrat» yozuvi sabab bilan saqlanadi.</>,
              ]}
            />
          )}
          <div>
            <div className="mb-1 text-xs font-medium">Navbatchi PIN *</div>
            <Input
              type="password"
              inputMode="numeric"
              maxLength={8}
              value={pin}
              onChange={(e) => setPin(e.target.value.replace(/\D/g, '').slice(0, 8))}
              placeholder="••••"
              className="text-center font-mono tracking-[0.3em]"
            />
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Bekor
          </Button>
          <Button
            onClick={() => mut.mutate()}
            disabled={!patient || !amount || !reason || pin.length < 4 || mut.isPending}
            className="gap-1"
          >
            <ArrowUpRight className="h-4 w-4 rotate-180" />
            {mut.isPending ? 'Bajarilmoqda...' : 'Qaytarish'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// ============================================================================
// DEPOZIT QAYTARISH DIALOG (statsionar/bemor depozitidan naqd chiqarish)
// ============================================================================
function DepositWithdrawDialog({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
}) {
  const qc = useQueryClient();
  const [patient, setPatient] = useState<{ id: string; full_name: string } | null>(null);
  const [amount, setAmount] = useState('');
  const [method, setMethod] = useState<PaymentMethod>('cash');
  const [reason, setReason] = useState('');
  const [source, setSource] = useState<'cash_drawer' | 'safe'>('cash_drawer');

  // Tanlangan bemorning depozit balansini ko'rsatish
  const { data: balance } = useQuery({
    queryKey: ['cashier-patient-balance', patient?.id],
    queryFn: () => api.cashier.patientBalance(patient!.id),
    enabled: !!patient,
  });
  const balanceNum = Number(balance?.balance_uzs ?? 0);
  const amountNum = Math.max(0, Number(amount) || 0);
  const overBalance = amountNum > balanceNum;

  const mut = useMutation({
    mutationFn: () =>
      api.cashier.depositWithdraw({
        patient_id: patient!.id,
        amount_uzs: amountNum,
        payment_method: method,
        reason: reason || undefined,
        source,
      }),
    onSuccess: (r) => {
      toast.success(`Qaytarildi. Yangi balans: ${fmt(r.new_balance_uzs)} so'm`);
      qc.invalidateQueries({ queryKey: ['cashier'] });
      qc.invalidateQueries({ queryKey: ['cashier-patient-balance', patient?.id] });
      setPatient(null);
      setAmount('');
      setReason('');
      setSource('cash_drawer');
      onOpenChange(false);
    },
    onError: (e: Error) => toast.error(e.message),
  });

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <PiggyBank className="h-5 w-5 text-sky-600" />
            Depozit qaytarish
          </DialogTitle>
          <DialogDescription>
            Bemor depozit hisobidan naqd pul chiqarish. Bemor balansi kamayadi va kassadan chiqim
            qilinadi.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-3 py-1">
          <div>
            <div className="mb-1 text-xs font-medium">Bemor *</div>
            <PatientPicker selectedId={patient?.id ?? null} onSelect={setPatient} />
          </div>
          {patient && (
            <div
              className={
                'rounded-md border p-2 text-sm ' +
                (balanceNum > 0
                  ? 'border-emerald-300 bg-emerald-50 text-emerald-900'
                  : 'border-red-300 bg-red-50 text-red-900')
              }
            >
              Joriy balans: <strong className="font-mono">{fmt(balanceNum)} so'm</strong>
              {balanceNum <= 0 && (
                <div className="mt-1 text-xs">Bemor depozit hisobi bo'sh yoki qarzdor.</div>
              )}
            </div>
          )}
          <div className="grid grid-cols-2 gap-2">
            <div>
              <div className="mb-1 text-xs font-medium">Summa (so'm) *</div>
              <Input
                type="number"
                min={0}
                max={balanceNum}
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                placeholder="50000"
              />
              {overBalance && (
                <div className="mt-1 text-[11px] text-red-600">
                  Balansdan oshib ketdi (maks {fmt(balanceNum)} so'm)
                </div>
              )}
            </div>
            <div>
              <div className="mb-1 text-xs font-medium">To'lov turi *</div>
              <Select value={method} onValueChange={(v) => setMethod(v as PaymentMethod)}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {PAYMENT_METHODS.map((p) => (
                    <SelectItem key={p.v} value={p.v}>
                      {p.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>
          <div>
            <div className="mb-1 text-xs font-medium">Sabab (ixtiyoriy)</div>
            <Input
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="Masalan: bemor chiqib ketdi, qoldiq qaytarildi"
            />
          </div>
          <SourcePicker value={source} onChange={setSource} amount={amountNum} />
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Bekor
          </Button>
          <Button
            onClick={() => mut.mutate()}
            disabled={!patient || !amount || overBalance || balanceNum <= 0 || mut.isPending}
            className="gap-1"
          >
            <PiggyBank className="h-4 w-4" />
            {mut.isPending ? 'Bajarilmoqda...' : 'Qaytarish'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function TabButton({
  active,
  onClick,
  children,
}: {
  active: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      onClick={onClick}
      className={
        'inline-flex items-center gap-1 rounded-md px-3 py-1.5 text-sm font-medium transition ' +
        (active ? 'bg-background shadow-elevation-1' : 'text-muted-foreground')
      }
    >
      {children}
    </button>
  );
}

function TransactionsList({
  from,
  to,
  method,
  register,
}: {
  from: string;
  to: string;
  method?: string;
  register: string;
}) {
  const qc = useQueryClient();
  const { role } = useAuth();
  const isAdmin = role === 'clinic_admin' || role === 'clinic_owner' || role === 'super_admin';
  const [search, setSearch] = useState('');
  const [includeVoid, setIncludeVoid] = useState(false);
  const [voidTarget, setVoidTarget] = useState<{
    id: string;
    amount: number;
    patient?: string;
  } | null>(null);

  // Chek qayta chop etish uchun klinika nomi
  const { data: me } = useQuery({
    queryKey: ['auth', 'me'],
    queryFn: () => api.get<{ clinic?: { name?: string } }>('/api/v1/auth/me'),
    staleTime: 5 * 60_000,
  });
  const clinicName = (me as { clinic?: { name?: string } } | undefined)?.clinic?.name ?? 'Klinika';

  const { data, isLoading } = useQuery({
    queryKey: ['cashier', 'transactions', from, to, method, search, includeVoid, register],
    queryFn: () =>
      api.cashier.transactions({
        from,
        to,
        method,
        search: search || undefined,
        include_void: includeVoid,
        register,
      }),
    refetchInterval: 20_000,
  });
  const rows =
    (data as Array<{
      id: string;
      created_at: string;
      amount_uzs: number;
      kind: string;
      payment_method: string;
      notes?: string | null;
      is_void?: boolean;
      ticket_no?: string | null;
      paid_amount_uzs?: number | null;
      debt_uzs?: number | null;
      patient?: { full_name?: string; phone?: string | null } | null;
      items?: Array<{
        service_name_snapshot: string;
        quantity: number;
        final_amount_uzs?: number | null;
      }>;
    }>) ?? [];

  // Chekni qayta chop etish — reception checkout bilan bir xil chek shabloni
  const reprint = (t: (typeof rows)[number]) => {
    const dateStr = new Date(t.created_at).toLocaleString('uz-UZ');
    const patientName = t.patient?.full_name ?? 'Mijoz';
    const items = (t.items ?? []).map((it) => ({
      name: it.service_name_snapshot,
      qty: it.quantity,
      amount: Number(it.final_amount_uzs ?? 0),
    }));
    const totalUzs = Number(t.amount_uzs ?? 0);
    const paidUzs = Number(t.paid_amount_uzs ?? t.amount_uzs ?? 0);
    const debtUzs = Number(t.debt_uzs ?? 0);
    // Yagona chek modeli (qabulxona checkout bilan bir xil ko'rinish).
    void printPaymentReceipt({
      clinicName,
      ticketNo: t.ticket_no ?? null,
      date: dateStr,
      patientName,
      items,
      totalUzs,
      paidUzs,
      debtUzs,
      paymentMethod: methodLabel(t.payment_method),
      transactionId: t.id,
    });
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3">
      <Card className="shrink-0">
        <CardContent className="p-3">
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative min-w-[200px] flex-1">
              <Search className="text-muted-foreground absolute left-2.5 top-2.5 h-3.5 w-3.5" />
              <Input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Bemor ismi / telefon / ID boshi"
                className="h-9 pl-8 text-sm"
              />
            </div>
            <label className="text-muted-foreground flex items-center gap-1.5 text-xs">
              <input
                type="checkbox"
                checked={includeVoid}
                onChange={(e) => setIncludeVoid(e.target.checked)}
                className="h-3.5 w-3.5"
              />
              Bekor qilinganlarni ko'rsatish
            </label>
            <span className="text-muted-foreground text-xs">
              Topildi: <b>{rows.length}</b>
            </span>
          </div>
        </CardContent>
      </Card>

      <Card className="flex min-h-0 flex-1 flex-col overflow-hidden">
        <CardContent className="min-h-0 flex-1 overflow-auto p-0">
          {isLoading ? (
            <div className="text-muted-foreground p-6 text-sm">Yuklanmoqda…</div>
          ) : rows.length === 0 ? (
            <div className="p-6">
              <EmptyState title="Bo‘lim bo‘sh" description="Ushbu filter uchun to‘lovlar yo‘q" />
            </div>
          ) : (
            <div className="divide-y">
              {rows.map((t) => (
                <div
                  key={t.id}
                  className={`grid grid-cols-[1fr_auto_auto] items-center gap-3 px-4 py-3 ${
                    t.is_void ? 'line-through opacity-50' : ''
                  }`}
                >
                  <div className="min-w-0">
                    <div className="truncate font-medium">
                      {t.patient?.full_name ?? 'Mijoz yoʻq'} · {t.items?.length ?? 0} xizmat
                      {t.is_void && (
                        <span className="ml-2 rounded bg-rose-100 px-1.5 py-0.5 text-[10px] font-medium text-rose-700 no-underline">
                          Bekor qilingan
                        </span>
                      )}
                    </div>
                    <div className="text-muted-foreground text-xs">
                      {new Date(t.created_at).toLocaleString('uz-UZ')} ·{' '}
                      {methodLabel(t.payment_method)} · {t.kind}
                    </div>
                  </div>
                  <div
                    className={
                      'text-right font-semibold ' +
                      // Chiqim = refund YOKI manfiy summa (manfiy 'payment' ham vozvrat).
                      (t.kind === 'refund' || t.amount_uzs < 0
                        ? 'text-destructive'
                        : 'text-foreground')
                    }
                  >
                    {t.kind === 'refund' || t.amount_uzs < 0 ? '−' : '+'}
                    {fmt(Math.abs(t.amount_uzs))} UZS
                  </div>
                  <div className="inline-flex items-center gap-1">
                    {!t.is_void && t.kind !== 'refund' && (
                      <Button
                        size="sm"
                        variant="ghost"
                        className="text-muted-foreground hover:bg-muted h-7 w-7 p-0"
                        title="Chekni qayta chop etish"
                        onClick={() => reprint(t)}
                      >
                        <Printer className="h-3.5 w-3.5" />
                      </Button>
                    )}
                    {isAdmin && !t.is_void && (
                      <Button
                        size="sm"
                        variant="ghost"
                        className="h-7 w-7 p-0 text-rose-600 hover:bg-rose-50"
                        title="Bekor qilish"
                        onClick={() =>
                          setVoidTarget({
                            id: t.id,
                            amount: t.amount_uzs,
                            patient: t.patient?.full_name ?? undefined,
                          })
                        }
                      >
                        <X className="h-3.5 w-3.5" />
                      </Button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      {voidTarget && (
        <VoidTransactionDialog
          target={voidTarget}
          onClose={() => setVoidTarget(null)}
          onSuccess={() => {
            qc.invalidateQueries({ predicate: (q) => q.queryKey[0] === 'cashier' });
            // 'journal', 'journal-feed', 'journal-summary' — barchasini yangilash
            qc.invalidateQueries({
              predicate: (q) => String(q.queryKey[0]).startsWith('journal'),
            });
            setVoidTarget(null);
          }}
        />
      )}
    </div>
  );
}

// Tx void dialog — admin only, sabab majburiy
function VoidTransactionDialog({
  target,
  onClose,
  onSuccess,
}: {
  target: { id: string; amount: number; patient?: string };
  onClose: () => void;
  onSuccess: () => void;
}) {
  const [reason, setReason] = useState('');
  const [pin, setPin] = useState('');
  const mut = useMutation({
    // Avval navbatchi PIN tasdiqlanadi, keyin void bajariladi
    mutationFn: async () => {
      await api.shifts.verifyActivePin(pin);
      return api.transactions.void(target.id, { reason });
    },
    onSuccess: () => {
      toast.success(`Tranzaksiya bekor qilindi (${fmt(target.amount)} UZS)`);
      onSuccess();
    },
    onError: (e: Error) => toast.error(e.message || "Noto'g'ri PIN"),
  });

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>Tranzaksiyani bekor qilish</DialogTitle>
          <DialogDescription>
            Bu amal qaytariladi: doctor_commissions reversed, qarz qaytadi. Audit izi saqlanadi.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <div className="bg-muted/30 rounded-md border p-3 text-sm">
            <div>
              <b>{target.patient ?? "Mijoz yo'q"}</b> — {fmt(target.amount)} UZS
            </div>
            <div className="text-muted-foreground font-mono text-[10px]">
              ID: {target.id.slice(0, 8)}
            </div>
          </div>
          <div className="space-y-1.5">
            <label className="text-muted-foreground text-xs font-medium">
              Sabab (majburiy, kamida 3 belgi)
            </label>
            <Input
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="Masalan: bemor xizmat olmadi"
            />
          </div>
          <div className="space-y-1.5">
            <label className="text-muted-foreground text-xs font-medium">
              Navbatchi PIN (majburiy)
            </label>
            <Input
              type="password"
              inputMode="numeric"
              maxLength={8}
              value={pin}
              onChange={(e) => setPin(e.target.value.replace(/\D/g, '').slice(0, 8))}
              placeholder="••••"
              className="text-center font-mono tracking-[0.3em]"
            />
          </div>
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={onClose}>
            Bekor qilish
          </Button>
          <Button
            variant="destructive"
            disabled={reason.trim().length < 3 || pin.length < 4 || mut.isPending}
            onClick={() => mut.mutate()}
          >
            {mut.isPending ? 'Tekshirilmoqda…' : 'Ha, bekor qilish'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function ExpensesList({ from, to, register }: { from: string; to: string; register: string }) {
  const qc = useQueryClient();
  const { data, isLoading } = useQuery({
    queryKey: ['cashier', 'expenses', from, to, register],
    queryFn: () => api.cashier.expenses({ from, to, register }),
  });
  const rows =
    (data as Array<{
      id: string;
      amount_uzs: number;
      description?: string | null;
      expense_date: string;
      payment_method?: string | null;
      category?: {
        name_i18n: Record<string, string>;
        color?: string | null;
        icon?: string | null;
      } | null;
    }>) ?? [];

  const [confirmVoid, setConfirmVoid] = useState<{ id: string; label: string } | null>(null);
  const voidMut = useMutation({
    mutationFn: (id: string) => api.cashier.voidExpense(id),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['cashier'] });
      setConfirmVoid(null);
    },
  });

  return (
    <Card className="flex min-h-0 flex-1 flex-col overflow-hidden">
      <CardContent className="min-h-0 flex-1 overflow-auto p-0">
        {isLoading ? (
          <div className="text-muted-foreground p-6 text-sm">Yuklanmoqda…</div>
        ) : rows.length === 0 ? (
          <div className="p-6">
            <EmptyState title="Rasxotlar yo‘q" description="Yuqoridagi tugma orqali qo‘shing" />
          </div>
        ) : (
          <div className="divide-y">
            {rows.map((e) => (
              <div key={e.id} className="grid grid-cols-[1fr_auto_auto] gap-3 px-4 py-3">
                <div>
                  <div className="font-medium">
                    {e.category?.name_i18n?.['uz-Latn'] ??
                      e.category?.name_i18n?.['uz'] ??
                      'Umumiy'}
                  </div>
                  <div className="text-muted-foreground text-xs">
                    {e.expense_date} · {methodLabel(e.payment_method ?? 'cash')}
                    {e.description ? ` · ${e.description}` : ''}
                  </div>
                </div>
                <div className="text-destructive text-right font-semibold">
                  -{fmt(e.amount_uzs)} UZS
                </div>
                <Button
                  size="icon"
                  variant="ghost"
                  onClick={() =>
                    setConfirmVoid({
                      id: e.id,
                      label:
                        (e.category?.name_i18n?.['uz-Latn'] ??
                          e.category?.name_i18n?.['uz'] ??
                          'Umumiy') + ` — ${fmt(e.amount_uzs)} UZS`,
                    })
                  }
                >
                  <Trash2 className="h-4 w-4" />
                </Button>
              </div>
            ))}
          </div>
        )}
      </CardContent>

      <Dialog open={!!confirmVoid} onOpenChange={(v) => !v && setConfirmVoid(null)}>
        <DialogContent className="sm:max-w-sm">
          <DialogHeader>
            <DialogTitle>Rasxotni bekor qilish</DialogTitle>
            <DialogDescription>
              {confirmVoid?.label} — rasxotni bekor qilmoqchimisiz? Yozuv audit uchun bazada
              saqlanadi, lekin ro‘yxatdan olib tashlanadi.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setConfirmVoid(null)}>
              Yo‘q
            </Button>
            <Button
              variant="destructive"
              disabled={voidMut.isPending}
              onClick={() => confirmVoid && voidMut.mutate(confirmVoid.id)}
            >
              Ha, bekor qilish
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Card>
  );
}

function ExpenseDialog({
  open,
  onOpenChange,
  register,
  balances,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  register?: 'reception' | 'inpatient';
  balances?: { cash: number; safe: number; pending: number; bank: number };
}) {
  const qc = useQueryClient();
  const [amount, setAmount] = useState<number>(0);
  const [description, setDescription] = useState('');
  const [category, setCategory] = useState<string | undefined>(undefined);
  const [method, setMethod] = useState<string>('cash');
  const [source, setSource] = useState<'cash_drawer' | 'safe'>('cash_drawer');

  const { data: categoriesRes } = useQuery({
    queryKey: ['catalog', 'expense-categories'],
    queryFn: () =>
      api.get<{ items: Array<{ id: string; name_i18n: Record<string, string> }>; total: number }>(
        '/api/v1/catalog/expense-categories',
      ),
    enabled: open,
  });
  const categories = categoriesRes?.items ?? [];

  const mut = useMutation({
    mutationFn: () =>
      api.cashier.createExpense({
        amount_uzs: amount,
        description: description || undefined,
        category_id: category,
        payment_method: method,
        source,
        register,
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['cashier'] });
      setAmount(0);
      setDescription('');
      setCategory(undefined);
      setSource('cash_drawer');
      onOpenChange(false);
    },
  });

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Yangi rasxot</DialogTitle>
          <DialogDescription>Rasxot summasi, turi va izohini kiriting.</DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <div>
            <label className="mb-1 block text-xs font-medium">Summa (UZS)</label>
            <Input
              type="number"
              value={amount || ''}
              onChange={(e) => setAmount(Math.max(0, Number(e.target.value) || 0))}
              placeholder="0"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium">Kategoriya</label>
            <Select value={category} onValueChange={setCategory}>
              <SelectTrigger>
                <SelectValue placeholder="Tanlang" />
              </SelectTrigger>
              <SelectContent>
                {(categories ?? []).map((c) => (
                  <SelectItem key={c.id} value={c.id}>
                    {c.name_i18n['uz-Latn'] ??
                      c.name_i18n['uz'] ??
                      c.name_i18n['en'] ??
                      'Kategoriya'}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium">To‘lov usuli</label>
            <Select value={method} onValueChange={setMethod}>
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="cash">Naqd</SelectItem>
                <SelectItem value="card">Plastik</SelectItem>
                <SelectItem value="transfer">O‘tkazma</SelectItem>
                <SelectItem value="click">Click</SelectItem>
                <SelectItem value="payme">Payme</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium">Izoh</label>
            <Input
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Sabab, kontragent va h.k."
            />
          </div>
          <SourcePicker value={source} onChange={setSource} amount={amount || undefined} />
          {amount > 0 && (
            <WhatHappens
              changes={
                balances
                  ? source === 'safe'
                    ? [{ label: 'Seyfda', before: balances.safe, after: balances.safe - amount }]
                    : method === 'cash'
                      ? [
                          {
                            label: 'Kassada (naqd)',
                            before: balances.cash,
                            after: balances.cash - amount,
                          },
                        ]
                      : [{ label: 'Bankda', before: balances.bank, after: balances.bank - amount }]
                  : []
              }
              notes={[
                <>
                  Kassa foydasi <b>{fmt(amount)}</b> ga kamayadi (tushumga tegmaydi).
                </>,
                <>
                  Rasxotlar ro‘yxati va Analitikadagi «Rasxot kategoriyalar bo‘yicha»da ko‘rinadi.
                </>,
              ]}
            />
          )}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Bekor
          </Button>
          <Button onClick={() => mut.mutate()} disabled={!amount || mut.isPending}>
            {mut.isPending ? 'Saqlanmoqda…' : 'Saqlash'}
          </Button>
        </DialogFooter>
        {mut.isError && <p className="text-destructive text-xs">{(mut.error as Error).message}</p>}
      </DialogContent>
    </Dialog>
  );
}

// Daromad maydonlarini ochish uchun PIN dialogi.
// Smenani kim ochgan bo'lsa o'sha operatorning PIN'i ishlatiladi.
function RevenuePinDialog({
  onClose,
  onVerified,
}: {
  onClose: () => void;
  onVerified: () => void;
}) {
  const [pin, setPin] = useState('');
  const [showPin, setShowPin] = useState(false);

  const verifyMut = useMutation({
    mutationFn: () => api.shifts.verifyActivePin(pin),
    onSuccess: () => onVerified(),
    onError: (e: Error) => toast.error(e.message || "Noto'g'ri PIN"),
  });

  return (
    <Dialog open onOpenChange={(v) => !v && onClose()}>
      <DialogContent className="sm:max-w-xs">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Lock className="h-4 w-4" /> Daromadni ko'rsatish
          </DialogTitle>
          <DialogDescription>
            Smenani ochgan navbatchining PIN kodini kiriting. 5 daqiqa davomida daromad maydonlari
            ochiq bo'ladi.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-2">
          <div className="relative">
            <Input
              type={showPin ? 'text' : 'password'}
              inputMode="numeric"
              placeholder="••••"
              autoFocus
              maxLength={8}
              value={pin}
              onChange={(e) => setPin(e.target.value.replace(/\D/g, '').slice(0, 8))}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && pin.length >= 4 && !verifyMut.isPending) {
                  verifyMut.mutate();
                }
              }}
              className="pr-10 text-center font-mono text-lg tracking-[0.4em]"
            />
            <button
              type="button"
              onClick={() => setShowPin((s) => !s)}
              className="text-muted-foreground hover:text-foreground absolute right-2 top-1/2 -translate-y-1/2"
            >
              {showPin ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
            </button>
          </div>
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={onClose}>
            Bekor
          </Button>
          <Button
            disabled={pin.length < 4 || verifyMut.isPending}
            onClick={() => verifyMut.mutate()}
          >
            {verifyMut.isPending ? 'Tekshirilmoqda...' : 'Ochish'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
