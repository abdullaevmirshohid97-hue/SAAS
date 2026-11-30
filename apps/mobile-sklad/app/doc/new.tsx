import Ionicons from '@expo/vector-icons/Ionicons';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Crypto from 'expo-crypto';
import * as Haptics from 'expo-haptics';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Alert, FlatList, KeyboardAvoidingView, Platform, ScrollView, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { ApiError, errorMessage, http, isNetworkError } from '../../src/lib/api';
import { DOC, money, parseNum, qty, unit } from '../../src/lib/format';
import { lookupCode, takeHandoff, type Found } from '../../src/lib/lookup';
import { isOnline, useOnline } from '../../src/lib/net';
import { enqueueDocument, enqueuePhoto } from '../../src/lib/outbox';
import { deleteFiles, type Prepared } from '../../src/lib/photos';
import { useInvalidate, useSuppliers, useWarehouses } from '../../src/lib/queries';
import { useSession } from '../../src/lib/session';
import type { DocType, Party, Product } from '../../src/lib/types';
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
//   • Skaner doim qo'l ostida: har o'qishda qator qo'shiladi (+1), tovar SURATI
//     bilan — omborchi qutidagi tovarni ko'z bilan solishtiradi.
//   • Qoralama telefonda avtomatik saqlanadi (ilova yopilsa ham yo'qolmaydi).
//   • Internet yo'q — hujjat navbatga tushadi va keyin o'zi yuboriladi; kalit
//     (idempotency_key) qoralama bilan birga yaratiladi → takror hujjat bo'lmaydi.
// =============================================================================

type Line = {
  key: string;
  product: Product;
  factor: number;
  unitLabel: string | null;
  count: string;
  price: string;
  lot_no: string;
  expiry_date: string;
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
  lines: Line[];
  photos: Prepared[];
};

const TYPES: DocType[] = ['receipt', 'count', 'transfer', 'issue'];
const draftKey = (tenant: string, type: string) => `clary.sklad.draft.${tenant}.${type}`;
const emptyDraft = (): Draft => ({
  key: `mob-${Crypto.randomUUID()}`,
  warehouse_id: null,
  to_warehouse_id: null,
  supplier: null,
  external_ref: '',
  reason: '',
  note: '',
  lines: [],
  photos: [],
});

