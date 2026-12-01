import { useState, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowRightLeft,
  Banknote,
  CheckCircle2,
  HandCoins,
  Landmark,
  Lock,
  PiggyBank,
  Users,
  Vault,
  Wallet,
} from 'lucide-react';
import { Button, Card, CardContent, CardHeader, CardTitle, cn } from '@clary/ui-web';

import { api } from '@/lib/api';
import { ControlSettingsCard } from '@/components/money/control-settings';
import { EncashDialog } from '@/components/cashier/encash-dialog';
import { SettleBankDialog } from '@/components/cashier/settle-bank-dialog';
import { tashkentToday, type Period } from '@/components/period/period-picker';
import { KpiTile, fmtNum } from '../bits';

// =============================================================================
// ANALITIKA → PUL (sobiq "Pul markazi", UX reja 2-2)
// =============================================================================
// Pul hozir qayerda (bugungi holat), kim kimga qarzdor, tanlangan davrda nima
// bo'ldi — o'tgan davrning xuddi shu kunlari bilan. Amallar shu yerning
// o'zida (inkasatsiya, bankka tushdi); oy yopish — "Quruvchi" tabida.
// Sverka: Pul markazi qoldig'i Kassa ekrani (finance_place_movements) bilan
// solishtiriladi — farq bo'lsa ochiq ko'rsatiladi.
// =============================================================================

const METHOD_LABEL: Record<string, string> = {
  card: 'Plastik',
  humo: 'Humo',
  uzcard: 'Uzcard',
  transfer: 'O‘tkazma',
  click: 'Click',
  payme: 'Payme',
  uzum: 'Uzum',
};

function Place({
  icon,
  label,
  value,
  hint,
  tone,
  to,
}: {
  icon: ReactNode;
  label: string;
  value: number;
  hint?: ReactNode;
  tone?: 'good' | 'warn';
  to?: string;
}) {
  const body = (
    <div
      className={cn(
        'bg-card h-full rounded-xl border px-3 py-2.5',
        to && 'hover:border-primary/50 transition',
      )}
    >
      <div className="text-muted-foreground flex items-center gap-1.5 text-xs">
        {icon}
        {label}
      </div>
      <div
        className={cn(
          'mt-0.5 text-lg font-bold tabular-nums',
          tone === 'good' && 'text-emerald-700 dark:text-emerald-400',
          tone === 'warn' && 'text-amber-700 dark:text-amber-400',
        )}
      >
        {fmtNum(value)}
      </div>
      {hint && <div className="text-muted-foreground mt-0.5 text-xs">{hint}</div>}
    </div>
  );
  return to ? <Link to={to}>{body}</Link> : body;
}

