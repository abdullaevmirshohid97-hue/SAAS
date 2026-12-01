import Ionicons from '@expo/vector-icons/Ionicons';
import { router, useLocalSearchParams } from 'expo-router';
import { useMemo, useState } from 'react';
import { Alert, RefreshControl, ScrollView, View } from 'react-native';

import { errorMessage, http } from '../../src/lib/api';
import { qty } from '../../src/lib/format';
import { useAllWarehouses, useInvalidate, useLocations } from '../../src/lib/queries';
import { useSession } from '../../src/lib/session';
import type { Location } from '../../src/lib/types';
import {
  Badge,
  Button,
  Card,
  Chip,
  Empty,
  Field,
  IconButton,
  SectionTitle,
  Spinner,
  T,
  Touch,
} from '../../src/ui/kit';
import { Header, Screen } from '../../src/ui/screen';
import { ActionSheet, Sheet } from '../../src/ui/sheet';
import { radius, space, useTheme } from '../../src/ui/theme';
import { useToast } from '../../src/ui/toast';
import { expandRange, WAREHOUSE_KIND, WarehouseSheet } from '../../src/ui/warehouse-sheet';

// Ombor kartasi: ma'lumotlari va POLKALARI (joylar). Polka — tovar turgan aniq joy:
// "A1 polkaga joylandi". Bir yo'la A1–A12 qo'shish mumkin; kirim va inventarizatsiyada
// har tovarga polka tanlanadi, mahsulot sahifasida qaysi polkada turgani ko'rinadi.