export default function DocEditor() {
  const { c } = useTheme();
  const insets = useSafeAreaInsets();
  const toast = useToast();
  const online = useOnline();
  const inv = useInvalidate();
  const params = useLocalSearchParams<{ type?: string }>();
  const type = (TYPES.includes(params.type as DocType) ? params.type : 'receipt') as DocType;
  const meta = DOC[type];
  const { tenant, ctx, can } = useSession();
  const whs = useWarehouses();
  const cap = usePhotoCapture();
  const showPrice = type === 'receipt' && can('stock.value');

  const [d, setD] = useState<Draft | null>(null);
  const [scanOpen, setScanOpen] = useState(true);
  const [searchOpen, setSearchOpen] = useState(false);
  const [supplierOpen, setSupplierOpen] = useState(false);
  const [lineEdit, setLineEdit] = useState<string | null>(null);
  const [photoSheet, setPhotoSheet] = useState(false);
  const [saving, setSaving] = useState<'draft' | 'post' | null>(null);
  const [flashKey, setFlashKey] = useState<string | null>(null);
  const [scanBusy, setScanBusy] = useState(false);
  const [formOpen, setFormOpen] = useState(false);
  const listRef = useRef<FlatList<Line>>(null);
  const loaded = useRef(false);

  const allowed = useMemo(() => {
    const list = whs.data ?? [];
    return ctx?.warehouse_ids ? list.filter((w) => ctx.warehouse_ids!.includes(w.id)) : list;
  }, [whs.data, ctx?.warehouse_ids]);

  // --- Qoralamani tiklash + boshqa ekrandan uzatilgan tovarlar -------------------------
  useEffect(() => {
    if (!tenant || loaded.current) return;
    loaded.current = true;
    void (async () => {
      const raw = await AsyncStorage.getItem(draftKey(tenant.slug, type));
      const restored = raw ? (JSON.parse(raw) as Draft) : null;
      const base = restored ?? emptyDraft();
      if (restored?.lines.length)
        toast.show(`Qoralama tiklandi: ${restored.lines.length} qator`, 'info');
      setD(base);
    })();
  }, [tenant, type, toast]);

  useEffect(() => {
    if (!d || d.warehouse_id || !allowed.length) return;
    const def = ctx?.settings.default_warehouse_id;
    const pick = allowed.find((w) => w.id === def) ?? allowed[0]!;
    setD((x) => (x ? { ...x, warehouse_id: pick.id } : x));
  }, [d, allowed, ctx?.settings.default_warehouse_id]);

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

  const addFound = useCallback(
    (f: Found) => {
      const p = f.product;
      const factor = f.unit?.factor ?? 1;
      let added = '';
      setD((x) => {
        if (!x) return x;
        const i = x.lines.findIndex(
          (l) => l.product.id === p.id && l.factor === factor && !f.scan?.batch,
        );
        if (i >= 0) {
          const lines = [...x.lines];
          const l = lines[i]!;
          lines[i] = {
            ...l,
            count: type === 'count' && !l.count ? '1' : String(parseNum(l.count) + 1),
          };
          // Oxirgi skanerlangan — tepada (ko'z oldida).
          lines.unshift(lines.splice(i, 1)[0]!);
          added = l.key;
          return { ...x, lines };
        }
        const cost = Number(p.last_cost ?? p.purchase_price ?? 0);
        const line: Line = {
          key: Crypto.randomUUID(),
          product: p,
          factor,
          unitLabel: f.unit?.name ?? null,
          count: '1',
          price: cost ? String(Math.round(cost * factor * 100) / 100) : '',
          lot_no: f.scan?.batch ?? f.lot?.lot_no ?? '',
          expiry_date: f.scan?.expiry ?? f.lot?.expiry_date ?? '',
          system:
            type === 'count' || type === 'transfer' || type === 'issue'
              ? Number(p.available ?? p.stock ?? 0)
              : null,
        };
        added = line.key;
        return { ...x, lines: [line, ...x.lines] };
      });
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      setTimeout(() => {
        listRef.current?.scrollToOffset({ offset: 0, animated: true });
        setFlashKey(added);
        setTimeout(() => setFlashKey(null), 700);
      }, 0);
    },
    [type],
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
        Alert.alert(
          'Topilmadi',
          `Kod: ${code}`,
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
                        params: { barcode: code, returnTo: 'editor' },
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
    for (const l of d?.lines ?? []) {
      sum += parseNum(l.count) * parseNum(l.price);
      n += parseNum(l.count) * l.factor;
    }
    return { sum, n };
  }, [d?.lines]);

  if (!d)
    return (
      <Screen>
        <Empty icon="hourglass-outline" title="Ochilmoqda…" />
      </Screen>
    );

  const wh = allowed.find((w) => w.id === d.warehouse_id);
  const toWh =
    allowed.find((w) => w.id === d.to_warehouse_id) ??
    (whs.data ?? []).find((w) => w.id === d.to_warehouse_id);
  const reasons = (ctx?.settings.issue_reasons as string[] | undefined) ?? [
    'Yaroqsiz',
    'Ichki ehtiyoj',
    'Yo‘qotish',
  ];
  const problems: string[] = [];
  if (!d.warehouse_id) problems.push('Omborni tanlang');
  if (!d.lines.length) problems.push('Kamida bitta tovar qo‘shing');
  if (type === 'transfer' && (!d.to_warehouse_id || d.to_warehouse_id === d.warehouse_id))
    problems.push('Qabul qiluvchi omborni tanlang');
  if (type === 'issue' && !d.reason) problems.push('Sababni tanlang');
  if (type !== 'count' && d.lines.some((l) => !(parseNum(l.count) > 0)))
    problems.push('Miqdor 0 dan katta bo‘lsin');
  if (type === 'receipt' && d.lines.some((l) => l.product.track_lots && !l.expiry_date))
    problems.push('Partiyali tovarga yaroqlilik muddati kerak');

  const payload = (post: boolean, confirmDup?: boolean) => ({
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
    lines: d.lines.map((l) => ({
      product_id: l.product.id,
      quantity: Math.round(parseNum(l.count) * l.factor * 1000) / 1000,
      price:
        showPrice && l.price.trim() !== ''
          ? Math.round((parseNum(l.price) / l.factor) * 10000) / 10000
          : undefined,
      unit_label: l.factor !== 1 ? l.unitLabel : null,
      unit_factor: l.factor,
      lot_no: type === 'receipt' ? l.lot_no.trim() || null : null,
      expiry_date:
        type === 'receipt' && /^\d{4}-\d{2}-\d{2}$/.test(l.expiry_date) ? l.expiry_date : null,
    })),
  });

  const finish = async () => {
    await AsyncStorage.removeItem(draftKey(tenant!.slug, type));
  };

  const queue = async (post: boolean) => {
    await enqueueDocument({
      payload: payload(post),
      summary: {
        doc_type: type,
        title: `${meta.label}${d.supplier ? ` · ${d.supplier.name}` : ''}`,
        lines: d.lines.length,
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

  const submit = async (post: boolean, confirmDup = false) => {
    if (problems.length) return toast.show(problems[0]!, 'error');
    setSaving(post ? 'post' : 'draft');
    try {
      if (!isOnline()) return await queue(post);
      const r = await http.post<{
        id: string;
        number: string;
        status: string;
        warnings?: string[];
        replay?: boolean;
      }>('/documents', payload(post, confirmDup), 45_000);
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
      if (isNetworkError(e)) return await queue(post);
      if (e instanceof ApiError && e.code === 'DUPLICATE_INVOICE') {
        Alert.alert('Faktura takrorlanmoqda', e.message, [
          { text: 'Bekor', style: 'cancel' },
          { text: 'Baribir saqlash', onPress: () => void submit(post, true) },
        ]);
        return;
      }
      toast.show(errorMessage(e), 'error');
    } finally {
      setSaving(null);
    }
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

  // Hujjat "konteksti" bir qatorda: ombor, yetkazib beruvchi/faktura yoki sabab.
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
          d.external_ref && `№ ${d.external_ref}`,
        ]
          .filter(Boolean)
          .join(' · ')
      : type === 'issue'
        ? d.reason || 'Sabab tanlanmagan'
        : type === 'transfer'
          ? `→ ${toWh?.name ?? 'qabul qiluvchi ombor tanlanmagan'}`
          : 'Sanalgan miqdorni kiriting — farq avtomatik hisoblanadi';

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

      {/* --- Kontekst: ombor + yetkazib beruvchi/sabab (bosilsa — to'liq forma) --------- */}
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

      {/* --- Skaner doim ko'z oldida (ro'yxat bilan birga surilmaydi) ------------------- */}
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
            hint="Skanerlang — tovar ro‘yxatga qo‘shiladi"
            paused={scanBusy || !!lineEdit || searchOpen || supplierOpen || formOpen}
          />
        </View>
      )}
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        style={{ flexGrow: 0 }}
        contentContainerStyle={{ gap: 8, paddingHorizontal: space.lg, paddingVertical: space.sm }}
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
          data={d.lines}
          keyExtractor={(l) => l.key}
          ListHeaderComponent={listHeader}
          contentContainerStyle={{ paddingHorizontal: space.lg, paddingBottom: 170, gap: space.sm }}
          keyboardShouldPersistTaps="handled"
          ListEmptyComponent={
            <View style={{ alignItems: 'center', padding: space.xxl, gap: 8 }}>
              <Ionicons name="scan-outline" size={40} color={c.textFaint} />
              <T muted center>
                Tovarni skanerlang yoki qidiring. Har bir qatorda tovar surati ko‘rinadi — qutidagi
                tovar bilan solishtiring.
              </T>
            </View>
          }
          renderItem={({ item: l }) => (
            <LineCard
              l={l}
              type={type}
              showPrice={showPrice}
              flash={flashKey === l.key}
              onChange={(patch) => upd(l.key, patch)}
              onOpen={() => setLineEdit(l.key)}
              onRemove={() => removeLine(l.key)}
            />
          )}
        />
      </KeyboardAvoidingView>

      {/* --- Pastki panel: jami + saqlash -------------------------------------------- */}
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
          style={{ flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-between' }}
        >
          <View>
            <T v="caption" muted>
              {d.lines.length} qator · {qty(totals.n)} birlik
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
            onPress={() => void submit(false)}
          />
          <Button
            title={type === 'count' ? 'Tasdiqlash' : 'O‘tkazish'}
            icon="checkmark-done"
            variant={type === 'receipt' ? 'success' : 'primary'}
            style={{ flex: 1.4 }}
            loading={saving === 'post'}
            disabled={!!saving}
            onPress={() => void submit(true)}
          />
        </View>
      </View>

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
                onPress={() => setD({ ...d, warehouse_id: w.id })}
              />
            ))}
          </View>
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
                  Yetkazib beruvchi
                </T>
                <T v="bodyStrong" numberOfLines={1}>
                  {d.supplier?.name ?? 'Tanlash…'}
                </T>
              </Touch>
              <Field
                label="Faktura (nakladnoy) raqami"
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
        onClose={() => setSupplierOpen(false)}
        onPick={(x) => setD({ ...d, supplier: x })}
      />
      <LineSheet
        line={editing}
        type={type}
        showPrice={showPrice}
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

// --- Qator kartasi -----------------------------------------------------------------------
function LineCard({
  l,
  type,
  showPrice,
  flash,
  onChange,
  onOpen,
  onRemove,
}: {
  l: Line;
  type: DocType;
  showPrice: boolean;
  flash: boolean;
  onChange: (p: Partial<Line>) => void;
  onOpen: () => void;
  onRemove: () => void;
}) {
  const { c } = useTheme();
  const base = parseNum(l.count) * l.factor;
  const over = (type === 'issue' || type === 'transfer') && l.system != null && base > l.system;
  const diff = type === 'count' && l.system != null && l.count !== '' ? base - l.system : null;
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
            {l.factor !== 1 ? ` · ${l.unitLabel ?? 'qadoq'} ×${qty(l.factor)}` : ''}
          </T>
          {l.system != null && (
            <T v="caption" color={over ? c.warning : c.textMuted}>
              {type === 'count' ? 'Hisobda' : 'Mavjud'}: {qty(l.system)} {unit(l.product.base_unit)}
              {over ? ' — yetmaydi' : ''}
            </T>
          )}
          {type === 'receipt' && l.product.track_lots && (
            <T v="caption" color={l.expiry_date ? c.textMuted : c.danger}>
              {l.lot_no ? `Partiya ${l.lot_no} · ` : ''}
              {l.expiry_date ? `muddat ${l.expiry_date}` : 'Muddatni kiriting →'}
            </T>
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
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }}>
        <Stepper value={l.count} onChange={(v) => onChange({ count: v })} />
        <T v="caption" muted>
          {l.factor !== 1 ? (l.unitLabel ?? 'qadoq') : unit(l.product.base_unit)}
        </T>
        <View style={{ flex: 1 }} />
        {showPrice ? (
          <Touch onPress={onOpen} style={{ alignItems: 'flex-end' }}>
            <T v="caption" faint>
              {l.price ? `× ${money(parseNum(l.price))}` : 'narx →'}
            </T>
            <T v="num">{money(parseNum(l.count) * parseNum(l.price))}</T>
          </Touch>
        ) : diff != null ? (
          <Badge
            label={diff === 0 ? 'mos' : `${diff > 0 ? '+' : ''}${qty(diff)}`}
            tone={diff === 0 ? 'success' : diff > 0 ? 'primary' : 'danger'}
          />
        ) : null}
      </View>
    </View>
  );
}

// --- Qator tafsiloti: narx, qadoq, partiya/muddat ---------------------------------------
function LineSheet({
  line,
  type,
  showPrice,
  onClose,
  onChange,
  onRemove,
}: {
  line: Line | null;
  type: DocType;
  showPrice: boolean;
  onClose: () => void;
  onChange: (p: Partial<Line>) => void;
  onRemove: () => void;
}) {
  const { c } = useTheme();
  if (!line) return null;
  const units = [
    { name: unit(line.product.base_unit), factor: 1 },
    ...(line.product.units ?? []).map((u) => ({ name: u.name, factor: Number(u.factor) })),
  ];
  const addMonths = (m: number) => {
    const t = new Date();
    t.setMonth(t.getMonth() + m);
    return t.toISOString().slice(0, 10);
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
        {units.length > 1 && (
          <View style={{ gap: 8 }}>
            <T v="caption" muted style={{ fontWeight: '600' }}>
              Birlik
            </T>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
              {units.map((u) => (
                <Chip
                  key={`${u.name}-${u.factor}`}
                  label={u.factor === 1 ? u.name : `${u.name} (×${qty(u.factor)})`}
                  active={line.factor === u.factor}
                  onPress={() => {
                    const perBase = line.factor ? parseNum(line.price) / line.factor : 0;
                    onChange({
                      factor: u.factor,
                      unitLabel: u.factor === 1 ? null : u.name,
                      price: perBase
                        ? String(Math.round(perBase * u.factor * 100) / 100)
                        : line.price,
                    });
                  }}
                />
              ))}
            </View>
          </View>
        )}
        <View style={{ gap: 8 }}>
          <T v="caption" muted style={{ fontWeight: '600' }}>
            Miqdor
          </T>
          <Stepper value={line.count} onChange={(v) => onChange({ count: v })} />
        </View>
        {showPrice && (
          <Field
            label="Kirim narxi (1 birlik uchun)"
            value={line.price}
            onChangeText={(v) => onChange({ price: v.replace(/[^0-9.,]/g, '') })}
            keyboardType="decimal-pad"
            placeholder="0"
            hint={
              line.product.last_cost
                ? `Oxirgi tannarx: ${money(line.product.last_cost)}`
                : undefined
            }
          />
        )}
        {type === 'receipt' && line.product.track_lots && (
          <View style={{ gap: space.md }}>
            <Field
              label="Partiya raqami"
              value={line.lot_no}
              onChangeText={(v) => onChange({ lot_no: v })}
              placeholder="Masalan: B2311"
              autoCapitalize="characters"
            />
            <Field
              label="Yaroqlilik muddati (YYYY-MM-DD)"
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
  onPick,
}: {
  open: boolean;
  onClose: () => void;
  onPick: (s: Pick<Party, 'id' | 'name'> | null) => void;
}) {
  const { c } = useTheme();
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
            <Touch
              onPress={() => {
                onPick(null);
                onClose();
              }}
              style={{ paddingVertical: 14 }}
            >
              <T muted>— Ko‘rsatilmagan</T>
            </Touch>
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
