import type { ReactNode, SelectHTMLAttributes, InputHTMLAttributes } from 'react';
import { Loader2 } from 'lucide-react';
import {
  Badge,
  Button,
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  cn,
} from '@clary/ui-web';

import { STATUS } from '../lib/format';

export function PageHeader({
  title,
  subtitle,
  actions,
}: {
  title: string;
  subtitle?: ReactNode;
  actions?: ReactNode;
}) {
  return (
    <div className="mb-4 flex flex-wrap items-end justify-between gap-2">
      <div>
        <h1 className="text-2xl font-semibold">{title}</h1>
        {subtitle ? <div className="text-muted-foreground text-sm">{subtitle}</div> : null}
      </div>
      {actions ? <div className="flex flex-wrap items-center gap-2">{actions}</div> : null}
    </div>
  );
}

export function Select({ className, children, ...p }: SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <select
      className={cn(
        'bg-background h-9 rounded-md border px-2 text-sm disabled:opacity-60',
        className,
      )}
      {...p}
    >
      {children}
    </select>
  );
}

export function Field({
  label,
  children,
  className,
  hint,
}: {
  label: string;
  children: ReactNode;
  className?: string;
  hint?: ReactNode;
}) {
  return (
    <label className={cn('flex flex-col gap-1 text-sm', className)}>
      <span className="text-muted-foreground text-xs font-medium">{label}</span>
      {children}
      {hint ? <span className="text-muted-foreground text-[11px]">{hint}</span> : null}
    </label>
  );
}

export function TextInput({ className, ...p }: InputHTMLAttributes<HTMLInputElement>) {
  return (
    <input
      className={cn(
        'bg-background placeholder:text-muted-foreground focus:ring-ring h-9 w-full rounded-md border px-3 text-sm focus:outline-none focus:ring-2 disabled:opacity-60',
        className,
      )}
      {...p}
    />
  );
}

export function NumInput({ className, ...p }: InputHTMLAttributes<HTMLInputElement>) {
  return (
    <TextInput
      inputMode="decimal"
      autoComplete="off"
      className={cn('text-right tabular-nums', className)}
      {...p}
    />
  );
}

export function StatusBadge({ status }: { status: string }) {
  const s = STATUS[status] ?? { label: status, variant: 'secondary' as const };
  return <Badge variant={s.variant}>{s.label}</Badge>;
}

export function Spinner({ className }: { className?: string }) {
  return <Loader2 className={cn('h-4 w-4 animate-spin', className)} />;
}

export function Loading() {
  return (
    <div className="text-muted-foreground flex items-center gap-2 p-4 text-sm">
      <Spinner /> Yuklanmoqda…
    </div>
  );
}

export function Empty({ children }: { children: ReactNode }) {
  return <div className="text-muted-foreground p-6 text-center text-sm">{children}</div>;
}

export function ErrorText({ error }: { error: unknown }) {
  if (!error) return null;
  return (
    <div className="p-4 text-sm text-rose-600">{(error as Error).message ?? String(error)}</div>
  );
}

export function Pager({
  total,
  limit,
  offset,
  onChange,
}: {
  total: number;
  limit: number;
  offset: number;
  onChange: (o: number) => void;
}) {
  if (total <= limit) return null;
  const page = Math.floor(offset / limit) + 1;
  const pages = Math.ceil(total / limit);
  return (
    <div className="flex items-center justify-end gap-2 p-2 text-sm">
      <span className="text-muted-foreground">
        {page}/{pages} · {total} ta
      </span>
      <Button
        size="sm"
        variant="outline"
        disabled={page <= 1}
        onClick={() => onChange(Math.max(0, offset - limit))}
      >
        ←
      </Button>
      <Button
        size="sm"
        variant="outline"
        disabled={page >= pages}
        onClick={() => onChange(offset + limit)}
      >
        →
      </Button>
    </div>
  );
}

