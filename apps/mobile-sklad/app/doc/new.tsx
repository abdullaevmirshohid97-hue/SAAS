import Ionicons from '@expo/vector-icons/Ionicons';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Crypto from 'expo-crypto';
import * as Haptics from 'expo-haptics';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Alert, FlatList, KeyboardAvoidingView, Platform, ScrollView, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { ApiError, errorMessage, http, isNetworkError } from '../../src/lib/api';
import { day, DOC, localDay, money, parseNum, qty, unit } from '../../src/lib/format';
import { lookupCode, markingOf, takeHandoff, type Found } from '../../src/lib/lookup';
import { isOnline, useOnline } from '../../src/lib/net';
import { enqueueDocument, enqueuePhoto } from '../../src/lib/outbox';
import { deleteFiles, type Prepared } from '../../src/lib/photos';
import { useInvalidate, useLocations, useSuppliers, useWarehouses } from '../../src/lib/queries';
import { useSession } from '../../src/lib/session';
import type { DocType, Location, Party, Product, StockRow } from '../../src/lib/types';
import { usePhotoCapture } from '../../src/lib/use-photo-capture';
import {
  Badge,
  Button,
  Card,
  Chip,
  Empty,
  Field,
  IconButton,
  SectionTitle,
  Stepper,
  T,
  Touch,
  type IconName,
} from '../../src/ui/kit';
import { openViewer, ProductImage } from '../../src/ui/media';
import { ProductSearchSheet } from '../../src/ui/product-search';
import { Scanner } from '../../src/ui/scanner';
import { Header, Screen } from '../../src/ui/screen';
import { ActionSheet, Sheet } from '../../src/ui/sheet';
import { radius, shadow, space, useTheme } from '../../src/ui/theme';
import { useToast } from '../../src/ui/toast';

// =============================================================================
// HUJJAT MUHARRIRI (mobil): kirim / inventarizatsiya / ko'chirish / chiqim.
//   • Skaner doim qo'l ostida: har o'qishda qator qo'shiladi, tovar SURATI bilan.
//   • ENA-BOLA: quti (ena) shtrix-kodi → +1 quti (15 dona), dona (bola) kodi →
//     +1 dona. "20 dona keldi, qutida 15" = 1 quti + 5 dona — bir qatorda.
//   • Markirovka (DataMatrix): har dona kodi qatorga yoziladi, partiya/muddat
//     koddan olinadi; omborda bor kod qayta qabul qilinmaydi.
//   • Joy (polka): A1, A2 … — kirim/inventarizatsiyada tovar qayerga qo'yilgani.
//   • Inventarizatsiya: ombor/polkaning kutilgan ro'yxati yuklanadi → skaner
//     yoki son → kam/ortiq; sanalmaganlar 0 yoki chiqarib tashlanadi.
//   • Qoralama telefonda avtomatik saqlanadi; internet yo'q — navbatga tushadi,
//     idempotency_key bilan (takror hujjat bo'lmaydi).
// =============================================================================

type Pack = { name: string; factor: number };

type Line = {
  key: string;
  product: Product;
  /** Ena — mahsulot qadog'i (quti), bo'lmasa null. */
  pack: Pack | null;
  /** Qutilar soni */
  packs: string;
  /** Donalar soni (bola). Inventarizatsiyada '' — hali sanalmagan. */
  count: string;
  /** 1 dona (asosiy birlik) kirim narxi */
  price: string;
  lot_no: string;
  expiry_date: string;
  location_id: string | null;
  /** Markirovka kodlari (skanerdan xom satr) */
  codes: string[];
  system: number | null;
};

type Draft = {
  key: string;
  warehouse_id: string | null;
  to_warehouse_id: string | null;
  supplier: Pick<Party, 'id' | 'name'> | null;
  external_ref: string;
  reason: string;
  note: string;
  /** Hammasi shu polkaga (qatorda alohida tanlanmagan bo'lsa) */
  default_location_id: string | null;
  lines: Line[];
  photos: Prepared[];
};

const TYPES: DocType[] = ['receipt', 'count', 'transfer', 'issue'];
const draftKey = (tenant: string, type: string) => `clary.sklad.draft.${tenant}.${type}`;
const lastWhKey = (tenant: string) => `clary.sklad.lastwh.${tenant}`;
const emptyDraft = (): Draft => ({
  key: `mob-${Crypto.randomUUID()}`,
  warehouse_id: null,
  to_warehouse_id: null,
  supplier: null,
  external_ref: '',
  reason: '',
  note: '',
  default_location_id: null,
  lines: [],
  photos: [],
});

/** Mahsulotning ena qadog'i (eng kichik "1 dan katta" qadoq). */
function packOf(p: Product): Pack | null {
  const list = (p.units ?? [])
    .map((u) => ({ name: u.name, factor: Number(u.factor) }))
    .filter((u) => u.factor > 1)
    .sort((a, b) => a.factor - b.factor);
  return list[0] ?? null;
}

/** Qatordagi jami asosiy birlik (dona): qutilar × qadoq + donalar. */
const lineQty = (l: Pick<Line, 'pack' | 'packs' | 'count'>) =>
  Math.round((parseNum(l.packs) * (l.pack?.factor ?? 0) + parseNum(l.count)) * 1000) / 1000;

/** Eski (2.1) qoralama qatori → yangi ko'rinish (ilova yangilansa qoralama yo'qolmasin). */
function migrateLine(x: Record<string, unknown>): Line {
  if ('packs' in x) {
    const l = x as unknown as Line;
    return { ...l, location_id: l.location_id ?? null, codes: l.codes ?? [] };
  }
  const product = x.product as Product;
  const factor = Number(x.factor ?? 1) || 1;
  const old = String(x.count ?? '');
  const price = String(x.price ?? '');
  return {
    key: String(x.key ?? Crypto.randomUUID()),
    product,
    pack: factor !== 1 ? { name: String(x.unitLabel ?? 'qadoq'), factor } : packOf(product),
    packs: factor !== 1 ? old : '0',
    count: factor !== 1 ? '0' : old,
    price:
      factor !== 1 && price ? String(Math.round((parseNum(price) / factor) * 100) / 100) : price,
    lot_no: String(x.lot_no ?? ''),
    expiry_date: String(x.expiry_date ?? ''),
    location_id: null,
    codes: [],
    system: (x.system as number | null) ?? null,
  };
}

function restoreDraft(raw: string | null): Draft | null {
  if (!raw) return null;
  try {
    const d = JSON.parse(raw) as Draft & { lines: Array<Record<string, unknown>> };
    return {
      ...emptyDraft(),
      ...d,
      default_location_id: d.default_location_id ?? null,
      lines: (d.lines ?? []).map(migrateLine),
    };
  } catch {
    return null;
  }
}

/** Qoldiq qatoridan (inventarizatsiya varag'i) mahsulot ko'rinishi. */
function productFromStock(r: StockRow): Product {
  return {
    id: r.product_id,
    sku: r.sku,
    barcode: r.barcode,
    name: r.product_name,
    base_unit: r.base_unit,
    sale_price: r.sale_price,
    track_lots: !!r.track_lots,
    marking_required: !!r.marking_required,
    is_active: true,
    units: r.units ?? [],
    location: r.location_id ? { id: r.location_id, code: r.location_code ?? '' } : null,
    image: r.image,
  };
}

