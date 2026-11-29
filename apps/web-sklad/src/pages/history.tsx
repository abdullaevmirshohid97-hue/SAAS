import { useQuery } from '@tanstack/react-query';
import { Card, CardContent } from '@clary/ui-web';

import { api, fmt } from '../lib/api';

const TYPE: Record<string, { l: string; sign: 1 | -1 }> = {
  opening: { l: 'Boshlang‘ich', sign: 1 },
  receipt: { l: 'Kirim', sign: 1 },
  issue: { l: 'Chiqim', sign: -1 },
  sale: { l: 'Sotuv', sign: -1 },
  transfer_in: { l: 'Ko‘chirish (kirdi)', sign: 1 },
  transfer_out: { l: 'Ko‘chirish (chiqdi)', sign: -1 },
  adjustment: { l: 'Tuzatish +', sign: 1 },
  adjustment_in: { l: 'Inventarizatsiya +', sign: 1 },
  adjustment_out: { l: 'Inventarizatsiya −', sign: -1 },
  return_in: { l: 'Qaytdi', sign: 1 },
  return_out: { l: 'Qaytarildi', sign: -1 },
};

/** Harakatlar tarixi (o'zgarmas ledger) — so'nggi 200 ta. */
export function HistoryPage() {
  const list = useQuery({ queryKey: ['movements'], queryFn: api.movements });
  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-semibold">Harakatlar tarixi</h1>
      <Card>
        <CardContent className="p-0">
          <table className="w-full text-sm">
            <thead className="text-muted-foreground border-b text-xs uppercase">
              <tr>
                <th className="px-3 py-2 text-left">Vaqt</th>
                <th className="px-3 py-2 text-left">Turi</th>
                <th className="px-3 py-2 text-left">Mahsulot</th>
                <th className="px-3 py-2 text-left">Ombor</th>
                <th className="px-3 py-2 text-right">Miqdor</th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {(list.data ?? []).map((m) => {
                const t = TYPE[m.movement_type] ?? { l: m.movement_type, sign: 1 as const };
                return (
                  <tr key={m.id}>
                    <td className="text-muted-foreground px-3 py-2 text-xs">
                      {new Date(m.occurred_at).toLocaleString('uz-UZ')}
                    </td>
                    <td className="px-3 py-2">{t.l}</td>
                    <td className="px-3 py-2">
                      {m.product_name}{' '}
                      <span className="text-muted-foreground text-xs">{m.sku}</span>
                      {m.note ? (
                        <div className="text-muted-foreground text-xs">{m.note}</div>
                      ) : null}
                    </td>
                    <td className="px-3 py-2">{m.warehouse_name}</td>
                    <td
                      className={`px-3 py-2 text-right font-semibold tabular-nums ${t.sign < 0 ? 'text-rose-600' : 'text-emerald-600'}`}
                    >
                      {t.sign < 0 ? '−' : '+'}
                      {fmt(m.quantity)}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </CardContent>
      </Card>
    </div>
  );
}
