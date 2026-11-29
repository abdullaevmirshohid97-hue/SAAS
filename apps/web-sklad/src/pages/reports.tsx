import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { FileDown, Printer } from 'lucide-react';
import { Badge, Button, Card, CardContent, cn } from '@clary/ui-web';

import { Empty, Field, Loading, PageHeader, Seg, Select, Table, Td, Th } from '../components/ui';
import { http, type Row } from '../lib/api';
import { useApp, useWarehouses } from '../lib/ctx';
import { exportXlsx } from '../lib/excel';
import { fmt, PAY_KIND, qty, today, unit } from '../lib/format';
import { usePrint } from '../lib/print/use-print';

type Tab = 'sales' | 'turnover' | 'cash' | 'abc';

/** Hisobotlar: sotuv/foyda, oborot vedomost, kassa, ABC/XYZ. Tushum va tannarx jurnaldan. */
export default function ReportsPage() {
  const { can } = useApp();
  const [tab, setTab] = useState<Tab>('sales');
  const [from, setFrom] = useState(`${today().slice(0, 7)}-01`);
  const [to, setTo] = useState(today());
  const [warehouse, setWarehouse] = useState('');
  const whs = useWarehouses(true);
  return (
    <div className="space-y-3">
      <PageHeader
        title="Hisobotlar"
        actions={
          <Seg
            value={tab}
            onChange={setTab}
            options={[
              { value: 'sales', label: 'Sotuv va foyda' },
              { value: 'turnover', label: 'Oborot vedomost' },
              { value: 'cash', label: 'Kassa', hidden: !can('cash.view') },
              { value: 'abc', label: 'ABC / XYZ' },
            ]}
          />
        }
      />
      {tab !== 'abc' && (
        <Card>
          <CardContent className="flex flex-wrap items-end gap-2 p-3">
            <Field label="Dan">
              <input
                type="date"
                value={from}
                onChange={(e) => setFrom(e.target.value)}
                className="bg-background h-9 rounded-md border px-2 text-sm"
              />
            </Field>
            <Field label="Gacha">
              <input
                type="date"
                value={to}
                onChange={(e) => setTo(e.target.value)}
                className="bg-background h-9 rounded-md border px-2 text-sm"
              />
            </Field>
            {tab !== 'cash' && (
              <Field label="Ombor">
                <Select value={warehouse} onChange={(e) => setWarehouse(e.target.value)}>
                  <option value="">Hammasi</option>
                  {whs.list.map((w) => (
                    <option key={w.id} value={w.id}>
                      {w.name}
                    </option>
                  ))}
                </Select>
              </Field>
            )}
          </CardContent>
        </Card>
      )}
      {tab === 'sales' && <SalesReport from={from} to={to} warehouse={warehouse} />}
      {tab === 'turnover' && <Turnover from={from} to={to} warehouse={warehouse} />}
      {tab === 'cash' && <CashReport from={from} to={to} />}
      {tab === 'abc' && <Abc />}
    </div>
  );
}

const GROUPS = [
  { value: 'day', label: 'Kunlar' },
  { value: 'month', label: 'Oylar' },
  { value: 'product', label: 'Mahsulot' },
  { value: 'category', label: 'Kategoriya' },
  { value: 'customer', label: 'Xaridor' },
  { value: 'user', label: 'Sotuvchi' },
  { value: 'warehouse', label: 'Ombor' },
] as const;

