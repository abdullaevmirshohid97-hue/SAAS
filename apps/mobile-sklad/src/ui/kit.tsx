import Ionicons from '@expo/vector-icons/Ionicons';
import * as Haptics from 'expo-haptics';
import { useEffect, useRef, type ComponentProps, type ReactNode } from 'react';
import {
  ActivityIndicator,
  Animated,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
  type StyleProp,
  type TextInputProps,
  type TextStyle,
  type ViewStyle,
} from 'react-native';

import { radius, shadow, space, type, useTheme } from './theme';

export type IconName = ComponentProps<typeof Ionicons>['name'];

// --- Matn -----------------------------------------------------------------------------
type TVariant = keyof typeof type;
export function T({
  v = 'body',
  color,
  muted,
  faint,
  center,
  numberOfLines,
  style,
  children,
  selectable,
}: {
  v?: TVariant;
  color?: string;
  muted?: boolean;
  faint?: boolean;
  center?: boolean;
  numberOfLines?: number;
  style?: StyleProp<TextStyle>;
  children: ReactNode;
  selectable?: boolean;
}) {
  const { c } = useTheme();
  return (
    <Text
      numberOfLines={numberOfLines}
      selectable={selectable}
      style={[
        type[v],
        { color: color ?? (faint ? c.textFaint : muted ? c.textMuted : c.text) },
        center && { textAlign: 'center' },
        style,
      ]}
    >
      {children}
    </Text>
  );
}

export function Icon({
  name,
  size = 20,
  color,
}: {
  name: IconName;
  size?: number;
  color?: string;
}) {
  const { c } = useTheme();
  return <Ionicons name={name} size={size} color={color ?? c.text} />;
}

// --- Bosiladigan (siqilish animatsiyasi + haptika) ---------------------------------------
const AnimatedPressable = Animated.createAnimatedComponent(Pressable);

export function Touch({
  onPress,
  onLongPress,
  disabled,
  style,
  children,
  haptic,
  hitSlop,
  accessibilityLabel,
}: {
  onPress?: () => void;
  onLongPress?: () => void;
  disabled?: boolean;
  style?: StyleProp<ViewStyle>;
  children: ReactNode;
  haptic?: boolean;
  hitSlop?: number;
  accessibilityLabel?: string;
}) {
  const scale = useRef(new Animated.Value(1)).current;
  const to = (v: number) =>
    Animated.spring(scale, { toValue: v, useNativeDriver: true, speed: 40, bounciness: 0 }).start();
  // Uslub (o'lcham, flex, %) Pressable'ning O'ZIGA qo'llanadi — u ota konteynerning
  // bevosita bolasi. Ichki o'ramga berilsa flex/% hisoblanmay, tugmalar torayib qoladi.
  return (
    <AnimatedPressable
      onPress={() => {
        if (haptic) void Haptics.selectionAsync();
        onPress?.();
      }}
      onLongPress={onLongPress}
      disabled={disabled}
      onPressIn={() => to(0.97)}
      onPressOut={() => to(1)}
      hitSlop={hitSlop}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      style={[style, { transform: [{ scale }] }, disabled && { opacity: 0.45 }]}
    >
      {children}
    </AnimatedPressable>
  );
}

// --- Tugma ------------------------------------------------------------------------------
type BtnVariant = 'primary' | 'secondary' | 'ghost' | 'danger' | 'success';
export function Button({
  title,
  onPress,
  variant = 'primary',
  icon,
  loading,
  disabled,
  size = 'lg',
  style,
  full,
}: {
  title: string;
  onPress?: () => void;
  variant?: BtnVariant;
  icon?: IconName;
  loading?: boolean;
  disabled?: boolean;
  size?: 'md' | 'lg';
  style?: StyleProp<ViewStyle>;
  full?: boolean;
}) {
  const { c } = useTheme();
  const palette: Record<BtnVariant, { bg: string; fg: string; border?: string }> = {
    primary: { bg: c.primary, fg: c.onPrimary },
    success: { bg: c.success, fg: '#FFFFFF' },
    danger: { bg: c.dangerSoft, fg: c.danger },
    secondary: { bg: c.surface, fg: c.text, border: c.borderStrong },
    ghost: { bg: 'transparent', fg: c.primary },
  };
  const p = palette[variant];
  const h = size === 'lg' ? 52 : 42;
  return (
    <Touch
      onPress={onPress}
      disabled={disabled || loading}
      haptic
      accessibilityLabel={title}
      style={[
        {
          height: h,
          paddingHorizontal: size === 'lg' ? 20 : 14,
          borderRadius: radius.md,
          backgroundColor: p.bg,
          borderWidth: p.border ? StyleSheet.hairlineWidth * 2 : 0,
          borderColor: p.border,
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'center',
          gap: 8,
        },
        full && { alignSelf: 'stretch' },
        style,
      ]}
    >
      {loading ? (
        <ActivityIndicator color={p.fg} />
      ) : (
        <>
          {icon && <Ionicons name={icon} size={size === 'lg' ? 20 : 18} color={p.fg} />}
          <T v="bodyStrong" color={p.fg} numberOfLines={1}>
            {title}
          </T>
        </>
      )}
    </Touch>
  );
}

