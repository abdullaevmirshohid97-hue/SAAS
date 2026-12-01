import Ionicons from '@expo/vector-icons/Ionicons';
import { router } from 'expo-router';
import { useState } from 'react';
import { FlatList, RefreshControl, View } from 'react-native';

import { money } from '../src/lib/format';
import { useDebounced } from '../src/lib/hooks';
import { useSupplierList } from '../src/lib/queries';
import { contractState } from '../src/lib/supplier';
import { useSession } from '../src/lib/session';
import type { Supplier } from '../src/lib/types';
import { Badge, Button, Card, Empty, Field, ListSkeleton, T } from '../src/ui/kit';
import { Header, Screen } from '../src/ui/screen';
import { radius, space, useTheme } from '../src/ui/theme';

// Yetkazib beruvchilar: kim bilan ishlaymiz, shartnomasi bormi, qancha qarzimiz bor —
// bir qarashda. Kartani bosganda to'liq anketa, shartnoma nusxalari va oldi-berdi.

export default function Suppliers() {
  const { can } = useSession();
  const [q, setQ] = useState('');
  const dq = useDebounced(q.trim(), 300);
  const list = useSupplierList(dq);
  const items = list.data?.items ?? [];
  const owed = items.reduce((s, x) => s + Math.max(0, Number(x.balance ?? 0)), 0);
  return (
    <Screen>
      <Header
        title="Yetkazib beruvchilar"
        subtitle={owed > 0 ? `Jami qarzimiz: ${money(owed)} so‘m` : 'Anketa, shartnoma, oldi-berdi'}
        back
      />
      <View style={{ paddingHorizontal: space.lg, paddingBottom: space.sm }}>
        <Field value={q} onChangeText={setQ} placeholder="Nomi, telefon yoki STIR…" />
      </View>
      {list.isLoading ? (
        <ListSkeleton rows={6} thumb={44} />
      ) : (
        <FlatList
          data={items}
          keyExtractor={(s) => s.id}
          contentContainerStyle={{
            padding: space.lg,
            paddingTop: 0,
            gap: space.sm,
            paddingBottom: 120,
          }}
          refreshControl={
            <RefreshControl refreshing={list.isRefetching} onRefresh={() => void list.refetch()} />
          }
          ListEmptyComponent={
            <Empty
              icon="storefront-outline"
              title={dq ? 'Topilmadi' : 'Yetkazib beruvchi yo‘q'}
              text={dq ? undefined : 'Tovar kimdan kelishini bilish uchun anketasini to‘ldiring.'}
            />
          }
          renderItem={({ item }) => <SupplierRow s={item} />}
        />
      )}
      {can('parties.manage') && (
        <View style={{ position: 'absolute', left: space.lg, right: space.lg, bottom: space.xl }}>
          <Button
            title="Yangi yetkazib beruvchi"
            icon="add"
            onPress={() => router.push('/supplier/edit')}
          />
        </View>
      )}
    </Screen>
  );
}

function SupplierRow({ s }: { s: Supplier }) {
  const { c } = useTheme();
  const bal = Number(s.balance ?? 0);
  const cs = contractState(s);
  return (
    <Card
      onPress={() => router.push(`/supplier/${s.id}`)}
      style={{ flexDirection: 'row', gap: space.md, alignItems: 'center' }}
    >
      <View
        style={{
          width: 44,
          height: 44,
          borderRadius: radius.md,
          backgroundColor: c.primarySoft,
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        <Ionicons name="storefront-outline" size={22} color={c.primary} />
      </View>
      <View style={{ flex: 1, gap: 2 }}>
        <T v="bodyStrong" numberOfLines={1}>
          {s.name}
        </T>
        <T v="caption" muted numberOfLines={1}>
          {[s.contact_person, s.phone, s.tax_id && `STIR ${s.tax_id}`]
            .filter(Boolean)
            .join(' · ') ||
            s.legal_name ||
            '—'}
        </T>
        {(cs || (s.file_count ?? 0) > 0) && (
          <View style={{ flexDirection: 'row', gap: 6, marginTop: 2, flexWrap: 'wrap' }}>
            {cs && <Badge label={cs.label} tone={cs.tone} icon="document-text-outline" />}
            {(s.file_count ?? 0) > 0 && (
              <Badge label={`${s.file_count} fayl`} icon="attach-outline" />
            )}
          </View>
        )}
      </View>
      {bal !== 0 && (
        <View style={{ alignItems: 'flex-end' }}>
          <T v="caption" muted>
            {bal > 0 ? 'qarzimiz' : 'avans'}
          </T>
          <T v="num" color={bal > 0 ? c.danger : c.success}>
            {money(Math.abs(bal))}
          </T>
        </View>
      )}
    </Card>
  );
}
