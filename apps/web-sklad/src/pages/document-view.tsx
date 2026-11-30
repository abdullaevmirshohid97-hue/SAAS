import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { toast } from 'sonner';
import {
  ArrowLeft,
  Ban,
  CheckCircle2,
  Lock,
  Pencil,
  Printer,
  Tags,
  Trash2,
  Truck,
  Unlock,
  Wallet,
} from 'lucide-react';
import { Button, Card, CardContent } from '@clary/ui-web';

import { DocEditor, useDocument, type DocType } from '../components/doc-editor';
import { DocAttachments, Thumb } from '../components/media';
import {
  askReason,
  ErrorText,
  Field,
  Loading,
  Modal,
  NumInput,
  PageHeader,
  Select,
  StatusBadge,
  Table,
  Td,
  Th,
} from '../components/ui';
import { http, type Row } from '../lib/api';
import { useAccounts, useApp } from '../lib/ctx';
import { dateOnly, DOC_TYPE, dt, fmt, PAY_KIND, parseNum, qty, unit } from '../lib/format';
import { usePrint } from '../lib/print/use-print';

const DOC_PERM: Record<string, string> = {
  receipt: 'docs.receipt',
  issue: 'docs.issue',
  transfer: 'docs.transfer',
  return_out: 'docs.return_out',
  count: 'docs.count',
  opening: 'docs.opening',
  sale: 'sales.orders',
  return_in: 'pos.return',
};

