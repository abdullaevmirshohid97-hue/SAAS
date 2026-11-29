import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { FileDown, Plus } from 'lucide-react';
import { Button, Card, CardContent } from '@clary/ui-web';

import { DocEditor, type DocType } from '../components/doc-editor';
import {
  Empty,
  ErrorText,
  Field,
  Loading,
  PageHeader,
  Pager,
  Select,
  StatusBadge,
  Table,
  Td,
  TextInput,
  Th,
} from '../components/ui';
import { http, type Paged } from '../lib/api';
import { useApp, useWarehouses } from '../lib/ctx';
import { exportXlsx } from '../lib/excel';
import { dateOnly, DOC_TYPE, dt, fmt } from '../lib/format';

const NEW: Array<{ type: DocType; perm: string; label: string }> = [
  { type: 'receipt', perm: 'docs.receipt', label: 'Kirim' },
  { type: 'issue', perm: 'docs.issue', label: 'Hisobdan chiqarish' },
  { type: 'transfer', perm: 'docs.transfer', label: 'Ko‘chirish' },
  { type: 'return_out', perm: 'docs.return_out', label: 'Yetkazib beruvchiga qaytarish' },
  { type: 'count', perm: 'docs.count', label: 'Inventarizatsiya' },
  { type: 'opening', perm: 'docs.opening', label: 'Boshlang‘ich qoldiq' },
];

const STOCK_TYPES = 'receipt,issue,transfer,return_out,count,opening';

/** Kirim / chiqim — ombor hujjatlari (Oracle: material transactions) jurnali va yangi hujjat. */
export default function DocumentsPage() {
  const { can } = useApp();
  const nav = useNavigate();
  const [sp, setSp] = useSearchParams();
  const whs = useWarehouses(true);
  const [type, setType] = useState(sp.get('type') ?? '');
  const [status, setStatus] = useState(sp.get('status') ?? '');
  const [warehouse, setWarehouse] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [q, setQ] = useState('');
  const [offset, setOffset] = useState(0);
  const [editor, setEditor] = useState<DocType | null>(null);
  const limit = 50;

  useEffect(() => {
    const n = sp.get('new') as DocType | null;
    if (n && NEW.some((x) => x.type === n && can(x.perm))) {
      setEditor(n);
      sp.delete('new');
      setSp(sp, { replace: true });
    }
  }, [sp, setSp, can]);
  useEffect(() => setOffset(0), [type, status, warehouse, from, to, q]);

  const list = useQuery({
    queryKey: ['documents', type, status, warehouse, from, to, q, offset],
    queryFn: () =>
      http.get<Paged>('/documents', {
        types: type || STOCK_TYPES,
        status,
        warehouse_id: warehouse,
        from,
        to,
        q,
        limit,
        offset,
      }),
  });
  const items = list.data?.items ?? [];

  return (
    <div className="space-y-3">
      <PageHeader
        title="Kirim / chiqim"
        subtitle="Har amal — hujjat: qoralama → o‘tkazish → (kerak bo‘lsa) storno. Tarix o‘zgarmaydi."
        actions={NEW.filter((n) => can(n.perm)).map((n) => (
          <Button
            key={n.type}
            size="sm"
            variant={n.type === 'receipt' ? 'default' : 'outline'}
            onClick={() => setEditor(n.type)}
          >
            <Plus className="h-4 w-4" /> {n.label}
          </Button>
        ))}
      />
      <Card>
        <CardContent className="grid gap-2 p-3 md:grid-cols-6">
          <Field label="Turi">
            <Select value={type} onChange={(e) => setType(e.target.value)}>
              <option value="">Hammasi</option>
              {NEW.map((n) => (
                <option key={n.type} value={n.type}>
                  {DOC_TYPE[n.type]?.short}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Holat">
            <Select value={status} onChange={(e) => setStatus(e.target.value)}>
              <option value="">Hammasi</option>
              <option value="draft">Qoralama</option>
              <option value="in_transit">Yo‘lda</option>
              <option value="posted">O‘tkazilgan</option>
              <option value="cancelled">Bekor qilingan</option>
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
          <Field label="Qidirish">
            <TextInput
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Raqam, faktura, izoh"
            />
          </Field>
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
                  'hujjatlar.xlsx',
                  items.map((d) => ({
                    Sana: d.doc_date,
                    Raqam: d.number,
                    Turi: DOC_TYPE[d.doc_type]?.short ?? d.doc_type,
                    Holat: d.status,
                    Ombor: d.warehouse_name,
                    'Qabul ombori': d.to_warehouse_name ?? '',
                    Kontragent: d.supplier_name ?? d.customer_name ?? '',
                    Faktura: d.external_ref ?? '',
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
          ) : list.isError ? (
            <ErrorText error={list.error} />
          ) : items.length === 0 ? (
            <Empty>Hujjat yo‘q. Yuqoridagi tugmalar bilan yangi hujjat yarating.</Empty>
          ) : (
            <Table>
              <thead>
                <tr>
                  <Th>Sana</Th>
                  <Th>Hujjat</Th>
                  <Th>Ombor</Th>
                  <Th>Kontragent / sabab</Th>
                  <Th>Holat</Th>
                  <Th right>Qator</Th>
                  <Th right>Summa</Th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {items.map((d) => (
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
                      <Link
                        to={`/documents/${d.id}`}
                        className="font-medium hover:underline"
                        onClick={(e) => e.stopPropagation()}
                      >
                        {d.number}
                      </Link>
                      <div className="text-muted-foreground text-xs">
                        {DOC_TYPE[d.doc_type]?.short}
                      </div>
                    </Td>
                    <Td>
                      {d.warehouse_name}
                      {d.to_warehouse_name ? (
                        <span className="text-muted-foreground"> → {d.to_warehouse_name}</span>
                      ) : null}
                    </Td>
                    <Td>
                      {d.supplier_name ??
                        (d.customer_name !== 'Chakana xaridor' ? d.customer_name : '') ??
                        ''}
                      {d.reason ? (
                        <div className="text-muted-foreground text-xs">{d.reason}</div>
                      ) : null}
                      {d.external_ref ? (
                        <div className="text-muted-foreground text-xs">№ {d.external_ref}</div>
                      ) : null}
                    </Td>
                    <Td>
                      <StatusBadge status={d.status} />
                    </Td>
                    <Td right>{d.line_count}</Td>
                    <Td right className="font-medium">
                      {Number(d.total_base) ? fmt(d.total_base) : '—'}
                    </Td>
                  </tr>
                ))}
              </tbody>
            </Table>
          )}
          <Pager total={list.data?.total ?? 0} limit={limit} offset={offset} onChange={setOffset} />
        </CardContent>
      </Card>
      {editor && (
        <DocEditor
          open
          type={editor}
          onClose={() => setEditor(null)}
          onSaved={(r) => {
            if (r.id) nav(`/documents/${r.id}`);
          }}
        />
      )}
    </div>
  );
}
