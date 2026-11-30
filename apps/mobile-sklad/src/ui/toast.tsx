import Ionicons from '@expo/vector-icons/Ionicons';
import * as Haptics from 'expo-haptics';
import { createContext, useCallback, useContext, useRef, useState, type ReactNode } from 'react';
import { Animated, Pressable, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { radius, shadow, useTheme } from './theme';

type Tone = 'success' | 'error' | 'info' | 'warning';
type Toast = { id: number; tone: Tone; text: string };
type Api = { show: (text: string, tone?: Tone) => void };

const Ctx = createContext<Api>({ show: () => undefined });

/** Global xabarnoma (tepada, 3 s). Muvaffaqiyat/xato haptika bilan. */
export function ToastProvider({ children }: { children: ReactNode }) {
  const { c } = useTheme();
  const insets = useSafeAreaInsets();
  const [t, setT] = useState<Toast | null>(null);
  const y = useRef(new Animated.Value(-120)).current;
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const seq = useRef(0);

  const hide = useCallback(() => {
    Animated.timing(y, { toValue: -120, duration: 180, useNativeDriver: true }).start(() =>
      setT(null),
    );
  }, [y]);

  const show = useCallback(
    (text: string, tone: Tone = 'info') => {
      if (timer.current) clearTimeout(timer.current);
      setT({ id: ++seq.current, tone, text });
      if (tone === 'success')
        void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      else if (tone === 'error')
        void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
      else if (tone === 'warning')
        void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
      Animated.spring(y, { toValue: 0, useNativeDriver: true, speed: 18, bounciness: 6 }).start();
      timer.current = setTimeout(hide, tone === 'error' ? 4500 : 2800);
    },
    [hide, y],
  );

  const tone = t?.tone ?? 'info';
  const icon = {
    success: 'checkmark-circle',
    error: 'alert-circle',
    info: 'information-circle',
    warning: 'warning',
  }[tone];
  const color = { success: c.success, error: c.danger, info: c.primary, warning: c.warning }[tone];

  return (
    <Ctx.Provider value={{ show }}>
      {children}
      {t && (
        <Animated.View
          pointerEvents="box-none"
          style={{
            position: 'absolute',
            top: insets.top + 8,
            left: 12,
            right: 12,
            transform: [{ translateY: y }],
          }}
        >
          <Pressable onPress={hide}>
            <View
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                gap: 10,
                backgroundColor: c.elevated,
                borderRadius: radius.lg,
                paddingVertical: 12,
                paddingHorizontal: 14,
                borderLeftWidth: 4,
                borderLeftColor: color,
                ...shadow(c, 3),
              }}
            >
              <Ionicons name={icon as 'information-circle'} size={22} color={color} />
              <Text style={{ flex: 1, color: c.text, fontSize: 15, fontWeight: '500' }}>
                {t.text}
              </Text>
            </View>
          </Pressable>
        </Animated.View>
      )}
    </Ctx.Provider>
  );
}

export const useToast = () => useContext(Ctx);
