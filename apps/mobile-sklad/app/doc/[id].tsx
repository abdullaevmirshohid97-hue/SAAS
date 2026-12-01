import Ionicons from '@expo/vector-icons/Ionicons';
import { useMutation } from '@tanstack/react-query';
import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Alert, RefreshControl, ScrollView, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { errorMessage, http } from '../../src/lib/api';
import { day, DOC, money, qty, STATUS, unit } from '../../src/lib/format';
import { enqueuePhoto, useOutbox, type PhotoJob } from '../../src/lib/outbox';
import { useDoc, useInvalidate } from '../../src/lib/queries';
import { useSession } from '../../src/lib/session';
import type { DocLine } from '../../src/lib/types';
import { usePhotoCapture } from '../../src/lib/use-photo-capture';
import {
  Badge,
  Button,
  Card,
  Divider,
  Empty,
  Field,
  SectionTitle,
  Spinner,
  T,
  Touch,
} from '../../src/ui/kit';
import { openViewer, ProductImage } from '../../src/ui/media';
import { Header, Screen } from '../../src/ui/screen';
import { ActionSheet, Sheet } from '../../src/ui/sheet';
import { space, useTheme } from '../../src/ui/theme';
import { useToast } from '../../src/ui/toast';

const PERM: Record<string, string> = {
  receipt: 'docs.receipt',
  issue: 'docs.issue',
  transfer: 'docs.transfer',
  return_out: 'docs.return_out',
  count: 'docs.count',
  opening: 'docs.opening',
};

