import Ionicons from '@expo/vector-icons/Ionicons';
import { router } from 'expo-router';
import { useMemo, useState } from 'react';
import { ActivityIndicator, FlatList, RefreshControl, ScrollView, View } from 'react-native';

import { errorMessage } from '../../src/lib/api';
import { ago, day, DOC, money, STATUS } from '../../src/lib/format';
import { useOutbox, type DocJob } from '../../src/lib/outbox';
import { useDocs, type DocFilter } from '../../src/lib/queries';
import { useSession } from '../../src/lib/session';
import type { DocListItem, DocType } from '../../src/lib/types';
import { Badge, Button, Chip, Empty, ListSkeleton, T, Touch } from '../../src/ui/kit';
import { Header, Screen, SyncBanner } from '../../src/ui/screen';
import { ActionSheet } from '../../src/ui/sheet';
import { radius, shadow, space, useTheme } from '../../src/ui/theme';

const FILTERS: Array<{ k: DocFilter; label: string }> = [
  { k: 'all', label: 'Hammasi' },
  { k: 'receipt', label: 'Kirim' },
  { k: 'issue', label: 'Chiqim' },
  { k: 'transfer', label: 'Ko‘chirish' },
  { k: 'count', label: 'Inventarizatsiya' },
];

const NEW: Array<{ type: DocType; perm: string; hint: string }> = [
  { type: 'receipt', perm: 'docs.receipt', hint: 'Yetkazib beruvchidan tovar' },
  { type: 'count', perm: 'docs.count', hint: 'Ombordagi tovarni sanash' },
  { type: 'transfer', perm: 'docs.transfer', hint: 'Bir ombordan boshqasiga' },
  { type: 'issue', perm: 'docs.issue', hint: 'Yaroqsiz, ichki ehtiyoj va h.k.' },
];

