import { useCallback, useMemo } from 'react';
import { useSearchParams } from 'react-router-dom';
import { CalendarDays } from 'lucide-react';
import {
  comparisonRange,
  fmtIsoRange,
  presetToRange,
  type IsoRange,
  type PeriodPreset,
} from '@clary/utils';
import { Input, cn } from '@clary/ui-web';

import { useClosingDay } from '@/hooks/use-closing-day';

// =============================================================================
// YAGONA DAVR TANLAGICH (UX reja 1-1)
// =============================================================================
// Kassa, Analitika, Pul, Hisobotlar — hammasi shu komponent va shu hook bilan.
//  • sanalar doim yozuvda: "01.11 — 30.11.2026 · solishtiruv: 01.10 — 31.10";
//  • holat URL'da (?p=…&from=…&to=…) — havola ulashilsa yoki orqaga
//    qaytilsa davr saqlanadi, analitika tablari orasida ham bir xil;
//  • "Oraliq" ikkala sana tanlanmaguncha `ready=false` — so'rov ketmaydi
//    (ilgari API jimgina bugungi ma'lumotni qaytarardi).
// =============================================================================

export const PERIOD_LABELS: Record<PeriodPreset, string> = {
  today: 'Bugun',
  yesterday: 'Kecha',
  week: '7 kun',
  month: 'Shu oy',
  prev_month: 'O‘tgan oy',
  cycle_current: 'Moliyaviy oy',
  cycle: 'O‘tgan moliyaviy oy',
  year: 'Yil',
  custom: 'Oraliq',
};

const ALL: PeriodPreset[] = [
  'today',
  'yesterday',
  'week',
  'month',
  'prev_month',
  'cycle_current',
  'cycle',
  'year',
  'custom',
];

const ISO_RE = /^\d{4}-\d{2}-\d{2}$/;

export function tashkentToday(): string {
  return new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Tashkent' });
}

export type Period = {
  preset: PeriodPreset;
  /** Ikkala sana aniq — so'rov yuborish mumkin. */
  ready: boolean;
  from: string;
  to: string;
  cmp: IsoRange;
  label: string;
  cmpLabel: string;
  /** API so'rovi uchun tayyor parametrlar. */
  params: { preset: PeriodPreset; from: string; to: string; cmp_from: string; cmp_to: string };
  /** TanStack Query kaliti uchun. */
  key: string;
  setPreset: (p: PeriodPreset) => void;
  setCustom: (from: string, to: string) => void;
};

/**
 * Davr holati URL'da. `prefix` — bitta sahifada ikki mustaqil davr kerak bo'lsa.
 */
export function usePeriod(opts: { defaultPreset?: PeriodPreset; prefix?: string } = {}): Period {
  const { defaultPreset = 'cycle_current', prefix = '' } = opts;
  const closingDay = useClosingDay();
  const [sp, setSp] = useSearchParams();
  const kP = `${prefix}p`;
  const kF = `${prefix}from`;
  const kT = `${prefix}to`;

  const rawP = sp.get(kP) as PeriodPreset | null;
  const preset: PeriodPreset = rawP && ALL.includes(rawP) ? rawP : defaultPreset;
  const cFrom = sp.get(kF) ?? '';
  const cTo = sp.get(kT) ?? '';

  const today = tashkentToday();
  const computed = useMemo(() => {
    if (preset === 'custom') {
      if (!ISO_RE.test(cFrom) || !ISO_RE.test(cTo)) return null;
      return cFrom <= cTo ? { from: cFrom, to: cTo } : { from: cTo, to: cFrom };
    }
    return presetToRange(preset, today, closingDay);
  }, [preset, cFrom, cTo, today, closingDay]);

  const ready = computed != null;
  // Oraliq to'liq bo'lmaganda ham qaytariladigan qiymat bo'sh qolmasin (UI uchun).
  const range = computed ?? presetToRange('today', today, closingDay);
  const cmp = comparisonRange(range, preset, closingDay);

  const update = useCallback(
    (mut: (n: URLSearchParams) => void) => {
      setSp(
        (prev) => {
          const n = new URLSearchParams(prev);
          mut(n);
          return n;
        },
        { replace: true },
      );
    },
    [setSp],
  );

  const setPreset = useCallback(
    (p: PeriodPreset) =>
      update((n) => {
        n.set(kP, p);
        if (p !== 'custom') {
          n.delete(kF);
          n.delete(kT);
        }
      }),
    [update, kP, kF, kT],
  );
  const setCustom = useCallback(
    (from: string, to: string) =>
      update((n) => {
        n.set(kP, 'custom');
        if (from) n.set(kF, from);
        else n.delete(kF);
        if (to) n.set(kT, to);
        else n.delete(kT);
      }),
    [update, kP, kF, kT],
  );

  return {
    preset,
    ready,
    from: range.from,
    to: range.to,
    cmp,
    label: ready ? fmtIsoRange(range) : 'sanalarni tanlang',
    cmpLabel: fmtIsoRange(cmp),
    params: { preset, from: range.from, to: range.to, cmp_from: cmp.from, cmp_to: cmp.to },
    key: `${preset}:${range.from}:${range.to}:${ready ? 1 : 0}`,
    setPreset,
    setCustom,
  };
}

