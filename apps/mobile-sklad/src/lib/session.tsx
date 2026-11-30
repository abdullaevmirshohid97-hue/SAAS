import AsyncStorage from '@react-native-async-storage/async-storage';
import type { Session } from '@supabase/supabase-js';
import { useQueryClient } from '@tanstack/react-query';
import * as Application from 'expo-application';
import * as Crypto from 'expo-crypto';
import * as WebBrowser from 'expo-web-browser';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { AppState, Platform } from 'react-native';

import { APP_SCHEME, loadServerConfig, OAUTH_BRIDGE_PATH, serverConfig } from '../config';
import {
  ApiError,
  http,
  isNetworkError,
  request,
  setAccessToken,
  setDeviceKey,
  setOnUnauthorized,
  setTenantSlug,
} from './api';
import { maybeAutoSync } from './autosync';
import { loadCatalog } from './catalog';
import { initMediaStore } from './media-store';
import { kickOutbox, loadOutbox } from './outbox';
import { startNetWatcher } from './net';
import { supabase } from './supabase';
import type { Company, Ctx } from './types';

// =============================================================================
// Sessiya: kirish (email+parol yoki Google) → kompaniya tanlash → kontekst
// (rol, ruxsatlar, omborlar). Kontekst telefonda ham saqlanadi — internet
// bo'lmasa ilova oxirgi ma'lum ruxsatlar bilan oflayn ishlaydi.
// =============================================================================

export type Status = 'booting' | 'signedOut' | 'noTenant' | 'loading' | 'ready' | 'error';
type TenantLite = { id: string; name: string; slug: string };

type Value = {
  status: Status;
  email: string | null;
  userId: string | null;
  tenant: TenantLite | null;
  ctx: Ctx | null;
  offline: boolean;
  error: string | null;
  can: (perm: string) => boolean;
  signInWithPassword: (email: string, password: string) => Promise<void>;
  signInWithGoogle: () => Promise<void>;
  completeOAuth: (url: string) => Promise<boolean>;
  selectTenant: (c: Company) => Promise<void>;
  switchTenant: () => Promise<void>;
  reload: () => Promise<void>;
  signOut: () => Promise<void>;
};

const SessionCtx = createContext<Value | null>(null);
const TENANT_KEY = 'clary.sklad.tenant';
const DEVICE_KEY = 'clary.sklad.device';
const ctxKey = (slug: string) => `clary.sklad.ctx.${slug}`;

async function deviceId(): Promise<string> {
  let k = await AsyncStorage.getItem(DEVICE_KEY);
  if (!k || !/^[A-Za-z0-9_-]{16,80}$/.test(k)) {
    k = `m-${Crypto.randomUUID().replace(/-/g, '')}`;
    await AsyncStorage.setItem(DEVICE_KEY, k);
  }
  return k;
}

function deviceName(): string {
  const pc = Platform.constants as unknown as { Brand?: string; Model?: string };
  const model = [pc.Brand, pc.Model].filter(Boolean).join(' ').trim();
  return (model || 'Telefon').slice(0, 80);
}

function parseTokens(url: string): { access_token: string; refresh_token: string } | null {
  const frag = url.includes('#') ? url.slice(url.indexOf('#') + 1) : (url.split('?')[1] ?? '');
  const p = new Map(
    frag.split('&').map((kv) => kv.split('=').map(decodeURIComponent) as [string, string]),
  );
  const a = p.get('access_token');
  const r = p.get('refresh_token');
  return a && r ? { access_token: a, refresh_token: r } : null;
}

