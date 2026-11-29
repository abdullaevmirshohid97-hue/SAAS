import { useEffect, useMemo, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Button } from '@clary/ui-web';

import { http, type Row } from '../lib/api';
import { useAccounts, useApp } from '../lib/ctx';
import { fmt, parseNum, qty, uid, unit } from '../lib/format';
import { usePrint } from '../lib/print/use-print';
import { Field, Modal, NumInput, Select, Table, Td, Th } from './ui';

/** Vozvrat: asl chekdagi qatorlardan qaytariladigan miqdor + pul qaytarish. */
export function ReturnDialog({ sale, onClose }: { sale: Row | null; onClose: () => void }) {
  const { device } = useApp();
  const accounts = useAccounts();
  const print = usePrint();
  const qc = useQueryClient();
  const [q, setQ] = useState<Record<string, string>>({});
  const [reason, setReason] = useState('');
  const [account, setAccount] = useState('');
  const [refund, setRefund] = useState('');
  const walkin = !sale?.customer_id || sale?.customer_code === 'WALKIN';

  useEffect(() => {
    setQ({});
    setReason('');
    setRefund('');
  }, [sale?.id]);
  useEffect(() => {
    if (!account && accounts.list.length) {
      setAccount(
        device.default_cash_account_id ??
          (accounts.list.find((a) => a.kind === 'cash')?.id as string) ??
          accounts.list[0]!.id,
      );
    }
  }, [accounts.list, account, device.default_cash_account_id]);

  const lines = (sale?.lines ?? []) as Row[];
  const value = useMemo(
    () =>
      Math.round(
        lines.reduce((s, l) => {
          const n = parseNum(q[l.id]);
          const unitNet = Number(l.quantity) > 0 ? Number(l.amount) / Number(l.quantity) : 0;
          return s + n * unitNet;
        }, 0) * 100,
      ) / 100,
    [lines, q],
  );
  useEffect(() => setRefund(value ? String(value) : ''), [value]);

  const save = useMutation({
    mutationFn: () =>
      http.post<Row>('/pos/returns', {
        idempotency_key: uid(),
        source_document_id: sale!.id,
        reason,
        lines: lines
          .filter((l) => parseNum(q[l.id]) > 0)
          .map((l) => ({ source_line_id: l.id, quantity: parseNum(q[l.id]) })),
        refunds:
          parseNum(refund) > 0 ? [{ cash_account_id: account, amount: parseNum(refund) }] : [],
      }),
    onSuccess: (r) => {
      toast.success(`Vozvrat ${r.number} — ${fmt(r.total)} so‘m`);
      if (device.receipt.auto_print) void print.receipt(r);
      void qc.invalidateQueries();
      onClose();
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const bad = lines.some((l) => parseNum(q[l.id]) > Number(l.returnable_qty ?? l.quantity) + 1e-9);
  return (
    <Modal
      open={!!sale}
      onClose={onClose}
      wide
      title={`Vozvrat — ${sale?.number ?? ''}`}
      footer={
        <>
          <Button variant="outline" onClick={onClose}>
            Bekor
          </Button>
          <Button
            disabled={!value || bad || reason.trim().length < 2 || save.isPending}
            onClick={() => save.mutate()}
          >
            Qaytarish {value ? `(${fmt(value)})` : ''}
          </Button>
        </>
      }
    >
      <Table>
        <thead>
          <tr>
            <Th>Mahsulot</Th>
            <Th right>Sotilgan</Th>
            <Th right>Qaytarish mumkin</Th>
            <Th right>Qaytariladi</Th>
          </tr>
        </thead>
        <tbody className="divide-y">
          {lines.map((l) => (
            <tr key={l.id}>
              <Td>
                {l.product_name}
                <div className="text-muted-foreground text-xs">
                  {fmt(Number(l.amount) / Number(l.quantity || 1))} / {unit(l.base_unit)}
                </div>
              </Td>
              <Td right>{qty(l.quantity)}</Td>
              <Td right>{qty(l.returnable_qty ?? l.quantity)}</Td>
              <Td right className="w-32">
                <NumInput
                  value={q[l.id] ?? ''}
                  onChange={(e) => setQ((s) => ({ ...s, [l.id]: e.target.value }))}
                  placeholder="0"
                  disabled={Number(l.returnable_qty ?? l.quantity) <= 0}
                />
              </Td>
            </tr>
          ))}
        </tbody>
      </Table>
      <div className="grid gap-3 sm:grid-cols-3">
        <Field label="Sabab *" className="sm:col-span-3">
          <input
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            className="bg-background h-9 rounded-md border px-3 text-sm"
            placeholder="Brak, xaridor fikrini o‘zgartirdi…"
          />
        </Field>
        <Field label="Pul qaytarish hisobi">
          <Select value={account} onChange={(e) => setAccount(e.target.value)}>
            {accounts.list.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name}
              </option>
            ))}
          </Select>
        </Field>
        <Field
          label="Qaytariladigan pul"
          hint={
            walkin
              ? 'Chakana xaridorga to‘liq qaytariladi'
              : 'Kam bo‘lsa — farq xaridor qarzidan ayiriladi'
          }
        >
          <NumInput value={refund} disabled={walkin} onChange={(e) => setRefund(e.target.value)} />
        </Field>
      </div>
    </Modal>
  );
}
