import AsyncStorage from '@react-native-async-storage/async-storage';
import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { useColorScheme } from 'react-native';

// =============================================================================
// CLARY Sklad dizayn tizimi (mobil). Brend: zinc neytrallar + ko'k (#2563EB) +
// zumrad (#10B981) — veb ilova bilan bir xil ohang. Kunduzgi/tungi mavzu.
// Ombor sharoiti: yirik bosish maydonlari (≥48dp), yuqori kontrast, qisqa matn.
// =============================================================================

const light = {
  bg: '#F5F6F8',
  surface: '#FFFFFF',
  surfaceAlt: '#F0F2F5',
  elevated: '#FFFFFF',
  border: '#E3E6EB',
  borderStrong: '#CDD2DA',
  text: '#0B0D12',
  textMuted: '#5A6372',
  textFaint: '#8A93A3',
  primary: '#2563EB',
  primaryPressed: '#1D4ED8',
  primarySoft: '#E8EFFE',
  onPrimary: '#FFFFFF',
  success: '#059669',
  successSoft: '#E5F6EF',
  warning: '#C2410C',
  warningSoft: '#FFF1E6',
  danger: '#DC2626',
  dangerSoft: '#FDECEC',
  accent: '#10B981',
  overlay: 'rgba(8, 10, 14, 0.5)',
  skeleton: '#E7EAEF',
  tabBar: '#FFFFFF',
  shadow: '#0B0D12',
};

const dark: typeof light = {
  bg: '#0A0B0E',
  surface: '#121419',
  surfaceAlt: '#1A1D24',
  elevated: '#191C23',
  border: '#252932',
  borderStrong: '#343A46',
  text: '#F2F4F7',
  textMuted: '#A3ABBA',
  textFaint: '#6E7686',
  primary: '#3B82F6',
  primaryPressed: '#2563EB',
  primarySoft: '#14223F',
  onPrimary: '#FFFFFF',
  success: '#10B981',
  successSoft: '#0C2A20',
  warning: '#F59E0B',
  warningSoft: '#2E2006',
  danger: '#F87171',
  dangerSoft: '#2E1212',
  accent: '#10B981',
  overlay: 'rgba(0, 0, 0, 0.6)',
  skeleton: '#1F232B',
  tabBar: '#0F1115',
  shadow: '#000000',
};

export type Colors = typeof light;

export const space = { xs: 4, sm: 8, md: 12, lg: 16, xl: 20, xxl: 24, xxxl: 32 } as const;
export const radius = { sm: 8, md: 12, lg: 16, xl: 22, pill: 999 } as const;

export const type = {
  display: { fontSize: 28, lineHeight: 34, fontWeight: '700' as const, letterSpacing: -0.4 },
  title: { fontSize: 21, lineHeight: 27, fontWeight: '700' as const, letterSpacing: -0.2 },
  heading: { fontSize: 17, lineHeight: 23, fontWeight: '600' as const },
  body: { fontSize: 15, lineHeight: 21, fontWeight: '400' as const },
  bodyStrong: { fontSize: 15, lineHeight: 21, fontWeight: '600' as const },
  caption: { fontSize: 13, lineHeight: 18, fontWeight: '400' as const },
  micro: { fontSize: 11, lineHeight: 14, fontWeight: '600' as const, letterSpacing: 0.6 },
  num: {
    fontSize: 15,
    lineHeight: 21,
    fontWeight: '600' as const,
    fontVariant: ['tabular-nums' as const],
  },
};

export type ThemeMode = 'system' | 'light' | 'dark';
type Theme = { c: Colors; dark: boolean; mode: ThemeMode; setMode: (m: ThemeMode) => void };

const Ctx = createContext<Theme>({
  c: light,
  dark: false,
  mode: 'system',
  setMode: () => undefined,
});
const KEY = 'clary.sklad.theme';

export function ThemeProvider({ children }: { children: ReactNode }) {
  const sys = useColorScheme();
  const [mode, setModeState] = useState<ThemeMode>('system');
  useEffect(() => {
    void AsyncStorage.getItem(KEY).then((v) => {
      if (v === 'light' || v === 'dark' || v === 'system') setModeState(v);
    });
  }, []);
  const value = useMemo<Theme>(() => {
    const isDark = mode === 'dark' || (mode === 'system' && sys === 'dark');
    return {
      c: isDark ? dark : light,
      dark: isDark,
      mode,
      setMode: (m) => {
        setModeState(m);
        void AsyncStorage.setItem(KEY, m);
      },
    };
  }, [mode, sys]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export const useTheme = () => useContext(Ctx);

export function shadow(c: Colors, level: 1 | 2 | 3 = 1) {
  const map = { 1: [2, 0.06, 6, 2], 2: [6, 0.1, 14, 5], 3: [12, 0.16, 24, 10] } as const;
  const [y, opacity, blur, elevation] = map[level];
  return {
    shadowColor: c.shadow,
    shadowOffset: { width: 0, height: y },
    shadowOpacity: opacity,
    shadowRadius: blur,
    elevation,
  };
}