export function SessionProvider({ children }: { children: ReactNode }) {
  const qc = useQueryClient();
  const [status, setStatus] = useState<Status>('booting');
  const [session, setSession] = useState<Session | null>(null);
  const [tenant, setTenant] = useState<TenantLite | null>(null);
  const [ctx, setCtx] = useState<Ctx | null>(null);
  const [offline, setOffline] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const refreshing = useRef<Promise<boolean> | null>(null);

  const loadCtx = useCallback(async (t: TenantLite) => {
    setTenantSlug(t.slug);
    setStatus('loading');
    setError(null);
    try {
      const c = await http.get<Ctx>('/context');
      setCtx(c);
      setOffline(false);
      setStatus('ready');
      await AsyncStorage.setItem(ctxKey(t.slug), JSON.stringify(c));
      void loadCatalog(t.slug).then(() =>
        maybeAutoSync(t.slug, c.permissions.includes('parties.view')),
      );
      kickOutbox(800);
      // Qurilmani ro'yxatga olish (printer/skaner sozlamasi, ruxsat siyosati uchun).
      void http
        .post('/devices/register', {
          device_key: await deviceId(),
          name: deviceName(),
          kind: 'phone',
          platform: `${Platform.OS} ${String(Platform.Version)} · ilova ${Application.nativeApplicationVersion ?? '1.0'}`,
        })
        .catch(() => undefined);
    } catch (e) {
      const cached = await AsyncStorage.getItem(ctxKey(t.slug));
      if (isNetworkError(e) && cached) {
        setCtx(JSON.parse(cached) as Ctx);
        setOffline(true);
        setStatus('ready');
        void loadCatalog(t.slug);
        return;
      }
      if (
        e instanceof ApiError &&
        (e.status === 403 || e.status === 404) &&
        e.code !== 'DEVICE_NOT_APPROVED'
      ) {
        // A'zolik olib tashlangan yoki kompaniya to'xtatilgan.
        await AsyncStorage.removeItem(TENANT_KEY);
        setTenant(null);
        setTenantSlug(null);
        setStatus('noTenant');
        setError(
          e.status === 404
            ? 'Kompaniya topilmadi — server manzili yoki a’zolikni tekshiring'
            : e.message,
        );
        return;
      }
      setError(e instanceof Error ? e.message : String(e));
      setStatus('error');
    }
  }, []);

  // --- Ishga tushish ---------------------------------------------------------------
  useEffect(() => {
    let unsub: (() => void) | undefined;
    void (async () => {
      await loadServerConfig();
      startNetWatcher();
      await Promise.all([initMediaStore(), loadOutbox()]);
      setDeviceKey(await deviceId());
      const sb = supabase();
      const { data } = await sb.auth.getSession();
      setSession(data.session);
      setAccessToken(data.session?.access_token ?? null);
      const sub = sb.auth.onAuthStateChange((_e, s) => {
        setSession(s);
        setAccessToken(s?.access_token ?? null);
        if (!s) setStatus('signedOut');
      });
      unsub = () => sub.data.subscription.unsubscribe();
      if (!data.session) {
        setStatus('signedOut');
        return;
      }
      const raw = await AsyncStorage.getItem(TENANT_KEY);
      const t = raw ? (JSON.parse(raw) as TenantLite) : null;
      if (!t) {
        setStatus('noTenant');
        return;
      }
      setTenant(t);
      await loadCtx(t);
    })();
    const app = AppState.addEventListener('change', (s) => {
      const auth = supabase().auth;
      if (s === 'active') {
        void auth.startAutoRefresh();
        kickOutbox(500);
      } else void auth.stopAutoRefresh();
    });
    return () => {
      unsub?.();
      app.remove();
    };
  }, [loadCtx]);

  // 401: bitta umumiy token yangilash; bo'lmasa — chiqish.
  useEffect(() => {
    setOnUnauthorized(() => {
      refreshing.current ??= supabase()
        .auth.refreshSession()
        .then(({ data, error: err }) => {
          if (err || !data.session) {
            void supabase().auth.signOut();
            return false;
          }
          setAccessToken(data.session.access_token);
          return true;
        })
        .finally(() => setTimeout(() => (refreshing.current = null), 5000));
    });
    return () => setOnUnauthorized(null);
  }, []);

  const afterLogin = useCallback(async () => {
    const raw = await AsyncStorage.getItem(TENANT_KEY);
    const t = raw ? (JSON.parse(raw) as TenantLite) : null;
    if (t) {
      setTenant(t);
      await loadCtx(t);
    } else setStatus('noTenant');
  }, [loadCtx]);

  const completeOAuth = useCallback(
    async (url: string) => {
      const tokens = parseTokens(url);
      if (!tokens) return false;
      const { data, error: err } = await supabase().auth.setSession(tokens);
      if (err || !data.session) return false;
      setSession(data.session);
      setAccessToken(data.session.access_token);
      await afterLogin();
      return true;
    },
    [afterLogin],
  );

  const value = useMemo<Value>(() => {
    const perms = new Set(ctx?.permissions ?? []);
    return {
      status,
      email: session?.user.email ?? null,
      userId: session?.user.id ?? null,
      tenant,
      ctx,
      offline,
      error,
      can: (p) => perms.has(p),
      async signInWithPassword(email, password) {
        const { data, error: err } = await supabase().auth.signInWithPassword({
          email: email.trim().toLowerCase(),
          password,
        });
        if (err)
          throw new Error(
            err.message === 'Invalid login credentials'
              ? 'Email yoki parol noto‘g‘ri'
              : err.message,
          );
        setSession(data.session);
        setAccessToken(data.session.access_token);
        await afterLogin();
      },
      async signInWithGoogle() {
        const redirectTo = `${serverConfig().apiUrl}${OAUTH_BRIDGE_PATH}`;
        const { data, error: err } = await supabase().auth.signInWithOAuth({
          provider: 'google',
          options: { redirectTo, skipBrowserRedirect: true },
        });
        if (err || !data.url) throw new Error(err?.message ?? 'Google kirishi ochilmadi');
        const r = await WebBrowser.openAuthSessionAsync(data.url, `${APP_SCHEME}://auth-callback`);
        if (r.type === 'success' && r.url) {
          if (!(await completeOAuth(r.url)))
            throw new Error('Kirish yakunlanmadi — qayta urinib ko‘ring');
        }
      },
      completeOAuth,
      async selectTenant(c) {
        const t = { id: c.id, name: c.name, slug: c.slug };
        await AsyncStorage.setItem(TENANT_KEY, JSON.stringify(t));
        qc.clear();
        setTenant(t);
        await loadCtx(t);
      },
      async switchTenant() {
        await AsyncStorage.removeItem(TENANT_KEY);
        qc.clear();
        setTenant(null);
        setTenantSlug(null);
        setCtx(null);
        setStatus('noTenant');
      },
      async reload() {
        if (tenant) await loadCtx(tenant);
      },
      async signOut() {
        await supabase()
          .auth.signOut()
          .catch(() => undefined);
        await AsyncStorage.removeItem(TENANT_KEY);
        qc.clear();
        setAccessToken(null);
        setTenantSlug(null);
        setTenant(null);
        setCtx(null);
        setSession(null);
        setError(null);
        setStatus('signedOut');
      },
    };
  }, [status, session, tenant, ctx, offline, error, afterLogin, completeOAuth, loadCtx, qc]);

  return <SessionCtx.Provider value={value}>{children}</SessionCtx.Provider>;
}

export function useSession(): Value {
  const v = useContext(SessionCtx);
  if (!v) throw new Error('useSession: SessionProvider yo‘q');
  return v;
}

/** Kompaniyalar ro'yxati (kirishdan keyin). */
export const fetchCompanies = () =>
  request<Company[]>('GET', '/companies', undefined, { prefix: '/api/v1/sklad' });
