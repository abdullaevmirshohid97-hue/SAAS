import { ApiError, http, isNetworkError } from './api';
import { lookupLocal } from './catalog';
import type { Lookup, Product } from './types';

export type Found = {
  product: Product;
  unit: { name: string; factor: number } | null;
  scan: Lookup['scan'] | null;
  lot: Lookup['lot'];
  offline: boolean;
};

/** Kod → mahsulot: onlayn — server (GS1, qadoq, partiya), oflayn — telefondagi katalog. */
export async function lookupCode(code: string, warehouseId?: string | null): Promise<Found | null> {
  try {
    const r = await http.get<Lookup>('/products/lookup', {
      code,
      warehouse_id: warehouseId ?? undefined,
    });
    return { product: r.product, unit: r.unit, scan: r.scan, lot: r.lot, offline: false };
  } catch (e) {
    if (e instanceof ApiError && e.status === 404) return null;
    if (isNetworkError(e)) {
      const l = lookupLocal(code);
      return l ? { product: l.product, unit: l.unit, scan: null, lot: null, offline: true } : null;
    }
    throw e;
  }
}

// --- Ekranlar orasida bir martalik uzatish (skaner → kirim, yangi mahsulot → kirim) ---
let pending: Found[] = [];
export function handoff(f: Found) {
  pending.push(f);
}
export function takeHandoff(): Found[] {
  const x = pending;
  pending = [];
  return x;
}

type CodeListener = (code: string) => void;
let codeListener: CodeListener | null = null;
/** Modal skaner natijasini chaqirgan ekranga qaytarish. */
export function listenScan(fn: CodeListener | null) {
  codeListener = fn;
}
export function emitScan(code: string): boolean {
  if (!codeListener) return false;
  codeListener(code);
  return true;
}
