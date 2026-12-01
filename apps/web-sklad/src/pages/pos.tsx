import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import {
  Banknote,
  CreditCard,
  Minus,
  PauseCircle,
  Plus,
  Printer,
  QrCode,
  RotateCcw,
  Trash2,
  Undo2,
  Wallet,
} from 'lucide-react';
import { Badge, Button, Card, CardContent, cn } from '@clary/ui-web';

import { PartySelect, ProductPicker, type Picked } from '../components/product-picker';
import { ReturnDialog } from '../components/return-dialog';
import {
  askReason,
  Empty,
  Field,
  Loading,
  Modal,
  NumInput,
  PageHeader,
  Seg,
  Select,
  StatusBadge,
  Table,
  Td,
  Th,
} from '../components/ui';
import { http, type Paged, type Product, type Row } from '../lib/api';
import { useAccounts, useApp, useDefaultWarehouse, useWarehouses } from '../lib/ctx';
import { deviceKey } from '../lib/device';
import { dt, fmt, money, parseNum, qty, today, uid, unit } from '../lib/format';
import { usePrint } from '../lib/print/use-print';
import { openDrawer } from '../lib/print/printer';

// =============================================================================
// Kassa (POS): skaner → savat → to'lov → chek (avtomatik). Jurnal: cheklar,
// qayta chop etish, vozvrat, storno. Smena: ochish, X/Z hisobot, yopish.
// =============================================================================

type Line = {
  key: string;
  product: Product;
  /** sale_price — qadoq (quti/blok) narxi belgilangan bo'lsa */
  units: Array<{ name: string; factor: number; sale_price?: number | null }>;
  factor: number;
  unitLabel: string | null;
  count: string;
  price: string; // tanlangan birlik narxi
  discount: string;
  lot_id: string | null;
  /** Markirovka (DataMatrix) kodlari — har sotilgan dona (eski savatlarda yo'q) */
  codes?: string[];
};

const CART_KEY = `clary.sklad.cart.${deviceKey()}`;
const PARK_KEY = `clary.sklad.parked.${deviceKey()}`;

function listPrice(p: Product, priceType: 'retail' | 'wholesale') {
  return Number(priceType === 'wholesale' ? (p.wholesale_price ?? p.sale_price) : p.sale_price);
}

/** Birlik narxi: qadoqning o'z narxi (quti narxi) bo'lsa — o'sha, aks holda dona narxi × soni. */
function unitListPrice(
  p: Product,
  u: { factor: number; sale_price?: number | null },
  priceType: 'retail' | 'wholesale',
) {
  if (u.factor !== 1 && u.sale_price) return u.sale_price;
  return Math.round(listPrice(p, priceType) * u.factor * 100) / 100;
}

function unitsOf(p: Product): Line['units'] {
  return [
    { name: unit(p.base_unit), factor: 1, sale_price: null },
    ...(p.units ?? []).map((u) => ({
      name: u.name,
      factor: Number(u.factor),
      sale_price: u.sale_price == null || u.sale_price === '' ? null : Number(u.sale_price),
    })),
  ];
}

function lineTotal(l: Line) {
  return Math.max(
    0,
    Math.round((parseNum(l.count) * parseNum(l.price) - parseNum(l.discount)) * 100) / 100,
  );
}

export default function PosPage() {
  const { can } = useApp();
  const [tab, setTab] = useState<'sell' | 'journal' | 'shift'>('sell');
  return (
    <div className="space-y-3">
      <PageHeader
        title="Kassa"
        actions={
          <Seg
            value={tab}
            onChange={setTab}
            options={[
              { value: 'sell', label: 'Sotuv' },
              { value: 'journal', label: 'Jurnal' },
              { value: 'shift', label: 'Smena', hidden: !can('shifts.manage') },
            ]}
          />
        }
      />
      {tab === 'sell' ? <SellTab /> : tab === 'journal' ? <JournalTab /> : <ShiftTab />}
    </div>
  );
}

function useShift() {
  return useQuery({
    queryKey: ['shift', 'current'],
    queryFn: () => http.get<{ shift: Row | null }>('/shifts/current'),
  });
}

