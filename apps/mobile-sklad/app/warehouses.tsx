import Ionicons from '@expo/vector-icons/Ionicons';
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { FlatList, RefreshControl, View } from 'react-native';

import { qty } from '../src/lib/format';
import { useAllWarehouses } from '../src/lib/queries';
import { useSession } from '../src/lib/session';
import type { Warehouse } from '../src/lib/types';
import { Badge, Button, Card, Empty, ListSkeleton, T } from '../src/ui/kit';
import { Header, Screen } from '../src/ui/screen';
import { radius, space, useTheme } from '../src/ui/theme';
import { WAREHOUSE_KIND, WarehouseSheet } from '../src/ui/warehouse-sheet';

// Omborlar: ro'yxat, yangi ombor (nomi yetarli — kod o'zi yasaladi) va har birining
// polkalari (warehouse/[id]). Ombor bo'lmasa kirim boshlanmaydi — shuning uchun bu
// ekran kirim muharriridan ham ochiladi (?create=1).

export default function Warehouses() {
  const { can } = useSession();
  const params = useLocalSearchParams<{ create?: string }>();
  const list = useAllWarehouses();
  const [createOpen, setCreateOpen] = useState(false);
  const manage = can('warehouses.manage');

  useEffect(() => {
    if (params.create === '1' && manage) setCreateOpen(true);
  }, [params.create, manage]);

  const items = list.data ?? [];
  return (
    <Screen>
      <Header
        title="Omborlar va polkalar"
        subtitle="Tovar qayerda turadi: ombor → polka (A1, A2 …)"
        back
      />
      {list.isLoading ? (
        <ListSkeleton rows={4} thumb={48} />
      ) : (
        <FlatList
          data={items}
          keyExtractor={(w) => w.id}
          contentContainerStyle={{ padding: space.lg, gap: space.sm, paddingBottom: 120 }}
          refreshControl={
            <RefreshControl refreshing={list.isRefetching} onRefresh={() => void list.refetch()} />
          }
          ListEmptyComponent={
            <Empty
              icon="business-outline"
              title="Ombor yo‘q"
              text={
                manage
                  ? 'Birinchi omboringizni yarating — masalan, “Asosiy ombor”.'
                  : 'Ombor yaratish uchun administratorga murojaat qiling.'
              }
            />
          }
          renderItem={({ item: w }) => <WarehouseRow w={w} />}
        />
      )}
      {manage && (
        <View style={{ position: 'absolute', left: space.lg, right: space.lg, bottom: space.xl }}>
          <Button title="Yangi ombor" icon="add" onPress={() => setCreateOpen(true)} />
        </View>
      )}
      <WarehouseSheet
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        onSaved={(w) => {
          setCreateOpen(false);
          router.push(`/warehouse/${w.id}`);
        }}
      />
    </Screen>
  );
}

function WarehouseRow({ w }: { w: Warehouse }) {
  const { c } = useTheme();
  const k = WAREHOUSE_KIND[w.kind] ?? WAREHOUSE_KIND.main!;
  return (
    <Card
      onPress={() => router.push(`/warehouse/${w.id}`)}
      style={{ flexDirection: 'row', gap: space.md, alignItems: 'center' }}
    >
      <View
        style={{
          width: 46,
          height: 46,
          borderRadius: radius.md,
          backgroundColor: w.is_active ? c.primarySoft : c.surfaceAlt,
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        <Ionicons name={k.icon} size={22} color={w.is_active ? c.primary : c.textFaint} />
      </View>
      <View style={{ flex: 1, gap: 2 }}>
        <T v="bodyStrong" numberOfLines={1}>
          {w.name}
        </T>
        <T v="caption" muted numberOfLines={1}>
          {w.code} · {k.label}
        </T>
        <View style={{ flexDirection: 'row', gap: 6, marginTop: 2, flexWrap: 'wrap' }}>
          <Badge label={`${w.location_count ?? 0} polka`} icon="grid-outline" />
          <Badge label={`${qty(w.sku_count ?? 0)} xil tovar`} icon="cube-outline" />
          {!w.is_active && <Badge label="arxivda" tone="danger" />}
        </View>
      </View>
      <Ionicons name="chevron-forward" size={18} color={c.textFaint} />
    </Card>
  );
}
