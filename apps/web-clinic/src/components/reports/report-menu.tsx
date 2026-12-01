import { Fragment, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ChevronDown, Download, FileSpreadsheet, FileText, Loader2 } from 'lucide-react';
import {
  Button,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@clary/ui-web';
import { toast } from 'sonner';

import { api } from '@/lib/api';
import type { ReportFormat } from '@/lib/reports/model';

export type ReportAction = {
  /** Hisobot turi (menyuda bir nechta bo'lsa — guruh sarlavhasi) */
  label?: string;
  hint?: string;
  /** Hisobotni yasab yuklab beradi; qaytgan matn — muvaffaqiyat xabari */
  run: (format: ReportFormat) => Promise<string | void>;
};

/** Hisobot sarlavhasi uchun: klinika nomi va kim tayyorlagani */
export function useReportMeta(): { clinic: string; author: string | null } {
  const me = useQuery({
    queryKey: ['auth', 'me'],
    queryFn: () =>
      api.get<{ full_name?: string | null; clinic?: { name?: string } | null }>('/api/v1/auth/me'),
    staleTime: 5 * 60_000,
  });
  return {
    clinic: me.data?.clinic?.name?.trim() || 'Klinika',
    author: me.data?.full_name?.trim() || null,
  };
}

/** "Yuklab olish ▾" — Excel / PDF (bir yoki bir nechta hisobot turi). */
export function ReportMenu({
  actions,
  label = 'Yuklab olish',
  title,
  disabled,
  size = 'sm',
  variant = 'outline',
  className,
}: {
  actions: ReportAction[];
  label?: string;
  title?: string;
  disabled?: boolean;
  size?: 'sm' | 'default';
  variant?: 'outline' | 'default' | 'ghost';
  className?: string;
}) {
  const [busy, setBusy] = useState(false);

  const go = async (a: ReportAction, f: ReportFormat) => {
    setBusy(true);
    const id = toast.loading(f === 'xlsx' ? 'Excel tayyorlanmoqda…' : 'PDF tayyorlanmoqda…');
    try {
      const msg = await a.run(f);
      toast.success(msg || 'Hisobot yuklab olindi', { id });
    } catch (e) {
      const err = e as { message?: string; error?: string };
      toast.error(err?.message || 'Hisobotni tayyorlab bo‘lmadi', { id });
    } finally {
      setBusy(false);
    }
  };

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant={variant}
          size={size}
          disabled={disabled || busy}
          className={className}
          title={title}
        >
          {busy ? (
            <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />
          ) : (
            <Download className="mr-1.5 h-4 w-4" />
          )}
          {label}
          <ChevronDown className="ml-1 h-3.5 w-3.5 opacity-60" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="min-w-[15rem]">
        {actions.map((a, i) => (
          <Fragment key={a.label ?? i}>
            {i > 0 && <DropdownMenuSeparator />}
            {(a.label || a.hint) && (
              <DropdownMenuLabel>
                {a.label}
                {a.hint && (
                  <span className="text-muted-foreground block text-[11px] font-normal">
                    {a.hint}
                  </span>
                )}
              </DropdownMenuLabel>
            )}
            <DropdownMenuItem onSelect={() => void go(a, 'xlsx')}>
              <FileSpreadsheet className="h-4 w-4 text-emerald-600" />
              Excel (.xlsx)
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={() => void go(a, 'pdf')}>
              <FileText className="h-4 w-4 text-rose-600" />
              PDF
            </DropdownMenuItem>
          </Fragment>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
