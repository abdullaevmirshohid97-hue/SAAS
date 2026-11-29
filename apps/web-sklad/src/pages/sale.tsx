import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useOutletContext } from 'react-router-dom';
import { toast } from 'sonner';
import { Button, Card, CardContent } from '@clary/ui-web';

import { api, can, fmt } from '../lib/api';
import { LinesEditor, useWarehouses, type Line } from './lines';

/** Sotuv (chakana/ulgurji, MVP): ombordan chiqim + sotuv hujjati bitta tranzaksiyada. */
export function SalePage() {
  const { role } = useOutletContext<{ role?: string }>();
  const qc = useQueryClient();
  const whs = useWarehouses();
  const [warehouse, setWarehouse] = useState('');
  const [lines, setLines] = useState<Line[]>([]);
  const total = lines.reduce((s, l) => s + (Number(l.quantity) || 0) * (Number(l.price) || 0), 0);

  const sell = useMutation({
    mutationFn: () =>
      api.createSale({
        warehouse_id: warehouse,
        lines: lines.map((l) => ({
          product_id: l.product.id,
          quantity: Number(l.quantity),
          unit_price: Number(l.price) || 0,
        })),
      }),
    onSuccess: (r) => {
      toast.success(`Sotuv ${r.order_number} — ${fmt(r.total)} so‘m`);
      setLines([]);
      void qc.invalidateQueries({ queryKey: ['stock'] });
      void qc.invalidateQueries({ queryKey: ['products'] });
    },
    onError: (e: Error) => toast.error(e.message),
  });

  if (!can(role, 'warehouse_operator')) {
    return <p className="text-muted-foreground text-sm">Sotuv uchun operator huquqi kerak.</p>;
  }

  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-semibold">Sotuv</h1>
      <Card>
        <CardContent className="space-y-3 p-4">
          <select
            className="bg-background h-9 w-full max-w-xs rounded-md border px-2 text-sm"
            value={warehouse}
            onChange={(e) => setWarehouse(e.target.value)}
          >
            <option value="">Qaysi ombordan…</option>
            {(whs.data ?? []).map((w) => (
              <option key={w.id} value={w.id}>
                {w.name}
              </option>
            ))}
          </select>
          <LinesEditor
            lines={lines}
            onChange={setLines}
            priceLabel="Narx"
            priceOf={(p) => String(Number(p.sale_price) || '')}
          />
          <div className="flex items-center justify-between border-t pt-3">
            <div className="text-lg font-bold tabular-nums">Jami: {fmt(total)} so‘m</div>
            <Button
              disabled={
                !warehouse ||
                lines.length === 0 ||
                lines.some((l) => !(Number(l.quantity) > 0)) ||
                sell.isPending
              }
              onClick={() => sell.mutate()}
            >
              {sell.isPending ? 'Saqlanmoqda…' : 'Sotish'}
            </Button>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