export default function DocumentViewPage() {
  const { id } = useParams();
  const { can } = useApp();
  const nav = useNavigate();
  const qc = useQueryClient();
  const print = usePrint();
  const doc = useDocument(id);
  const [edit, setEdit] = useState(false);
  const [pay, setPay] = useState(false);
  const d = doc.data;

  const act = useMutation({
    mutationFn: ({ action, body }: { action: string; body?: unknown }) =>
      action === 'delete'
        ? http.del(`/documents/${id}`)
        : http.post<Row>(`/documents/${id}/${action}`, body),
    onSuccess: (r, v) => {
      const msg: Record<string, string> = {
        post: 'O‘tkazildi',
        receive: 'Qabul qilindi',
        reserve: 'Band qilindi',
        unreserve: 'Bandlik bekor qilindi',
        cancel: 'Bekor qilindi (storno)',
        delete: 'Qoralama o‘chirildi',
      };
      toast.success(msg[v.action] ?? 'Bajarildi');
      for (const w of ((r as Row | undefined)?.warnings ?? []) as string[])
        toast.warning(w, { duration: 9000 });
      void qc.invalidateQueries();
      if (v.action === 'delete') nav('/documents');
    },
    onError: (e: Error) => toast.error(e.message),
  });

  if (doc.isLoading) return <Loading />;
  if (doc.isError || !d) return <ErrorText error={doc.error ?? new Error('Topilmadi')} />;
  const perm = DOC_PERM[d.doc_type] ?? 'docs.view';
  const isDraft = d.status === 'draft';
  const money = !['transfer', 'count'].includes(d.doc_type);
  const lines = (d.lines ?? []) as Row[];
  const debt =
    d.doc_type === 'sale' && d.customer_code !== 'WALKIN'
      ? Math.max(0, Number(d.total_base) - Number(d.paid_base))
      : 0;

  return (
    <div className="space-y-3">
      <PageHeader
        title={`${DOC_TYPE[d.doc_type]?.label ?? d.doc_type} ${d.number}`}
        subtitle={
          <span className="flex flex-wrap items-center gap-2">
            <StatusBadge status={d.status} /> {dateOnly(d.doc_date)} · yaratildi {dt(d.created_at)}
            {d.posted_at ? ` · o‘tkazildi ${dt(d.posted_at)}` : ''}
          </span>
        }
        actions={
          <>
            <Button variant="ghost" size="sm" asChild>
              <Link
                to={d.doc_type === 'sale' || d.doc_type === 'return_in' ? '/sales' : '/documents'}
              >
                <ArrowLeft className="h-4 w-4" /> Orqaga
              </Link>
            </Button>
            <Button variant="outline" size="sm" onClick={() => void print.document(d)}>
              <Printer className="h-4 w-4" /> A4
            </Button>
            {(d.doc_type === 'receipt' || d.doc_type === 'opening') && d.status === 'posted' && (
              <Button
                variant="outline"
                size="sm"
                onClick={() =>
                  void print.labels(
                    lines.map((l) => ({
                      name: l.product_name,
                      sku: l.sku,
                      barcode: l.barcode,
                      price: Number(l.sale_price) || null,
                      copies:
                        l.base_unit === 'pcs' ? Math.min(500, Math.ceil(Number(l.quantity))) : 1,
                    })),
                  )
                }
              >
                <Tags className="h-4 w-4" /> Yorliqlar
              </Button>
            )}
            {isDraft && can(perm) && (
              <>
                <Button variant="outline" size="sm" onClick={() => setEdit(true)}>
                  <Pencil className="h-4 w-4" /> Tahrir
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => {
                    if (window.confirm('Qoralama o‘chirilsinmi?')) act.mutate({ action: 'delete' });
                  }}
                >
                  <Trash2 className="h-4 w-4" />
                </Button>
                {d.doc_type === 'sale' && (
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={act.isPending}
                    onClick={() => act.mutate({ action: 'reserve' })}
                  >
                    <Lock className="h-4 w-4" /> Band qilish
                  </Button>
                )}
              </>
            )}
            {d.status === 'reserved' && can('sales.orders') && (
              <Button
                variant="outline"
                size="sm"
                disabled={act.isPending}
                onClick={() => act.mutate({ action: 'unreserve' })}
              >
                <Unlock className="h-4 w-4" /> Bandlikni bekor qilish
              </Button>
            )}
            {(isDraft || d.status === 'reserved') && can(perm) && (
              <Button
                size="sm"
                disabled={act.isPending}
                onClick={() => act.mutate({ action: 'post' })}
              >
                <CheckCircle2 className="h-4 w-4" />{' '}
                {d.doc_type === 'sale' ? 'Jo‘natish (o‘tkazish)' : 'O‘tkazish'}
              </Button>
            )}
            {d.status === 'in_transit' && can('docs.transfer') && (
              <Button
                size="sm"
                disabled={act.isPending}
                onClick={() => act.mutate({ action: 'receive' })}
              >
                <Truck className="h-4 w-4" /> Qabul qilish
              </Button>
            )}
            {debt > 0 && d.status === 'posted' && can('cash.manage') && (
              <Button size="sm" variant="secondary" onClick={() => setPay(true)}>
                <Wallet className="h-4 w-4" /> To‘lov qabul qilish
              </Button>
            )}
            {['posted', 'in_transit'].includes(d.status) && can('docs.cancel') && (
              <Button
                size="sm"
                variant="destructive"
                disabled={act.isPending}
                onClick={() => {
                  const reason = askReason(
                    'Storno sababi (teskari yozuv bugungi sana bilan qilinadi):',
                  );
                  if (reason) act.mutate({ action: 'cancel', body: { reason } });
                }}
              >
                <Ban className="h-4 w-4" /> Storno
              </Button>
            )}
          </>
        }
      />

      <Card>
        <CardContent className="grid gap-x-6 gap-y-2 p-4 text-sm md:grid-cols-3">
          <Info label="Ombor" value={d.warehouse_name} />
          {d.to_warehouse_name && <Info label="Qabul qiluvchi ombor" value={d.to_warehouse_name} />}
          {d.supplier_name && <Info label="Yetkazib beruvchi" value={d.supplier_name} />}
          {d.customer_name && d.customer_code !== 'WALKIN' && (
            <Info label="Xaridor" value={d.customer_name} />
          )}
          {d.external_ref && <Info label="Faktura №" value={d.external_ref} />}
          {d.reason && <Info label="Sabab" value={d.reason} />}
          {d.currency !== 'UZS' && (
            <Info label="Valyuta" value={`${d.currency}, kurs ${fmt(d.rate)}`} />
          )}
          {Number(d.extra_cost) > 0 && (
            <Info label="Qo‘shimcha xarajat" value={fmt(d.extra_cost)} />
          )}
          {d.source_number && (
            <Info
              label="Asos hujjat"
              value={
                <Link className="underline" to={`/documents/${d.source_document_id}`}>
                  {d.source_number}
                </Link>
              }
            />
          )}
          {d.shift_number && <Info label="Smena" value={d.shift_number} />}
          {d.device_name && <Info label="Qurilma" value={d.device_name} />}
          {d.note && <Info label="Izoh" value={d.note} />}
          {d.cancel_reason && (
            <Info
              label="Storno sababi"
              value={<span className="text-rose-600">{d.cancel_reason}</span>}
            />
          )}
        </CardContent>
      </Card>

      <Card>
        <CardContent className="p-0">
          <Table>
            <thead>
              <tr>
                <Th>№</Th>
                <Th>Mahsulot</Th>
                {d.doc_type === 'count' ? (
                  <>
                    <Th right>Hisobda</Th>
                    <Th right>Sanaldi</Th>
                    <Th right>Farq</Th>
                  </>
                ) : (
                  <Th right>Miqdor</Th>
                )}
                {money && <Th right>Narx</Th>}
                {money && <Th right>Chegirma</Th>}
                {money && <Th right>Summa</Th>}
                {d.doc_type === 'sale' && can('reports.profit') && <Th right>Tannarx</Th>}
                {d.doc_type === 'sale' && <Th right>Qaytgan</Th>}
              </tr>
            </thead>
            <tbody className="divide-y">
              {lines.map((l) => {
                const f = Number(l.unit_factor || 1);
                return (
                  <tr key={l.id}>
                    <Td>{l.line_no}</Td>
                    <Td>
                      <div className="flex items-center gap-2">
                        <Thumb image={l.image} size={40} alt={l.product_name} />
                        <div className="min-w-0">
                          <div className="font-medium">{l.product_name}</div>
                          <div className="text-muted-foreground text-xs">
                            {l.sku}
                            {l.lot_lot_no || l.lot_no
                              ? ` · partiya ${l.lot_lot_no ?? l.lot_no}`
                              : ''}
                            {l.lot_expiry || l.expiry_date
                              ? ` · muddat ${dateOnly(l.lot_expiry ?? l.expiry_date)}`
                              : ''}
                          </div>
                        </div>
                      </div>
                    </Td>
                    {d.doc_type === 'count' ? (
                      <>
                        <Td right>{l.system_qty == null ? '—' : qty(l.system_qty)}</Td>
                        <Td right>{qty(l.quantity)}</Td>
                        <Td right className="font-semibold">
                          {l.system_qty == null
                            ? '—'
                            : qty(Number(l.quantity) - Number(l.system_qty))}
                        </Td>
                      </>
                    ) : (
                      <Td right>
                        {f !== 1 && l.unit_label
                          ? `${qty(Number(l.quantity) / f)} ${l.unit_label} = `
                          : ''}
                        {qty(l.quantity)} {unit(l.base_unit)}
                      </Td>
                    )}
                    {money && <Td right>{fmt(Number(l.price) * f)}</Td>}
                    {money && <Td right>{Number(l.discount) ? fmt(l.discount) : ''}</Td>}
                    {money && (
                      <Td right className="font-medium">
                        {fmt(l.amount)}
                      </Td>
                    )}
                    {d.doc_type === 'sale' && can('reports.profit') && (
                      <Td right>{fmt(l.cost_value)}</Td>
                    )}
                    {d.doc_type === 'sale' && (
                      <Td right>{Number(l.returned_qty) ? qty(l.returned_qty) : ''}</Td>
                    )}
                  </tr>
                );
              })}
            </tbody>
          </Table>
          {money && (
            <div className="space-y-0.5 border-t p-4 text-right text-sm">
              {Number(d.discount_total) > 0 && <div>Chegirma: {fmt(d.discount_total)}</div>}
              <div className="text-lg font-semibold">
                Jami: {fmt(d.total)} {d.currency !== 'UZS' ? d.currency : 'so‘m'}
              </div>
              {d.currency !== 'UZS' && <div>So‘mda: {fmt(d.total_base)}</div>}
              {can('stock.value') && Number(d.cost_total) > 0 && (
                <div className="text-muted-foreground">Tannarx qiymati: {fmt(d.cost_total)}</div>
              )}
              {d.doc_type === 'sale' && (
                <div>
                  To‘langan: {fmt(d.paid_base)}
                  {debt > 0 ? <b className="ml-2 text-rose-600">Qarz: {fmt(debt)}</b> : null}
                </div>
              )}
            </div>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardContent className="p-4">
          <DocAttachments
            docId={d.id}
            attachments={d.attachments ?? []}
            canAdd={d.status !== 'cancelled' && can(perm)}
          />
        </CardContent>
      </Card>

      {((d.payments ?? []) as Row[]).length > 0 && (
        <Card>
          <CardContent className="p-0">
            <div className="border-b p-3 text-sm font-medium">To‘lovlar</div>
            <Table>
              <tbody className="divide-y">
                {(d.payments as Row[]).map((p) => (
                  <tr key={p.id} className={p.reverses_id ? 'text-rose-600' : ''}>
                    <Td>{dt(p.created_at)}</Td>
                    <Td>{p.number}</Td>
                    <Td>
                      {PAY_KIND[p.kind] ?? p.kind}
                      {p.reverses_id ? ' (storno)' : ''}
                    </Td>
                    <Td>{p.account_name}</Td>
                    <Td right className="font-medium">
                      {p.direction === 'out' ? '−' : '+'}
                      {fmt(p.amount)}
                    </Td>
                  </tr>
                ))}
              </tbody>
            </Table>
          </CardContent>
        </Card>
      )}

      {((d.related ?? []) as Row[]).length > 0 && (
        <Card>
          <CardContent className="space-y-1 p-4 text-sm">
            <div className="font-medium">Bog‘liq hujjatlar</div>
            {(d.related as Row[]).map((r) => (
              <Link key={r.id} to={`/documents/${r.id}`} className="block hover:underline">
                {r.number} — {DOC_TYPE[r.doc_type]?.short} · {fmt(r.total_base)} ·{' '}
                <StatusBadge status={r.status} />
              </Link>
            ))}
          </CardContent>
        </Card>
      )}

      {edit && (
        <DocEditor open type={d.doc_type as DocType} doc={d} onClose={() => setEdit(false)} />
      )}
      <PayDocDialog open={pay} onClose={() => setPay(false)} doc={d} debt={debt} />
    </div>
  );
}

function Info({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div>
      <div className="text-muted-foreground text-xs">{label}</div>
      <div>{value}</div>
    </div>
  );
}

function PayDocDialog({
  open,
  onClose,
  doc,
  debt,
}: {
  open: boolean;
  onClose: () => void;
  doc: Row;
  debt: number;
}) {
  const accounts = useAccounts();
  const qc = useQueryClient();
  const [account, setAccount] = useState('');
  const [amount, setAmount] = useState('');
  const m = useMutation({
    mutationFn: () =>
      http.post('/payments', {
        kind: 'customer_payment',
        cash_account_id: account || accounts.list[0]?.id,
        amount: parseNum(amount || debt),
        party_id: doc.customer_id,
        document_id: doc.id,
        note: doc.number,
      }),
    onSuccess: () => {
      toast.success('To‘lov qabul qilindi');
      void qc.invalidateQueries();
      onClose();
    },
    onError: (e: Error) => toast.error(e.message),
  });
  return (
    <Modal
      open={open}
      onClose={onClose}
      title={`To‘lov — ${doc.number}`}
      footer={
        <Button disabled={m.isPending} onClick={() => m.mutate()}>
          Qabul qilish
        </Button>
      }
    >
      <div className="grid gap-3">
        <Field label="Hisob">
          <Select value={account} onChange={(e) => setAccount(e.target.value)}>
            {accounts.list
              .filter((a) => a.currency === 'UZS')
              .map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name}
                </option>
              ))}
          </Select>
        </Field>
        <Field label={`Summa (qarz ${fmt(debt)})`}>
          <NumInput
            value={amount}
            placeholder={String(debt)}
            onChange={(e) => setAmount(e.target.value)}
          />
        </Field>
      </div>
    </Modal>
  );
}
