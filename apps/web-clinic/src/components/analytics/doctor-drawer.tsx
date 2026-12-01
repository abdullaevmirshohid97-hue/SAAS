import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { Loader2, Wallet } from 'lucide-react';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@clary/ui-web';

import { api } from '@/lib/api';
import type { ReportFormat } from '@/lib/reports/model';
import { ReportMenu, useReportMeta } from '@/components/reports/report-menu';
import { pctChange, type Period } from '@/components/period/period-picker';
import { DailyBars, KpiTile, fmtDayShort, fmtNum, weekdayOf } from './bits';
import { HeatmapView, heatmapHeadline } from './heatmap';

// =============================================================================
// SHIFOKOR PANELI (UX reja 2-4) — analitikada shifokor qatori bosilganda.
// Davr — sahifaning umumiy davr tanlagichidan (filtr o'zgarsa panel ham).
// =============================================================================

const loadReports = () =>
  Promise.all([import('@/lib/reports/analytics-reports'), import('@/lib/reports')] as const);

export function DoctorDrawer({
  doctorId,
  fallbackName,
  period,
  onClose,
}: {
  doctorId: string | null;
  fallbackName?: string | null;
  period: Period;
  onClose: () => void;
}) {
  const q = useQuery({
    queryKey: ['analytics', 'doctor-detail', doctorId, period.key],
    queryFn: () =>
      api.analytics.doctorDetail({
        doctor_id: doctorId!,
        from: period.from,
        to: period.to,
        cmp_from: period.cmp.from,
        cmp_to: period.cmp.to,
      }),
    enabled: !!doctorId && period.ready,
  });
  const meta = useReportMeta();
  const d = q.data;
  const name = d?.doctor.name ?? fallbackName ?? 'Shifokor';

  const exportOne = async (f: ReportFormat) => {
    const report = await api.analytics.doctorReport({
      from: period.from,
      to: period.to,
      doctor_id: doctorId!,
    });
    const [{ buildDoctorReport }, { downloadReport }] = await loadReports();
    await downloadReport(buildDoctorReport(report, meta), f);
    return `${f === 'xlsx' ? 'Excel' : 'PDF'} tayyor · ${report.visits?.length ?? 0} ta chek`;
  };

  const days = d?.daily ?? [];
  const busyDays = [...days].filter((x) => x.visits > 0).reverse();

  return (
    <Sheet open={!!doctorId} onOpenChange={(o) => !o && onClose()}>
      <SheetContent className="w-full overflow-y-auto sm:max-w-xl">
        <SheetHeader className="pr-6">
          <div className="text-primary text-xs font-semibold">Shifokor</div>
          <SheetTitle className="text-xl">{name}</SheetTitle>
          <SheetDescription>
            {period.label} · solishtiruv: {period.cmpLabel}
          </SheetDescription>
        </SheetHeader>

        {q.isLoading || !d ? (
          <div className="text-muted-foreground flex items-center gap-2 py-10 text-sm">
            <Loader2 className="h-4 w-4 animate-spin" /> Yuklanmoqda…
          </div>
        ) : (
          <div className="mt-4 space-y-5">
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
              <KpiTile
                label="Tushum"
                value={fmtNum(d.totals.revenue_uzs)}
                delta={pctChange(d.totals.revenue_uzs, d.previous.revenue_uzs)}
              />
              <KpiTile
                label="Bemorlar"
                value={fmtNum(d.totals.patients)}
                delta={pctChange(d.totals.patients, d.previous.patients)}
              />
              <KpiTile
                label="Qabullar (cheklar)"
                value={fmtNum(d.totals.visits)}
                delta={pctChange(d.totals.visits, d.previous.visits)}
              />
              <KpiTile label="O‘rtacha chek" value={fmtNum(d.totals.avg_check_uzs)} />
              <KpiTile
                label="Ulushi (hisoblangan)"
                value={fmtNum(d.totals.commission_uzs)}
                hint="davrda"
              />
              <KpiTile label="To‘langan maosh" value={fmtNum(d.totals.paid_uzs)} hint="davrda" />
            </div>
            <p className="text-muted-foreground -mt-2 text-xs">
              {d.totals.active_days} ish kuni · kuniga o‘rtacha{' '}
              {d.totals.active_days
                ? (d.totals.patients / d.totals.active_days).toLocaleString('uz-UZ', {
                    maximumFractionDigits: 1,
                  })
                : 0}{' '}
              bemor
              {d.truncated ? ' · ⚠ davr juda katta, ro‘yxat qisqartirildi' : ''}
            </p>

            <section>
              <h3 className="mb-1 text-sm font-semibold">Kunma-kun bemorlar</h3>
              <DailyBars
                rows={days}
                value={(r) => (r as (typeof days)[number]).patients}
                label={(r) => `${fmtDayShort(r.day)} (${weekdayOf(r.day)})`}
                unit="bemor"
              />
            </section>

            <section>
              <h3 className="mb-1 text-sm font-semibold">Qaysi kuni nechta bemor</h3>
              <div className="max-h-64 overflow-y-auto rounded-lg border">
                <table className="w-full text-sm">
                  <thead className="bg-muted/60 text-muted-foreground sticky top-0 text-xs">
                    <tr>
                      <th className="px-2 py-1.5 text-left font-medium">Kun</th>
                      <th className="px-2 py-1.5 text-right font-medium">Bemor</th>
                      <th className="px-2 py-1.5 text-right font-medium">Chek</th>
                      <th className="px-2 py-1.5 text-right font-medium">Tushum</th>
                    </tr>
                  </thead>
                  <tbody>
                    {busyDays.map((r) => (
                      <tr key={r.day} className="border-t">
                        <td className="px-2 py-1.5">
                          {fmtDayShort(r.day)}{' '}
                          <span className="text-muted-foreground text-xs">{weekdayOf(r.day)}</span>
                        </td>
                        <td className="px-2 py-1.5 text-right tabular-nums">{r.patients}</td>
                        <td className="px-2 py-1.5 text-right tabular-nums">{r.visits}</td>
                        <td className="px-2 py-1.5 text-right tabular-nums">{fmtNum(r.revenue)}</td>
                      </tr>
                    ))}
                    {busyDays.length === 0 && (
                      <tr>
                        <td colSpan={4} className="text-muted-foreground px-2 py-4 text-center">
                          Davrda qabul yo‘q
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </section>

            <section>
              <h3 className="mb-1 text-sm font-semibold">Xizmatlar</h3>
              <div className="divide-y rounded-lg border text-sm">
                {d.services.slice(0, 12).map((s) => (
                  <div key={s.service_name} className="flex items-center gap-3 px-2.5 py-1.5">
                    <span className="min-w-0 flex-1 truncate">{s.service_name}</span>
                    <span className="text-muted-foreground tabular-nums">{s.count}×</span>
                    <span className="w-28 text-right font-medium tabular-nums">
                      {fmtNum(s.revenue_uzs)}
                    </span>
                  </div>
                ))}
                {d.services.length === 0 && (
                  <div className="text-muted-foreground px-2.5 py-3">Xizmat yo‘q</div>
                )}
              </div>
            </section>

            <section>
              <h3 className="mb-1 text-sm font-semibold">{heatmapHeadline(d.heatmap)}</h3>
              <HeatmapView grid={d.heatmap} compact />
            </section>

            <section>
              <h3 className="mb-1 text-sm font-semibold">Oxirgi cheklar</h3>
              <div className="divide-y rounded-lg border text-sm">
                {d.recent.map((r, i) => (
                  <div key={`${r.at}-${i}`} className="flex items-start gap-3 px-2.5 py-1.5">
                    <span className="text-muted-foreground w-24 shrink-0 text-xs tabular-nums">
                      {new Date(r.at).toLocaleString('uz-UZ', {
                        day: '2-digit',
                        month: '2-digit',
                        hour: '2-digit',
                        minute: '2-digit',
                      })}
                    </span>
                    <span className="min-w-0 flex-1">
                      {r.patient_id ? (
                        <Link
                          to={`/patient/${r.patient_id}`}
                          className="font-medium hover:underline"
                        >
                          {r.patient_name ?? '—'}
                        </Link>
                      ) : (
                        <span className="font-medium">{r.patient_name ?? '—'}</span>
                      )}
                      <span className="text-muted-foreground block truncate text-xs">
                        {r.services.join(', ')}
                      </span>
                    </span>
                    <span className="shrink-0 tabular-nums">{fmtNum(r.amount_uzs)}</span>
                  </div>
                ))}
                {d.recent.length === 0 && (
                  <div className="text-muted-foreground px-2.5 py-3">Chek yo‘q</div>
                )}
              </div>
            </section>

            <div className="flex flex-wrap items-center gap-2 border-t pt-3">
              <ReportMenu
                label="Excel / PDF"
                actions={[
                  {
                    label: 'Shifokor hisoboti',
                    hint: 'Xizmatlar + cheklar: kim, qachon, nima, qancha',
                    run: exportOne,
                  },
                ]}
              />
              <Link
                to={`/payroll/employee/${doctorId}`}
                className="text-primary inline-flex items-center gap-1 text-sm hover:underline"
              >
                <Wallet className="h-4 w-4" /> Maosh sahifasi
              </Link>
            </div>
          </div>
        )}
      </SheetContent>
    </Sheet>
  );
}