// -----------------------------------------------------------------------------
// Sotuv
// -----------------------------------------------------------------------------
function SellTab() {
  const { ctx, can, device } = useApp();
  const qc = useQueryClient();
  const print = usePrint();
  const whs = useWarehouses();
  const defWh = useDefaultWarehouse();
  const shift = useShift();
  const [warehouse, setWarehouse] = useState('');
  const [customer, setCustomer] = useState<{ id: string | null; row?: Row }>({ id: null });
  const [priceType, setPriceType] = useState<'retail' | 'wholesale'>('retail');
  const [lines, setLines] = useState<Line[]>(() => {
    try {
      return JSON.parse(localStorage.getItem(CART_KEY) ?? '[]') as Line[];
    } catch {
      return [];
    }
  });
  const [payOpen, setPayOpen] = useState(false);
  const [last, setLast] = useState<Row | null>(null);
  const pickRef = useRef<HTMLInputElement>(null);
  const idem = useRef(uid());

  useEffect(() => {
    if (!warehouse && defWh) setWarehouse(defWh);
  }, [defWh, warehouse]);
  useEffect(() => {
    localStorage.setItem(CART_KEY, JSON.stringify(lines));
  }, [lines]);
  useEffect(() => {
    if (customer.row?.price_type) setPriceType(customer.row.price_type);
  }, [customer.row]);

  const needShift = ctx.settings.require_shift && !shift.data?.shift;

  // Skaner tez kod yuborsa ham savat holati yo'qolmasin (markirovka takrorini aniq tekshirish).
  const linesRef = useRef(lines);
  linesRef.current = lines;
  const add = useCallback(
    (p: Picked) => {
      const prod = p.product;
      if (!prod.is_active) toast.warning(`${prod.name}: arxivda`);
      const cur = linesRef.current;
      const mk = p.marking ?? null;
      let next: Line[];
      if (mk) {
        // Markirovka kodi — aniq bir dona: takror yoki allaqachon sotilgani rad etiladi.
        if (mk.status === 'sold' || mk.status === 'written_off') {
          toast.error(
            mk.status === 'sold' ? 'Bu dona allaqachon sotilgan' : 'Bu dona hisobdan chiqarilgan',
          );
          return;
        }
        if (cur.some((l) => l.codes?.includes(mk.raw))) {
          toast.warning('Bu dona allaqachon savatda');
          return;
        }
        const base = (l: Line) => parseNum(l.count) * l.factor;
        const hole = cur.findIndex(
          (l) => l.product.id === prod.id && (l.codes?.length ?? 0) < base(l),
        );
        const j = cur.findIndex((l) => l.product.id === prod.id && l.factor === 1);
        if (hole >= 0)
          next = cur.map((l, k) =>
            k === hole ? { ...l, codes: [...(l.codes ?? []), mk.raw] } : l,
          );
        else if (j >= 0)
          next = cur.map((l, k) =>
            k === j
              ? { ...l, count: String(parseNum(l.count) + 1), codes: [...(l.codes ?? []), mk.raw] }
              : l,
          );
        else next = [...cur, newLine(prod, null, p.lot?.lot_id ?? null, [mk.raw])];
      } else {
        const factor = p.unit?.factor ?? 1;
        const i = cur.findIndex(
          (l) =>
            l.product.id === prod.id && l.factor === factor && l.lot_id === (p.lot?.lot_id ?? null),
        );
        next =
          i >= 0
            ? cur.map((l, k) => (k === i ? { ...l, count: String(parseNum(l.count) + 1) } : l))
            : [...cur, newLine(prod, p.unit, p.lot?.lot_id ?? null, [])];
      }
      linesRef.current = next;
      setLines(next);

      function newLine(
        prod: Product,
        u: Picked['unit'],
        lotId: string | null,
        codes: string[],
      ): Line {
        const units = unitsOf(prod);
        const factor = u?.factor ?? 1;
        const uu = units.find((x) => x.factor === factor) ?? {
          factor,
          sale_price: u?.sale_price ?? null,
        };
        return {
          key: uid(),
          product: prod,
          units,
          factor,
          unitLabel: u?.name ?? null,
          count: '1',
          // Quti kodi skanerlansa — quti narxi (belgilangan bo'lsa), aks holda dona × soni.
          price: String(
            unitListPrice(prod, { ...uu, sale_price: u?.sale_price ?? uu.sale_price }, priceType),
          ),
          discount: '',
          lot_id: lotId,
          codes,
        };
      }
    },
    [priceType],
  );

  // Narx turi (chakana/ulgurji) o'zgarsa — qatorlar narxi shu turga o'tadi.
  useEffect(() => {
    setLines((cur) =>
      cur.map((l) => ({
        ...l,
        price: String(
          unitListPrice(
            l.product,
            l.units.find((u) => u.factor === l.factor) ?? { factor: l.factor },
            priceType,
          ),
        ),
      })),
    );
  }, [priceType]);

  const upd = (key: string, patch: Partial<Line>) =>
    setLines((cur) => cur.map((l) => (l.key === key ? { ...l, ...patch } : l)));
  const total = useMemo(
    () => Math.round(lines.reduce((s, l) => s + lineTotal(l), 0) * 100) / 100,
    [lines],
  );
  const discount = useMemo(() => lines.reduce((s, l) => s + parseNum(l.discount), 0), [lines]);

  const checkout = useMutation({
    mutationFn: (payments: Array<{ cash_account_id: string; amount: number }>) =>
      http.post<Row>('/pos/checkout', {
        idempotency_key: idem.current,
        warehouse_id: warehouse,
        customer_id: customer.id,
        price_type: priceType,
        lines: lines.map((l) => ({
          product_id: l.product.id,
          quantity: Math.round(parseNum(l.count) * l.factor * 1000) / 1000,
          price: Math.round((parseNum(l.price) / l.factor) * 10000) / 10000,
          discount: parseNum(l.discount),
          unit_label: l.factor !== 1 ? l.unitLabel : null,
          unit_factor: l.factor,
          lot_id: l.lot_id,
          marking_codes: l.codes?.length ? l.codes : undefined,
        })),
        payments,
        tendered: payments.reduce((s, p) => s + p.amount, 0),
      }),
    onSuccess: (r) => {
      toast.success(
        `Sotildi: ${r.number} — ${money(r.total)}${Number(r.meta?.change) > 0 ? ` · qaytim ${fmt(r.meta.change)}` : ''}`,
      );
      setLast(r);
      setLines([]);
      setCustomer({ id: null });
      setPayOpen(false);
      idem.current = uid();
      if (device.receipt.auto_print) void print.receipt(r);
      if (device.receipt.open_drawer) void openDrawer(device.receipt).catch(() => undefined);
      void qc.invalidateQueries({ queryKey: ['products'] });
      void qc.invalidateQueries({ queryKey: ['shift'] });
      void qc.invalidateQueries({ queryKey: ['pos-journal'] });
      setTimeout(() => pickRef.current?.focus(), 50);
    },
    onError: (e: Error) => {
      toast.error(e.message);
      idem.current = uid();
    },
  });

  const accounts = useAccounts();
  const cashAcc =
    (device.default_cash_account_id &&
      accounts.list.find((a) => a.id === device.default_cash_account_id)) ||
    accounts.list.find((a) => a.kind === 'cash');
  const canSell =
    lines.length > 0 && !!warehouse && !needShift && lines.every((l) => parseNum(l.count) > 0);

  // Klaviatura: F8 — to'lov, F9 — naqd (aniq summa), F2 — qidiruv, Esc — savatni tozalash.
  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      if (e.key === 'F2') {
        e.preventDefault();
        pickRef.current?.focus();
      } else if (e.key === 'F8' && canSell) {
        e.preventDefault();
        setPayOpen(true);
      } else if (e.key === 'F9' && canSell && cashAcc && !checkout.isPending) {
        e.preventDefault();
        checkout.mutate([{ cash_account_id: cashAcc.id as string, amount: total }]);
      }
    };
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, [canSell, cashAcc, checkout, total]);

  const park = () => {
    if (!lines.length) return;
    const parked = JSON.parse(localStorage.getItem(PARK_KEY) ?? '[]') as Array<{
      at: string;
      lines: Line[];
      customer: typeof customer;
    }>;
    parked.unshift({ at: new Date().toISOString(), lines, customer });
    localStorage.setItem(PARK_KEY, JSON.stringify(parked.slice(0, 10)));
    setLines([]);
    setCustomer({ id: null });
    toast.success('Savat kechiktirildi');
  };
  const [parkedOpen, setParkedOpen] = useState(false);

  return (
    <div className="grid gap-3 xl:grid-cols-[1fr_360px]">
      <div className="space-y-3">
        <Card>
          <CardContent className="grid gap-2 p-3 md:grid-cols-[200px_1fr_auto]">
            <Select
              value={warehouse}
              onChange={(e) => setWarehouse(e.target.value)}
              disabled={lines.length > 0}
            >
              {whs.list.map((w) => (
                <option key={w.id} value={w.id}>
                  {w.name}
                </option>
              ))}
            </Select>
            <PartySelect
              type="customer"
              value={customer.id}
              onChange={(id, row) => setCustomer({ id, row })}
            />
            <Seg
              value={priceType}
              onChange={setPriceType}
              options={[
                { value: 'retail', label: 'Chakana' },
                { value: 'wholesale', label: 'Ulgurji' },
              ]}
            />
          </CardContent>
        </Card>
        {needShift ? (
          <Card>
            <CardContent className="flex flex-wrap items-center justify-between gap-2 p-4">
              <span className="text-sm">Sotish uchun smena ochilishi kerak.</span>
              <OpenShiftButton />
            </CardContent>
          </Card>
        ) : null}
        <ProductPicker
          onPick={add}
          warehouseId={warehouse}
          autoFocus
          inputRef={pickRef}
          scanPriority={5}
        />
        <Card>
          <CardContent className="p-0">
            {lines.length === 0 ? (
              <Empty>
                Savat bo‘sh. Shtrix-kodni skanerlang yoki mahsulot nomini yozing.
                <div className="mt-2 text-xs">F2 — qidiruv · F8 — to‘lov · F9 — naqd</div>
              </Empty>
            ) : (
              <Table>
                <thead>
                  <tr>
                    <Th>Mahsulot</Th>
                    <Th right>Miqdor</Th>
                    <Th>Birlik</Th>
                    <Th right>Narx</Th>
                    {can('pos.discount') && <Th right>Chegirma</Th>}
                    <Th right>Summa</Th>
                    <Th />
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {lines.map((l) => {
                    const need = parseNum(l.count) * l.factor;
                    const short = need > Number(l.product.available ?? 0) + 1e-9;
                    return (
                      <tr key={l.key}>
                        <Td>
                          <div className="font-medium">{l.product.name}</div>
                          <div
                            className={cn(
                              'text-xs',
                              short ? 'text-rose-600' : 'text-muted-foreground',
                            )}
                          >
                            {l.product.sku} · qoldiq {qty(l.product.available)}{' '}
                            {unit(l.product.base_unit)}
                            {short ? ' — yetmaydi!' : ''}
                          </div>
                          {(l.product.marking_required || (l.codes?.length ?? 0) > 0) && (
                            <div
                              className={cn(
                                'mt-0.5 inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-xs font-medium',
                                (l.codes?.length ?? 0) >= need
                                  ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300'
                                  : 'bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300',
                              )}
                              title="Har donaning DataMatrix kodini skanerlang"
                            >
                              <QrCode className="h-3 w-3" /> markirovka {l.codes?.length ?? 0}/
                              {qty(need)}
                            </div>
                          )}
                        </Td>
                        <Td right className="w-40">
                          <div className="flex items-center gap-1">
                            <Button
                              size="icon"
                              variant="outline"
                              className="h-8 w-8"
                              onClick={() =>
                                upd(l.key, { count: String(Math.max(0, parseNum(l.count) - 1)) })
                              }
                            >
                              <Minus className="h-3 w-3" />
                            </Button>
                            <NumInput
                              className="h-8"
                              value={l.count}
                              onChange={(e) => upd(l.key, { count: e.target.value })}
                            />
                            <Button
                              size="icon"
                              variant="outline"
                              className="h-8 w-8"
                              onClick={() => upd(l.key, { count: String(parseNum(l.count) + 1) })}
                            >
                              <Plus className="h-3 w-3" />
                            </Button>
                          </div>
                        </Td>
                        <Td className="w-28">
                          {l.units.length > 1 ? (
                            <Select
                              className="h-8"
                              value={String(l.factor)}
                              onChange={(e) => {
                                const f = Number(e.target.value);
                                const u = l.units.find((x) => x.factor === f)!;
                                upd(l.key, {
                                  factor: f,
                                  unitLabel: f === 1 ? null : u.name,
                                  price: String(unitListPrice(l.product, u, priceType)),
                                });
                              }}
                            >
                              {l.units.map((u) => (
                                <option key={u.factor} value={u.factor}>
                                  {u.name}
                                  {u.factor !== 1 ? ` (${u.factor})` : ''}
                                </option>
                              ))}
                            </Select>
                          ) : (
                            <span className="text-muted-foreground text-xs">
                              {unit(l.product.base_unit)}
                            </span>
                          )}
                        </Td>
                        <Td right className="w-32">
                          {can('pos.price_edit') ? (
                            <NumInput
                              className="h-8"
                              value={l.price}
                              onChange={(e) => upd(l.key, { price: e.target.value })}
                            />
                          ) : (
                            fmt(l.price)
                          )}
                        </Td>
                        {can('pos.discount') && (
                          <Td right className="w-28">
                            <NumInput
                              className="h-8"
                              value={l.discount}
                              placeholder="0"
                              onChange={(e) => upd(l.key, { discount: e.target.value })}
                            />
                          </Td>
                        )}
                        <Td right className="font-semibold">
                          {fmt(lineTotal(l))}
                        </Td>
                        <Td right>
                          <Button
                            size="icon"
                            variant="ghost"
                            className="h-8 w-8"
                            onClick={() => setLines((c) => c.filter((x) => x.key !== l.key))}
                          >
                            <Trash2 className="h-4 w-4" />
                          </Button>
                        </Td>
                      </tr>
                    );
                  })}
                </tbody>
              </Table>
            )}
          </CardContent>
        </Card>
      </div>

      <div className="space-y-3">
        <Card>
          <CardContent className="space-y-3 p-4">
            <div className="flex justify-between text-sm">
              <span>Pozitsiya</span>
              <span>{lines.length}</span>
            </div>
            {discount > 0 && (
              <div className="flex justify-between text-sm">
                <span>Chegirma</span>
                <span>−{fmt(discount)}</span>
              </div>
            )}
            <div className="flex items-end justify-between">
              <span className="text-sm">Jami</span>
              <span className="text-3xl font-bold tabular-nums">{fmt(total)}</span>
            </div>
            {customer.row && Number(customer.row.balance) !== 0 ? (
              <div className="text-muted-foreground text-xs">
                {customer.row.name} qarzi:{' '}
                <b className="text-rose-600">{fmt(customer.row.balance)}</b>
              </div>
            ) : null}
            <div className="grid grid-cols-2 gap-2">
              <Button
                size="lg"
                className="h-14 text-base"
                disabled={!canSell || !cashAcc || checkout.isPending}
                onClick={() =>
                  checkout.mutate([{ cash_account_id: cashAcc!.id as string, amount: total }])
                }
              >
                <Banknote className="h-5 w-5" /> Naqd <span className="text-xs opacity-70">F9</span>
              </Button>
              <Button
                size="lg"
                variant="secondary"
                className="h-14 text-base"
                disabled={!canSell || checkout.isPending}
                onClick={() => setPayOpen(true)}
              >
                <CreditCard className="h-5 w-5" /> To‘lov{' '}
                <span className="text-xs opacity-70">F8</span>
              </Button>
            </div>
            <div className="flex flex-wrap gap-2">
              <Button variant="outline" size="sm" disabled={!lines.length} onClick={park}>
                <PauseCircle className="h-4 w-4" /> Kechiktirish
              </Button>
              <Button variant="outline" size="sm" onClick={() => setParkedOpen(true)}>
                <RotateCcw className="h-4 w-4" /> Kechiktirilganlar
              </Button>
              <Button
                variant="ghost"
                size="sm"
                disabled={!lines.length}
                onClick={() => {
                  if (window.confirm('Savat tozalansinmi?')) setLines([]);
                }}
              >
                <Trash2 className="h-4 w-4" /> Tozalash
              </Button>
            </div>
          </CardContent>
        </Card>
        {last ? (
          <Card>
            <CardContent className="space-y-2 p-4 text-sm">
              <div className="flex items-center justify-between">
                <span>
                  Oxirgi chek: <b>{last.number}</b>
                </span>
                <span className="font-semibold">{fmt(last.total)}</span>
              </div>
              {Number(last.meta?.change) > 0 && (
                <div className="text-lg font-bold text-emerald-600">
                  Qaytim: {fmt(last.meta.change)}
                </div>
              )}
              <Button
                size="sm"
                variant="outline"
                onClick={() => void print.receipt(last, { copy: true })}
              >
                <Printer className="h-4 w-4" /> Chekni qayta chiqarish
              </Button>
            </CardContent>
          </Card>
        ) : null}
        {shift.data?.shift ? (
          <div className="text-muted-foreground text-xs">
            Smena {shift.data.shift.number} · {dt(shift.data.shift.opened_at)}
          </div>
        ) : null}
      </div>

      <PayDialog
        open={payOpen}
        onClose={() => setPayOpen(false)}
        total={total}
        customer={customer.row}
        busy={checkout.isPending}
        onPay={(p) => checkout.mutate(p)}
      />
      <ParkedDialog
        open={parkedOpen}
        onClose={() => setParkedOpen(false)}
        onRestore={(l, c) => {
          setLines(l);
          setCustomer(c);
        }}
        busy={lines.length > 0}
      />
    </div>
  );
}

