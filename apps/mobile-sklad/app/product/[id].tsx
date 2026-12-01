import Ionicons from '@expo/vector-icons/Ionicons';
import { useMutation } from '@tanstack/react-query';
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Dimensions, FlatList, RefreshControl, ScrollView, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { errorMessage, http } from '../../src/lib/api';
import { day, money, qty, unit } from '../../src/lib/format';
import { handoff } from '../../src/lib/lookup';
import { enqueuePhoto, useOutbox, type PhotoJob } from '../../src/lib/outbox';
import { useInvalidate, useProduct } from '../../src/lib/queries';
import { useSession } from '../../src/lib/session';
import type { MediaView } from '../../src/lib/types';
import { usePhotoCapture } from '../../src/lib/use-photo-capture';
import {
  Badge,
  Button,
  Card,
  Divider,
  Empty,
  IconButton,
  SectionTitle,
  Skeleton,
  Spinner,
  T,
  Touch,
} from '../../src/ui/kit';
import { openViewer, ProductImage, type ViewerItem } from '../../src/ui/media';
import { Screen } from '../../src/ui/screen';
import { ActionSheet } from '../../src/ui/sheet';
import { radius, space, useTheme } from '../../src/ui/theme';
import { useToast } from '../../src/ui/toast';

const W = Dimensions.get('window').width;

type Slide = { key: string; media?: MediaView; job?: PhotoJob };