export function Modal({
  open,
  onClose,
  title,
  children,
  footer,
  wide,
  className,
}: {
  open: boolean;
  onClose: () => void;
  title: ReactNode;
  children: ReactNode;
  footer?: ReactNode;
  wide?: boolean | 'xl';
  className?: string;
}) {
  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent
        className={cn(
          'max-h-[92vh] overflow-y-auto',
          wide === 'xl' ? 'max-w-6xl' : wide ? 'max-w-3xl' : 'max-w-lg',
          className,
        )}
      >
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
        </DialogHeader>
        {children}
        {footer ? <DialogFooter className="gap-2">{footer}</DialogFooter> : null}
      </DialogContent>
    </Dialog>
  );
}

export function Seg<T extends string>({
  value,
  onChange,
  options,
  className,
}: {
  value: T;
  onChange: (v: T) => void;
  options: Array<{ value: T; label: ReactNode; hidden?: boolean }>;
  className?: string;
}) {
  return (
    <div className={cn('bg-muted inline-flex flex-wrap gap-1 rounded-lg p-1', className)}>
      {options
        .filter((o) => !o.hidden)
        .map((o) => (
          <button
            key={o.value}
            type="button"
            onClick={() => onChange(o.value)}
            className={cn(
              'rounded-md px-3 py-1.5 text-sm transition-colors',
              value === o.value
                ? 'bg-background text-foreground shadow-sm'
                : 'text-muted-foreground hover:text-foreground',
            )}
          >
            {o.label}
          </button>
        ))}
    </div>
  );
}

export function Table({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <div className="overflow-x-auto">
      <table className={cn('w-full text-sm', className)}>{children}</table>
    </div>
  );
}

export function Th({
  children,
  right,
  className,
}: {
  children?: ReactNode;
  right?: boolean;
  className?: string;
}) {
  return (
    <th
      className={cn(
        'text-muted-foreground whitespace-nowrap border-b px-3 py-2 text-xs font-medium uppercase',
        right ? 'text-right' : 'text-left',
        className,
      )}
    >
      {children}
    </th>
  );
}

export function Td({
  children,
  right,
  className,
  colSpan,
  onClick,
}: {
  children?: ReactNode;
  right?: boolean;
  className?: string;
  colSpan?: number;
  onClick?: (e: React.MouseEvent<HTMLTableCellElement>) => void;
}) {
  return (
    <td
      colSpan={colSpan}
      onClick={onClick}
      className={cn('px-3 py-2 align-top', right && 'text-right tabular-nums', className)}
    >
      {children}
    </td>
  );
}

export function Stat({
  label,
  value,
  hint,
  tone,
}: {
  label: string;
  value: ReactNode;
  hint?: ReactNode;
  tone?: 'warn' | 'bad' | 'good';
}) {
  return (
    <div
      className={cn(
        'bg-card rounded-xl border p-4',
        tone === 'warn' && 'border-amber-300 bg-amber-50/60 dark:bg-amber-950/20',
        tone === 'bad' && 'border-rose-300 bg-rose-50/60 dark:bg-rose-950/20',
        tone === 'good' && 'border-emerald-300 bg-emerald-50/60 dark:bg-emerald-950/20',
      )}
    >
      <div className="text-muted-foreground text-xs font-medium uppercase tracking-wide">
        {label}
      </div>
      <div className="mt-1 text-xl font-semibold tabular-nums">{value}</div>
      {hint ? <div className="text-muted-foreground mt-1 text-xs">{hint}</div> : null}
    </div>
  );
}

/** Sabab so'rash (storno va h.k.). null — bekor qilindi. */
export function askReason(msg = 'Sababini yozing'): string | null {
  const r = window.prompt(msg);
  if (r === null) return null;
  const t = r.trim();
  if (t.length < 3) {
    window.alert('Sabab kamida 3 belgi bo‘lsin');
    return null;
  }
  return t;
}
