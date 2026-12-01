import Ionicons from '@expo/vector-icons/Ionicons';
import { useMutation, useQuery } from '@tanstack/react-query';
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, Switch, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { errorMessage, http } from '../../src/lib/api';
import { parseNum, UNIT } from '../../src/lib/format';
import { useDebounced } from '../../src/lib/hooks';
import { handoff, listenScan } from '../../src/lib/lookup';
import { enqueuePhoto } from '../../src/lib/outbox';
import { deleteFiles, type Prepared } from '../../src/lib/photos';
import { useInvalidate, useProduct } from '../../src/lib/queries';
import { useSession } from '../../src/lib/session';
import type { MediaRef, Product } from '../../src/lib/types';
import { usePhotoCapture } from '../../src/lib/use-photo-capture';
import {
  Button,
  Card,
  Chip,
  Field,
  IconButton,
  SectionTitle,
  Spinner,
  T,
  Touch,
} from '../../src/ui/kit';
import { ProductImage } from '../../src/ui/media';
import { Header, Screen } from '../../src/ui/screen';
import { ActionSheet } from '../../src/ui/sheet';
import { radius, space, useTheme } from '../../src/ui/theme';
import { useToast } from '../../src/ui/toast';

const UNITS = ['pcs', 'kg', 'l', 'm', 'box', 'pack', 'g', 'ml', 'm2', 'set'] as const;
const PACK_NAMES = ['quti', 'blok', 'pachka', 'karobka', 'upakovka'];

/** Qadoq (ena) qatori formada — matn ko'rinishida (kiritish qulay bo'lsin). */
type PackRow = { name: string; factor: string; barcode: string; sale_price: string };
const emptyPack = (): PackRow => ({ name: 'quti', factor: '', barcode: '', sale_price: '' });