function PayDialog({
  open,
  onClose,
  total,
  customer,
  busy,
  onPay,
}: {
  open: boolean;
  onClose: () => void;
  total: number;
  customer?: Row;
  busy: boolean;
  onPay: (p: Array<{ cash_account_id: string; amount: number }>) => void;
}) {
  const { can } = useApp();
  const accounts = useAccounts();
  const [amounts, setAmounts] = useState<Record<string, string>>({});
  useEffect(() => {
    if (open) setAmounts({});
  }, [open]);
  const list = accounts.list.filter((a) => a.currency === 'UZS');
  const sum = list.reduce((s, a) => s + parseNum(amounts[a.id]), 0);
  const cashSum = list
    .filter((a) => a.kind === 'cash')
    .reduce((s, a) => s + parseNum(amounts[a.id]), 0);
  const over = Math.max(0, Math.round((sum - total) * 100) / 100);
  const debt = Math.max(0, Math.round((total - sum) * 100) / 100);
  const overBad = over > cashSum + 0.004;
  const debtOk = debt <= 0.004 || (!!customer && can('pos.credit'));
  const rest = (id: string) => {
    const others = list.filter((a) => a.id !== id).reduce((s, a) => s + parseNum(amounts[a.id]), 0);
    setAmounts((m) => ({
      ...m,
      [id]: String(Math.max(0, Math.round((total - others) * 100) / 100)),
    }));
  };
  return (
    <Modal
      open={open}
      onClose={onClose}
      title={`To‘lov — ${fmt(total)} so‘m`}
      footer={
        <>
          <Button variant="outline" onClick={onClose}>
            Bekor
          </Button>
          <Button
            disabled={busy || overBad || !debtOk}
            onClick={() =>
              onPay(
                list
                  .filter((a) => parseNum(amounts[a.id]) > 0)
                  .map((a) => ({
                    cash_account_id: a.id as string,
                    amount: parseNum(amounts[a.id]),
                  })),
              )
            }
          >
            {debt > 0.004 ? `Qarzga: ${fmt(debt)}` : 'Sotish'}
          </Button>
        </>
      }
    >
      <div className="space-y-2">
        {list.map((a) => (
          <div key={a.id} className="flex items-center gap-2">
            <span className="w-32 text-sm">{a.name}</span>
            <NumInput
              value={amounts[a.id] ?? ''}
              placeholder="0"
              onChange={(e) => setAmounts((m) => ({ ...m, [a.id]: e.target.value }))}
              autoFocus={a.kind === 'cash'}
            />
            <Button size="sm" variant="outline" onClick={() => rest(a.id as string)}>
              Qolgani
            </Button>
          </div>
        ))}
        <div className="mt-2 space-y-1 rounded-md border p-3 text-sm">
          <div className="flex justify-between">
            <span>Berildi</span>
            <b>{fmt(sum)}</b>
          </div>
          {over > 0 && (
            <div
              className={cn(
                'flex justify-between text-lg font-bold',
                overBad ? 'text-rose-600' : 'text-emerald-600',
              )}
            >
              <span>Qaytim</span>
              <span>{fmt(over)}</span>
            </div>
          )}
          {debt > 0.004 && (
            <div
              className={cn('flex justify-between', debtOk ? 'text-amber-600' : 'text-rose-600')}
            >
              <span>{customer ? 'Qarzga qoladi' : 'Yetmaydi (qarz uchun xaridor tanlang)'}</span>
              <b>{fmt(debt)}</b>
            </div>
          )}
          {overBad && (
            <div className="text-xs text-rose-600">
              Karta/Click bilan ortiqcha to‘lab bo‘lmaydi — qaytim faqat naqddan
            </div>
          )}
          {debt > 0.004 && customer && !can('pos.credit') && (
            <div className="text-xs text-rose-600">Qarzga sotish ruxsati yo‘q</div>
          )}
        </div>
      </div>
    </Modal>
  );
}

