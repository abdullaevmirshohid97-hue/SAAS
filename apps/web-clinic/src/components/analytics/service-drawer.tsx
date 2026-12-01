import { useMemo } from 'react';
import { addDaysIso } from '@clary/utils';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@clary/ui-web';
import type { AnalyticsServicesReport } from '@clary/api-client';

import { pctChange, type Period } from '@/components/period/period-picker';
import { DailyBars, KpiTile, fmtDayShort, fmtNum, weekdayOf } from './bits';

// =============================================================================
// XIZMAT PANELI (UX reja 2-5) — "Eng ko'p bajarilgan xizmatlar" qatori
// bosilganda: kunma-kun soni/summa, kim bajargan, o'tgan davr bilan farq.
// Ma'lumot analytics_services'dan (sahifadagi ro'yxat bilan bir manba).
// =============================================================================

export type ServiceRow = AnalyticsServicesReport['services'][number];

export function ServiceDrawer({
  service,
  prev,
  totalRevenue,
  period,
  onClose,
}: {
  service: ServiceRow | null;
  prev?: ServiceRow;
  totalRevenue: number;
  period: Period;
  onClose: () => void;
}) {
  // Davrdagi har bir kun (bo'sh kunlar 0) — grafik bo'shliqsiz.
  const days = useMemo(() => {
    if (!service) return [];
    const by = new Map(service.daily.map((d) => [d.day.slice(0, 10), d]));
    const out: Array<{ day: string; count: number; revenue: number }> = [];
    for (let d = period.from; d <= period.to && out.length < 400; d = addDaysIso(d, 1)) {
      const r = by.get(d);
      out.push({ day: d, count: r?.count ?? 0, revenue: r?.revenue ?? 0 });
    }
    return out;
  }, [service, period.from, period.to]);

  const s = service;
  const active = days.filter((d) => d.count > 0);
  const doctorsTotal = s ? s.doctors.reduce((a, d) => a + d.times, 0) : 0;

  return (
    <Sheet open={!!s} onOpenChange={(o) => !o && onClose()}>
      <SheetContent className="w-full overflow-y-auto sm:max-w-xl">
        <SheetHeader className="pr-6">
          <div className="text-primary text-xs font-semibold">Xizmat</div>
          <SheetTitle className="text-xl">{s?.service_name ?? ''}</SheetTitle>
          <SheetDescription>
            {period.label} · solishtiruv: {period.cmpLabel}
          </SheetDescription>
        </SheetHeader>
        {s && (
          <div className="mt-4 space-y-5">
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
              <KpiTile
                label="Bajarildi"
                value={`${fmtNum(s.count)} marta`}
                delta={prev ? pctChange(s.count, prev.count) : null}
              />
              <KpiTile
                label="Tushum"
                value={fmtNum(s.revenue_uzs)}
                delta={prev ? pctChange(s.revenue_uzs, prev.revenue_uzs) : null}
              />
              <KpiTile
                label="O‘rtacha narx"
                value={fmtNum(s.count ? s.revenue_uzs / s.count : 0)}
              />
              <KpiTile
                label="Xizmatlar tushumidagi ulushi"
                value={`${totalRevenue ? ((s.revenue_uzs / totalRevenue) * 100).toLocaleString('uz-UZ', { maximumFractionDigits: 1 }) : 0}%`}
              />
              <KpiTile
                label="Kuniga o‘rtacha"
                value={(active.length ? s.count / active.length : 0).toLocaleString('uz-UZ', {
                  maximumFractionDigits: 1,
                })}
                hint={`${active.length} kunda`}
              />
              <KpiTile
                label="O‘tgan davrda"
                value={prev ? `${fmtNum(prev.count)} marta` : '—'}
                hint={prev ? fmtNum(prev.revenue_uzs) : undefined}
              />
            </div>

            <section>
              <h3 className="mb-1 text-sm font-semibold">Kunma-kun</h3>
              <DailyBars
                rows={days}
                value={(r) => (r as (typeof days)[number]).count}
                label={(r) => `${fmtDayShort(r.day)} (${weekdayOf(r.day)})`}
                unit="marta"
              />
            </section>

            <section>
              <h3 className="mb-1 text-sm font-semibold">Qaysi kuni necha marta</h3>
              <div className="max-h-64 overflow-y-auto rounded-lg border">
                <table className="w-full text-sm">
                  <thead className="bg-muted/60 text-muted-foreground sticky top-0 text-xs">
                    <tr>
                      <th className="px-2 py-1.5 text-left font-medium">Kun</th>
                      <th className="px-2 py-1.5 text-right font-medium">Soni</th>
                      <th className="px-2 py-1.5 text-right font-medium">Summa</th>
                    </tr>
                  </thead>
                  <tbody>
                    {[...active].reverse().map((r) => (
                      <tr key={r.day} className="border-t">
                        <td className="px-2 py-1.5">
                          {fmtDayShort(r.day)}{' '}
                          <span className="text-muted-foreground text-xs">{weekdayOf(r.day)}</span>
                        </td>
                        <td className="px-2 py-1.5 text-right tabular-nums">{r.count}</td>
                        <td className="px-2 py-1.5 text-right tabular-nums">{fmtNum(r.revenue)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>

            <section>
              <h3 className="mb-1 text-sm font-semibold">Kim bajargan</h3>
              <div className="divide-y rounded-lg border text-sm">
                {s.doctors.map((d) => (
                  <div key={d.name} className="flex items-center gap-3 px-2.5 py-1.5">
                    <span className="min-w-0 flex-1 truncate">{d.name}</span>
                    <span className="text-muted-foreground tabular-nums">{d.times} marta</span>
                    <span className="w-14 text-right tabular-nums">
                      {doctorsTotal ? Math.round((d.times / doctorsTotal) * 100) : 0}%
                    </span>
                  </div>
                ))}
                {s.doctors.length === 0 && (
                  <div className="text-muted-foreground px-2.5 py-3">Shifokorsiz bajarilgan</div>
                )}
              </div>
            </section>
          </div>
        )}
      </SheetContent>
    </Sheet>
  );
}
