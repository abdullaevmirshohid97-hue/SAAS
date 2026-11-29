import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { toast } from 'sonner';
import { FileDown, Pencil, Plus, Printer, Wallet } from 'lucide-react';
import { Button, Card, CardContent, cn } from '@clary/ui-web';

import {
  Empty,
  Field,
  Loading,
  Modal,
  NumInput,
  PageHeader,
  Seg,
  Select,
  Table,
  Td,
  TextInput,
  Th,
} from '../components/ui';
import { http, type Paged, type Row } from '../lib/api';
import { useAccounts, useApp } from '../lib/ctx';
import { exportXlsx } from '../lib/excel';
import { dateOnly, DOC_TYPE, fmt, PAY_KIND, parseNum, today } from '../lib/format';
import { usePrint } from '../lib/print/use-print';

type T = 'customer' | 'supplier';
const PATH: Record<T, string> = { customer: '/customers', supplier: '/suppliers' };

/** Kontragentlar: xaridor va yetkazib beruvchilar, qarz daftari, akt sverka, qarz yoshi. */
export default function PartiesPage() {
  const { can } = useApp();
  const [type, setType] = useState<T>('customer');
  const [view, setView] = useState<'list' | 'debts'>('list');
  const [q, setQ] = useState('');
  const [debt, setDebt] = useState(false);
  const [edit, setEdit] = useState<Row | 'new' | null>(null);
  const [stmt, setStmt] = useState<Row | null>(null);
  const [pay, setPay] = useState<Row | null>(null);
  const list = useQuery({
    queryKey: [type === 'customer' ? 'customers' : 'suppliers', 'list', q, debt],
    queryFn: () => http.get<Paged>(PATH[type], { q, debt: debt ? '1' : undefined, limit: 500 }),
    enabled: view === 'list',
  });
  const debts = useQuery({
    queryKey: ['debts', type],
    queryFn: () => http.get<{ items: Row[]; totals: Row }>('/reports/debts', { type }),
    enabled: view === 'debts',
  });
  const items = list.data?.items ?? [];
  return (
    <div className="space-y-3">
      <PageHeader
        title="Kontragentlar"
        actions={
          <>
            <Seg
              value={type}
              onChange={setType}
              options={[
                { value: 'customer', label: 'Xaridorlar' },
                { value: 'supplier', label: 'Yetkazib beruvchilar' },
              ]}
            />
            <Seg
              value={view}
              onChange={setView}
              options={[
                { value: 'list', label: 'Ro‘yxat' },
                { value: 'debts', label: 'Qarz yoshi' },
              ]}
            />
            {can('parties.manage') && (
              <Button onClick={() => setEdit('new')}>
                <Plus className="h-4 w-4" /> Qo‘shish
              </Button>
            )}
          </>
        }
      />
      {view === 'list' ? (
        <>
          <Card>
            <CardContent className="flex flex-wrap items-center gap-3 p-3">
              <TextInput
                className="max-w-sm"
                value={q}
                onChange={(e) => setQ(e.target.value)}
                placeholder="Nomi, telefon, STIR"
              />
              <label className="flex items-center gap-2 text-sm">
                <input type="checkbox" checked={debt} onChange={(e) => setDebt(e.target.checked)} />{' '}
                Faqat qarzdorlar
              </label>
              <Button
                className="ml-auto"
                size="sm"
                variant="ghost"
                disabled={!items.length}
                onClick={() =>
                  void exportXlsx(
                    type === 'customer' ? 'xaridorlar.xlsx' : 'yetkazib-beruvchilar.xlsx',
                    items.map((x) => ({
                      Nomi: x.name,
                      Telefon: x.phone ?? '',
                      STIR: x.tax_id ?? '',
                      Qoldiq: Number(x.balance),
                    })),
                  )
                }
              >
                <FileDown className="h-4 w-4" /> Excel
              </Button>
            </CardContent>
          </Card>
          <Card>
            <CardContent className="p-0">
              {list.isLoading ? (
                <Loading />
              ) : items.length === 0 ? (
                <Empty>Hali yo‘q</Empty>
              ) : (
                <Table>
                  <thead>
                    <tr>
                      <Th>Nomi</Th>
                      <Th>Aloqa</Th>
                      {type === 'customer' && <Th>Narx turi</Th>}
                      {type === 'customer' && <Th right>Kredit limiti</Th>}
                      <Th right>{type === 'customer' ? 'Qarzi (bizga)' : 'Qarzimiz'}</Th>
                      <Th />
                    </tr>
                  </thead>
                  <tbody className="divide-y">
                    {items.map((x) => (
                      <tr key={x.id} className={cn(!x.is_active && 'opacity-50')}>
                        <Td>
                          <button
                            type="button"
                            className="font-medium hover:underline"
                            onClick={() => setStmt(x)}
                          >
                            {x.name}
                          </button>
                          <div className="text-muted-foreground text-xs">
                            {[x.code, x.tax_id && `STIR ${x.tax_id}`].filter(Boolean).join(' · ')}
                          </div>
                        </Td>
                        <Td>
                          {x.phone ?? ''}
                          <div className="text-muted-foreground text-xs">{x.address ?? ''}</div>
                        </Td>
                        {type === 'customer' && (
                          <Td>{x.price_type === 'wholesale' ? 'Ulgurji' : 'Chakana'}</Td>
                        )}
                        {type === 'customer' && (
                          <Td right>
                            {Number(x.credit_limit) ? fmt(x.credit_limit) : 'cheklanmagan'}
                          </Td>
                        )}
                        <Td
                          right
                          className={cn(
                            'font-semibold',
                            Number(x.balance) > 0
                              ? 'text-rose-600'
                              : Number(x.balance) < 0
                                ? 'text-emerald-600'
                                : '',
                          )}
                        >
                          {fmt(x.balance)}
                        </Td>
                        <Td right className="whitespace-nowrap">
                          {can('cash.manage') && (
                            <Button
                              size="sm"
                              variant="ghost"
                              title="To‘lov"
                              onClick={() => setPay(x)}
                            >
                              <Wallet className="h-4 w-4" />
                            </Button>
                          )}
                          {can('parties.manage') && (
                            <Button size="sm" variant="ghost" onClick={() => setEdit(x)}>
                              <Pencil className="h-4 w-4" />
                            </Button>
                          )}
                        </Td>
                      </tr>
                    ))}
                  </tbody>
                </Table>
              )}
            </CardContent>
          </Card>
        </>
      ) : (
        <Card>
          <CardContent className="p-0">
            {debts.isLoading ? (
              <Loading />
            ) : !debts.data?.items.length ? (
              <Empty>Qarz yo‘q</Empty>
            ) : (
              <Table>
                <thead>
                  <tr>
                    <Th>Nomi</Th>
                    <Th right>Jami</Th>
                    <Th right>0–30 kun</Th>
                    <Th right>31–60</Th>
                    <Th right>61–90</Th>
                    <Th right>90+</Th>
                    <Th>Eng eski</Th>
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {debts.data.items.map((x) => (
                    <tr
                      key={x.id}
                      className="hover:bg-muted/40 cursor-pointer"
                      onClick={() => setStmt(x)}
                    >
                      <Td className="font-medium">{x.name}</Td>
                      <Td right className="font-semibold">
                        {fmt(x.balance)}
                      </Td>
                      <Td right>{fmt(x.current)}</Td>
                      <Td right>{fmt(x.d30)}</Td>
                      <Td right className="text-amber-600">
                        {fmt(x.d60)}
                      </Td>
                      <Td right className="text-rose-600">
                        {fmt(x.d90)}
                      </Td>
                      <Td>{x.oldest ? dateOnly(x.oldest) : ''}</Td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr className="border-t font-semibold">
                    <Td>Jami</Td>
                    <Td right>{fmt(debts.data.totals.balance)}</Td>
                    <Td right>{fmt(debts.data.totals.current)}</Td>
                    <Td right>{fmt(debts.data.totals.d30)}</Td>
                    <Td right>{fmt(debts.data.totals.d60)}</Td>
                    <Td right>{fmt(debts.data.totals.d90)}</Td>
                    <Td />
                  </tr>
                </tfoot>
              </Table>
            )}
          </CardContent>
        </Card>
      )}
      {edit && (
        <PartyDialog
          type={type}
          party={edit === 'new' ? null : edit}
          onClose={() => setEdit(null)}
        />
      )}
      <StatementDialog
        type={type}
        party={stmt}
        onClose={() => setStmt(null)}
        onPay={(p) => setPay(p)}
      />
      <PartyPaymentDialog type={type} party={pay} onClose={() => setPay(null)} />
    </div>
  );
}

function PartyDialog({
  type,
  party,
  onClose,
}: {
  type: T;
  party: Row | null;
  onClose: () => void;
}) {
  const qc = useQueryClient();
  const [f, setF] = useState<Row>({});
  useEffect(() => {
    setF({
      name: party?.name ?? '',
      code: party?.code ?? '',
      tax_id: party?.tax_id ?? '',
      phone: party?.phone ?? '',
      email: party?.email ?? '',
      address: party?.address ?? '',
      note: party?.note ?? '',
      payment_terms_days: party?.payment_terms_days ?? '',
      credit_limit: party?.credit_limit ? String(Number(party.credit_limit)) : '',
      price_type: party?.price_type ?? 'retail',
      is_active: party?.is_active ?? true,
    });
  }, [party]);
  const set = (k: string) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) =>
    setF((s) => ({
      ...s,
      [k]: e.target.type === 'checkbox' ? (e.target as HTMLInputElement).checked : e.target.value,
    }));
  const save = useMutation({
    mutationFn: () => {
      const body: Row = {
        name: String(f.name).trim(),
        code: String(f.code).trim() || null,
        tax_id: String(f.tax_id).trim() || null,
        phone: String(f.phone).trim() || null,
        email: String(f.email).trim() || null,
        address: String(f.address).trim() || null,
        note: String(f.note).trim() || null,
        payment_terms_days:
          f.payment_terms_days === '' ? null : Math.round(parseNum(f.payment_terms_days)),
        is_active: !!f.is_active,
      };
      if (type === 'customer') {
        body.credit_limit = parseNum(f.credit_limit);
        body.price_type = f.price_type;
      }
      return party ? http.patch(`${PATH[type]}/${party.id}`, body) : http.post(PATH[type], body);
    },
    onSuccess: () => {
      toast.success('Saqlandi');
      void qc.invalidateQueries({ queryKey: [type === 'customer' ? 'customers' : 'suppliers'] });
      onClose();
    },
    onError: (e: Error) => toast.error(e.message),
  });
  return (
    <Modal
      open
      onClose={onClose}
      title={party ? party.name : type === 'customer' ? 'Yangi xaridor' : 'Yangi yetkazib beruvchi'}
      footer={
        <Button
          disabled={!String(f.name ?? '').trim() || save.isPending}
          onClick={() => save.mutate()}
        >
          Saqlash
        </Button>
      }
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Nomi *" className="sm:col-span-2">
          <TextInput value={f.name ?? ''} onChange={set('name')} autoFocus />
        </Field>
        <Field label="Telefon">
          <TextInput value={f.phone ?? ''} onChange={set('phone')} />
        </Field>
        <Field label="STIR (INN)">
          <TextInput value={f.tax_id ?? ''} onChange={set('tax_id')} />
        </Field>
        <Field label="Manzil" className="sm:col-span-2">
          <TextInput value={f.address ?? ''} onChange={set('address')} />
        </Field>
        <Field label="Kod">
          <TextInput value={f.code ?? ''} onChange={set('code')} />
        </Field>
        <Field label="To‘lov muddati (kun)">
          <NumInput value={f.payment_terms_days ?? ''} onChange={set('payment_terms_days')} />
        </Field>
        {type === 'customer' && (
          <>
            <Field label="Kredit limiti" hint="0 — cheklanmagan">
              <NumInput value={f.credit_limit ?? ''} onChange={set('credit_limit')} />
            </Field>
            <Field label="Narx turi">
              <Select value={f.price_type} onChange={set('price_type')}>
                <option value="retail">Chakana</option>
                <option value="wholesale">Ulgurji</option>
              </Select>
            </Field>
          </>
        )}
        <Field label="Email">
          <TextInput value={f.email ?? ''} onChange={set('email')} />
        </Field>
        <Field label="Izoh">
          <TextInput value={f.note ?? ''} onChange={set('note')} />
        </Field>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={!!f.is_active} onChange={set('is_active')} /> Faol
        </label>
      </div>
    </Modal>
  );
}

function StatementDialog({
  type,
  party,
  onClose,
  onPay,
}: {
  type: T;
  party: Row | null;
  onClose: () => void;
  onPay: (p: Row) => void;
}) {
  const { can } = useApp();
  const print = usePrint();
  const [from, setFrom] = useState(`${today().slice(0, 4)}-01-01`);
  const [to, setTo] = useState(today());
  const s = useQuery({
    queryKey: ['statement', type, party?.id, from, to],
    queryFn: () => http.get<Row>(`${PATH[type]}/${party!.id}/statement`, { from, to }),
    enabled: !!party,
  });
  const d = s.data;
  return (
    <Modal open={!!party} onClose={onClose} wide title={`Akt sverka — ${party?.name ?? ''}`}>
      <div className="flex flex-wrap items-end gap-2">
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
        <Button variant="outline" disabled={!d} onClick={() => d && void print.statement(d)}>
          <Printer className="h-4 w-4" /> Chop etish (A4)
        </Button>
        {can('cash.manage') && party && (
          <Button variant="secondary" onClick={() => onPay(party)}>
            <Wallet className="h-4 w-4" /> To‘lov
          </Button>
        )}
      </div>
      {s.isLoading || !d ? (
        <Loading />
      ) : (
        <>
          <div className="grid grid-cols-4 gap-2 text-sm">
            <div>
              <div className="text-muted-foreground text-xs">Davr boshi</div>
              <b>{fmt(d.opening)}</b>
            </div>
            <div>
              <div className="text-muted-foreground text-xs">Oshdi</div>
              <b>{fmt(d.debit)}</b>
            </div>
            <div>
              <div className="text-muted-foreground text-xs">Kamaydi</div>
              <b>{fmt(d.credit)}</b>
            </div>
            <div>
              <div className="text-muted-foreground text-xs">Davr oxiri</div>
              <b className={Number(d.closing) > 0 ? 'text-rose-600' : ''}>{fmt(d.closing)}</b>
            </div>
          </div>
          <Table>
            <thead>
              <tr>
                <Th>Sana</Th>
                <Th>Hujjat</Th>
                <Th right>Oshdi</Th>
                <Th right>Kamaydi</Th>
                <Th right>Qoldiq</Th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {(d.entries as Row[]).map((e) => (
                <tr key={e.id}>
                  <Td>{dateOnly(e.occurred_on)}</Td>
                  <Td>
                    {e.document_id ? (
                      <Link
                        to={`/documents/${e.document_id}`}
                        className="hover:underline"
                        onClick={onClose}
                      >
                        {e.document_number}
                      </Link>
                    ) : (
                      e.payment_number
                    )}
                    <div className="text-muted-foreground text-xs">
                      {e.doc_type
                        ? DOC_TYPE[e.doc_type]?.short
                        : (PAY_KIND[e.entry_type] ?? e.entry_type)}
                      {e.account_name ? ` · ${e.account_name}` : ''}
                    </div>
                  </Td>
                  <Td right>{Number(e.amount) > 0 ? fmt(e.amount) : ''}</Td>
                  <Td right>{Number(e.amount) < 0 ? fmt(-Number(e.amount)) : ''}</Td>
                  <Td right className="font-medium">
                    {fmt(e.balance)}
                  </Td>
                </tr>
              ))}
            </tbody>
          </Table>
          <div className="text-muted-foreground text-xs">
            Qarz yoshi: 0–30 kun {fmt(d.aging.current)} · 31–60 {fmt(d.aging.d30)} · 61–90{' '}
            {fmt(d.aging.d60)} · 90+ {fmt(d.aging.d90)}
          </div>
        </>
      )}
    </Modal>
  );
}

export function PartyPaymentDialog({
  type,
  party,
  onClose,
}: {
  type: T;
  party: Row | null;
  onClose: () => void;
}) {
  const accounts = useAccounts();
  const { ctx } = useApp();
  const qc = useQueryClient();
  const [account, setAccount] = useState('');
  const [amount, setAmount] = useState('');
  const [note, setNote] = useState('');
  useEffect(() => {
    setAmount(party && Number(party.balance) > 0 ? String(Number(party.balance)) : '');
    setNote('');
  }, [party]);
  const acc = accounts.list.find((a) => a.id === account) ?? accounts.list[0];
  const m = useMutation({
    mutationFn: () =>
      http.post('/payments', {
        kind: type === 'customer' ? 'customer_payment' : 'supplier_payment',
        cash_account_id: acc?.id,
        amount: parseNum(amount),
        currency: acc?.currency ?? 'UZS',
        rate: acc?.currency === 'USD' ? ctx.settings.usd_rate : undefined,
        party_id: party!.id,
        note: note || null,
      }),
    onSuccess: () => {
      toast.success('To‘lov yozildi');
      void qc.invalidateQueries();
      onClose();
    },
    onError: (e: Error) => toast.error(e.message),
  });
  return (
    <Modal
      open={!!party}
      onClose={onClose}
      title={
        type === 'customer'
          ? `Xaridordan to‘lov — ${party?.name ?? ''}`
          : `Yetkazib beruvchiga to‘lov — ${party?.name ?? ''}`
      }
      footer={
        <Button
          disabled={!(parseNum(amount) > 0) || !acc || m.isPending}
          onClick={() => m.mutate()}
        >
          Saqlash
        </Button>
      }
    >
      <div className="grid gap-3">
        <div className="text-sm">
          Joriy qoldiq: <b>{fmt(party?.balance)}</b>
        </div>
        <Field label="Hisob">
          <Select value={acc?.id ?? ''} onChange={(e) => setAccount(e.target.value)}>
            {accounts.list.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name} ({a.currency})
              </option>
            ))}
          </Select>
        </Field>
        <Field label={`Summa${acc?.currency === 'USD' ? ' ($)' : ''}`}>
          <NumInput value={amount} onChange={(e) => setAmount(e.target.value)} autoFocus />
        </Field>
        <Field label="Izoh">
          <TextInput value={note} onChange={(e) => setNote(e.target.value)} />
        </Field>
      </div>
    </Modal>
  );
}