export default function DocEditor() {
  const { c } = useTheme();
  const insets = useSafeAreaInsets();
  const toast = useToast();
  const online = useOnline();
  const inv = useInvalidate();
  const params = useLocalSearchParams<{
    type?: string;
    supplier_id?: string;
    supplier_name?: string;
    /** Ombor kartasidan: "shu polkani sanash" — ombor va polka oldindan tanlanadi */
    warehouse_id?: string;
    location_id?: string;
  }>();
  const type = (TYPES.includes(params.type as DocType) ? params.type : 'receipt') as DocType;
  const meta = DOC[type];
  const { tenant, ctx, can } = useSession();
  const whs = useWarehouses();
  const cap = usePhotoCapture();
  const showPrice = type === 'receipt' && can('stock.value');
  const usesLocation = type === 'receipt' || type === 'count';

  const [d, setDraft] = useState<Draft | null>(null);
  const dRef = useRef<Draft | null>(null);
  const setD = useCallback((next: Draft | null | ((x: Draft | null) => Draft | null)) => {
    const v = typeof next === 'function' ? next(dRef.current) : next;
    dRef.current = v;
    setDraft(v);
  }, []);
  const [scanOpen, setScanOpen] = useState(true);
  const [searchOpen, setSearchOpen] = useState(false);
  const [supplierOpen, setSupplierOpen] = useState(false);
  const [lineEdit, setLineEdit] = useState<string | null>(null);
  const [photoSheet, setPhotoSheet] = useState(false);
  const [saving, setSaving] = useState<'draft' | 'post' | null>(null);
  const [flashKey, setFlashKey] = useState<string | null>(null);
  const [scanBusy, setScanBusy] = useState(false);
  const [formOpen, setFormOpen] = useState(false);
  const [view, setView] = useState<'all' | 'todo' | 'diff'>('all');
  const [sheetLoading, setSheetLoading] = useState(false);
  const listRef = useRef<FlatList<Line>>(null);
  const supplierFromForm = useRef(false);
  const loaded = useRef(false);

  const allowed = useMemo(() => {
    const list = whs.data ?? [];
    return ctx?.warehouse_ids ? list.filter((w) => ctx.warehouse_ids!.includes(w.id)) : list;
  }, [whs.data, ctx?.warehouse_ids]);
  const locs = useLocations(usesLocation ? (d?.warehouse_id ?? null) : null);
  const locations = useMemo(() => (locs.data ?? []).filter((l) => l.is_active), [locs.data]);

  // --- Qoralamani tiklash ------------------------------------------------------------
  useEffect(() => {
    if (!tenant || loaded.current) return;
    loaded.current = true;
    void (async () => {
      const restored = restoreDraft(await AsyncStorage.getItem(draftKey(tenant.slug, type)));
      if (restored?.lines.length)
        toast.show(`Qoralama tiklandi: ${restored.lines.length} qator`, 'info');
      const base = restored ?? emptyDraft();
      if (params.warehouse_id && !base.lines.length) {
        base.warehouse_id = params.warehouse_id;
        base.default_location_id = params.location_id ?? null;
      }
      // Yetkazib beruvchi kartasidan "Kirim qilish" — kimdan kelgani oldindan tanlangan.
      if (params.supplier_id && type === 'receipt' && !base.supplier)
        base.supplier = { id: params.supplier_id, name: params.supplier_name ?? '' };
      setD(base);
    })();
  }, [tenant, type, toast, setD, params.supplier_id, params.supplier_name]);

  // Anketadan qaytganda (yangi yetkazib beruvchi saqlandi) — o'sha firma shu kirimda tanlanadi.
  useEffect(() => {
    const id = params.supplier_id;
    if (!id || type !== 'receipt' || !dRef.current) return;
    setD((x) =>
      x && x.supplier?.id !== id ? { ...x, supplier: { id, name: params.supplier_name ?? '' } } : x,
    );
  }, [params.supplier_id, params.supplier_name, type, setD]);

  // Ombor: oxirgi ishlatilgani → kompaniya standarti → birinchisi (xodim har safar tanlamaydi).
  useEffect(() => {
    if (!d || d.warehouse_id || !allowed.length || !tenant) return;
    void (async () => {
      const last = await AsyncStorage.getItem(lastWhKey(tenant.slug));
      const def = ctx?.settings.default_warehouse_id;
      const pick =
        allowed.find((w) => w.id === last) ?? allowed.find((w) => w.id === def) ?? allowed[0]!;
      setD((x) => (x && !x.warehouse_id ? { ...x, warehouse_id: pick.id } : x));
    })();
  }, [d, allowed, ctx?.settings.default_warehouse_id, tenant, setD]);

  const chooseWarehouse = (id: string) => {
    // "Shu polkani sanash" — polkadagi tovarlar ro'yxati darhol yuklanadi.
    const autoLoaded = useRef(false);
    useEffect(() => {
      if (autoLoaded.current || type !== 'count' || !params.location_id) return;
      if (!d || d.lines.length || d.warehouse_id !== params.warehouse_id) return;
      autoLoaded.current = true;
      void loadSheet(params.location_id);
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [d, type, params.location_id, params.warehouse_id]);

    if (!d) return;
    if (tenant) void AsyncStorage.setItem(lastWhKey(tenant.slug), id);
    // Polkalar omborga tegishli — ombor almashsa tanlangan polkalar tozalanadi.
    setD({
      ...d,
      warehouse_id: id,
      default_location_id: null,
      lines: d.lines.map((l) => ({ ...l, location_id: null })),
    });
  };

  // Ko'chirish/chiqimda majburiy maydon (qayerga / sabab) bo'sh bo'lsa — forma darhol ochiladi.
  const formAsked = useRef(false);
  useEffect(() => {
    if (!d || formAsked.current || d.lines.length) return;
    if ((type === 'transfer' && !d.to_warehouse_id) || (type === 'issue' && !d.reason)) {
      formAsked.current = true;
      setFormOpen(true);
    }
  }, [d, type]);

  // Avtosaqlash
  useEffect(() => {
    if (!d || !tenant) return;
    const t = setTimeout(() => {
      if (d.lines.length || d.photos.length)
        void AsyncStorage.setItem(draftKey(tenant.slug, type), JSON.stringify(d));
      else void AsyncStorage.removeItem(draftKey(tenant.slug, type));
    }, 400);
    return () => clearTimeout(t);
  }, [d, tenant, type]);

  const flash = (key: string) => {
    setTimeout(() => {
      listRef.current?.scrollToOffset({ offset: 0, animated: true });
      setFlashKey(key);
      setTimeout(() => setFlashKey(null), 700);
    }, 0);
  };

  /** Topilgan tovar → qator: ena kodi +1 quti, bola kodi +1 dona, markirovka kodi yoziladi. */
  const addFound = useCallback(
    (f: Found): boolean => {
      const x = dRef.current;
      if (!x) return false;
      const p = f.product;
      const lotNo = f.scan?.batch ?? f.lot?.lot_no ?? '';
      const exp = f.scan?.expiry ?? f.lot?.expiry_date ?? '';
      const isPack = !!f.unit && Number(f.unit.factor) > 1;
      const raw = f.marking?.raw ?? null;
      if (raw && x.lines.some((l) => l.codes.includes(raw))) {
        void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
        toast.show('Bu dona allaqachon skanerlangan', 'warning');
        return false;
      }
      if (raw && f.marking?.status === 'in_stock' && type === 'receipt') {
        void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
        toast.show('Bu kod allaqachon omborda — boshqa donani skanerlang', 'error');
        return false;
      }
      const lotFits = (l: Line) =>
        type === 'count' ||
        ((!lotNo || !l.lot_no || l.lot_no === lotNo) &&
          (!exp || !l.expiry_date || l.expiry_date === exp));
      const i = x.lines.findIndex((l) => l.product.id === p.id && lotFits(l));
      let key = '';
      if (i >= 0) {
        const lines = [...x.lines];
        const l = { ...lines[i]! };
        // Miqdori oldin yozilgan (masalan, "1 quti = 15"), kodlari hali to'liq emas — skanerlangan
        // markirovka o'sha sanalgan donalardan biriniki: miqdor o'zgarmaydi, faqat kod yoziladi.
        const fills = !!raw && !isPack && l.codes.length < lineQty(l);
        if (fills) {
          /* faqat kod */
        } else if (isPack) {
          l.pack = l.pack ?? { name: f.unit!.name, factor: Number(f.unit!.factor) };
          l.packs = String(parseNum(l.packs) + 1);
        } else {
          l.count = String(parseNum(l.count) + 1);
        }
        if (lotNo && !l.lot_no) l.lot_no = lotNo;
        if (exp && !l.expiry_date) l.expiry_date = exp;
        if (raw) l.codes = [...l.codes, raw];
        lines.splice(i, 1);
        lines.unshift(l);
        key = l.key;
        setD({ ...x, lines });
      } else {
        const cost = Number(p.last_cost ?? 0) || Number(p.purchase_price ?? 0);
        const line: Line = {
          key: Crypto.randomUUID(),
          product: p,
          pack: isPack ? { name: f.unit!.name, factor: Number(f.unit!.factor) } : packOf(p),
          packs: isPack ? '1' : '0',
          count: isPack ? '0' : '1',
          price: cost ? String(Math.round(cost * 100) / 100) : '',
          lot_no: lotNo,
          expiry_date: exp,
          location_id: usesLocation ? (p.location?.id ?? x.default_location_id ?? null) : null,
          codes: raw ? [raw] : [],
          system:
            type === 'count' || type === 'transfer' || type === 'issue'
              ? Number(p.available ?? p.stock ?? 0)
              : null,
        };
        key = line.key;
        setD({ ...x, lines: [line, ...x.lines] });
      }
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      flash(key);
      return true;
    },
    [type, toast, setD, usesLocation],
  );

  // Skaner/mahsulot sahifasi/yangi mahsulotdan uzatilgan tovarlar — ekran fokusga qaytganda.
  const ready = d !== null;
  useFocusEffect(
    useCallback(() => {
      if (!ready) return;
      for (const f of takeHandoff()) addFound(f);
    }, [ready, addFound]),
  );

  const onCode = async (code: string) => {
    if (scanBusy) return;
    setScanBusy(true);
    let alertOpen = false;
    try {
      const f = await lookupCode(code, d?.warehouse_id);
      if (f) addFound(f);
      else {
        void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
        alertOpen = true;
        const mk = markingOf(code);
        Alert.alert(
          'Topilmadi',
          mk
            ? `Markirovka kodi (GTIN ${mk.gtin ?? '?'}) — bu mahsulot katalogda yo‘q. Avval mahsulotni yarating.`
            : `Kod: ${code}`,
          [
            { text: 'OK', style: 'cancel', onPress: () => setScanBusy(false) },
            ...(can('products.manage')
              ? [
                  {
                    text: 'Yangi mahsulot',
                    onPress: () => {
                      setScanBusy(false);
                      router.push({
                        pathname: '/product/edit',
                        params: {
                          barcode: mk?.gtin ? mk.gtin.replace(/^0/, '') : code,
                          returnTo: 'editor',
                          marking: mk ? '1' : undefined,
                        },
                      });
                    },
                  },
                ]
              : []),
          ],
          { cancelable: true, onDismiss: () => setScanBusy(false) },
        );
      }
    } catch (e) {
      toast.show(errorMessage(e), 'error');
    } finally {
      if (!alertOpen) setScanBusy(false);
    }
  };

  const upd = (key: string, patch: Partial<Line>) =>
    setD((x) =>
      x ? { ...x, lines: x.lines.map((l) => (l.key === key ? { ...l, ...patch } : l)) } : x,
    );
  const removeLine = (key: string) =>
    setD((x) => (x ? { ...x, lines: x.lines.filter((l) => l.key !== key) } : x));

  const totals = useMemo(() => {
    let sum = 0;
    let n = 0;
    let counted = 0;
    let diffs = 0;
    for (const l of d?.lines ?? []) {
      const q = lineQty(l);
      sum += q * parseNum(l.price);
      n += q;
      if (type === 'count') {
        if (l.count !== '' || parseNum(l.packs) > 0) {
          counted++;
          if (l.system != null && Math.abs(q - l.system) > 1e-9) diffs++;
        }
      }
    }
    return { sum, n, counted, diffs };
  }, [d?.lines, type]);

  // --- Inventarizatsiya varag'i: ombor/polkadagi kutilgan tovarlar -------------------------
  const loadSheet = async (locationId: string | null) => {
    if (!d?.warehouse_id) return;
    setSheetLoading(true);
    try {
      const r = await http.get<{ items: StockRow[] }>('/stock', {
        warehouse_id: d.warehouse_id,
        location_id: locationId ?? undefined,
        limit: 3000,
      });
      const have = new Set(d.lines.map((l) => l.product.id));
      const add: Line[] = r.items
        .filter((s) => !have.has(s.product_id) && Number(s.qty) !== 0)
        .map((s) => {
          const p = productFromStock(s);
          return {
            key: Crypto.randomUUID(),
            product: p,
            pack: packOf(p),
            packs: '0',
            count: '',
            price: '',
            lot_no: '',
            expiry_date: '',
            location_id: s.location_id ?? locationId,
            codes: [],
            system: Number(s.qty),
          };
        });
      setD({ ...d, default_location_id: locationId, lines: [...d.lines, ...add] });
      toast.show(
        add.length ? `${add.length} ta tovar — sanashni boshlang` : 'Bu joyda qoldiq yo‘q',
        add.length ? 'success' : 'info',
      );
    } catch (e) {
      toast.show(errorMessage(e), 'error');
    } finally {
      setSheetLoading(false);
    }
  };

  if (!d)
    return (
      <Screen>
        <Empty icon="hourglass-outline" title="Ochilmoqda…" />
      </Screen>
    );

  const noWarehouses = whs.isSuccess && allowed.length === 0;
  const wh = allowed.find((w) => w.id === d.warehouse_id);
  const toWh =
    allowed.find((w) => w.id === d.to_warehouse_id) ??
    (whs.data ?? []).find((w) => w.id === d.to_warehouse_id);
  const defLoc = locations.find((l) => l.id === d.default_location_id);
  const reasons = (ctx?.settings.issue_reasons as string[] | undefined) ?? [
    'Yaroqsiz',
    'Ichki ehtiyoj',
    'Yo‘qotish',
  ];
  const uncounted =
    type === 'count' ? d.lines.filter((l) => l.count === '' && !(parseNum(l.packs) > 0)) : [];
  const problems: string[] = [];
  if (!d.warehouse_id) problems.push('Omborni tanlang');
  if (!d.lines.length) problems.push('Kamida bitta tovar qo‘shing');
  if (type === 'transfer' && (!d.to_warehouse_id || d.to_warehouse_id === d.warehouse_id))
    problems.push('Qabul qiluvchi omborni tanlang');
  if (type === 'issue' && !d.reason) problems.push('Sababni tanlang');
  if (type !== 'count' && d.lines.some((l) => !(lineQty(l) > 0)))
    problems.push('Miqdor 0 dan katta bo‘lsin');
  if (type === 'receipt' && d.lines.some((l) => l.product.track_lots && !l.expiry_date))
    problems.push('Partiyali tovarga yaroqlilik muddati kerak');
  if (d.lines.some((l) => l.codes.length > lineQty(l)))
    problems.push('Markirovka kodlari miqdordan ko‘p');

  const lineNote = (l: Line) => {
    const packs = parseNum(l.packs);
    const loose = parseNum(l.count);
    if (!l.pack || !(packs > 0)) return null;
    return loose > 0
      ? `${qty(packs)} ${l.pack.name} (×${qty(l.pack.factor)}) + ${qty(loose)} ${unit(l.product.base_unit)}`
      : null;
  };

  const payload = (lines: Line[], post: boolean, confirmDup?: boolean) => ({
    doc_type: type,
    warehouse_id: d.warehouse_id,
    to_warehouse_id: type === 'transfer' ? d.to_warehouse_id : undefined,
    supplier_id: type === 'receipt' ? (d.supplier?.id ?? null) : undefined,
    external_ref: d.external_ref.trim() || null,
    reason: type === 'issue' ? d.reason : null,
    note: d.note.trim() || null,
    post,
    receive_now: true,
    idempotency_key: d.key,
    ...(confirmDup ? { confirm_duplicate: true } : {}),
    lines: lines.map((l) => {
      const pureBoxes = !!l.pack && parseNum(l.packs) > 0 && !(parseNum(l.count) > 0);
      return {
        product_id: l.product.id,
        quantity: lineQty(l),
        price: showPrice && l.price.trim() !== '' ? parseNum(l.price) : undefined,
        unit_label: pureBoxes ? l.pack!.name : null,
        unit_factor: pureBoxes ? l.pack!.factor : 1,
        lot_no: type === 'receipt' ? l.lot_no.trim() || null : null,
        expiry_date:
          type === 'receipt' && /^\d{4}-\d{2}-\d{2}$/.test(l.expiry_date) ? l.expiry_date : null,
        location_id: usesLocation ? (l.location_id ?? d.default_location_id ?? null) : null,
        marking_codes: l.codes.length ? l.codes : undefined,
        note: lineNote(l),
      };
    }),
  });

  const finish = async () => {
    await AsyncStorage.removeItem(draftKey(tenant!.slug, type));
  };

  const queue = async (lines: Line[], post: boolean) => {
    await enqueueDocument({
      payload: payload(lines, post),
      summary: {
        doc_type: type,
        title: `${meta.label}${d.supplier ? ` · ${d.supplier.name}` : ''}`,
        lines: lines.length,
        total: totals.sum,
        warehouse: wh?.name ?? '',
        supplier: d.supplier?.name ?? null,
      },
      photos: d.photos.map((p) => ({ main: p.main, thumb: p.thumb })),
    });
    await finish();
    toast.show('Navbatga qo‘yildi — internet kelganda o‘zi yuboriladi', 'warning');
    router.back();
  };

  const send = async (lines: Line[], post: boolean, confirmDup = false) => {
    setSaving(post ? 'post' : 'draft');
    try {
      if (!isOnline()) return await queue(lines, post);
      const r = await http.post<{
        id: string;
        number: string;
        status: string;
        warnings?: string[];
        replay?: boolean;
      }>('/documents', payload(lines, post, confirmDup), 45_000);
      for (const ph of d.photos) {
        await enqueuePhoto({
          target: { type: 'document', id: r.id, label: r.number },
          main: ph.main,
          thumb: ph.thumb,
          note: 'Nakladnoy',
        });
      }
      await finish();
      inv.docs();
      toast.show(`${r.number} ${r.status === 'posted' ? 'o‘tkazildi' : 'saqlandi'}`, 'success');
      for (const w of r.warnings ?? []) setTimeout(() => toast.show(w, 'warning'), 1600);
      router.replace(`/doc/${r.id}`);
    } catch (e) {
      if (isNetworkError(e)) return await queue(lines, post);
      if (e instanceof ApiError && e.code === 'DUPLICATE_INVOICE') {
        Alert.alert('Faktura takrorlanmoqda', e.message, [
          { text: 'Bekor', style: 'cancel' },
          { text: 'Baribir saqlash', onPress: () => void send(lines, post, true) },
        ]);
        return;
      }
      toast.show(errorMessage(e), 'error');
    } finally {
      setSaving(null);
    }
  };

  const submit = (post: boolean) => {
    if (problems.length) return toast.show(problems[0]!, 'error');
    if (type === 'count' && uncounted.length) {
      const counted = d.lines.filter((l) => !uncounted.includes(l));
      Alert.alert(
        `${uncounted.length} ta tovar sanalmagan`,
        'To‘liq inventarizatsiyada sanalmagan tovar yo‘q deb (0) hisoblanadi. Qisman sanash bo‘lsa — ularni chiqarib tashlang.',
        [
          { text: 'Bekor', style: 'cancel' },
          ...(counted.length
            ? [{ text: 'Chiqarib tashlash', onPress: () => void send(counted, post) }]
            : []),
          {
            text: '0 deb hisoblash',
            style: 'destructive' as const,
            onPress: () =>
              void send(
                d.lines.map((l) => (uncounted.includes(l) ? { ...l, count: '0' } : l)),
                post,
              ),
          },
        ],
      );
      return;
    }
    void send(d.lines, post);
  };

  const clearDraft = () =>
    Alert.alert('Qoralamani tozalash', 'Barcha qatorlar o‘chiriladi.', [
      { text: 'Bekor', style: 'cancel' },
      {
        text: 'Tozalash',
        style: 'destructive',
        onPress: () => {
          for (const p of d.photos) void deleteFiles(p.main, p.thumb);
          setD({ ...emptyDraft(), warehouse_id: d.warehouse_id });
        },
      },
    ]);

  const addInvoicePhotos = async (src: 'camera' | 'gallery') => {
    const left = Math.max(1, 6 - d.photos.length);
    const got =
      src === 'camera' ? await cap.fromCamera(left, 'Nakladnoy') : await cap.fromGallery(left);
    if (got.length) setD((x) => (x ? { ...x, photos: [...x.photos, ...got].slice(0, 6) } : x));
  };

  const editing = d.lines.find((l) => l.key === lineEdit) ?? null;

  // Hujjat "konteksti": ombor (+ polka), yetkazib beruvchi/faktura yoki sabab.
  const formIssue = !d.warehouse_id
    ? 'Ombor'
    : type === 'transfer' && (!d.to_warehouse_id || d.to_warehouse_id === d.warehouse_id)
      ? 'Qayerga?'
      : type === 'issue' && !d.reason
        ? 'Sabab'
        : null;
  const contextSub =
    type === 'receipt'
      ? [
          d.supplier?.name ?? 'Yetkazib beruvchi tanlanmagan',
          d.external_ref ? `№ ${d.external_ref}` : 'nakladnoy № —',
        ].join(' · ')
      : type === 'issue'
        ? d.reason || 'Sabab tanlanmagan'
        : type === 'transfer'
          ? `→ ${toWh?.name ?? 'qabul qiluvchi ombor tanlanmagan'}`
          : 'Skanerlang yoki sonini yozing — farq avtomatik';

  const shown =
    type !== 'count' || view === 'all'
      ? d.lines
      : view === 'todo'
        ? uncounted
        : d.lines.filter(
            (l) =>
              !uncounted.includes(l) && l.system != null && Math.abs(lineQty(l) - l.system) > 1e-9,
          );

  const listHeader = (
    <View style={{ gap: space.sm }}>
      {d.photos.length > 0 && (
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={{ gap: 8 }}
        >
          {d.photos.map((p, i) => (
            <Touch
              key={p.main}
              onPress={() =>
                openViewer(
                  d.photos.map((x) => ({ local: x.main })),
                  i,
                  'Nakladnoy',
                )
              }
              onLongPress={() => {
                void deleteFiles(p.main, p.thumb);
                setD({ ...d, photos: d.photos.filter((x) => x !== p) });
              }}
            >
              <ProductImage local={p.thumb} size={60} r={12} />
            </Touch>
          ))}
        </ScrollView>
      )}
      {type === 'count' && d.warehouse_id && (
        <CountSheetCard
          locations={locations}
          loading={sheetLoading}
          selected={d.default_location_id}
          total={d.lines.length}
          counted={totals.counted}
          diffs={totals.diffs}
          view={view}
          onView={setView}
          onLoad={(locId) => void loadSheet(locId)}
        />
      )}
      <SectionTitle
        title={`Tovarlar · ${d.lines.length}`}
        right={d.lines.length ? <T v="caption" muted>{`jami ${qty(totals.n)}`}</T> : undefined}
      />
    </View>
  );

  return (
    <Screen>
      <Header
        title={meta.label}
        subtitle={online ? undefined : 'Oflayn — saqlansa navbatga tushadi'}
        back
        right={
          d.lines.length || d.photos.length ? (
            <IconButton name="trash-outline" label="Tozalash" onPress={clearDraft} />
          ) : undefined
        }
      />

      {noWarehouses ? (
        <View style={{ flex: 1, padding: space.lg }}>
          <Empty
            icon="business-outline"
            title="Ombor hali yo‘q"
            text="Tovar qayerga kirim qilinishini bilish uchun avval ombor yarating (masalan, “Asosiy ombor”)."
            action={
              can('warehouses.manage') ? (
                <Button
                  title="Ombor yaratish"
                  icon="add"
                  onPress={() => router.push({ pathname: '/warehouses', params: { create: '1' } })}
                />
              ) : (
                <T muted center>
                  Ombor yaratish uchun administratorga murojaat qiling.
                </T>
              )
            }
          />
        </View>
      ) : (
        <>
          {/* --- Kontekst: ombor + yetkazib beruvchi/sabab (bosilsa — to'liq forma) ------- */}
          <Touch
            onPress={() => setFormOpen(true)}
            accessibilityLabel="Hujjat ma’lumotlari"
            style={{
              marginHorizontal: space.lg,
              flexDirection: 'row',
              alignItems: 'center',
              gap: space.md,
              backgroundColor: c.surface,
              borderRadius: radius.lg,
              borderWidth: 1.5,
              borderColor: formIssue ? c.danger : c.border,
              paddingHorizontal: space.md,
              paddingVertical: 10,
            }}
          >
            <View
              style={{
                width: 38,
                height: 38,
                borderRadius: 10,
                backgroundColor: c.primarySoft,
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <Ionicons name={meta.icon} size={20} color={c.primary} />
            </View>
            <View style={{ flex: 1 }}>
              <T v="bodyStrong" numberOfLines={1}>
                {wh?.name ?? 'Omborni tanlang'}
                {defLoc ? `  ·  ${defLoc.code}` : ''}
              </T>
              <T v="caption" muted numberOfLines={1}>
                {contextSub}
              </T>
            </View>
            {formIssue ? (
              <Badge label={formIssue} tone="danger" />
            ) : (
              <Ionicons name="create-outline" size={20} color={c.textMuted} />
            )}
          </Touch>

          {/* --- Skaner doim ko'z oldida (ro'yxat bilan birga surilmaydi) --------------- */}
          {scanOpen && (
            <View
              style={{
                marginHorizontal: space.lg,
                marginTop: space.sm,
                borderRadius: radius.lg,
                overflow: 'hidden',
              }}
            >
              <Scanner
                height={160}
                onCode={(x) => void onCode(x)}
                hint={
                  type === 'receipt'
                    ? 'Quti yoki dona kodini skanerlang'
                    : 'Skanerlang — tovar ro‘yxatga qo‘shiladi'
                }
                paused={scanBusy || !!lineEdit || searchOpen || supplierOpen || formOpen}
              />
            </View>
          )}
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            style={{ flexGrow: 0 }}
            contentContainerStyle={{
              gap: 8,
              paddingHorizontal: space.lg,
              paddingVertical: space.sm,
            }}
          >
            <Chip
              label={scanOpen ? 'Skaner yoniq' : 'Skaner'}
              icon="scan-outline"
              active={scanOpen}
              onPress={() => setScanOpen((x) => !x)}
            />
            <Chip label="Qidirish" icon="search" onPress={() => setSearchOpen(true)} />
            {type === 'receipt' && (
              <Chip
                label={
                  cap.busy
                    ? 'Tayyorlanmoqda…'
                    : d.photos.length
                      ? `Nakladnoy · ${d.photos.length}`
                      : 'Nakladnoy surati'
                }
                icon="document-attach-outline"
                onPress={() => !cap.busy && setPhotoSheet(true)}
              />
            )}
          </ScrollView>

          <KeyboardAvoidingView
            style={{ flex: 1 }}
            behavior={Platform.OS === 'ios' ? 'padding' : undefined}
          >
            <FlatList
              ref={listRef}
              data={shown}
              keyExtractor={(l) => l.key}
              ListHeaderComponent={listHeader}
              contentContainerStyle={{
                paddingHorizontal: space.lg,
                paddingBottom: 170,
                gap: space.sm,
              }}
              keyboardShouldPersistTaps="handled"
              ListEmptyComponent={
                <View style={{ alignItems: 'center', padding: space.xxl, gap: 8 }}>
                  <Ionicons name="scan-outline" size={40} color={c.textFaint} />
                  <T muted center>
                    {type === 'count' && view !== 'all'
                      ? view === 'todo'
                        ? 'Hammasi sanaldi'
                        : 'Farq yo‘q — hammasi mos'
                      : 'Tovarni skanerlang yoki qidiring. Qatorda tovar surati ko‘rinadi — qutidagi tovar bilan solishtiring.'}
                  </T>
                </View>
              }
              renderItem={({ item: l }) => (
                <LineCard
                  l={l}
                  type={type}
                  showPrice={showPrice}
                  flash={flashKey === l.key}
                  locationCode={
                    usesLocation
                      ? (locations.find((x) => x.id === (l.location_id ?? d.default_location_id))
                          ?.code ?? null)
                      : null
                  }
                  onChange={(patch) => upd(l.key, patch)}
                  onOpen={() => setLineEdit(l.key)}
                  onRemove={() => removeLine(l.key)}
                />
              )}
            />
          </KeyboardAvoidingView>

          {/* --- Pastki panel: jami + saqlash ------------------------------------------ */}
          <View
            style={{
              position: 'absolute',
              left: 0,
              right: 0,
              bottom: 0,
              backgroundColor: c.surface,
              borderTopLeftRadius: 20,
              borderTopRightRadius: 20,
              padding: space.lg,
              paddingBottom: insets.bottom + space.md,
              gap: space.md,
              ...shadow(c, 3),
            }}
          >
            <View
              style={{
                flexDirection: 'row',
                alignItems: 'flex-end',
                justifyContent: 'space-between',
              }}
            >
              <View>
                <T v="caption" muted>
                  {type === 'count'
                    ? `${totals.counted}/${d.lines.length} sanaldi · ${totals.diffs} ta farq`
                    : `${d.lines.length} qator · ${qty(totals.n)} birlik`}
                </T>
                {showPrice && <T v="title">{money(totals.sum)} so‘m</T>}
              </View>
              {!online && (
                <Badge label="Navbatga tushadi" tone="warning" icon="cloud-offline-outline" />
              )}
            </View>
            <View style={{ flexDirection: 'row', gap: space.sm }}>
              <Button
                title="Qoralama"
                variant="secondary"
                style={{ flex: 1 }}
                loading={saving === 'draft'}
                disabled={!!saving}
                onPress={() => submit(false)}
              />
              <Button
                title={type === 'count' ? 'Tasdiqlash' : 'O‘tkazish'}
                icon="checkmark-done"
                variant={type === 'receipt' ? 'success' : 'primary'}
                style={{ flex: 1.4 }}
                loading={saving === 'post'}
                disabled={!!saving}
                onPress={() => submit(true)}
              />
            </View>
          </View>
        </>
      )}

      {/* --- Hujjat ma'lumotlari ------------------------------------------------------- */}
      <Sheet open={formOpen} onClose={() => setFormOpen(false)} title="Hujjat ma’lumotlari">
        <ScrollView
          contentContainerStyle={{ padding: space.lg, gap: space.md }}
          keyboardShouldPersistTaps="handled"
        >
          <T v="caption" muted style={{ fontWeight: '600' }}>
            {type === 'transfer' ? 'Qaysi ombordan' : 'Ombor'}
          </T>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
            {allowed.map((w) => (
              <Chip
                key={w.id}
                label={w.name}
                active={d.warehouse_id === w.id}
                icon="business-outline"
                onPress={() => chooseWarehouse(w.id)}
              />
            ))}
            {can('warehouses.manage') && (
              <Chip
                label="Yangi ombor"
                icon="add"
                onPress={() => {
                  setFormOpen(false);
                  router.push({ pathname: '/warehouses', params: { create: '1' } });
                }}
              />
            )}
          </View>
          {usesLocation && d.warehouse_id && (
            <>
              <T v="caption" muted style={{ fontWeight: '600' }}>
                Polka (hamma tovar uchun, qatorda boshqasi tanlanmasa)
              </T>
              <LocationPicker
                warehouseId={d.warehouse_id}
                locations={locations}
                value={d.default_location_id}
                onChange={(id) => setD({ ...d, default_location_id: id })}
              />
            </>
          )}
          {type === 'transfer' && (
            <>
              <T v="caption" muted style={{ fontWeight: '600' }}>
                Qaysi omborga
              </T>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                {(whs.data ?? [])
                  .filter((w) => w.id !== d.warehouse_id)
                  .map((w) => (
                    <Chip
                      key={w.id}
                      label={w.name}
                      active={d.to_warehouse_id === w.id}
                      icon="arrow-forward-outline"
                      onPress={() => setD({ ...d, to_warehouse_id: w.id })}
                    />
                  ))}
              </View>
            </>
          )}
          {type === 'issue' && (
            <>
              <T v="caption" muted style={{ fontWeight: '600' }}>
                Sabab
              </T>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                {reasons.map((r) => (
                  <Chip
                    key={r}
                    label={r}
                    active={d.reason === r}
                    onPress={() => setD({ ...d, reason: r })}
                  />
                ))}
              </View>
            </>
          )}
          {type === 'receipt' && (
            <>
              <Touch
                onPress={() => {
                  supplierFromForm.current = true;
                  setFormOpen(false);
                  setTimeout(() => setSupplierOpen(true), 250);
                }}
                style={{
                  minHeight: 54,
                  borderRadius: radius.md,
                  borderWidth: 1.5,
                  borderColor: c.border,
                  paddingHorizontal: 14,
                  justifyContent: 'center',
                }}
              >
                <T v="caption" faint>
                  Yetkazib beruvchi (kimdan keldi)
                </T>
                <T v="bodyStrong" numberOfLines={1}>
                  {d.supplier?.name ?? 'Tanlash…'}
                </T>
              </Touch>
              <Field
                label="Nakladnoy (faktura) raqami"
                value={d.external_ref}
                onChangeText={(v) => setD({ ...d, external_ref: v })}
                placeholder="Masalan: NK-1042"
              />
            </>
          )}
          <Field
            label="Izoh"
            value={d.note}
            onChangeText={(v) => setD({ ...d, note: v })}
            placeholder="Ixtiyoriy"
          />
          <Button title="Tayyor" onPress={() => setFormOpen(false)} />
        </ScrollView>
      </Sheet>

      <ProductSearchSheet
        open={searchOpen}
        onClose={() => setSearchOpen(false)}
        warehouseId={d.warehouse_id}
        onPick={(p) => {
          setSearchOpen(false);
          addFound({ product: p, unit: null, scan: null, lot: null, offline: false });
        }}
      />
      <SupplierSheet
        open={supplierOpen}
        onClose={() => {
          setSupplierOpen(false);
          if (supplierFromForm.current) {
            supplierFromForm.current = false;
            setTimeout(() => setFormOpen(true), 250);
          }
        }}
        onNew={() => {
          supplierFromForm.current = false;
          setSupplierOpen(false);
        }}
        onPick={(x) => setD({ ...d, supplier: x })}
      />
      <LineSheet
        line={editing}
        type={type}
        showPrice={showPrice}
        warehouseId={d.warehouse_id}
        locations={usesLocation ? locations : null}
        defaultLocationId={d.default_location_id}
        onClose={() => setLineEdit(null)}
        onChange={(patch) => editing && upd(editing.key, patch)}
        onRemove={() => editing && (removeLine(editing.key), setLineEdit(null))}
      />
      <ActionSheet
        open={photoSheet}
        onClose={() => setPhotoSheet(false)}
        title="Nakladnoy / hujjat surati"
        actions={[
          {
            icon: 'camera',
            label: 'Kamera',
            hint: 'Faktura, dalolatnoma, shikastlangan tovar',
            onPress: () => void addInvoicePhotos('camera'),
          },
          { icon: 'images', label: 'Galereya', onPress: () => void addInvoicePhotos('gallery') },
        ]}
      />
    </Screen>
  );
}

// --- Inventarizatsiya varag'i ------------------------------------------------------------
function CountSheetCard({
  locations,
  loading,
  selected,
  total,
  counted,
  diffs,
  view,
  onView,
  onLoad,
}: {
  locations: Location[];
  loading: boolean;
  selected: string | null;
  total: number;
  counted: number;
  diffs: number;
  view: 'all' | 'todo' | 'diff';
  onView: (v: 'all' | 'todo' | 'diff') => void;
  onLoad: (locationId: string | null) => void;
}) {
  const { c } = useTheme();
  const [loc, setLoc] = useState<string | null>(selected);
  const pct = total ? Math.round((counted / total) * 100) : 0;
  return (
    <Card style={{ gap: space.md }}>
      {total === 0 ? (
        <>
          <T v="bodyStrong">Inventarizatsiya varag‘i</T>
          <T v="caption" muted>
            Ombor yoki polkadagi tovarlar ro‘yxati yuklanadi — har birini skanerlab yoki sonini
            yozib sanaysiz, farq (kam/ortiq) o‘zi chiqadi.
          </T>
          {locations.length > 0 && (
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
              <Chip label="Butun ombor" active={!loc} onPress={() => setLoc(null)} />
              {locations.map((l) => (
                <Chip
                  key={l.id}
                  label={l.code}
                  icon="grid-outline"
                  active={loc === l.id}
                  onPress={() => setLoc(l.id)}
                />
              ))}
            </View>
          )}
          <Button
            title="Ro‘yxatni yuklash"
            icon="list-outline"
            loading={loading}
            onPress={() => onLoad(loc)}
          />
        </>
      ) : (
        <>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            <T v="bodyStrong" style={{ flex: 1 }}>
              Sanaldi: {counted}/{total}
            </T>
            <Badge
              label={diffs ? `${diffs} ta farq` : 'farq yo‘q'}
              tone={diffs ? 'warning' : 'success'}
            />
          </View>
          <View style={{ height: 6, borderRadius: 3, backgroundColor: c.surfaceAlt }}>
            <View
              style={{
                width: `${pct}%`,
                height: 6,
                borderRadius: 3,
                backgroundColor: pct === 100 ? c.success : c.primary,
              }}
            />
          </View>
          <View style={{ flexDirection: 'row', gap: 8 }}>
            <Chip label="Hammasi" active={view === 'all'} onPress={() => onView('all')} />
            <Chip
              label={`Sanalmagan · ${total - counted}`}
              active={view === 'todo'}
              onPress={() => onView('todo')}
            />
            <Chip
              label={`Farq · ${diffs}`}
              active={view === 'diff'}
              onPress={() => onView('diff')}
            />
          </View>
        </>
      )}
    </Card>
  );
}

// --- Polka tanlash (+ yangi polka) ---------------------------------------------------------
function LocationPicker({
  warehouseId,
  locations,
  value,
  onChange,
}: {
  warehouseId: string;
  locations: Location[];
  value: string | null;
  onChange: (id: string | null) => void;
}) {
  const toast = useToast();
  const inv = useInvalidate();
  const { can } = useSession();
  const [adding, setAdding] = useState(false);
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const canAdd = can('warehouses.manage') || can('docs.receipt');
  const add = async () => {
    const v = code.trim().toUpperCase();
    if (!v) return;
    setBusy(true);
    try {
      const r = await http.post<{ items: Location[] }>(`/warehouses/${warehouseId}/locations`, {
        code: v,
      });
      inv.warehouses();
      const made =
        r.items[0] ?? locations.find((l) => l.code.toUpperCase() === v.toUpperCase()) ?? null;
      if (made) onChange(made.id);
      setCode('');
      setAdding(false);
    } catch (e) {
      toast.show(errorMessage(e), 'error');
    } finally {
      setBusy(false);
    }
  };
  return (
    <View style={{ gap: 8 }}>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
        <Chip label="Ko‘rsatilmagan" active={!value} onPress={() => onChange(null)} />
        {locations.map((l) => (
          <Chip
            key={l.id}
            label={l.code}
            icon="grid-outline"
            active={value === l.id}
            onPress={() => onChange(l.id)}
          />
        ))}
        {canAdd && !adding && (
          <Chip label="Yangi polka" icon="add" onPress={() => setAdding(true)} />
        )}
      </View>
      {adding && (
        <View style={{ flexDirection: 'row', gap: 8, alignItems: 'flex-end' }}>
          <Field
            style={{ flex: 1 }}
            value={code}
            onChangeText={setCode}
            placeholder="Masalan: A7"
            autoCapitalize="characters"
            autoFocus
            onSubmitEditing={() => void add()}
          />
          <Button title="Qo‘shish" loading={busy} onPress={() => void add()} />
        </View>
      )}
    </View>
  );
}

// --- Qator kartasi -----------------------------------------------------------------------
function LineCard({
  l,
  type,
  showPrice,
  flash,
  locationCode,
  onChange,
  onOpen,
  onRemove,
}: {
  l: Line;
  type: DocType;
  showPrice: boolean;
  flash: boolean;
  locationCode: string | null;
  onChange: (p: Partial<Line>) => void;
  onOpen: () => void;
  onRemove: () => void;
}) {
  const { c } = useTheme();
  const base = lineQty(l);
  const uncounted = type === 'count' && l.count === '' && !(parseNum(l.packs) > 0);
  const over = (type === 'issue' || type === 'transfer') && l.system != null && base > l.system;
  const diff = type === 'count' && l.system != null && !uncounted ? base - l.system : null;
  const u = unit(l.product.base_unit);
  const needCodes = !!l.product.marking_required && type === 'receipt';
  return (
    <View
      style={{
        backgroundColor: flash ? c.successSoft : c.surface,
        borderRadius: radius.lg,
        borderWidth: 1.5,
        borderColor: flash ? c.success : over ? c.warning : c.border,
        padding: 10,
        gap: 10,
      }}
    >
      <View style={{ flexDirection: 'row', gap: space.md }}>
        <ProductImage
          image={l.product.image}
          size={76}
          r={12}
          onPress={
            l.product.image
              ? () => openViewer([{ ref: l.product.image }], 0, l.product.name)
              : undefined
          }
        />
        <Touch onPress={onOpen} style={{ flex: 1, gap: 2 }}>
          <T v="bodyStrong" numberOfLines={2}>
            {l.product.name}
          </T>
          <T v="caption" muted numberOfLines={1}>
            {l.product.barcode ?? l.product.sku}
            {l.pack ? ` · 1 ${l.pack.name} = ${qty(l.pack.factor)} ${u}` : ''}
          </T>
          {l.system != null && (
            <T v="caption" color={over ? c.warning : c.textMuted}>
              {type === 'count' ? 'Hisobda' : 'Mavjud'}: {qty(l.system)} {u}
              {over ? ' — yetmaydi' : ''}
            </T>
          )}
          {((locationCode && type !== 'receipt') || needCodes || l.codes.length > 0) && (
            <View style={{ flexDirection: 'row', gap: 6, marginTop: 2, flexWrap: 'wrap' }}>
              {locationCode && type !== 'receipt' && (
                <Badge label={locationCode} icon="grid-outline" />
              )}
              {(needCodes || l.codes.length > 0) && (
                <Badge
                  label={`markirovka ${l.codes.length}/${qty(base)}`}
                  icon="qr-code-outline"
                  tone={l.codes.length >= base ? 'success' : 'warning'}
                />
              )}
            </View>
          )}
        </Touch>
        <IconButton
          name="close"
          label="Olib tashlash"
          size={20}
          color={c.textFaint}
          onPress={onRemove}
        />
      </View>
      <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: space.sm }}>
        {l.pack && (
          <View style={{ gap: 2 }}>
            <T v="micro" muted>
              {l.pack.name.toUpperCase()}
            </T>
            <Stepper compact value={l.packs} onChange={(v) => onChange({ packs: v })} />
          </View>
        )}
        <View style={{ gap: 2 }}>
          <T v="micro" muted>
            {(l.pack ? u : u || 'dona').toUpperCase()}
          </T>
          <Stepper
            compact={!!l.pack}
            value={l.count}
            placeholder={type === 'count' ? '—' : undefined}
            onChange={(v) => onChange({ count: v })}
          />
        </View>
        <View style={{ flex: 1, alignItems: 'flex-end', gap: 2 }}>
          {l.pack && parseNum(l.packs) > 0 ? (
            <T v="caption" muted>
              = {qty(base)} {u}
            </T>
          ) : null}
          {showPrice ? (
            <Touch onPress={onOpen} style={{ alignItems: 'flex-end' }}>
              <T v="caption" faint>
                {l.price ? `× ${money(parseNum(l.price))}` : 'narx →'}
              </T>
              <T v="num">{money(base * parseNum(l.price))}</T>
            </Touch>
          ) : uncounted ? (
            <Badge label="sanalmagan" />
          ) : diff != null ? (
            <Badge
              label={diff === 0 ? 'mos' : `${diff > 0 ? '+' : ''}${qty(diff)}`}
              tone={diff === 0 ? 'success' : diff > 0 ? 'primary' : 'danger'}
            />
          ) : null}
        </View>
      </View>
      {type === 'receipt' && (
        <Touch
          onPress={onOpen}
          accessibilityLabel="Polka, partiya va muddat"
          style={{
            flexDirection: 'row',
            alignItems: 'center',
            gap: 12,
            paddingVertical: 8,
            paddingHorizontal: 10,
            borderRadius: radius.md,
            backgroundColor: c.surfaceAlt,
          }}
        >
          <LineFact icon="grid-outline" text={locationCode ?? 'polka —'} dim={!locationCode} />
          <LineFact
            icon="pricetag-outline"
            text={l.lot_no ? l.lot_no : 'partiya —'}
            dim={!l.lot_no}
          />
          <LineFact
            icon="calendar-outline"
            text={l.expiry_date ? day(l.expiry_date) : 'muddat —'}
            dim={!l.expiry_date}
            danger={!!l.product.track_lots && !l.expiry_date}
          />
          <View style={{ flex: 1 }} />
          <Ionicons name="chevron-forward" size={16} color={c.textFaint} />
        </Touch>
      )}
    </View>
  );
}

function LineFact({
  icon,
  text,
  dim,
  danger,
}: {
  icon: IconName;
  text: string;
  dim?: boolean;
  danger?: boolean;
}) {
  const { c } = useTheme();
  const color = danger ? c.danger : dim ? c.textFaint : c.text;
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4, flexShrink: 1 }}>
      <Ionicons name={icon} size={14} color={color} />
      <T v="caption" color={color} numberOfLines={1} style={{ fontWeight: dim ? '400' : '600' }}>
        {text}
      </T>
    </View>
  );
}