export default function ProductDetail() {
  const { c } = useTheme();
  const insets = useSafeAreaInsets();
  const toast = useToast();
  const { id, photo } = useLocalSearchParams<{ id: string; photo?: string }>();
  const { can, userId } = useSession();
  const q = useProduct(id);
  const inv = useInvalidate();
  const jobs = useOutbox();
  const cap = usePhotoCapture();
  const [addOpen, setAddOpen] = useState(false);
  const [menu, setMenu] = useState<MediaView | null>(null);
  const [page, setPage] = useState(0);
  const askedPhoto = useRef(false);
  const p = q.data;

  useEffect(() => {
    if (photo === '1' && p && !askedPhoto.current) {
      askedPhoto.current = true;
      setAddOpen(true);
    }
  }, [photo, p]);

  const pending = jobs.filter(
    (j): j is PhotoJob => j.kind === 'photo' && j.target.type === 'product' && j.target.id === id,
  );
  const slides: Slide[] = useMemo(
    () => [
      ...(p?.images ?? []).map((m) => ({ key: m.id, media: m })),
      ...pending.map((j) => ({ key: j.id, job: j })),
    ],
    [p?.images, pending],
  );
  const viewerItems: ViewerItem[] = slides.map((s) =>
    s.media ? { ref: s.media, note: s.media.note } : { local: s.job!.main },
  );

  const add = async (src: 'camera' | 'gallery') => {
    if (!p) return;
    const left = Math.max(1, 8 - slides.length);
    const shots =
      src === 'camera'
        ? await cap.fromCamera(left, p.name, { whiteBg: true })
        : await cap.fromGallery(left, { whiteBg: true });
    for (const [i, s] of shots.entries()) {
      await enqueuePhoto({
        target: { type: 'product', id: p.id, label: p.name },
        main: s.main,
        thumb: s.thumb,
        primary: !p.image && i === 0,
      });
    }
    if (shots.length)
      toast.show(
        shots.length > 1 ? `${shots.length} ta surat yuborilmoqda` : 'Surat yuborilmoqda',
        'success',
      );
  };

  const primary = useMutation({
    mutationFn: (m: MediaView) => http.post(`/products/${id}/images/${m.id}/primary`),
    onSuccess: () => {
      inv.product(id);
      toast.show('Asosiy surat o‘zgardi', 'success');
    },
    onError: (e) => toast.show(errorMessage(e), 'error'),
  });
  const remove = useMutation({
    mutationFn: (m: MediaView) => http.del(`/products/${id}/images/${m.id}`),
    onSuccess: () => {
      inv.product(id);
      toast.show('Surat o‘chirildi', 'success');
    },
    onError: (e) => toast.show(errorMessage(e), 'error'),
  });

  if (q.isLoading)
    return (
      <Screen>
        <Spinner label="Yuklanmoqda…" />
      </Screen>
    );
  if (q.isError || !p)
    return (
      <Screen>
        <Empty
          icon="alert-circle-outline"
          title="Ochilmadi"
          text={errorMessage(q.error)}
          action={
            <Button title="Orqaga" size="md" variant="secondary" onPress={() => router.back()} />
          }
        />
      </Screen>
    );

  const totalAvail = p.stock.reduce((s, w) => s + Number(w.available), 0);
  const showCost = p.purchase_price !== undefined;

  return (
    <View style={{ flex: 1, backgroundColor: c.bg }}>
      <ScrollView
        contentContainerStyle={{ paddingBottom: 120 }}
        refreshControl={
          <RefreshControl refreshing={q.isRefetching} onRefresh={() => void q.refetch()} />
        }
      >
        {/* --- Galereya ------------------------------------------------------------- */}
        <View style={{ width: W, height: W * 0.86, backgroundColor: c.surfaceAlt }}>
          {slides.length ? (
            <FlatList
              data={slides}
              horizontal
              pagingEnabled
              showsHorizontalScrollIndicator={false}
              keyExtractor={(s) => s.key}
              onMomentumScrollEnd={(e) => setPage(Math.round(e.nativeEvent.contentOffset.x / W))}
              renderItem={({ item, index }) => (
                <Touch
                  onPress={() => openViewer(viewerItems, index, p.name)}
                  onLongPress={
                    item.media && can('products.photo') ? () => setMenu(item.media!) : undefined
                  }
                >
                  <View style={{ width: W, height: W * 0.86 }}>
                    <ProductImage
                      image={item.media ?? null}
                      local={item.job?.main}
                      size="fill"
                      r={0}
                      which="full"
                    />
                    {item.media?.is_primary && slides.length > 1 && (
                      <View style={{ position: 'absolute', top: insets.top + 56, left: 16 }}>
                        <Badge label="Asosiy" tone="success" icon="star" />
                      </View>
                    )}
                    {item.job && (
                      <View style={{ position: 'absolute', bottom: 16, left: 16 }}>
                        <Badge
                          label={item.job.status === 'failed' ? 'Yuborilmadi' : 'Yuborilmoqda…'}
                          tone={item.job.status === 'failed' ? 'danger' : 'warning'}
                          icon="cloud-upload-outline"
                        />
                      </View>
                    )}
                  </View>
                </Touch>
              )}
            />
          ) : (
            <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: 12 }}>
              <Ionicons name="image-outline" size={64} color={c.textFaint} />
              <T muted>Surat yo‘q</T>
              {can('products.photo') && (
                <Button
                  title="Surat qo‘shish"
                  icon="camera"
                  size="md"
                  onPress={() => setAddOpen(true)}
                />
              )}
            </View>
          )}
          {slides.length > 1 && (
            <View
              style={{
                position: 'absolute',
                bottom: 14,
                alignSelf: 'center',
                flexDirection: 'row',
                gap: 6,
              }}
            >
              {slides.map((s, i) => (
                <View
                  key={s.key}
                  style={{
                    width: i === page ? 18 : 7,
                    height: 7,
                    borderRadius: 4,
                    backgroundColor: i === page ? '#fff' : 'rgba(255,255,255,0.5)',
                  }}
                />
              ))}
            </View>
          )}
          <View
            style={{
              position: 'absolute',
              top: insets.top + 6,
              left: 8,
              right: 8,
              flexDirection: 'row',
              justifyContent: 'space-between',
            }}
          >
            <IconButton
              name="arrow-back"
              label="Orqaga"
              bg="rgba(0,0,0,0.35)"
              color="#fff"
              onPress={() => router.back()}
            />
            <View style={{ flexDirection: 'row', gap: 8 }}>
              {can('products.photo') && slides.length > 0 && (
                <IconButton
                  name="camera"
                  label="Surat qo‘shish"
                  bg="rgba(0,0,0,0.35)"
                  color="#fff"
                  onPress={() => setAddOpen(true)}
                  disabled={cap.busy || slides.length >= 8}
                />
              )}
              {can('products.manage') && (
                <IconButton
                  name="create-outline"
                  label="Tahrirlash"
                  bg="rgba(0,0,0,0.35)"
                  color="#fff"
                  onPress={() => router.push({ pathname: '/product/edit', params: { id: p.id } })}
                />
              )}
            </View>
          </View>
        </View>

        {/* --- Asosiy ma'lumot -------------------------------------------------------- */}
        <View style={{ padding: space.lg, gap: space.sm }}>
          <T v="title">{p.name}</T>
          <View style={{ flexDirection: 'row', gap: 6, flexWrap: 'wrap' }}>
            <Badge label={p.sku} />
            {!!p.barcode && <Badge label={p.barcode} icon="barcode-outline" />}
            {!!p.category_name && <Badge label={p.category_name} tone="primary" />}
            {!p.is_active && <Badge label="arxivda" tone="danger" />}
            {p.track_lots && <Badge label="partiyali" tone="warning" />}
            {p.marking_required && (
              <Badge
                label={p.marking ? `markirovka · omborda ${p.marking.in_stock}` : 'markirovkali'}
                icon="qr-code-outline"
                tone="primary"
              />
            )}
            {(p.locations ?? []).map((l) => (
              <Badge
                key={l.warehouse_id}
                label={`${l.location_code} · ${l.warehouse_name}`}
                icon="grid-outline"
              />
            ))}
          </View>
          {cap.busy && <Skeleton h={4} r={2} />}
        </View>

        <View style={{ paddingHorizontal: space.lg, flexDirection: 'row', gap: space.md }}>
          <Stat label="Sotuv narxi" value={money(p.sale_price)} sub="so‘m" />
          {p.wholesale_price ? (
            <Stat label="Ulgurji" value={money(p.wholesale_price)} sub="so‘m" />
          ) : null}
          {showCost && (
            // Kirim bo'lmagan yangi mahsulotda last_cost 0 — kiritilgan kirim narxi ko'rsatiladi.
            <Stat
              label="Tannarx"
              value={money(
                Number(p.avg_cost ?? 0) ||
                  Number(p.last_cost ?? 0) ||
                  Number(p.purchase_price ?? 0),
              )}
              sub={Number(p.avg_cost ?? 0) || Number(p.last_cost ?? 0) ? 'o‘rtacha' : 'kirim narxi'}
            />
          )}
        </View>

        <View style={{ paddingHorizontal: space.lg }}>
          <SectionTitle
            title={`Qoldiq · ${qty(totalAvail)} ${unit(p.base_unit)}`}
            right={
              <T v="caption" muted>
                30 kunda sotildi: {qty(p.sold_30d)}
              </T>
            }
          />
          <Card padded={false}>
            {p.stock.length ? (
              p.stock.map((w, i) => (
                <View key={w.warehouse_id}>
                  {i > 0 && <Divider inset={space.lg} />}
                  <View style={{ flexDirection: 'row', alignItems: 'center', padding: space.lg }}>
                    <Ionicons name="business-outline" size={18} color={c.textMuted} />
                    <T style={{ flex: 1, marginLeft: 10 }}>{w.warehouse_name}</T>
                    <T v="num">
                      {qty(w.available)} {unit(p.base_unit)}
                    </T>
                    {Number(w.reserved) > 0 && (
                      <T v="caption" color={c.primary}>{`  band ${qty(w.reserved)}`}</T>
                    )}
                  </View>
                </View>
              ))
            ) : (
              <T muted style={{ padding: space.lg }}>
                Omborlarda yo‘q
              </T>
            )}
          </Card>

          {p.lots.length > 0 && (
            <>
              <SectionTitle title="Partiyalar (yaroqlilik)" />
              <Card padded={false}>
                {p.lots.map((l, i) => (
                  <View key={`${l.lot_no}-${i}`}>
                    {i > 0 && <Divider inset={space.lg} />}
                    <View style={{ flexDirection: 'row', padding: space.lg, gap: 8 }}>
                      <T style={{ flex: 1 }}>{l.lot_no}</T>
                      <T v="caption" muted>
                        {l.expiry_date ? `muddat ${day(l.expiry_date)}` : ''}
                      </T>
                      <T v="num">{qty(l.qty)}</T>
                    </View>
                  </View>
                ))}
              </Card>
            </>
          )}

          {(p.units ?? []).length > 0 && (
            <>
              <SectionTitle title="Qadoqlar" />
              <Card padded={false}>
                {(p.units ?? []).map((u, i) => (
                  <View key={`${u.name}-${i}`}>
                    {i > 0 && <Divider inset={space.lg} />}
                    <View style={{ flexDirection: 'row', padding: space.lg, gap: 8 }}>
                      <T style={{ flex: 1 }}>{u.name}</T>
                      <T v="caption" muted>
                        {u.barcode ?? ''}
                      </T>
                      <View style={{ alignItems: 'flex-end' }}>
                        <T v="num">
                          = {qty(u.factor)} {unit(p.base_unit)}
                        </T>
                        <T v="caption" muted>
                          {money(
                            Number(u.sale_price ?? 0) || Number(p.sale_price) * Number(u.factor),
                          )}{' '}
                          so‘m
                        </T>
                      </View>
                    </View>
                  </View>
                ))}
              </Card>
            </>
          )}

          {p.receipts.length > 0 && (
            <>
              <SectionTitle title="Oxirgi kirimlar" />
              <Card padded={false}>
                {p.receipts.slice(0, 5).map((r, i) => (
                  <View key={`${r.id}-${i}`}>
                    {i > 0 && <Divider inset={space.lg} />}
                    <Touch
                      onPress={() => router.push(`/doc/${r.id}`)}
                      style={{
                        flexDirection: 'row',
                        alignItems: 'center',
                        padding: space.lg,
                        gap: 8,
                      }}
                    >
                      <View style={{ flex: 1 }}>
                        <T v="bodyStrong">{r.number}</T>
                        <T v="caption" muted>
                          {day(r.doc_date)} · {r.supplier_name ?? '—'}
                        </T>
                      </View>
                      <View style={{ alignItems: 'flex-end' }}>
                        <T v="num">{qty(r.quantity)}</T>
                        <T v="caption" muted>
                          × {money(r.unit_cost)}
                        </T>
                      </View>
                    </Touch>
                  </View>
                ))}
              </Card>
            </>
          )}
        </View>
      </ScrollView>

      {can('docs.receipt') && (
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
            title="Kirimga qo‘shish"
            icon="arrow-down-circle-outline"
            variant="success"
            onPress={() => {
              handoff({ product: p, unit: null, scan: null, lot: null, offline: false });
              router.push({ pathname: '/doc/new', params: { type: 'receipt' } });
            }}
          />
        </View>
      )}

      <ActionSheet
        open={addOpen}
        onClose={() => setAddOpen(false)}
        title="Surat qo‘shish"
        actions={[
          {
            icon: 'camera',
            label: 'Kamera',
            hint: 'Bir nechta surat ketma-ket',
            onPress: () => void add('camera'),
          },
          {
            icon: 'images',
            label: 'Galereya',
            hint: 'Telefondagi suratlardan',
            onPress: () => void add('gallery'),
          },
        ]}
      />
      <ActionSheet
        open={!!menu}
        onClose={() => setMenu(null)}
        title="Surat"
        actions={[
          ...(menu && !menu.is_primary
            ? [
                {
                  icon: 'star' as const,
                  label: 'Asosiy surat qilish',
                  onPress: () => menu && primary.mutate(menu),
                },
              ]
            : []),
          ...(menu && (can('products.manage') || menu.created_by === userId)
            ? [
                {
                  icon: 'trash' as const,
                  label: 'O‘chirish',
                  danger: true,
                  onPress: () => menu && remove.mutate(menu),
                },
              ]
            : []),
        ]}
      />
    </View>
  );
}

function Stat({ label, value, sub }: { label: string; value: string; sub?: string }) {
  const { c } = useTheme();
  return (
    <View
      style={{
        flex: 1,
        backgroundColor: c.surface,
        borderRadius: radius.lg,
        padding: space.md,
        borderWidth: 1,
        borderColor: c.border,
      }}
    >
      <T v="caption" muted>
        {label}
      </T>
      <T v="heading" numberOfLines={1}>
        {value}
      </T>
      {!!sub && (
        <T v="caption" faint>
          {sub}
        </T>
      )}
    </View>
  );
}
