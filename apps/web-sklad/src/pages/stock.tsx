import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Card, CardContent, Input } from '@clary/ui-web';

import { api, fmt } from '../lib/api';

/** Qoldiq — ombor × mahsulot (stock_balances: kirim − chiqim). */
export function StockPage() {
  const [warehouse, setWarehouse] = useState('');
  const [q, setQ] = useState('');
  const whs = useQuery({ queryKey: ['warehouses'], queryFn: api.warehouses });
  const stock = useQuery({
    queryKey: ['stock', warehouse],
    queryFn: () => api.stock(warehouse || undefined),
  });

  const rows = useMemo(() => {
    const t = q.trim().toLowerCase();
    return (stock.data ?? []).filter(
      (r) => !t || r.product_name.toLowerCase().includes(t) || r.sku.toLowerCase().includes(t),
    );
  }, [stock.data, q]);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <h1 className="text-2xl font-semibold">Qoldiq</h1>
        <div className="flex gap-2">
          <select
            className="bg-background h-9 rounded-md border px-2 text-sm"
            value={warehouse}
            onChange={(e) => setWarehouse(e.target.value)}
          >
            <option value="">Barcha omborlar</option>
            {(whs.data ?? []).map((w) => (
              <option key={w.id} value={w.id}>
                {w.name}
              </option>
            ))}
          </select>
          <Input
            placeholder="Qidirish…"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            className="h-9 w-48"
          />
        </div>
      </div>
      <Card>
        <CardContent className="p-0">
          {stock.isLoading ? (
            <p className="text-muted-foreground p-4 text-sm">Yuklanmoqda…</p>
          ) : rows.length === 0 ? (
            <p className="text-muted-foreground p-4 text-sm">
              Qoldiq yo‘q. Avval “Mahsulotlar” va “Omborlar”, keyin “Kirim / chiqim” orqali kirim
              qiling.
            </p>
          ) : (
            <table className="w-full text-sm">
              <thead className="text-muted-foreground border-b text-xs uppercase">
                <tr>
                  <th className="px-3 py-2 text-left">Mahsulot</th>
                  <th className="px-3 py-2 text-left">Ombor</th>
                  <th className="px-3 py-2 text-right">Qoldiq</th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {rows.map((r) => (
                  <tr key={`${r.warehouse_id}:${r.product_id}`}>
                    <td className="px-3 py-2">
                      <div className="font-medium">{r.product_name}</div>
                      <div className="text-muted-foreground text-xs">{r.sku}</div>
                    </td>
                    <td className="px-3 py-2">{r.warehouse_name}</td>
                    <td
                      className={`px-3 py-2 text-right font-semibold tabular-nums ${Number(r.quantity) < 0 ? 'text-rose-600' : ''}`}
                    >
                      {fmt(r.quantity)} {r.base_unit}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
