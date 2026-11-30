import Ionicons from '@expo/vector-icons/Ionicons';
import { useCallback, useEffect, useState } from 'react';
import { Alert, ScrollView, View } from 'react-native';

import { errorMessage } from '../src/lib/api';
import {
  getAutoSync,
  isSyncing,
  onSyncProgress,
  runSync,
  setAutoSync,
  stopSync,
  type AutoSyncMode,
  type PhotoMode,
} from '../src/lib/autosync';
import { catalogInfo, loadCatalog, type SyncProgress } from '../src/lib/catalog';
import { ago, bytes } from '../src/lib/format';
import { clearMedia, LIMIT_OPTIONS, mediaUsage, setMediaLimit } from '../src/lib/media-store';
import { useOnline } from '../src/lib/net';
import { useSession } from '../src/lib/session';
import { Button, Card, Chip, SectionTitle, T } from '../src/ui/kit';
import { Header, Screen } from '../src/ui/screen';
import { radius, space, useTheme } from '../src/ui/theme';
import { useToast } from '../src/ui/toast';

/**
 * Oflayn va xotira: suratlar serverda (asosiy nusxa) VA shu telefonda (kesh).
 * Bu yerda — telefonda qancha joy egallashi, oflayn katalog va suratlarni
 * oldindan yuklab olish (ombor ichida internet bo'lmasa ham ishlash uchun).
 */