export default function WarehouseDetail() {
  const { c } = useTheme();
  const toast = useToast();
  const inv = useInvalidate();
  const { can } = useSession();
  const { id } = useLocalSearchParams<{ id: string }>();
  const whs = useAllWarehouses();
  const w = (whs.data ?? []).find((x) => x.id === id) ?? null;
  const locs = useLocations(id);
  const [editOpen, setEditOpen] = useState(false);
  const [addOpen, setAddOpen] = useState(false);
  const [picked, setPicked] = useState<Location | null>(null);
  const [rename, setRename] = useState<Location | null>(null);
  const manage = can('warehouses.manage');
  const canAddShelf = manage || can('docs.receipt');

  const active = useMemo(() => (locs.data ?? []).filter((l) => l.is_active), [locs.data]);
  const archived = useMemo(() => (locs.data ?? []).filter((l) => !l.is_active), [locs.data]);

  if (whs.isLoading)
    return (
      <Screen>
        <Spinner />
      </Screen>
    );
  if (!w)
    return (
      <Screen>
        <Header title="Ombor" back />
        <Empty icon="business-outline" title="Ombor topilmadi" />
      </Screen>
    );

  const k = WAREHOUSE_KIND[w.kind] ?? WAREHOUSE_KIND.main!;
  const patchLocation = async (l: Location, body: Record<string, unknown>) => {
    try {
      await http.patch(`/locations/${l.id}`, body);
      inv.warehouses();
    } catch (e) {
      toast.show(errorMessage(e), 'error');
    }
  };

  return (
    <Screen>
      <Header
        title={w.name}
        subtitle={`${w.code} · ${k.label}`}
        back
        right={
          manage ? (
            <IconButton
              name="create-outline"
              label="Tahrirlash"
              onPress={() => setEditOpen(true)}
            />
          ) : undefined
        }
      />
      <ScrollView
        contentContainerStyle={{ padding: space.lg, gap: space.md, paddingBottom: 120 }}
        refreshControl={
          <RefreshControl
            refreshing={locs.isRefetching}
            onRefresh={() => {
              void locs.refetch();
              void whs.refetch();
            }}
          />
        }
      >
        <View style={{ flexDirection: 'row', gap: space.sm }}>
          <Card style={{ flex: 1, gap: 2 }}>
            <T v="caption" muted>
              Polkalar
            </T>
            <T v="title">{active.length}</T>
          </Card>
          <Card style={{ flex: 1, gap: 2 }}>
            <T v="caption" muted>
              Tovar turi
            </T>
            <T v="title">{qty(w.sku_count ?? 0)}</T>
          </Card>
        </View>
        {!!w.address && (
          <Card style={{ flexDirection: 'row', gap: 8, alignItems: 'center' }}>
            <Ionicons name="location-outline" size={18} color={c.textMuted} />
            <T style={{ flex: 1 }}>{w.address}</T>
          </Card>
        )}

        <SectionTitle
          title="Polkalar (joylar)"
          right={
            canAddShelf ? (
              <Touch onPress={() => setAddOpen(true)}>
                <T v="caption" color={c.primary} style={{ fontWeight: '700' }}>
                  + Polka qo‘shish
                </T>
              </Touch>
            ) : undefined
          }
        />
        {locs.isLoading ? (
          <Spinner />
        ) : active.length === 0 ? (
          <Card style={{ gap: space.md, alignItems: 'center' }}>
            <Ionicons name="grid-outline" size={32} color={c.textFaint} />
            <T muted center>
              Polka yo‘q. Polka — tovar turgan aniq joy (A1, A2 …). Kirimda tovar qaysi polkaga
              qo‘yilganini belgilaysiz, keyin uni tez topasiz va polka bo‘yicha sanaysiz.
            </T>
            {canAddShelf && (
              <Button title="Polkalar qo‘shish" icon="add" onPress={() => setAddOpen(true)} />
            )}
          </Card>
        ) : (
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
            {active.map((l) => (
              <Touch
                key={l.id}
                onPress={() => setPicked(l)}
                style={{
                  minWidth: 92,
                  paddingHorizontal: 14,
                  paddingVertical: 12,
                  borderRadius: radius.md,
                  borderWidth: 1.5,
                  borderColor: c.border,
                  backgroundColor: c.surface,
                  gap: 2,
                }}
              >
                <T v="bodyStrong">{l.code}</T>
                <T v="caption" muted>
                  {l.product_count} tovar
                </T>
              </Touch>
            ))}
          </View>
        )}
        {archived.length > 0 && (
          <T v="caption" faint>
            Arxivdagi polkalar: {archived.map((l) => l.code).join(', ')}
          </T>
        )}

        {can('docs.count') && active.length > 0 && (
          <Button
            title="Polka bo‘yicha inventarizatsiya"
            variant="secondary"
            icon="clipboard-outline"
            onPress={() =>
              router.push({ pathname: '/doc/new', params: { type: 'count', warehouse_id: w.id } })
            }
          />
        )}
      </ScrollView>

      <WarehouseSheet
        open={editOpen}
        edit={w}
        onClose={() => setEditOpen(false)}
        onSaved={() => setEditOpen(false)}
      />
      <AddShelves
        open={addOpen}
        warehouseId={w.id}
        existing={locs.data ?? []}
        onClose={() => setAddOpen(false)}
      />
      <ActionSheet
        open={!!picked}
        onClose={() => setPicked(null)}
        title={picked ? `Polka ${picked.code}` : ''}
        actions={
          picked
            ? [
                ...(can('docs.count')
                  ? [
                      {
                        icon: 'clipboard-outline' as const,
                        label: 'Shu polkani sanash',
                        hint: 'Polkadagi tovarlar ro‘yxati yuklanadi — skanerlang yoki soni yozing',
                        onPress: () =>
                          router.push({
                            pathname: '/doc/new',
                            params: { type: 'count', warehouse_id: w.id, location_id: picked.id },
                          }),
                      },
                    ]
                  : []),
                ...(manage
                  ? [
                      {
                        icon: 'pencil-outline' as const,
                        label: 'Nomini o‘zgartirish',
                        onPress: () => setRename(picked),
                      },
                      {
                        icon: 'archive-outline' as const,
                        label: 'Arxivga olish',
                        hint: picked.product_count
                          ? `${picked.product_count} ta tovar shu polkada — ular polkasiz qoladi`
                          : undefined,
                        onPress: () =>
                          Alert.alert(
                            'Polkani arxivga olish',
                            `${picked.code} — davom etilsinmi?`,
                            [
                              { text: 'Bekor', style: 'cancel' },
                              {
                                text: 'Arxivga',
                                style: 'destructive',
                                onPress: () => void patchLocation(picked, { is_active: false }),
                              },
                            ],
                          ),
                      },
                    ]
                  : []),
              ]
            : []
        }
      />
      <RenameSheet
        location={rename}
        onClose={() => setRename(null)}
        onSave={async (code) => {
          if (rename) await patchLocation(rename, { code });
          setRename(null);
        }}
      />
    </Screen>
  );
}

