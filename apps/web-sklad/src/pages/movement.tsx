import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useOutletContext } from 'react-router-dom';
import { toast } from 'sonner';
import { Button, Card, CardContent, Input } from '@clary/ui-web';

import { api, can, type MovementKind } from '../lib/api';
import { LinesEditor, useWarehouses, type Line } from './lines';

const KINDS: Array<{ k: MovementKind; label: string; min: string }> = [
  { k: 'receipt', label: 'Kirim', min: 'warehouse_operator' },
  { k: 'issue', label: 'Chiqim', min: 'warehouse_operator' },
  { k: 'transfer', label: 'Ko‘chirish', min: 'warehouse_operator' },
  { k: 'adjustment_in', label: 'Inventarizatsiya +', min: 'warehouse_manager' },
  { k: 'adjustment_out', label: 'Inventarizatsiya −', min: 'warehouse_manager' },
];

/** Kirim / chiqim / ko'chirish / inventarizatsiya — bitta hujjat, bitta tranzaksiya. */
export function MovementPage() {
  const { role } = useOutletContext<{ role?: string }>();
  const qc = useQueryClient();
  const whs = useWarehouses();
  const [kind, setKind] = useState<MovementKind>('receipt');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [note, setNote] = useState('');
  const [lines, setLines] = useState<Line[]>([]);

  const save = useMutation({
    mutationFn: () =>
      api.createMovement({
        kind,
        warehouse_id: from,
        to_warehouse_id: kind === 'transfer' ? to : undefined,
        note: note.trim() || undefined,
        lines: lines.map((l) => ({
          product_id: l.product.id,
          quantity: Number(l.quantity),
          unit_cost: kind === 'receipt' ? Number(l.price) || 0 : undefined,
        })),
      }),
    onSuccess: () => {
      toast.success('Hujjat saqlandi');
      setLines([]);
      setNote('');
      void qc.invalidateQueries({ queryKey: ['stock'] });
      void qc.invalidateQueries({ queryKey: ['products'] });
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const invalid =
    !from ||
    lines.length === 0 ||
    lines.some((l) => !(Number(l.quantity) > 0)) ||
    (kind === 'transfer' && (!to || to === from));

  if (!can(role, 'warehouse_operator')) {
    return <p className="text-muted-foreground text-sm">Bu bo‘lim uchun operator huquqi kerak.</p>;
  }

  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-semibold">Kirim / chiqim</h1>
      <div className="flex flex-wrap gap-1.5">
        {KINDS.filter((k) => can(role, k.min)).map((k) => (
          <Button
            key={k.k}
            size="sm"
            variant={kind === k.k ? 'default' : 'outline'}
            onClick={() => setKind(k.k)}
          >
            {k.label}
          </Button>
        ))}
      </div>
      <Card>
        <CardContent className="space-y-3 p-4">
          <div className="grid gap-2 md:grid-cols-3">
            <select
              className="bg-background h-9 rounded-md border px-2 text-sm"
              value={from}
              onChange={(e) => setFrom(e.target.value)}
            >
              <option value="">{kind === 'transfer' ? 'Qaysi ombordan…' : 'Ombor…'}</option>
              {(whs.data ?? []).map((w) => (
                <option key={w.id} value={w.id}>
                  {w.name}
                </option>
              ))}
            </select>
            {kind === 'transfer' && (
              <select
                className="bg-background h-9 rounded-md border px-2 text-sm"
                value={to}
                onChange={(e) => setTo(e.target.value)}
              >
                <option value="">Qaysi omborga…</option>
                {(whs.data ?? [])
                  .filter((w) => w.id !== from)
                  .map((w) => (
                    <option key={w.id} value={w.id}>
                      {w.name}
                    </option>
                  ))}
              </select>
            )}
            <Input
              placeholder="Izoh (yetkazib beruvchi, sabab…)"
              value={note}
              onChange={(e) => setNote(e.target.value)}
            />
          </div>
          <LinesEditor
            lines={lines}
            onChange={setLines}
            priceLabel={kind === 'receipt' ? 'Kirim narxi' : undefined}
            priceOf={(p) => String(Number(p.purchase_price) || '')}
          />
          <div className="flex justify-end">
            <Button disabled={invalid || save.isPending} onClick={() => save.mutate()}>
              {save.isPending ? 'Saqlanmoqda…' : 'Saqlash'}
            </Button>
          </div>
        </CardContent>
      </Card>
      <p className="text-muted-foreground text-xs">
        Chiqim qoldiqdan oshsa hujjat butunlay rad etiladi. Saqlangan harakat o‘zgarmaydi — xato
        bo‘lsa teskari hujjat (masalan inventarizatsiya) bilan tuzatiladi.
      </p>
    </div>
  );
}
