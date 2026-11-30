import { serverConfig } from '../config';
import { reportApiResult } from './net';

// =============================================================================
// Sklad API mijozi. Token/kompaniya/qurilma MODUL keshida — har so'rovda
// supabase.auth.getSession() chaqirilmaydi (RN'da parallel so'rovlar auth-lock
// bilan bir-birini abadiy kutib qolardi — Clinic mobil ilovasidagi saboq).
// =============================================================================

export class ApiError extends Error {
  constructor(
    message: string,
    public readonly status: number,
    public readonly code?: string,
    public readonly details?: unknown,
  ) {
    super(message);
  }
}

let accessToken: string | null = null;
let tenantSlug: string | null = null;
let deviceKey: string | null = null;
let onUnauthorized: (() => void) | null = null;

export const setAccessToken = (t: string | null) => void (accessToken = t);
export const setTenantSlug = (s: string | null) => void (tenantSlug = s);
export const setDeviceKey = (k: string | null) => void (deviceKey = k);
export const setOnUnauthorized = (fn: (() => void) | null) => void (onUnauthorized = fn);
export const currentTenantSlug = () => tenantSlug;

export const isNetworkError = (e: unknown) => e instanceof ApiError && e.code === 'NETWORK';

type Query = Record<string, string | number | boolean | null | undefined>;

export function qs(q?: Query): string {
  if (!q) return '';
  const parts: string[] = [];
  for (const [k, v] of Object.entries(q)) {
    if (v === undefined || v === null || v === '') continue;
    parts.push(`${encodeURIComponent(k)}=${encodeURIComponent(String(v))}`);
  }
  return parts.length ? `?${parts.join('&')}` : '';
}

/** Nisbiy havola (/api/v1/warehouse-media/...) → to'liq manzil. */
export function absUrl(u: string): string {
  return /^https?:\/\//.test(u) ? u : `${serverConfig().apiUrl}${u}`;
}

const FRIENDLY: Record<string, string> = {
  PERMISSION_DENIED: 'Bu amal uchun ruxsatingiz yo‘q',
  WAREHOUSE_DENIED: 'Bu omborda ishlash huquqingiz yo‘q',
  DEVICE_NOT_APPROVED: 'Qurilma hali tasdiqlanmagan — administratorga ayting',
  INSUFFICIENT_STOCK: 'Qoldiq yetarli emas',
};

export async function request<T>(
  method: string,
  path: string,
  body?: unknown,
  opts: { prefix?: string; timeoutMs?: number; auth?: boolean } = {},
): Promise<T> {
  const prefix = opts.prefix ?? '/api/v1/warehouse';
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), opts.timeoutMs ?? 25_000);
  let res: Response;
  try {
    res = await fetch(`${serverConfig().apiUrl}${prefix}${path}`, {
      method,
      signal: ctrl.signal,
      headers: {
        Accept: 'application/json',
        ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
        ...(opts.auth !== false && accessToken ? { Authorization: `Bearer ${accessToken}` } : {}),
        ...(tenantSlug ? { 'X-Sklad-Tenant': tenantSlug } : {}),
        ...(deviceKey ? { 'X-Sklad-Device': deviceKey } : {}),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    reportApiResult(false);
    throw new ApiError('Server bilan aloqa yo‘q — internetni tekshiring', 0, 'NETWORK');
  } finally {
    clearTimeout(timer);
  }
  reportApiResult(true);
  if (!res.ok) {
    const j = (await res.json().catch(() => null)) as {
      error?: { message?: string; code?: string; details?: unknown } | string;
      message?: string | string[];
    } | null;
    const err = typeof j?.error === 'object' ? j.error : undefined;
    const code = err?.code ?? (typeof j?.error === 'string' ? j.error : undefined);
    const raw = err?.message ?? (Array.isArray(j?.message) ? j?.message.join('; ') : j?.message);
    if (res.status === 401) onUnauthorized?.();
    throw new ApiError(
      (code && FRIENDLY[code]) ||
        raw ||
        (res.status >= 500
          ? 'Serverda xatolik — birozdan keyin urinib ko‘ring'
          : `Xato ${res.status}`),
      res.status,
      code,
      err?.details,
    );
  }
  if (res.status === 204) return undefined as T;
  return (await res.json()) as T;
}

export const http = {
  get: <T>(path: string, q?: Query) => request<T>('GET', `${path}${qs(q)}`),
  post: <T>(path: string, body?: unknown, timeoutMs?: number) =>
    request<T>('POST', path, body ?? {}, { timeoutMs }),
  patch: <T>(path: string, body: unknown) => request<T>('PATCH', path, body),
  put: <T>(path: string, body: unknown) => request<T>('PUT', path, body),
  del: <T>(path: string) => request<T>('DELETE', path),
};

export function errorMessage(e: unknown): string {
  if (e instanceof ApiError) return e.message;
  if (e instanceof Error) return e.message;
  return 'Noma’lum xato';
}
