import { useEffect, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import {
  Archive,
  Barcode,
  FileDown,
  FileUp,
  FolderTree,
  Pencil,
  Plus,
  Tags,
  Trash2,
} from 'lucide-react';
import { Badge, Button, Card, CardContent, cn } from '@clary/ui-web';

import { PendingPhotos, ProductPhotos, Thumb, uploadProductPhotos } from '../components/media';
import { PartySelect } from '../components/product-picker';
import {
  Empty,
  ErrorText,
  Field,
  Loading,
  Modal,
  NumInput,
  PageHeader,
  Pager,
  Select,
  Table,
  Td,
  TextInput,
  Th,
} from '../components/ui';
import { http, type Paged, type Product, type Row } from '../lib/api';
import { useApp, useWarehouses } from '../lib/ctx';
import { downloadProductTemplate, exportXlsx, readProductsXlsx } from '../lib/excel';
import { fmt, parseNum, qty, UNIT_LABEL, unit } from '../lib/format';
import { usePrint } from '../lib/print/use-print';
import { useScanner } from '../lib/scanner/use-scanner';

/** Mahsulotlar (Oracle: Item Master): kartochka, qadoq/shtrix-kodlar, narxlar, Excel import, yorliq. */
export default function ProductsPage() {
  const { can } = useApp();
  const print = usePrint();
  const [q, setQ] = useState('');
  const [category, setCategory] = useState('');
  const [active, setActive] = useState<'1' | '0' | 'all'>('1');
  const [offset, setOffset] = useState(0);
  const [edit, setEdit] = useState<Row | 'new' | null>(null);
  const [importOpen, setImportOpen] = useState(false);
  const [catsOpen, setCatsOpen] = useState(false);
  const [labels, setLabels] = useState<Row[] | null>(null);
  const limit = 100;
  useEffect(() => setOffset(0), [q, category, active]);
  const cats = useQuery({
    queryKey: ['categories'],
    queryFn: () => http.get<Row[]>('/categories'),
  });
  const list = useQuery({
    queryKey: ['products', 'list', q, category, active, offset],
    queryFn: () =>
      http.get<Paged<Product>>('/products', { q, category_id: category, active, limit, offset }),
  });
  // Skaner: mahsulotni topib ochish (yo'q bo'lsa — shu shtrix-kod bilan yangi).
  useScanner(async (e) => {
    try {
      const r = await http.get<{ product: Row }>('/products/lookup', { code: e.raw });
      const full = await http.get<Row>(`/products/${r.product.id}`);
      setEdit(full);
    } catch {
      if (can('products.manage'))
        setEdit({ barcode: e.parsed.code.replace(/^0(?=\d{13}$)/, '') } as Row);
      else toast.error(`Topilmadi: ${e.raw}`);
    }
  });
  const items = list.data?.items ?? [];
  const showCost = can('stock.value');

  return (
    <div className="space-y-3">
      <PageHeader
        title="Mahsulotlar"
        subtitle="Skanerlang — mahsulot ochiladi (yo‘q bo‘lsa shu shtrix-kod bilan yangisi)."
        actions={
          <>
            {can('products.manage') && (
              <Button onClick={() => setEdit('new')}>
                <Plus className="h-4 w-4" /> Mahsulot
              </Button>
            )}
            {can('products.import') && (
              <Button variant="outline" onClick={() => setImportOpen(true)}>
                <FileUp className="h-4 w-4" /> Excel import
              </Button>
            )}
            <Button
              variant="outline"
              disabled={!items.length}
              onClick={() =>
                void exportXlsx(
                  'mahsulotlar.xlsx',
                  items.map((p) => ({
                    SKU: p.sku,
                    'Shtrix-kod': p.barcode ?? '',
                    Nomi: p.name,
                    Kategoriya: p.category_name ?? '',
                    Brend: p.brand ?? '',
                    Birlik: unit(p.base_unit),
                    ...(showCost
                      ? {
                          'Kirim narxi': Number(p.purchase_price ?? 0),
                          Tannarx: Number(p.avg_cost ?? 0),
                        }
                      : {}),
                    'Sotuv narxi': Number(p.sale_price),
                    'Ulgurji narx': p.wholesale_price ? Number(p.wholesale_price) : '',
                    Min: p.min_qty ? Number(p.min_qty) : '',
                    MXIK: p.mxik_code ?? '',
                    Qoldiq: Number(p.stock),
                  })),
                )
              }
            >
              <FileDown className="h-4 w-4" /> Excel
            </Button>
            {can('products.manage') && (
              <Button variant="ghost" onClick={() => setCatsOpen(true)}>
                <FolderTree className="h-4 w-4" /> Kategoriyalar
              </Button>
            )}
          </>
        }
      />
      <Card>
        <CardContent className="grid gap-2 p-3 md:grid-cols-[1fr_220px_160px]">
          <TextInput
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Nomi, SKU, shtrix-kod, brend…"
          />
          <Select value={category} onChange={(e) => setCategory(e.target.value)}>
            <option value="">Barcha kategoriyalar</option>
            {(cats.data ?? []).map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </Select>
          <Select value={active} onChange={(e) => setActive(e.target.value as '1' | '0' | 'all')}>
            <option value="1">Faol</option>
            <option value="0">Arxiv</option>
            <option value="all">Hammasi</option>
          </Select>
        </CardContent>
      </Card>
      <Card>
        <CardContent className="p-0">
          {list.isLoading ? (
            <Loading />
          ) : list.isError ? (
            <ErrorText error={list.error} />
          ) : items.length === 0 ? (
            <Empty>Mahsulot yo‘q. “Mahsulot” tugmasi yoki Excel import bilan qo‘shing.</Empty>
          ) : (
            <Table>
              <thead>
                <tr>
                  <Th>Mahsulot</Th>
                  <Th>Kategoriya</Th>
                  {showCost && <Th right>Tannarx</Th>}
                  <Th right>Sotuv</Th>
                  <Th right>Ulgurji</Th>
                  <Th right>Qoldiq</Th>
                  <Th />
                </tr>
              </thead>
              <tbody className="divide-y">
                {items.map((p) => {
                  const low = p.min_qty != null && Number(p.available) <= Number(p.min_qty);
                  const margin =
                    showCost && Number(p.avg_cost) > 0
                      ? ((Number(p.sale_price) - Number(p.avg_cost)) / Number(p.avg_cost)) * 100
                      : null;
                  return (
                    <tr key={p.id} className={cn(!p.is_active && 'opacity-50')}>
                      <Td>
                        <div className="flex items-center gap-3">
                          <Thumb image={p.image} size={44} alt={p.name} />
                          <div className="min-w-0">
                            <div className="font-medium">{p.name}</div>
                            <div className="text-muted-foreground text-xs">
                              {p.sku}
                              {p.barcode ? ` · ${p.barcode}` : ''}
                              {p.brand ? ` · ${p.brand}` : ''}
                              {(p.units ?? []).length
                                ? ` · ${(p.units ?? []).map((u) => `${u.name}=${qty(u.factor)}`).join(', ')}`
                                : ''}
                            </div>
                            {p.track_lots && <Badge variant="info">partiyali</Badge>}
                            {p.marking_required && <Badge variant="info">markirovka</Badge>}
                          </div>
                        </div>
                      </Td>
                      <Td>{p.category_name ?? ''}</Td>
                      {showCost && (
                        <Td right>
                          {fmt(p.avg_cost)}
                          {margin !== null && (
                            <div
                              className={cn(
                                'text-xs',
                                margin < 0 ? 'text-rose-600' : 'text-muted-foreground',
                              )}
                            >
                              ustama {fmt(margin, 0)}%
                            </div>
                          )}
                        </Td>
                      )}
                      <Td right className="font-medium">
                        {fmt(p.sale_price)}
                      </Td>
                      <Td right>{p.wholesale_price ? fmt(p.wholesale_price) : ''}</Td>
                      <Td right className={cn('font-semibold', low && 'text-amber-600')}>
                        {qty(p.stock)}{' '}
                        <span className="text-muted-foreground text-xs">{unit(p.base_unit)}</span>
                        {Number(p.reserved) > 0 && (
                          <div className="text-xs text-sky-600">band {qty(p.reserved)}</div>
                        )}
                      </Td>
                      <Td right className="whitespace-nowrap">
                        <Button
                          size="sm"
                          variant="ghost"
                          title="Yorliq"
                          onClick={() => setLabels([p])}
                        >
                          <Tags className="h-4 w-4" />
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          title="Ochish"
                          onClick={async () => setEdit(await http.get<Row>(`/products/${p.id}`))}
                        >
                          <Pencil className="h-4 w-4" />
                        </Button>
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
      {edit && (
        <ProductDialog
          product={edit === 'new' ? null : edit}
          onClose={() => setEdit(null)}
          cats={cats.data ?? []}
        />
      )}
      <ImportDialog open={importOpen} onClose={() => setImportOpen(false)} />
      <CategoriesDialog open={catsOpen} onClose={() => setCatsOpen(false)} cats={cats.data ?? []} />
      <LabelsDialog
        items={labels}
        onClose={() => setLabels(null)}
        onPrint={(rows) => void print.labels(rows)}
      />
    </div>
  );
}

const EMPTY = {
  sku: '',
  barcode: '',
  name: '',
  brand: '',
  category_id: '',
  base_unit: 'pcs',
  purchase_price: '',
  markup_pct: '',
  sale_price: '',
  wholesale_price: '',
  vat_rate: '',
  mxik_code: '',
  package_code: '',
  min_qty: '',
  max_qty: '',
  lead_time_days: '',
  track_lots: false,
  marking_required: false,
  default_supplier_id: null as string | null,
  note: '',
  is_active: true,
};

function ProductDialog({
  product,
  onClose,
  cats,
}: {
  product: Row | null;
  onClose: () => void;
  cats: Row[];
}) {
  const { can } = useApp();
  const qc = useQueryClient();
  const editing = !!product?.id;
  const ro = !can('products.manage');
  const [f, setF] = useState({ ...EMPTY });
  const [units, setUnits] = useState<
    Array<{ name: string; factor: string; barcode: string; sale_price: string }>
  >([]);
  const [similar, setSimilar] = useState<Row[]>([]);
  const [pending, setPending] = useState<File[]>([]);
  useEffect(() => {
    const p = product ?? {};
    setF({
      ...EMPTY,
      ...Object.fromEntries(
        Object.keys(EMPTY).map((k) => {
          const v = (p as Row)[k];
          if (v === null || v === undefined) return [k, (EMPTY as Row)[k]];
          return [k, typeof (EMPTY as Row)[k] === 'string' ? String(v) : v];
        }),
      ),
    });
    setUnits(
      ((p as Row).units ?? []).map((u: Row) => ({
        name: u.name,
        factor: String(Number(u.factor)),
        barcode: u.barcode ?? '',
        sale_price: u.sale_price != null ? String(Number(u.sale_price)) : '',
      })),
    );
  }, [product]);
  const set =
    (k: keyof typeof EMPTY) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) =>
      setF((s) => ({
        ...s,
        [k]: e.target.type === 'checkbox' ? (e.target as HTMLInputElement).checked : e.target.value,
      }));

  // Aqlli: ustama foizidan sotuv narxi; o'xshash nomli mahsulot ogohlantirishi.
  useEffect(() => {
    const cost = parseNum(f.purchase_price);
    const mk = parseNum(f.markup_pct);
    if (f.markup_pct !== '' && cost > 0)
      setF((s) => ({ ...s, sale_price: String(Math.round(cost * (1 + mk / 100))) }));
  }, [f.markup_pct, f.purchase_price]);
  const nameTimer = useRef<ReturnType<typeof setTimeout>>();
  useEffect(() => {
    if (editing || f.name.trim().length < 4) return setSimilar([]);
    clearTimeout(nameTimer.current);
    nameTimer.current = setTimeout(() => {
      void http
        .get<Row[]>('/products/similar', { name: f.name })
        .then(setSimilar)
        .catch(() => setSimilar([]));
    }, 400);
  }, [f.name, editing]);

  const payload = () => {
    const out = buildPayload();
    // Tannarx ko'rinmaydigan xodim kirim narxini (ko'rmagan holda) 0 qilib yubormasin.
    if (!can('stock.value')) {
      delete (out as Partial<typeof out>).purchase_price;
      delete (out as Partial<typeof out>).markup_pct;
    }
    return out;
  };
  const buildPayload = () => {
    const n = (v: string) => (v.trim() === '' ? null : parseNum(v));
    return {
      ...(f.sku.trim() ? { sku: f.sku.trim() } : {}),
      barcode: f.barcode.trim() || null,
      name: f.name.trim(),
      brand: f.brand.trim() || null,
      category_id: f.category_id || null,
      base_unit: f.base_unit,
      purchase_price: parseNum(f.purchase_price),
      sale_price: parseNum(f.sale_price),
      wholesale_price: n(f.wholesale_price),
      markup_pct: n(f.markup_pct),
      vat_rate: n(f.vat_rate),
      mxik_code: f.mxik_code.trim() || null,
      package_code: f.package_code.trim() || null,
      min_qty: n(f.min_qty),
      max_qty: n(f.max_qty),
      lead_time_days: f.lead_time_days.trim() ? Math.round(parseNum(f.lead_time_days)) : null,
      track_lots: f.track_lots,
      marking_required: f.marking_required,
      default_supplier_id: f.default_supplier_id,
      note: f.note.trim() || null,
      is_active: f.is_active,
      units: units
        .filter((u) => u.name.trim() && parseNum(u.factor) > 0)
        .map((u) => ({
          name: u.name.trim(),
          factor: parseNum(u.factor),
          barcode: u.barcode.trim() || null,
          sale_price: u.sale_price.trim() ? parseNum(u.sale_price) : null,
        })),
    };
  };
  const save = useMutation({
    mutationFn: async () => {
      if (editing) return http.patch<Row>(`/products/${product!.id}`, payload());
      const r = await http.post<Row>('/products', payload());
      // Yangi mahsulot: oldindan tanlangan suratlar endi yuklanadi (xato — mahsulotni bekor qilmaydi).
      if (pending.length && can('products.photo')) {
        try {
          await uploadProductPhotos(r.id, pending);
        } catch (e) {
          toast.error(`Mahsulot saqlandi, lekin surat yuklanmadi: ${(e as Error).message}`);
        }
      }
      return r;
    },
    onSuccess: (r) => {
      toast.success(`${r.name} saqlandi (${r.sku})`);
      void qc.invalidateQueries({ queryKey: ['products'] });
      onClose();
    },
    onError: (e: Error) => toast.error(e.message),
  });
  const genBarcode = useMutation({
    mutationFn: () => http.post<{ barcode: string }>(`/products/${product!.id}/barcode`),
    onSuccess: (r) => {
      setF((s) => ({ ...s, barcode: r.barcode }));
      toast.success(`Shtrix-kod: ${r.barcode}`);
      void qc.invalidateQueries({ queryKey: ['products'] });
    },
    onError: (e: Error) => toast.error(e.message),
  });

  return (
    <Modal
      open
      onClose={onClose}
      wide
      title={editing ? `${product!.name}` : 'Yangi mahsulot'}
      footer={
        ro ? undefined : (
          <>
            {editing && (
              <Button
                variant="ghost"
                onClick={() => setF((s) => ({ ...s, is_active: !s.is_active }))}
                className={f.is_active ? '' : 'text-emerald-600'}
              >
                <Archive className="h-4 w-4" /> {f.is_active ? 'Arxivga' : 'Arxivdan chiqarish'}
              </Button>
            )}
            <Button disabled={!f.name.trim() || save.isPending} onClick={() => save.mutate()}>
              Saqlash
            </Button>
          </>
        )
      }
    >
      <fieldset disabled={ro} className="grid gap-3 md:grid-cols-4">
        <Field label="Nomi *" className="md:col-span-3">
          <TextInput value={f.name} onChange={set('name')} autoFocus={!editing} />
        </Field>
        <Field label="SKU" hint={editing ? undefined : 'Bo‘sh — avtomatik'}>
          <TextInput value={f.sku} onChange={set('sku')} />
        </Field>
        {similar.length > 0 && (
          <div className="rounded-md bg-amber-50 p-2 text-xs text-amber-800 md:col-span-4 dark:bg-amber-950/30">
            <div className="mb-1">
              O‘xshash mahsulot bor — dublikat emasligiga ishonch hosil qiling:
            </div>
            <div className="flex flex-wrap gap-3">
              {similar.map((s) => (
                <span key={s.id} className="flex items-center gap-1.5">
                  <Thumb image={s.image} size={28} alt={s.name} />
                  {s.name} ({s.sku})
                </span>
              ))}
            </div>
          </div>
        )}
        {can('products.photo') && (
          <div className="md:col-span-4">
            {editing ? (
              <ProductPhotos productId={product!.id} name={product!.name} />
            ) : (
              <PendingPhotos files={pending} onChange={setPending} />
            )}
          </div>
        )}
        <Field label="Shtrix-kod" className="md:col-span-2">
          <div className="flex gap-1">
            <TextInput
              value={f.barcode}
              onChange={set('barcode')}
              placeholder="Skanerlang yoki yozing"
              data-scanner="ignore"
            />
            {editing && !f.barcode && (
              <Button
                type="button"
                variant="outline"
                size="icon"
                title="Ichki EAN-13 yaratish"
                onClick={() => genBarcode.mutate()}
              >
                <Barcode className="h-4 w-4" />
              </Button>
            )}
          </div>
        </Field>
        <Field label="Kategoriya">
          <Select value={f.category_id} onChange={set('category_id')}>
            <option value="">—</option>
            {cats.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Brend">
          <TextInput value={f.brand} onChange={set('brand')} />
        </Field>
        <Field label="Asosiy birlik">
          <Select value={f.base_unit} onChange={set('base_unit')}>
            {Object.entries(UNIT_LABEL).map(([v, l]) => (
              <option key={v} value={v}>
                {l}
              </option>
            ))}
          </Select>
        </Field>
        {can('stock.value') && (
          <Field label="Kirim narxi">
            <NumInput value={f.purchase_price} onChange={set('purchase_price')} />
          </Field>
        )}
        {can('stock.value') && (
          <Field label="Ustama %" hint="Kiritilsa — sotuv narxi avtomatik">
            <NumInput value={f.markup_pct} onChange={set('markup_pct')} />
          </Field>
        )}
        <Field label="Chakana narx">
          <NumInput value={f.sale_price} onChange={set('sale_price')} />
        </Field>
        <Field label="Ulgurji narx">
          <NumInput value={f.wholesale_price} onChange={set('wholesale_price')} />
        </Field>
        <Field label="Min qoldiq" hint="Shundan kam — ogohlantirish">
          <NumInput value={f.min_qty} onChange={set('min_qty')} />
        </Field>
        <Field label="Max qoldiq">
          <NumInput value={f.max_qty} onChange={set('max_qty')} />
        </Field>
        <Field label="Yetkazish (kun)">
          <NumInput value={f.lead_time_days} onChange={set('lead_time_days')} />
        </Field>
        <Field label="MXIK (IKPU)">
          <TextInput
            value={f.mxik_code}
            onChange={set('mxik_code')}
            inputMode="numeric"
            maxLength={17}
          />
        </Field>
        <Field label="Qadoq kodi">
          <TextInput value={f.package_code} onChange={set('package_code')} />
        </Field>
        <Field label="QQS %" hint="Bo‘sh — kompaniya standarti">
          <NumInput value={f.vat_rate} onChange={set('vat_rate')} />
        </Field>
        <Field label="Asosiy yetkazib beruvchi" className="md:col-span-2">
          <PartySelect
            type="supplier"
            value={f.default_supplier_id}
            onChange={(id) => setF((s) => ({ ...s, default_supplier_id: id }))}
          />
        </Field>
        <label className="flex items-center gap-2 text-sm md:col-span-2">
          <input type="checkbox" checked={f.track_lots} onChange={set('track_lots')} /> Partiya va
          yaroqlilik muddatini kuzatish (FEFO)
        </label>
        <label className="flex items-center gap-2 text-sm md:col-span-2">
          <input
            type="checkbox"
            checked={f.marking_required}
            onChange={(e) =>
              setF((x) => ({
                ...x,
                marking_required: e.target.checked,
                track_lots: e.target.checked ? true : x.track_lots,
              }))
            }
          />{' '}
          Markirovka (DataMatrix) — har dona kodi kirim va sotuvda skanerlanadi
        </label>
        <div className="space-y-2 md:col-span-4">
          <div className="flex items-center justify-between">
            <span className="text-sm font-medium">
              Qadoq (ena-bola): 1 quti = N dona, qutining o‘z kodi va narxi
            </span>
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() =>
                setUnits((u) => [...u, { name: 'quti', factor: '', barcode: '', sale_price: '' }])
              }
            >
              <Plus className="h-4 w-4" /> Qadoq
            </Button>
          </div>
          {units.map((u, i) => (
            <div key={i} className="grid grid-cols-[1fr_110px_1fr_130px_auto] gap-2">
              <TextInput
                value={u.name}
                placeholder="Nomi (quti, blok)"
                onChange={(e) =>
                  setUnits((s) => s.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)))
                }
              />
              <NumInput
                value={u.factor}
                placeholder={`= ? ${unit(f.base_unit)}`}
                onChange={(e) =>
                  setUnits((s) => s.map((x, j) => (j === i ? { ...x, factor: e.target.value } : x)))
                }
              />
              <TextInput
                value={u.barcode}
                placeholder="Qadoq shtrix-kodi / QR"
                data-scanner="ignore"
                onChange={(e) =>
                  setUnits((s) =>
                    s.map((x, j) => (j === i ? { ...x, barcode: e.target.value } : x)),
                  )
                }
              />
              <NumInput
                value={u.sale_price}
                placeholder={
                  parseNum(f.sale_price) > 0 && parseNum(u.factor) > 1
                    ? String(parseNum(f.sale_price) * parseNum(u.factor))
                    : 'Narxi'
                }
                onChange={(e) =>
                  setUnits((s) =>
                    s.map((x, j) => (j === i ? { ...x, sale_price: e.target.value } : x)),
                  )
                }
              />
              <Button
                type="button"
                size="icon"
                variant="ghost"
                onClick={() => setUnits((s) => s.filter((_, j) => j !== i))}
              >
                <Trash2 className="h-4 w-4" />
              </Button>
            </div>
          ))}
        </div>
        <Field label="Izoh" className="md:col-span-4">
          <TextInput value={f.note} onChange={set('note')} />
        </Field>
      </fieldset>
      {editing && (
        <div className="grid gap-3 border-t pt-3 text-sm md:grid-cols-2">
          <div>
            <div className="mb-1 font-medium">Omborlar bo‘yicha</div>
            {((product!.stock ?? []) as Row[]).length === 0 ? (
              <span className="text-muted-foreground">Qoldiq yo‘q</span>
            ) : (
              ((product!.stock ?? []) as Row[]).map((s) => (
                <div key={s.warehouse_id} className="flex justify-between">
                  <span>{s.warehouse_name}</span>
                  <span>
                    {qty(s.qty)}
                    {Number(s.reserved) ? ` (band ${qty(s.reserved)})` : ''}
                  </span>
                </div>
              ))
            )}
            <div className="text-muted-foreground mt-1 text-xs">
              30 kunda sotildi: {qty(product!.sold_30d)}
            </div>
          </div>
          {((product!.lots ?? []) as Row[]).length > 0 && (
            <div>
              <div className="mb-1 font-medium">Partiyalar</div>
              {((product!.lots ?? []) as Row[]).map((l) => (
                <div key={`${l.warehouse_id}${l.lot_id}`} className="flex justify-between">
                  <span>
                    {l.lot_no || '—'} · {l.expiry_date ?? 'muddatsiz'}
                  </span>
                  <span>{qty(l.qty)}</span>
                </div>
              ))}
            </div>
          )}
          {((product!.receipts ?? []) as Row[]).length > 0 && (
            <div className="md:col-span-2">
              <div className="mb-1 font-medium">Oxirgi kirimlar</div>
              {((product!.receipts ?? []) as Row[]).map((r) => (
                <div key={r.id + r.doc_date + r.quantity} className="flex justify-between">
                  <span>
                    {r.doc_date} · {r.number} · {r.supplier_name ?? ''}
                  </span>
                  <span>
                    {qty(r.quantity)} × {fmt(r.unit_cost)}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </Modal>
  );
}

function ImportDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { can } = useApp();
  const qc = useQueryClient();
  const whs = useWarehouses();
  const [rows, setRows] = useState<Array<Record<string, unknown>>>([]);
  const [unknown, setUnknown] = useState<string[]>([]);
  const [report, setReport] = useState<Row | null>(null);
  const [wh, setWh] = useState('');
  useEffect(() => {
    if (!open) {
      setRows([]);
      setReport(null);
      setUnknown([]);
    }
  }, [open]);
  const run = useMutation({
    mutationFn: (dry: boolean) =>
      http.post<Row>('/products/import', { rows, dry_run: dry, opening_warehouse_id: wh || null }),
    onSuccess: (r) => {
      setReport(r);
      if (!r.dry_run) {
        toast.success(
          `Import: ${r.created} yangi, ${r.updated} yangilandi${r.opening_document ? `, qoldiq hujjati ${r.opening_document}` : ''}`,
        );
        void qc.invalidateQueries();
      }
    },
    onError: (e: Error) => toast.error(e.message),
  });
  const hasQty = rows.some(
    (r) => r.quantity !== undefined && r.quantity !== null && r.quantity !== '',
  );
  return (
    <Modal
      open={open}
      onClose={onClose}
      wide
      title="Excel’dan mahsulot import"
      footer={
        <>
          <Button
            variant="outline"
            disabled={!rows.length || run.isPending}
            onClick={() => run.mutate(true)}
          >
            Tekshirish
          </Button>
          <Button
            disabled={
              !report?.dry_run ||
              (report.errors > 0 && report.created + report.updated === 0) ||
              run.isPending
            }
            onClick={() => run.mutate(false)}
          >
            Import qilish
          </Button>
        </>
      }
    >
      <div className="space-y-3 text-sm">
        <div className="flex flex-wrap items-center gap-2">
          <input
            type="file"
            accept=".xlsx,.xls,.csv"
            onChange={async (e) => {
              const file = e.target.files?.[0];
              if (!file) return;
              const r = await readProductsXlsx(file);
              setRows(r.rows);
              setUnknown(r.unknown);
              setReport(null);
              toast.success(`${r.rows.length} qator o‘qildi`);
            }}
          />
          <Button variant="link" size="sm" onClick={() => void downloadProductTemplate()}>
            Shablonni yuklab olish
          </Button>
        </div>
        {unknown.length > 0 && (
          <p className="text-amber-600">Tanilmagan ustunlar (e’tiborsiz): {unknown.join(', ')}</p>
        )}
        {hasQty && can('docs.opening') && (
          <Field
            label="“Qoldiq” ustuni — boshlang‘ich qoldiq qaysi omborga?"
            hint="Bo‘sh — qoldiq yuklanmaydi"
          >
            <Select value={wh} onChange={(e) => setWh(e.target.value)}>
              <option value="">— qoldiq yuklanmasin —</option>
              {whs.list.map((w) => (
                <option key={w.id} value={w.id}>
                  {w.name}
                </option>
              ))}
            </Select>
          </Field>
        )}
        {report && (
          <div className="space-y-2">
            <div className="flex gap-3">
              <Badge variant="success">yangi: {report.created}</Badge>
              <Badge variant="info">yangilanadi: {report.updated}</Badge>
              <Badge variant={report.errors ? 'destructive' : 'secondary'}>
                xato: {report.errors}
              </Badge>
              {!report.dry_run && <Badge variant="success">bajarildi</Badge>}
            </div>
            {(report.report as Row[]).filter((r) => r.action === 'error').length > 0 && (
              <div className="max-h-48 overflow-auto rounded border p-2">
                {(report.report as Row[])
                  .filter((r) => r.action === 'error')
                  .map((r) => (
                    <div key={r.row} className="text-rose-600">
                      {r.row}-qator {r.name ? `(${r.name})` : ''}: {r.message}
                    </div>
                  ))}
              </div>
            )}
          </div>
        )}
        <p className="text-muted-foreground text-xs">
          SKU yoki shtrix-kod mos kelsa — mahsulot yangilanadi, aks holda yangisi yaratiladi. Avval
          “Tekshirish” — hech narsa saqlanmaydi.
        </p>
      </div>
    </Modal>
  );
}

function CategoriesDialog({
  open,
  onClose,
  cats,
}: {
  open: boolean;
  onClose: () => void;
  cats: Row[];
}) {
  const qc = useQueryClient();
  const [name, setName] = useState('');
  const [parent, setParent] = useState('');
  const save = useMutation({
    mutationFn: (v: { id?: string; name: string; parent_id: string | null }) =>
      v.id ? http.patch(`/categories/${v.id}`, v) : http.post('/categories', v),
    onSuccess: () => {
      setName('');
      void qc.invalidateQueries({ queryKey: ['categories'] });
    },
    onError: (e: Error) => toast.error(e.message),
  });
  const byId = new Map(cats.map((c) => [c.id, c]));
  return (
    <Modal open={open} onClose={onClose} title="Kategoriyalar">
      <div className="flex gap-2">
        <TextInput
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="Yangi kategoriya"
        />
        <Select value={parent} onChange={(e) => setParent(e.target.value)}>
          <option value="">Yuqori daraja</option>
          {cats.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </Select>
        <Button
          disabled={!name.trim()}
          onClick={() => save.mutate({ name: name.trim(), parent_id: parent || null })}
        >
          Qo‘shish
        </Button>
      </div>
      <ul className="divide-y text-sm">
        {cats.map((c) => (
          <li key={c.id} className="flex items-center justify-between py-1.5">
            <span>
              {c.parent_id ? (
                <span className="text-muted-foreground">{byId.get(c.parent_id)?.name} / </span>
              ) : null}
              {c.name}
            </span>
            <span className="flex items-center gap-2">
              <span className="text-muted-foreground text-xs">{c.product_count} ta</span>
              <Button
                size="sm"
                variant="ghost"
                onClick={() => {
                  const n = window.prompt('Yangi nom', c.name);
                  if (n && n.trim())
                    save.mutate({ id: c.id, name: n.trim(), parent_id: c.parent_id });
                }}
              >
                <Pencil className="h-3 w-3" />
              </Button>
            </span>
          </li>
        ))}
      </ul>
    </Modal>
  );
}

export function LabelsDialog({
  items,
  onClose,
  onPrint,
}: {
  items: Row[] | null;
  onClose: () => void;
  onPrint: (
    rows: Array<{
      name: string;
      sku: string;
      barcode: string | null;
      price: number | null;
      copies: number;
    }>,
  ) => void;
}) {
  const [copies, setCopies] = useState<Record<string, string>>({});
  useEffect(() => setCopies({}), [items]);
  return (
    <Modal
      open={!!items}
      onClose={onClose}
      title="Yorliq (label) chop etish"
      footer={
        <Button
          onClick={() => {
            onPrint(
              (items ?? []).map((p) => ({
                name: p.name,
                sku: p.sku,
                barcode: p.barcode,
                price: Number(p.sale_price) || null,
                copies: Math.max(0, Math.round(parseNum(copies[p.id] ?? '1'))),
              })),
            );
            onClose();
          }}
        >
          Chop etish
        </Button>
      }
    >
      {(items ?? []).map((p) => (
        <div key={p.id} className="flex items-center justify-between gap-2 text-sm">
          <span>
            {p.name} <span className="text-muted-foreground text-xs">{p.barcode ?? p.sku}</span>
          </span>
          <NumInput
            className="w-24"
            value={copies[p.id] ?? '1'}
            onChange={(e) => setCopies((c) => ({ ...c, [p.id]: e.target.value }))}
          />
        </div>
      ))}
      <p className="text-muted-foreground text-xs">
        O‘lcham va printer — Sozlamalar → Bu qurilma → Yorliq.
      </p>
    </Modal>
  );
}
