import Ionicons from '@expo/vector-icons/Ionicons';
import { useQuery } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { FlatList, RefreshControl, View } from 'react-native';

import { errorMessage } from '../src/lib/api';
import { fetchCompanies, useSession } from '../src/lib/session';
import type { Company } from '../src/lib/types';
import { Button, Card, Empty, ListSkeleton, T, Touch } from '../src/ui/kit';
import { Header, Screen } from '../src/ui/screen';
import { radius, space, useTheme } from '../src/ui/theme';

// Bitta kompaniya bo'lsa — birinchi kirishda avtomatik ochiladi (bir marta, ilova sessiyasida).
let autoOpenedFor: string | null = null;

const ROLE: Record<string, string> = {
  warehouse_owner: 'Ega',
  warehouse_admin: 'Administrator',
  warehouse_manager: 'Menejer',
  warehouse_operator: 'Operator',
  warehouse_viewer: 'Kuzatuvchi',
};

export default function Companies() {
  const { c } = useTheme();
  const { selectTenant, signOut, email, error } = useSession();
  const [opening, setOpening] = useState<string | null>(null);
  const q = useQuery({ queryKey: ['companies', email], queryFn: fetchCompanies });

  const open = async (co: Company) => {
    setOpening(co.id);
    try {
      await selectTenant(co);
    } finally {
      setOpening(null);
    }
  };

  useEffect(() => {
    const list = q.data ?? [];
    if (autoOpenedFor !== email && !error && list.length === 1) {
      autoOpenedFor = email;
      void open(list[0]!);
    }
  }, [q.data, error, email]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <Screen edges={['top', 'bottom']}>
      <Header
        title="Kompaniya"
        subtitle={email ?? undefined}
        large
        right={<Button title="Chiqish" variant="ghost" size="md" onPress={() => void signOut()} />}
      />
      {!!error && (
        <T
          v="caption"
          color={c.danger}
          style={{ paddingHorizontal: space.lg, marginBottom: space.sm }}
        >
          {error}
        </T>
      )}
      {q.isLoading ? (
        <ListSkeleton rows={3} />
      ) : q.isError ? (
        <Empty
          icon="cloud-offline-outline"
          title="Ro‘yxat olinmadi"
          text={errorMessage(q.error)}
          action={<Button title="Qayta urinish" size="md" onPress={() => void q.refetch()} />}
        />
      ) : (
        <FlatList
          data={q.data ?? []}
          keyExtractor={(x) => x.id}
          contentContainerStyle={{ padding: space.lg, gap: space.md }}
          refreshControl={
            <RefreshControl refreshing={q.isRefetching} onRefresh={() => void q.refetch()} />
          }
          ListEmptyComponent={
            <Empty
              icon="business-outline"
              title="Kompaniya topilmadi"
              text="Siz hali hech bir omborga a’zo emassiz. Rahbaringiz sizni Sozlamalar → Xodimlar bo‘limida shu email bilan qo‘shishi kerak."
            />
          }
          renderItem={({ item }) => (
            <Card padded={false} onPress={() => void open(item)}>
              <View
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  padding: space.lg,
                  gap: space.md,
                }}
              >
                <View
                  style={{
                    width: 48,
                    height: 48,
                    borderRadius: radius.md,
                    backgroundColor: c.primarySoft,
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                >
                  <T v="title" color={c.primary}>
                    {item.name.slice(0, 1).toUpperCase()}
                  </T>
                </View>
                <View style={{ flex: 1 }}>
                  <T v="heading" numberOfLines={1}>
                    {item.name}
                  </T>
                  <T v="caption" muted>
                    {ROLE[item.role] ?? item.role} · {item.slug}
                  </T>
                </View>
                {opening === item.id ? (
                  <T v="caption" muted>
                    Ochilmoqda…
                  </T>
                ) : (
                  <Ionicons name="chevron-forward" size={20} color={c.textFaint} />
                )}
              </View>
            </Card>
          )}
        />
      )}
      <Touch onPress={() => void q.refetch()} style={{ alignSelf: 'center', padding: space.lg }}>
        <T v="caption" faint>
          Ro‘yxatni yangilash
        </T>
      </Touch>
    </Screen>
  );
}
