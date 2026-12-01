import { describe, expect, it } from 'vitest';

import type { SupabaseService } from '../../common/services/supabase.service';
import { EXPORT_MAX_ROWS, JournalService, matchJournalStatus } from './journal.module';

// Soxta Supabase: jadval bo'yicha ma'lumot, .range()/.limit() haqiqatan kesadi —
// sahifalab o'qish (fetchAllRows) va "kesildi" belgisi shu bilan tekshiriladi.
function fakeDb(tables: Record<string, unknown[]>) {
  const builder = (name: string) => {
    let start = 0;
    let end = Number.POSITIVE_INFINITY;
    const proxy: unknown = new Proxy(
      {},
      {
        get(_t, prop: string) {
          if (prop === 'then') {
            const all = tables[name] ?? [];
            const data = all.slice(start, Number.isFinite(end) ? end + 1 : undefined);
            return (ok: (v: unknown) => unknown, fail: (e: unknown) => unknown) =>
              Promise.resolve({ data, error: null }).then(ok, fail);
          }
          if (prop === 'range')
            return (a: number, b: number) => {
              start = a;
              end = b;
              return proxy;
            };
          if (prop === 'limit')
            return (n: number) => {
              start = 0;
              end = n - 1;
              return proxy;
            };
          return () => proxy;
        },
      },
    );
    return proxy;
  };
  const admin = { from: builder, rpc: async () => ({ data: [], error: null }) };
  return new JournalService({ admin: () => admin } as unknown as SupabaseService);
}

const tx = (i: number, over: Record<string, unknown> = {}) => ({
  id: `00000000-0000-4000-8000-${String(i).padStart(12, '0')}`,
  created_at: new Date(Date.UTC(2026, 10, 1) + i * 60_000).toISOString(),
  amount_uzs: 100_000,
  kind: 'payment',
  payment_method: 'cash',
  is_void: false,
  notes: null,
  appointment_id: null,
  stay_id: null,
  lab_order_id: null,
  diagnostic_order_id: null,
  shift_id: null,
  patient: { id: `p${i}`, full_name: `Bemor ${i}`, phone: null },
  cashier: null,
  doctor: { full_name: 'Karimova' },
  appointment: null,
  items: [{ service_name_snapshot: 'УЗИ общий', quantity: 1, final_amount_uzs: 100_000 }],
  ...over,
});

const base = {
  from: '2026-11-01T00:00:00Z',
  to: '2026-11-30T23:59:59Z',
  source: 'transactions' as const,
  amount_tolerance: 0,
  include_void: true,
  register: 'reception' as const,
};

describe('Jurnal eksporti', () => {
  it('holat filtri jadvaldagi bilan bir xil', () => {
    expect(matchJournalStatus('partial', 'pending')).toBe(true);
    expect(matchJournalStatus('pending', 'pending')).toBe(true);
    expect(matchJournalStatus('debt', 'paid')).toBe(false);
    expect(matchJournalStatus('refund', 'all')).toBe(true);
  });

  it('lenta 500 ta bilan cheklanadi, eksport esa davrdagi hammasini oladi', async () => {
    const rows = Array.from({ length: 1200 }, (_, i) => tx(i));
    const svc = fakeDb({ transactions: rows });
    const feed = await svc.feed('c', { ...base, limit: 500 });
    expect(feed).toHaveLength(500);

    const exp = await svc.exportRows('c', { ...base, status: 'all' });
    expect(exp.items).toHaveLength(1200);
    expect(exp.truncated).toBe(false);
    // yangisi birinchi
    expect(exp.items[0]!.patient_name).toBe('Bemor 1199');
  });

  it('holat va qidiruv serverda qo‘llanadi (UZI → faqat UZI cheklari)', async () => {
    const rows = [
      tx(1),
      tx(2, { amount_uzs: 0, payment_method: 'debt' }),
      tx(3, {
        items: [{ service_name_snapshot: 'EKG', quantity: 1, final_amount_uzs: 50_000 }],
      }),
    ];
    const svc = fakeDb({ transactions: rows });
    const debt = await svc.exportRows('c', { ...base, status: 'debt' });
    expect(debt.items.map((r) => r.patient_name)).toEqual(['Bemor 2']);

    const uzi = await svc.exportRows('c', { ...base, status: 'all', search: 'uzi' });
    expect(uzi.items.map((r) => r.patient_name).sort()).toEqual(['Bemor 1', 'Bemor 2']);
  });

  it('chegaradan oshsa truncated — ma’lumot jimgina kesilmaydi', async () => {
    const rows = Array.from({ length: EXPORT_MAX_ROWS + 5 }, (_, i) => tx(i));
    const svc = fakeDb({ transactions: rows });
    const exp = await svc.exportRows('c', { ...base, status: 'all' });
    expect(exp.items).toHaveLength(EXPORT_MAX_ROWS);
    expect(exp.truncated).toBe(true);
  });
});
