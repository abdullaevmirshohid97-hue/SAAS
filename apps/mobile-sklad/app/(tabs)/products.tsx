import Ionicons from '@expo/vector-icons/Ionicons';
import { router } from 'expo-router';
import { useMemo, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  RefreshControl,
  ScrollView,
  TextInput,
  View,
} from 'react-native';

import { errorMessage } from '../../src/lib/api';
import { useDebounced } from '../../src/lib/hooks';
import { useProducts, type ProductFilter } from '../../src/lib/queries';
import { useSession } from '../../src/lib/session';
import { Button, Chip, Empty, IconButton, ListSkeleton, Touch } from '../../src/ui/kit';
import { ProductRow } from '../../src/ui/product-row';
import { Header, Screen, SyncBanner } from '../../src/ui/screen';
import { radius, shadow, space, useTheme } from '../../src/ui/theme';

const FILTERS: Array<{ k: ProductFilter; label: string }> = [
  { k: 'all', label: 'Hammasi' },
  { k: 'low', label: 'Kam qolgan' },
  { k: 'zero', label: 'Tugagan' },
  { k: 'nophoto', label: 'Suratsiz' },
];

export default function Products() {
  const { c } = useTheme();
  const { can } = useSession();
  const [q, setQ] = useState('');
  const [filter, setFilter] = useState<ProductFilter>('all');
  const dq = useDebounced(q.trim());
  const list = useProducts(dq, filter);
  const items = useMemo(() => list.data?.pages.flatMap((p) => p.items) ?? [], [list.data]);
  const offline = list.data?.pages[0]?.offline;
  const total = list.data?.pages[0]?.total ?? 0;

  return (
    <Screen>
      <Header
        title="Mahsulotlar"
        subtitle={list.data ? `${total} ta${offline ? ' · oflayn katalog' : ''}` : undefined}
        large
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
            paddingLeft: 14,
            height: 50,
          }}
        >
          <Ionicons name="search" size={20} color={c.textFaint} />
          <TextInput
            value={q}
            onChangeText={setQ}
            placeholder="Nomi, SKU yoki shtrix-kod"
            placeholderTextColor={c.textFaint}
            style={{ flex: 1, color: c.text, fontSize: 16, paddingHorizontal: 10 }}
            returnKeyType="search"
            autoCorrect={false}
          />
          {!!q && (
            <IconButton
              name="close-circle"
              label="Tozalash"
              color={c.textFaint}
              onPress={() => setQ('')}
            />
          )}
          <IconButton
            name="barcode-outline"
            label="Skanerlab qidirish"
            color={c.primary}
            onPress={() => router.push({ pathname: '/scanner', params: { mode: 'search' } })}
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
      </View>
      <SyncBanner />
      {list.isLoading ? (
        <ListSkeleton />
      ) : list.isError ? (
        <Empty
          icon="cloud-offline-outline"
          title="Yuklanmadi"
          text={errorMessage(list.error)}
          action={<Button title="Qayta urinish" size="md" onPress={() => void list.refetch()} />}
        />
      ) : (
        <FlatList
          data={items}
          keyExtractor={(p) => p.id}
          renderItem={({ item }) => <ProductRow p={item} />}
          contentContainerStyle={{ paddingHorizontal: space.lg, paddingBottom: 110, gap: space.sm }}
          onEndReached={() =>
            list.hasNextPage && !list.isFetchingNextPage && void list.fetchNextPage()
          }
          onEndReachedThreshold={0.5}
          refreshControl={
            <RefreshControl
              refreshing={list.isRefetching && !list.isFetchingNextPage}
              onRefresh={() => void list.refetch()}
            />
          }
          ListFooterComponent={
            list.isFetchingNextPage ? (
              <ActivityIndicator style={{ margin: 16 }} color={c.primary} />
            ) : null
          }
          ListEmptyComponent={
            <Empty
              icon={dq ? 'search-outline' : 'cube-outline'}
              title={dq ? 'Topilmadi' : 'Mahsulot yo‘q'}
              text={
                dq
                  ? `"${dq}" bo‘yicha mahsulot yo‘q`
                  : 'Birinchi mahsulotni qo‘shing — surati bilan'
              }
              action={
                can('products.manage') ? (
                  <Button
                    title="Mahsulot qo‘shish"
                    icon="add"
                    size="md"
                    onPress={() =>
                      router.push({
                        pathname: '/product/edit',
                        params: dq && /^\d{6,}$/.test(dq) ? { barcode: dq } : { name: dq },
                      })
                    }
                  />
                ) : undefined
              }
            />
          }
          removeClippedSubviews
          windowSize={9}
        />
      )}
      {can('products.manage') && (
        <Touch
          haptic
          onPress={() => router.push('/product/edit')}
          accessibilityLabel="Yangi mahsulot"
          style={{
            position: 'absolute',
            right: 20,
            bottom: 24,
            width: 58,
            height: 58,
            borderRadius: 29,
            backgroundColor: c.primary,
            alignItems: 'center',
            justifyContent: 'center',
            ...shadow(c, 3),
          }}
        >
          <Ionicons name="add" size={30} color="#fff" />
        </Touch>
      )}
    </Screen>
  );
}