export function MoneyTab({ period, onTab }: { period: Period; onTab: (t: string) => void }) {
  const [register, setRegister] = useState<'reception' | 'inpatient'>('reception');
  const [encash, setEncash] = useState(false);
  const [settle, setSettle] = useState(false);
  const today = tashkentToday();

  const {
    data: mc,
    isLoading,
    error,
  } = useQuery({
    queryKey: ['money-center', period.key],
    queryFn: () => api.financeReport.moneyCenter(period.params),
    enabled: period.ready,
    refetchInterval: 60_000,
  });
  // Sverka uchun: Kassa ekranidagi qoldiqlar (bugungi holat, ikkala registr).
  const kassa = useQuery({
    queryKey: ['money-center', 'sverka', today],
    queryFn: async () => {
      const [r, i] = await Promise.all(
        (['reception', 'inpatient'] as const).map((reg) =>
          api.cashier.overview({ register: reg, from: today, to: today }),
        ),
      );
      return { reception: r!, inpatient: i! };
    },
    staleTime: 60_000,
  });

  if (error) return <p className="text-destructive text-sm">{(error as Error).message}</p>;
  if (isLoading || !mc) return <p className="text-muted-foreground text-sm">Yuklanmoqda…</p>;

  const cur = mc.current;
  const sverka = (() => {
    if (!kassa.data) return null;
    const diffs: string[] = [];
    for (const reg of ['reception', 'inpatient'] as const) {
      const a = mc.now.by_register[reg];
      const places = kassa.data[reg].places;
      const get = (k: string) => places.find((p) => p.place === k)?.closing ?? 0;
      for (const [k, label] of [
        ['cash', 'kassa'],
        ['safe', 'seyf'],
        ['pending', 'yo‘ldagi'],
        ['bank', 'bank'],
      ] as const) {
        const x = (a as Record<string, number>)[k] ?? 0;
        if (Math.round(x) !== Math.round(get(k))) {
          diffs.push(
            `${reg === 'reception' ? 'Qabulxona' : 'Statsionar'} ${label}: ${fmtNum(x - get(k))}`,
          );
        }
      }
    }
    return diffs;
  })();

  const pendingCur =
    register === 'reception' ? mc.now.by_register.reception : mc.now.by_register.inpatient;

  return (
    <div className="space-y-4">
      <section className="space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-sm font-semibold">
            Pul hozir qayerda{' '}
            <span className="text-muted-foreground font-normal">· bugungi holat, ikkala kassa</span>
          </h2>
          {sverka &&
            (sverka.length === 0 ? (
              <span className="inline-flex items-center gap-1 text-xs text-emerald-700 dark:text-emerald-400">
                <CheckCircle2 className="h-3.5 w-3.5" /> Sverka: Kassa ekrani bilan bir xil
              </span>
            ) : (
              <span
                className="inline-flex items-center gap-1 text-xs text-rose-700 dark:text-rose-400"
                title={sverka.join('\n')}
              >
                <AlertTriangle className="h-3.5 w-3.5" /> Sverka farqi: {sverka.join(' · ')}
              </span>
            ))}
        </div>
        <div className="grid grid-cols-2 gap-2.5 md:grid-cols-5">
          <Place
            icon={<Wallet className="h-3.5 w-3.5" />}
            label="Kassada (naqd)"
            value={mc.now.cash}
            to="/cashier"
          />
          <Place
            icon={<Vault className="h-3.5 w-3.5" />}
            label="Seyfda"
            value={mc.now.safe}
            to="/cashier"
          />
          <Place
            icon={<ArrowRightLeft className="h-3.5 w-3.5" />}
            label="O‘tkazmada (bankka tushmagan)"
            value={mc.now.pending}
            tone={mc.now.pending > 0 ? 'warn' : undefined}
            hint={
              mc.now.pending_by_method.length
                ? mc.now.pending_by_method
                    .slice(0, 3)
                    .map((p) => `${METHOD_LABEL[p.method] ?? p.method} ${fmtNum(p.pending_uzs)}`)
                    .join(' · ')
                : undefined
            }
          />
          <Place
            icon={<Landmark className="h-3.5 w-3.5" />}
            label="Bankda"
            value={mc.now.bank}
            to="/bank"
          />
          <Place
            icon={<Banknote className="h-3.5 w-3.5" />}
            label="Jami pul"
            value={mc.now.total}
            tone="good"
          />
        </div>
      </section>

      <section className="space-y-2">
        <h2 className="text-sm font-semibold">Kimdan olinadi / kimga beriladi</h2>
        <div className="grid grid-cols-2 gap-2.5 md:grid-cols-4">
          <Place
            icon={<HandCoins className="h-3.5 w-3.5" />}
            label="Bemorlar qarzi"
            value={mc.obligations.patients_owe}
            tone={mc.obligations.patients_owe > 0 ? 'warn' : undefined}
            hint={`${mc.obligations.debtors} bemor${mc.debt ? ` · davrda +${fmtNum(mc.debt.given_uzs)} / −${fmtNum(mc.debt.collected_uzs)}` : ''}`}
            to="/cashier/debtors"
          />
          <Place
            icon={<Users className="h-3.5 w-3.5" />}
            label="Xodimlarga to‘lanmagan ulush"
            value={mc.obligations.staff_unpaid_commission}
            to="/payroll"
          />
          <Place
            icon={<Users className="h-3.5 w-3.5" />}
            label="Agentlarga to‘lanmagan"
            value={mc.obligations.agents_unpaid}
            to="/inpatient"
          />
          <Place
            icon={<PiggyBank className="h-3.5 w-3.5" />}
            label="Sof holat"
            value={mc.obligations.net_position}
            tone={mc.obligations.net_position >= 0 ? 'good' : undefined}
            hint="pul + bemorlardan − xodim/agentlarga"
          />
        </div>
      </section>

      <section className="space-y-2">
        <h2 className="text-sm font-semibold">
          Davrda{' '}
          <span className="text-muted-foreground font-normal">
            · {period.label} · solishtiruv {period.cmpLabel}
          </span>
        </h2>
        <div className="grid grid-cols-2 gap-2.5 md:grid-cols-5">
          <KpiTile
            label="Tushum"
            value={fmtNum(cur.revenue)}
            delta={mc.delta_pct.revenue}
            hint={`o‘tgan ${fmtNum(mc.previous.revenue)}`}
          />
          <KpiTile
            label="Rasxot"
            value={fmtNum(cur.expenses)}
            delta={mc.delta_pct.expenses}
            invert
            hint={`o‘tgan ${fmtNum(mc.previous.expenses)}`}
          />
          <KpiTile
            label="Maosh to‘landi"
            value={fmtNum(cur.payroll)}
            delta={mc.delta_pct.payroll}
            invert
            hint={`hisoblangan ulush ${fmtNum(cur.commission_accrued)}`}
          />
          <KpiTile
            label="Kassa foydasi"
            value={fmtNum(cur.cash_profit)}
            delta={mc.delta_pct.cash_profit}
            tone={cur.cash_profit >= 0 ? 'good' : 'bad'}
            hint="tushum − rasxot − to‘langan maosh"
          />
          <KpiTile
            label="Hisoblangan foyda"
            value={fmtNum(
              cur.accrued_profit ?? cur.revenue - cur.expenses - cur.commission_accrued,
            )}
            delta={mc.delta_pct.accrued_profit ?? null}
            hint="tushum − rasxot − hisoblangan ulush"
          />
        </div>
        <div className="grid gap-4 lg:grid-cols-2">
          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-sm">Tushum qayerdan</CardTitle>
            </CardHeader>
            <CardContent className="space-y-2 text-sm">
              {[
                { k: 'Naqd', v: cur.by_method.cash },
                { k: 'Plastik', v: cur.by_method.card },
                { k: 'O‘tkazma', v: cur.by_method.transfer },
                { k: 'Click / Payme va b.', v: cur.by_method.other },
              ]
                .filter((m) => m.v !== 0)
                .map((m, _i, arr) => {
                  const tot = Math.max(
                    1,
                    arr.reduce((s, x) => s + x.v, 0),
                  );
                  return (
                    <div key={m.k}>
                      <div className="flex justify-between">
                        <span>{m.k}</span>
                        <span className="tabular-nums">
                          {fmtNum(m.v)}{' '}
                          <span className="text-muted-foreground text-xs">
                            {Math.round((m.v / tot) * 100)}%
                          </span>
                        </span>
                      </div>
                      <div className="bg-muted mt-1 h-1.5 rounded-full">
                        <div
                          className="bg-primary h-1.5 rounded-full"
                          style={{ width: `${(m.v / tot) * 100}%` }}
                        />
                      </div>
                    </div>
                  );
                })}
              <div className="text-muted-foreground border-t pt-2 text-xs">
                Qabulxona {fmtNum(cur.revenue_reception)} · Statsionar{' '}
                {fmtNum(cur.revenue_inpatient)}
                {cur.pharmacy_revenue
                  ? ` · Dorixona savdosi ${fmtNum(cur.pharmacy_revenue)} (foyda ${fmtNum(cur.pharmacy_profit)})`
                  : ''}
                {cur.refunds ? ` · Vozvrat −${fmtNum(cur.refunds)}` : ''}
              </div>
            </CardContent>
          </Card>
          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-sm">Rasxot kategoriyalar bo‘yicha</CardTitle>
            </CardHeader>
            <CardContent className="space-y-1.5 text-sm">
              {mc.expenses_by_category.length === 0 ? (
                <p className="text-muted-foreground">Davrda rasxot yo‘q</p>
              ) : (
                mc.expenses_by_category.slice(0, 8).map((e) => (
                  <div key={e.category} className="flex justify-between">
                    <span className="truncate pr-2">{e.category}</span>
                    <span className="tabular-nums">{fmtNum(e.amount_uzs)}</span>
                  </div>
                ))
              )}
            </CardContent>
          </Card>
        </div>
      </section>

      <section className="bg-card space-y-2 rounded-xl border p-3">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="mr-2 text-sm font-semibold">Amallar</h2>
          <div className="bg-muted/40 inline-flex rounded-lg border p-0.5 text-xs">
            {(['reception', 'inpatient'] as const).map((r) => (
              <button
                key={r}
                type="button"
                onClick={() => setRegister(r)}
                className={cn(
                  'h-7 rounded-md px-2.5 font-medium',
                  register === r ? 'bg-background shadow-sm' : 'text-muted-foreground',
                )}
              >
                {r === 'reception' ? 'Qabulxona kassasi' : 'Statsionar kassasi'}
              </button>
            ))}
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button size="sm" variant="outline" onClick={() => setEncash(true)}>
            <Vault className="mr-1.5 h-4 w-4" /> Naqdni seyfga o‘tkazish ({fmtNum(pendingCur.cash)})
          </Button>
          <Button size="sm" variant="outline" onClick={() => setSettle(true)}>
            <Landmark className="mr-1.5 h-4 w-4" /> Naqdsiz pul bankka tushdi (
            {fmtNum(pendingCur.pending)})
          </Button>
          <Button asChild size="sm" variant="outline">
            <Link to="/cashier/debtors">
              <HandCoins className="mr-1.5 h-4 w-4" /> Qarzdorlar
            </Link>
          </Button>
          <Button asChild size="sm" variant="outline">
            <Link to="/payroll">
              <Users className="mr-1.5 h-4 w-4" /> Maosh to‘lash
            </Link>
          </Button>
          <Button size="sm" variant="outline" onClick={() => onTab('quruvchi')}>
            <Lock className="mr-1.5 h-4 w-4" /> Oyni yopish
          </Button>
        </div>
      </section>

      <ControlSettingsCard />

      {encash && (
        <EncashDialog
          onClose={() => setEncash(false)}
          register={register}
          availableCash={pendingCur.cash}
          defaultAmount={pendingCur.cash}
        />
      )}
      {settle && (
        <SettleBankDialog
          onClose={() => setSettle(false)}
          pendingUzs={pendingCur.pending}
          register={register}
        />
      )}
    </div>
  );
}
