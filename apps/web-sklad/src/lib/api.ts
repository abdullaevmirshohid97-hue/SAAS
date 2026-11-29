import { createClient } from '@supabase/supabase-js';

// =============================================================================
// CLARY Sklad — identifikatsiya CLARY bilan umumiy (Supabase Auth), ma'lumot esa
// kompaniyaning ALOHIDA bazasida. API shu domenning /api yo'lida (Caddy) —
// kompaniya Host'dan aniqlanadi, a'zolik serverda tekshiriladi.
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
  ) {
    super(message);
  }
}

// -----------------------------------------------------------------------------
// Kompaniya tanlash. <slug>.sklad.clary.uz — kompaniya subdomendan. Asosiy domen
// (sklad.clary.uz) da esa foydalanuvchi o'z kompaniyasini tanlaydi va u har
// so'rovda X-Sklad-Tenant sarlavhasida yuboriladi (a'zolik serverda tekshiriladi).
// -----------------------------------------------------------------------------
const BASE_DOMAIN =
  (import.meta.env.VITE_SKLAD_BASE_DOMAIN as string | undefined) ?? 'sklad.clary.uz';
const TENANT_KEY = 'clary.sklad.tenant';

export function isBaseDomain(): boolean {
  const h = window.location.hostname.toLowerCase();
  return h === BASE_DOMAIN || h === 'localhost' || h === '127.0.0.1';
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

async function request<T>(
  method: string,
  path: string,
  body?: unknown,
  prefix = '/api/v1/warehouse',
): Promise<T> {
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token;
  const tenant = selectedTenant();
  const res = await fetch(`${prefix}${path}`, {
    method,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(tenant ? { 'X-Sklad-Tenant': tenant } : {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (!res.ok) {
    const j = (await res.json().catch(() => null)) as {
      error?: { message?: string; code?: string } | string;
      message?: string;
    } | null;
    const err = typeof j?.error === 'object' ? j.error : undefined;
    throw new ApiError(err?.message ?? j?.message ?? res.statusText, res.status, err?.code);
  }
  return (await res.json()) as T;
}

export type Product = {
  id: string;
  sku: string;
  barcode: string | null;
  name: string;
  base_unit: string;
  purchase_price: string;
  sale_price: string;
  is_active: boolean;
  stock: string;
};
export type Warehouse = {
  id: string;
  code: string;
  name: string;
  address: string | null;
  is_active: boolean;
};
export type Balance = {
  warehouse_id: string;
  warehouse_name: string;
  product_id: string;
  sku: string;
  product_name: string;
  base_unit: string;
  quantity: string;
  last_movement_at: string;
};
export type Movement = {
  id: string;
  occurred_at: string;
  movement_type: string;
  quantity: string;
  unit_cost: string;
  note: string | null;
  warehouse_name: string;
  sku: string;
  product_name: string;
};
export type MovementKind = 'receipt' | 'issue' | 'transfer' | 'adjustment_in' | 'adjustment_out';

export type Company = { id: string; name: string; slug: string; status: string; role: string };

export const api = {
  /** Kirgan foydalanuvchining kompaniyalari (asosiy domendagi tanlash ekrani). */
  companies: () => request<Company[]>('GET', '/companies', undefined, '/api/v1/sklad'),
  context: () =>
    request<{ tenant: { id: string; name: string; slug: string }; role: string }>(
      'GET',
      '/context',
    ),
  products: (q?: string) =>
    request<Product[]>('GET', `/products${q ? `?q=${encodeURIComponent(q)}` : ''}`),
  createProduct: (b: {
    sku: string;
    name: string;
    barcode?: string | null;
    base_unit?: string;
    purchase_price?: number;
    sale_price?: number;
  }) => request<Product>('POST', '/products', b),
  warehouses: () => request<Warehouse[]>('GET', '/warehouses'),
  createWarehouse: (b: { code: string; name: string; address?: string }) =>
    request<Warehouse>('POST', '/warehouses', b),
  stock: (warehouseId?: string) =>
    request<Balance[]>('GET', `/stock${warehouseId ? `?warehouse_id=${warehouseId}` : ''}`),
  movements: () => request<Movement[]>('GET', '/movements'),
  createMovement: (b: {
    kind: MovementKind;
    warehouse_id: string;
    to_warehouse_id?: string;
    note?: string;
    lines: Array<{ product_id: string; quantity: number; unit_cost?: number }>;
  }) => request<{ ok: true; rows: number }>('POST', '/movements', b),
  createSale: (b: {
    warehouse_id: string;
    lines: Array<{ product_id: string; quantity: number; unit_price: number }>;
  }) => request<{ id: string; order_number: string; total: number }>('POST', '/sales', b),
};

export const fmt = (n: number | string) => Number(n ?? 0).toLocaleString('uz-UZ');

const ROLES = [
  'warehouse_viewer',
  'warehouse_operator',
  'warehouse_manager',
  'warehouse_admin',
  'warehouse_owner',
];
export const can = (role: string | undefined, min: string) =>
  ROLES.indexOf(role ?? '') >= ROLES.indexOf(min);