export default function Docs() {
  const { c } = useTheme();
  const { can, tenant } = useSession();
  const [filter, setFilter] = useState<DocFilter>('all');
  const [newOpen, setNewOpen] = useState(false);
  const list = useDocs(filter);
  const items = useMemo(() => list.data?.pages.flatMap((p) => p.items) ?? [], [list.data]);
  const jobs = useOutbox();
  const queued = jobs.filter(
    (j): j is DocJob =>
      j.kind === 'document' &&
      j.tenant === tenant?.slug &&
      (filter === 'all' || j.summary.doc_type === filter),
  );
  const creatable = NEW.filter((n) => can(n.perm));

  return (
    <Screen>
      <Header
        title="Hujjatlar"
        subtitle={list.data ? `${list.data.pages[0]?.total ?? 0} ta` : undefined}
        large
      />
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={{ gap: 8, paddingHorizontal: space.lg, paddingBottom: space.md }}
        style={{ flexGrow: 0 }}
      >
        {FILTERS.map((f) => (
          <Chip key={f.k} label={f.label} active={filter === f.k} onPress={() => setFilter(f.k)} />
        ))}
      </ScrollView>
      <SyncBanner />
      {list.isLoading && !queued.length ? (
        <ListSkeleton thumb={44} />
      ) : (
        <FlatList
          data={list.isError ? [] : items}
          keyExtractor={(d) => d.id}
          contentContainerStyle={{ paddingHorizontal: space.lg, paddingBottom: 110, gap: space.sm }}
          ListHeaderComponent={
            queued.length ? (
              <View style={{ gap: space.sm, marginBottom: space.sm }}>
                {queued.map((j) => (
                  <Touch
                    key={j.id}
                    onPress={() => router.push('/outbox')}
                    style={{
                      flexDirection: 'row',
                      alignItems: 'center',
                      gap: space.md,
                      backgroundColor: j.status === 'failed' ? c.dangerSoft : c.warningSoft,
                      borderRadius: radius.lg,
                      padding: space.md,
                    }}
                  >
                    <Ionicons
                      name={j.status === 'failed' ? 'alert-circle' : 'cloud-upload-outline'}
                      size={26}
                      color={j.status === 'failed' ? c.danger : c.warning}
                    />
                    <View style={{ flex: 1 }}>
                      <T v="bodyStrong" numberOfLines={1}>
                        {j.summary.title}
                      </T>
                      <T v="caption" muted numberOfLines={1}>
                        {j.status === 'failed'
                          ? (j.error ?? 'Xato')
                          : `Navbatda · ${ago(j.createdAt)} · ${j.summary.lines} qator`}
                      </T>
                    </View>
                    <T v="num">{money(j.summary.total)}</T>
                  </Touch>
                ))}
              </View>
            ) : null
          }
          renderItem={({ item }) => <DocRow d={item} />}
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
            list.isError ? (
              <Empty
                icon="cloud-offline-outline"
                title="Ro‘yxat yuklanmadi"
                text={errorMessage(list.error)}
                action={
                  <Button title="Qayta urinish" size="md" onPress={() => void list.refetch()} />
                }
              />
            ) : queued.length ? null : (
              <Empty
                icon="document-text-outline"
                title="Hujjat yo‘q"
                text="Kirim, inventarizatsiya yoki ko‘chirish yarating"
              />
            )
          }
        />
      )}
      {creatable.length > 0 && (
        <Touch
          haptic
          onPress={() => setNewOpen(true)}
          accessibilityLabel="Yangi hujjat"
          style={{
            position: 'absolute',
            right: 20,
            bottom: 24,
            height: 56,
            borderRadius: 28,
            paddingHorizontal: 22,
            backgroundColor: c.primary,
            flexDirection: 'row',
            alignItems: 'center',
            gap: 8,
            ...shadow(c, 3),
          }}
        >
          <Ionicons name="add" size={26} color="#fff" />
          <T v="bodyStrong" color="#fff">
            Yangi
          </T>
        </Touch>
      )}
      <ActionSheet
        open={newOpen}
        onClose={() => setNewOpen(false)}
        title="Yangi hujjat"
        actions={creatable.map((n) => ({
          icon: DOC[n.type].icon,
          label: DOC[n.type].label,
          hint: n.hint,
          onPress: () => router.push({ pathname: '/doc/new', params: { type: n.type } }),
        }))}
      />
    </Screen>
  );
}

function DocRow({ d }: { d: DocListItem }) {
  const { c } = useTheme();
  const meta = DOC[d.doc_type];
  const tone = {
    primary: c.primary,
    success: c.success,
    warning: c.warning,
    danger: c.danger,
    neutral: c.textMuted,
  }[meta?.tone ?? 'neutral'];
  const priced = !['count', 'transfer'].includes(d.doc_type);
  return (
    <Touch
      onPress={() => router.push(`/doc/${d.id}`)}
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        gap: space.md,
        backgroundColor: c.surface,
        borderRadius: radius.lg,
        padding: space.md,
        borderWidth: 1,
        borderColor: c.border,
      }}
    >
      <View
        style={{
          width: 44,
          height: 44,
          borderRadius: 12,
          backgroundColor: `${tone}1A`,
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        <Ionicons name={meta?.icon ?? 'document'} size={22} color={tone} />
      </View>
      <View style={{ flex: 1, gap: 2 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          <T v="bodyStrong" numberOfLines={1} style={{ flexShrink: 1 }}>
            {d.number}
          </T>
          <Badge label={STATUS[d.status]?.label ?? d.status} tone={STATUS[d.status]?.tone} />
        </View>
        <T v="caption" muted numberOfLines={1}>
          {meta?.short} · {day(d.doc_date)} ·{' '}
          {d.supplier_name ?? d.to_warehouse_name ?? d.warehouse_name}
        </T>
      </View>
      <View style={{ alignItems: 'flex-end' }}>
        {priced && <T v="num">{money(d.total)}</T>}
        <T v="caption" faint>
          {d.line_count} qator
        </T>
      </View>
    </Touch>
  );
}