export default function Storage() {
  const { c } = useTheme();
  const toast = useToast();
  const online = useOnline();
  const { tenant, can } = useSession();
  const [usage, setUsage] = useState<{ bytes: number; count: number; limit: number } | null>(null);
  const [info, setInfo] = useState(catalogInfo());
  const [prog, setProg] = useState<SyncProgress | null>(
    isSyncing() ? { stage: 'products', done: 0, total: 0 } : null,
  );
  const [auto, setAuto] = useState<{ mode: AutoSyncMode; photos: PhotoMode }>({
    mode: 'wifi',
    photos: 'thumb',
  });
  const [photos, setPhotos] = useState<PhotoMode>('thumb');

  const refresh = useCallback(async () => {
    setUsage(await mediaUsage());
    if (tenant) await loadCatalog(tenant.slug);
    setInfo(catalogInfo());
  }, [tenant]);

  useEffect(() => {
    void refresh();
    void getAutoSync().then((a) => {
      setAuto(a);
      setPhotos(a.photos);
    });
    return onSyncProgress((p) => {
      setProg(p);
      if (!p) void refresh();
    });
  }, [refresh]);

  const sync = async () => {
    if (!tenant) return;
    try {
      const r = await runSync(tenant.slug, { canSuppliers: can('parties.view'), photos });
      toast.show(
        `${r.products} ta mahsulot${photos !== 'none' ? `, ${r.photos} ta yangi surat` : ''} telefonga saqlandi${r.failed ? ` (${r.failed} ta surat olinmadi)` : ''}`,
        'success',
      );
    } catch (e) {
      toast.show(errorMessage(e), 'error');
    }
  };

  const pct = usage ? Math.min(1, usage.bytes / usage.limit) : 0;
  const stageText = prog
    ? prog.stage === 'products'
      ? `Mahsulotlar: ${prog.done}${prog.total ? ` / ${prog.total}` : ''}`
      : prog.stage === 'photos'
        ? `Suratlar: ${prog.done} / ${prog.total}`
        : 'Tugadi'
    : '';
  const progPct = prog && prog.total ? prog.done / prog.total : 0;

  return (
    <Screen>
      <Header title="Oflayn va xotira" back />
      <ScrollView contentContainerStyle={{ padding: space.lg, gap: space.md, paddingBottom: 40 }}>
        <Card style={{ gap: space.md }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.md }}>
            <View
              style={{
                width: 44,
                height: 44,
                borderRadius: 12,
                backgroundColor: c.primarySoft,
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <Ionicons name="phone-portrait-outline" size={22} color={c.primary} />
            </View>
            <View style={{ flex: 1 }}>
              <T v="heading">Telefondagi suratlar</T>
              <T v="caption" muted>
                {usage ? `${usage.count} ta · ${bytes(usage.bytes)} / ${bytes(usage.limit)}` : '…'}
              </T>
            </View>
          </View>
          <View
            style={{
              height: 8,
              borderRadius: 4,
              backgroundColor: c.surfaceAlt,
              overflow: 'hidden',
            }}
          >
            <View
              style={{
                width: `${Math.round(pct * 100)}%`,
                height: 8,
                backgroundColor: pct > 0.9 ? c.warning : c.primary,
              }}
            />
          </View>
          <T v="caption" muted>
            Har bir surat serverda saqlanadi va bir marta ochilgach shu telefonda ham qoladi — keyin
            internetsiz ko‘rinadi. Joy to‘lsa, eng uzoq ochilmaganlari avtomatik o‘chadi (serverda
            qoladi).
          </T>
          <T v="caption" style={{ fontWeight: '600' }}>
            Joy chegarasi
          </T>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
            {LIMIT_OPTIONS.map((l) => (
              <Chip
                key={l}
                label={l >= 1024 ** 3 ? `${l / 1024 ** 3} GB` : `${l / 1024 ** 2} MB`}
                active={usage?.limit === l}
                onPress={async () => {
                  await setMediaLimit(l);
                  setUsage(await mediaUsage());
                }}
              />
            ))}
          </View>
        </Card>

        <SectionTitle title="Oflayn katalog" />
        <Card style={{ gap: space.md }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.md }}>
            <View
              style={{
                width: 44,
                height: 44,
                borderRadius: 12,
                backgroundColor: c.successSoft,
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <Ionicons name="cloud-download-outline" size={22} color={c.success} />
            </View>
            <View style={{ flex: 1 }}>
              <T v="heading">Mahsulotlar va suratlar</T>
              <T v="caption" muted>
                {info
                  ? `${info.count} ta mahsulot · yangilangan ${ago(info.at)}`
                  : 'Hali yuklanmagan'}
              </T>
            </View>
          </View>
          <T v="caption" muted>
            Ombor ichida internet yo‘q bo‘lsa: skaner tovarni taniydi, surati ko‘rinadi, kirim
            navbatga yoziladi.
          </T>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
            <Chip
              label="Faqat ro‘yxat"
              active={photos === 'none'}
              onPress={() => setPhotos('none')}
            />
            <Chip
              label="Kichik suratlar"
              active={photos === 'thumb'}
              onPress={() => setPhotos('thumb')}
            />
            <Chip
              label="To‘liq suratlar"
              active={photos === 'full'}
              onPress={() => setPhotos('full')}
            />
          </View>
          {prog ? (
            <View style={{ gap: 8 }}>
              <View
                style={{
                  height: 8,
                  borderRadius: 4,
                  backgroundColor: c.surfaceAlt,
                  overflow: 'hidden',
                }}
              >
                <View
                  style={{
                    width: `${Math.round(progPct * 100)}%`,
                    height: 8,
                    backgroundColor: c.success,
                  }}
                />
              </View>
              <View
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                }}
              >
                <T v="caption" muted>
                  {stageText}
                </T>
                <Button title="To‘xtatish" variant="ghost" size="md" onPress={stopSync} />
              </View>
            </View>
          ) : (
            <Button
              title={online ? 'Hozir yuklab olish' : 'Internet yo‘q'}
              icon="download-outline"
              disabled={!online}
              onPress={() => void sync()}
            />
          )}
        </Card>

        <SectionTitle title="Avtomatik" />
        <Card style={{ gap: space.md }}>
          <T v="bodyStrong">Wi-Fi’da o‘zi yangilansin</T>
          <T v="caption" muted>
            12 soatda bir marta, faqat Wi-Fi tarmog‘ida (mobil internet sarflanmaydi).
          </T>
          <View style={{ flexDirection: 'row', gap: 8 }}>
            {(
              [
                ['wifi', 'Yoqilgan'],
                ['off', 'O‘chirilgan'],
              ] as Array<[AutoSyncMode, string]>
            ).map(([k, label]) => (
              <Chip
                key={k}
                label={label}
                active={auto.mode === k}
                onPress={async () => {
                  const next = { mode: k, photos };
                  setAuto(next);
                  await setAutoSync(next);
                }}
              />
            ))}
          </View>
        </Card>

        <View
          style={{
            marginTop: space.xl,
            padding: space.lg,
            borderRadius: radius.lg,
            borderWidth: 1,
            borderColor: c.border,
            gap: space.md,
          }}
        >
          <T v="bodyStrong">Keshni tozalash</T>
          <T v="caption" muted>
            Telefondagi suratlar o‘chadi (serverdagilar joyida qoladi, kerak bo‘lganda qayta
            yuklanadi). Yuborilmagan navbat o‘chmaydi.
          </T>
          <Button
            title="Tozalash"
            variant="danger"
            icon="trash-outline"
            onPress={() =>
              Alert.alert('Keshni tozalash', 'Telefondagi barcha surat nusxalari o‘chirilsinmi?', [
                { text: 'Bekor', style: 'cancel' },
                {
                  text: 'Tozalash',
                  style: 'destructive',
                  onPress: async () => {
                    await clearMedia();
                    setUsage(await mediaUsage());
                    toast.show('Kesh tozalandi', 'success');
                  },
                },
              ])
            }
          />
        </View>
      </ScrollView>
    </Screen>
  );
}
