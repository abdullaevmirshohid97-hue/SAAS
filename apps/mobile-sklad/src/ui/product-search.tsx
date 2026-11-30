import Ionicons from '@expo/vector-icons/Ionicons';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { ActivityIndicator, FlatList, TextInput, View } from 'react-native';

import { http, isNetworkError } from '../lib/api';
import { searchLocal } from '../lib/catalog';
import { useDebounced } from '../lib/hooks';
import { useSession } from '../lib/session';
import type { Paged, Product } from '../lib/types';
import { T } from './kit';
import { ProductRow } from './product-row';
import { Sheet } from './sheet';
import { radius, space, useTheme } from './theme';

/** Mahsulot qidirish paneli (nom/SKU/shtrix-kod) — internet bo'lmasa telefondagi katalogdan. */
export function ProductSearchSheet({
  open,
  onClose,
  onPick,
  warehouseId,
}: {
  open: boolean;
  onClose: () => void;
  onPick: (p: Product) => void;
  warehouseId?: string | null;
}) {
  const { c } = useTheme();
  const { tenant } = useSession();
  const [q, setQ] = useState('');
  const dq = useDebounced(q.trim(), 250);
  const r = useQuery({
    queryKey: ['psearch', tenant?.slug, dq, warehouseId],
    queryFn: async () => {
      try {
        const x = await http.get<Paged<Product>>('/products', {
          q: dq || undefined,
          warehouse_id: warehouseId ?? undefined,
          limit: 40,
        });
        return { items: x.items, offline: false };
      } catch (e) {
        if (!isNetworkError(e)) throw e;
        return { items: searchLocal(dq, 'all', 60), offline: true };
      }
    },
    enabled: open,
  });
  return (
    <Sheet open={open} onClose={onClose} title="Mahsulot tanlash" full>
      <View style={{ paddingHorizontal: space.lg, paddingBottom: space.sm }}>
        <View
          style={{
            flexDirection: 'row',
            alignItems: 'center',
            backgroundColor: c.surfaceAlt,
            borderRadius: radius.md,
            paddingHorizontal: 12,
            height: 48,
          }}
        >
          <Ionicons name="search" size={20} color={c.textFaint} />
          <TextInput
            value={q}
            onChangeText={setQ}
            autoFocus
            placeholder="Nomi, SKU yoki shtrix-kod"
            placeholderTextColor={c.textFaint}
            style={{ flex: 1, color: c.text, fontSize: 16, paddingHorizontal: 10 }}
            autoCorrect={false}
          />
          {r.isFetching && <ActivityIndicator size="small" color={c.primary} />}
        </View>
        {r.data?.offline && (
          <T v="caption" color={c.warning} style={{ marginTop: 6 }}>
            Oflayn: telefondagi katalogdan
          </T>
        )}
      </View>
      <FlatList
        style={{ flex: 1 }}
        data={r.data?.items ?? []}
        keyExtractor={(p) => p.id}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{
          paddingHorizontal: space.lg,
          paddingBottom: space.xxl,
          gap: space.sm,
        }}
        renderItem={({ item }) => (
          <ProductRow
            p={item}
            onPress={() => {
              onPick(item);
              setQ('');
            }}
          />
        )}
        ListEmptyComponent={
          !r.isFetching ? (
            <T muted center style={{ padding: space.xxl }}>
              {dq ? 'Topilmadi' : 'Qidirish uchun yozing'}
            </T>
          ) : null
        }
      />
    </Sheet>
  );
}