export function IconButton({
  name,
  onPress,
  size = 22,
  color,
  bg,
  label,
  disabled,
  badge,
}: {
  name: IconName;
  onPress?: () => void;
  size?: number;
  color?: string;
  bg?: string;
  label: string;
  disabled?: boolean;
  badge?: number;
}) {
  const { c } = useTheme();
  return (
    <Touch
      onPress={onPress}
      disabled={disabled}
      haptic
      hitSlop={6}
      accessibilityLabel={label}
      style={{
        width: 44,
        height: 44,
        borderRadius: 22,
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: bg ?? 'transparent',
      }}
    >
      <Ionicons name={name} size={size} color={color ?? c.text} />
      {!!badge && (
        <View
          style={{
            position: 'absolute',
            top: 4,
            right: 4,
            minWidth: 18,
            height: 18,
            borderRadius: 9,
            backgroundColor: c.danger,
            alignItems: 'center',
            justifyContent: 'center',
            paddingHorizontal: 4,
          }}
        >
          <Text style={{ color: '#fff', fontSize: 10, fontWeight: '700' }}>
            {badge > 99 ? '99+' : badge}
          </Text>
        </View>
      )}
    </Touch>
  );
}

// --- Kartochka va ro'yxat qatori -----------------------------------------------------------
export function Card({
  children,
  style,
  onPress,
  padded = true,
}: {
  children: ReactNode;
  style?: StyleProp<ViewStyle>;
  onPress?: () => void;
  padded?: boolean;
}) {
  const { c } = useTheme();
  const base: ViewStyle = {
    backgroundColor: c.surface,
    borderRadius: radius.lg,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: c.border,
    padding: padded ? space.lg : 0,
    ...shadow(c, 1),
  };
  if (onPress)
    return (
      <Touch onPress={onPress} style={[base, style]}>
        {children}
      </Touch>
    );
  return <View style={[base, style]}>{children}</View>;
}

export function SectionTitle({ title, right }: { title: string; right?: ReactNode }) {
  return (
    <View
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        paddingHorizontal: space.xs,
        marginTop: space.xl,
        marginBottom: space.sm,
      }}
    >
      <T v="micro" muted style={{ textTransform: 'uppercase' }}>
        {title}
      </T>
      {right}
    </View>
  );
}

export function Row({
  icon,
  iconColor,
  title,
  subtitle,
  right,
  onPress,
  chevron = !!onPress,
  danger,
}: {
  icon?: IconName;
  iconColor?: string;
  title: string;
  subtitle?: string;
  right?: ReactNode;
  onPress?: () => void;
  chevron?: boolean;
  danger?: boolean;
}) {
  const { c } = useTheme();
  const body = (
    <View
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        minHeight: 56,
        paddingHorizontal: space.lg,
        gap: space.md,
      }}
    >
      {icon && (
        <View
          style={{
            width: 34,
            height: 34,
            borderRadius: 10,
            backgroundColor: danger ? c.dangerSoft : c.surfaceAlt,
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <Ionicons name={icon} size={19} color={danger ? c.danger : (iconColor ?? c.textMuted)} />
        </View>
      )}
      <View style={{ flex: 1, paddingVertical: 10 }}>
        <T v="body" color={danger ? c.danger : undefined}>
          {title}
        </T>
        {!!subtitle && (
          <T v="caption" muted numberOfLines={2}>
            {subtitle}
          </T>
        )}
      </View>
      {right}
      {chevron && <Ionicons name="chevron-forward" size={18} color={c.textFaint} />}
    </View>
  );
  return onPress ? <Touch onPress={onPress}>{body}</Touch> : body;
}

