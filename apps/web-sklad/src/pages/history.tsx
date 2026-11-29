import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import { FileDown, X } from 'lucide-react';
import { Button, Card, CardContent } from '@clary/ui-web';

import { ProductPicker } from '../components/product-picker';
import {
  Empty,
  Field,
  Loading,
  PageHeader,
  Pager,
  Seg,
  Select,
  StatusBadge,
  Table,
  Td,
  Th,
} from '../components/ui';
import { http, type Paged, type Row } from '../lib/api';
import { useApp, useWarehouses } from '../lib/ctx';
import { exportXlsx } from '../lib/excel';
import { addDays, dateOnly, DOC_TYPE, dt, fmt, today } from '../lib/format';
import { StockCard } from './stock';

/** Harakatlar: barcha hujjatlar jurnali (filtr, sahifalash), mahsulot bo'yicha, audit. */
export default function HistoryPage() {
  const { can } = useApp();
  const [tab, setTab] = useState<'docs' | 'audit'>('docs');
  return (
    <div className="space-y-3">
      <PageHeader
        title="Harakatlar"
        subtitle="O‘zgarmas jurnal: har hujjat kim/qachon yaratgani, o‘tkazgani va bekor qilgani bilan."
        actions={
          <Seg
            value={tab}
            onChange={setTab}
            options={[
              { value: 'docs', label: 'Hujjatlar' },
              { value: 'audit', label: 'Audit', hidden: !can('audit.view') },
            ]}
          />
        }
      />
      {tab === 'docs' ? <DocsJournal /> : <AuditLog />}
    </div>
  );
}

function DocsJournal() {
  const nav = useNavigate();
  const whs = useWarehouses(true);
  const [from, setFrom] = useState(addDays(today(), -30));
  const [to, setTo] = useState(today());
  const [type, setType] = useState('');
  const [status, setStatus] = useState('');
  const [warehouse, setWarehouse] = useState('');
  const [product, setProduct] = useState<Row | null>(null);
  const [card, setCard] = useState<Row | null>(null);
  const [offset, setOffset] = useState(0);
  const limit = 100;
  useEffect(() => setOffset(0), [from, to, type, status, warehouse, product]);
  const list = useQuery({
    queryKey: ['history', from, to, type, status, warehouse, product?.id, offset],
    queryFn: () =>
      http.get<Paged>('/documents', {
        from,
        to,
        type,
        status,
        warehouse_id: warehouse,
        product_id: product?.id,
        limit,
        offset,
      }),
  });
  const items = list.data?.items ?? [];
  return (
    <>
      <Card>
        <CardContent className="space-y-2 p-3">
          <div className="grid gap-2 md:grid-cols-5">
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
            <Field label="Turi">
              <Select value={type} onChange={(e) => setType(e.target.value)}>
                <option value="">Hammasi</option>
                {Object.entries(DOC_TYPE).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v.short}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Holat">
              <Select value={status} onChange={(e) => setStatus(e.target.value)}>
                <option value="">Hammasi</option>
                <option value="draft">Qoralama</option>
                <option value="reserved">Band</option>
                <option value="in_transit">Yo‘lda</option>
                <option value="posted">O‘tkazilgan</option>
                <option value="cancelled">Bekor</option>
              </Select>
            </Field>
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
          </div>
          {product ? (
            <div className="flex items-center gap-2 text-sm">
              Mahsulot: <b>{product.name}</b>
              <Button
                size="sm"
                variant="outline"
                onClick={() =>
                  setCard({
                    product_id: product.id,
                    product_name: product.name,
                    warehouse_id: warehouse || undefined,
                  })
                }
              >
                Tovar kartochkasi
              </Button>
              <Button size="icon" variant="ghost" onClick={() => setProduct(null)}>
                <X className="h-4 w-4" />
              </Button>
            </div>
          ) : (
            <ProductPicker
              onPick={(p) => setProduct(p.product)}
              placeholder="Mahsulot bo‘yicha filtr (yoki skanerlang)…"
              showStock={false}
            />
          )}
        </CardContent>
      </Card>
      <Card>
        <CardContent className="p-0">
          <div className="flex justify-end border-b p-2">
            <Button
              size="sm"
              variant="ghost"
              disabled={!items.length}
              onClick={() =>
                void exportXlsx(
                  'harakatlar.xlsx',
                  items.map((d) => ({
                    Sana: d.doc_date,
                    Yaratildi: dt(d.created_at),
                    Raqam: d.number,
                    Turi: DOC_TYPE[d.doc_type]?.short ?? d.doc_type,
                    Holat: d.status,
                    Ombor: d.warehouse_name,
                    'Qabul ombori': d.to_warehouse_name ?? '',
                    Kontragent: d.supplier_name ?? d.customer_name ?? '',
                    Summa: Number(d.total_base),
                  })),
                )
              }
            >
              <FileDown className="h-4 w-4" /> Excel
            </Button>
          </div>
          {list.isLoading ? (
            <Loading />
          ) : items.length === 0 ? (
            <Empty>Harakat topilmadi</Empty>
          ) : (
            <Table>
              <thead>
                <tr>
                  <Th>Sana</Th>
                  <Th>Hujjat</Th>
                  <Th>Ombor</Th>
                  <Th>Kontragent</Th>
                  <Th>Holat</Th>
                  <Th right>Summa</Th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {items.map((d) => {
                  const sign = DOC_TYPE[d.doc_type]?.sign ?? 0;
                  return (
                    <tr
                      key={d.id}
                      className="hover:bg-muted/40 cursor-pointer"
                      onClick={() => nav(`/documents/${d.id}`)}
                    >
                      <Td className="whitespace-nowrap">
                        {dateOnly(d.doc_date)}
                        <div className="text-muted-foreground text-[11px]">{dt(d.created_at)}</div>
                      </Td>
                      <Td>
                        <span className="font-medium">{d.number}</span>
                        <div
                          className={
                            sign > 0
                              ? 'text-xs text-emerald-600'
                              : sign < 0
                                ? 'text-xs text-rose-600'
                                : 'text-muted-foreground text-xs'
                          }
                        >
                          {DOC_TYPE[d.doc_type]?.short}
                        </div>
                      </Td>
                      <Td>
                        {d.warehouse_name}
                        {d.to_warehouse_name ? ` → ${d.to_warehouse_name}` : ''}
                      </Td>
                      <Td>
                        {d.supplier_name ??
                          (d.customer_name === 'Chakana xaridor' ? '' : d.customer_name) ??
                          ''}
                      </Td>
                      <Td>
                        <StatusBadge status={d.status} />
                      </Td>
                      <Td right>{Number(d.total_base) ? fmt(d.total_base) : ''}</Td>
                    </tr>
                  );
                })}
              </tbody>
            </Table>
          )}
          <Pager total={list.data?.total ?? 0} limit={limit} offset={offset} onChange={setOffset} />
        </CardContent>
      </Card>
      <StockCard row={card} onClose={() => setCard(null)} />
    </>
  );
}

