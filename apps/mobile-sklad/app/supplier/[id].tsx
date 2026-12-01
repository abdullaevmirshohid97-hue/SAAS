import Ionicons from '@expo/vector-icons/Ionicons';
import * as DocumentPicker from 'expo-document-picker';
import { router, useLocalSearchParams } from 'expo-router';
import { useMemo, useState } from 'react';
import { Alert, Linking, RefreshControl, ScrollView, View } from 'react-native';

import { serverConfig } from '../../src/config';
import { errorMessage, http } from '../../src/lib/api';
import { day, localDay, money } from '../../src/lib/format';
import { deleteFiles, readBase64 } from '../../src/lib/photos';
import { useInvalidate, useStatement, useSupplierFiles } from '../../src/lib/queries';
import { useSession } from '../../src/lib/session';
import { contractState } from '../../src/lib/supplier';
import type { MediaView } from '../../src/lib/types';
import { usePhotoCapture } from '../../src/lib/use-photo-capture';
import {
  Badge,
  Button,
  Card,
  Chip,
  Divider,
  Empty,
  IconButton,
  SectionTitle,
  Spinner,
  T,
  Touch,
} from '../../src/ui/kit';
import { openViewer, ProductImage } from '../../src/ui/media';
import { Header, Screen } from '../../src/ui/screen';
import { ActionSheet } from '../../src/ui/sheet';
import { radius, space, useTheme } from '../../src/ui/theme';
import { useToast } from '../../src/ui/toast';

// Yetkazib beruvchi kartasi: anketa (rekvizitlar), shartnoma va uning nusxalari
// (rasm/PDF), oldi-berdi — kirimlar, to'lovlar va qoldiq (akt-sverka). Rahbar
// "qaysi firma bilan muammo, qancha qarzimiz bor" ni shu yerdan bir zumda ko'radi.

type Period = 'month' | 'quarter' | 'year' | 'all';
const PERIODS: Array<[Period, string]> = [
  ['month', 'Shu oy'],
  ['quarter', '3 oy'],
  ['year', 'Yil'],
  ['all', 'Hammasi'],
];

function rangeOf(p: Period): { from: string; to: string } {
  const now = new Date();
  const to = localDay(now);
  const d = new Date(now);
  if (p === 'month') d.setDate(1);
  else if (p === 'quarter') d.setMonth(d.getMonth() - 3);
  else if (p === 'year') d.setFullYear(d.getFullYear() - 1);
  else return { from: '2000-01-01', to };
  return { from: localDay(d), to };
}

const ENTRY: Record<string, string> = {
  receipt: 'Kirim',
  return_out: 'Qaytarildi',
  payment: 'To‘lov',
  supplier_payment: 'To‘lov',
  reversal: 'Storno',
  adjustment: 'Tuzatish',
  opening: 'Boshlang‘ich qoldiq',
};

