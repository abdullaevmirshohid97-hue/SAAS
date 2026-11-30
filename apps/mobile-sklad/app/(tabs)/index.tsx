import Ionicons from '@expo/vector-icons/Ionicons';
import { router } from 'expo-router';
import { RefreshControl, ScrollView, View } from 'react-native';

import { DOC, day, greeting, money, STATUS } from '../../src/lib/format';
import { useOnline } from '../../src/lib/net';
import { useDashboard, useDocs } from '../../src/lib/queries';
import { useSession } from '../../src/lib/session';
import { BrandGradient } from '../../src/ui/gradient';
import {
  Badge,
  Card,
  Divider,
  SectionTitle,
  Skeleton,
  T,
  Touch,
  type IconName,
} from '../../src/ui/kit';
import { Screen, SyncBanner } from '../../src/ui/screen';
import { radius, shadow, space, useTheme } from '../../src/ui/theme';

type Action = {
  key: string;
  icon: IconName;
  label: string;
  hint: string;
  perm: string;
  go: () => void;
  tone: string;
};

export default function Home() {
  const { c } = useTheme();
  const { ctx, can, tenant } = useSession();
  const online = useOnline();
  const dash = useDashboard(can('dashboard.view') && online);
  const recent = useDocs('all');
  const d = dash.data;

  const actions: Action[] = [
    {
      key: 'receipt',
      icon: 'arrow-down-circle',
      label: 'Kirim',
      hint: 'Tovar qabul qilish',
      perm: 'docs.receipt',
      tone: c.success,
      go: () => router.push({ pathname: '/doc/new', params: { type: 'receipt' } }),
    },
    {
      key: 'count',
      icon: 'clipboard',
      label: 'Inventarizatsiya',
      hint: 'Sanab chiqish',
      perm: 'docs.count',
      tone: c.primary,
      go: () => router.push({ pathname: '/doc/new', params: { type: 'count' } }),
    },
    {
      key: 'transfer',
      icon: 'swap-horizontal',
      label: 'Ko‘chirish',
      hint: 'Omborlar orasida',
      perm: 'docs.transfer',
      tone: '#7C3AED',
      go: () => router.push({ pathname: '/doc/new', params: { type: 'transfer' } }),
    },
    {
      key: 'issue',
      icon: 'arrow-up-circle',
      label: 'Chiqim',
      hint: 'Hisobdan chiqarish',
      perm: 'docs.issue',
      tone: c.danger,
      go: () => router.push({ pathname: '/doc/new', params: { type: 'issue' } }),
    },
    {
      key: 'product',
      icon: 'add-circle',
      label: 'Mahsulot',
      hint: 'Yangi + surat',
      perm: 'products.manage',
      tone: '#0891B2',
      go: () => router.push('/product/edit'),
    },
    {
      key: 'stock',
      icon: 'layers',
      label: 'Qoldiq',
      hint: 'Ombordagi tovar',
      perm: 'stock.view',
      tone: '#CA8A04',
      go: () => router.push('/stock'),
    },
  ];
  const visible = actions.filter((a) => can(a.perm));
  const name = ctx?.user.full_name?.split(' ')[0];

  return (
    <Screen>
      <ScrollView
        contentContainerStyle={{ paddingBottom: 32 }}
        refreshControl={
          <RefreshControl
            refreshing={dash.isRefetching || recent.isRefetching}
            onRefresh={() => {
              void dash.refetch();
              void recent.refetch();
            }}
          />
        }
      >
        <View style={{ padding: space.lg, paddingBottom: space.sm }}>
          <BrandGradient style={{ borderRadius: radius.xl, padding: space.xl, ...shadow(c, 2) }}>
            <View
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                justifyContent: 'space-between',
              }}
            >
              <T v="caption" color="rgba(255,255,255,0.8)">
                {greeting()}
                {name ? `, ${name}` : ''}
              </T>
              <View
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  gap: 6,
                  backgroundColor: 'rgba(255,255,255,0.16)',
                  borderRadius: 999,
                  paddingHorizontal: 10,
                  paddingVertical: 4,
                }}
              >
                <View
                  style={{
                    width: 7,
                    height: 7,
                    borderRadius: 4,
                    backgroundColor: online ? '#4ADE80' : '#FBBF24',
                  }}
                />
                <T v="micro" color="#fff" style={{ letterSpacing: 0 }}>
                  {online ? 'Onlayn' : 'Oflayn'}
                </T>
              </View>
            </View>
            <T v="title" color="#fff" style={{ marginTop: 6 }} numberOfLines={1}>
              {tenant?.name}
            </T>
            <T v="caption" color="rgba(255,255,255,0.75)">
              {ctx?.role_name}
            </T>
            {can('dashboard.view') && (
              <View style={{ flexDirection: 'row', marginTop: space.lg, gap: space.xl }}>
                <View>
                  <T v="micro" color="rgba(255,255,255,0.7)" style={{ textTransform: 'uppercase' }}>
                    Bugungi savdo
                  </T>
                  {d ? (
                    <T v="title" color="#fff">
                      {money(d.today.revenue)}
                    </T>
                  ) : (
                    <Skeleton w={110} h={24} style={{ marginTop: 4, opacity: 0.35 }} />
                  )}
                </View>
                <View>
                  <T v="micro" color="rgba(255,255,255,0.7)" style={{ textTransform: 'uppercase' }}>
                    Chek / hujjat
                  </T>
                  <T v="title" color="#fff">
                    {d ? d.today.count : '—'}
                  </T>
                </View>
              </View>
            )}
          </BrandGradient>
        </View>

        <SyncBanner />

        {can('dashboard.view') && (
          <View
            style={{
              flexDirection: 'row',
              flexWrap: 'wrap',
              gap: space.md,
              paddingHorizontal: space.lg,
            }}
          >
            <Kpi
              icon="trending-down"
              tone={c.warning}
              label="Kam qolgan"
              value={d?.stock.low}
              onPress={() => router.push({ pathname: '/stock', params: { filter: 'low' } })}
            />
            <Kpi
              icon="time"
              tone={c.danger}
              label="Muddati yaqin"
              value={d?.stock.expiring}
              onPress={() => router.push({ pathname: '/stock', params: { filter: 'expiring' } })}
            />
            <Kpi
              icon="document"
              tone={c.primary}
              label="Qoralamalar"
              value={d?.pending.drafts}
              onPress={() => router.push('/docs')}
            />
            <Kpi
              icon="cube"
              tone={c.success}
              label="Pozitsiya"
              value={d?.stock.skus}
              onPress={() => router.push('/stock')}
            />
          </View>
        )}

        <View style={{ paddingHorizontal: space.lg }}>
          <SectionTitle title="Tezkor amallar" />
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.md }}>
            {visible.map((a, i) => (
              <Touch
                key={a.key}
                haptic
                onPress={a.go}
                style={{
                  width: i === 0 && a.key === 'receipt' ? '100%' : '48%',
                  flexGrow: 1,
                  backgroundColor: i === 0 && a.key === 'receipt' ? c.success : c.surface,
                  borderRadius: radius.lg,
                  padding: space.lg,
                  flexDirection: i === 0 && a.key === 'receipt' ? 'row' : 'column',
                  alignItems: i === 0 && a.key === 'receipt' ? 'center' : 'flex-start',
                  gap: space.md,
                  borderWidth: i === 0 && a.key === 'receipt' ? 0 : 1,
                  borderColor: c.border,
                  ...shadow(c, 1),
                }}
              >
                {i === 0 && a.key === 'receipt' ? (
                  <>
                    <View
                      style={{
                        width: 52,
                        height: 52,
                        borderRadius: 16,
                        backgroundColor: 'rgba(255,255,255,0.2)',
                        alignItems: 'center',
                        justifyContent: 'center',
                      }}
                    >
                      <Ionicons name="arrow-down" size={28} color="#fff" />
                    </View>
                    <View style={{ flex: 1 }}>
                      <T v="heading" color="#fff">
                        Kirim qilish
                      </T>
                      <T v="caption" color="rgba(255,255,255,0.85)">
                        Skanerlang — tovar surati bilan tekshiring
                      </T>
                    </View>
                    <Ionicons name="chevron-forward" size={22} color="#fff" />
                  </>
                ) : (
                  <>
                    <View
                      style={{
                        width: 40,
                        height: 40,
                        borderRadius: 12,
                        backgroundColor: `${a.tone}1F`,
                        alignItems: 'center',
                        justifyContent: 'center',
                      }}
                    >
                      <Ionicons name={a.icon} size={22} color={a.tone} />
                    </View>
                    <View>
                      <T v="bodyStrong">{a.label}</T>
                      <T v="caption" muted>
                        {a.hint}
                      </T>
                    </View>
                  </>
                )}
              </Touch>
            ))}
          </View>

          {can('docs.view') && (
            <>
              <SectionTitle
                title="So‘nggi hujjatlar"
                right={
                  <Touch onPress={() => router.push('/docs')} hitSlop={8}>
                    <T v="caption" color={c.primary} style={{ fontWeight: '600' }}>
                      Hammasi
                    </T>
                  </Touch>
                }
              />
              <Card padded={false}>
                {recent.isLoading ? (
                  <View style={{ padding: space.lg, gap: 12 }}>
                    <Skeleton h={16} w="60%" />
                    <Skeleton h={16} w="80%" />
                    <Skeleton h={16} w="50%" />
                  </View>
                ) : (
                  (recent.data?.pages[0]?.items ?? []).slice(0, 5).map((doc, i) => (
                    <View key={doc.id}>
                      {i > 0 && <Divider inset={60} />}
                      <Touch
                        onPress={() => router.push(`/doc/${doc.id}`)}
                        style={{
                          flexDirection: 'row',
                          alignItems: 'center',
                          gap: space.md,
                          padding: space.md,
                          paddingHorizontal: space.lg,
                        }}
                      >
                        <Ionicons
                          name={DOC[doc.doc_type]?.icon ?? 'document'}
                          size={28}
                          color={c.textMuted}
                        />
                        <View style={{ flex: 1 }}>
                          <T v="bodyStrong" numberOfLines={1}>
                            {DOC[doc.doc_type]?.short} {doc.number}
                          </T>
                          <T v="caption" muted numberOfLines={1}>
                            {day(doc.doc_date)} · {doc.supplier_name ?? doc.warehouse_name} ·{' '}
                            {doc.line_count} qator
                          </T>
                        </View>
                        <Badge
                          label={STATUS[doc.status]?.label ?? doc.status}
                          tone={STATUS[doc.status]?.tone}
                        />
                      </Touch>
                    </View>
                  ))
                )}
                {!recent.isLoading && !(recent.data?.pages[0]?.items ?? []).length && (
                  <T muted style={{ padding: space.lg }}>
                    Hali hujjat yo‘q
                  </T>
                )}
              </Card>
            </>
          )}
        </View>
      </ScrollView>
    </Screen>
  );
}

function Kpi({
  icon,
  tone,
  label,
  value,
  onPress,
}: {
  icon: IconName;
  tone: string;
  label: string;
  value: number | undefined;
  onPress: () => void;
}) {
  const { c } = useTheme();
  return (
    <Touch
      onPress={onPress}
      style={{
        width: '47%',
        flexGrow: 1,
        backgroundColor: c.surface,
        borderRadius: radius.lg,
        padding: space.md,
        borderWidth: 1,
        borderColor: c.border,
        flexDirection: 'row',
        alignItems: 'center',
        gap: space.md,
      }}
    >
      <View
        style={{
          width: 36,
          height: 36,
          borderRadius: 10,
          backgroundColor: `${tone}1A`,
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        <Ionicons name={icon} size={19} color={tone} />
      </View>
      <View style={{ flex: 1 }}>
        {value === undefined ? <Skeleton w={36} h={20} /> : <T v="title">{value}</T>}
        <T v="caption" muted numberOfLines={1}>
          {label}
        </T>
      </View>
    </Touch>
  );
}
