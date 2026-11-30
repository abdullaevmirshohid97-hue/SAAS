import Ionicons from '@expo/vector-icons/Ionicons';
import { router } from 'expo-router';
import type { ReactNode } from 'react';
import { View, type StyleProp, type ViewStyle } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useOnline } from '../lib/net';
import { pendingCount, useOutbox } from '../lib/outbox';
import { useSession } from '../lib/session';
import { IconButton, T, Touch } from './kit';
import { space, useTheme } from './theme';

/** Ekran asosi: fon + xavfsiz hudud (tepa). Pastki hudud tab bar/tugmalarda. */
export function Screen({
  children,
  style,
  edges = ['top'],
}: {
  children: ReactNode;
  style?: StyleProp<ViewStyle>;
  edges?: Array<'top' | 'bottom'>;
}) {
  const { c } = useTheme();
  const insets = useSafeAreaInsets();
  return (
    <View
      style={[
        {
          flex: 1,
          backgroundColor: c.bg,
          paddingTop: edges.includes('top') ? insets.top : 0,
          paddingBottom: edges.includes('bottom') ? insets.bottom : 0,
        },
        style,
      ]}
    >
      {children}
    </View>
  );
}

/** Sarlavha: orqaga tugmasi (ixtiyoriy), nom, izoh, o'ng tomondagi amallar. */
export function Header({
  title,
  subtitle,
  back,
  right,
  large,
}: {
  title: string;
  subtitle?: string;
  back?: boolean | (() => void);
  right?: ReactNode;
  large?: boolean;
}) {
  const { c } = useTheme();
  return (
    <View
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        paddingHorizontal: back ? space.sm : space.lg,
        paddingTop: large ? space.md : space.xs,
        paddingBottom: space.sm,
        minHeight: 56,
        gap: 4,
      }}
    >
      {back && (
        <IconButton
          name="arrow-back"
          label="Orqaga"
          onPress={
            typeof back === 'function'
              ? back
              : () => (router.canGoBack() ? router.back() : router.replace('/'))
          }
        />
      )}
      <View style={{ flex: 1, paddingLeft: back ? 2 : 0 }}>
        <T v={large ? 'display' : 'title'} numberOfLines={1}>
          {title}
        </T>
        {!!subtitle && (
          <T v="caption" muted numberOfLines={1}>
            {subtitle}
          </T>
        )}
      </View>
      {right}
      <View style={{ width: back && !right ? 0 : 4, backgroundColor: c.bg }} />
    </View>
  );
}

/** Oflayn / yuborish navbati holati — ekran tepasida ixcham chiziq. */
export function SyncBanner() {
  const { c } = useTheme();
  const online = useOnline();
  const jobs = useOutbox();
  const { tenant } = useSession();
  const n = pendingCount(jobs, tenant?.slug ?? null);
  const failed = jobs.filter((j) => j.tenant === tenant?.slug && j.status === 'failed').length;
  if (online && n === 0) return null;
  const tone = failed ? c.danger : online ? c.primary : c.warning;
  const bg = failed ? c.dangerSoft : online ? c.primarySoft : c.warningSoft;
  const text = failed
    ? `${failed} ta yuborilmadi — ko‘rish`
    : !online
      ? n
        ? `Oflayn rejim · ${n} ta navbatda, internet kelganda yuboriladi`
        : 'Oflayn rejim · saqlangan ma’lumot ko‘rsatilmoqda'
      : `${n} ta yuborilmoqda…`;
  return (
    <Touch
      onPress={() => router.push('/outbox')}
      style={{
        marginHorizontal: space.lg,
        marginBottom: space.sm,
        borderRadius: 12,
        backgroundColor: bg,
        paddingHorizontal: 12,
        paddingVertical: 9,
        flexDirection: 'row',
        alignItems: 'center',
        gap: 8,
      }}
    >
      <Ionicons
        name={failed ? 'alert-circle' : online ? 'cloud-upload' : 'cloud-offline'}
        size={18}
        color={tone}
      />
      <T v="caption" color={tone} style={{ flex: 1, fontWeight: '600' }} numberOfLines={1}>
        {text}
      </T>
      <Ionicons name="chevron-forward" size={16} color={tone} />
    </Touch>
  );
}
