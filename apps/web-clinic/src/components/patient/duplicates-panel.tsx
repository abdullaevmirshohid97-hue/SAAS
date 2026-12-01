import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { GitMerge, Loader2 } from 'lucide-react';
import { toast } from 'sonner';
import type { PatientDuplicateGroup } from '@clary/api-client';
import {
  Badge,
  Button,
  Card,
  CardContent,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  cn,
} from '@clary/ui-web';

import { api } from '@/lib/api';

// =============================================================================
// DUBLIKAT KARTALAR (UX reja 6-1) — Bemorlar daftari → "Dublikatlar".
// Avtomatik birlashtirish yo'q: rahbar har guruhda qaysi karta QOLISHINI
// tanlaydi, qolganlari unga birlashtiriladi (tashriflar, cheklar, qarz,
// statsionar, tahlillar — hammasi ko'chadi; karta o'chiriladi).
// =============================================================================

const CONF: Record<PatientDuplicateGroup['confidence'], { label: string; cls: string }> = {
  high: {
    label: 'Katta ehtimol',
    cls: 'border-rose-300 bg-rose-50 text-rose-800 dark:border-rose-900 dark:bg-rose-950/40 dark:text-rose-300',
  },
  medium: {
    label: 'Tekshirish kerak',
    cls: 'border-amber-300 bg-amber-50 text-amber-800 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-300',
  },
  low: { label: 'Ehtimol boshqa odam', cls: 'text-muted-foreground' },
};

const fmt = (n: number) => Math.round(n).toLocaleString('uz-UZ');
const day = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString('uz-UZ') : '—');

