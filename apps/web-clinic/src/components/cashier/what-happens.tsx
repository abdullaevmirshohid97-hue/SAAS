import type { ReactNode } from 'react';
import { cn } from '@clary/ui-web';

// =============================================================================
// "TASDIQLASANGIZ NIMA BO'LADI" (UX reja 3-4)
// =============================================================================
// Har pul amali oldidan: qaysi qoldiq qanchadan qanchaga o'zgaradi, foydaga
// ta'siri, jurnalga nima yoziladi va qanday bekor qilinadi. Kassir "bu tugma
// nima qiladi?" deb taxmin qilmasin.
// =============================================================================

const fmt = (n: number) => Math.round(Number(n ?? 0)).toLocaleString('uz-UZ');

export type BalanceChange = { label: string; before: number; after: number };

export function WhatHappens({
  changes,
  notes,
  className,
}: {
  changes: BalanceChange[];
  notes: ReactNode[];
  className?: string;
}) {
  return (
    <section
      aria-label="Nima bo‘ladi"
      className={cn('border-primary/25 bg-primary/5 rounded-lg border p-3 text-sm', className)}
    >
      <div className="text-primary mb-2 text-xs font-semibold">Tasdiqlasangiz nima bo‘ladi</div>
      {changes.length > 0 && (
        <div className="grid grid-cols-[minmax(0,1fr)_auto_auto_auto] items-baseline gap-x-3 gap-y-1 tabular-nums">
          {changes.map((c) => {
            const d = c.after - c.before;
            return (
              <div key={c.label} className="contents">
                <span className="text-muted-foreground">{c.label}</span>
                <span>{fmt(c.before)}</span>
                <span className="text-muted-foreground">→</span>
                <span
                  className={cn(
                    'font-semibold',
                    d > 0 && 'text-emerald-700 dark:text-emerald-400',
                    d < 0 && 'text-rose-700 dark:text-rose-400',
                  )}
                >
                  {fmt(c.after)}
                </span>
              </div>
            );
          })}
        </div>
      )}
      {notes.length > 0 && (
        <ul className="text-muted-foreground mt-2 list-disc space-y-0.5 pl-4 text-xs">
          {notes.map((n, i) => (
            <li key={i}>{n}</li>
          ))}
        </ul>
      )}
    </section>
  );
}
