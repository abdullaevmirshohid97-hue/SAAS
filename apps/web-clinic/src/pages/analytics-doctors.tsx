import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { ArrowLeft, Stethoscope } from 'lucide-react';
import { Button, Card, CardContent } from '@clary/ui-web';

import { api } from '@/lib/api';
import type { ReportFormat } from '@/lib/reports/model';
import { PresetBar, rangeParamsFor, type Preset } from '@/components/analytics/preset-bar';
import { ReportMenu, useReportMeta } from '@/components/reports/report-menu';

const fmt = (n: number) => Number(n ?? 0).toLocaleString('uz-UZ');

const loadReports = () =>
  Promise.all([import('@/lib/reports/analytics-reports'), import('@/lib/reports')]);

export function AnalyticsDoctorsPage() {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();

  // URL'dan davrn o'qiymiz (analytics sahifasidan kelganda saqlanadi)
  const initialFrom = searchParams.get('from') ?? '';
  const initialTo = searchParams.get('to') ?? '';
  const initialPreset =
    (searchParams.get('preset') as Preset) ?? (initialFrom && initialTo ? 'custom' : 'month');

  const [preset, setPreset] = useState<Preset>(initialPreset);
  const [customFrom, setCustomFrom] = useState(initialFrom);
  const [customTo, setCustomTo] = useState(initialTo);

  const rangeParams = rangeParamsFor(preset, customFrom, customTo);

  // Davr o'zgarsa URL'ni ham yangilab boramiz (back tugma davrn saqlaydi)
  const syncUrl = (p: Preset, f: string, t: string) => {
    setSearchParams(rangeParamsFor(p, f, t) as Record<string, string>, { replace: true });
  };

  const { data, isLoading } = useQuery({
    queryKey: ['analytics', 'all-doctors', preset, customFrom, customTo],
    queryFn: () => api.analytics.allDoctors(rangeParams),
  });

  // Excel/PDF: barcha shifokorlar (har biri xizmatlari bilan) yoki bitta shifokor
  // (xizmatlari + cheklari: kim, qachon, nima, qancha).
  const meta = useReportMeta();
  const exportAll = async (f: ReportFormat) => {
    const report = await api.analytics.doctorReport(rangeParams);
    const [{ buildDoctorsReport }, { downloadReport }] = await loadReports();
    await downloadReport(buildDoctorsReport(report, meta), f);
    return `${f === 'xlsx' ? 'Excel' : 'PDF'} tayyor · ${report.doctors.length} ta shifokor`;
  };
  const exportOne = (doctorId: string) => async (f: ReportFormat) => {
    const report = await api.analytics.doctorReport({ ...rangeParams, doctor_id: doctorId });
    const [{ buildDoctorReport }, { downloadReport }] = await loadReports();
    await downloadReport(buildDoctorReport(report, meta), f);
    return `${f === 'xlsx' ? 'Excel' : 'PDF'} tayyor · ${report.visits?.length ?? 0} ta chek`;
  };

  const rows = data ?? [];
  const totalRevenue = rows.reduce((s, r) => s + r.revenue_uzs, 0);
  const totalCommission = rows.reduce((s, r) => s + r.commission_uzs, 0);
  const totalVisits = rows.reduce((s, r) => s + r.visits, 0);
  const maxRev = Math.max(1, ...rows.map((r) => r.revenue_uzs));

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <Button
            variant="ghost"
            size="sm"
            onClick={() => navigate('/analytics')}
            className="gap-1"
          >
            <ArrowLeft className="h-4 w-4" /> Analitika
          </Button>
          <div className="flex items-center gap-2">
            <Stethoscope className="text-primary h-5 w-5" />
            <h1 className="text-2xl font-semibold tracking-tight">
              Shifokorlar — davr bo'yicha daromad
            </h1>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <PresetBar
            value={preset}
            onChange={(p) => {
              setPreset(p);
              syncUrl(p, customFrom, customTo);
            }}
            customFrom={customFrom}
            customTo={customTo}
            onFromChange={(v) => {
              setCustomFrom(v);
              syncUrl(preset, v, customTo);
            }}
            onToChange={(v) => {
              setCustomTo(v);
              syncUrl(preset, customFrom, v);
            }}
          />
          <ReportMenu
            label="Hisobot"
            actions={[
              {
                label: 'Shifokorlar hisoboti',
                hint: 'Har bir shifokor — qaysi xizmat, necha marta, qancha',
                run: exportAll,
              },
            ]}
          />
        </div>
      </div>

      <Card>
        <CardContent className="p-0">
          {isLoading ? (
            <div className="text-muted-foreground p-6 text-sm">Yuklanmoqda…</div>
          ) : rows.length === 0 ? (
            <div className="text-muted-foreground p-6 text-sm">Shifokorlar topilmadi</div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-muted/40 text-muted-foreground border-b text-xs uppercase">
                  <tr>
                    <th className="px-4 py-2.5 text-left font-medium">Shifokor</th>
                    <th className="px-4 py-2.5 text-right font-medium">Qabullar</th>
                    <th className="px-4 py-2.5 text-right font-medium">Bemorlar</th>
                    <th className="px-4 py-2.5 text-right font-medium">Tushum (klinikaga)</th>
                    <th className="px-4 py-2.5 text-right font-medium">Komissiya (shifokorga)</th>
                    <th className="px-4 py-2.5 text-right font-medium">Ulush</th>
                    <th className="w-px px-2 py-2.5" />
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {rows.map((r) => (
                    <tr key={r.doctor_id} className="hover:bg-muted/30">
                      <td className="px-4 py-2.5">
                        <div className="font-medium">{r.doctor_name}</div>
                        <div className="bg-muted mt-1 h-1.5 w-40 rounded-full">
                          <div
                            className="bg-primary h-1.5 rounded-full"
                            style={{ width: `${(r.revenue_uzs / maxRev) * 100}%` }}
                          />
                        </div>
                      </td>
                      <td className="px-4 py-2.5 text-right tabular-nums">{r.visits}</td>
                      <td className="px-4 py-2.5 text-right tabular-nums">{r.patients}</td>
                      <td className="px-4 py-2.5 text-right font-mono font-semibold tabular-nums">
                        {fmt(r.revenue_uzs)}
                      </td>
                      <td className="px-4 py-2.5 text-right font-mono tabular-nums text-emerald-700">
                        {fmt(r.commission_uzs)}
                      </td>
                      <td className="text-muted-foreground px-4 py-2.5 text-right">
                        {totalRevenue > 0
                          ? ((r.revenue_uzs / totalRevenue) * 100).toFixed(1)
                          : '0.0'}
                        %
                      </td>
                      <td className="px-2 py-1.5 text-right">
                        <ReportMenu
                          label="Hisobot"
                          variant="ghost"
                          title={`${r.doctor_name} — xizmatlar va cheklar`}
                          actions={[
                            {
                              label: r.doctor_name,
                              hint: 'Xizmatlari va cheklari (bemor, sana, summa)',
                              run: exportOne(r.doctor_id),
                            },
                          ]}
                        />
                      </td>
                    </tr>
                  ))}
                </tbody>
                <tfoot className="bg-muted/30 border-t-2 font-semibold">
                  <tr>
                    <td className="px-4 py-2.5">Jami ({rows.length} shifokor)</td>
                    <td className="px-4 py-2.5 text-right tabular-nums">{totalVisits}</td>
                    <td className="px-4 py-2.5" />
                    <td className="px-4 py-2.5 text-right font-mono tabular-nums">
                      {fmt(totalRevenue)}
                    </td>
                    <td className="px-4 py-2.5 text-right font-mono tabular-nums">
                      {fmt(totalCommission)}
                    </td>
                    <td className="px-4 py-2.5" />
                    <td />
                  </tr>
                </tfoot>
              </table>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
