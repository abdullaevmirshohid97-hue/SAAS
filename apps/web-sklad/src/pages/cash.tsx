import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { toast } from 'sonner';
import { ArrowRightLeft, FileDown, Minus, Plus, Trash2 } from 'lucide-react';
import { Button, Card, CardContent, cn } from '@clary/ui-web';

import {
  askReason,
  Empty,
  Field,
  Loading,
  Modal,
  NumInput,
  PageHeader,
  Select,
  Table,
  Td,
  TextInput,
  Th,
} from '../components/ui';
import { http, type Row } from '../lib/api';
import { useAccounts, useApp } from '../lib/ctx';
import { exportXlsx } from '../lib/excel';
import { ACCOUNT_KIND, dt, fmt, PAY_KIND, parseNum, today } from '../lib/format';

/** Pul va kassa: hisoblar qoldig'i, to'lovlar jurnali, xarajat/kirim, inkasatsiya, storno. */
export default function CashPage() {
  const { can } = useApp();
  const qc = useQueryClient();
  const accounts = useQuery({
    queryKey: ['accounts'],
    queryFn: () => http.get<Row[]>('/cash/accounts'),
  });
  const [from, setFrom] = useState(today());
  const [to, setTo] = useState(today());
  const [account, setAccount] = useState('');
  const [kind, setKind] = useState('');
  const [dlg, setDlg] = useState<'expense' | 'income' | 'transfer' | 'account' | null>(null);
  const pays = useQuery({
    queryKey: ['payments', from, to, account, kind],
    queryFn: () =>
      http.get<{ items: Row[]; by_account: Row[] }>('/payments', {
        from,
        to,
        account_id: account,
        kind,
        limit: 500,
      }),
  });
  const cancel = useMutation({
    mutationFn: ({ id, reason }: { id: string; reason: string }) =>
      http.post(`/payments/${id}/cancel`, { reason }),
    onSuccess: () => {
      toast.success('Storno qilindi');
      void qc.invalidateQueries();
    },
    onError: (e: Error) => toast.error(e.message),
  });
  const items = pays.data?.items ?? [];
  return (
    <div className="space-y-3">
      <PageHeader
        title="Pul va kassa"
        actions={
          can('cash.manage') ? (
            <>
              <Button onClick={() => setDlg('expense')}>
                <Minus className="h-4 w-4" /> Xarajat
              </Button>
              <Button variant="outline" onClick={() => setDlg('income')}>
                <Plus className="h-4 w-4" /> Kirim
              </Button>
              <Button variant="outline" onClick={() => setDlg('transfer')}>
                <ArrowRightLeft className="h-4 w-4" /> Inkasatsiya / o‘tkazma
              </Button>
              {can('settings.manage') && (
                <Button variant="ghost" onClick={() => setDlg('account')}>
                  Hisob qo‘shish
                </Button>
              )}
            </>
          ) : null
        }
      />
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
        {(accounts.data ?? [])
          .filter((a) => a.is_active)
          .map((a) => (
            <button
              key={a.id}
              type="button"
              onClick={() => setAccount((cur) => (cur === a.id ? '' : a.id))}
              className={cn(
                'bg-card rounded-xl border p-4 text-left',
                account === a.id && 'ring-primary ring-2',
              )}
            >
              <div className="text-muted-foreground text-xs uppercase">
                {a.name} · {ACCOUNT_KIND[a.kind] ?? a.kind}
              </div>
              <div className="mt-1 text-xl font-semibold tabular-nums">
                {a.balance === undefined ? '—' : fmt(a.balance)}{' '}
                <span className="text-sm">{a.currency === 'UZS' ? 'so‘m' : a.currency}</span>
              </div>
            </button>
          ))}
      </div>
      <Card>
        <CardContent className="grid gap-2 p-3 md:grid-cols-4">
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
            <Select value={kind} onChange={(e) => setKind(e.target.value)}>
              <option value="">Hammasi</option>
              {Object.entries(PAY_KIND).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </Select>
          </Field>
          <div className="flex items-end justify-end">
            <Button
              size="sm"
              variant="ghost"
              disabled={!items.length}
              onClick={() =>
                void exportXlsx(
                  'tolovlar.xlsx',
                  items.map((p) => ({
                    Vaqt: dt(p.created_at),
                    Raqam: p.number,
                    Turi: PAY_KIND[p.kind] ?? p.kind,
                    Hisob: p.account_name,
                    Kontragent: p.party_name ?? '',
                    Kirim: p.direction === 'in' ? Number(p.amount_currency) : '',
                    Chiqim: p.direction === 'out' ? Number(p.amount_currency) : '',
                    Izoh: p.note ?? p.category ?? '',
                  })),
                )
              }
            >
              <FileDown className="h-4 w-4" /> Excel
            </Button>
          </div>
        </CardContent>
      </Card>
      {pays.data && (
        <div className="grid gap-2 text-sm sm:grid-cols-3 lg:grid-cols-5">
          {pays.data.by_account
            .filter((a) => Number(a.income) || Number(a.expense))
            .map((a) => (
              <div key={a.id} className="rounded-md border p-2">
                <div className="font-medium">{a.name}</div>
                <div className="text-emerald-600">+{fmt(a.income)}</div>
                <div className="text-rose-600">−{fmt(a.expense)}</div>
              </div>
            ))}
        </div>
      )}
      <Card>
        <CardContent className="p-0">
          {pays.isLoading ? (
            <Loading />
          ) : items.length === 0 ? (
            <Empty>Bu davrda to‘lov yo‘q</Empty>
          ) : (
            <Table>
              <thead>
                <tr>
                  <Th>Vaqt</Th>
                  <Th>Turi</Th>
                  <Th>Hisob</Th>
                  <Th>Kontragent / izoh</Th>
                  <Th right>Summa</Th>
                  <Th />
                </tr>
              </thead>
              <tbody className="divide-y">
                {items.map((p) => (
                  <tr
                    key={p.id}
                    className={cn((p.status === 'cancelled' || p.reverses_id) && 'opacity-60')}
                  >
                    <Td className="whitespace-nowrap text-xs">
                      {dt(p.created_at)}
                      <div className="text-muted-foreground">{p.number}</div>
                    </Td>
                    <Td>
                      {PAY_KIND[p.kind] ?? p.kind}
                      {p.reverses_id ? (
                        <span className="text-rose-600"> (storno)</span>
                      ) : p.status === 'cancelled' ? (
                        <span className="text-rose-600"> (bekor)</span>
                      ) : null}
                    </Td>
                    <Td>{p.account_name}</Td>
                    <Td>
                      {p.party_name ?? ''}
                      {p.document_id ? (
                        <Link to={`/documents/${p.document_id}`} className="ml-1 text-xs underline">
                          {p.document_number}
                        </Link>
                      ) : null}
                      <div className="text-muted-foreground text-xs">
                        {[p.category, p.note].filter(Boolean).join(' · ')}
                      </div>
                    </Td>
                    <Td
                      right
                      className={cn(
                        'font-semibold',
                        p.direction === 'in' ? 'text-emerald-600' : 'text-rose-600',
                      )}
                    >
                      {p.direction === 'in' ? '+' : '−'}
                      {fmt(p.amount_currency)} {p.currency !== 'UZS' ? p.currency : ''}
                    </Td>
                    <Td right>
                      {can('cash.manage') &&
                        !p.reverses_id &&
                        p.status === 'posted' &&
                        !['sale', 'refund'].includes(p.kind) && (
                          <Button
                            size="sm"
                            variant="ghost"
                            onClick={() => {
                              const reason = askReason('Storno sababi:');
                              if (reason) cancel.mutate({ id: p.id, reason });
                            }}
                          >
                            <Trash2 className="h-4 w-4 text-rose-600" />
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
      {(dlg === 'expense' || dlg === 'income') && (
        <MoneyDialog kind={dlg} onClose={() => setDlg(null)} />
      )}
      {dlg === 'transfer' && <TransferDialog onClose={() => setDlg(null)} />}
      {dlg === 'account' && <AccountDialog onClose={() => setDlg(null)} />}
    </div>
  );
}

function MoneyDialog({ kind, onClose }: { kind: 'expense' | 'income'; onClose: () => void }) {
  const { ctx } = useApp();
  const accounts = useAccounts();
  const qc = useQueryClient();
  const [account, setAccount] = useState('');
  const [amount, setAmount] = useState('');
  const [category, setCategory] = useState(
    kind === 'expense' ? (ctx.settings.expense_categories?.[0] ?? '') : '',
  );
  const [note, setNote] = useState('');
  const acc =
    accounts.list.find((a) => a.id === account) ??
    accounts.list.find((a) => a.kind === 'cash') ??
    accounts.list[0];
  const m = useMutation({
    mutationFn: () =>
      http.post('/payments', {
        kind,
        cash_account_id: acc?.id,
        amount: parseNum(amount),
        currency: acc?.currency ?? 'UZS',
        rate: acc?.currency === 'USD' ? ctx.settings.usd_rate : undefined,
        category: category || null,
        note: note || null,
      }),
    onSuccess: () => {
      toast.success('Yozildi');
      void qc.invalidateQueries();
      onClose();
    },
    onError: (e: Error) => toast.error(e.message),
  });
  return (
    <Modal
      open
      onClose={onClose}
      title={kind === 'expense' ? 'Xarajat' : 'Boshqa kirim'}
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
        <Field label="Hisob">
          <Select value={acc?.id ?? ''} onChange={(e) => setAccount(e.target.value)}>
            {accounts.list.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Summa">
          <NumInput value={amount} onChange={(e) => setAmount(e.target.value)} autoFocus />
        </Field>
        {kind === 'expense' && (
          <Field label="Xarajat turi">
            <Select value={category} onChange={(e) => setCategory(e.target.value)}>
              {(ctx.settings.expense_categories ?? []).map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </Select>
          </Field>
        )}
        <Field label="Izoh">
          <TextInput value={note} onChange={(e) => setNote(e.target.value)} />
        </Field>
      </div>
    </Modal>
  );
}

function TransferDialog({ onClose }: { onClose: () => void }) {
  const accounts = useAccounts();
  const qc = useQueryClient();
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [amount, setAmount] = useState('');
  const [note, setNote] = useState('');
  const m = useMutation({
    mutationFn: () =>
      http.post('/payments/transfer', {
        from_account_id: from,
        to_account_id: to,
        amount: parseNum(amount),
        note: note || null,
      }),
    onSuccess: () => {
      toast.success('O‘tkazildi');
      void qc.invalidateQueries();
      onClose();
    },
    onError: (e: Error) => toast.error(e.message),
  });
  return (
    <Modal
      open
      onClose={onClose}
      title="Inkasatsiya / hisoblararo o‘tkazma"
      footer={
        <Button
          disabled={!from || !to || from === to || !(parseNum(amount) > 0) || m.isPending}
          onClick={() => m.mutate()}
        >
          O‘tkazish
        </Button>
      }
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Qayerdan">
          <Select value={from} onChange={(e) => setFrom(e.target.value)}>
            <option value="">—</option>
            {accounts.list.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name} ({fmt(a.balance)})
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Qayerga">
          <Select value={to} onChange={(e) => setTo(e.target.value)}>
            <option value="">—</option>
            {accounts.list
              .filter((a) => a.id !== from)
              .map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name}
                </option>
              ))}
          </Select>
        </Field>
        <Field label="Summa">
          <NumInput value={amount} onChange={(e) => setAmount(e.target.value)} />
        </Field>
        <Field label="Izoh">
          <TextInput
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="Bankka topshirildi…"
          />
        </Field>
      </div>
    </Modal>
  );
}

function AccountDialog({ onClose }: { onClose: () => void }) {
  const qc = useQueryClient();
  const [f, setF] = useState({ code: '', name: '', kind: 'cash', currency: 'UZS' });
  const m = useMutation({
    mutationFn: () => http.post('/cash/accounts', { ...f, code: f.code.toUpperCase() }),
    onSuccess: () => {
      toast.success('Hisob qo‘shildi');
      void qc.invalidateQueries({ queryKey: ['accounts'] });
      onClose();
    },
    onError: (e: Error) => toast.error(e.message),
  });
  return (
    <Modal
      open
      onClose={onClose}
      title="Yangi kassa hisobi"
      footer={
        <Button disabled={!f.code || !f.name || m.isPending} onClick={() => m.mutate()}>
          Qo‘shish
        </Button>
      }
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Kod (lotin, katta)">
          <TextInput
            value={f.code}
            onChange={(e) =>
              setF({ ...f, code: e.target.value.toUpperCase().replace(/[^A-Z0-9_]/g, '') })
            }
            placeholder="USD_KASSA"
          />
        </Field>
        <Field label="Nomi">
          <TextInput value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} />
        </Field>
        <Field label="Turi">
          <Select value={f.kind} onChange={(e) => setF({ ...f, kind: e.target.value })}>
            {Object.entries(ACCOUNT_KIND).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Valyuta">
          <Select value={f.currency} onChange={(e) => setF({ ...f, currency: e.target.value })}>
            <option value="UZS">So‘m</option>
            <option value="USD">Dollar</option>
          </Select>
        </Field>
      </div>
    </Modal>
  );
}
