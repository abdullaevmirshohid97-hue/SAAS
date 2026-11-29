import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Trash2 } from 'lucide-react';
import { Button, Input } from '@clary/ui-web';

import { api, fmt, type Product } from '../lib/api';

export type Line = { product: Product; quantity: string; price: string };

/**
 * Hujjat qatorlari: mahsulotni nom/SKU/shtrix-kod bilan topib qo'shish
 * (skaner Enter bosadi — birinchi mos mahsulot qo'shiladi), miqdor va narx.
 */
export function LinesEditor({
  lines,
  onChange,
  priceLabel,
  priceOf,
}: {
  lines: Line[];
  onChange: (l: Line[]) => void;
  priceLabel?: string;
  priceOf?: (p: Product) => string;
}) {
  const [q, setQ] = useState('');
  const found = useQuery({
    queryKey: ['products', q],
    queryFn: () => api.products(q),
    enabled: q.trim().length >= 1,
  });

  const add = (p: Product) => {
    if (lines.some((l) => l.product.id === p.id)) return;
    onChange([...lines, { product: p, quantity: '1', price: priceOf ? priceOf(p) : '' }]);
    setQ('');
  };
  const upd = (i: number, k: 'quantity' | 'price', v: string) =>
    onChange(lines.map((l, j) => (j === i ? { ...l, [k]: v } : l)));

  return (
    <div className="space-y-2">
      <div className="relative">
        <Input
          placeholder="Mahsulot: nomi, SKU yoki shtrix-kod (skaner)…"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && found.data?.[0]) {
              e.preventDefault();
              add(found.data[0]);
            }
          }}
        />
        {q && (found.data?.length ?? 0) > 0 && (
          <div className="bg-background absolute z-10 mt-1 max-h-60 w-full overflow-auto rounded-md border shadow">
            {found.data!.slice(0, 20).map((p) => (
              <button
                key={p.id}
                type="button"
                className="hover:bg-muted flex w-full justify-between px-3 py-1.5 text-left text-sm"
                onClick={() => add(p)}
              >
                <span>
                  {p.name} <span className="text-muted-foreground text-xs">{p.sku}</span>
                </span>
                <span className="text-muted-foreground text-xs">qoldiq {fmt(p.stock)}</span>
              </button>
            ))}
          </div>
        )}
      </div>
      {lines.length > 0 && (
        <table className="w-full text-sm">
          <thead className="text-muted-foreground text-xs">
            <tr>
              <th className="py-1 text-left">Mahsulot</th>
              <th className="w-28 py-1 text-right">Miqdor</th>
              {priceLabel && <th className="w-36 py-1 text-right">{priceLabel}</th>}
              <th className="w-8" />
            </tr>
          </thead>
          <tbody>
            {lines.map((l, i) => (
              <tr key={l.product.id} className="border-t">
                <td className="py-1">
                  {l.product.name}{' '}
                  <span className="text-muted-foreground text-xs">{l.product.base_unit}</span>
                </td>
                <td className="py-1">
                  <Input
                    inputMode="decimal"
                    value={l.quantity}
                    onChange={(e) => upd(i, 'quantity', e.target.value)}
                    className="h-8 text-right"
                  />
                </td>
                {priceLabel && (
                  <td className="py-1 pl-2">
                    <Input
                      inputMode="decimal"
                      value={l.price}
                      onChange={(e) => upd(i, 'price', e.target.value)}
                      className="h-8 text-right"
                    />
                  </td>
                )}
                <td className="py-1 text-right">
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => onChange(lines.filter((_, j) => j !== i))}
                  >
                    <Trash2 className="h-4 w-4" />
                  </Button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}

export function useWarehouses() {
  return useQuery({ queryKey: ['warehouses'], queryFn: api.warehouses });
}
