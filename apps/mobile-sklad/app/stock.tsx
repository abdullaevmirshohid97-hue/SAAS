import Ionicons from '@expo/vector-icons/Ionicons';
import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { FlatList, RefreshControl, ScrollView, TextInput, View } from 'react-native';

import { errorMessage } from '../src/lib/api';
import { day, money, qty, unit } from '../src/lib/format';
import { useDebounced } from '../src/lib/hooks';
import { useStock, useWarehouses, type StockFilter } from '../src/lib/queries';
import { Badge, Button, Chip, Empty, ListSkeleton, T, Touch } from '../src/ui/kit';
import { ProductImage } from '../src/ui/media';
import { Header, Screen, SyncBanner } from '../src/ui/screen';
import { radius, space, useTheme } from '../src/ui/theme';

const FILTERS: Array<{ k: StockFilter; label: string }> = [
  { k: 'all', label: 'Hammasi' },
  { k: 'low', label: 'Kam qolgan' },
  { k: 'out', label: 'Tugagan' },
  { k: 'expiring', label: 'Muddati yaqin' },
];

export default function Stock() {
  const { c } = useTheme();
  const params = useLocalSearchParams<{ filter?: string }>();
  const [filter, setFilter] = useState<StockFilter>(
    FILTERS.some((f) => f.k === params.filter) ? (params.filter as StockFilter) : 'all',
  );
  const [wh, setWh] = useState<string | null>(null);
  const [q, setQ] = useState('');
  const dq = useDebounced(q.trim());
  const whs = useWarehouses();
  const s = useStock(dq, filter, wh);

  return (
    <Screen>
      <Header
        title="Qoldiq"
        subtitle={
          s.data
            ? `${s.data.totals.lines} pozitsiya${s.data.totals.value !== undefined ? ` · ${money(s.data.totals.value)} so‘m` : ''}`
            : undefined
        }
        back
      />
      <View style={{ paddingHorizontal: space.lg, gap: space.md, paddingBottom: space.sm }}>
        <View
          style={{
            flexDirection: 'row',
            alignItems: 'center',
            backgroundColor: c.surface,
            borderRadius: radius.md,
            borderWidth: 1,
            borderColor: c.border,
            paddingHorizontal: 14,
            height: 48,
          }}
        >
          <Ionicons name="search" size={20} color={c.textFaint} />
          <TextInput
            value={q}
            onChangeText={setQ}
            placeholder="Mahsulot yoki shtrix-kod"
            placeholderTextColor={c.textFaint}
            style={{ flex: 1, color: c.text, fontSize: 16, paddingHorizontal: 10 }}
          />
        </View>
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={{ gap: 8 }}
        >
          {FILTERS.map((f) => (
            <Chip
              key={f.k}
              label={f.label}
              active={filter === f.k}
              onPress={() => setFilter(f.k)}
            />
          ))}
        </ScrollView>
        {(whs.data ?? []).length > 1 && (
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={{ gap: 8 }}
          >
            <Chip
              label="Barcha omborlar"
              active={!wh}
              icon="business-outline"
              onPress={() => setWh(null)}
            />
            {(whs.data ?? []).map((w) => (
              <Chip key={w.id} label={w.name} active={wh === w.id} onPress={() => setWh(w.id)} />
            ))}
          </ScrollView>
        )}
      </View>
      <SyncBanner />
      {s.isLoading ? (
        <ListSkeleton />
      ) : s.isError ? (
        <Empty
          icon="cloud-offline-outline"
          title="Yuklanmadi"
          text={errorMessage(s.error)}
          action={<Button title="Qayta urinish" size="md" onPress={() => void s.refetch()} />}
        />
      ) : (
        <FlatList
          data={s.data?.items ?? []}
          keyExtractor={(r) => `${r.warehouse_id}:${r.product_id}`}
          contentContainerStyle={{ paddingHorizontal: space.lg, paddingBottom: 40, gap: space.sm }}
          refreshControl={
            <RefreshControl refreshing={s.isRefetching} onRefresh={() => void s.refetch()} />
          }
          ListEmptyComponent={
            <Empty
              icon="layers-outline"
              title="Bo‘sh"
              text={filter === 'all' ? 'Omborda tovar yo‘q' : 'Bu filtr bo‘yicha tovar yo‘q'}
            />
          }
          renderItem={({ item: r }) => {
            const avail = Number(r.available);
            const low = r.min_qty != null && avail <= Number(r.min_qty);
            return (
              <Touch
                onPress={() => router.push(`/product/${r.product_id}`)}
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  gap: space.md,
                  backgroundColor: c.surface,
                  borderRadius: radius.lg,
                  padding: 10,
                  borderWidth: 1,
                  borderColor: c.border,
                }}
              >
                <ProductImage image={r.image} size={56} />
                <View style={{ flex: 1, gap: 2 }}>
                  <T v="bodyStrong" numberOfLines={2}>
                    {r.product_name}
                  </T>
                  <T v="caption" muted numberOfLines={1}>
                    {r.warehouse_name}
                    {r.days_left ? ` · ~${qty(r.days_left)} kunga yetadi` : ''}
                  </T>
                  <View style={{ flexDirection: 'row', gap: 6 }}>
                    {low && <Badge label="kam" tone="warning" />}
                    {!!r.nearest_expiry && (
                      <Badge
                        label={`muddat ${day(r.nearest_expiry)}`}
                        tone="danger"
                        icon="time-outline"
                      />
                    )}
                    {Number(r.reserved) > 0 && (
                      <Badge label={`band ${qty(r.reserved)}`} tone="primary" />
                    )}
                  </View>
                </View>
                <View style={{ alignItems: 'flex-end' }}>
                  <T v="title" color={avail <= 0 ? c.danger : low ? c.warning : c.text}>
                    {qty(avail)}
                  </T>
                  <T v="caption" muted>
                    {unit(r.base_unit)}
                  </T>
                </View>
              </Touch>
            );
          }}
        />
      )}
    </Screen>
  );
}