export function Divider({ inset = 0 }: { inset?: number }) {
  const { c } = useTheme();
  return (
    <View
      style={{ height: StyleSheet.hairlineWidth, backgroundColor: c.border, marginLeft: inset }}
    />
  );
}

// --- Kiritish ---------------------------------------------------------------------------
export function Field({
  label,
  hint,
  error,
  right,
  style,
  ...p
}: TextInputProps & { label?: string; hint?: string; error?: string | null; right?: ReactNode }) {
  const { c } = useTheme();
  return (
    <View style={[{ gap: 6 }, style as StyleProp<ViewStyle>]}>
      {!!label && (
        <T v="caption" muted style={{ fontWeight: '600' }}>
          {label}
        </T>
      )}
      <View
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          minHeight: 50,
          borderRadius: radius.md,
          borderWidth: 1.5,
          borderColor: error ? c.danger : c.border,
          backgroundColor: c.surface,
          paddingHorizontal: 14,
        }}
      >
        <TextInput
          placeholderTextColor={c.textFaint}
          selectionColor={c.primary}
          {...p}
          style={{ flex: 1, color: c.text, fontSize: 16, paddingVertical: 12 }}
        />
        {right}
      </View>
      {!!(error || hint) && (
        <T v="caption" color={error ? c.danger : c.textFaint}>
          {error || hint}
        </T>
      )}
    </View>
  );
}

// --- Chip / segment ---------------------------------------------------------------------
export function Chip({
  label,
  active,
  onPress,
  icon,
  count,
}: {
  label: string;
  active?: boolean;
  onPress?: () => void;
  icon?: IconName;
  count?: number;
}) {
  const { c } = useTheme();
  return (
    <Touch
      onPress={onPress}
      haptic
      style={{
        height: 36,
        paddingHorizontal: 14,
        borderRadius: radius.pill,
        flexDirection: 'row',
        alignItems: 'center',
        gap: 6,
        backgroundColor: active ? c.text : c.surface,
        borderWidth: StyleSheet.hairlineWidth * 2,
        borderColor: active ? c.text : c.border,
      }}
    >
      {icon && <Ionicons name={icon} size={15} color={active ? c.bg : c.textMuted} />}
      <T v="caption" color={active ? c.bg : c.text} style={{ fontWeight: '600' }}>
        {label}
      </T>
      {count != null && (
        <T v="caption" color={active ? c.bg : c.textFaint}>
          {count}
        </T>
      )}
    </Touch>
  );
}

export function Badge({
  label,
  tone = 'neutral',
  icon,
}: {
  label: string;
  tone?: 'neutral' | 'primary' | 'success' | 'warning' | 'danger';
  icon?: IconName;
}) {
  const { c } = useTheme();
  const map = {
    neutral: [c.surfaceAlt, c.textMuted],
    primary: [c.primarySoft, c.primary],
    success: [c.successSoft, c.success],
    warning: [c.warningSoft, c.warning],
    danger: [c.dangerSoft, c.danger],
  } as const;
  const [bg, fg] = map[tone];
  return (
    <View
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        gap: 4,
        alignSelf: 'flex-start',
        backgroundColor: bg,
        borderRadius: radius.pill,
        paddingHorizontal: 9,
        paddingVertical: 3,
      }}
    >
      {icon && <Ionicons name={icon} size={12} color={fg} />}
      <Text style={{ color: fg, fontSize: 12, fontWeight: '600' }}>{label}</Text>
    </View>
  );
}

