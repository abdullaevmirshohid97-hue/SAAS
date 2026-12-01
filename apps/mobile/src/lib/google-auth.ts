import { Linking } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';

import { resolveBaseUrl } from './api';

// =============================================================================
// GOOGLE ORQALI KIRISH (UX reja 6-4 / 7, "Google yetarli" — 2026-12-02)
// =============================================================================
// Bemor ham, xodim ham bir xil yo'l bilan kiradi:
//   1) brauzerda Supabase Google sahifasi ochiladi (implicit oqim);
//   2) Google'dan keyin app.clary.uz/desktop-auth.html ko'prigi tokenlarni
//      clary://auth-callback#access_token=…&refresh_token=… ga uzatadi
//      (desktop ilova bilan bitta ko'prik — redirect ro'yxati o'zgarmaydi);
//   3) app/auth-callback.tsx tokenni oladi va rejimga qarab:
//        xodim  → supabase.auth.setSession (staff ilova);
//        bemor  → API /patient/auth/google → 30 kunlik portal tokeni
//                 (Supabase sessiyasi ochilmaydi — staff oqimiga tushmaydi).
// =============================================================================

export const OAUTH_MODE_KEY = 'clary.oauth.mode';
const BRIDGE = 'https://app.clary.uz/desktop-auth.html';

export type OAuthMode = 'patient' | 'staff';

export async function startGoogleSignIn(mode: OAuthMode): Promise<void> {
  const url = process.env.EXPO_PUBLIC_SUPABASE_URL;
  if (!url) throw new Error('Supabase manzili sozlanmagan (EXPO_PUBLIC_SUPABASE_URL)');
  await AsyncStorage.setItem(OAUTH_MODE_KEY, mode);
  const authorize =
    `${url.replace(/\/$/, '')}/auth/v1/authorize?provider=google` +
    `&redirect_to=${encodeURIComponent(BRIDGE)}` +
    // Har safar akkaunt tanlash oynasi chiqsin (oiladagi bir nechta Gmail).
    `&prompt=select_account`;
  await Linking.openURL(authorize);
}

/** clary://auth-callback#access_token=…&refresh_token=… → tokenlar. */
export function parseAuthCallback(raw: string | null): {
  access_token: string;
  refresh_token: string;
} | null {
  if (!raw) return null;
  const hashIdx = raw.indexOf('#');
  const qIdx = raw.indexOf('?');
  const part = hashIdx >= 0 ? raw.slice(hashIdx + 1) : qIdx >= 0 ? raw.slice(qIdx + 1) : '';
  const sp = new URLSearchParams(part);
  const access_token = sp.get('access_token');
  const refresh_token = sp.get('refresh_token');
  if (!access_token || !refresh_token) return null;
  return { access_token, refresh_token };
}

/** Bemor: Supabase access token → portal tokeni (API). */
export async function exchangePatientGoogle(supabaseAccessToken: string): Promise<{
  access_token: string;
  claimed: number;
  user: {
    id: string;
    phone: string | null;
    email: string;
    full_name: string;
    is_verified: boolean;
  };
}> {
  const res = await fetch(`${resolveBaseUrl()}/api/v1/patient/auth/google`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${supabaseAccessToken}`,
      'Content-Type': 'application/json',
    },
    body: '{}',
  });
  const body = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok) {
    throw new Error(String((body as { message?: string }).message ?? `Xato ${res.status}`));
  }
  return body as unknown as Awaited<ReturnType<typeof exchangePatientGoogle>>;
}
