import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useOutletContext } from 'react-router-dom';
import { toast } from 'sonner';
import { Button, Card, CardContent, Input } from '@clary/ui-web';

import { api, can, fmt } from '../lib/api';

const UNITS = [
  { v: 'pcs', l: 'dona' },
  { v: 'kg', l: 'kg' },
  { v: 'g', l: 'g' },
  { v: 'l', l: 'litr' },
  { v: 'm', l: 'metr' },
  { v: 'box', l: 'quti' },
  { v: 'pack', l: 'pachka' },
];

export function ProductsPage() {
  const { role } = useOutletContext<{ role?: string }>();
  const qc = useQueryClient();
  const [q, setQ] = useState('');
  const [form, setForm] = useState({
    sku: '',
    name: '',
    barcode: '',
    base_unit: 'pcs',
    purchase: '',
    sale: '',
  });
  const list = useQuery({ queryKey: ['products', q], queryFn: () => api.products(q || undefined) });

  const create = useMutation({
    mutationFn: () =>
      api.createProduct({
        sku: form.sku.trim(),
        name: form.name.trim(),
        barcode: form.barcode.trim() || null,
        base_unit: form.base_unit,
        purchase_price: Number(form.purchase) || 0,
        sale_price: Number(form.sale) || 0,
      }),
    onSuccess: () => {
      toast.success('Mahsulot qo‘shildi');
      setForm({ sku: '', name: '', barcode: '', base_unit: 'pcs', purchase: '', sale: '' });
      void qc.invalidateQueries({ queryKey: ['products'] });
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const set =
    (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) =>
      setForm((f) => ({ ...f, [k]: e.target.value }));

  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-semibold">Mahsulotlar</h1>
      {can(role, 'warehouse_manager') && (
        <Card>
          <CardContent className="grid gap-2 p-4 md:grid-cols-6">
            <Input placeholder="SKU *" value={form.sku} onChange={set('sku')} />
            <Input
              placeholder="Nomi *"
              value={form.name}
              onChange={set('name')}
              className="md:col-span-2"
            />
            <Input placeholder="Shtrix-kod" value={form.barcode} onChange={set('barcode')} />
            <select
              className="bg-background h-9 rounded-md border px-2 text-sm"
              value={form.base_unit}
              onChange={set('base_unit')}
            >
              {UNITS.map((u) => (
                <option key={u.v} value={u.v}>
                  {u.l}
                </option>
              ))}
            </select>
            <div className="flex gap-2 md:col-span-6">
              <Input
                placeholder="Kirim narxi"
                inputMode="decimal"
                value={form.purchase}
                onChange={set('purchase')}
              />
              <Input
                placeholder="Sotuv narxi"
                inputMode="decimal"
                value={form.sale}
                onChange={set('sale')}
              />
              <Button
                disabled={!form.sku || !form.name || create.isPending}
                onClick={() => create.mutate()}
              >
                Qo‘shish
              </Button>
            </div>
          </CardContent>
        </Card>
      )}
      <Input
        placeholder="Nomi, SKU yoki shtrix-kod…"
        value={q}
        onChange={(e) => setQ(e.target.value)}
        className="max-w-sm"
      />
      <Card>
        <CardContent className="p-0">
          <table className="w-full text-sm">
            <thead className="text-muted-foreground border-b text-xs uppercase">
              <tr>
                <th className="px-3 py-2 text-left">Mahsulot</th>
                <th className="px-3 py-2 text-right">Kirim narxi</th>
                <th className="px-3 py-2 text-right">Sotuv narxi</th>
                <th className="px-3 py-2 text-right">Jami qoldiq</th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {(list.data ?? []).map((p) => (
                <tr key={p.id} className={p.is_active ? '' : 'opacity-50'}>
                  <td className="px-3 py-2">
                    <div className="font-medium">{p.name}</div>
                    <div className="text-muted-foreground text-xs">
                      {p.sku}
                      {p.barcode ? ` · ${p.barcode}` : ''}
                    </div>
                  </td>
                  <td className="px-3 py-2 text-right tabular-nums">{fmt(p.purchase_price)}</td>
                  <td className="px-3 py-2 text-right tabular-nums">{fmt(p.sale_price)}</td>
                  <td className="px-3 py-2 text-right font-semibold tabular-nums">
                    {fmt(p.stock)} {p.base_unit}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </CardContent>
      </Card>
    </div>
  );
}
