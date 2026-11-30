import Ionicons from '@expo/vector-icons/Ionicons';
import { Tabs } from 'expo-router';
import type { ComponentProps } from 'react';
import { StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { pendingCount, useOutbox } from '../../src/lib/outbox';
import { useSession } from '../../src/lib/session';
import { T, Touch, type IconName } from '../../src/ui/kit';
import { shadow, useTheme } from '../../src/ui/theme';

type BottomTabBarProps = Parameters<NonNullable<ComponentProps<typeof Tabs>['tabBar']>>[0];

const TABS: Record<string, { label: string; icon: IconName; active: IconName }> = {
  index: { label: 'Bosh', icon: 'home-outline', active: 'home' },
  products: { label: 'Mahsulot', icon: 'cube-outline', active: 'cube' },
  scan: { label: 'Skaner', icon: 'scan', active: 'scan' },
  docs: { label: 'Hujjatlar', icon: 'document-text-outline', active: 'document-text' },
  more: {
    label: 'Ko‘proq',
    icon: 'ellipsis-horizontal-circle-outline',
    active: 'ellipsis-horizontal-circle',
  },
};

/** Pastki menyu: o'rtada katta "Skaner" tugmasi — ombordagi eng ko'p amal. */
function TabBar({ state, navigation }: BottomTabBarProps) {
  const { c } = useTheme();
  const insets = useSafeAreaInsets();
  const jobs = useOutbox();
  const { tenant } = useSession();
  const pending = pendingCount(jobs, tenant?.slug ?? null);
  return (
    <View
      style={{
        flexDirection: 'row',
        backgroundColor: c.tabBar,
        borderTopWidth: StyleSheet.hairlineWidth,
        borderTopColor: c.border,
        paddingBottom: Math.max(insets.bottom, 8),
        paddingTop: 6,
      }}
    >
      {state.routes.map((r, i) => {
        const t = TABS[r.name];
        if (!t) return null;
        const focused = state.index === i;
        const go = () => {
          const e = navigation.emit({ type: 'tabPress', target: r.key, canPreventDefault: true });
          if (!focused && !e.defaultPrevented) navigation.navigate(r.name);
        };
        if (r.name === 'scan') {
          return (
            <View key={r.key} style={{ flex: 1, alignItems: 'center' }}>
              <Touch
                haptic
                onPress={go}
                accessibilityLabel="Skaner"
                style={{
                  marginTop: -22,
                  width: 62,
                  height: 62,
                  borderRadius: 31,
                  backgroundColor: c.primary,
                  alignItems: 'center',
                  justifyContent: 'center',
                  borderWidth: 4,
                  borderColor: c.tabBar,
                  ...shadow(c, 2),
                }}
              >
                <Ionicons name="scan" size={28} color="#fff" />
              </Touch>
              <T
                v="micro"
                color={focused ? c.primary : c.textMuted}
                style={{ marginTop: 2, letterSpacing: 0 }}
              >
                {t.label}
              </T>
            </View>
          );
        }
        return (
          <Touch
            key={r.key}
            onPress={go}
            haptic
            style={{ flex: 1, alignItems: 'center', gap: 3, paddingVertical: 4 }}
            accessibilityLabel={t.label}
          >
            <View>
              <Ionicons
                name={focused ? t.active : t.icon}
                size={24}
                color={focused ? c.primary : c.textMuted}
              />
              {r.name === 'more' && pending > 0 && (
                <View
                  style={{
                    position: 'absolute',
                    top: -3,
                    right: -8,
                    minWidth: 16,
                    height: 16,
                    borderRadius: 8,
                    backgroundColor: c.warning,
                    alignItems: 'center',
                    justifyContent: 'center',
                    paddingHorizontal: 3,
                  }}
                >
                  <T v="micro" color="#fff" style={{ fontSize: 9, letterSpacing: 0 }}>
                    {pending}
                  </T>
                </View>
              )}
            </View>
            <T v="micro" color={focused ? c.primary : c.textMuted} style={{ letterSpacing: 0 }}>
              {t.label}
            </T>
          </Touch>
        );
      })}
    </View>
  );
}

export default function TabsLayout() {
  const { c } = useTheme();
  return (
    <Tabs
      tabBar={(p) => <TabBar {...p} />}
      screenOptions={{ headerShown: false }}
      sceneContainerStyle={{ backgroundColor: c.bg }}
    >
      <Tabs.Screen name="index" />
      <Tabs.Screen name="products" />
      <Tabs.Screen name="scan" />
      <Tabs.Screen name="docs" />
      <Tabs.Screen name="more" />
    </Tabs>
  );
}