export default function ProductEdit() {
  const { c } = useTheme();
  const insets = useSafeAreaInsets();
  const toast = useToast();
  const inv = useInvalidate();
  const { can } = useSession();
  const params = useLocalSearchParams<{
    id?: string;
    barcode?: string;
    name?: string;
    returnTo?: string;
    /** Skanerlangan DataMatrix'dan kelgan — markirovkali mahsulot */
    marking?: string;
  }>();
  const editing = !!params.id;
  const existing = useProduct(params.id);
  const cap = usePhotoCapture();
  const [photos, setPhotos] = useState<Prepared[]>([]);
  const [photoSheet, setPhotoSheet] = useState(false);
  const showCost = can('stock.value');
  const saved = useRef(false);
  const photosRef = useRef<Prepared[]>([]);
  photosRef.current = photos;
  // Saqlamasdan chiqilsa — tayyorlangan surat fayllari o'chiriladi (navbatga tushmagan).
  useEffect(
    () => () => {
      if (!saved.current) for (const ph of photosRef.current) void deleteFiles(ph.main, ph.thumb);
    },
    [],
  );

  const [f, setF] = useState({
    name: params.name ?? '',
    barcode: params.barcode ?? '',
    sku: '',
    base_unit: 'pcs' as string,
    sale_price: '',
    purchase_price: '',
    wholesale_price: '',
    min_qty: '',
    track_lots: params.marking === '1',
    marking_required: params.marking === '1',
    is_active: true,
  });
  const set = (k: keyof typeof f) => (v: string | boolean) => setF((s) => ({ ...s, [k]: v }));
  const [packs, setPacks] = useState<PackRow[]>([]);
  const setPack = (i: number, patch: Partial<PackRow>) =>
    setPacks((xs) => xs.map((x, j) => (j === i ? { ...x, ...patch } : x)));
  // Skaner natijasi qaysi maydonga: mahsulot (bola) yoki qadoq (ena) kodi
  const scanTarget = useRef<'product' | number>('product');

  useEffect(() => {
    const p = existing.data;
    if (!p) return;
    setF({
      name: p.name,
      barcode: p.barcode ?? '',
      sku: p.sku,
      base_unit: p.base_unit,
      sale_price: String(Number(p.sale_price)),
      purchase_price: p.purchase_price !== undefined ? String(Number(p.purchase_price)) : '',
      wholesale_price: p.wholesale_price ? String(Number(p.wholesale_price)) : '',
      min_qty: p.min_qty != null ? String(Number(p.min_qty)) : '',
      track_lots: p.track_lots,
      marking_required: !!p.marking_required,
      is_active: p.is_active,
    });
    setPacks(
      (p.units ?? []).map((u) => ({
        name: u.name,
        factor: String(Number(u.factor)),
        barcode: u.barcode ?? '',
        sale_price: u.sale_price != null ? String(Number(u.sale_price)) : '',
      })),
    );
  }, [existing.data]);

  // Modal skanerdan shtrix-kod
  useEffect(() => {
    listenScan((code) => {
      const t = scanTarget.current;
      if (t === 'product') setF((s) => ({ ...s, barcode: code }));
      else setPacks((xs) => xs.map((x, j) => (j === t ? { ...x, barcode: code } : x)));
      scanTarget.current = 'product';
    });
    return () => listenScan(null);
  }, []);

  const dn = useDebounced(f.name.trim(), 450);
  const similar = useQuery({
    queryKey: ['similar', dn],
    queryFn: () =>
      http.get<Array<{ id: string; name: string; sku: string; image: MediaRef | null }>>(
        '/products/similar',
        { name: dn },
      ),
    enabled: !editing && dn.length >= 4,
  });

  const save = useMutation({
    mutationFn: async () => {
      const body: Record<string, unknown> = {
        name: f.name.trim(),
        barcode: f.barcode.trim() || null,
        base_unit: f.base_unit,
        sale_price: parseNum(f.sale_price),
        wholesale_price: f.wholesale_price.trim() ? parseNum(f.wholesale_price) : null,
        min_qty: f.min_qty.trim() ? parseNum(f.min_qty) : null,
        track_lots: f.track_lots,
        marking_required: f.marking_required,
        is_active: f.is_active,
        // Ena (quti): ichida nechta dona, o'z kodi va narxi. Faqat to'liq to'ldirilganlari.
        units: packs
          .filter((u) => u.name.trim() && parseNum(u.factor) > 1)
          .map((u) => ({
            name: u.name.trim(),
            factor: parseNum(u.factor),
            barcode: u.barcode.trim() || null,
            sale_price: u.sale_price.trim() ? parseNum(u.sale_price) : null,
          })),
      };
      if (f.sku.trim()) body.sku = f.sku.trim();
      // Tannarxni ko'rmaydigan xodim uni (ko'rmagan holda) 0 qilib yubormasin.
      if (showCost) body.purchase_price = parseNum(f.purchase_price);
      return editing
        ? http.patch<Product>(`/products/${params.id}`, body)
        : http.post<Product>('/products', body);
    },
    onSuccess: async (p) => {
      saved.current = true;
      for (const [i, s] of photos.entries()) {
        await enqueuePhoto({
          target: { type: 'product', id: p.id, label: p.name },
          main: s.main,
          thumb: s.thumb,
          primary: i === 0,
        });
      }
      inv.product(p.id);
      toast.show(`${p.name} saqlandi`, 'success');
      if (params.returnTo === 'editor') {
        handoff({
          product: { ...p, image: null },
          unit: null,
          scan: null,
          lot: null,
          offline: false,
        });
        router.back();
      } else if (editing) router.back();
      else router.replace(`/product/${p.id}`);
    },
    onError: (e) => toast.show(errorMessage(e), 'error'),
  });

  const addPhotos = async (src: 'camera' | 'gallery') => {
    const left = Math.max(1, 6 - photos.length);
    const got =
      src === 'camera'
        ? await cap.fromCamera(left, f.name || 'Yangi mahsulot', { whiteBg: true })
        : await cap.fromGallery(left, { whiteBg: true });
    setPhotos((x) => [...x, ...got].slice(0, 6));
  };

  if (editing && existing.isLoading)
    return (
      <Screen>
        <Spinner />
      </Screen>
    );

  const valid = f.name.trim().length > 0 && parseNum(f.sale_price) >= 0;
  return (
    <Screen>
      <Header
        title={editing ? 'Tahrirlash' : 'Yangi mahsulot'}
        subtitle={editing ? existing.data?.name : 'Surat bilan — kirimda tanish oson'}
        back
      />
      <KeyboardAvoidingView
        style={{ flex: 1 }}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <ScrollView
          contentContainerStyle={{ padding: space.lg, gap: space.lg, paddingBottom: 140 }}
          keyboardShouldPersistTaps="handled"
        >
          {!editing && can('products.photo') && (
            <View>
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={{ gap: 10 }}
              >
                {photos.map((ph, i) => (
                  <View key={ph.main}>
                    <ProductImage local={ph.thumb} size={92} r={14} />
                    {i === 0 && (
                      <View
                        style={{
                          position: 'absolute',
                          left: 6,
                          top: 6,
                          backgroundColor: c.success,
                          borderRadius: 6,
                          paddingHorizontal: 6,
                          paddingVertical: 1,
                        }}
                      >
                        <T v="micro" color="#fff" style={{ letterSpacing: 0 }}>
                          ASOSIY
                        </T>
                      </View>
                    )}
                    <Touch
                      onPress={() => {
                        void deleteFiles(ph.main, ph.thumb);
                        setPhotos((x) => x.filter((y) => y !== ph));
                      }}
                      style={{
                        position: 'absolute',
                        right: -6,
                        top: -6,
                        backgroundColor: c.danger,
                        width: 26,
                        height: 26,
                        borderRadius: 13,
                        alignItems: 'center',
                        justifyContent: 'center',
                      }}
                      accessibilityLabel="Suratni olib tashlash"
                    >
                      <Ionicons name="close" size={16} color="#fff" />
                    </Touch>
                  </View>
                ))}
                {photos.length < 6 && (
                  <Touch
                    haptic
                    onPress={() => setPhotoSheet(true)}
                    disabled={cap.busy}
                    style={{
                      width: 92,
                      height: 92,
                      borderRadius: 14,
                      borderWidth: 2,
                      borderStyle: 'dashed',
                      borderColor: c.borderStrong,
                      alignItems: 'center',
                      justifyContent: 'center',
                      gap: 4,
                    }}
                  >
                    <Ionicons
                      name={cap.busy ? 'hourglass-outline' : 'camera-outline'}
                      size={26}
                      color={c.primary}
                    />
                    <T v="caption" color={c.primary}>
                      {cap.busy ? 'Tayyorlanmoqda' : 'Surat'}
                    </T>
                  </Touch>
                )}
              </ScrollView>
            </View>
          )}

          <Card style={{ gap: space.lg }}>
            <Field
              label="Nomi *"
              value={f.name}
              onChangeText={set('name')}
              placeholder="Masalan: Choy Ahmad 100 g"
              autoFocus={!editing && !params.barcode}
            />
            {(similar.data ?? []).length > 0 && (
              <View
                style={{
                  backgroundColor: c.warningSoft,
                  borderRadius: radius.md,
                  padding: space.md,
                  gap: 8,
                }}
              >
                <T v="caption" color={c.warning} style={{ fontWeight: '600' }}>
                  O‘xshash mahsulot bor — takror yaratmang:
                </T>
                {(similar.data ?? []).map((s) => (
                  <Touch
                    key={s.id}
                    onPress={() => router.replace(`/product/${s.id}`)}
                    style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}
                  >
                    <ProductImage image={s.image} size={36} r={8} />
                    <T v="caption" style={{ flex: 1 }} numberOfLines={1}>
                      {s.name} ({s.sku})
                    </T>
                    <Ionicons name="open-outline" size={16} color={c.textMuted} />
                  </Touch>
                ))}
              </View>
            )}
            <Field
              label="Shtrix-kod"
              value={f.barcode}
              onChangeText={set('barcode')}
              placeholder="Skanerlang yoki yozing"
              keyboardType="number-pad"
              right={
                <IconButton
                  name="barcode-outline"
                  label="Skanerlash"
                  color={c.primary}
                  onPress={() => {
                    scanTarget.current = 'product';
                    router.push({ pathname: '/scanner', params: { mode: 'return' } });
                  }}
                />
              }
            />
            <Field
              label="SKU (ichki kod)"
              value={f.sku}
              onChangeText={set('sku')}
              placeholder={editing ? '' : 'Bo‘sh qoldirsangiz — avtomatik'}
              autoCapitalize="characters"
            />
          </Card>

          <View>
            <SectionTitle title="O‘lchov birligi" />
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={{ gap: 8 }}
            >
              {UNITS.map((u) => (
                <Chip
                  key={u}
                  label={UNIT[u] ?? u}
                  active={f.base_unit === u}
                  onPress={() => set('base_unit')(u)}
                />
              ))}
            </ScrollView>
          </View>

          <Card style={{ gap: space.lg }}>
            <View style={{ flexDirection: 'row', gap: space.md }}>
              <Field
                style={{ flex: 1 }}
                label="Sotuv narxi *"
                value={f.sale_price}
                onChangeText={set('sale_price')}
                keyboardType="decimal-pad"
                placeholder="0"
              />
              <Field
                style={{ flex: 1 }}
                label="Ulgurji narx"
                value={f.wholesale_price}
                onChangeText={set('wholesale_price')}
                keyboardType="decimal-pad"
                placeholder="—"
              />
            </View>
            {showCost && (
              <Field
                label="Kirim narxi (tannarx)"
                value={f.purchase_price}
                onChangeText={set('purchase_price')}
                keyboardType="decimal-pad"
                placeholder="0"
                hint="Kirimda avtomatik yangilanadi (o‘rtacha tannarx)"
              />
            )}
            <Field
              label="Minimal qoldiq"
              value={f.min_qty}
              onChangeText={set('min_qty')}
              keyboardType="decimal-pad"
              placeholder="Masalan: 10"
              hint="Shundan kam qolsa — “Kam qolgan” ro‘yxatiga tushadi"
            />
          </Card>

          <View>
            <SectionTitle
              title="Qadoq (ena-bola)"
              right={
                packs.length < 3 ? (
                  <Touch onPress={() => setPacks((x) => [...x, emptyPack()])}>
                    <T v="caption" color={c.primary} style={{ fontWeight: '700' }}>
                      + Qadoq qo‘shish
                    </T>
                  </Touch>
                ) : undefined
              }
            />
            <Card style={{ gap: space.md }}>
              <T v="caption" muted>
                Bola — dona (yuqoridagi shtrix-kod, donalab sotiladi). Ena — original quti: ichida
                nechta dona va qutining o‘z kodi. Kirim va sotuvda quti kodi skanerlansa — butun
                quti qo‘shiladi.
              </T>
              {packs.length === 0 && (
                <Button
                  title="Quti qo‘shish (masalan, 1 quti = 15 dona)"
                  variant="secondary"
                  icon="cube-outline"
                  onPress={() => setPacks([emptyPack()])}
                />
              )}
              {packs.map((u, i) => (
                <View
                  key={i}
                  style={{
                    gap: space.sm,
                    paddingTop: i ? space.md : 0,
                    borderTopWidth: i ? 1 : 0,
                    borderTopColor: c.border,
                  }}
                >
                  <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
                    {PACK_NAMES.map((n) => (
                      <Chip
                        key={n}
                        label={n}
                        active={u.name === n}
                        onPress={() => setPack(i, { name: n })}
                      />
                    ))}
                  </View>
                  <View style={{ flexDirection: 'row', gap: space.md }}>
                    <Field
                      style={{ flex: 1 }}
                      label={`1 ${u.name || 'qadoq'} ichida (${UNIT[f.base_unit] ?? f.base_unit})`}
                      value={u.factor}
                      onChangeText={(v) => setPack(i, { factor: v.replace(/[^0-9.,]/g, '') })}
                      keyboardType="decimal-pad"
                      placeholder="15"
                      error={u.factor && !(parseNum(u.factor) > 1) ? '1 dan katta bo‘lsin' : null}
                    />
                    <Field
                      style={{ flex: 1 }}
                      label={`${u.name || 'Qadoq'} narxi`}
                      value={u.sale_price}
                      onChangeText={(v) => setPack(i, { sale_price: v.replace(/[^0-9.,]/g, '') })}
                      keyboardType="decimal-pad"
                      placeholder={
                        parseNum(f.sale_price) > 0 && parseNum(u.factor) > 1
                          ? String(parseNum(f.sale_price) * parseNum(u.factor))
                          : 'avtomatik'
                      }
                    />
                  </View>
                  <Field
                    label={`${u.name || 'Qadoq'} kodi (shtrix-kod / QR)`}
                    value={u.barcode}
                    onChangeText={(v) => setPack(i, { barcode: v })}
                    placeholder="Quti ustidagi katta kodni skanerlang"
                    right={
                      <View style={{ flexDirection: 'row' }}>
                        <IconButton
                          name="barcode-outline"
                          label="Qadoq kodini skanerlash"
                          color={c.primary}
                          onPress={() => {
                            scanTarget.current = i;
                            router.push({ pathname: '/scanner', params: { mode: 'return' } });
                          }}
                        />
                        <IconButton
                          name="trash-outline"
                          label="Qadoqni olib tashlash"
                          color={c.danger}
                          onPress={() => setPacks((x) => x.filter((_, j) => j !== i))}
                        />
                      </View>
                    }
                  />
                </View>
              ))}
            </Card>
          </View>

          <Card padded={false}>
            <View
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                padding: space.lg,
                gap: space.md,
              }}
            >
              <View style={{ flex: 1 }}>
                <T v="bodyStrong">Markirovka (DataMatrix)</T>
                <T v="caption" muted>
                  Dori, tamaki, ichimlik — har dona kodi kirimda va sotuvda skanerlanadi
                </T>
              </View>
              <Switch
                value={f.marking_required}
                onValueChange={(v) => {
                  set('marking_required')(v);
                  // Markirovkali dorida partiya/muddat ham kerak
                  if (v) set('track_lots')(true);
                }}
                trackColor={{ true: c.primary, false: c.borderStrong }}
              />
            </View>
          </Card>

          <Card padded={false}>
            <View
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                padding: space.lg,
                gap: space.md,
              }}
            >
              <View style={{ flex: 1 }}>
                <T v="bodyStrong">Partiya va yaroqlilik muddati</T>
                <T v="caption" muted>
                  Dori, oziq-ovqat — kirimda partiya/muddat so‘raladi
                </T>
              </View>
              <Switch
                value={f.track_lots}
                onValueChange={set('track_lots')}
                trackColor={{ true: c.primary, false: c.borderStrong }}
              />
            </View>
            {editing && (
              <View
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  padding: space.lg,
                  gap: space.md,
                  borderTopWidth: 1,
                  borderTopColor: c.border,
                }}
              >
                <View style={{ flex: 1 }}>
                  <T v="bodyStrong">Faol</T>
                  <T v="caption" muted>
                    O‘chirilsa — arxivga o‘tadi (tarix saqlanadi)
                  </T>
                </View>
                <Switch
                  value={f.is_active}
                  onValueChange={set('is_active')}
                  trackColor={{ true: c.success, false: c.borderStrong }}
                />
              </View>
            )}
          </Card>
        </ScrollView>
        <View
          style={{
            position: 'absolute',
            left: 0,
            right: 0,
            bottom: 0,
            padding: space.lg,
            paddingBottom: insets.bottom + space.md,
            backgroundColor: c.bg,
            borderTopWidth: 1,
            borderTopColor: c.border,
          }}
        >
          <Button
            title={
              editing ? 'Saqlash' : photos.length ? `Saqlash (${photos.length} surat)` : 'Saqlash'
            }
            icon="checkmark"
            onPress={() => save.mutate()}
            loading={save.isPending}
            disabled={!valid || cap.busy}
          />
        </View>
      </KeyboardAvoidingView>
      <ActionSheet
        open={photoSheet}
        onClose={() => setPhotoSheet(false)}
        title="Surat qo‘shish"
        actions={[
          {
            icon: 'camera',
            label: 'Kamera',
            hint: 'Old tomoni, qadoq, yorliq',
            onPress: () => void addPhotos('camera'),
          },
          { icon: 'images', label: 'Galereya', onPress: () => void addPhotos('gallery') },
        ]}
      />
    </Screen>
  );
}
