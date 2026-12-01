import { useQuery } from '@tanstack/react-query';
import { useParams, Link } from 'react-router-dom';
import { ArrowLeft, CalendarDays, FlaskConical, Pill, Receipt, Bed } from 'lucide-react';
import {
  PageHeader,
  StatCard,
  Card,
  CardContent,
  Tabs,
  TabsList,
  TabsTrigger,
  TabsContent,
  EmptyState,
  DataTable,
  Badge,
} from '@clary/ui-web';

import { api } from '@/lib/api';
import { CallButton } from '@/components/softphone/softphone';
import { PatientTimeline, type TimelineEvent } from '@/components/patient/patient-timeline';
import { PatientConsents } from '@/components/patient/patient-consents';
import { PatientMemoryBook } from '@/components/patient/patient-memory-book';
import { PatientMoneyBar } from '@/components/patient/patient-money-bar';
import { PatientAppCard } from '@/components/patient/patient-app-card';

// =============================================================================
// Bemor profili — /patient/:id. Bitta sahifada bemor tarixi: tashriflar,
// tahlillar, retseptlar, to'lovlar, statsionar. patients.timeline endpoint'idan.
// =============================================================================

const fmt = (n: number) => Number(n ?? 0).toLocaleString('uz-UZ');

function fmtDate(v: unknown): string {
  if (!v || typeof v !== 'string') return '—';
  const d = new Date(v);
  return Number.isNaN(d.getTime())
    ? '—'
    : d.toLocaleDateString('uz-UZ', { year: 'numeric', month: 'short', day: 'numeric' });
}

function calcAge(dob: string | null): string {
  if (!dob) return '—';
  const d = new Date(dob);
  if (Number.isNaN(d.getTime())) return '—';
  const age = Math.floor((Date.now() - d.getTime()) / (365.25 * 24 * 3600 * 1000));
  return `${age} yosh`;
}