function ParkedDialog({
  open,
  onClose,
  onRestore,
  busy,
}: {
  open: boolean;
  onClose: () => void;
  onRestore: (l: Line[], c: { id: string | null; row?: Row }) => void;
  busy: boolean;
}) {
  const [list, setList] = useState<
    Array<{ at: string; lines: Line[]; customer: { id: string | null; row?: Row } }>
  >([]);
  useEffect(() => {
    if (open) setList(JSON.parse(localStorage.getItem(PARK_KEY) ?? '[]'));
  }, [open]);
  const save = (l: typeof list) => {
    setList(l);
    localStorage.setItem(PARK_KEY, JSON.stringify(l));
  };
  return (
    <Modal open={open} onClose={onClose} title="Kechiktirilgan savatlar">
      {list.length === 0 ? (
        <Empty>Kechiktirilgan savat yo‘q</Empty>
      ) : (
        <ul className="divide-y text-sm">
          {list.map((p, i) => (
            <li key={p.at} className="flex items-center justify-between gap-2 py-2">
              <span>
                {dt(p.at)} · {p.lines.length} ta ·{' '}
                <b>{fmt(p.lines.reduce((s, l) => s + lineTotal(l), 0))}</b>
                {p.customer.row ? ` · ${p.customer.row.name}` : ''}
              </span>
              <span className="flex gap-1">
                <Button
                  size="sm"
                  disabled={busy}
                  onClick={() => {
                    onRestore(p.lines, p.customer);
                    save(list.filter((_, j) => j !== i));
                    onClose();
                  }}
                >
                  Qaytarish
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => save(list.filter((_, j) => j !== i))}
                >
                  <Trash2 className="h-4 w-4" />
                </Button>
              </span>
            </li>
          ))}
        </ul>
      )}
      {busy && (
        <p className="text-xs text-amber-600">Avval joriy savatni tugating yoki kechiktiring.</p>
      )}
    </Modal>
  );
}

