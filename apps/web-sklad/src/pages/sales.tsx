import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link, useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import { FileDown, Plus, Undo2 } from 'lucide-react';
import { Badge, Button, Card, CardContent } from '@clary/ui-web';

import { DocEditor } from '../components/doc-editor';
import { PartySelect } from '../components/product-picker';
import { ReturnDialog } from '../components/return-dialog';
import {
  Empty,
  Field,
  Loading,
  PageHeader,
  Pager,
  Select,
  StatusBadge,
  Table,
  Td,
  Th,
} from '../components/ui';
import { http, type Paged, type Row } from '../lib/api';
import { useApp } from '../lib/ctx';
import { exportXlsx } from '../lib/excel';
import { addDays, dateOnly, dt, fmt, today } from '../lib/format';

/** Sotuv jurnali (kassa + ulgurji), ulgurji buyurtma (band qilish → jo'natish), vozvrat. */
export default function SalesPage() {
  const { can } = useApp();
  const nav = useNavigate();
  const [from, setFrom] = useState(addDays(today(), -6));
  const [to, setTo] = useState(today());
  const [status, setStatus] = useState('');
  const [customer, setCustomer] = useState<string | null>(null);
  const [offset, setOffset] = useState(0);
  const [editor, setEditor] = useState(false);
  const [ret, setRet] = useState<Row | null>(null);
  const limit = 50;
  const list = useQuery({
    queryKey: ['sales', from, to, status, customer, offset],
    queryFn: () =>
      http.get<Paged>('/documents', {
        types: 'sale,return_in',
        from,
        to,
        status,
        customer_id: customer,
        limit,
        offset,
      }),
  });
  const items = list.data?.items ?? [];
  const totals = items
    .filter((d) => d.status === 'posted')
    .reduce(
      (t, d) => {
        const s = d.doc_type === 'sale' ? 1 : -1;
        return { sum: t.sum + s * Number(d.total_base), paid: t.paid + s * Number(d.paid_base) };
      },
      { sum: 0, paid: 0 },
    );
  const openReturn = async (number: string) => {
    try {
      setRet(await http.get<Row>('/pos/find', { code: number }));
    } catch (e) {
      toast.error((e as Error).message);
    }
  };
  return (
    <div className="space-y-3">
      <PageHeader
        title="Sotuv"
        subtitle="Kassa cheklari va ulgurji buyurtmalar. Buyurtma: qoralama → band qilish → jo‘natish."
        actions={
          <>
            {can('pos.sell') && (
              <Button variant="outline" asChild>
                <Link to="/pos">Kassa</Link>
              </Button>
            )}
            {can('sales.orders') && (
              <Button onClick={() => setEditor(true)}>
                <Plus className="h-4 w-4" /> Ulgurji buyurtma
              </Button>
            )}
          </>
        }
      />
      <Card>
        <CardContent className="grid gap-2 p-3 md:grid-cols-5">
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
          <Field label="Holat">
            <Select value={status} onChange={(e) => setStatus(e.target.value)}>
              <option value="">Hammasi</option>
              <option value="draft">Qoralama</option>
              <option value="reserved">Band qilingan</option>
              <option value="posted">O‘tkazilgan</option>
              <option value="cancelled">Bekor qilingan</option>
            </Select>
          </Field>
          <Field label="Xaridor" className="md:col-span-2">
            <PartySelect
              type="customer"
              value={customer}
              onChange={(id) => setCustomer(id)}
              placeholder="Barcha xaridorlar"
            />
          </Field>
        </CardContent>
      </Card>
      <Card>
        <CardContent className="p-0">
          <div className="flex items-center justify-between border-b p-3 text-sm">
            <span>
              Sof sotuv: <b>{fmt(totals.sum)}</b> · to‘langan {fmt(totals.paid)} · qarzga{' '}
              {fmt(totals.sum - totals.paid)}
            </span>
            <Button
              size="sm"
              variant="ghost"
              disabled={!items.length}
              onClick={() =>
                void exportXlsx(
                  'sotuvlar.xlsx',
                  items.map((d) => ({
                    Sana: d.doc_date,
                    Vaqt: dt(d.created_at),
                    Raqam: d.number,
                    Turi: d.doc_type === 'sale' ? 'Sotuv' : 'Vozvrat',
                    Holat: d.status,
                    Xaridor: d.customer_name,
                    Summa: Number(d.total_base) * (d.doc_type === 'sale' ? 1 : -1),
                    "To'langan": Number(d.paid_base),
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
            <Empty>Bu davrda sotuv yo‘q</Empty>
          ) : (
            <Table>
              <thead>
                <tr>
                  <Th>Sana</Th>
                  <Th>Hujjat</Th>
                  <Th>Xaridor</Th>
                  <Th>Holat</Th>
                  <Th right>Summa</Th>
                  <Th right>Qarz</Th>
                  <Th />
                </tr>
              </thead>
              <tbody className="divide-y">
                {items.map((d) => {
                  const debt =
                    d.doc_type === 'sale' && d.status === 'posted'
                      ? Math.max(0, Number(d.total_base) - Number(d.paid_base))
                      : 0;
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
                        {d.doc_type === 'return_in' && (
                          <Badge variant="warning" className="ml-1">
                            vozvrat
                          </Badge>
                        )}
                      </Td>
                      <Td>{d.customer_name}</Td>
                      <Td>
                        <StatusBadge status={d.status} />
                      </Td>
                      <Td right className="font-medium">
                        {d.doc_type === 'return_in' ? '−' : ''}
                        {fmt(d.total_base)}
                      </Td>
                      <Td right className={debt > 0 ? 'text-rose-600' : ''}>
                        {debt > 0 ? fmt(debt) : ''}
                      </Td>
                      <Td right onClick={(e) => e.stopPropagation()}>
                        {d.doc_type === 'sale' && d.status === 'posted' && can('pos.return') && (
                          <Button
                            size="sm"
                            variant="ghost"
                            title="Vozvrat"
                            onClick={() => void openReturn(d.number)}
                          >
                            <Undo2 className="h-4 w-4" />
                          </Button>
                        )}
                      </Td>
                    </tr>
                  );
                })}
              </tbody>
            </Table>
          )}
          <Pager total={list.data?.total ?? 0} limit={limit} offset={offset} onChange={setOffset} />
        </CardContent>
      </Card>
      {editor && (
        <DocEditor
          open
          type="sale"
          onClose={() => setEditor(false)}
          onSaved={(r) => r.id && nav(`/documents/${r.id}`)}
        />
      )}
      <ReturnDialog sale={ret} onClose={() => setRet(null)} />
    </div>
  );
}
