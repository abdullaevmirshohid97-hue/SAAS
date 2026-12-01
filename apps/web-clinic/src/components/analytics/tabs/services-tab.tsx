import { useState } from 'react';
import { Search } from 'lucide-react';
import { Card, CardContent, Input } from '@clary/ui-web';
import type { AnalyticsServicesReport } from '@clary/api-client';

import { api } from '@/lib/api';
import type { ReportFormat } from '@/lib/reports/model';
import { ReportMenu, useReportMeta } from '@/components/reports/report-menu';
import type { Period } from '@/components/period/period-picker';
import { fmtNum } from '../bits';
import type { ServiceRow } from '../service-drawer';

const loadReports = () =>
  Promise.all([import('@/lib/reports/analytics-reports'), import('@/lib/reports')] as const);

// =============================================================================
// ANALITIKA → XIZMATLAR: davrdagi barcha xizmatlar (top-10 emas). Qator
// bosilsa — xizmat paneli (kunma-kun, kim bajargan, o'tgan davr bilan farq).
// =============================================================================

export function ServicesTab({
  period,
  report,
  loading,
  onService,
}: {
  period: Period;
  report: AnalyticsServicesReport | undefined;
  loading: boolean;
  onService: (row: ServiceRow) => void;
}) {
  const [q, setQ] = useState('');
  const [sort, setSort] = useState<'count' | 'revenue'>('count');
  const meta = useReportMeta();
  const exportAll = async (f: ReportFormat) => {
    const data =
      report ?? (await api.analytics.servicesReport({ from: period.from, to: period.to }));
    const [{ buildServicesReport }, { downloadReport }] = await loadReports();
    await downloadReport(buildServicesReport(data, meta), f);
    return `${f === 'xlsx' ? 'Excel' : 'PDF'} tayyor · ${data.services.length} ta xizmat`;
  };

  const all = report?.services ?? [];
  const total = all.reduce((s, r) => s + r.revenue_uzs, 0) || 1;
  const rows = all
    .filter((r) => !q || r.service_name.toLowerCase().includes(q.toLowerCase()))
    .sort((a, b) => (sort === 'count' ? b.count - a.count : b.revenue_uzs - a.revenue_uzs));

  return (
    <Card className="overflow-hidden">
      <CardContent className="p-0">
        <div className="flex flex-wrap items-center gap-2 border-b p-3">
          <div className="relative min-w-[220px] flex-1">
            <Search className="text-muted-foreground absolute left-2.5 top-2.5 h-4 w-4" />
            <Input
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Xizmat nomi…"
              className="h-9 pl-8"
            />
          </div>
          <div className="bg-muted/40 inline-flex rounded-lg border p-0.5 text-xs">
            {(
              [
                ['count', 'Soni bo‘yicha'],
                ['revenue', 'Summa bo‘yicha'],
              ] as const
            ).map(([k, l]) => (
              <button
                key={k}
                type="button"
                onClick={() => setSort(k)}
                className={
                  'h-7 rounded-md px-2.5 font-medium ' +
                  (sort === k ? 'bg-background shadow-sm' : 'text-muted-foreground')
                }
              >
                {l}
              </button>
            ))}
          </div>
          <ReportMenu
            label="Excel / PDF"
            actions={[
              { label: 'Xizmatlar hisoboti', hint: 'Soni, summa, shifokorlar', run: exportAll },
            ]}
          />
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-muted/40 text-muted-foreground text-xs">
              <tr>
                <th className="px-3 py-2 text-left font-medium">Xizmat</th>
                <th className="px-3 py-2 text-right font-medium">Soni</th>
                <th className="px-3 py-2 text-right font-medium">Tushum</th>
                <th className="px-3 py-2 text-right font-medium">O‘rtacha</th>
                <th className="px-3 py-2 text-right font-medium">Ulush</th>
                <th className="px-3 py-2 text-left font-medium">Kim ko‘proq</th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {loading ? (
                <tr>
                  <td colSpan={6} className="text-muted-foreground px-3 py-6">
                    Yuklanmoqda…
                  </td>
                </tr>
              ) : rows.length === 0 ? (
                <tr>
                  <td colSpan={6} className="text-muted-foreground px-3 py-6">
                    Xizmat topilmadi
                  </td>
                </tr>
              ) : (
                rows.map((r) => (
                  <tr
                    key={r.service_id}
                    tabIndex={0}
                    onClick={() => onService(r)}
                    onKeyDown={(e) => e.key === 'Enter' && onService(r)}
                    className="hover:bg-primary/5 cursor-pointer"
                  >
                    <td className="px-3 py-2 font-medium">{r.service_name}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{r.count}</td>
                    <td className="px-3 py-2 text-right font-semibold tabular-nums">
                      {fmtNum(r.revenue_uzs)}
                    </td>
                    <td className="px-3 py-2 text-right tabular-nums">
                      {fmtNum(r.count ? r.revenue_uzs / r.count : 0)}
                    </td>
                    <td className="text-muted-foreground px-3 py-2 text-right tabular-nums">
                      {((r.revenue_uzs / total) * 100).toFixed(1)}%
                    </td>
                    <td className="text-muted-foreground max-w-[220px] truncate px-3 py-2 text-xs">
                      {[...r.doctors]
                        .sort((a, b) => b.times - a.times)
                        .slice(0, 2)
                        .map((d) => `${d.name} (${d.times})`)
                        .join(', ') || '—'}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
        {report?.truncated && (
          <p className="text-muted-foreground border-t p-3 text-xs">
            Davrda 200 dan ortiq xizmat — eng kattalari ko‘rsatildi.
          </p>
        )}
      </CardContent>
    </Card>
  );
}
