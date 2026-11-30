import { useState } from 'react';
import { Thumb } from '../components/media';
import { useQuery } from '@tanstack/react-query';
import { Link, useSearchParams } from 'react-router-dom';
import { FileDown, Printer } from 'lucide-react';
import { Badge, Button, Card, CardContent, cn } from '@clary/ui-web';

import {
  Empty,
  ErrorText,
  Field,
  Loading,
  Modal,
  PageHeader,
  Seg,
  Select,
  Table,
  Td,
  TextInput,
  Th,
} from '../components/ui';
import { http, type Row } from '../lib/api';
import { useApp, useWarehouses } from '../lib/ctx';
import { exportXlsx } from '../lib/excel';
import { addDays, dateOnly, dt, fmt, MOVE, qty, today, unit } from '../lib/format';
import { usePrint } from '../lib/print/use-print';

type Filter = 'all' | 'low' | 'out' | 'expiring' | 'dead' | 'reserved';

/** Qoldiq (Oracle: on-hand / availability): band, mavjud, tannarx, "necha kunga yetadi", sanadagi qoldiq. */
export default function StockPage() {
  const { can } = useApp();
  const print = usePrint();
  const [sp] = useSearchParams();
  const whs = useWarehouses(true);
  const [warehouse, setWarehouse] = useState('');
  const [category, setCategory] = useState('');
  const [filter, setFilter] = useState<Filter>((sp.get('filter') as Filter) || 'all');
  const [q, setQ] = useState('');
  const [asOf, setAsOf] = useState('');
  const [card, setCard] = useState<Row | null>(null);
  const cats = useQuery({
    queryKey: ['categories'],
    queryFn: () => http.get<Row[]>('/categories'),
  });
  const stock = useQuery({
    queryKey: ['stock', warehouse, category, filter, q, asOf],
    queryFn: () =>
      http.get<{ items: Row[]; totals: Row; as_of: string | null }>('/stock', {
        warehouse_id: warehouse,
        category_id: category,
        filter,
        q,
        as_of: asOf,
      }),
  });
  const items = stock.data?.items ?? [];
  const showValue = can('stock.value');
  const asOfMode = !!stock.data?.as_of;

  return (
    <div className="space-y-3">
      <PageHeader
        title="Qoldiq"
        subtitle={asOfMode ? `${dateOnly(asOf)} holatiga (jurnaldan)` : 'Hozirgi holat'}
        actions={
          <>
            <Button
              variant="outline"
              size="sm"
              disabled={!items.length}
              onClick={() =>
                void exportXlsx(
                  'qoldiq.xlsx',
                  items.map((r) => ({
                    Mahsulot: r.product_name,
                    SKU: r.sku,
                    Ombor: r.warehouse_name,
                    Qoldiq: Number(r.qty),
                    Band: Number(r.reserved ?? 0),
                    Mavjud: Number(r.available ?? r.qty),
                    Birlik: unit(r.base_unit),
                    ...(showValue
                      ? { Tannarx: Number(r.avg_cost ?? 0), Summa: Number(r.stock_value ?? 0) }
                      : {}),
                  })),
                )
              }
            >
              <FileDown className="h-4 w-4" /> Excel
            </Button>
            <Button
              variant="outline"
              size="sm"
              disabled={!items.length}
              onClick={() =>
                void print.table(
                  `Qoldiq${asOfMode ? ` (${dateOnly(asOf)})` : ''}`,
                  [
                    'Mahsulot',
                    'SKU',
                    'Ombor',
                    'Qoldiq',
                    'Mavjud',
                    ...(showValue ? ['Tannarx', 'Summa'] : []),
                  ],
                  items.map((r) => [
                    r.product_name,
                    r.sku,
                    r.warehouse_name,
                    Number(r.qty),
                    Number(r.available ?? r.qty),
                    ...(showValue ? [Number(r.avg_cost ?? 0), Number(r.stock_value ?? 0)] : []),
                  ]),
                )
              }
            >
              <Printer className="h-4 w-4" /> Chop etish
            </Button>
          </>
        }
      />
      <Card>
        <CardContent className="space-y-2 p-3">
          <div className="grid gap-2 md:grid-cols-4">
            <Field label="Ombor">
              <Select value={warehouse} onChange={(e) => setWarehouse(e.target.value)}>
                <option value="">Barcha omborlar</option>
                {whs.list.map((w) => (
                  <option key={w.id} value={w.id}>
                    {w.name}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Kategoriya">
              <Select value={category} onChange={(e) => setCategory(e.target.value)}>
                <option value="">Hammasi</option>
                {(cats.data ?? []).map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Qidirish">
              <TextInput
                value={q}
                onChange={(e) => setQ(e.target.value)}
                placeholder="Nomi, SKU, shtrix-kod"
              />
            </Field>
            <Field label="Sanadagi qoldiq" hint="Bo‘sh — hozir">
              <input
                type="date"
                max={today()}
                value={asOf}
                onChange={(e) => setAsOf(e.target.value)}
                className="bg-background h-9 rounded-md border px-2 text-sm"
              />
            </Field>
          </div>
          {!asOf && (
            <Seg
              value={filter}
              onChange={setFilter}
              options={[
                { value: 'all', label: 'Hammasi' },
                { value: 'low', label: 'Kam qolgan' },
                { value: 'out', label: 'Tugagan' },
                { value: 'expiring', label: 'Muddati yaqin' },
                { value: 'dead', label: 'Harakatsiz' },
                { value: 'reserved', label: 'Band qilingan' },
              ]}
            />
          )}
        </CardContent>
      </Card>
      <Card>
        <CardContent className="p-0">
          {stock.isLoading ? (
            <Loading />
          ) : stock.isError ? (
            <ErrorText error={stock.error} />
          ) : items.length === 0 ? (
            <Empty>
              Qoldiq yo‘q.{' '}
              <Link className="underline" to="/documents?new=receipt">
                Kirim qiling
              </Link>{' '}
              yoki{' '}
              <Link className="underline" to="/products">
                Excel’dan boshlang‘ich qoldiq yuklang
              </Link>
              .
            </Empty>
          ) : (
            <Table>
              <thead>
                <tr>
                  <Th>Mahsulot</Th>
                  <Th>Ombor</Th>
                  <Th right>Qoldiq</Th>
                  {!asOfMode && <Th right>Band</Th>}
                  {!asOfMode && <Th right>Mavjud</Th>}
                  {!asOfMode && <Th right>Yetadi</Th>}
                  {showValue && <Th right>Tannarx</Th>}
                  {showValue && <Th right>Summa</Th>}
                  {!asOfMode && <Th>Oxirgi harakat</Th>}
                </tr>
              </thead>
              <tbody className="divide-y">
                {items.map((r) => {
                  const low = r.min_qty != null && Number(r.available) <= Number(r.min_qty);
                  return (
                    <tr
                      key={`${r.warehouse_id}:${r.product_id}`}
                      className="hover:bg-muted/40 cursor-pointer"
                      onClick={() => setCard(r)}
                    >
                      <Td>
                        <div className="flex items-center gap-2">
                          <Thumb image={r.image} size={36} alt={r.product_name} />
                          <div className="min-w-0">
                            <div className="font-medium">{r.product_name}</div>
                            <div className="text-muted-foreground text-xs">
                              {r.sku}
                              {r.category_name ? ` · ${r.category_name}` : ''}
                              {r.nearest_expiry ? ` · muddat ${dateOnly(r.nearest_expiry)}` : ''}
                            </div>
                            <div className="flex gap-1">
                              {low && <Badge variant="warning">kam</Badge>}
                              {Number(r.expired_qty) > 0 && (
                                <Badge variant="destructive">
                                  muddati o‘tgan {qty(r.expired_qty)}
                                </Badge>
                              )}
                            </div>
                          </div>
                        </div>
                      </Td>
                      <Td>{r.warehouse_name}</Td>
                      <Td right className="font-semibold">
                        {qty(r.qty)}{' '}
                        <span className="text-muted-foreground text-xs">{unit(r.base_unit)}</span>
                      </Td>
                      {!asOfMode && <Td right>{Number(r.reserved) ? qty(r.reserved) : ''}</Td>}
                      {!asOfMode && (
                        <Td right className={cn(low && 'text-amber-600')}>
                          {qty(r.available)}
                        </Td>
                      )}
                      {!asOfMode && (
                        <Td
                          right
                          className={cn(
                            r.days_left != null && Number(r.days_left) < 7 && 'text-rose-600',
                          )}
                        >
                          {r.days_left != null ? `${fmt(r.days_left)} kun` : ''}
                        </Td>
                      )}
                      {showValue && <Td right>{fmt(r.avg_cost)}</Td>}
                      {showValue && <Td right>{fmt(r.stock_value)}</Td>}
                      {!asOfMode && (
                        <Td className="text-muted-foreground whitespace-nowrap text-xs">
                          {dt(r.last_out_at ?? r.last_in_at)}
                        </Td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
              <tfoot>
                <tr className="border-t font-semibold">
                  <Td>Jami: {stock.data?.totals.lines} pozitsiya</Td>
                  <Td />
                  <Td right>{qty(stock.data?.totals.qty)}</Td>
                  {!asOfMode && <Td colSpan={3} />}
                  {showValue && <Td />}
                  {showValue && <Td right>{fmt(stock.data?.totals.value)}</Td>}
                  {!asOfMode && <Td />}
                </tr>
              </tfoot>
            </Table>
          )}
        </CardContent>
      </Card>
      <StockCard row={card} onClose={() => setCard(null)} />
    </div>
  );
}

/** Tovar kartochkasi: davr boshidagi qoldiq + har harakat + yugurib boruvchi qoldiq. */
export function StockCard({ row, onClose }: { row: Row | null; onClose: () => void }) {
  const [from, setFrom] = useState(addDays(today(), -30));
  const [to, setTo] = useState(today());
  const card = useQuery({
    queryKey: ['stock-card', row?.product_id, row?.warehouse_id, from, to],
    queryFn: () =>
      http.get<Row>('/stock/card', {
        product_id: row!.product_id,
        warehouse_id: row!.warehouse_id,
        from,
        to,
      }),
    enabled: !!row,
  });
  const c = card.data;
  return (
    <Modal
      open={!!row}
      onClose={onClose}
      wide
      title={`Tovar kartochkasi — ${row?.product_name ?? ''}${row?.warehouse_name ? ` (${row.warehouse_name})` : ''}`}
    >
      <div className="flex flex-wrap gap-2">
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
        {c && (
          <div className="ml-auto grid grid-cols-4 gap-3 text-right text-sm">
            <div>
              <div className="text-muted-foreground text-xs">Boshida</div>
              <b>{qty(c.opening)}</b>
            </div>
            <div>
              <div className="text-muted-foreground text-xs">Kirim</div>
              <b className="text-emerald-600">+{qty(c.in)}</b>
            </div>
            <div>
              <div className="text-muted-foreground text-xs">Chiqim</div>
              <b className="text-rose-600">−{qty(c.out)}</b>
            </div>
            <div>
              <div className="text-muted-foreground text-xs">Oxirida</div>
              <b>{qty(c.closing)}</b>
            </div>
          </div>
        )}
      </div>
      {card.isLoading ? (
        <Loading />
      ) : !c?.items?.length ? (
        <Empty>Bu davrda harakat yo‘q</Empty>
      ) : (
        <Table>
          <thead>
            <tr>
              <Th>Sana</Th>
              <Th>Hujjat</Th>
              <Th>Turi</Th>
              <Th right>Miqdor</Th>
              <Th right>Qoldiq</Th>
              {c.items[0]?.unit_cost !== undefined && <Th right>Tannarx</Th>}
            </tr>
          </thead>
          <tbody className="divide-y">
            {(c.items as Row[]).map((m) => (
              <tr key={m.id}>
                <Td className="whitespace-nowrap text-xs">
                  {dateOnly(m.doc_date)}
                  <div className="text-muted-foreground">{m.user_name ?? ''}</div>
                </Td>
                <Td>
                  {m.document_id ? (
                    <Link
                      to={`/documents/${m.document_id}`}
                      className="hover:underline"
                      onClick={onClose}
                    >
                      {m.document_number}
                    </Link>
                  ) : (
                    '—'
                  )}
                  {m.party_name ? (
                    <div className="text-muted-foreground text-xs">{m.party_name}</div>
                  ) : null}
                  {m.lot_no ? (
                    <div className="text-muted-foreground text-xs">partiya {m.lot_no}</div>
                  ) : null}
                </Td>
                <Td>{MOVE[m.movement_type]?.label ?? m.movement_type}</Td>
                <Td right className={Number(m.sign) > 0 ? 'text-emerald-600' : 'text-rose-600'}>
                  {Number(m.sign) > 0 ? '+' : '−'}
                  {qty(m.quantity)}
                </Td>
                <Td right className="font-medium">
                  {qty(m.balance)}
                </Td>
                {m.unit_cost !== undefined && <Td right>{fmt(m.unit_cost)}</Td>}
              </tr>
            ))}
          </tbody>
        </Table>
      )}
    </Modal>
  );
}