export default function SupplierCard() {
  const { c } = useTheme();
  const toast = useToast();
  const inv = useInvalidate();
  const { can } = useSession();
  const { id } = useLocalSearchParams<{ id: string }>();
  const [period, setPeriod] = useState<Period>('quarter');
  const range = useMemo(() => rangeOf(period), [period]);
  const st = useStatement(id, range.from, range.to);
  const files = useSupplierFiles(id);
  const cap = usePhotoCapture();
  const [addOpen, setAddOpen] = useState(false);
  const [uploading, setUploading] = useState(false);
  const manage = can('parties.manage');

  if (st.isLoading)
    return (
      <Screen>
        <Spinner />
      </Screen>
    );
  if (!st.data)
    return (
      <Screen>
        <Header title="Yetkazib beruvchi" back />
        <Empty icon="storefront-outline" title="Topilmadi" />
      </Screen>
    );
  const s = st.data.party;
  const closing = st.data.closing;
  const cs = contractState(s);

  const upload = async (payload: { data: string; thumb?: string; file_name?: string }) => {
    await http.post(`/suppliers/${id}/files`, payload, 60_000);
  };
  const addPhotos = async (src: 'camera' | 'gallery') => {
    const got =
      src === 'camera' ? await cap.fromCamera(6, 'Shartnoma sahifalari') : await cap.fromGallery(6);
    if (!got.length) return;
    setUploading(true);
    try {
      for (const ph of got) {
        await upload({ data: await readBase64(ph.main), thumb: await readBase64(ph.thumb) });
        await deleteFiles(ph.main, ph.thumb);
      }
      inv.suppliers();
      toast.show(`${got.length} ta sahifa saqlandi`, 'success');
    } catch (e) {
      toast.show(errorMessage(e), 'error');
    } finally {
      setUploading(false);
    }
  };
  const addPdf = async () => {
    const r = await DocumentPicker.getDocumentAsync({
      type: 'application/pdf',
      copyToCacheDirectory: true,
      multiple: false,
    });
    if (r.canceled || !r.assets[0]) return;
    const a = r.assets[0];
    if ((a.size ?? 0) > 3.5 * 1024 * 1024)
      return toast.show('PDF juda katta (3.5 MB gacha) — sahifalarni surat qilib yuklang', 'error');
    setUploading(true);
    try {
      await upload({ data: await readBase64(a.uri), file_name: a.name });
      inv.suppliers();
      toast.show(`${a.name} saqlandi`, 'success');
    } catch (e) {
      toast.show(errorMessage(e), 'error');
    } finally {
      setUploading(false);
      void deleteFiles(a.uri);
    }
  };
  const openFile = (f: MediaView, list: MediaView[]) => {
    if (f.ext === 'pdf') {
      void Linking.openURL(`${serverConfig().apiUrl}${f.url}`);
      return;
    }
    const imgs = list.filter((x) => x.ext !== 'pdf');
    openViewer(
      imgs.map((x) => ({ ref: x })),
      Math.max(
        0,
        imgs.findIndex((x) => x.id === f.id),
      ),
      s.name,
    );
  };
  const removeFile = (f: MediaView) =>
    Alert.alert('Faylni o‘chirish', f.file_name ?? 'Shartnoma sahifasi', [
      { text: 'Bekor', style: 'cancel' },
      {
        text: 'O‘chirish',
        style: 'destructive',
        onPress: async () => {
          try {
            await http.del(`/suppliers/${id}/files/${f.id}`);
            inv.suppliers();
          } catch (e) {
            toast.show(errorMessage(e), 'error');
          }
        },
      },
    ]);

  const req: Array<[string, string | null | undefined]> = [
    ['Yuridik nomi', s.legal_name],
    ['STIR (INN)', s.tax_id],
    ['QQS to‘lovchi kodi', s.vat_code],
    ['Bank', s.bank_name],
    ['Hisob raqami', s.bank_account],
    ['MFO', s.mfo],
    ['Manzil', s.address],
    ['Mas‘ul shaxs', s.contact_person],
    ['Telefon', [s.phone, s.phone2].filter(Boolean).join(', ') || null],
    ['Email', s.email],
    ['To‘lov muddati', s.payment_terms_days ? `${s.payment_terms_days} kun` : null],
  ];
  const fileList = files.data ?? [];

  return (
    <Screen>
      <Header
        title={s.name}
        subtitle={s.legal_name ?? undefined}
        back
        right={
          manage ? (
            <IconButton
              name="create-outline"
              label="Tahrirlash"
              onPress={() => router.push({ pathname: '/supplier/edit', params: { id } })}
            />
          ) : undefined
        }
      />
      <ScrollView
        contentContainerStyle={{ padding: space.lg, gap: space.md, paddingBottom: 60 }}
        refreshControl={
          <RefreshControl
            refreshing={st.isRefetching}
            onRefresh={() => {
              void st.refetch();
              void files.refetch();
            }}
          />
        }
      >
        {/* --- Qoldiq: qancha qarzimiz bor ---------------------------------------------------- */}
        <Card style={{ gap: space.sm }}>
          <T v="caption" muted>
            {closing > 0
              ? 'Bizning qarzimiz'
              : closing < 0
                ? 'Avans (ular bizga qarz)'
                : 'Hisob-kitob'}
          </T>
          <T v="title" color={closing > 0 ? c.danger : closing < 0 ? c.success : c.text}>
            {closing === 0 ? 'Qarz yo‘q' : `${money(Math.abs(closing))} so‘m`}
          </T>
          <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
            {!!s.phone && (
              <Chip
                label="Qo‘ng‘iroq"
                icon="call-outline"
                onPress={() => void Linking.openURL(`tel:${s.phone}`)}
              />
            )}
            {can('docs.receipt') && (
              <Chip
                label="Kirim qilish"
                icon="arrow-down-circle-outline"
                onPress={() =>
                  router.push({
                    pathname: '/doc/new',
                    params: { type: 'receipt', supplier_id: s.id, supplier_name: s.name },
                  })
                }
              />
            )}
          </View>
        </Card>

        {/* --- Shartnoma ------------------------------------------------------------------------- */}
        <SectionTitle
          title="Shartnoma va hujjatlar"
          right={
            manage ? (
              <Touch onPress={() => setAddOpen(true)} disabled={uploading || cap.busy}>
                <T v="caption" color={c.primary} style={{ fontWeight: '700' }}>
                  {uploading || cap.busy ? 'Yuklanmoqda…' : '+ Qo‘shish'}
                </T>
              </Touch>
            ) : undefined
          }
        />
        <Card style={{ gap: space.md }}>
          {s.contract_no ? (
            <View style={{ gap: 4 }}>
              <T v="bodyStrong">№ {s.contract_no}</T>
              <T v="caption" muted>
                {s.contract_date ? `${day(s.contract_date)} dan` : ''}
                {s.contract_until ? ` · ${day(s.contract_until)} gacha` : ''}
              </T>
              {cs && <Badge label={cs.label} tone={cs.tone} />}
            </View>
          ) : (
            <T muted>Shartnoma ma’lumoti kiritilmagan.</T>
          )}
          {fileList.length > 0 && (
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
              {fileList.map((f) => (
                <Touch
                  key={f.id}
                  onPress={() => openFile(f, fileList)}
                  onLongPress={manage ? () => removeFile(f) : undefined}
                  style={{ width: 86, gap: 4 }}
                >
                  {f.ext === 'pdf' ? (
                    <View
                      style={{
                        width: 86,
                        height: 86,
                        borderRadius: radius.md,
                        backgroundColor: c.dangerSoft,
                        alignItems: 'center',
                        justifyContent: 'center',
                      }}
                    >
                      <Ionicons name="document-text" size={34} color={c.danger} />
                      <T v="micro" color={c.danger}>
                        PDF
                      </T>
                    </View>
                  ) : (
                    <ProductImage image={f} size={86} r={radius.md} />
                  )}
                  <T v="micro" muted numberOfLines={1}>
                    {f.file_name ?? day(f.created_at.slice(0, 10))}
                  </T>
                </Touch>
              ))}
            </View>
          )}
          {manage && fileList.length === 0 && (
            <Button
              title="Shartnoma nusxasini qo‘shish"
              variant="secondary"
              icon="attach-outline"
              loading={uploading}
              onPress={() => setAddOpen(true)}
            />
          )}
        </Card>

        {/* --- Anketa (rekvizitlar) ------------------------------------------------------------- */}
        <SectionTitle title="Anketa" />
        <Card padded={false}>
          {req.filter(([, v]) => !!v).length === 0 ? (
            <T muted style={{ padding: space.lg }}>
              Rekvizitlar kiritilmagan — tahrirlash orqali to‘ldiring.
            </T>
          ) : (
            req
              .filter(([, v]) => !!v)
              .map(([k, v], i) => (
                <View key={k}>
                  {i > 0 && <Divider inset={space.lg} />}
                  <View style={{ flexDirection: 'row', padding: space.lg, gap: space.md }}>
                    <T v="caption" muted style={{ width: 120 }}>
                      {k}
                    </T>
                    <T style={{ flex: 1 }} selectable>
                      {v}
                    </T>
                  </View>
                </View>
              ))
          )}
        </Card>

        {/* --- Oldi-berdi (akt-sverka) ---------------------------------------------------------- */}
        <SectionTitle title="Oldi-berdi" />
        <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
          {PERIODS.map(([k, label]) => (
            <Chip key={k} label={label} active={period === k} onPress={() => setPeriod(k)} />
          ))}
        </View>
        <Card style={{ gap: 6 }}>
          {(
            [
              ['Davr boshida', st.data.opening],
              ['Kirimlar (tovar keldi)', st.data.debit],
              ['To‘lovlar / qaytarish', -st.data.credit],
              ['Davr oxirida', closing],
            ] as Array<[string, number]>
          ).map(([k, v]) => (
            <View key={k} style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
              <T v="caption" muted>
                {k}
              </T>
              <T v="num">{money(v)}</T>
            </View>
          ))}
        </Card>
        <Card padded={false}>
          {st.data.entries.length === 0 ? (
            <T muted style={{ padding: space.lg }}>
              Bu davrda harakat yo‘q.
            </T>
          ) : (
            [...st.data.entries].reverse().map((e, i) => {
              const amt = Number(e.amount);
              return (
                <View key={e.id}>
                  {i > 0 && <Divider inset={space.lg} />}
                  <Touch
                    onPress={e.document_id ? () => router.push(`/doc/${e.document_id}`) : undefined}
                    style={{
                      flexDirection: 'row',
                      padding: space.lg,
                      gap: space.md,
                      alignItems: 'center',
                    }}
                  >
                    <View style={{ flex: 1 }}>
                      <T v="bodyStrong">
                        {ENTRY[e.entry_type] ?? e.entry_type}
                        {e.document_number ? ` ${e.document_number}` : ''}
                        {e.payment_number ? ` ${e.payment_number}` : ''}
                      </T>
                      <T v="caption" muted>
                        {day(e.occurred_on)}
                        {e.account_name ? ` · ${e.account_name}` : ''}
                      </T>
                    </View>
                    <View style={{ alignItems: 'flex-end' }}>
                      <T v="num" color={amt > 0 ? c.danger : c.success}>
                        {amt > 0 ? '+' : '−'}
                        {money(Math.abs(amt))}
                      </T>
                      <T v="caption" muted>
                        qoldiq {money(e.balance)}
                      </T>
                    </View>
                  </Touch>
                </View>
              );
            })
          )}
        </Card>
      </ScrollView>

      <ActionSheet
        open={addOpen}
        onClose={() => setAddOpen(false)}
        title="Shartnoma / hujjat"
        actions={[
          {
            icon: 'camera',
            label: 'Kamera',
            hint: 'Shartnoma sahifalarini suratga oling',
            onPress: () => void addPhotos('camera'),
          },
          { icon: 'images', label: 'Galereya', onPress: () => void addPhotos('gallery') },
          {
            icon: 'document-text',
            label: 'PDF fayl',
            hint: 'Telegram yoki pochtadan kelgan shartnoma',
            onPress: () => void addPdf(),
          },
        ]}
      />
    </Screen>
  );
}
