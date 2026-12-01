import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Search } from 'lucide-react';
import { Card, CardContent, Input } from '@clary/ui-web';

import { api } from '@/lib/api';
import type { ReportFormat } from '@/lib/reports/model';
import { ReportMenu, useReportMeta } from '@/components/reports/report-menu';
import type { Period } from '@/components/period/period-picker';
import { fmtNum } from '../bits';

const loadReports = () =>
  Promise.all([import('@/lib/reports/analytics-reports'), import('@/lib/reports')] as const);

// =============================================================================
// ANALITIKA → SHIFOKORLAR: hamma shifokor (faoliyatsizlar 0 bilan). Qator
// bosilsa — shifokor paneli (kunma-kun bemorlar, xizmatlar, cheklar).
// =============================================================================

export function DoctorsTab({
  period,
  onDoctor,
}: {
  period: Period;
  onDoctor: (id: string, name: string) => void;
}) {
  const [q, setQ] = useState('');
  const { data, isLoading } = useQuery({
    queryKey: ['analytics', 'all-doctors', period.key],
    queryFn: () => api.analytics.allDoctors({ from: period.from, to: period.to }),
    enabled: period.ready,
  });
  const meta = useReportMeta();
  const exportAll = async (f: ReportFormat) => {
    const report = await api.analytics.doctorReport({ from: period.from, to: period.to });
    const [{ buildDoctorsReport }, { downloadReport }] = await loadReports();
    await downloadReport(buildDoctorsReport(report, meta), f);
    return `${f === 'xlsx' ? 'Excel' : 'PDF'} tayyor · ${report.doctors.length} ta shifokor`;
  };

  const rows = (data ?? [])
    .filter((r) => !q || r.doctor_name.toLowerCase().includes(q.toLowerCase()))
    .sort((a, b) => b.revenue_uzs - a.revenue_uzs);
  const total = rows.reduce((s, r) => s + r.revenue_uzs, 0) || 1;
  const sum = (k: 'visits' | 'patients' | 'revenue_uzs' | 'commission_uzs') =>
    rows.reduce((s, r) => s + r[k], 0);

  return (
    <Card className="overflow-hidden">
      <CardContent className="p-0">
        <div className="flex flex-wrap items-center gap-2 border-b p-3">
          <div className="relative min-w-[220px] flex-1">
            <Search className="text-muted-foreground absolute left-2.5 top-2.5 h-4 w-4" />
            <Input
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Shifokor ismi…"
              className="h-9 pl-8"
            />
          </div>
          <ReportMenu
            label="Excel / PDF"
            actions={[
              {
                label: 'Shifokorlar hisoboti',
                hint: 'Har bir shifokor — qaysi xizmat, necha marta, qancha',
                run: exportAll,
              },
            ]}
          />
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-muted/40 text-muted-foreground text-xs">
              <tr>
                <th className="px-3 py-2 text-left font-medium">Shifokor</th>
                <th className="px-3 py-2 text-right font-medium">Qabul</th>
                <th className="px-3 py-2 text-right font-medium">Bemor</th>
                <th className="px-3 py-2 text-right font-medium">Tushum</th>
                <th className="px-3 py-2 text-right font-medium">Ulushi</th>
                <th className="px-3 py-2 text-right font-medium">Hissasi</th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {isLoading ? (
                <tr>
                  <td colSpan={6} className="text-muted-foreground px-3 py-6">
                    Yuklanmoqda…
                  </td>
                </tr>
              ) : rows.length === 0 ? (
                <tr>
                  <td colSpan={6} className="text-muted-foreground px-3 py-6">
                    Shifokor topilmadi
                  </td>
                </tr>
              ) : (
                rows.map((r) => (
                  <tr
                    key={r.doctor_id}
                    tabIndex={0}
                    onClick={() => onDoctor(r.doctor_id, r.doctor_name)}
                    onKeyDown={(e) => e.key === 'Enter' && onDoctor(r.doctor_id, r.doctor_name)}
                    className="hover:bg-primary/5 cursor-pointer"
                  >
                    <td className="px-3 py-2 font-medium">{r.doctor_name}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{r.visits}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{r.patients}</td>
                    <td className="px-3 py-2 text-right font-semibold tabular-nums">
                      {fmtNum(r.revenue_uzs)}
                    </td>
                    <td className="px-3 py-2 text-right tabular-nums">
                      {fmtNum(r.commission_uzs)}
                    </td>
                    <td className="text-muted-foreground px-3 py-2 text-right tabular-nums">
                      {((r.revenue_uzs / total) * 100).toFixed(1)}%
                    </td>
                  </tr>
                ))
              )}
            </tbody>
            {rows.length > 0 && (
              <tfoot className="bg-muted/30 font-semibold">
                <tr>
                  <td className="px-3 py-2">Jami</td>
                  <td className="px-3 py-2 text-right tabular-nums">{fmtNum(sum('visits'))}</td>
                  <td className="px-3 py-2 text-right tabular-nums">{fmtNum(sum('patients'))}</td>
                  <td className="px-3 py-2 text-right tabular-nums">
                    {fmtNum(sum('revenue_uzs'))}
                  </td>
                  <td className="px-3 py-2 text-right tabular-nums">
                    {fmtNum(sum('commission_uzs'))}
                  </td>
                  <td className="px-3 py-2" />
                </tr>
              </tfoot>
            )}
          </table>
        </div>
      </CardContent>
    </Card>
  );
}
