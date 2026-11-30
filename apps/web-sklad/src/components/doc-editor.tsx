import { useEffect, useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Download, Trash2 } from 'lucide-react';
import { Button, cn } from '@clary/ui-web';

import { ApiError, http, type Product, type Row } from '../lib/api';
import { useApp, useDefaultWarehouse, useWarehouses } from '../lib/ctx';
import { DOC_TYPE, fmt, parseNum, qty, today, uid, unit } from '../lib/format';
import { Thumb } from './media';
import { PartySelect, ProductPicker, type Picked } from './product-picker';
import { Field, Modal, NumInput, Select, Table, Td, TextInput, Th } from './ui';

// =============================================================================
// Hujjat muharriri: kirim, chiqim, ko'chirish, qaytarish, inventarizatsiya,
// boshlang'ich qoldiq, ulgurji sotuv. Qoralama saqlash yoki darhol o'tkazish.
// =============================================================================

export type DocType =
  | 'receipt'
  | 'issue'
  | 'transfer'
  | 'return_out'
  | 'count'
  | 'opening'
  | 'sale';

type L = {
  key: string;
  product: Product;
  units: Array<{ name: string; factor: number }>;
  factor: number;
  unitLabel: string | null;
  count: string;
  price: string;
  discount: string;
  lot_no: string;
  expiry_date: string;
  lot_id: string | null;
  system?: number;
};

const PRICED: DocType[] = ['receipt', 'opening', 'return_out', 'sale'];

function unitsOf(p: Product) {
  return [
    { name: unit(p.base_unit), factor: 1 },
    ...((p.units ?? []) as Array<{ name: string; factor: string }>).map((u) => ({
      name: u.name,
      factor: Number(u.factor),
    })),
  ];
}

function defaultPrice(type: DocType, p: Product, priceType: 'retail' | 'wholesale') {
  if (type === 'sale')
    return Number(priceType === 'wholesale' ? (p.wholesale_price ?? p.sale_price) : p.sale_price);
  if (type === 'receipt' || type === 'opening' || type === 'return_out') {
    return Number(p.last_cost ?? 0) || Number(p.purchase_price ?? 0);
  }
  return 0;
}