// --- Qator tafsiloti: qadoq, miqdor, narx, partiya/muddat, polka, markirovka ---------------
function LineSheet({
  line,
  type,
  showPrice,
  warehouseId,
  locations,
  defaultLocationId,
  onClose,
  onChange,
  onRemove,
}: {
  line: Line | null;
  type: DocType;
  showPrice: boolean;
  warehouseId: string | null;
  locations: Location[] | null;
  defaultLocationId: string | null;
  onClose: () => void;
  onChange: (p: Partial<Line>) => void;
  onRemove: () => void;
}) {
  const { c } = useTheme();
  if (!line) return null;
  const u = unit(line.product.base_unit);
  const packs: Pack[] = (line.product.units ?? [])
    .map((x) => ({ name: x.name, factor: Number(x.factor) }))
    .filter((x) => x.factor > 1);
  const base = lineQty(line);
  const addMonths = (m: number) => {
    const t = new Date();
    t.setMonth(t.getMonth() + m);
    return localDay(t);
  };
  return (
    <Sheet open onClose={onClose} title="Qator">
      <ScrollView
        contentContainerStyle={{ padding: space.lg, gap: space.lg }}
        keyboardShouldPersistTaps="handled"
      >
        <View style={{ flexDirection: 'row', gap: space.md, alignItems: 'center' }}>
          <ProductImage
            image={line.product.image}
            size={96}
            r={14}
            onPress={
              line.product.image
                ? () => openViewer([{ ref: line.product.image }], 0, line.product.name)
                : undefined
            }
          />
          <View style={{ flex: 1 }}>
            <T v="heading">{line.product.name}</T>
            <T v="caption" muted>
              {line.product.barcode ?? line.product.sku}
            </T>
          </View>
        </View>

        {packs.length > 1 && (
          <View style={{ gap: 8 }}>
            <T v="caption" muted style={{ fontWeight: '600' }}>
              Qadoq (ena)
            </T>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
              {packs.map((p) => (
                <Chip
                  key={`${p.name}-${p.factor}`}
                  label={`${p.name} (×${qty(p.factor)})`}
                  active={line.pack?.factor === p.factor && line.pack?.name === p.name}
                  onPress={() => onChange({ pack: p })}
                />
              ))}
            </View>
          </View>
        )}

        <View style={{ gap: 8 }}>
          <T v="caption" muted style={{ fontWeight: '600' }}>
            {type === 'count' ? 'Sanaldi' : 'Keldi'}
          </T>
          <View style={{ flexDirection: 'row', gap: space.md, alignItems: 'flex-end' }}>
            {line.pack && (
              <View style={{ gap: 4 }}>
                <T v="micro" muted>
                  {line.pack.name.toUpperCase()} (×{qty(line.pack.factor)})
                </T>
                <Stepper compact value={line.packs} onChange={(v) => onChange({ packs: v })} />
              </View>
            )}
            <View style={{ gap: 4 }}>
              <T v="micro" muted>
                {u.toUpperCase()}
              </T>
              <Stepper
                compact={!!line.pack}
                value={line.count}
                onChange={(v) => onChange({ count: v })}
              />
            </View>
          </View>
          <T v="caption" color={c.textMuted}>
            Jami: {qty(base)} {u}
            {line.pack && parseNum(line.packs) > 0
              ? `  (${qty(line.packs)} ${line.pack.name} × ${qty(line.pack.factor)} + ${qty(parseNum(line.count))})`
              : ''}
          </T>
        </View>

        {showPrice && (
          <Field
            label={`Kirim narxi (1 ${u})`}
            value={line.price}
            onChangeText={(v) => onChange({ price: v.replace(/[^0-9.,]/g, '') })}
            keyboardType="decimal-pad"
            placeholder="0"
            hint={
              line.pack && parseNum(line.price) > 0
                ? `1 ${line.pack.name} = ${money(parseNum(line.price) * line.pack.factor)} so‘m`
                : line.product.last_cost
                  ? `Oxirgi tannarx: ${money(line.product.last_cost)}`
                  : undefined
            }
          />
        )}

        {type === 'receipt' && (
          <View style={{ gap: space.md }}>
            <Field
              label={`Partiya raqami${line.product.track_lots ? '' : ' (ixtiyoriy)'}`}
              value={line.lot_no}
              onChangeText={(v) => onChange({ lot_no: v })}
              placeholder="Masalan: B2311"
              autoCapitalize="characters"
            />
            <Field
              label={`Yaroqlilik muddati (YYYY-MM-DD)${line.product.track_lots ? '' : ' — ixtiyoriy'}`}
              value={line.expiry_date}
              onChangeText={(v) =>
                onChange({ expiry_date: v.replace(/[^0-9-]/g, '').slice(0, 10) })
              }
              placeholder="2027-05-31"
              keyboardType="numbers-and-punctuation"
              error={
                line.expiry_date && !/^\d{4}-\d{2}-\d{2}$/.test(line.expiry_date)
                  ? 'Format: 2027-05-31'
                  : null
              }
            />
            <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
              {[6, 12, 18, 24].map((m) => (
                <Chip
                  key={m}
                  label={`+${m} oy`}
                  onPress={() => onChange({ expiry_date: addMonths(m) })}
                />
              ))}
            </View>
          </View>
        )}

        {locations && warehouseId && (
          <View style={{ gap: 8 }}>
            <T v="caption" muted style={{ fontWeight: '600' }}>
              Polka (joy)
              {!line.location_id && defaultLocationId
                ? ` — hozir: ${locations.find((l) => l.id === defaultLocationId)?.code ?? ''} (hammasi uchun)`
                : ''}
            </T>
            <LocationPicker
              warehouseId={warehouseId}
              locations={locations}
              value={line.location_id}
              onChange={(id) => onChange({ location_id: id })}
            />
          </View>
        )}

        {(line.product.marking_required || line.codes.length > 0) && (
          <View style={{ gap: 8 }}>
            <T v="caption" muted style={{ fontWeight: '600' }}>
              Markirovka (DataMatrix) · {line.codes.length}/{qty(base)}
            </T>
            <T v="caption" faint>
              Har donaning kodini skanerlang — partiya va muddat koddan olinadi. Takror kod qabul
              qilinmaydi.
            </T>
            {line.codes.map((code) => {
              const mk = markingOf(code);
              return (
                <View
                  key={code}
                  style={{
                    flexDirection: 'row',
                    alignItems: 'center',
                    gap: 8,
                    borderWidth: 1,
                    borderColor: c.border,
                    borderRadius: radius.md,
                    paddingHorizontal: 10,
                    paddingVertical: 6,
                  }}
                >
                  <Ionicons name="qr-code-outline" size={16} color={c.textMuted} />
                  <T v="caption" style={{ flex: 1 }} numberOfLines={1}>
                    {mk ? `seriya ${mk.serial}` : code.slice(0, 32)}
                  </T>
                  <IconButton
                    name="close"
                    size={16}
                    label="Kodni olib tashlash"
                    color={c.textFaint}
                    onPress={() => onChange({ codes: line.codes.filter((x) => x !== code) })}
                  />
                </View>
              );
            })}
          </View>
        )}

        <View style={{ flexDirection: 'row', gap: space.sm }}>
          <Button
            title="O‘chirish"
            variant="danger"
            icon="trash-outline"
            style={{ flex: 1 }}
            onPress={onRemove}
          />
          <Button title="Tayyor" style={{ flex: 1.4 }} onPress={onClose} />
        </View>
      </ScrollView>
    </Sheet>
  );
}

