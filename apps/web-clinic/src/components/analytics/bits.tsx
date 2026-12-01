import type { ReactNode } from 'react';
import { cn } from '@clary/ui-web';

import { DeltaText } from '@/components/period/period-picker';

export const fmtNum = (n: number | null | undefined) =>
  Math.round(Number(n ?? 0)).toLocaleString('uz-UZ');

export const fmtDayShort = (iso: string) => `${iso.slice(8, 10)}.${iso.slice(5, 7)}`;

const WD = ['Ya', 'Du', 'Se', 'Ch', 'Pa', 'Ju', 'Sh'];
export const weekdayOf = (iso: string) => WD[new Date(`${iso}T00:00:00Z`).getUTCDay()] ?? '';

/** Ixcham ko'rsatkich: nom, qiymat, o'tgan davrga nisbatan o'zgarish. */
export function KpiTile({
  label,
  value,
  delta,
  invert,
  hint,
  onClick,
  tone,
  className,
}: {
  label: string;
  value: ReactNode;
  delta?: number | null;
  invert?: boolean;
  hint?: ReactNode;
  onClick?: () => void;
  tone?: 'good' | 'bad' | 'warn';
  className?: string;
}) {
  const body = (
    <>
      <div className="text-muted-foreground text-xs">{label}</div>
      <div
        className={cn(
          'mt-0.5 text-lg font-bold tabular-nums tracking-tight',
          tone === 'good' && 'text-emerald-700 dark:text-emerald-400',
          tone === 'bad' && 'text-rose-700 dark:text-rose-400',
          tone === 'warn' && 'text-amber-700 dark:text-amber-400',
        )}
      >
        {value}
      </div>
      {(delta !== undefined || hint) && (
        <div className="text-muted-foreground mt-0.5 flex flex-wrap items-center gap-x-1.5 text-xs">
          {delta !== undefined && <DeltaText value={delta} invert={invert} />}
          {hint && <span className="min-w-0">{hint}</span>}
        </div>
      )}
    </>
  );
  const cls = cn('bg-card rounded-xl border px-3 py-2.5 text-left', className);
  return onClick ? (
    <button
      type="button"
      onClick={onClick}
      className={cn(cls, 'hover:border-primary/50 transition')}
    >
      {body}
    </button>
  ) : (
    <div className={cls}>{body}</div>
  );
}

/**
 * Kunma-kun ustunlar (HTML, SVG emas): har ustun ustida tooltip, eng
 * balandi to'q rangda. Davr uzun bo'lsa ustunlar ingichkalashadi.
 */
export function DailyBars({
  rows,
  value,
  label,
  unit,
  height = 112,
}: {
  rows: Array<{ day: string }>;
  value: (r: { day: string }) => number;
  label: (r: { day: string }) => string;
  unit: string;
  height?: number;
}) {
  if (rows.length === 0) {
    return <div className="text-muted-foreground py-4 text-sm">Ma’lumot yo‘q</div>;
  }
  const vals = rows.map(value);
  const max = Math.max(1, ...vals);
  const peakIdx = vals.indexOf(Math.max(...vals));
  const peak = rows[peakIdx];
  return (
    <div>
      <div className="text-muted-foreground mb-1 text-xs">
        {peak && vals[peakIdx]! > 0 ? (
          <>
            Eng ko‘p: <b className="text-foreground">{label(peak)}</b> — {fmtNum(vals[peakIdx])}{' '}
            {unit}
          </>
        ) : (
          'Davrda harakat yo‘q'
        )}
      </div>
      <div
        role="img"
        aria-label={`Kunma-kun ${unit}`}
        className="flex items-end gap-[2px] border-b"
        style={{ height }}
      >
        {rows.map((r, i) => (
          <div
            key={r.day}
            title={`${label(r)}: ${fmtNum(vals[i])} ${unit}`}
            className={cn(
              'min-w-[2px] flex-1 rounded-t-[3px]',
              i === peakIdx ? 'bg-primary' : 'bg-primary/35',
            )}
            style={{ height: `${Math.max(vals[i]! > 0 ? 4 : 1, (vals[i]! / max) * 100)}%` }}
          />
        ))}
      </div>
      <div className="text-muted-foreground mt-1 flex justify-between text-[11px]">
        <span>{label(rows[0]!)}</span>
        <span>{label(rows[rows.length - 1]!)}</span>
      </div>
    </div>
  );
}
