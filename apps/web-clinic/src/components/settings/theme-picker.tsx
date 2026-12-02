import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Monitor, Moon, Palette, Snowflake, Sun } from 'lucide-react';
import { toast } from 'sonner';
import {
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  cn,
  useTheme,
} from '@clary/ui-web';

import { api } from '@/lib/api';
import { useAuth } from '@/providers/auth-provider';
import { PALETTES, useAppearance, type PaletteKey } from '@/providers/appearance-provider';
import { encodeTheme, modeForPalette, saveMyTheme, type ThemeMode } from '@/hooks/use-theme-sync';

// =============================================================================
// REJIM VA MAVZU (UX reja 8-1 / 8-2 / 8-4)
// =============================================================================
// Rejim tugmasi yuqori paneldan shu yerga ko'chdi. Tanlov xodim akkauntiga
// saqlanadi (boshqa kompyuterda ham shu). Admin joriy ko'rinishni klinika
// standarti qilib belgilay oladi — o'zi tanlamagan xodimlarda shu qo'llanadi.
// =============================================================================

const MODES: Array<{ key: ThemeMode; label: string; icon: typeof Sun }> = [
  { key: 'system', label: 'Tizimga qarab', icon: Monitor },
  { key: 'light', label: 'Yorug‘', icon: Sun },
  { key: 'ice', label: 'Ice', icon: Snowflake },
  { key: 'dark', label: 'Qorong‘i', icon: Moon },
];

export function ThemePickerCard() {
  const { theme, setTheme } = useTheme();
  const { settings, set } = useAppearance();
  const { role } = useAuth();
  const qc = useQueryClient();
  const isAdmin = role === 'clinic_admin' || role === 'clinic_owner' || role === 'super_admin';
  const mode = theme as ThemeMode;

  const persist = (m: ThemeMode, p: PaletteKey) => {
    saveMyTheme(m, p).catch(() => {
      /* tarmoq xatosi — tanlov shu qurilmada baribir saqlangan */
    });
  };

  const pickMode = (m: ThemeMode) => {
    // Qorong'i asosli mavzu yorug' rejimda (yoki aksincha) ma'nosiz — standartga qaytadi.
    const base = PALETTES.find((x) => x.key === settings.palette)?.base ?? 'any';
    const isDark = m === 'dark';
    let palette = settings.palette;
    if ((base === 'dark' && !isDark) || (base === 'light' && isDark)) {
      palette = 'default';
      set({ palette });
    }
    setTheme(m);
    persist(m, palette);
  };

  const pickPalette = (p: PaletteKey) => {
    const m = modeForPalette(p, mode);
    // Mavzu fonni o'zi beradi — alohida fon presetini o'chiramiz.
    set({ palette: p, background: { kind: 'theme' } });
    if (m !== mode) setTheme(m);
    persist(m, p);
  };

  const clinicDefault = useMutation({
    mutationFn: () =>
      api.patch('/api/v1/auth/clinic/settings', {
        default_theme: encodeTheme(mode, settings.palette),
      }),
    onSuccess: () => {
      toast.success('Klinika uchun standart ko‘rinish saqlandi');
      qc.invalidateQueries({ queryKey: ['auth', 'me'] });
    },
    onError: (e: Error) => toast.error(e.message),
  });

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-base">
          <Palette className="text-primary h-4 w-4" />
          Rejim va mavzu
        </CardTitle>
        <CardDescription>
          Tanlov akkauntingizga saqlanadi — boshqa kompyuterda kirsangiz ham shu ko‘rinish.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="bg-muted/40 inline-flex flex-wrap gap-0.5 rounded-lg border p-0.5">
          {MODES.map((m) => {
            const Icon = m.icon;
            return (
              <button
                key={m.key}
                type="button"
                aria-pressed={mode === m.key}
                onClick={() => pickMode(m.key)}
                className={cn(
                  'inline-flex h-8 items-center gap-1.5 rounded-md px-3 text-sm font-medium transition',
                  mode === m.key
                    ? 'bg-background text-foreground shadow-sm'
                    : 'text-muted-foreground hover:text-foreground',
                )}
              >
                <Icon className="h-4 w-4" />
                {m.label}
              </button>
            );
          })}
        </div>

        <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
          {PALETTES.map((p) => {
            const active = settings.palette === p.key;
            const sw = p.swatch;
            return (
              <button
                key={p.key}
                type="button"
                aria-pressed={active}
                onClick={() => pickPalette(p.key)}
                className={cn(
                  'rounded-xl border p-2 text-left transition',
                  active ? 'border-primary ring-primary ring-2' : 'hover:border-primary/50',
                )}
              >
                <span
                  className="flex h-20 overflow-hidden rounded-lg border"
                  style={{ background: sw.bg, borderColor: sw.line }}
                  aria-hidden="true"
                >
                  <span
                    className="w-1/4"
                    style={{ background: sw.side, borderRight: `1px solid ${sw.line}` }}
                  />
                  <span className="flex flex-1 flex-col gap-1.5 p-2">
                    <span className="h-1.5 w-3/5 rounded" style={{ background: sw.ink }} />
                    <span
                      className="flex-1 rounded-md"
                      style={{ background: sw.card, border: `1px solid ${sw.line}` }}
                    />
                    <span className="h-2.5 w-2/5 rounded" style={{ background: sw.primary }} />
                  </span>
                </span>
                <span className="mt-1.5 block text-sm font-semibold">{p.label}</span>
                <span className="text-muted-foreground block text-xs">{p.note}</span>
              </button>
            );
          })}
        </div>

        {isAdmin && (
          <div className="flex flex-wrap items-center gap-2 border-t pt-3">
            <Button
              size="sm"
              variant="outline"
              disabled={clinicDefault.isPending}
              onClick={() => clinicDefault.mutate()}
            >
              Shuni klinika standarti qilish
            </Button>
            <span className="text-muted-foreground text-xs">
              O‘zi tanlamagan xodimlar kirganda shu ko‘rinish qo‘llanadi.
            </span>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