const ACTION: Record<string, string> = {
  'document.created': 'Hujjat yaratildi',
  'document.updated': 'Hujjat tahrirlandi',
  'document.deleted': 'Qoralama o‘chirildi',
  'document.posted': 'Hujjat o‘tkazildi',
  'document.cancelled': 'Storno',
  'document.received': 'Qabul qilindi',
  'document.reserved': 'Band qilindi',
  'document.unreserved': 'Bandlik bekor',
  'pos.checkout': 'Kassa sotuvi',
  'pos.return': 'Vozvrat',
  'payment.created': 'To‘lov',
  'payment.reversed': 'To‘lov storno',
  'payment.transfer': 'Inkasatsiya',
  'product.created': 'Mahsulot qo‘shildi',
  'product.updated': 'Mahsulot o‘zgardi',
  'product.imported': 'Excel import',
  'user.invited': 'Xodim qo‘shildi',
  'user.updated': 'Xodim o‘zgardi',
  'role.created': 'Rol yaratildi',
  'role.updated': 'Rol o‘zgardi',
  'device.registered': 'Qurilma ro‘yxatga olindi',
  'device.updated': 'Qurilma o‘zgardi',
  'settings.updated': 'Sozlamalar o‘zgardi',
  'period.closed': 'Davr yopildi',
  'shift.opened': 'Smena ochildi',
  'shift.closed': 'Smena yopildi',
};

function AuditLog() {
  const [offset, setOffset] = useState(0);
  const list = useQuery({
    queryKey: ['audit', offset],
    queryFn: () => http.get<Row[]>('/audit', { limit: 100, offset }),
  });
  return (
    <Card>
      <CardContent className="p-0">
        {list.isLoading ? (
          <Loading />
        ) : (
          <Table>
            <thead>
              <tr>
                <Th>Vaqt</Th>
                <Th>Xodim</Th>
                <Th>Amal</Th>
                <Th>Tafsilot</Th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {(list.data ?? []).map((e) => (
                <tr key={e.id}>
                  <Td className="whitespace-nowrap text-xs">{dt(e.created_at)}</Td>
                  <Td>{e.actor_name ?? e.actor_email ?? '—'}</Td>
                  <Td>{ACTION[e.action] ?? e.action}</Td>
                  <Td className="text-muted-foreground max-w-md truncate text-xs">
                    {e.after_data ? JSON.stringify(e.after_data).slice(0, 200) : ''}
                  </Td>
                </tr>
              ))}
            </tbody>
          </Table>
        )}
        <div className="flex justify-end gap-2 p-2">
          <Button
            size="sm"
            variant="outline"
            disabled={offset === 0}
            onClick={() => setOffset(Math.max(0, offset - 100))}
          >
            ←
          </Button>
          <Button
            size="sm"
            variant="outline"
            disabled={(list.data ?? []).length < 100}
            onClick={() => setOffset(offset + 100)}
          >
            →
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}