export default function DocView() {
  const { c } = useTheme();
  const insets = useSafeAreaInsets();
  const toast = useToast();
  const { id } = useLocalSearchParams<{ id: string }>();
  const { can } = useSession();
  const q = useDoc(id);
  const inv = useInvalidate();
  const cap = usePhotoCapture();
  const jobs = useOutbox();
  const [photoSheet, setPhotoSheet] = useState(false);
  const [cancelOpen, setCancelOpen] = useState(false);
  const [reason, setReason] = useState('');
  const d = q.data;

  const act = useMutation({
    mutationFn: ({ action, body }: { action: 'post' | 'cancel' | 'delete'; body?: unknown }) =>
      action === 'delete'
        ? http.del(`/documents/${id}`)
        : http.post(`/documents/${id}/${action}`, body ?? {}),
    onSuccess: (_r, v) => {
      inv.docs();
      toast.show(
        v.action === 'post'
          ? 'O‘tkazildi'
          : v.action === 'cancel'
            ? 'Bekor qilindi (storno)'
            : 'O‘chirildi',
        'success',
      );
      if (v.action === 'delete') router.back();
      else void q.refetch();
    },
    onError: (e) => toast.show(errorMessage(e), 'error'),
  });

  if (q.isLoading)
    return (
      <Screen>
        <Spinner />
      </Screen>
    );
  if (q.isError || !d)
    return (
      <Screen>
        <Header title="Hujjat" back />
        <Empty icon="alert-circle-outline" title="Ochilmadi" text={errorMessage(q.error)} />
      </Screen>
    );

  const meta = DOC[d.doc_type];
  const perm = PERM[d.doc_type];
  const canEdit = !!perm && can(perm);
  const priced = !['count', 'transfer'].includes(d.doc_type);
  const pending = jobs.filter(
    (j): j is PhotoJob =>
      j.kind === 'photo' && j.target.type === 'document' && j.target.id === d.id,
  );
  const viewer = [
    ...d.attachments.map((m) => ({ ref: m, note: m.note })),
    ...pending.map((j) => ({ local: j.main, note: 'yuborilmoqda' })),
  ];

  const addPhotos = async (src: 'camera' | 'gallery') => {
    const left = Math.max(1, 12 - viewer.length);
    const got =
      src === 'camera'
        ? await cap.fromCamera(left, `${d.number} — ilova`)
        : await cap.fromGallery(left);
    for (const p of got)
      await enqueuePhoto({
        target: { type: 'document', id: d.id, label: d.number },
        main: p.main,
        thumb: p.thumb,
        note: 'Ilova',
      });
    if (got.length) toast.show('Ilova yuborilmoqda', 'success');
  };

  return (
    <Screen>
      <Header title={`${meta?.short ?? ''} ${d.number}`} subtitle={day(d.doc_date)} back />
      <ScrollView
        contentContainerStyle={{ padding: space.lg, paddingBottom: 140, gap: space.md }}
        refreshControl={
          <RefreshControl refreshing={q.isRefetching} onRefresh={() => void q.refetch()} />
        }
      >
        <Card style={{ gap: 10 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
            <Ionicons name={meta?.icon ?? 'document'} size={26} color={c.primary} />
            <T v="heading" style={{ flex: 1 }}>
              {meta?.label}
            </T>
            <Badge label={STATUS[d.status]?.label ?? d.status} tone={STATUS[d.status]?.tone} />
          </View>
          <Info
            icon="business-outline"
            label={
              d.doc_type === 'transfer'
                ? `${d.warehouse_name} → ${d.to_warehouse_name ?? ''}`
                : d.warehouse_name
            }
          />
          {!!d.supplier_name && <Info icon="storefront-outline" label={d.supplier_name} />}
          {!!d.external_ref && <Info icon="receipt-outline" label={`Faktura: ${d.external_ref}`} />}
          {!!d.reason && <Info icon="information-circle-outline" label={d.reason} />}
          {!!d.note && <Info icon="chatbox-ellipses-outline" label={d.note} />}
          {priced && (
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginTop: 4 }}>
              <T muted>Jami</T>
              <T v="title">{money(d.total)} so‘m</T>
            </View>
          )}
        </Card>

        <SectionTitle
          title={`Ilovalar · ${viewer.length}`}
          right={
            canEdit && d.status !== 'cancelled' ? (
              <Touch onPress={() => setPhotoSheet(true)} hitSlop={8}>
                <T v="caption" color={c.primary} style={{ fontWeight: '600' }}>
                  + Surat
                </T>
              </Touch>
            ) : undefined
          }
        />
        {viewer.length ? (
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={{ gap: 8 }}
          >
            {d.attachments.map((m, i) => (
              <ProductImage
                key={m.id}
                image={m}
                size={84}
                r={12}
                onPress={() => openViewer(viewer, i, `${d.number} — ilovalar`)}
              />
            ))}
            {pending.map((j, i) => (
              <View key={j.id}>
                <ProductImage
                  local={j.thumb}
                  size={84}
                  r={12}
                  onPress={() => openViewer(viewer, d.attachments.length + i)}
                />
                <View style={{ position: 'absolute', bottom: 4, left: 4 }}>
                  <Badge
                    label={j.status === 'failed' ? 'xato' : '…'}
                    tone={j.status === 'failed' ? 'danger' : 'warning'}
                  />
                </View>
              </View>
            ))}
          </ScrollView>
        ) : (
          <T v="caption" muted>
            {canEdit
              ? 'Nakladnoy yoki dalolatnoma suratini qo‘shing — tekshiruvda kerak bo‘ladi.'
              : 'Ilova yo‘q'}
          </T>
        )}

        <SectionTitle title={`Tovarlar · ${d.lines.length}`} />
        <Card padded={false}>
          {d.lines.map((l, i) => (
            <View key={l.id}>
              {i > 0 && <Divider inset={84} />}
              <LineRow l={l} type={d.doc_type} priced={priced} />
            </View>
          ))}
        </Card>
      </ScrollView>

      {canEdit && (d.status === 'draft' || (d.status === 'posted' && can('docs.cancel'))) && (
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
            flexDirection: 'row',
            gap: space.sm,
          }}
        >
          {d.status === 'draft' ? (
            <>
              <Button
                title="O‘chirish"
                variant="danger"
                style={{ flex: 1 }}
                disabled={act.isPending}
                onPress={() =>
                  Alert.alert('Qoralamani o‘chirish', d.number, [
                    { text: 'Bekor', style: 'cancel' },
                    {
                      text: 'O‘chirish',
                      style: 'destructive',
                      onPress: () => act.mutate({ action: 'delete' }),
                    },
                  ])
                }
              />
              <Button
                title="O‘tkazish"
                icon="checkmark-done"
                style={{ flex: 1.5 }}
                loading={act.isPending}
                onPress={() => act.mutate({ action: 'post', body: { receive_now: true } })}
              />
            </>
          ) : (
            <Button
              title="Bekor qilish (storno)"
              variant="danger"
              icon="arrow-undo"
              style={{ flex: 1 }}
              onPress={() => setCancelOpen(true)}
            />
          )}
        </View>
      )}

      <ActionSheet
        open={photoSheet}
        onClose={() => setPhotoSheet(false)}
        title="Ilova qo‘shish"
        actions={[
          {
            icon: 'camera',
            label: 'Kamera',
            hint: 'Nakladnoy, dalolatnoma, shikast',
            onPress: () => void addPhotos('camera'),
          },
          { icon: 'images', label: 'Galereya', onPress: () => void addPhotos('gallery') },
        ]}
      />
      <Sheet open={cancelOpen} onClose={() => setCancelOpen(false)} title="Bekor qilish">
        <View style={{ padding: space.lg, gap: space.lg }}>
          <T muted>
            Hujjat o‘chmaydi: bugungi sana bilan teskari yozuv (storno) qilinadi. Sababini yozing.
          </T>
          <Field
            value={reason}
            onChangeText={setReason}
            placeholder="Masalan: noto‘g‘ri ombor"
            autoFocus
          />
          <Button
            title="Bekor qilish"
            variant="danger"
            disabled={reason.trim().length < 3}
            loading={act.isPending}
            onPress={() => {
              setCancelOpen(false);
              act.mutate({ action: 'cancel', body: { reason: reason.trim() } });
            }}
          />
        </View>
      </Sheet>
    </Screen>
  );
}