// --- Holatlar ----------------------------------------------------------------------------
export function Skeleton({
  w,
  h,
  r = 8,
  style,
}: {
  w?: number | `${number}%`;
  h: number;
  r?: number;
  style?: StyleProp<ViewStyle>;
}) {
  const { c } = useTheme();
  const o = useRef(new Animated.Value(0.5)).current;
  useEffect(() => {
    const a = Animated.loop(
      Animated.sequence([
        Animated.timing(o, { toValue: 1, duration: 700, useNativeDriver: true }),
        Animated.timing(o, { toValue: 0.5, duration: 700, useNativeDriver: true }),
      ]),
    );
    a.start();
    return () => a.stop();
  }, [o]);
  return (
    <Animated.View
      style={[
        { width: w ?? '100%', height: h, borderRadius: r, backgroundColor: c.skeleton, opacity: o },
        style,
      ]}
    />
  );
}

export function ListSkeleton({ rows = 6, thumb = 56 }: { rows?: number; thumb?: number }) {
  return (
    <View style={{ gap: 14, padding: space.lg }}>
      {Array.from({ length: rows }, (_, i) => (
        <View key={i} style={{ flexDirection: 'row', gap: 12, alignItems: 'center' }}>
          <Skeleton w={thumb} h={thumb} r={12} />
          <View style={{ flex: 1, gap: 8 }}>
            <Skeleton h={14} w="70%" />
            <Skeleton h={12} w="40%" />
          </View>
        </View>
      ))}
    </View>
  );
}

export function Empty({
  icon = 'cube-outline',
  title,
  text,
  action,
}: {
  icon?: IconName;
  title: string;
  text?: string;
  action?: ReactNode;
}) {
  const { c } = useTheme();
  return (
    <View style={{ alignItems: 'center', paddingVertical: 56, paddingHorizontal: 32, gap: 10 }}>
      <View
        style={{
          width: 72,
          height: 72,
          borderRadius: 36,
          backgroundColor: c.surfaceAlt,
          alignItems: 'center',
          justifyContent: 'center',
          marginBottom: 6,
        }}
      >
        <Ionicons name={icon} size={34} color={c.textFaint} />
      </View>
      <T v="heading" center>
        {title}
      </T>
      {!!text && (
        <T v="body" muted center>
          {text}
        </T>
      )}
      {action && <View style={{ marginTop: 10 }}>{action}</View>}
    </View>
  );
}

export function Spinner({ label }: { label?: string }) {
  const { c } = useTheme();
  return (
    <View style={{ padding: 32, alignItems: 'center', gap: 10 }}>
      <ActivityIndicator color={c.primary} size="large" />
      {!!label && <T muted>{label}</T>}
    </View>
  );
}

// --- Miqdor stepper (− / son / +) ---------------------------------------------------------
export function Stepper({
  value,
  onChange,
  step = 1,
  min = 0,
  compact = false,
  placeholder,
}: {
  value: string;
  onChange: (v: string) => void;
  step?: number;
  min?: number;
  /** Ikki stepper yonma-yon (quti + dona) sig'ishi uchun ixcham */
  compact?: boolean;
  placeholder?: string;
}) {
  const { c } = useTheme();
  const n = Number(String(value).replace(',', '.')) || 0;
  const set = (v: number) => onChange(String(Math.max(min, Math.round(v * 1000) / 1000)));
  const side = compact ? 36 : 44;
  const btn = (name: IconName, d: number, label: string) => (
    <Touch
      haptic
      onPress={() => set(n + d)}
      onLongPress={() => set(n + d * 10)}
      accessibilityLabel={label}
      style={{ width: side, height: side, alignItems: 'center', justifyContent: 'center' }}
    >
      <Ionicons name={name} size={compact ? 20 : 22} color={c.primary} />
    </Touch>
  );
  return (
    <View
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        borderRadius: radius.md,
        borderWidth: 1.5,
        borderColor: c.border,
        backgroundColor: c.surface,
        height: compact ? 40 : 46,
      }}
    >
      {btn('remove', -step, 'Kamaytirish')}
      <TextInput
        value={value}
        onChangeText={(t) => onChange(t.replace(/[^0-9.,]/g, ''))}
        keyboardType="decimal-pad"
        selectTextOnFocus
        placeholder={placeholder}
        placeholderTextColor={c.textFaint}
        style={{
          minWidth: compact ? 40 : 56,
          textAlign: 'center',
          color: c.text,
          fontSize: compact ? 16 : 18,
          fontWeight: '700',
          paddingVertical: 0,
        }}
      />
      {btn('add', step, 'Ko‘paytirish')}
    </View>
  );
}
