import { useEffect } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useTheme } from '@clary/ui-web';

import { api } from '@/lib/api';
import { PALETTES, useAppearance, type PaletteKey } from '@/providers/appearance-provider';

// =============================================================================
// KO'RINISH AKKAUNTGA SAQLANADI (UX reja 8-3 / 8-4)
// =============================================================================
// Format: "v2:<rejim>:<mavzu>" — profiles.theme (shaxsiy) yoki
// clinics.settings.default_theme (klinika standarti, admin belgilaydi).
// Kirishda bir marta qo'llanadi: avval shaxsiy, bo'lmasa klinika standarti.
// Eski qiymatlar ("light" — hamma profilda standart) e'tiborga olinmaydi.
// =============================================================================

export type ThemeMode = 'system' | 'light' | 'dark' | 'ice';

const RE = /^v2:(system|light|dark|ice):(default|sepia|tea|night|warm|contrast)$/;

export function encodeTheme(mode: ThemeMode, palette: PaletteKey): string {
  return `v2:${mode}:${palette}`;
}

export function decodeTheme(v: unknown): { mode: ThemeMode; palette: PaletteKey } | null {
  if (typeof v !== 'string') return null;
  const m = RE.exec(v);
  return m ? { mode: m[1] as ThemeMode, palette: m[2] as PaletteKey } : null;
}

/** Mavzu asosi rejimga mos kelsin: qorong'i mavzu → dark, yorug' mavzu → light. */
export function modeForPalette(palette: PaletteKey, current: ThemeMode): ThemeMode {
  const base = PALETTES.find((p) => p.key === palette)?.base ?? 'any';
  if (base === 'dark') return 'dark';
  if (base === 'light') return 'light';
  return current;
}

export async function saveMyTheme(mode: ThemeMode, palette: PaletteKey): Promise<void> {
  await api.patch('/api/v1/auth/me/theme', { theme: encodeTheme(mode, palette) });
}

const SYNC_KEY = 'clary.theme.synced';

export function useThemeSync() {
  const { setTheme } = useTheme();
  const { settings, set } = useAppearance();
  const { data: me } = useQuery({
    queryKey: ['auth', 'me'],
    queryFn: () =>
      api.get<{ theme?: string | null; clinic?: { settings?: { default_theme?: string } } }>(
        '/api/v1/auth/me',
      ),
    staleTime: 5 * 60_000,
  });

  useEffect(() => {
    if (!me) return;
    try {
      if (sessionStorage.getItem(SYNC_KEY)) return;
      sessionStorage.setItem(SYNC_KEY, '1');
    } catch {
      /* sessionStorage yopiq — har safar sinxronlanadi, zarari yo'q */
    }
    const saved = decodeTheme(me.theme) ?? decodeTheme(me.clinic?.settings?.default_theme);
    if (!saved) return;
    setTheme(saved.mode);
    if (settings.palette !== saved.palette) set({ palette: saved.palette });
    // Faqat kirishda bir marta — settings o'zgarishiga qayta ishlamaymiz.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [me]);
}
