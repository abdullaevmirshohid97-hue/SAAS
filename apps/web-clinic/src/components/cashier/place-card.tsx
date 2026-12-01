import type { ReactNode } from 'react';
import type { CashierOverview, MoneyPlace, MoneyPlaceEvent } from '@clary/api-client';
import { cn } from '@clary/ui-web';

// =============================================================================
// "PUL HOZIR QAYERDA" KARTASI (UX reja 3-2)
// =============================================================================
// Har joy (kassa / seyf / o'tkazmada / bank) uchun:
//   • davr oxiridagi qoldiq + davr boshidagi qoldiq ("11.11 — 9 380 000");
//   • kunma-kun qoldiq chizig'i;
//   • davrda kirdi / chiqdi (necha marta);
//   • OXIRGI O'TKAZMA — qachon, qancha, kim ("oxirgi marta shu kuni o'tgan");
//   • eskirish belgisi: "2 kundan beri seyfga o'tmagan", "5 kundan beri bankka
//     tushmagan".
// =============================================================================

const fmt = (n: number | null | undefined) => Math.round(Number(n ?? 0)).toLocaleString('uz-UZ');
const dShort = (iso: string) => `${iso.slice(8, 10)}.${iso.slice(5, 7)}`;

function fmtAt(at: string) {
  const d = new Date(at);
  return Number.isNaN(d.getTime())
    ? '—'
    : d.toLocaleString('uz-UZ', {
        day: '2-digit',
        month: '2-digit',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
        timeZone: 'Asia/Tashkent',
      });
}

export function daysSince(at: string | null | undefined): number | null {
  if (!at) return null;
  const t = new Date(at).getTime();
  if (Number.isNaN(t)) return null;
  return Math.floor((Date.now() - t) / 86_400_000);
}

function EventLine({ label, ev, sign }: { label: string; ev: MoneyPlaceEvent; sign?: '+' | '−' }) {
  return (
    <div className="flex justify-between gap-3 border-t py-1.5 text-xs">
      <span className="text-muted-foreground shrink-0">{label}</span>
      {ev ? (
        <span className="min-w-0 text-right">
          <span className="font-medium tabular-nums">
            {fmtAt(ev.at)} · {sign ?? ''}
            {fmt(ev.amount)}
          </span>
          <span className="text-muted-foreground block truncate">
            {[ev.label, ev.subject, ev.by].filter(Boolean).join(' · ')}
          </span>
        </span>
      ) : (
        <span className="text-muted-foreground">hali bo‘lmagan</span>
      )}
    </div>
  );
}

function Row({ k, v, tone }: { k: ReactNode; v: ReactNode; tone?: 'in' | 'out' }) {
  return (
    <div className="flex justify-between gap-3 border-t py-1.5 text-xs">
      <span className="text-muted-foreground">{k}</span>
      <span
        className={cn(
          'text-right font-medium tabular-nums',
          tone === 'in' && 'text-emerald-700 dark:text-emerald-400',
          tone === 'out' && 'text-rose-700 dark:text-rose-400',
        )}
      >
        {v}
      </span>
    </div>
  );
}

function Spark({ values, color }: { values: number[]; color: string }) {
  if (values.length < 2) return <div className="h-9" />;
  const max = Math.max(...values);
  const min = Math.min(...values);
  const span = Math.max(1, max - min);
  const pts = values
    .map(
      (v, i) =>
        `${((i / (values.length - 1)) * 200).toFixed(1)},${(34 - ((v - min) / span) * 30).toFixed(1)}`,
    )
    .join(' ');
  return (
    <svg viewBox="0 0 200 36" preserveAspectRatio="none" className="h-9 w-full" aria-hidden="true">
      <polyline
        points={pts}
        fill="none"
        stroke={color}
        strokeWidth={2}
        vectorEffect="non-scaling-stroke"
        strokeLinejoin="round"
      />
    </svg>
  );
}

const META: Record<MoneyPlace['place'], { title: string; color: string }> = {
  cash: { title: 'Kassada — seyfga o‘tmagan naqd', color: '#b45309' },
  safe: { title: 'Seyfda', color: '#2563eb' },
  pending: { title: 'O‘tkazmada — bankka tushmagan naqdsiz', color: '#7c3aed' },
  bank: { title: 'Bankda', color: '#0f766e' },
};

const CLASS_LABEL: Record<string, string> = {
  card: 'Plastik (terminal)',
  transfer: 'O‘tkazma (hisobga)',
  other: 'Click / Payme va b.',
};