function SalesReport({ from, to, warehouse }: { from: string; to: string; warehouse: string }) {
  const print = usePrint();
  const [group, setGroup] = useState<(typeof GROUPS)[number]['value']>('day');
  const r = useQuery({
    queryKey: ['report-sales', from, to, warehouse, group],
    queryFn: () =>
      http.get<{ items: Row[]; totals: Row }>('/reports/sales', {
        from,
        to,
        warehouse_id: warehouse,
        group,
      }),
  });
  const items = r.data?.items ?? [];
  const profit = items[0]?.profit !== undefined;
  const cols = [
    'Nomi',
    'Miqdor',
    'Cheklar',
    'Tushum',
    ...(profit ? ['Tannarx', 'Foyda', 'Marja %'] : []),
  ];
  const rows = items.map((i) => [
    i.label,
    i.qty,
    i.docs,
    i.revenue,
    ...(profit ? [i.cogs, i.profit, i.margin] : []),
  ]);
  return (
    <Card>
      <CardContent className="p-0">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b p-2">
          <Seg value={group} onChange={setGroup} options={GROUPS.map((g) => ({ ...g }))} />
          <span className="flex gap-1">
            <Button
              size="sm"
              variant="ghost"
              disabled={!items.length}
              onClick={() =>
                void exportXlsx(
                  `sotuv-${from}-${to}.xlsx`,
                  rows.map((x) => Object.fromEntries(cols.map((c, i) => [c, x[i]]))),
                )
              }
            >
              <FileDown className="h-4 w-4" /> Excel
            </Button>
            <Button
              size="sm"
              variant="ghost"
              disabled={!items.length}
              onClick={() =>
                void print.table(
                  `Sotuv hisoboti ${from} — ${to}`,
                  cols,
                  rows as Array<Array<string | number>>,
                )
              }
            >
              <Printer className="h-4 w-4" />
            </Button>
          </span>
        </div>
        {r.isLoading ? (
          <Loading />
        ) : !items.length ? (
          <Empty>Bu davrda sotuv yo‘q</Empty>
        ) : (
          <Table>
            <thead>
              <tr>
                <Th>{GROUPS.find((g) => g.value === group)?.label}</Th>
                <Th right>Miqdor</Th>
                <Th right>Cheklar</Th>
                <Th right>Vozvrat</Th>
                <Th right>Tushum</Th>
                {profit && <Th right>Tannarx</Th>}
                {profit && <Th right>Foyda</Th>}
                {profit && <Th right>Marja</Th>}
              </tr>
            </thead>
            <tbody className="divide-y">
              {items.map((i) => (
                <tr key={i.key}>
                  <Td>{i.label}</Td>
                  <Td right>{qty(i.qty)}</Td>
                  <Td right>{i.docs}</Td>
                  <Td right>{i.returns ? fmt(i.returns) : ''}</Td>
                  <Td right className="font-medium">
                    {fmt(i.revenue)}
                  </Td>
                  {profit && <Td right>{fmt(i.cogs)}</Td>}
                  {profit && (
                    <Td right className={cn('font-semibold', i.profit < 0 && 'text-rose-600')}>
                      {fmt(i.profit)}
                    </Td>
                  )}
                  {profit && <Td right>{fmt(i.margin)}%</Td>}
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr className="border-t font-semibold">
                <Td>Jami</Td>
                <Td right>{qty(r.data?.totals.qty)}</Td>
                <Td right>{r.data?.totals.docs}</Td>
                <Td right>{fmt(r.data?.totals.returns)}</Td>
                <Td right>{fmt(r.data?.totals.revenue)}</Td>
                {profit && <Td right>{fmt(r.data?.totals.cogs)}</Td>}
                {profit && <Td right>{fmt(r.data?.totals.profit)}</Td>}
                {profit && <Td right>{fmt(r.data?.totals.margin)}%</Td>}
              </tr>
            </tfoot>
          </Table>
        )}
      </CardContent>
    </Card>
  );
}

function Turnover({ from, to, warehouse }: { from: string; to: string; warehouse: string }) {
  const { can } = useApp();
  const print = usePrint();
  const r = useQuery({
    queryKey: ['report-turnover', from, to, warehouse],
    queryFn: () =>
      http.get<{ items: Row[]; totals: Row }>('/reports/turnover', {
        from,
        to,
        warehouse_id: warehouse,
      }),
  });
  const items = r.data?.items ?? [];
  const val = can('stock.value');
  const cols = [
    'Mahsulot',
    'SKU',
    'Boshi',
    'Kirim',
    'Chiqim',
    'Oxiri',
    ...(val ? ['Boshi summa', 'Kirim summa', 'Chiqim summa', 'Oxiri summa'] : []),
  ];
  const rows = items.map((i) => [
    i.product_name,
    i.sku,
    Number(i.open_qty),
    Number(i.in_qty),
    Number(i.out_qty),
    Number(i.close_qty),
    ...(val
      ? [Number(i.open_value), Number(i.in_value), Number(i.out_value), Number(i.close_value)]
      : []),
  ]);
  return (
    <Card>
      <CardContent className="p-0">
        <div className="flex justify-end gap-1 border-b p-2">
          <Button
            size="sm"
            variant="ghost"
            disabled={!items.length}
            onClick={() =>
              void exportXlsx(
                `oborot-${from}-${to}.xlsx`,
                rows.map((x) => Object.fromEntries(cols.map((c, i) => [c, x[i]]))),
              )
            }
          >
            <FileDown className="h-4 w-4" /> Excel
          </Button>
          <Button
            size="sm"
            variant="ghost"
            disabled={!items.length}
            onClick={() =>
              void print.table(
                `Oborot vedomost ${from} — ${to}`,
                cols,
                rows as Array<Array<string | number>>,
              )
            }
          >
            <Printer className="h-4 w-4" />
          </Button>
        </div>
        {r.isLoading ? (
          <Loading />
        ) : !items.length ? (
          <Empty>Harakat yo‘q</Empty>
        ) : (
          <Table>
            <thead>
              <tr>
                <Th>Mahsulot</Th>
                <Th right>Davr boshi</Th>
                <Th right>Kirim</Th>
                <Th right>Chiqim</Th>
                <Th right>Davr oxiri</Th>
                {val && <Th right>Oxiri (summa)</Th>}
              </tr>
            </thead>
            <tbody className="divide-y">
              {items.map((i) => (
                <tr key={i.product_id}>
                  <Td>
                    {i.product_name}
                    <div className="text-muted-foreground text-xs">
                      {i.sku} · {unit(i.base_unit)}
                    </div>
                  </Td>
                  <Td right>{qty(i.open_qty)}</Td>
                  <Td right className="text-emerald-600">
                    +{qty(i.in_qty)}
                    {val && <div className="text-muted-foreground text-xs">{fmt(i.in_value)}</div>}
                  </Td>
                  <Td right className="text-rose-600">
                    −{qty(i.out_qty)}
                    {val && <div className="text-muted-foreground text-xs">{fmt(i.out_value)}</div>}
                  </Td>
                  <Td right className="font-semibold">
                    {qty(i.close_qty)}
                  </Td>
                  {val && <Td right>{fmt(i.close_value)}</Td>}
                </tr>
              ))}
            </tbody>
            {val && (
              <tfoot>
                <tr className="border-t font-semibold">
                  <Td>Jami summa</Td>
                  <Td right>{fmt(r.data?.totals.open_value)}</Td>
                  <Td right>{fmt(r.data?.totals.in_value)}</Td>
                  <Td right>{fmt(r.data?.totals.out_value)}</Td>
                  <Td />
                  <Td right>{fmt(r.data?.totals.close_value)}</Td>
                </tr>
              </tfoot>
            )}
          </Table>
        )}
      </CardContent>
    </Card>
  );
}

function CashReport({ from, to }: { from: string; to: string }) {
  const r = useQuery({
    queryKey: ['report-cash', from, to],
    queryFn: () => http.get<{ accounts: Row[]; by_kind: Row[] }>('/reports/cash', { from, to }),
  });
  if (r.isLoading) return <Loading />;
  return (
    <div className="grid gap-3 lg:grid-cols-2">
      <Card>
        <CardContent className="p-0">
          <Table>
            <thead>
              <tr>
                <Th>Hisob</Th>
                <Th right>Boshi</Th>
                <Th right>Kirim</Th>
                <Th right>Chiqim</Th>
                <Th right>Oxiri</Th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {(r.data?.accounts ?? []).map((a) => (
                <tr key={a.id}>
                  <Td>
                    {a.name} <span className="text-muted-foreground text-xs">{a.currency}</span>
                  </Td>
                  <Td right>{fmt(a.opening)}</Td>
                  <Td right className="text-emerald-600">
                    {fmt(a.income)}
                  </Td>
                  <Td right className="text-rose-600">
                    {fmt(a.expense)}
                  </Td>
                  <Td right className="font-semibold">
                    {fmt(a.closing)}
                  </Td>
                </tr>
              ))}
            </tbody>
          </Table>
        </CardContent>
      </Card>
      <Card>
        <CardContent className="p-0">
          <Table>
            <thead>
              <tr>
                <Th>Turi</Th>
                <Th right>Soni</Th>
                <Th right>Summa</Th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {(r.data?.by_kind ?? []).map((k) => (
                <tr key={`${k.kind}${k.direction}${k.category}`}>
                  <Td>
                    {PAY_KIND[k.kind] ?? k.kind}
                    {k.category ? (
                      <span className="text-muted-foreground text-xs"> · {k.category}</span>
                    ) : null}
                  </Td>
                  <Td right>{k.n}</Td>
                  <Td right className={k.direction === 'in' ? 'text-emerald-600' : 'text-rose-600'}>
                    {k.direction === 'in' ? '+' : '−'}
                    {fmt(k.amount)}
                  </Td>
                </tr>
              ))}
            </tbody>
          </Table>
        </CardContent>
      </Card>
    </div>
  );
}

function Abc() {
  const [days, setDays] = useState('90');
  const r = useQuery({
    queryKey: ['abc', days],
    queryFn: () =>
      http.get<{ items: Row[]; matrix: Record<string, number> }>('/smart/abc', { days }),
  });
  const items = r.data?.items ?? [];
  return (
    <div className="space-y-3">
      <Card>
        <CardContent className="flex flex-wrap items-end gap-3 p-3">
          <Field label="Davr">
            <Select value={days} onChange={(e) => setDays(e.target.value)}>
              <option value="30">30 kun</option>
              <option value="90">90 kun</option>
              <option value="180">180 kun</option>
              <option value="365">1 yil</option>
            </Select>
          </Field>
          <div className="text-muted-foreground text-xs">
            A — tushumning 80%, B — keyingi 15%, C — qolgan 5%. X — barqaror sotuv, Y —
            o‘zgaruvchan, Z — tasodifiy.
          </div>
          <div className="ml-auto grid grid-cols-3 gap-1 text-center text-xs">
            {['A', 'B', 'C'].flatMap((a) =>
              ['X', 'Y', 'Z'].map((x) => (
                <div
                  key={a + x}
                  className={cn(
                    'rounded border px-2 py-1',
                    a === 'A' && 'bg-emerald-50 dark:bg-emerald-950/30',
                    a === 'C' && 'bg-muted',
                  )}
                >
                  {a}
                  {x}: <b>{r.data?.matrix[a + x] ?? 0}</b>
                </div>
              )),
            )}
          </div>
        </CardContent>
      </Card>
      <Card>
        <CardContent className="p-0">
          {r.isLoading ? (
            <Loading />
          ) : !items.length ? (
            <Empty>Sotuv ma’lumoti yo‘q</Empty>
          ) : (
            <Table>
              <thead>
                <tr>
                  <Th>Mahsulot</Th>
                  <Th>Sinf</Th>
                  <Th right>Miqdor</Th>
                  <Th right>Tushum</Th>
                  <Th right>Ulush</Th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {items.map((i) => (
                  <tr key={i.product_id}>
                    <Td>
                      {i.name}
                      <div className="text-muted-foreground text-xs">{i.sku}</div>
                    </Td>
                    <Td>
                      <Badge
                        variant={i.abc === 'A' ? 'success' : i.abc === 'B' ? 'info' : 'secondary'}
                      >
                        {i.abc}
                        {i.xyz}
                      </Badge>
                    </Td>
                    <Td right>{qty(i.qty)}</Td>
                    <Td right>{fmt(i.revenue)}</Td>
                    <Td right>{fmt(i.share)}%</Td>
                  </tr>
                ))}
              </tbody>
            </Table>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