export function DuplicatesPanel() {
  const qc = useQueryClient();
  const [conf, setConf] = useState<'all' | PatientDuplicateGroup['confidence']>('high');
  const [pending, setPending] = useState<{ group: PatientDuplicateGroup; keepId: string } | null>(
    null,
  );
  const { data, isLoading, error } = useQuery({
    queryKey: ['patients-duplicates'],
    queryFn: () => api.patients.duplicates(),
    staleTime: 60_000,
  });

  const merge = useMutation({
    mutationFn: async ({ group, keepId }: { group: PatientDuplicateGroup; keepId: string }) => {
      const drops = group.patients.filter((p) => p.id !== keepId);
      for (const d of drops) await api.patients.merge(keepId, d.id);
      return drops.length;
    },
    onSuccess: (n) => {
      toast.success(`${n} ta karta birlashtirildi`);
      setPending(null);
      qc.invalidateQueries({ queryKey: ['patients-duplicates'] });
      qc.invalidateQueries({ queryKey: ['patients-registry'] });
    },
    onError: (e: Error) => toast.error(e.message),
  });

  if (isLoading) return <p className="text-muted-foreground p-4 text-sm">Qidirilmoqda…</p>;
  if (error) return <p className="text-destructive p-4 text-sm">{(error as Error).message}</p>;
  const groups = (data?.groups ?? []).filter((g) => conf === 'all' || g.confidence === conf);
  const counts = (data?.groups ?? []).reduce(
    (a, g) => ({ ...a, [g.confidence]: (a[g.confidence] ?? 0) + 1 }),
    {} as Record<string, number>,
  );

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <span className="text-muted-foreground">
          Ismi bir xil {data?.total_groups ?? 0} guruh topildi. Qaysi karta qolishini tanlang —
          qolganlari unga birlashtiriladi.
        </span>
        <div className="bg-muted/40 inline-flex rounded-lg border p-0.5 text-xs">
          {(['high', 'medium', 'low', 'all'] as const).map((k) => (
            <button
              key={k}
              type="button"
              onClick={() => setConf(k)}
              className={cn(
                'h-7 rounded-md px-2.5 font-medium',
                conf === k ? 'bg-background shadow-sm' : 'text-muted-foreground',
              )}
            >
              {k === 'all' ? 'Hammasi' : CONF[k].label} {k !== 'all' ? `(${counts[k] ?? 0})` : ''}
            </button>
          ))}
        </div>
      </div>

      {groups.length === 0 && (
        <p className="text-muted-foreground rounded-lg border border-dashed p-6 text-center text-sm">
          Bu darajada dublikat yo‘q
        </p>
      )}

      {groups.map((g) => (
        <Card key={g.key}>
          <CardContent className="space-y-2 p-3">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-semibold capitalize">{g.patients[0]?.full_name}</span>
              <span
                className={cn(
                  'rounded-full border px-2 py-0.5 text-[11px] font-medium',
                  CONF[g.confidence].cls,
                )}
              >
                {CONF[g.confidence].label}
              </span>
              <span className="text-muted-foreground text-xs">{g.reason}</span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="text-muted-foreground text-xs">
                  <tr>
                    <th className="px-2 py-1 text-left font-medium">Karta</th>
                    <th className="px-2 py-1 text-left font-medium">Telefon</th>
                    <th className="px-2 py-1 text-left font-medium">Tug‘ilgan</th>
                    <th className="px-2 py-1 text-right font-medium">Tashrif</th>
                    <th className="px-2 py-1 text-left font-medium">Oxirgi</th>
                    <th className="px-2 py-1 text-right font-medium">Qarz</th>
                    <th className="px-2 py-1" />
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {g.patients.map((p, i) => (
                    <tr key={p.id}>
                      <td className="px-2 py-1.5">
                        <Link to={`/patient/${p.id}`} className="hover:underline">
                          {day(p.created_at)} da ochilgan
                        </Link>
                        {i === 0 && (
                          <Badge variant="secondary" className="ml-1.5 text-[10px]">
                            eng faol
                          </Badge>
                        )}
                      </td>
                      <td className="px-2 py-1.5 tabular-nums">{p.phone || '—'}</td>
                      <td className="px-2 py-1.5">{p.dob ? day(p.dob) : '—'}</td>
                      <td className="px-2 py-1.5 text-right tabular-nums">{p.visits}</td>
                      <td className="px-2 py-1.5">{day(p.last_visit_at)}</td>
                      <td className="px-2 py-1.5 text-right tabular-nums">
                        {p.debt_uzs > 0 ? fmt(p.debt_uzs) : '—'}
                      </td>
                      <td className="px-2 py-1.5 text-right">
                        <Button
                          size="sm"
                          variant="outline"
                          className="h-7 gap-1 text-xs"
                          onClick={() => setPending({ group: g, keepId: p.id })}
                        >
                          <GitMerge className="h-3.5 w-3.5" /> Shu qolsin
                        </Button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </CardContent>
        </Card>
      ))}

      <Dialog open={!!pending} onOpenChange={(o) => !o && setPending(null)}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Kartalarni birlashtirish</DialogTitle>
            <DialogDescription>
              {pending
                ? `${pending.group.patients.length - 1} ta karta tanlangan kartaga qo‘shiladi.`
                : ''}
            </DialogDescription>
          </DialogHeader>
          <ul className="text-muted-foreground list-disc space-y-1 pl-5 text-sm">
            <li>
              Tashriflar, cheklar, qarz va depozit, statsionar, tahlillar, retseptlar ko‘chadi.
            </li>
            <li>Bo‘sh maydonlar (telefon, tug‘ilgan sana) boshqa kartadan to‘ldiriladi.</li>
            <li>Ortiqcha kartalar o‘chiriladi. Bu amalni ortga qaytarib bo‘lmaydi.</li>
          </ul>
          <DialogFooter>
            <Button variant="outline" onClick={() => setPending(null)}>
              Bekor qilish
            </Button>
            <Button disabled={merge.isPending} onClick={() => pending && merge.mutate(pending)}>
              {merge.isPending && <Loader2 className="mr-1 h-4 w-4 animate-spin" />}
              Birlashtirish
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