export function PlaceCard({
  place,
  overview,
  actions,
}: {
  place: MoneyPlace;
  overview: CashierOverview;
  actions?: ReactNode;
}) {
  const meta = META[place.place];
  const series = overview.daily.map((d) => d[place.place]);
  const degraded = place.inflow == null;

  // Eskirish belgisi: pul turibdi, lekin uzoq vaqtdan beri o'tkazilmagan.
  let pill: { text: string; tone: 'warn' | 'ok' | 'muted' } | null = null;
  if (place.place === 'cash' || place.place === 'pending') {
    const days = daysSince(place.last_transfer?.at);
    if (place.closing > 0) {
      const what = place.place === 'cash' ? 'seyfga o‘tmagan' : 'bankka tushmagan';
      pill =
        days == null
          ? { text: `hali ${what}`, tone: 'warn' }
          : days >= 1
            ? {
                text: `${days} kundan beri ${what}`,
                tone: days >= 3 || place.place === 'cash' ? 'warn' : 'muted',
              }
            : { text: 'bugun o‘tkazilgan', tone: 'ok' };
    } else {
      pill = { text: 'bo‘sh', tone: 'ok' };
    }
  } else {
    const days = daysSince(place.last_in?.at);
    if (days != null) {
      pill = {
        text: days === 0 ? 'oxirgi kirim bugun' : `oxirgi kirim ${days} kun oldin`,
        tone: 'muted',
      };
    }
  }

  return (
    <article className="bg-card flex flex-col gap-1.5 rounded-xl border p-3.5">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <h3 className="text-muted-foreground text-xs font-semibold">{meta.title}</h3>
          <div className="text-2xl font-bold tabular-nums tracking-tight">
            {fmt(place.closing)}{' '}
            <span className="text-muted-foreground text-xs font-medium">so‘m</span>
          </div>
        </div>
        {pill && (
          <span
            className={cn(
              'shrink-0 rounded-full border px-2 py-0.5 text-[11px] font-medium',
              pill.tone === 'warn' &&
                'border-amber-300 bg-amber-50 text-amber-800 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-300',
              pill.tone === 'ok' &&
                'border-emerald-300 bg-emerald-50 text-emerald-800 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300',
              pill.tone === 'muted' && 'text-muted-foreground',
            )}
          >
            {pill.text}
          </span>
        )}
      </div>

      <Spark values={series} color={meta.color} />
      <div className="text-muted-foreground -mt-1 flex justify-between text-[11px] tabular-nums">
        <span>
          {dShort(overview.period.from)} boshida — {fmt(place.opening)}
        </span>
        <span>
          {dShort(overview.period.to)} — {fmt(place.closing)}
        </span>
      </div>

      <div>
        {place.place === 'cash' && (
          <EventLine label="Oxirgi seyfga o‘tkazma" ev={place.last_transfer} />
        )}
        {place.place === 'safe' && (
          <>
            <EventLine label="Oxirgi kirim" ev={place.last_in} sign="+" />
            <EventLine label="Oxirgi chiqim" ev={place.last_out} sign="−" />
          </>
        )}
        {place.place === 'pending' && (
          <>
            {overview.pending_by_class
              .filter((c) => c.pending_uzs !== 0)
              .map((c) => (
                <Row key={c.cls} k={CLASS_LABEL[c.cls] ?? c.cls} v={fmt(c.pending_uzs)} />
              ))}
            <EventLine label="Oxirgi olindi (bank/seyf)" ev={place.last_transfer} />
          </>
        )}
        {place.place === 'bank' && (
          <>
            <EventLine label="Oxirgi kirim" ev={place.last_in} sign="+" />
            <EventLine label="Oxirgi chiqim" ev={place.last_out} sign="−" />
          </>
        )}
        {!degraded && (
          <>
            <Row
              k={`Davrda kirdi${place.in_count ? ` · ${place.in_count} marta` : ''}`}
              v={`+${fmt(place.inflow)}`}
              tone="in"
            />
            <Row
              k={`Davrda chiqdi${place.out_count ? ` · ${place.out_count} marta` : ''}`}
              v={`−${fmt(place.outflow)}`}
              tone="out"
            />
          </>
        )}
        {degraded && (
          <p className="text-muted-foreground border-t pt-1.5 text-[11px]">
            Kirim/chiqim tafsiloti baza yangilangach chiqadi.
          </p>
        )}
      </div>
      {actions && <div className="mt-auto flex flex-wrap gap-1.5 pt-1">{actions}</div>}
    </article>
  );
}
