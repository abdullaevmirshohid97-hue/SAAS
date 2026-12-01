import { Fragment, useMemo } from 'react';
import { cn } from '@clary/ui-web';

// =============================================================================
// GAVJUMLIK XARITASI 2.0 (UX reja 2-6)
// =============================================================================
// Kirish: grid[hafta kuni 0=yakshanba][soat 0..23]. Ko'rinish:
//  • hafta DUSHANBADAN boshlanadi;
//  • faqat ish soatlari — butunlay bo'sh chekka soatlar qirqiladi (min 08–18);
//  • 6 pog'onali palitra (mavzu rangidan — har mavzuda ishlaydi) + legend;
//  • katakda raqam, qator va ustun jami;
//  • sarlavha xulosasi: eng gavjum soat va eng sokin kun.
// =============================================================================

const DAYS: Array<{ idx: number; short: string; long: string }> = [
  { idx: 1, short: 'Du', long: 'Dushanba' },
  { idx: 2, short: 'Se', long: 'Seshanba' },
  { idx: 3, short: 'Ch', long: 'Chorshanba' },
  { idx: 4, short: 'Pa', long: 'Payshanba' },
  { idx: 5, short: 'Ju', long: 'Juma' },
  { idx: 6, short: 'Sh', long: 'Shanba' },
  { idx: 0, short: 'Ya', long: 'Yakshanba' },
];

const ALPHA = [0, 0.1, 0.24, 0.42, 0.62, 0.88];
const pad = (h: number) => String(h).padStart(2, '0');

export function heatmapSummary(grid: number[][]) {
  let best = { v: 0, day: '', hour: 0 };
  const dayTotals = DAYS.map((d) => ({
    ...d,
    total: (grid[d.idx] ?? []).reduce((s, v) => s + (v || 0), 0),
  }));
  for (const d of DAYS) {
    (grid[d.idx] ?? []).forEach((v, h) => {
      if ((v || 0) > best.v) best = { v: v || 0, day: d.long, hour: h };
    });
  }
  const working = dayTotals.filter((d) => d.total > 0);
  const quiet = working.length ? working.reduce((a, b) => (b.total < a.total ? b : a)) : null;
  return { best, quiet, total: dayTotals.reduce((s, d) => s + d.total, 0) };
}

export function HeatmapView({
  grid,
  unit = 'qabul',
  compact = false,
}: {
  grid: number[][];
  unit?: string;
  compact?: boolean;
}) {
  const { hours, max, colTotals } = useMemo(() => {
    let lo = 24;
    let hi = -1;
    for (const d of DAYS) {
      (grid[d.idx] ?? []).forEach((v, h) => {
        if ((v || 0) > 0) {
          lo = Math.min(lo, h);
          hi = Math.max(hi, h);
        }
      });
    }
    if (hi < 0) {
      lo = 8;
      hi = 18;
    }
    lo = Math.min(lo, 8);
    hi = Math.max(hi, 18);
    const hrs = Array.from({ length: hi - lo + 1 }, (_, i) => lo + i);
    const mx = Math.max(1, ...DAYS.flatMap((d) => hrs.map((h) => grid[d.idx]?.[h] ?? 0)));
    const cols = hrs.map((h) => DAYS.reduce((s, d) => s + (grid[d.idx]?.[h] ?? 0), 0));
    return { hours: hrs, max: mx, colTotals: cols };
  }, [grid]);

  const summary = heatmapSummary(grid);
  if (summary.total === 0) {
    return <div className="text-muted-foreground py-6 text-sm">Davrda ma’lumot yo‘q</div>;
  }

  const level = (v: number) => (v <= 0 ? 0 : Math.min(5, 1 + Math.floor((v / max) * 5 - 1e-9)));

  return (
    <div className="space-y-2">
      <div className="overflow-x-auto">
        <div
          className="grid gap-[3px]"
          style={{
            gridTemplateColumns: `${compact ? '28px' : '92px'} repeat(${hours.length}, minmax(${compact ? 18 : 30}px, 1fr)) ${compact ? '36px' : '56px'}`,
            minWidth: compact ? undefined : 640,
          }}
        >
          <div />
          {hours.map((h) => (
            <div key={h} className="text-muted-foreground text-center text-[11px] tabular-nums">
              {pad(h)}
            </div>
          ))}
          <div className="text-muted-foreground text-right text-[11px] font-semibold">Jami</div>
          {DAYS.map((d) => {
            const row = grid[d.idx] ?? [];
            const total = row.reduce((s, v) => s + (v || 0), 0);
            return (
              <Fragment key={d.idx}>
                <div className="flex items-center text-xs font-medium">
                  {compact ? d.short : d.long}
                </div>
                {hours.map((h) => {
                  const v = row[h] ?? 0;
                  const lv = level(v);
                  const isBest =
                    v > 0 &&
                    v === summary.best.v &&
                    d.long === summary.best.day &&
                    h === summary.best.hour;
                  return (
                    <div
                      key={h}
                      title={`${d.long} ${pad(h)}:00–${pad(h + 1)}:00 — ${v} ${unit}`}
                      className={cn(
                        'flex items-center justify-center rounded-[5px] tabular-nums',
                        compact ? 'h-5 text-[10px]' : 'h-7 text-[11px]',
                        lv === 0 && 'bg-muted/50',
                        lv >= 4 ? 'text-primary-foreground font-semibold' : 'text-foreground',
                        isBest && 'ring-offset-background ring-2 ring-orange-500 ring-offset-1',
                      )}
                      style={
                        lv > 0 ? { background: `hsl(var(--primary) / ${ALPHA[lv]})` } : undefined
                      }
                    >
                      {v > 0 && !compact ? v : ''}
                    </div>
                  );
                })}
                <div className="flex items-center justify-end text-xs font-semibold tabular-nums">
                  {total}
                </div>
              </Fragment>
            );
          })}
          <div className="text-muted-foreground text-[11px] font-semibold">
            {compact ? '' : 'Jami'}
          </div>
          {colTotals.map((v, i) => (
            <div key={i} className="text-muted-foreground text-center text-[11px] tabular-nums">
              {compact ? '' : v}
            </div>
          ))}
          <div className="text-right text-xs font-bold tabular-nums">{summary.total}</div>
        </div>
      </div>
      <div className="text-muted-foreground flex flex-wrap items-center gap-2 text-[11px]">
        <span>kam</span>
        {ALPHA.slice(1).map((a) => (
          <span
            key={a}
            className="h-3 w-6 rounded-sm"
            style={{ background: `hsl(var(--primary) / ${a})` }}
          />
        ))}
        <span>ko‘p</span>
        {!compact && (
          <span className="ml-2">
            Hafta Dushanbadan · bo‘sh soatlar yashirilgan · to‘q sariq ramka — eng gavjum soat
          </span>
        )}
      </div>
    </div>
  );
}

/** Sarlavha uchun xulosa matni. */
export function heatmapHeadline(grid: number[][], unit = 'qabul'): string {
  const s = heatmapSummary(grid);
  if (!s.best.v) return 'Gavjumlik xaritasi';
  const tail = s.quiet ? ` · eng sokin kun — ${s.quiet.long}` : '';
  return `Eng gavjum: ${s.best.day} ${pad(s.best.hour)}:00–${pad(s.best.hour + 1)}:00 — ${s.best.v} ${unit}${tail}`;
}
