import { createClient } from '@supabase/supabase-js';

import { deviceKey } from './device';
import type { MediaRef } from './image';

// =============================================================================
// CLARY Sklad — identifikatsiya CLARY bilan umumiy (Supabase Auth), ma'lumot esa
// kompaniyaning ALOHIDA bazasida. API shu domenning /api yo'lida (Caddy) —
// kompaniya Host'dan (yoki asosiy domenda X-Sklad-Tenant) aniqlanadi.
// =============================================================================

export const supabase = createClient(
  import.meta.env.VITE_SUPABASE_URL ?? 'http://127.0.0.1:54321',
  import.meta.env.VITE_SUPABASE_ANON_KEY ?? 'anon',
  { auth: { storageKey: 'clary.sklad.auth', persistSession: true } },
);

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

const BASE_DOMAIN =
  (import.meta.env.VITE_SKLAD_BASE_DOMAIN as string | undefined) ?? 'sklad.clary.uz';
const TENANT_KEY = 'clary.sklad.tenant';

export function isBaseDomain(): boolean {
  const h = window.location.hostname.toLowerCase();
  return h === BASE_DOMAIN || h === 'localhost' || h === '127.0.0.1' || h === 'tauri.localhost';
}

export function selectedTenant(): string | null {
  if (!isBaseDomain()) return null;
  try {
    return localStorage.getItem(TENANT_KEY);
  } catch {
    return null;
  }
}

export function selectTenant(slug: string | null): void {
  try {
    if (slug) localStorage.setItem(TENANT_KEY, slug);
    else localStorage.removeItem(TENANT_KEY);
  } catch {
    /* ignore */
  }
}

type Query = Record<string, string | number | boolean | null | undefined>;

export function qs(q?: Query): string {
  if (!q) return '';
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(q)) {
    if (v === undefined || v === null || v === '') continue;
    p.set(k, String(v));
  }
  const s = p.toString();
  return s ? `?${s}` : '';
}

async function request<T>(
  method: string,
  path: string,
  body?: unknown,
  prefix = '/api/v1/warehouse',
): Promise<T> {
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token;
  const tenant = selectedTenant();
  let res: Response;
  try {
    res = await fetch(`${prefix}${path}`, {
      method,
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...(tenant ? { 'X-Sklad-Tenant': tenant } : {}),
        'X-Sklad-Device': deviceKey(),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new ApiError('Server bilan aloqa yo‘q — internetni tekshiring', 0, 'NETWORK');
  }
  if (!res.ok) {
    const j = (await res.json().catch(() => null)) as {
      error?: { message?: string; code?: string; details?: unknown } | string;
      message?: string;
    } | null;
    const err = typeof j?.error === 'object' ? j.error : undefined;
    throw new ApiError(
      err?.message ?? j?.message ?? res.statusText,
      res.status,
      err?.code,
      err?.details,
    );
  }
  if (res.status === 204) return undefined as T;
  return (await res.json()) as T;
}

export const http = {
  get: <T>(path: string, q?: Query) => request<T>('GET', `${path}${qs(q)}`),
  post: <T>(path: string, body?: unknown) => request<T>('POST', path, body ?? {}),
  patch: <T>(path: string, body: unknown) => request<T>('PATCH', path, body),
  put: <T>(path: string, body: unknown) => request<T>('PUT', path, body),
  del: <T>(path: string) => request<T>('DELETE', path),
};

// --- Turlar (API javoblari) -------------------------------------------------------
export type Row = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
export type Paged<T = Row> = { items: T[]; total: number };

export type Company = { id: string; name: string; slug: string; status: string; role: string };

export type DeviceSettings = {
  receipt: {
    target: 'browser' | 'desktop' | 'agent' | 'none';
    printer_name: string;
    width_mm: 58 | 80;
    dots?: number;
    auto_print: boolean;
    copies: number;
    cut: boolean;
    open_drawer: boolean;
    font_scale: number;
  };
  label: {
    target: 'browser' | 'desktop' | 'agent' | 'none';
    printer_name: string;
    protocol: 'tspl' | 'escpos';
    width_mm: number;
    height_mm: number;
    gap_mm: number;
    dpi: 203 | 300;
    show_price: boolean;
    barcode: 'code128' | 'ean13' | 'qr';
  };
  a4: { target: 'browser' | 'desktop' | 'agent' | 'none'; printer_name: string };
  scanner: { enabled: boolean; camera: boolean; max_gap_ms: number; min_length: number };
  default_cash_account_id: string | null;
};

export type Ctx = {
  tenant: { id: string; name: string; slug: string };
  user: { id: string; full_name: string | null };
  role: string;
  role_code: string;
  role_name: string;
  permissions: string[];
  is_owner: boolean;
  max_discount_pct: number;
  warehouse_ids: string[] | null;
  settings: Row & {
    company_name: string;
    usd_rate: number;
    vat_rate: number;
    vat_included: boolean;
    require_shift: boolean;
    receipt_header: string;
    receipt_footer: string;
    receipt_show_qr: boolean;
    issue_reasons: string[];
    expense_categories: string[];
    default_warehouse_id: string | null;
    inn: string;
    address: string;
    phone: string;
  };
  closed_through: string | null;
  device: {
    id: string;
    name: string;
    kind: string;
    status: string;
    warehouse_id: string | null;
    settings: DeviceSettings;
  } | null;
  today: string;
  schema_version: string;
};

export type Product = Row & {
  id: string;
  sku: string;
  barcode: string | null;
  name: string;
  base_unit: string;
  sale_price: string;
  wholesale_price: string | null;
  purchase_price?: string;
  last_cost?: string;
  avg_cost?: string;
  stock: string;
  available: string;
  track_lots: boolean;
  /** Har dona DataMatrix (markirovka) kodi bilan kirim/sotiladi */
  marking_required?: boolean;
  is_active: boolean;
  /** Qadoqlar (ena): quti/blok — ichidagi dona soni, o'z kodi va (bo'lsa) quti narxi */
  units: Array<{
    id: string;
    name: string;
    factor: string;
    barcode: string | null;
    sale_price?: string | number | null;
  }> | null;
  /** Tanlangan ombordagi asosiy joyi (polka) */
  location?: { id: string; code: string } | null;
  /** Asosiy surat (imzolangan havolalar). */
  image?: MediaRef | null;
};

export const api = {
  companies: () => request<Company[]>('GET', '/companies', undefined, '/api/v1/sklad'),
  context: () => http.get<Ctx>('/context'),
};
