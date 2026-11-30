import { barcodeLookupKeys } from '@clary/utils';
import * as FileSystem from 'expo-file-system';

import { http } from './api';
import { prefetchMedia } from './media-store';
import type { Paged, Party, Product, Warehouse } from './types';

// =============================================================================
// OFLAYN KATALOG: mahsulotlar (narx, qoldiq, shtrix-kodlar, surat havolalari),
// omborlar, yetkazib beruvchilar — telefonda JSON fayl. Internet yo'q joyda
// (ombor ichi, yerto'la) skaner va kirim shu bilan ishlaydi; suratlar media
// omboridan (sha256) ko'rinadi.
// =============================================================================

export type Catalog = {
  tenant: string;
  at: number;
  items: Product[];
  warehouses: Warehouse[];
  suppliers: Party[];
};

const file = (tenant: string) => `${FileSystem.documentDirectory}catalog-${tenant}.json`;
let mem: Catalog | null = null;
let byCode: Map<string, { p: Product; unit: { name: string; factor: number } | null }> | null =
  null;

function buildIndex(c: Catalog) {
  byCode = new Map();
  for (const p of c.items) {
    if (p.barcode) for (const k of barcodeLookupKeys(p.barcode)) byCode.set(k, { p, unit: null });
    byCode.set(`SKU:${p.sku.toUpperCase()}`, { p, unit: null });
    for (const u of p.units ?? []) {
      if (u.barcode)
        for (const k of barcodeLookupKeys(u.barcode))
          byCode.set(k, { p, unit: { name: u.name, factor: Number(u.factor) } });
    }
  }
}

export async function loadCatalog(tenant: string): Promise<Catalog | null> {
  if (mem?.tenant === tenant) return mem;
  try {
    const c = JSON.parse(await FileSystem.readAsStringAsync(file(tenant))) as Catalog;
    if (c.tenant !== tenant) return null;
    mem = c;
    buildIndex(c);
    return c;
  } catch {
    return null;
  }
}

export function catalogInfo(): { at: number; count: number } | null {
  return mem ? { at: mem.at, count: mem.items.length } : null;
}

export type SyncProgress = { stage: 'products' | 'photos' | 'done'; done: number; total: number };

export async function syncCatalog(
  tenant: string,
  opts: {
    canSuppliers: boolean;
    photos: 'none' | 'thumb' | 'full';
    onProgress?: (p: SyncProgress) => void;
    shouldStop?: () => boolean;
  },
): Promise<{ products: number; photos: number; failed: number }> {
  const items: Product[] = [];
  const limit = 500;
  for (let offset = 0; ; ) {
    if (opts.shouldStop?.()) break;
    const r = await http.get<Paged<Product>>('/products', { active: 'all', limit, offset });
    items.push(...r.items);
    offset += r.items.length;
    opts.onProgress?.({ stage: 'products', done: items.length, total: r.total });
    if (!r.items.length || items.length >= r.total) break;
  }
  const warehouses = await http.get<Warehouse[]>('/warehouses').catch(() => [] as Warehouse[]);
  const suppliers = opts.canSuppliers
    ? (
        await http
          .get<Paged<Party>>('/suppliers', { limit: 1000 })
          .catch(() => ({ items: [] as Party[] }))
      ).items
    : [];
  const c: Catalog = { tenant, at: Date.now(), items, warehouses, suppliers };
  await FileSystem.writeAsStringAsync(file(tenant), JSON.stringify(c));
  mem = c;
  buildIndex(c);

  let photos = 0;
  let failed = 0;
  if (opts.photos !== 'none') {
    const refs = items
      .filter((p) => p.image)
      .flatMap((p) => {
        const t = { sha: p.image!.thumb_sha, url: p.image!.thumb_url };
        return opts.photos === 'full' ? [t, { sha: p.image!.sha, url: p.image!.url }] : [t];
      });
    const r = await prefetchMedia(
      refs,
      (done, total) => opts.onProgress?.({ stage: 'photos', done, total }),
      opts.shouldStop,
    );
    photos = r.downloaded;
    failed = r.failed;
  }
  opts.onProgress?.({ stage: 'done', done: items.length, total: items.length });
  return { products: items.length, photos, failed };
}

/** Skaner kodi → mahsulot (oflayn). Shtrix-kod, GS1, qadoq kodi, SKU. */
export function lookupLocal(
  code: string,
): { product: Product; unit: { name: string; factor: number } | null } | null {
  if (!byCode) return null;
  for (const k of barcodeLookupKeys(code)) {
    const hit = byCode.get(k);
    if (hit) return { product: hit.p, unit: hit.unit };
  }
  const sku = byCode.get(`SKU:${code.trim().toUpperCase()}`);
  return sku ? { product: sku.p, unit: null } : null;
}

const norm = (s: string) =>
  s
    .toLowerCase()
    .replace(/[‘’ʻʼ`']/g, "'")
    .replace(/\s+/g, ' ')
    .trim();

export function searchLocal(
  q: string,
  filter: 'all' | 'low' | 'zero' | 'nophoto' = 'all',
  limit = 200,
): Product[] {
  if (!mem) return [];
  const words = norm(q).split(' ').filter(Boolean);
  const out: Product[] = [];
  for (const p of mem.items) {
    if (!p.is_active) continue;
    if (filter === 'low' && !(p.min_qty != null && Number(p.available ?? 0) <= Number(p.min_qty)))
      continue;
    if (filter === 'zero' && Number(p.stock ?? 0) !== 0) continue;
    if (filter === 'nophoto' && p.image) continue;
    if (words.length) {
      const hay = norm(`${p.name} ${p.sku} ${p.barcode ?? ''} ${p.brand ?? ''}`);
      if (!words.every((w) => hay.includes(w))) continue;
    }
    out.push(p);
    if (out.length >= limit) break;
  }
  return out;
}

export function localWarehouses(): Warehouse[] {
  return mem?.warehouses ?? [];
}

export function localSuppliers(): Party[] {
  return mem?.suppliers ?? [];
}

/** Server javobidagi yangi ma'lumot bilan keshdagi mahsulotni yangilash (masalan, surat qo'shilgach). */
export function patchLocalProduct(id: string, patch: Partial<Product>) {
  if (!mem) return;
  const p = mem.items.find((x) => x.id === id);
  if (p) Object.assign(p, patch);
}