export function PatientProfilePage() {
  const { id } = useParams<{ id: string }>();

  const { data, isLoading } = useQuery({
    queryKey: ['patient-profile', id],
    queryFn: () => api.patients.timeline(id!),
    enabled: !!id,
  });

  // Rozilik hujjatini chop etishda sarlavhada klinika nomi turadi.
  const { data: me } = useQuery({
    queryKey: ['auth', 'me'],
    queryFn: () => api.get<{ clinic?: { name?: string } }>('/api/v1/auth/me'),
    staleTime: 5 * 60_000,
  });
  const clinicName = (me as { clinic?: { name?: string } } | undefined)?.clinic?.name ?? 'Klinika';

  const patient = data?.patient;
  const summary = data?.summary;

  return (
    <div className="space-y-5">
      <PageHeader
        title={patient?.full_name ?? 'Bemor'}
        description={
          patient
            ? `${calcAge(patient.dob)} · ${patient.gender === 'male' ? 'Erkak' : patient.gender === 'female' ? 'Ayol' : '—'} · ${patient.phone ?? '—'}`
            : 'Yuklanmoqda…'
        }
        breadcrumbs={[
          { label: 'Bemorlar', href: '/patients' },
          { label: patient?.full_name ?? 'Bemor' },
        ]}
        actions={
          <div className="flex items-center gap-2">
            <CallButton phone={patient?.phone} name={patient?.full_name} />
            <Link
              to="/patients"
              className="hover:bg-accent inline-flex items-center gap-1 rounded-md border px-3 py-1.5 text-sm"
            >
              <ArrowLeft className="h-4 w-4" /> Orqaga
            </Link>
          </div>
        }
      />

      {/* Summary KPI */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
        <StatCard
          label="Tashriflar"
          value={String(summary?.visits ?? 0)}
          icon={<CalendarDays className="h-4 w-4" />}
        />
        <StatCard
          label="Tahlillar"
          value={String(summary?.lab_orders ?? 0)}
          icon={<FlaskConical className="h-4 w-4" />}
        />
        <StatCard
          label="Retseptlar"
          value={String(summary?.prescriptions ?? 0)}
          icon={<Pill className="h-4 w-4" />}
        />
        <StatCard
          label="Statsionar"
          value={String(summary?.stays ?? 0)}
          icon={<Bed className="h-4 w-4" />}
        />
        <StatCard
          label="Jami to'lov"
          value={`${fmt(summary?.total_spent_uzs ?? 0)} so'm`}
          icon={<Receipt className="h-4 w-4" />}
          tone="success"
        />
      </div>

      {id && (
        <div className="grid gap-3 lg:grid-cols-2">
          <PatientMoneyBar patientId={id} patientName={patient?.full_name ?? 'Bemor'} />
          <PatientAppCard
            patientId={id}
            defaultEmail={(patient as { email?: string | null } | undefined)?.email ?? null}
          />
        </div>
      )}

      <Card>
        <CardContent className="p-4">
          <Tabs defaultValue="book">
            <TabsList className="flex-wrap">
              <TabsTrigger value="book">📒 Xotira daftari</TabsTrigger>
              <TabsTrigger value="timeline">⭐ Timeline</TabsTrigger>
              <TabsTrigger value="visits">Tashriflar</TabsTrigger>
              <TabsTrigger value="labs">Tahlillar</TabsTrigger>
              <TabsTrigger value="prescriptions">Retseptlar</TabsTrigger>
              <TabsTrigger value="payments">To'lovlar</TabsTrigger>
              <TabsTrigger value="inpatient">Statsionar</TabsTrigger>
              <TabsTrigger value="consents">Roziliklar</TabsTrigger>
            </TabsList>

            <TabsContent value="book">{id && <PatientMemoryBook patientId={id} />}</TabsContent>

            <TabsContent value="timeline">
              {isLoading ? (
                <div className="space-y-3">
                  {[0, 1, 2].map((i) => (
                    <div key={i} className="bg-muted/50 h-16 animate-pulse rounded-lg" />
                  ))}
                </div>
              ) : (
                <PatientTimeline events={(data?.events ?? []) as TimelineEvent[]} />
              )}
            </TabsContent>

            <TabsContent value="visits">
              <DataTable
                isLoading={isLoading}
                rows={data?.appointments ?? []}
                rowKey={(r) => String((r as { id?: string }).id ?? Math.random())}
                emptyState={
                  <EmptyState title="Tashrif yo'q" description="Bemorda tashrif yozuvi yo'q" />
                }
                columns={[
                  {
                    key: 'scheduled_at',
                    header: 'Sana',
                    render: (r) => fmtDate((r as Record<string, unknown>).scheduled_at),
                  },
                  {
                    key: 'service_name_snapshot',
                    header: 'Xizmat',
                    render: (r) =>
                      String((r as Record<string, unknown>).service_name_snapshot ?? '—'),
                  },
                  {
                    key: 'status',
                    header: 'Holat',
                    render: (r) => (
                      <Badge variant="secondary">
                        {String((r as Record<string, unknown>).status ?? '—')}
                      </Badge>
                    ),
                  },
                ]}
              />
            </TabsContent>

            <TabsContent value="labs">
              <DataTable
                isLoading={isLoading}
                rows={data?.lab_orders ?? []}
                rowKey={(r) => String((r as { id?: string }).id ?? Math.random())}
                emptyState={
                  <EmptyState title="Tahlil yo'q" description="Bemorda tahlil buyurtmasi yo'q" />
                }
                columns={[
                  {
                    key: 'created_at',
                    header: 'Sana',
                    render: (r) => fmtDate((r as Record<string, unknown>).created_at),
                  },
                  {
                    key: 'status',
                    header: 'Holat',
                    render: (r) => (
                      <Badge variant="secondary">
                        {String((r as Record<string, unknown>).status ?? '—')}
                      </Badge>
                    ),
                  },
                  {
                    key: 'total_uzs',
                    header: 'Summa',
                    align: 'right',
                    render: (r) =>
                      `${fmt(Number((r as Record<string, unknown>).total_uzs ?? 0))} so'm`,
                  },
                ]}
              />
            </TabsContent>

            <TabsContent value="prescriptions">
              <DataTable
                isLoading={isLoading}
                rows={data?.prescriptions ?? []}
                rowKey={(r) => String((r as { id?: string }).id ?? Math.random())}
                emptyState={
                  <EmptyState title="Retsept yo'q" description="Bemorda retsept yozuvi yo'q" />
                }
                columns={[
                  {
                    key: 'created_at',
                    header: 'Sana',
                    render: (r) => fmtDate((r as Record<string, unknown>).created_at),
                  },
                  {
                    key: 'rx_number',
                    header: 'Retsept №',
                    render: (r) => String((r as Record<string, unknown>).rx_number ?? '—'),
                  },
                  {
                    key: 'status',
                    header: 'Holat',
                    render: (r) => (
                      <Badge variant="secondary">
                        {String((r as Record<string, unknown>).status ?? '—')}
                      </Badge>
                    ),
                  },
                ]}
              />
            </TabsContent>

            <TabsContent value="payments">
              <DataTable
                isLoading={isLoading}
                rows={data?.transactions ?? []}
                rowKey={(r) => String((r as { id?: string }).id ?? Math.random())}
                emptyState={
                  <EmptyState title="To'lov yo'q" description="Bemorda to'lov yozuvi yo'q" />
                }
                columns={[
                  {
                    key: 'created_at',
                    header: 'Sana',
                    render: (r) => fmtDate((r as Record<string, unknown>).created_at),
                  },
                  {
                    key: 'kind',
                    header: 'Turi',
                    render: (r) => String((r as Record<string, unknown>).kind ?? '—'),
                  },
                  {
                    key: 'amount_uzs',
                    header: 'Summa',
                    align: 'right',
                    render: (r) =>
                      `${fmt(Number((r as Record<string, unknown>).amount_uzs ?? 0))} so'm`,
                  },
                ]}
              />
            </TabsContent>

            <TabsContent value="inpatient">
              <DataTable
                isLoading={isLoading}
                rows={data?.inpatient_stays ?? []}
                rowKey={(r) => String((r as { id?: string }).id ?? Math.random())}
                emptyState={
                  <EmptyState
                    title="Statsionar yo'q"
                    description="Bemorda statsionar yozuvi yo'q"
                  />
                }
                columns={[
                  {
                    key: 'admitted_at',
                    header: 'Yotqizilgan',
                    render: (r) => fmtDate((r as Record<string, unknown>).admitted_at),
                  },
                  {
                    key: 'discharged_at',
                    header: 'Chiqarilgan',
                    render: (r) => fmtDate((r as Record<string, unknown>).discharged_at),
                  },
                  {
                    key: 'status',
                    header: 'Holat',
                    render: (r) => (
                      <Badge variant="secondary">
                        {String((r as Record<string, unknown>).status ?? '—')}
                      </Badge>
                    ),
                  },
                ]}
              />
            </TabsContent>

            <TabsContent value="consents">
              {id && <PatientConsents patientId={id} clinicName={clinicName} />}
            </TabsContent>
          </Tabs>
        </CardContent>
      </Card>
    </div>
  );
}
