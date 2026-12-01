import Ionicons from '@expo/vector-icons/Ionicons';
import { useEffect, useRef, type ReactNode } from 'react';
import {
  Animated,
  Dimensions,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { T, Touch, type IconName } from './kit';
import { radius, useTheme } from './theme';

/** Pastdan chiquvchi panel (tanlovlar, tezkor amallar). Fon bosilsa yopiladi. */
export function Sheet({
  open,
  onClose,
  title,
  children,
  full,
}: {
  open: boolean;
  onClose: () => void;
  title?: string;
  children: ReactNode;
  full?: boolean;
}) {
  const { c } = useTheme();
  const insets = useSafeAreaInsets();
  const y = useRef(new Animated.Value(600)).current;
  useEffect(() => {
    if (open) {
      y.setValue(600);
      Animated.spring(y, { toValue: 0, useNativeDriver: true, speed: 16, bounciness: 2 }).start();
    }
  }, [open, y]);
  const maxH = Dimensions.get('window').height * (full ? 0.92 : 0.8);
  // Klaviatura: Android'da Modal oynasi `adjustResize` bilan kichrayadi — panel klaviatura
  // ustiga chiqadi. `statusBarTranslucent` QO'YILMAYDI: u oynani LAYOUT_FULLSCREEN qiladi va
  // resize ishlamay qoladi (maydon va tugma klaviatura ostida qolardi). Joy yetmasa panel
  // qisqaradi (flexShrink), ichidagi ro'yxat esa aylantiriladi.
  return (
    <Modal visible={open} transparent animationType="fade" onRequestClose={onClose}>
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        style={{ flex: 1 }}
      >
        <Pressable style={{ flex: 1, backgroundColor: c.overlay }} onPress={onClose} />
        <Animated.View
          style={{
            transform: [{ translateY: y }],
            backgroundColor: c.surface,
            borderTopLeftRadius: radius.xl,
            borderTopRightRadius: radius.xl,
            maxHeight: maxH,
            height: full ? maxH : undefined,
            flexShrink: 1,
            paddingBottom: (Platform.OS === 'ios' ? insets.bottom : 0) + 12,
          }}
        >
          <View style={{ alignItems: 'center', paddingTop: 8 }}>
            <View
              style={{ width: 40, height: 5, borderRadius: 3, backgroundColor: c.borderStrong }}
            />
          </View>
          {!!title && (
            <View
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                paddingHorizontal: 20,
                paddingTop: 12,
                paddingBottom: 8,
              }}
            >
              <T v="title" style={{ flex: 1 }}>
                {title}
              </T>
              <Touch onPress={onClose} hitSlop={10} accessibilityLabel="Yopish">
                <Ionicons name="close" size={24} color={c.textMuted} />
              </Touch>
            </View>
          )}
          <View style={full ? { flex: 1 } : { flexShrink: 1 }}>{children}</View>
        </Animated.View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

export type SheetAction = {
  icon: IconName;
  label: string;
  hint?: string;
  danger?: boolean;
  onPress: () => void;
};

/** Amallar ro'yxati (masalan: Kamera / Galereya / O'chirish). */
export function ActionSheet({
  open,
  onClose,
  title,
  actions,
}: {
  open: boolean;
  onClose: () => void;
  title?: string;
  actions: SheetAction[];
}) {
  const { c } = useTheme();
  return (
    <Sheet open={open} onClose={onClose} title={title}>
      <View style={{ paddingHorizontal: 12, paddingTop: 4 }}>
        {actions.map((a) => (
          <Touch
            key={a.label}
            haptic
            onPress={() => {
              onClose();
              setTimeout(a.onPress, 220);
            }}
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              gap: 14,
              paddingVertical: 14,
              paddingHorizontal: 10,
            }}
          >
            <View
              style={{
                width: 44,
                height: 44,
                borderRadius: 14,
                backgroundColor: a.danger ? c.dangerSoft : c.primarySoft,
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <Ionicons name={a.icon} size={22} color={a.danger ? c.danger : c.primary} />
            </View>
            <View style={{ flex: 1 }}>
              <T v="bodyStrong" color={a.danger ? c.danger : undefined}>
                {a.label}
              </T>
              {!!a.hint && (
                <T v="caption" muted>
                  {a.hint}
                </T>
              )}
            </View>
          </Touch>
        ))}
      </View>
    </Sheet>
  );
}