export function PeriodPicker({
  period,
  presets = ALL,
  showCompare = true,
  className,
}: {
  period: Period;
  presets?: PeriodPreset[];
  showCompare?: boolean;
  className?: string;
}) {
  const isCustom = period.preset === 'custom';
  return (
    <div className={cn('flex flex-wrap items-center gap-x-3 gap-y-2', className)}>
      <div
        role="group"
        aria-label="Davr"
        className="bg-muted/40 inline-flex flex-wrap gap-0.5 rounded-lg border p-0.5"
      >
        {presets.map((p) => (
          <button
            key={p}
            type="button"
            onClick={() => period.setPreset(p)}
            aria-pressed={period.preset === p}
            className={cn(
              'h-7 rounded-md px-2.5 text-xs font-medium transition',
              period.preset === p
                ? 'bg-background text-foreground shadow-sm'
                : 'text-muted-foreground hover:text-foreground',
            )}
          >
            {PERIOD_LABELS[p]}
          </button>
        ))}
      </div>
      {isCustom && (
        <div className="inline-flex items-center gap-1.5">
          <Input
            type="date"
            aria-label="Boshlanish sanasi"
            className="h-8 w-[150px]"
            value={period.ready ? period.from : ''}
            onChange={(e) => period.setCustom(e.target.value, period.ready ? period.to : '')}
          />
          <span className="text-muted-foreground text-xs">—</span>
          <Input
            type="date"
            aria-label="Tugash sanasi"
            className="h-8 w-[150px]"
            value={period.ready ? period.to : ''}
            onChange={(e) => period.setCustom(period.ready ? period.from : '', e.target.value)}
          />
        </div>
      )}
      <div className="flex items-center gap-1.5 text-xs">
        <CalendarDays className="text-muted-foreground h-3.5 w-3.5" />
        {period.ready ? (
          <>
            <span className="font-semibold">{period.label}</span>
            {showCompare && (
              <span className="text-muted-foreground">· solishtiruv: {period.cmpLabel}</span>
            )}
          </>
        ) : (
          <span className="text-amber-700 dark:text-amber-400">
            Ikkala sanani tanlang — raqamlar shundan keyin yangilanadi
          </span>
        )}
      </div>
    </div>
  );
}

/** Foiz o'zgarish yozuvi: "↑ 8,4%" / "↓ 3,1%" / "—". */
export function DeltaText({
  value,
  invert = false,
  className,
}: {
  value: number | null | undefined;
  invert?: boolean;
  className?: string;
}) {
  if (value == null || !Number.isFinite(value)) {
    return <span className={cn('text-muted-foreground', className)}>—</span>;
  }
  const up = value >= 0;
  const good = invert ? !up : up;
  return (
    <span
      className={cn(
        'font-medium tabular-nums',
        good ? 'text-emerald-700 dark:text-emerald-400' : 'text-rose-700 dark:text-rose-400',
        className,
      )}
    >
      {up ? '↑' : '↓'} {Math.abs(value).toLocaleString('uz-UZ', { maximumFractionDigits: 1 })}%
    </span>
  );
}

export function pctChange(cur: number, prev: number): number | null {
  if (!prev) return null;
  return Math.round(((cur - prev) / Math.abs(prev)) * 1000) / 10;
}
