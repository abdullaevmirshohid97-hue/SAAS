import { useEffect, useMemo, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Download, Plus, QrCode, Trash2, X } from 'lucide-react';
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
//   • Polka (joy): kirim/boshlang'ich/inventarizatsiyada — hujjat bo'yicha umumiy
//     polka yoki har qatorda alohida ("A1 ga qo'yildi").
//   • Ena-bola: quti kodi skanerlansa — quti qatori (ichida N dona); dona kodi — dona.
//   • Markirovka: DataMatrix kodi skanerlansa — o'sha dona kodi qatorga yoziladi;
//     takror kod, omborda turgan kodni qayta kirim, sotilganini qayta sotish rad etiladi.
// =============================================================================

export type DocType =
  | 'receipt'
  | 'issue'
  | 'transfer'
  | 'return_out'
  | 'count'
  | 'opening'
  | 'sale';

type Unit = { name: string; factor: number; sale_price: number | null };
/** Markirovka kodi: raw — skanerdan kelgan satr (serverga shu ketadi), key — taqqoslash uchun. */
type Mark = { raw: string; key: string };

type L = {
  key: string;
  product: Product;
  units: Unit[];
  factor: number;
  unitLabel: string | null;
  count: string;
  price: string;
  discount: string;
  lot_no: string;
  expiry_date: string;
  lot_id: string | null;
  system?: number;
  /** null — hujjatdagi umumiy polka */
  location_id: string | null;
  codes: Mark[];
};

const PRICED: DocType[] = ['receipt', 'opening', 'return_out', 'sale'];
const INCOMING: DocType[] = ['receipt', 'opening'];
const OUTGOING: DocType[] = ['sale', 'issue', 'return_out', 'transfer'];