function AddShelves({
  open,
  warehouseId,
  existing,
  onClose,
}: {
  open: boolean;
  warehouseId: string;
  existing: Location[];
  onClose: () => void;
}) {
  const toast = useToast();
  const inv = useInvalidate();
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const codes = expandRange(text);
  const have = new Set(existing.map((l) => l.code.toUpperCase()));
  const fresh = codes.filter((x) => !have.has(x));
  const save = async () => {
    if (!fresh.length) return;
    setBusy(true);
    try {
      const r = await http.post<{ created: number }>(`/warehouses/${warehouseId}/locations`, {
        codes: fresh,
      });
      inv.warehouses();
      toast.show(`${r.created} ta polka qo‘shildi`, 'success');
      setText('');
      onClose();
    } catch (e) {
      toast.show(errorMessage(e), 'error');
    } finally {
      setBusy(false);
    }
  };
  return (
    <Sheet open={open} onClose={onClose} title="Polka qo‘shish">
      <ScrollView
        contentContainerStyle={{ padding: space.lg, gap: space.md }}
        keyboardShouldPersistTaps="handled"
      >
        <Field
          label="Polka kodi yoki diapazon"
          value={text}
          onChangeText={setText}
          placeholder="A7  yoki  A1-A12"
          autoCapitalize="characters"
          autoFocus
          hint="Diapazon: A1-A12 — 12 ta polka bir yo‘la. Raqamli: B01-B20."
        />
        <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
          {['A1-A10', 'B1-B10', 'C1-C10'].map((x) => (
            <Chip key={x} label={x} onPress={() => setText(x)} />
          ))}
        </View>
        {codes.length > 0 && (
          <Card style={{ gap: 6 }}>
            <T v="caption" muted>
              {fresh.length} ta yangi
              {codes.length - fresh.length ? `, ${codes.length - fresh.length} tasi bor` : ''}
            </T>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
              {codes.slice(0, 40).map((x) => (
                <Badge key={x} label={x} tone={have.has(x) ? 'neutral' : 'primary'} />
              ))}
              {codes.length > 40 && <Badge label={`+${codes.length - 40}`} />}
            </View>
          </Card>
        )}
        <Button
          title={fresh.length ? `Qo‘shish (${fresh.length})` : 'Qo‘shish'}
          icon="add"
          loading={busy}
          disabled={!fresh.length}
          onPress={() => void save()}
        />
      </ScrollView>
    </Sheet>
  );
}

function RenameSheet({
  location,
  onClose,
  onSave,
}: {
  location: Location | null;
  onClose: () => void;
  onSave: (code: string) => Promise<void>;
}) {
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  return (
    <Sheet open={!!location} onClose={onClose} title="Polka kodi">
      <View style={{ padding: space.lg, gap: space.md }}>
        <Field
          value={code || location?.code || ''}
          onChangeText={setCode}
          autoCapitalize="characters"
          autoFocus
        />
        <Button
          title="Saqlash"
          loading={busy}
          disabled={!code.trim()}
          onPress={async () => {
            setBusy(true);
            await onSave(code.trim().toUpperCase());
            setBusy(false);
            setCode('');
          }}
        />
      </View>
    </Sheet>
  );
}