// -----------------------------------------------------------------------------
// Jurnal: cheklar (bugun / smena), qayta chop etish, vozvrat, storno
// -----------------------------------------------------------------------------
function JournalTab() {
  const { can } = useApp();
  const print = usePrint();
  const qc = useQueryClient();
  const [from, setFrom] = useState(today());
  const [to, setTo] = useState(today());
  const [code, setCode] = useState('');
  const [retSale, setRetSale] = useState<Row | null>(null);
  const list = useQuery({
    queryKey: ['pos-journal', from, to],
    queryFn: () => http.get<Paged>('/documents', { types: 'sale,return_in', from, to, limit: 300 }),
  });
  const findSale = async (c: string) => {
    try {
      const r = await http.get<Row>('/pos/find', { code: c });
      setRetSale(r);
    } catch (e) {
      toast.error((e as Error).message);
    }
  };
  const reprint = async (id: string) => {
    try {
      const r = await http.get<Row>(`/pos/receipt/${id}`);
      await print.receipt(r, { copy: true });
    } catch (e) {
      toast.error((e as Error).message);
    }
  };
  const cancel = useMutation({
    mutationFn: ({ id, reason }: { id: string; reason: string }) =>
      http.post(`/documents/${id}/cancel`, { reason }),
    onSuccess: () => {
      toast.success('Bekor qilindi (storno)');
      void qc.invalidateQueries();
    },
    onError: (e: Error) => toast.error(e.message),
  });
  const items = list.data?.items ?? [];
  const sum = items
    .filter((d) => d.status === 'posted')
    .reduce((s, d) => s + (d.doc_type === 'sale' ? 1 : -1) * Number(d.total_base), 0);
  return (
    <div className="space-y-3">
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
          {can('pos.return') && (
            <form
              className="flex items-end gap-2"
              onSubmit={(e) => {
                e.preventDefault();
                if (code.trim()) void findSale(code.trim());
              }}
            >
              <Field label="Vozvrat: chek raqami yoki QR">
                <input
                  value={code}
                  onChange={(e) => setCode(e.target.value)}
                  placeholder="S-2026-000123"
                  className="bg-background h-9 w-56 rounded-md border px-3 text-sm"
                />
              </Field>
              <Button type="submit" variant="outline">
                <Undo2 className="h-4 w-4" /> Topish
              </Button>
            </form>
          )}
          <div className="ml-auto text-right text-sm">
            Sof sotuv: <b className="text-lg">{fmt(sum)}</b>
          </div>
        </CardContent>
      </Card>
      <Card>
        <CardContent className="p-0">
          {list.isLoading ? (
            <Loading />
          ) : items.length === 0 ? (
            <Empty>Bu davrda chek yo‘q</Empty>
          ) : (
            <Table>
              <thead>
                <tr>
                  <Th>Vaqt</Th>
                  <Th>Chek</Th>
                  <Th>Xaridor</Th>
                  <Th>Holat</Th>
                  <Th right>Summa</Th>
                  <Th right>To‘langan</Th>
                  <Th />
                </tr>
              </thead>
              <tbody className="divide-y">
                {items.map((d) => (
                  <tr key={d.id} className={d.status === 'cancelled' ? 'opacity-50' : ''}>
                    <Td className="text-muted-foreground whitespace-nowrap text-xs">
                      {dt(d.created_at)}
                    </Td>
                    <Td>
                      <span className="font-medium">{d.number}</span>
                      {d.doc_type === 'return_in' && (
                        <Badge variant="warning" className="ml-1">
                          vozvrat
                        </Badge>
                      )}
                    </Td>
                    <Td>
                      {d.customer_name === 'Chakana xaridor' ? (
                        <span className="text-muted-foreground">Chakana</span>
                      ) : (
                        d.customer_name
                      )}
                    </Td>
                    <Td>
                      <StatusBadge status={d.status} />
                    </Td>
                    <Td right className="font-semibold">
                      {d.doc_type === 'return_in' ? '−' : ''}
                      {fmt(d.total_base)}
                    </Td>
                    <Td right>{fmt(d.paid_base)}</Td>
                    <Td right className="whitespace-nowrap">
                      <Button
                        size="sm"
                        variant="ghost"
                        title="Chekni qayta chiqarish"
                        onClick={() => void reprint(d.id)}
                      >
                        <Printer className="h-4 w-4" />
                      </Button>
                      {d.doc_type === 'sale' && d.status === 'posted' && can('pos.return') && (
                        <Button
                          size="sm"
                          variant="ghost"
                          title="Vozvrat"
                          onClick={() => void findSale(d.number)}
                        >
                          <Undo2 className="h-4 w-4" />
                        </Button>
                      )}
                      {d.status === 'posted' && can('docs.cancel') && (
                        <Button
                          size="sm"
                          variant="ghost"
                          title="Bekor qilish (storno)"
                          onClick={() => {
                            const reason = askReason(
                              `${d.number} bekor qilinsinmi? Sababini yozing:`,
                            );
                            if (reason) cancel.mutate({ id: d.id, reason });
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
      <ReturnDialog sale={retSale} onClose={() => setRetSale(null)} />
    </div>
  );
}

// -----------------------------------------------------------------------------
// Smena
// -----------------------------------------------------------------------------
function OpenShiftButton() {
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const [cash, setCash] = useState('');
  const m = useMutation({
    mutationFn: () => http.post<Row>('/shifts/open', { opening_cash: parseNum(cash) }),
    onSuccess: (r) => {
      toast.success(`Smena ochildi: ${r.number}`);
      setOpen(false);
      void qc.invalidateQueries({ queryKey: ['shift'] });
    },
    onError: (e: Error) => toast.error(e.message),
  });
  return (
    <>
      <Button onClick={() => setOpen(true)}>
        <Wallet className="h-4 w-4" /> Smena ochish
      </Button>
      <Modal
        open={open}
        onClose={() => setOpen(false)}
        title="Smena ochish"
        footer={
          <Button disabled={m.isPending} onClick={() => m.mutate()}>
            Ochish
          </Button>
        }
      >
        <Field label="Kassadagi boshlang‘ich naqd">
          <NumInput
            value={cash}
            onChange={(e) => setCash(e.target.value)}
            placeholder="0"
            autoFocus
          />
        </Field>
      </Modal>
    </>
  );
}

function ShiftTab() {
  const print = usePrint();
  const qc = useQueryClient();
  const shift = useShift();
  const history = useQuery({
    queryKey: ['shift', 'list'],
    queryFn: () => http.get<Row[]>('/shifts', { limit: 30 }),
  });
  const [closing, setClosing] = useState('');
  const s = shift.data?.shift;
  const close = useMutation({
    mutationFn: () => http.post<Row>(`/shifts/${s!.id}/close`, { closing_cash: parseNum(closing) }),
    onSuccess: async (r) => {
      toast.success(`Smena yopildi. Farq: ${fmt(r.diff)}`);
      const full = await http.get<Row>(`/shifts/${r.id}`);
      void print.shift(full);
      setClosing('');
      void qc.invalidateQueries({ queryKey: ['shift'] });
    },
    onError: (e: Error) => toast.error(e.message),
  });
  if (shift.isLoading) return <Loading />;
  return (
    <div className="grid gap-3 lg:grid-cols-2">
      <Card>
        <CardContent className="space-y-3 p-4">
          {!s ? (
            <div className="flex items-center justify-between">
              <span className="text-sm">Ochiq smena yo‘q.</span>
              <OpenShiftButton />
            </div>
          ) : (
            <>
              <div className="flex items-center justify-between">
                <div>
                  <div className="font-semibold">Smena {s.number}</div>
                  <div className="text-muted-foreground text-xs">Ochildi: {dt(s.opened_at)}</div>
                </div>
                <Button variant="outline" size="sm" onClick={() => void print.shift(s)}>
                  <Printer className="h-4 w-4" /> X-hisobot
                </Button>
              </div>
              <dl className="grid grid-cols-2 gap-x-4 gap-y-1 text-sm">
                <dt>Sotuvlar</dt>
                <dd className="text-right">
                  {s.totals.sales_count} · <b>{fmt(s.totals.sales_total)}</b>
                </dd>
                <dt>Vozvratlar</dt>
                <dd className="text-right">
                  {s.totals.returns_count} · {fmt(s.totals.returns_total)}
                </dd>
                {(s.totals.accounts as Row[]).map((a) => (
                  <Fragment key={a.id}>
                    <dt>{a.name}</dt>
                    <dd className="text-right">{fmt(a.net)}</dd>
                  </Fragment>
                ))}
                <dt>Boshlang‘ich naqd</dt>
                <dd className="text-right">{fmt(s.opening_cash)}</dd>
                <dt className="font-semibold">Kutilgan naqd</dt>
                <dd className="text-right text-lg font-bold">{fmt(s.expected_cash)}</dd>
              </dl>
              <div className="flex items-end gap-2 border-t pt-3">
                <Field label="Sanalgan naqd" className="flex-1">
                  <NumInput
                    value={closing}
                    onChange={(e) => setClosing(e.target.value)}
                    placeholder={String(s.expected_cash)}
                  />
                </Field>
                <Button
                  disabled={close.isPending || closing === ''}
                  onClick={() => {
                    if (window.confirm('Smena yopilsinmi? Z-hisobot chiqariladi.')) close.mutate();
                  }}
                >
                  Smenani yopish
                </Button>
              </div>
              {closing !== '' && (
                <div
                  className={cn(
                    'text-sm',
                    parseNum(closing) - Number(s.expected_cash) === 0
                      ? 'text-emerald-600'
                      : 'text-amber-600',
                  )}
                >
                  Farq: {fmt(parseNum(closing) - Number(s.expected_cash))}
                </div>
              )}
            </>
          )}
        </CardContent>
      </Card>
      <Card>
        <CardContent className="p-0">
          <div className="border-b p-3 text-sm font-medium">Smenalar tarixi</div>
          <Table>
            <thead>
              <tr>
                <Th>Smena</Th>
                <Th>Kassir</Th>
                <Th right>Sotuv</Th>
                <Th right>Farq</Th>
                <Th />
              </tr>
            </thead>
            <tbody className="divide-y">
              {(history.data ?? []).map((h) => (
                <tr key={h.id}>
                  <Td>
                    <div className="font-medium">{h.number}</div>
                    <div className="text-muted-foreground text-xs">{dt(h.opened_at)}</div>
                  </Td>
                  <Td>{h.user_name ?? '—'}</Td>
                  <Td right>{h.totals ? fmt(h.totals.sales_total) : '—'}</Td>
                  <Td right>
                    {h.status === 'closed' ? (
                      fmt(Number(h.closing_cash) - Number(h.expected_cash))
                    ) : (
                      <Badge variant="info">ochiq</Badge>
                    )}
                  </Td>
                  <Td right>
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={async () => {
                        const full = await http.get<Row>(`/shifts/${h.id}`);
                        void print.shift(full);
                      }}
                    >
                      <Printer className="h-4 w-4" />
                    </Button>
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