function Info({
  icon,
  label,
}: {
  icon:
    | 'business-outline'
    | 'storefront-outline'
    | 'receipt-outline'
    | 'information-circle-outline'
    | 'chatbox-ellipses-outline';
  label: string;
}) {
  const { c } = useTheme();
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
      <Ionicons name={icon} size={18} color={c.textMuted} />
      <T style={{ flex: 1 }}>{label}</T>
    </View>
  );
}

function LineRow({ l, type, priced }: { l: DocLine; type: string; priced: boolean }) {
  const { c } = useTheme();
  const f = Number(l.unit_factor || 1);
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.md, padding: space.md }}>
      <ProductImage
        image={l.image}
        size={60}
        r={12}
        onPress={l.image ? () => openViewer([{ ref: l.image }], 0, l.product_name) : undefined}
      />
      <Touch onPress={() => router.push(`/product/${l.product_id}`)} style={{ flex: 1, gap: 2 }}>
        <T v="bodyStrong" numberOfLines={2}>
          {l.product_name}
        </T>
        <T v="caption" muted numberOfLines={1}>
          {l.barcode ?? l.sku}
          {l.lot_no ? ` · partiya ${l.lot_no}` : ''}
          {l.expiry_date ? ` · ${l.expiry_date}` : ''}
        </T>
        {!!l.note && (
          <T v="caption" muted numberOfLines={1}>
            {l.note}
          </T>
        )}
        {(!!l.location_code || !!l.marking_codes?.length) && (
          <View style={{ flexDirection: 'row', gap: 6, marginTop: 2, flexWrap: 'wrap' }}>
            {!!l.location_code && <Badge label={l.location_code} icon="grid-outline" />}
            {!!l.marking_codes?.length && (
              <Badge
                label={`markirovka ${l.marking_codes.length}`}
                icon="qr-code-outline"
                tone="primary"
              />
            )}
          </View>
        )}
      </Touch>
      <View style={{ alignItems: 'flex-end', minWidth: 72 }}>
        {type === 'count' && l.system_qty != null ? (
          <>
            <T v="num">{qty(l.quantity)}</T>
            <T
              v="caption"
              color={Number(l.quantity) - Number(l.system_qty) === 0 ? c.success : c.warning}
            >
              hisobda {qty(l.system_qty)}
            </T>
          </>
        ) : (
          <>
            <T v="num">
              {qty(Number(l.quantity) / f)}{' '}
              {f !== 1 ? (l.unit_label ?? 'qadoq') : unit(l.base_unit)}
            </T>
            {priced && (
              <T v="caption" muted>
                {money(l.amount)}
              </T>
            )}
          </>
        )}
      </View>
    </View>
  );
}
