import { useQuery } from '@tanstack/react-query';
import { ArrowRight, BedDouble, PieChart as PieIcon, Stethoscope } from 'lucide-react';
import {
  AreaChartView,
  Badge,
  Button,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from '@clary/ui-web';

import { api } from '@/lib/api';
import { pctChange, type Period } from '@/components/period/period-picker';
import { KpiTile, fmtNum } from '../bits';
import { HeatmapView, heatmapHeadline } from '../heatmap';
import type { ServiceRow } from '../service-drawer';

// =============================================================================
// ANALITIKA → UMUMIY. Har ko'rsatkich o'tgan davrning xuddi shu kunlari
// bilan solishtiriladi (davr tanlagichda yozilgan). Shifokor/xizmat qatori
// bosilsa — o'ng panel (sahifa almashmaydi).
// =============================================================================

export function OverviewTab({
  period,
  onDoctor,
  onService,
  onTab,
  services,
}: {
  period: Period;
  onDoctor: (id: string, name: string) => void;
  onService: (row: ServiceRow) => void;
  onTab: (tab: string) => void;
  services: ServiceRow[] | undefined;
}) {
  const range = { from: period.from, to: period.to };
  const cmp = { from: period.cmp.from, to: period.cmp.to };
  const on = period.ready;

  const cur = useQuery({
    queryKey: ['analytics', 'overview', period.key],
    queryFn: () => api.analytics.overview(range),
    enabled: on,
    refetchInterval: 60_000,
  });
  const prev = useQuery({
    queryKey: ['analytics', 'overview', 'cmp', cmp.from, cmp.to],
    queryFn: () => api.analytics.overview(cmp),
    enabled: on,
    staleTime: 5 * 60_000,
  });
  const doctors = useQuery({
    queryKey: ['analytics', 'all-doctors', period.key],
    queryFn: () => api.analytics.allDoctors(range),
    enabled: on,
  });
  const heat = useQuery({
    queryKey: ['analytics', 'heatmap', period.key],
    queryFn: () => api.analytics.heatmap(range),
    enabled: on,
  });
  const inpatient = useQuery({
    queryKey: ['analytics', 'inpatient-share', period.key],
    queryFn: () => api.analytics.inpatientShare(range),
    enabled: on,
  });

  const t = cur.data?.totals;
  const p = prev.data?.totals;
  const d = (a?: number, b?: number) => (a == null || b == null ? null : pctChange(a, b));
  const cashProfit = t?.cash_profit_uzs ?? t?.profit_uzs ?? 0;
  const accrued = (t?.revenue_uzs ?? 0) - (t?.expenses_uzs ?? 0) - (t?.commission_accrued_uzs ?? 0);

  const docRows = (doctors.data ?? []).filter((r) => r.visits > 0 || r.revenue_uzs > 0);
  const maxRev = Math.max(1, ...docRows.map((r) => r.revenue_uzs));
  const totalDocRev = docRows.reduce((s, r) => s + r.revenue_uzs, 0) || 1;
  const svc = [...(services ?? [])].sort((a, b) => b.count - a.count).slice(0, 8);
  const maxCnt = Math.max(1, ...svc.map((s) => s.count));

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-4 2xl:grid-cols-8">
        <KpiTile
          label="Tushum"
          value={fmtNum(t?.revenue_uzs)}
          delta={d(t?.revenue_uzs, p?.revenue_uzs)}
          hint={(t?.refunds_uzs ?? 0) > 0 ? `vozvrat −${fmtNum(t?.refunds_uzs)}` : undefined}
        />
        <KpiTile
          label="Rasxot"
          value={fmtNum(t?.expenses_uzs)}
          delta={d(t?.expenses_uzs, p?.expenses_uzs)}
          invert
        />
        <KpiTile
          label="Maosh to‘landi"
          value={fmtNum(t?.payroll_uzs)}
          delta={d(t?.payroll_uzs, p?.payroll_uzs)}
          invert
        />
        <KpiTile
          label="Kassa foydasi"
          value={fmtNum(cashProfit)}
          delta={d(cashProfit, p?.cash_profit_uzs ?? p?.profit_uzs)}
          tone={cashProfit >= 0 ? 'good' : 'bad'}
          hint={`hisoblangan: ${fmtNum(accrued)}`}
        />
        <KpiTile
          label="Qabullar"
          value={fmtNum(t?.appointments)}
          delta={d(t?.appointments, p?.appointments)}
        />
        <KpiTile
          label="Yangi bemorlar"
          value={fmtNum(t?.new_patients)}
          delta={d(t?.new_patients, p?.new_patients)}
        />
        <KpiTile
          label="O‘rtacha chek"
          value={fmtNum(t?.avg_check_uzs)}
          delta={d(t?.avg_check_uzs, p?.avg_check_uzs)}
        />
        <KpiTile
          label="Bemorlar qarzi"
          value={fmtNum(t?.debt_outstanding_uzs)}
          tone={(t?.debt_outstanding_uzs ?? 0) > 0 ? 'warn' : undefined}
          hint={
            cur.data?.debt_source === 'ledger'
              ? `${t?.debtors ?? 0} bemor · +${fmtNum(t?.debt_given_uzs)} / −${fmtNum(t?.debt_collected_uzs)}`
              : undefined
          }
        />
      </div>
      <p className="text-muted-foreground -mt-1 text-xs">
        Kassa foydasi = tushum − rasxot − <b>to‘langan</b> maosh. Hisoblangan foyda = tushum −
        rasxot − davrda <b>hisoblangan</b> shifokor ulushi. Tushum — kassaga tushgan pul (qarz
        to‘langanda tushumga kiradi).
        {(t?.pharmacy_revenue_uzs ?? 0) > 0 &&
          ` Dorixona: savdo ${fmtNum(t?.pharmacy_revenue_uzs)}, foyda ${fmtNum(t?.pharmacy_profit_uzs)}.`}
      </p>

      <Card>
        <CardHeader className="pb-1">
          <CardTitle className="text-base">Tushum, rasxot va dorixona — kunma-kun</CardTitle>
        </CardHeader>
        <CardContent>
          {(cur.data?.daily ?? []).length === 0 ? (
            <div className="text-muted-foreground py-6 text-sm">Ma’lumot yo‘q</div>
          ) : (
            <AreaChartView
              data={cur.data?.daily ?? []}
              xKey="day"
              height={220}
              valueFormat={(v) => Number(v).toLocaleString('uz-UZ')}
              series={[
                { key: 'revenue', label: 'Tushum', tone: 'success' },
                { key: 'expenses', label: 'Rasxot', tone: 'danger' },
                { key: 'pharmacy', label: 'Dorixona', tone: 'info' },
              ]}
            />
          )}
        </CardContent>
      </Card>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card className="overflow-hidden">
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <CardTitle className="flex items-center gap-2 text-base">
              <Stethoscope className="h-4 w-4" /> Shifokorlar — tushum bo‘yicha
            </CardTitle>
            <Button
              variant="ghost"
              size="sm"
              className="text-primary gap-1"
              onClick={() => onTab('shifokorlar')}
            >
              Hammasi <ArrowRight className="h-3.5 w-3.5" />
            </Button>
          </CardHeader>
          <CardContent className="p-0">
            {docRows.length === 0 ? (
              <div className="text-muted-foreground p-6 text-sm">Ma’lumot yo‘q</div>
            ) : (
              <div className="divide-y">
                {docRows.slice(0, 8).map((r) => (
                  <button
                    key={r.doctor_id}
                    type="button"
                    onClick={() => onDoctor(r.doctor_id, r.doctor_name)}
                    className="hover:bg-primary/5 grid w-full grid-cols-[1fr_auto] gap-3 px-4 py-2.5 text-left transition"
                  >
                    <span className="min-w-0">
                      <span className="block truncate text-sm font-medium">{r.doctor_name}</span>
                      <span className="bg-muted mt-1 block h-1.5 rounded-full">
                        <span
                          className="bg-primary block h-1.5 rounded-full"
                          style={{ width: `${(r.revenue_uzs / maxRev) * 100}%` }}
                        />
                      </span>
                      <span className="text-muted-foreground mt-0.5 block text-xs">
                        {r.visits} qabul · {r.patients} bemor
                      </span>
                    </span>
                    <span className="text-right">
                      <span className="block text-sm font-semibold tabular-nums">
                        {fmtNum(r.revenue_uzs)}
                      </span>
                      <span className="text-muted-foreground block text-xs">
                        {((r.revenue_uzs / totalDocRev) * 100).toFixed(1)}%
                      </span>
                    </span>
                  </button>
                ))}
              </div>
            )}
          </CardContent>
        </Card>

        <Card className="overflow-hidden">
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <CardTitle className="flex items-center gap-2 text-base">
              <PieIcon className="h-4 w-4" /> Eng ko‘p bajarilgan xizmatlar
            </CardTitle>
            <Button
              variant="ghost"
              size="sm"
              className="text-primary gap-1"
              onClick={() => onTab('xizmatlar')}
            >
              Hammasi <ArrowRight className="h-3.5 w-3.5" />
            </Button>
          </CardHeader>
          <CardContent className="p-0">
            {svc.length === 0 ? (
              <div className="text-muted-foreground p-6 text-sm">Ma’lumot yo‘q</div>
            ) : (
              <div className="divide-y">
                {svc.map((s) => (
                  <button
                    key={s.service_id}
                    type="button"
                    onClick={() => onService(s)}
                    className="hover:bg-primary/5 grid w-full grid-cols-[1fr_auto] gap-3 px-4 py-2.5 text-left transition"
                  >
                    <span className="min-w-0">
                      <span className="block truncate text-sm font-medium">{s.service_name}</span>
                      <span className="bg-muted mt-1 block h-1.5 rounded-full">
                        <span
                          className="block h-1.5 rounded-full bg-teal-600"
                          style={{ width: `${(s.count / maxCnt) * 100}%` }}
                        />
                      </span>
                    </span>
                    <span className="text-right">
                      <span className="block text-sm font-semibold tabular-nums">
                        {s.count} marta
                      </span>
                      <span className="text-muted-foreground block text-xs tabular-nums">
                        {fmtNum(s.revenue_uzs)}
                      </span>
                    </span>
                  </button>
                ))}
              </div>
            )}
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="text-base">{heatmapHeadline(heat.data?.grid ?? [])}</CardTitle>
          <p className="text-muted-foreground text-xs">Hafta kuni × soat · {period.label}</p>
        </CardHeader>
        <CardContent>
          <HeatmapView grid={heat.data?.grid ?? []} />
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="flex items-center gap-2 text-base">
            <BedDouble className="h-4 w-4" /> Statsionar
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          <div className="flex flex-wrap items-baseline gap-x-3">
            <span className="text-muted-foreground text-xs">Davr tushumi</span>
            <span className="text-lg font-semibold tabular-nums">
              {fmtNum(inpatient.data?.period.total_uzs)}
            </span>
            <span className="text-muted-foreground text-xs">
              ({inpatient.data?.period.count ?? 0} amal)
            </span>
          </div>
          <div className="text-muted-foreground text-xs font-medium">
            Hozirgi joylashuv (davrga bog‘liq emas)
          </div>
          {(inpatient.data?.rooms ?? []).length === 0 ? (
            <div className="text-muted-foreground text-sm">Joylashgan bemor yo‘q</div>
          ) : (
            <div className="flex flex-wrap gap-2">
              {(inpatient.data?.rooms ?? []).map((r) => (
                <Badge key={r.room_id} variant="secondary" className="gap-1.5 py-1 text-xs">
                  № {r.room_number} · {r.current_stays} bemor · {fmtNum(r.revenue_uzs)}
                </Badge>
              ))}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
