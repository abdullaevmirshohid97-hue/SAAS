import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useSearchParams } from 'react-router-dom';
import { BarChart3 } from 'lucide-react';
import { cn } from '@clary/ui-web';

import { api } from '@/lib/api';
import type { ReportFormat } from '@/lib/reports/model';
import { ReportMenu, useReportMeta } from '@/components/reports/report-menu';
import { PeriodPicker, usePeriod } from '@/components/period/period-picker';
import { DoctorDrawer } from '@/components/analytics/doctor-drawer';
import { ServiceDrawer, type ServiceRow } from '@/components/analytics/service-drawer';
import { OverviewTab } from '@/components/analytics/tabs/overview-tab';
import { MoneyTab } from '@/components/analytics/tabs/money-tab';
import { DoctorsTab } from '@/components/analytics/tabs/doctors-tab';
import { ServicesTab } from '@/components/analytics/tabs/services-tab';
import { ReportsTab } from '@/components/analytics/tabs/reports-tab';
import { AnalyticsBuilderContent } from './analytics-builder';

// =============================================================================
// ANALITIKA — yagona modul (UX reja 2-1)
// =============================================================================
// Ilgari 4 ta alohida bo'lim edi: Pul markazi, Hisobotlar, Hisobot quruvchi,
// Analitika — har birining o'z davr tanlagichi bor edi. Endi bitta sahifa,
// bitta davr (URL'da) va tablar. Eski manzillar (/money, /reports,
// /analytics/builder, /analytics/doctors, /analytics/services) shu yerga
// yo'naltiriladi.
// =============================================================================

export const ANALYTICS_TABS = [
  { id: 'umumiy', label: 'Umumiy' },
  { id: 'pul', label: 'Pul' },
  { id: 'shifokorlar', label: 'Shifokorlar' },
  { id: 'xizmatlar', label: 'Xizmatlar' },
  { id: 'hisobotlar', label: 'Hisobotlar' },
  { id: 'quruvchi', label: 'Quruvchi · oy yopish' },
] as const;
type TabId = (typeof ANALYTICS_TABS)[number]['id'];

const loadReports = () =>
  Promise.all([import('@/lib/reports/analytics-reports'), import('@/lib/reports')] as const);

export function AnalyticsPage() {
  const [sp, setSp] = useSearchParams();
  const rawTab = sp.get('tab') as TabId | null;
  const tab: TabId = ANALYTICS_TABS.some((t) => t.id === rawTab) ? (rawTab as TabId) : 'umumiy';
  const setTab = (t: string) =>
    setSp(
      (prev) => {
        const n = new URLSearchParams(prev);
        n.set('tab', t);
        return n;
      },
      { replace: true },
    );

  const period = usePeriod();
  const [doctor, setDoctor] = useState<{ id: string; name: string } | null>(null);
  const [service, setService] = useState<ServiceRow | null>(null);

  // Xizmatlar: Umumiy (top), Xizmatlar tabi va xizmat paneli — bitta so'rov.
  const services = useQuery({
    queryKey: ['analytics', 'services-report', period.key],
    queryFn: () => api.analytics.servicesReport({ from: period.from, to: period.to }),
    enabled: period.ready && (tab === 'umumiy' || tab === 'xizmatlar'),
  });
  const prevServices = useQuery({
    queryKey: ['analytics', 'services-report', 'cmp', period.cmp.from, period.cmp.to],
    queryFn: () => api.analytics.servicesReport({ from: period.cmp.from, to: period.cmp.to }),
    enabled: period.ready && !!service,
    staleTime: 5 * 60_000,
  });

  const meta = useReportMeta();
  const done = (f: ReportFormat, what: string) =>
    `${f === 'xlsx' ? 'Excel' : 'PDF'} tayyor · ${what}`;
  const range = { from: period.from, to: period.to };
  const exportOverview = async (f: ReportFormat) => {
    const [o, d, s, mods] = await Promise.all([
      api.analytics.overview(range),
      api.analytics.doctors(range),
      api.analytics.topServices(range),
      loadReports(),
    ]);
    const doc = mods[0].buildOverviewReport(
      {
        range: o.range ?? range,
        totals: o.totals as unknown as Record<string, number | undefined>,
        daily: o.daily,
        doctors: d,
        services: s,
      },
      meta,
    );
    await mods[1].downloadReport(doc, f);
    return done(f, 'umumiy hisobot');
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <h1 className="flex items-center gap-2 text-2xl font-semibold tracking-tight">
          <BarChart3 className="text-primary h-6 w-6" /> Analitika
        </h1>
        <div
          role="tablist"
          aria-label="Analitika bo‘limlari"
          className="bg-muted/40 inline-flex flex-wrap gap-0.5 rounded-lg border p-0.5"
        >
          {ANALYTICS_TABS.map((t) => (
            <button
              key={t.id}
              role="tab"
              type="button"
              aria-selected={tab === t.id}
              onClick={() => setTab(t.id)}
              className={cn(
                'h-8 rounded-md px-3 text-sm font-medium transition',
                tab === t.id
                  ? 'bg-background text-foreground shadow-sm'
                  : 'text-muted-foreground hover:text-foreground',
              )}
            >
              {t.label}
            </button>
          ))}
        </div>
        <div className="flex-1" />
        {tab === 'umumiy' && (
          <ReportMenu
            label="Hisobot"
            actions={[
              {
                label: 'Umumiy hisobot',
                hint: 'Ko‘rsatkichlar, kunlik dinamika, shifokorlar, top xizmatlar',
                run: exportOverview,
              },
            ]}
          />
        )}
      </div>

      {tab !== 'quruvchi' && (
        <div className="bg-card rounded-xl border px-3 py-2">
          <PeriodPicker period={period} />
        </div>
      )}

      {tab === 'umumiy' && (
        <OverviewTab
          period={period}
          services={services.data?.services}
          onTab={setTab}
          onDoctor={(id, name) => setDoctor({ id, name })}
          onService={setService}
        />
      )}
      {tab === 'pul' && <MoneyTab period={period} onTab={setTab} />}
      {tab === 'shifokorlar' && (
        <DoctorsTab period={period} onDoctor={(id, name) => setDoctor({ id, name })} />
      )}
      {tab === 'xizmatlar' && (
        <ServicesTab
          period={period}
          report={services.data}
          loading={services.isLoading}
          onService={setService}
        />
      )}
      {tab === 'hisobotlar' && <ReportsTab period={period} onTab={setTab} />}
      {tab === 'quruvchi' && <AnalyticsBuilderContent />}

      <DoctorDrawer
        doctorId={doctor?.id ?? null}
        fallbackName={doctor?.name}
        period={period}
        onClose={() => setDoctor(null)}
      />
      <ServiceDrawer
        service={service}
        prev={prevServices.data?.services.find((s) => s.service_id === service?.service_id)}
        totalRevenue={(services.data?.services ?? []).reduce((s, r) => s + r.revenue_uzs, 0)}
        period={period}
        onClose={() => setService(null)}
      />
    </div>
  );
}