export function DocEditor({
  open,
  type,
  doc,
  onClose,
  onSaved,
}: {
  open: boolean;
  type: DocType;
  doc?: Row | null;
  onClose: () => void;
  onSaved?: (r: Row) => void;
}) {
  const { ctx } = useApp();
  const qc = useQueryClient();
  const whs = useWarehouses();
  const defWh = useDefaultWarehouse();
  const [warehouse, setWarehouse] = useState('');
  const [toWarehouse, setToWarehouse] = useState('');
  const [supplier, setSupplier] = useState<string | null>(null);
  const [customer, setCustomer] = useState<string | null>(null);
  const [priceType, setPriceType] = useState<'retail' | 'wholesale'>('wholesale');
  const [reason, setReason] = useState('');
  const [externalRef, setExternalRef] = useState('');
  const [currency, setCurrency] = useState<'UZS' | 'USD'>('UZS');
  const [rate, setRate] = useState('');
  const [extra, setExtra] = useState('');
  const [docDate, setDocDate] = useState('');
  const [note, setNote] = useState('');
  const [receiveNow, setReceiveNow] = useState(true);
  const [blind, setBlind] = useState(false);
  const [lines, setLines] = useState<L[]>([]);

  // Tahrir: qoralamani yuklash.
  useEffect(() => {
    if (!open) return;
    if (doc) {
      setWarehouse(doc.warehouse_id);
      setToWarehouse(doc.to_warehouse_id ?? '');
      setSupplier(doc.supplier_id ?? null);
      setCustomer(doc.customer_code === 'WALKIN' ? null : (doc.customer_id ?? null));
      setPriceType(doc.price_type ?? 'wholesale');
      setReason(doc.reason ?? '');
      setExternalRef(doc.external_ref ?? '');
      setCurrency(doc.currency ?? 'UZS');
      setRate(doc.currency !== 'UZS' ? String(doc.rate) : '');
      setExtra(Number(doc.extra_cost) ? String(doc.extra_cost) : '');
      setDocDate(doc.doc_date ?? '');
      setNote(doc.note ?? '');
      setLines(
        ((doc.lines ?? []) as Row[]).map((l) => {
          const p = {
            id: l.product_id,
            name: l.product_name,
            sku: l.sku,
            base_unit: l.base_unit,
            units: [],
            image: l.image ?? null,
          } as unknown as Product;
          const f = Number(l.unit_factor ?? 1);
          return {
            key: uid(),
            product: p,
            units: [
              { name: unit(l.base_unit), factor: 1 },
              ...(f !== 1 ? [{ name: l.unit_label ?? `×${f}`, factor: f }] : []),
            ],
            factor: f,
            unitLabel: l.unit_label ?? null,
            count: String(Number(l.quantity) / f),
            price: String(Math.round(Number(l.price) * f * 100) / 100),
            discount: Number(l.discount) ? String(l.discount) : '',
            lot_no: l.lot_no ?? '',
            expiry_date: l.expiry_date ?? '',
            lot_id: l.lot_id ?? null,
          };
        }),
      );
    } else {
      setWarehouse(defWh);
      setToWarehouse('');
      setSupplier(null);
      setCustomer(null);
      setReason(type === 'issue' ? (ctx.settings.issue_reasons?.[0] ?? '') : '');
      setExternalRef('');
      setCurrency('UZS');
      setRate(String(ctx.settings.usd_rate ?? ''));
      setExtra('');
      setDocDate('');
      setNote('');
      setLines([]);
    }
  }, [open, doc, type, defWh, ctx.settings.issue_reasons, ctx.settings.usd_rate]);

  const add = (p: Picked) => {
    const prod = p.product;
    const f = p.unit?.factor ?? 1;
    setLines((cur) => {
      const i = cur.findIndex((l) => l.product.id === prod.id && l.factor === f && !p.scan?.batch);
      if (i >= 0 && type !== 'count') {
        const c = [...cur];
        c[i] = { ...c[i]!, count: String(parseNum(c[i]!.count) + 1) };
        return c;
      }
      if (i >= 0) return cur;
      return [
        ...cur,
        {
          key: uid(),
          product: prod,
          units: unitsOf(prod),
          factor: f,
          unitLabel: p.unit?.name ?? null,
          count: type === 'count' ? '' : '1',
          price: String(Math.round(defaultPrice(type, prod, priceType) * f * 100) / 100),
          discount: '',
          lot_no: p.scan?.batch ?? '',
          expiry_date: p.scan?.expiry ?? '',
          lot_id:
            type === 'count' || type === 'issue' || type === 'return_out'
              ? (p.lot?.lot_id ?? null)
              : null,
          system: Number(prod.stock ?? prod.available ?? 0),
        },
      ];
    });
  };
  const upd = (k: string, patch: Partial<L>) =>
    setLines((c) => c.map((l) => (l.key === k ? { ...l, ...patch } : l)));

  // Inventarizatsiya: ombordagi hamma qoldiqni ro'yxatga yuklash.
  const loadAll = async () => {
    if (!warehouse) return;
    const r = await http.get<{ items: Row[] }>('/stock', { warehouse_id: warehouse, limit: 5000 });
    setLines(
      r.items.map((s) => ({
        key: uid(),
        product: {
          id: s.product_id,
          name: s.product_name,
          sku: s.sku,
          base_unit: s.base_unit,
          units: [],
          image: s.image ?? null,
        } as unknown as Product,
        units: [{ name: unit(s.base_unit), factor: 1 }],
        factor: 1,
        unitLabel: null,
        count: '',
        price: '0',
        discount: '',
        lot_no: '',
        expiry_date: '',
        lot_id: null,
        system: Number(s.qty),
      })),
    );
    toast.success(`${r.items.length} ta mahsulot yuklandi`);
  };

  const total = useMemo(
    () =>
      lines.reduce(
        (s, l) => s + Math.max(0, parseNum(l.count) * parseNum(l.price) - parseNum(l.discount)),
        0,
      ),
    [lines],
  );

  const body = (post: boolean, confirmDuplicate = false) => ({
    doc_type: type,
    warehouse_id: warehouse,
    to_warehouse_id: type === 'transfer' ? toWarehouse : null,
    supplier_id: type === 'receipt' || type === 'return_out' ? supplier : null,
    customer_id: type === 'sale' ? customer : null,
    price_type: type === 'sale' ? priceType : undefined,
    reason: reason || null,
    external_ref: externalRef || null,
    currency,
    rate: currency === 'USD' ? parseNum(rate) : undefined,
    extra_cost: parseNum(extra),
    doc_date: docDate || undefined,
    note: note || null,
    post,
    receive_now: receiveNow,
    confirm_duplicate: confirmDuplicate || undefined,
    lines: lines
      .filter((l) => (type === 'count' ? l.count.trim() !== '' : parseNum(l.count) > 0))
      .map((l) => ({
        product_id: l.product.id,
        quantity: Math.round(parseNum(l.count) * l.factor * 1000) / 1000,
        price: PRICED.includes(type)
          ? Math.round((parseNum(l.price) / l.factor) * 10000) / 10000
          : undefined,
        discount: type === 'sale' ? parseNum(l.discount) : undefined,
        unit_label: l.factor !== 1 ? l.unitLabel : null,
        unit_factor: l.factor,
        lot_id: l.lot_id,
        lot_no: l.lot_no || null,
        expiry_date: l.expiry_date || null,
      })),
  });

  const save = useMutation({
    mutationFn: async ({ post, dup }: { post: boolean; dup?: boolean }) =>
      doc
        ? http.put<Row>(`/documents/${doc.id}`, body(post, dup))
        : http.post<Row>('/documents', body(post, dup)),
    onSuccess: (r) => {
      toast.success(
        `${r.number ?? 'Hujjat'} ${r.status === 'posted' ? 'o‘tkazildi' : r.status === 'in_transit' ? 'jo‘natildi (yo‘lda)' : 'saqlandi'}`,
      );
      for (const w of (r.warnings ?? []) as string[]) toast.warning(w, { duration: 9000 });
      void qc.invalidateQueries();
      onSaved?.(r);
      onClose();
    },
    onError: (e: Error, vars) => {
      if (e instanceof ApiError && e.code === 'DUPLICATE_INVOICE') {
        if (window.confirm(`${e.message}\n\nBaribir saqlansinmi?`))
          save.mutate({ ...vars, dup: true });
        return;
      }
      toast.error(e.message);
    },
  });

  const invalid =
    !warehouse ||
    lines.length === 0 ||
    (type === 'transfer' && (!toWarehouse || toWarehouse === warehouse)) ||
    (type === 'issue' && !reason) ||
    (currency === 'USD' && !(parseNum(rate) > 0)) ||
    (type === 'sale' && !customer);

  const showLot = type === 'receipt' || type === 'opening';
  const otherWh = whs.list.filter((w) => w.id !== warehouse);

  return (
    <Modal
      open={open}
      onClose={onClose}
      wide="xl"
      title={`${doc ? `${doc.number} — tahrir` : 'Yangi hujjat'}: ${DOC_TYPE[type]?.label ?? type}`}
      footer={
        <>
          <Button variant="outline" onClick={onClose}>
            Yopish
          </Button>
          <Button
            variant="secondary"
            disabled={invalid || save.isPending}
            onClick={() => save.mutate({ post: false })}
          >
            Qoralama
          </Button>
          <Button disabled={invalid || save.isPending} onClick={() => save.mutate({ post: true })}>
            {type === 'transfer' && !receiveNow ? 'Jo‘natish' : 'O‘tkazish'}
          </Button>
        </>
      }
    >
      <div className="grid gap-3 md:grid-cols-4">
        <Field label={type === 'transfer' ? 'Qaysi ombordan' : 'Ombor'}>
          <Select value={warehouse} onChange={(e) => setWarehouse(e.target.value)}>
            <option value="">—</option>
            {whs.list.map((w) => (
              <option key={w.id} value={w.id}>
                {w.name}
              </option>
            ))}
          </Select>
        </Field>
        {type === 'transfer' && (
          <>
            <Field label="Qaysi omborga">
              <Select value={toWarehouse} onChange={(e) => setToWarehouse(e.target.value)}>
                <option value="">—</option>
                {otherWh.map((w) => (
                  <option key={w.id} value={w.id}>
                    {w.name}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Qabul">
              <Select
                value={receiveNow ? '1' : '0'}
                onChange={(e) => setReceiveNow(e.target.value === '1')}
              >
                <option value="1">Darhol qabul qilinadi</option>
                <option value="0">Yo‘lda (qabul alohida)</option>
              </Select>
            </Field>
          </>
        )}
        {(type === 'receipt' || type === 'return_out') && (
          <Field label="Yetkazib beruvchi" className="md:col-span-2">
            <PartySelect type="supplier" value={supplier} onChange={(id) => setSupplier(id)} />
          </Field>
        )}
        {type === 'sale' && (
          <>
            <Field label="Xaridor *" className="md:col-span-2">
              <PartySelect
                type="customer"
                value={customer}
                allowEmpty={false}
                onChange={(id, row) => {
                  setCustomer(id);
                  if (row?.price_type) setPriceType(row.price_type);
                }}
              />
            </Field>
            <Field label="Narx turi">
              <Select
                value={priceType}
                onChange={(e) => setPriceType(e.target.value as 'retail' | 'wholesale')}
              >
                <option value="wholesale">Ulgurji</option>
                <option value="retail">Chakana</option>
              </Select>
            </Field>
          </>
        )}
        {type === 'receipt' && (
          <Field label="Faktura / nakladnoy №">
            <TextInput value={externalRef} onChange={(e) => setExternalRef(e.target.value)} />
          </Field>
        )}
        {type === 'issue' && (
          <Field label="Sabab *">
            <Select value={reason} onChange={(e) => setReason(e.target.value)}>
              {(ctx.settings.issue_reasons ?? []).map((r) => (
                <option key={r} value={r}>
                  {r}
                </option>
              ))}
            </Select>
          </Field>
        )}
        {type === 'receipt' && (
          <>
            <Field label="Valyuta">
              <Select
                value={currency}
                onChange={(e) => setCurrency(e.target.value as 'UZS' | 'USD')}
              >
                <option value="UZS">So‘m</option>
                <option value="USD">Dollar (USD)</option>
              </Select>
            </Field>
            {currency === 'USD' && (
              <Field label="Kurs (1 USD = so‘m)">
                <NumInput value={rate} onChange={(e) => setRate(e.target.value)} />
              </Field>
            )}
            <Field
              label="Qo‘shimcha xarajat (so‘m)"
              hint="Transport, bojxona — tannarxga taqsimlanadi"
            >
              <NumInput value={extra} onChange={(e) => setExtra(e.target.value)} placeholder="0" />
            </Field>
          </>
        )}
        <Field
          label="Sana"
          hint={ctx.closed_through ? `${ctx.closed_through} gacha yopilgan` : 'Bo‘sh — bugun'}
        >
          <input
            type="date"
            max={today()}
            value={docDate}
            onChange={(e) => setDocDate(e.target.value)}
            className="bg-background h-9 rounded-md border px-2 text-sm"
          />
        </Field>
        <Field label="Izoh" className="md:col-span-2">
          <TextInput value={note} onChange={(e) => setNote(e.target.value)} />
        </Field>
      </div>

      <div className="mt-2 flex flex-wrap items-center gap-2">
        <ProductPicker
          onPick={add}
          warehouseId={warehouse || undefined}
          className="min-w-[320px] flex-1"
          scanPriority={10}
        />
        {type === 'count' && (
          <>
            <Button variant="outline" onClick={() => void loadAll()} disabled={!warehouse}>
              <Download className="h-4 w-4" /> Ombordagi hammasini yuklash
            </Button>
            <label className="flex items-center gap-1 text-sm">
              <input type="checkbox" checked={blind} onChange={(e) => setBlind(e.target.checked)} />{' '}
              Ko‘r sanash
            </label>
          </>
        )}
      </div>

      {lines.length > 0 && (
        <Table className="mt-2">
          <thead>
            <tr>
              <Th>Mahsulot</Th>
              {type === 'count' && !blind && <Th right>Hisobda</Th>}
              <Th right>{type === 'count' ? 'Sanaldi' : 'Miqdor'}</Th>
              <Th>Birlik</Th>
              {PRICED.includes(type) && (
                <Th right>
                  {type === 'sale' ? 'Narx' : 'Kirim narxi'}
                  {currency === 'USD' ? ' ($)' : ''}
                </Th>
              )}
              {type === 'sale' && <Th right>Chegirma</Th>}
              {showLot && <Th>Partiya / muddat</Th>}
              {PRICED.includes(type) && <Th right>Summa</Th>}
              {type === 'count' && !blind && <Th right>Farq</Th>}
              <Th />
            </tr>
          </thead>
          <tbody className="divide-y">
            {lines.map((l) => {
              const diff =
                l.count.trim() === '' ? null : parseNum(l.count) * l.factor - (l.system ?? 0);
              return (
                <tr key={l.key}>
                  <Td>
                    {/* Kirimda tovarni ko'z bilan tanish: surat qator boshida. */}
                    <div className="flex items-center gap-2">
                      <Thumb image={l.product.image} size={44} alt={l.product.name} />
                      <div className="min-w-0">
                        <div className="font-medium">{l.product.name}</div>
                        <div className="text-muted-foreground text-xs">
                          {l.product.sku}
                          {l.product.track_lots ? ' · partiyali' : ''}
                        </div>
                      </div>
                    </div>
                  </Td>
                  {type === 'count' && !blind && <Td right>{qty(l.system)}</Td>}
                  <Td right className="w-28">
                    <NumInput
                      className="h-8"
                      value={l.count}
                      onChange={(e) => upd(l.key, { count: e.target.value })}
                    />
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
                            price: String(
                              Math.round((parseNum(l.price) / l.factor) * f * 100) / 100,
                            ),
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
                  {PRICED.includes(type) && (
                    <Td right className="w-32">
                      <NumInput
                        className="h-8"
                        value={l.price}
                        onChange={(e) => upd(l.key, { price: e.target.value })}
                      />
                    </Td>
                  )}
                  {type === 'sale' && (
                    <Td right className="w-28">
                      <NumInput
                        className="h-8"
                        value={l.discount}
                        placeholder="0"
                        onChange={(e) => upd(l.key, { discount: e.target.value })}
                      />
                    </Td>
                  )}
                  {showLot && (
                    <Td className="w-64">
                      <div className="flex gap-1">
                        <TextInput
                          className="h-8"
                          placeholder="Partiya"
                          value={l.lot_no}
                          onChange={(e) => upd(l.key, { lot_no: e.target.value })}
                        />
                        <input
                          type="date"
                          className={cn(
                            'bg-background h-8 rounded-md border px-1 text-xs',
                            l.product.track_lots && !l.expiry_date && 'border-amber-500',
                          )}
                          value={l.expiry_date}
                          onChange={(e) => upd(l.key, { expiry_date: e.target.value })}
                        />
                      </div>
                    </Td>
                  )}
                  {PRICED.includes(type) && (
                    <Td right className="font-medium">
                      {fmt(
                        Math.max(0, parseNum(l.count) * parseNum(l.price) - parseNum(l.discount)),
                      )}
                    </Td>
                  )}
                  {type === 'count' && !blind && (
                    <Td
                      right
                      className={cn(
                        'font-semibold',
                        diff === null
                          ? ''
                          : diff < 0
                            ? 'text-rose-600'
                            : diff > 0
                              ? 'text-emerald-600'
                              : '',
                      )}
                    >
                      {diff === null ? '—' : `${diff > 0 ? '+' : ''}${qty(diff)}`}
                    </Td>
                  )}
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
      {PRICED.includes(type) && lines.length > 0 && (
        <div className="text-right text-lg font-semibold">
          Jami: {fmt(total)}{' '}
          {currency === 'USD' ? `$ (≈ ${fmt(total * parseNum(rate))} so‘m)` : 'so‘m'}
          {parseNum(extra) > 0 ? (
            <div className="text-muted-foreground text-sm">+ qo‘shimcha xarajat {fmt(extra)}</div>
          ) : null}
        </div>
      )}
      {type === 'count' && (
        <p className="text-muted-foreground text-xs">
          Sanalmagan (bo‘sh) qatorlar o‘zgarmaydi. Farq o‘tkazishda HOZIRGI qoldiqqa nisbatan
          hisoblanadi.
        </p>
      )}
    </Modal>
  );
}

/** Hujjatni ochish/tahrirlash uchun to'liq ma'lumot. */
export function useDocument(id: string | null | undefined) {
  return useQuery({
    queryKey: ['document', id],
    queryFn: () => http.get<Row>(`/documents/${id}`),
    enabled: !!id,
  });
}