// --- Yetkazib beruvchi tanlash -----------------------------------------------------------
function SupplierSheet({
  open,
  onClose,
  onNew,
  onPick,
}: {
  open: boolean;
  onClose: () => void;
  /** "Yangi yetkazib beruvchi" — anketaga o'tiladi (forma qayta ochilmaydi) */
  onNew: () => void;
  onPick: (s: Pick<Party, 'id' | 'name'> | null) => void;
}) {
  const { c } = useTheme();
  const { can } = useSession();
  const [q, setQ] = useState('');
  const list = useSuppliers(q.trim(), open);
  return (
    <Sheet open={open} onClose={onClose} title="Yetkazib beruvchi" full>
      <View style={{ paddingHorizontal: space.lg, gap: space.md, flex: 1 }}>
        <Field value={q} onChangeText={setQ} placeholder="Qidirish…" autoFocus />
        <FlatList
          style={{ flex: 1 }}
          data={list.data ?? []}
          keyExtractor={(s) => s.id}
          keyboardShouldPersistTaps="handled"
          ListHeaderComponent={
            <View>
              {can('parties.manage') && (
                <Touch
                  onPress={() => {
                    onNew();
                    router.push({
                      pathname: '/supplier/edit',
                      params: { name: q.trim(), from: 'receipt' },
                    });
                  }}
                  style={{
                    paddingVertical: 14,
                    flexDirection: 'row',
                    alignItems: 'center',
                    gap: 10,
                  }}
                >
                  <Ionicons name="add-circle-outline" size={20} color={c.primary} />
                  <T color={c.primary} v="bodyStrong">
                    Yangi yetkazib beruvchi{q.trim() ? `: ${q.trim()}` : ''}
                  </T>
                </Touch>
              )}
              <Touch
                onPress={() => {
                  onPick(null);
                  onClose();
                }}
                style={{ paddingVertical: 14, borderTopWidth: 1, borderTopColor: c.border }}
              >
                <T muted>— Ko‘rsatilmagan</T>
              </Touch>
            </View>
          }
          renderItem={({ item }) => (
            <Touch
              onPress={() => {
                onPick({ id: item.id, name: item.name });
                onClose();
              }}
              style={{
                paddingVertical: 14,
                borderTopWidth: 1,
                borderTopColor: c.border,
                flexDirection: 'row',
                alignItems: 'center',
                gap: 10,
              }}
            >
              <Ionicons name="storefront-outline" size={20} color={c.textMuted} />
              <View style={{ flex: 1 }}>
                <T v="bodyStrong">{item.name}</T>
                {!!item.phone && (
                  <T v="caption" muted>
                    {item.phone}
                  </T>
                )}
              </View>
            </Touch>
          )}
          ListEmptyComponent={
            <T muted style={{ paddingVertical: 20 }}>
              {list.isLoading ? 'Yuklanmoqda…' : 'Topilmadi'}
            </T>
          }
        />
      </View>
    </Sheet>
  );
}
