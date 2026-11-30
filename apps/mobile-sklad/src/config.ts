import AsyncStorage from '@react-native-async-storage/async-storage';

// =============================================================================
// Server manzillari. Standart — prod (sklad.clary.uz + CLARY Supabase Auth).
// Sozlamalar → Server: lokal sinov (emulyator: http://10.0.2.2:4100) yoki
// kompaniyaning o'z serveri uchun almashtiriladi (ilova qayta ulanadi).
// anon kalit — ochiq (brauzer ilovasida ham bor), maxfiy emas.
// =============================================================================

export const DEFAULTS = {
  apiUrl: process.env.EXPO_PUBLIC_SKLAD_API_URL || 'https://sklad.clary.uz',
  authUrl: process.env.EXPO_PUBLIC_SUPABASE_URL || 'https://aoubdvlkcatbeifuysau.supabase.co',
  anonKey:
    process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY ||
    'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImFvdWJkdmxrY2F0YmVpZnV5c2F1Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3NzY4ODU0MjgsImV4cCI6MjA5MjQ2MTQyOH0.CpOexh3MaISlJp-8b-7OqS6aYBh_ID_c_rBYnL3hH-U',
};

/** Google kirishidan keyin token shu sahifa orqali ilovaga qaytadi (desktop bilan umumiy). */
export const OAUTH_BRIDGE_PATH = '/desktop-auth.html';
export const APP_SCHEME = 'clary-sklad';

export type ServerConfig = { apiUrl: string; authUrl: string };

const KEY = 'clary.sklad.server';
let current: ServerConfig = { apiUrl: DEFAULTS.apiUrl, authUrl: DEFAULTS.authUrl };

const clean = (u: string) => u.trim().replace(/\/+$/, '');

export async function loadServerConfig(): Promise<ServerConfig> {
  try {
    const raw = await AsyncStorage.getItem(KEY);
    if (raw) {
      const v = JSON.parse(raw) as Partial<ServerConfig>;
      current = {
        apiUrl: v.apiUrl ? clean(v.apiUrl) : DEFAULTS.apiUrl,
        authUrl: v.authUrl ? clean(v.authUrl) : DEFAULTS.authUrl,
      };
    }
  } catch {
    /* buzilgan sozlama — standart */
  }
  return current;
}

export function serverConfig(): ServerConfig {
  return current;
}

export function isDefaultServer(): boolean {
  return current.apiUrl === DEFAULTS.apiUrl && current.authUrl === DEFAULTS.authUrl;
}

/** null — standartga qaytarish. */
export async function saveServerConfig(next: Partial<ServerConfig> | null): Promise<ServerConfig> {
  if (!next) {
    current = { apiUrl: DEFAULTS.apiUrl, authUrl: DEFAULTS.authUrl };
    await AsyncStorage.removeItem(KEY);
    return current;
  }
  current = {
    apiUrl: next.apiUrl ? clean(next.apiUrl) : current.apiUrl,
    authUrl: next.authUrl ? clean(next.authUrl) : current.authUrl,
  };
  await AsyncStorage.setItem(KEY, JSON.stringify(current));
  return current;
}