function unitsOf(p: Product): Unit[] {
  return [
    { name: unit(p.base_unit), factor: 1, sale_price: null },
    ...(p.units ?? []).map((u) => ({
      name: u.name,
      factor: Number(u.factor),
      sale_price: u.sale_price == null || u.sale_price === '' ? null : Number(u.sale_price),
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

/** Qatordagi miqdor asosiy birlikda (dona). */
const baseQty = (l: L) => Math.round(parseNum(l.count) * l.factor * 1000) / 1000;

/** Qatorning narxi tanlangan birlikda: ulgurji sotuvda quti narxi belgilangan bo'lsa — o'sha. */
function unitPrice(type: DocType, l: Pick<L, 'price' | 'factor'>, u: Unit) {
  if (type === 'sale' && u.sale_price) return String(u.sale_price);
  return String(Math.round((parseNum(l.price) / l.factor) * u.factor * 100) / 100);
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
  const { ctx, can } = useApp();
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
  const [defaultLoc, setDefaultLoc] = useState('');
  const [codesFor, setCodesFor] = useState<string | null>(null);
  const [lines, setLinesState] = useState<L[]>([]);
  // Skaner tez-tez kod yuborganda (bir render ichida bir nechta) holat yo'qolmasin.
  const linesRef = useRef<L[]>([]);
  const setLines = (next: L[] | ((c: L[]) => L[])) => {
    const v = typeof next === 'function' ? next(linesRef.current) : next;
    linesRef.current = v;
    setLinesState(v);
  };

  const usesLocation = type === 'receipt' || type === 'opening' || type === 'count';
  const locsQ = useQuery({
    queryKey: ['locations', warehouse],
    queryFn: () => http.get<Row[]>(`/warehouses/${warehouse}/locations`),
    enabled: open && usesLocation && !!warehouse,
  });
  const locations = useMemo(() => (locsQ.data ?? []).filter((l) => l.is_active), [locsQ.data]);
  const locCode = (id: string | null | undefined) =>
    id ? (locations.find((l) => l.id === id)?.code ?? '…') : null;

  // Tahrir: qoralamani yuklash.
  useEffect(() => {
    if (!open) return;
    setCodesFor(null);
    setDefaultLoc('');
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
            marking_required: !!(l.marking_codes as string[] | null)?.length,
          } as unknown as Product;
          const f = Number(l.unit_factor ?? 1);
          return {
            key: uid(),
            product: p,
            units: [
              { name: unit(l.base_unit), factor: 1, sale_price: null },
              ...(f !== 1 ? [{ name: l.unit_label ?? `×${f}`, factor: f, sale_price: null }] : []),
            ],
            factor: f,
            unitLabel: l.unit_label ?? null,
            count: String(Number(l.quantity) / f),
            price: String(Math.round(Number(l.price) * f * 100) / 100),
            discount: Number(l.discount) ? String(l.discount) : '',
            lot_no: l.lot_no ?? '',
            expiry_date: l.expiry_date ?? '',
            lot_id: l.lot_id ?? null,
            location_id: l.location_id ?? null,
            codes: ((l.marking_codes as string[] | null) ?? []).map((c) => ({ raw: c, key: c })),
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
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, doc, type, defWh, ctx.settings.issue_reasons, ctx.settings.usd_rate]);

  const chooseWarehouse = (id: string) => {
    setWarehouse(id);
    // Polkalar omborga tegishli — ombor almashsa tanlangan polkalar tozalanadi.
    setDefaultLoc('');
    setLines((c) => c.map((l) => ({ ...l, location_id: null })));
  };

  const newLine = (prod: Product, u: Picked['unit'], p: Picked | null, codes: Mark[]): L => {
    const units = unitsOf(prod);
    // Inventarizatsiya donada yuritiladi: quti skanerlansa — ichidagi dona soni qo'shiladi.
    const f = type === 'count' ? 1 : (u?.factor ?? 1);
    const uu = units.find((x) => x.factor === f) ?? units[0]!;
    const base = { price: String(defaultPrice(type, prod, priceType)), factor: 1 };
    return {
      key: uid(),
      product: prod,
      units,
      factor: f,
      unitLabel: f === 1 ? null : (u?.name ?? uu.name),
      count: type === 'count' ? String(u?.factor ?? 1) : '1',
      price: unitPrice(type, base, { ...uu, sale_price: u?.sale_price ?? uu.sale_price }),
      discount: '',
      lot_no: p?.scan?.batch ?? '',
      expiry_date: p?.scan?.expiry ?? '',
      lot_id:
        type === 'count' || type === 'issue' || type === 'return_out'
          ? (p?.lot?.lot_id ?? null)
          : null,
      system: Number(prod.stock ?? prod.available ?? 0),
      // Tovar shu omborda qaysi polkada turgani ma'lum bo'lsa — o'sha taklif qilinadi.
      location_id: usesLocation ? (prod.location?.id ?? null) : null,
      codes,
    };
  };

  const add = (p: Picked) => {
    const prod = p.product;
    const cur = linesRef.current;
    const mk = p.marking ?? null;
    if (mk) {
      if (cur.some((l) => l.codes.some((c) => c.key === mk.code || c.raw === mk.raw))) {
        toast.warning('Bu dona allaqachon skanerlangan');
        return;
      }
      if (INCOMING.includes(type) && mk.status === 'in_stock') {
        toast.error('Bu kod allaqachon omborda — boshqa donani skanerlang');
        return;
      }
      if (OUTGOING.includes(type) && (mk.status === 'sold' || mk.status === 'written_off')) {
        toast.error(
          mk.status === 'sold' ? 'Bu dona allaqachon sotilgan' : 'Bu dona hisobdan chiqarilgan',
        );
        return;
      }
      const entry: Mark = { raw: mk.raw, key: mk.code };
      // Miqdori yozilgan, kodlari to'liq emas — kod o'sha sanalgan donaga yoziladi.
      const hole = cur.findIndex((l) => l.product.id === prod.id && l.codes.length < baseQty(l));
      if (hole >= 0) {
        setLines(cur.map((l, j) => (j === hole ? { ...l, codes: [...l.codes, entry] } : l)));
        return;
      }
      const j = cur.findIndex((l) => l.product.id === prod.id && l.factor === 1);
      if (j >= 0) {
        setLines(
          cur.map((l, k) =>
            k === j
              ? { ...l, count: String(parseNum(l.count) + 1), codes: [...l.codes, entry] }
              : l,
          ),
        );
        return;
      }
      setLines([...cur, newLine(prod, null, p, [entry])]);
      return;
    }
    const f = p.unit?.factor ?? 1;
    if (type === 'count') {
      // Sanoq: har skanerlash +1 dona (quti kodi — +N dona). Bir tovar — bitta qator.
      const i = cur.findIndex((l) => l.product.id === prod.id);
      if (i >= 0) {
        setLines(
          cur.map((l, k) =>
            k === i ? { ...l, count: String(parseNum(l.count) + f / l.factor) } : l,
          ),
        );
        return;
      }
      setLines([...cur, newLine(prod, p.unit, p, [])]);
      return;
    }
    const i = cur.findIndex((l) => l.product.id === prod.id && l.factor === f && !p.scan?.batch);
    if (i >= 0) {
      setLines(cur.map((l, k) => (k === i ? { ...l, count: String(parseNum(l.count) + 1) } : l)));
      return;
    }
    setLines([...cur, newLine(prod, p.unit, p, [])]);
  };
  const upd = (k: string, patch: Partial<L>) =>
    setLines((c) => c.map((l) => (l.key === k ? { ...l, ...patch } : l)));

  // Inventarizatsiya: ombordagi (yoki tanlangan polkadagi) qoldiqni ro'yxatga yuklash.
  const loadAll = async () => {
    if (!warehouse) return;
    const r = await http.get<{ items: Row[] }>('/stock', {
      warehouse_id: warehouse,
      location_id: defaultLoc || undefined,
      limit: 5000,
    });
    setLines(
      r.items.map((s) => {
        const product = {
          id: s.product_id,
          name: s.product_name,
          sku: s.sku,
          barcode: s.barcode ?? null,
          base_unit: s.base_unit,
          track_lots: !!s.track_lots,
          marking_required: !!s.marking_required,
          units: s.units ?? [],
          image: s.image ?? null,
          location: s.location_id ? { id: s.location_id, code: s.location_code } : null,
        } as unknown as Product;
        return {
          key: uid(),
          product,
          units: unitsOf(product),
          factor: 1,
          unitLabel: null,
          count: '',
          price: '0',
          discount: '',
          lot_no: '',
          expiry_date: '',
          lot_id: null,
          system: Number(s.qty),
          location_id: s.location_id ?? null,
          codes: [],
        };
      }),
    );
    toast.success(
      `${r.items.length} ta mahsulot yuklandi${defaultLoc ? ` (polka ${locCode(defaultLoc)})` : ''}`,
    );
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
        quantity: baseQty(l),
        price: PRICED.includes(type)
          ? Math.round((parseNum(l.price) / l.factor) * 10000) / 10000
          : undefined,
        discount: type === 'sale' ? parseNum(l.discount) : undefined,
        unit_label: l.factor !== 1 ? l.unitLabel : null,
        unit_factor: l.factor,
        lot_id: l.lot_id,
        lot_no: l.lot_no || null,
        expiry_date: l.expiry_date || null,
        location_id: usesLocation ? l.location_id || defaultLoc || null : undefined,
        marking_codes: l.codes.length ? l.codes.map((c) => c.raw) : undefined,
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

  const addShelf = useMutation({
    mutationFn: (code: string) =>
      http.post<{ created: number }>(`/warehouses/${warehouse}/locations`, { code }),
    onSuccess: async (_r, code) => {
      await qc.invalidateQueries({ queryKey: ['locations', warehouse] });
      const fresh = await qc.fetchQuery({
        queryKey: ['locations', warehouse],
        queryFn: () => http.get<Row[]>(`/warehouses/${warehouse}/locations`),
      });
      const made = fresh.find((l) => String(l.code).toUpperCase() === code.toUpperCase());
      if (made) setDefaultLoc(made.id);
      toast.success(`Polka ${code} qo‘shildi`);
    },
    onError: (e: Error) => toast.error(e.message),
  });
  const promptShelf = () => {
    const code = window.prompt('Yangi polka kodi (masalan, A7):')?.trim().toUpperCase();
    if (code) addShelf.mutate(code);
  };

  const invalid =
    !warehouse ||
    lines.length === 0 ||
    (type === 'transfer' && (!toWarehouse || toWarehouse === warehouse)) ||
    (type === 'issue' && !reason) ||
    (currency === 'USD' && !(parseNum(rate) > 0)) ||
    (type === 'sale' && !customer);

  const showLot = type === 'receipt' || type === 'opening';
  const otherWh = whs.list.filter((w) => w.id !== warehouse);
  const markLine = lines.find((l) => l.key === codesFor) ?? null;
  const counted = lines.filter((l) => l.count.trim() !== '').length;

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
          <Select value={warehouse} onChange={(e) => chooseWarehouse(e.target.value)}>
            <option value="">—</option>
            {whs.list.map((w) => (
              <option key={w.id} value={w.id}>
                {w.name}
              </option>
            ))}
          </Select>
        </Field>
        {usesLocation && warehouse && (
          <Field
            label={type === 'count' ? 'Polka (sanaladigan joy)' : 'Polka (hamma tovar uchun)'}
            hint={
              type === 'count'
                ? 'Tanlansa — faqat shu polkadagi tovarlar yuklanadi'
                : 'Qatorda alohida tanlanmasa — shu polka'
            }
          >
            <div className="flex gap-1">
              <Select value={defaultLoc} onChange={(e) => setDefaultLoc(e.target.value)}>
                <option value="">{type === 'count' ? 'Butun ombor' : '— ko‘rsatilmagan'}</option>
                {locations.map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.code}
                    {l.name ? ` — ${l.name}` : ''}
                  </option>
                ))}
              </Select>
              {(can('docs.receipt') || can('warehouses.manage')) && (
                <Button
                  size="icon"
                  variant="outline"
                  className="h-9 w-9 shrink-0"
                  title="Yangi polka"
                  disabled={addShelf.isPending}
                  onClick={promptShelf}
                >
                  <Plus className="h-4 w-4" />
                </Button>
              )}
            </div>
          </Field>
        )}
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
          placeholder="Mahsulot: nomi, SKU, shtrix-kod — quti kodi (ena) yoki markirovka ham bo‘ladi…"
        />
        {type === 'count' && (
          <>
            <Button variant="outline" onClick={() => void loadAll()} disabled={!warehouse}>
              <Download className="h-4 w-4" />{' '}
              {defaultLoc ? `Polka ${locCode(defaultLoc)} ro‘yxati` : 'Ombordagi hammasini yuklash'}
            </Button>
            <label className="flex items-center gap-1 text-sm">
              <input type="checkbox" checked={blind} onChange={(e) => setBlind(e.target.checked)} />{' '}
              Ko‘r sanash
            </label>
          </>
        )}
      </div>

      {type === 'count' && lines.length > 0 && (
        <div className="flex items-center gap-3 text-sm">
          <div className="bg-muted h-2 flex-1 overflow-hidden rounded-full">
            <div
              className="h-full bg-emerald-500 transition-all"
              style={{ width: `${Math.round((counted / lines.length) * 100)}%` }}
            />
          </div>
          <span className="tabular-nums">
            Sanaldi: {counted}/{lines.length}
          </span>
        </div>
      )}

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
              {usesLocation && <Th>Polka</Th>}
              {PRICED.includes(type) && <Th right>Summa</Th>}
              {type === 'count' && !blind && <Th right>Farq</Th>}
              <Th />
            </tr>
          </thead>
          <tbody className="divide-y">
            {lines.map((l) => {
              const diff = l.count.trim() === '' ? null : baseQty(l) - (l.system ?? 0);
              const needCodes = !!l.product.marking_required && INCOMING.includes(type);
              const showCodes = needCodes || l.codes.length > 0;
              const q = baseQty(l);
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
                          {l.factor !== 1 ? ` · 1 ${l.unitLabel} = ${qty(l.factor)} dona` : ''}
                        </div>
                        {showCodes && (
                          <button
                            type="button"
                            onClick={() => setCodesFor(l.key)}
                            className={cn(
                              'mt-0.5 inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-xs font-medium',
                              l.codes.length >= q && q > 0
                                ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300'
                                : 'bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300',
                            )}
                          >
                            <QrCode className="h-3 w-3" /> markirovka {l.codes.length}/{qty(q)}
                          </button>
                        )}
                      </div>
                    </div>
                  </Td>
                  {type === 'count' && !blind && <Td right>{qty(l.system)}</Td>}
                  <Td right className="w-28">
                    <NumInput
                      className="h-8"
                      value={l.count}
                      placeholder={type === 'count' ? '—' : undefined}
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
                            price: unitPrice(type, l, u),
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
                  {usesLocation && (
                    <Td className="w-32">
                      <Select
                        className="h-8"
                        value={l.location_id ?? ''}
                        onChange={(e) => upd(l.key, { location_id: e.target.value || null })}
                      >
                        <option value="">
                          {defaultLoc ? `${locCode(defaultLoc)} (umumiy)` : '—'}
                        </option>
                        {locations.map((x) => (
                          <option key={x.id} value={x.id}>
                            {x.code}
                          </option>
                        ))}
                      </Select>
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
          Skanerlash — har safar +1 (quti kodi — ichidagi dona soni). Sanalmagan (bo‘sh) qatorlar
          o‘zgarmaydi. Farq o‘tkazishda HOZIRGI qoldiqqa nisbatan hisoblanadi.
        </p>
      )}

      <CodesDialog
        line={markLine}
        onClose={() => setCodesFor(null)}
        onChange={(codes) => markLine && upd(markLine.key, { codes })}
        taken={(raw) =>
          lines.some((l) => l.key !== markLine?.key && l.codes.some((c) => c.raw === raw))
        }
      />
    </Modal>
  );
}

/** Qatordagi markirovka kodlari: ro'yxat, o'chirish, qo'lda/joylab (paste) qo'shish. */
function CodesDialog({
  line,
  onClose,
  onChange,
  taken,
}: {
  line: L | null;
  onClose: () => void;
  onChange: (codes: Mark[]) => void;
  taken: (raw: string) => boolean;
}) {
  const [text, setText] = useState('');
  useEffect(() => setText(''), [line?.key]);
  if (!line) return null;
  const q = baseQty(line);
  const addPasted = () => {
    const have = new Set(line.codes.map((c) => c.raw));
    const fresh: Mark[] = [];
    let skipped = 0;
    for (const raw of text.split(/\r?\n/).map((s) => s.trim())) {
      if (raw.length < 8) continue;
      if (have.has(raw) || taken(raw)) {
        skipped++;
        continue;
      }
      have.add(raw);
      fresh.push({ raw, key: raw });
    }
    if (fresh.length) onChange([...line.codes, ...fresh]);
    if (skipped) toast.warning(`${skipped} ta takror kod o‘tkazib yuborildi`);
    setText('');
  };
  return (
    <Modal
      open
      onClose={onClose}
      title={`Markirovka — ${line.product.name}`}
      footer={
        <Button variant="outline" onClick={onClose}>
          Tayyor
        </Button>
      }
    >
      <p className="text-muted-foreground text-sm">
        Har donaning DataMatrix kodi. Skaner bilan skanerlang (shu oyna ochiq turganda ham) yoki
        kodlarni quyiga joylang — har qatorda bitta. Miqdor: {qty(q)}, kod: {line.codes.length}.
      </p>
      <div className="max-h-64 overflow-auto rounded-md border">
        {line.codes.length === 0 ? (
          <div className="text-muted-foreground p-3 text-sm">Hali kod yo‘q</div>
        ) : (
          line.codes.map((c, i) => (
            <div key={c.raw} className="flex items-center gap-2 border-b px-3 py-1.5 last:border-0">
              <span className="text-muted-foreground w-8 text-xs tabular-nums">{i + 1}.</span>
              <span className="min-w-0 flex-1 truncate font-mono text-xs" title={c.raw}>
                {c.raw.replace(/\u001d/g, '␝')}
              </span>
              <button
                type="button"
                className="text-muted-foreground hover:text-rose-600"
                title="Olib tashlash"
                onClick={() => onChange(line.codes.filter((x) => x.raw !== c.raw))}
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          ))
        )}
      </div>
      <textarea
        value={text}
        onChange={(e) => setText(e.target.value)}
        rows={4}
        placeholder="0104780000000017215abc…  (har qatorda bitta kod)"
        className="bg-background w-full rounded-md border p-2 font-mono text-xs"
      />
      <div className="flex justify-end">
        <Button variant="secondary" disabled={!text.trim()} onClick={addPasted}>
          Kodlarni qo‘shish
        </Button>
      </div>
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
